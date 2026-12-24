/**
 * Policy-driven client-side request cache with:
 * - Strict session/user/tenant scoping (never stores raw JWT tokens in cache keys)
 * - True Stale-While-Revalidate (SWR) with deduplicated background revalidation
 * - Bounded memory (LRU entry cap + total byte cap + per-entry byte cap)
 * - Generation counter invalidation (in-flight requests started before invalidation never overwrite fresh state)
 * - Lightweight observability stats
 */

export const FRONTEND_CACHE_POLICIES = {
  branches: { ttlMs: 5 * 60 * 1000, swrMs: 5 * 60 * 1000, maxBytes: 128 * 1024 },
  membershipPlans: { ttlMs: 2 * 60 * 1000, swrMs: 3 * 60 * 1000, maxBytes: 256 * 1024 },
  staticConfig: { ttlMs: 2 * 60 * 1000, swrMs: 3 * 60 * 1000, maxBytes: 128 * 1024 },
  dashboard: { ttlMs: 20 * 1000, swrMs: 60 * 1000, maxBytes: 256 * 1024 },
  directory: { ttlMs: 15 * 1000, swrMs: 45 * 1000, maxBytes: 256 * 1024 },
  finance: { ttlMs: 15 * 1000, swrMs: 45 * 1000, maxBytes: 256 * 1024 },
  reports: { ttlMs: 45 * 1000, swrMs: 90 * 1000, maxBytes: 512 * 1024 },
  attendance: { ttlMs: 10 * 1000, swrMs: 30 * 1000, maxBytes: 256 * 1024 },
  platformOverview: { ttlMs: 30 * 1000, swrMs: 90 * 1000, maxBytes: 256 * 1024 },
};

const MAX_ENTRIES = 250;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024; // 8 MB
const DEFAULT_MAX_ENTRY_BYTES = 512 * 1024; // 512 KB

const cacheStore = new Map(); // scopedKey -> { data, bytes, expiresAt, staleUntil, gen }
const inflightStore = new Map(); // scopedKey -> Promise
const bgRevalidating = new Set();
let globalGeneration = 0;
let totalBytes = 0;
let explicitScope = null; // { userId, tenantId }

const stats = {
  hits: 0,
  swrHits: 0,
  misses: 0,
  deduped: 0,
  invalidations: 0,
  bypasses: 0,
  evictions: 0,
  oversized: 0,
  bgFailures: 0,
};

function hashString(input) {
  let h = 2166136261;
  const s = String(input || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function estimateBytes(data) {
  try {
    return JSON.stringify(data).length * 2;
  } catch {
    return DEFAULT_MAX_ENTRY_BYTES + 1;
  }
}

function getScopePrefix() {
  let tokenHash = 'anon';
  try {
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('mm_auth_token') || '' : '';
    if (token) tokenHash = hashString(token);
  } catch {
    tokenHash = 'anon';
  }
  if (explicitScope?.userId || explicitScope?.tenantId) {
    return `u:${explicitScope.userId || '-'}:t:${explicitScope.tenantId || '-'}:s:${tokenHash}`;
  }
  return `s:${tokenHash}`;
}

export function setCacheScope({ userId = null, tenantId = null } = {}) {
  const next = { userId, tenantId };
  const changed =
    !explicitScope ||
    explicitScope.userId !== next.userId ||
    explicitScope.tenantId !== next.tenantId;
  explicitScope = next;
  if (changed) {
    clearRequestCache();
  }
}

function deleteEntry(key) {
  const existing = cacheStore.get(key);
  if (!existing) return;
  totalBytes = Math.max(0, totalBytes - (existing.bytes || 0));
  cacheStore.delete(key);
}

function evictIfNeeded(incomingBytes) {
  while (
    cacheStore.size > 0 &&
    (cacheStore.size >= MAX_ENTRIES || totalBytes + incomingBytes > MAX_TOTAL_BYTES)
  ) {
    const oldestKey = cacheStore.keys().next().value;
    if (!oldestKey) break;
    deleteEntry(oldestKey);
    stats.evictions += 1;
  }
}

function touchLru(key, entry) {
  cacheStore.delete(key);
  cacheStore.set(key, entry);
}

export function clearRequestCache() {
  globalGeneration += 1;
  cacheStore.clear();
  inflightStore.clear();
  bgRevalidating.clear();
  totalBytes = 0;
  stats.invalidations += 1;
}

export function invalidateRequestCachePrefix(prefix) {
  globalGeneration += 1;
  stats.invalidations += 1;
  const scopePrefix = `${getScopePrefix()}:${prefix}`;
  for (const key of Array.from(cacheStore.keys())) {
    if (key.startsWith(scopePrefix)) {
      deleteEntry(key);
    }
  }
  for (const key of Array.from(inflightStore.keys())) {
    if (key.startsWith(scopePrefix)) {
      inflightStore.delete(key);
    }
  }
}

/**
 * Synchronously return a valid (fresh or stale) cached snapshot for 0ms first-paint on revisit.
 */
export function getCachedSnapshot(key, { allowStale = true } = {}) {
  const scopedKey = `${getScopePrefix()}:${key}`;
  const entry = cacheStore.get(scopedKey);
  if (!entry) return null;
  const now = Date.now();
  if (now < entry.expiresAt) {
    touchLru(scopedKey, entry);
    return { data: entry.data, isStale: false };
  }
  if (allowStale && now < entry.staleUntil) {
    touchLru(scopedKey, entry);
    return { data: entry.data, isStale: true };
  }
  deleteEntry(scopedKey);
  return null;
}

function resolvePolicy(ttlOrOptions) {
  if (typeof ttlOrOptions === 'string' && FRONTEND_CACHE_POLICIES[ttlOrOptions]) {
    return FRONTEND_CACHE_POLICIES[ttlOrOptions];
  }
  if (typeof ttlOrOptions === 'number') {
    return {
      ttlMs: ttlOrOptions,
      swrMs: Math.min(ttlOrOptions * 2, 60000),
      maxBytes: DEFAULT_MAX_ENTRY_BYTES,
    };
  }
  if (ttlOrOptions && typeof ttlOrOptions === 'object') {
    const base =
      ttlOrOptions.policy && FRONTEND_CACHE_POLICIES[ttlOrOptions.policy]
        ? FRONTEND_CACHE_POLICIES[ttlOrOptions.policy]
        : { ttlMs: 15000, swrMs: 30000, maxBytes: DEFAULT_MAX_ENTRY_BYTES };
    return {
      ttlMs: ttlOrOptions.ttlMs ?? base.ttlMs,
      swrMs: ttlOrOptions.swrMs ?? base.swrMs,
      maxBytes: ttlOrOptions.maxBytes ?? base.maxBytes,
      forceRefresh: Boolean(ttlOrOptions.forceRefresh),
      onUpdate: typeof ttlOrOptions.onUpdate === 'function' ? ttlOrOptions.onUpdate : null,
    };
  }
  return { ttlMs: 15000, swrMs: 30000, maxBytes: DEFAULT_MAX_ENTRY_BYTES };
}

function storeEntry(scopedKey, data, policy, startGen) {
  // Never let an in-flight request started before an invalidation overwrite fresher state
  if (startGen !== globalGeneration) return false;
  const bytes = estimateBytes(data);
  if (bytes > policy.maxBytes) {
    stats.oversized += 1;
    return false;
  }
  deleteEntry(scopedKey);
  evictIfNeeded(bytes);
  const now = Date.now();
  cacheStore.set(scopedKey, {
    data,
    bytes,
    expiresAt: now + policy.ttlMs,
    staleUntil: now + policy.ttlMs + Math.max(0, policy.swrMs || 0),
    gen: startGen,
  });
  totalBytes += bytes;
  return true;
}

export async function cachedFetch(key, fetcher, ttlOrOptions = 15000) {
  const policy = resolvePolicy(ttlOrOptions);
  const scopedKey = `${getScopePrefix()}:${key}`;

  if (!policy.forceRefresh) {
    const entry = cacheStore.get(scopedKey);
    const now = Date.now();
    if (entry) {
      if (now < entry.expiresAt) {
        stats.hits += 1;
        touchLru(scopedKey, entry);
        return entry.data;
      }
      if (now < entry.staleUntil) {
        stats.swrHits += 1;
        touchLru(scopedKey, entry);
        // Trigger deduplicated background revalidation
        if (!bgRevalidating.has(scopedKey) && !inflightStore.has(scopedKey)) {
          bgRevalidating.add(scopedKey);
          const startGen = globalGeneration;
          Promise.resolve()
            .then(() => fetcher())
            .then((fresh) => {
              if (storeEntry(scopedKey, fresh, policy, startGen)) {
                policy.onUpdate?.(fresh);
              }
            })
            .catch(() => {
              stats.bgFailures += 1;
            })
            .finally(() => {
              bgRevalidating.delete(scopedKey);
            });
        }
        return entry.data;
      }
      deleteEntry(scopedKey);
    }
  } else {
    stats.bypasses += 1;
  }

  if (inflightStore.has(scopedKey)) {
    stats.deduped += 1;
    return inflightStore.get(scopedKey);
  }

  stats.misses += 1;
  const startGen = globalGeneration;
  const promise = (async () => {
    try {
      const data = await fetcher();
      storeEntry(scopedKey, data, policy, startGen);
      return data;
    } finally {
      inflightStore.delete(scopedKey);
    }
  })();

  inflightStore.set(scopedKey, promise);
  return promise;
}

export function getRequestCacheStats() {
  const totalReads = stats.hits + stats.swrHits + stats.misses;
  return {
    ...stats,
    entries: cacheStore.size,
    inFlight: inflightStore.size,
    totalBytes,
    hitRatePct:
      totalReads > 0 ? Number((((stats.hits + stats.swrHits) / totalReads) * 100).toFixed(2)) : 0,
  };
}
