/**
 * Policy-driven client-side request cache with:
 * - Strict session/user/tenant/role scoping (never stores raw JWT tokens in cache keys)
 * - Accurate fetch timestamps (`fetchedAt`) preserved in cache metadata
 * - Opt-in Stale-While-Revalidate (SWR) gated by active `onUpdate` subscriber so pages
 *   without background listeners always receive fresh data instead of stale snapshots
 * - Per-key monotonic request sequence (`latestKeySeq`) so forceRefresh & newer calls
 *   can never be overwritten by slower earlier requests
 * - Per-prefix mutation sequence guard (`prefixSeq` + `clearGen`)
 * - Promise ownership cleanup for both `inflightStore` and `bgRevalidating`
 * - Bounded memory (LRU entry cap + total byte cap + per-entry byte cap)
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
const MAX_PREFIX_SEQ_ENTRIES = 200;

const cacheStore = new Map(); // scopedKey -> { data, bytes, fetchedAt, expiresAt, staleUntil, gen, seq }
const inflightStore = new Map(); // scopedKey -> Promise
const bgRevalidating = new Map(); // scopedKey -> Promise
const swrSubscribers = new Map(); // scopedKey -> Set<(data, meta) => void>
const swrErrorSubscribers = new Map(); // scopedKey -> Set<(err) => void>
const prefixSeq = new Map(); // scopePrefix -> mutationSeq
const latestKeySeq = new Map(); // scopedKey -> reqSeq

let clearGen = 0;
let mutationSeq = 0;
let globalReqSeq = 0;
let totalBytes = 0;
let explicitScope = null; // { userId, tenantId, role, sessionEpoch }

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
  staleRejected: 0,
  superseded: 0,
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
  if (explicitScope?.userId || explicitScope?.tenantId || explicitScope?.role || explicitScope?.sessionEpoch) {
    const u = explicitScope.userId || '-';
    const t = explicitScope.tenantId || '-';
    const r = explicitScope.role || '-';
    const e = explicitScope.sessionEpoch || '-';
    return `u:${u}:t:${t}:r:${r}:e:${e}:s:${tokenHash}`;
  }
  return `s:${tokenHash}`;
}

export function setCacheScope({ userId = null, tenantId = null, role = null, sessionEpoch = null } = {}) {
  const next = {
    userId: userId ? String(userId) : null,
    tenantId: tenantId ? String(tenantId) : null,
    role: role ? String(role) : null,
    sessionEpoch: sessionEpoch !== null && sessionEpoch !== undefined ? String(sessionEpoch) : null,
  };
  const changed =
    !explicitScope ||
    explicitScope.userId !== next.userId ||
    explicitScope.tenantId !== next.tenantId ||
    explicitScope.role !== next.role ||
    explicitScope.sessionEpoch !== next.sessionEpoch;
  explicitScope = next;
  if (changed) {
    clearRequestCache();
  }
}

export function getCacheScope() {
  return explicitScope ? { ...explicitScope } : null;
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

function isRequestFreshForStorage(scopedKey, startClearGen, startMutationSeq, reqSeq) {
  if (startClearGen !== clearGen) return false;
  if (reqSeq !== undefined && latestKeySeq.get(scopedKey) !== undefined && reqSeq < latestKeySeq.get(scopedKey)) {
    stats.superseded += 1;
    return false;
  }
  for (const [pfx, seq] of prefixSeq.entries()) {
    if (seq > startMutationSeq && scopedKey.startsWith(pfx)) {
      return false;
    }
  }
  return true;
}

export function clearRequestCache() {
  clearGen += 1;
  mutationSeq += 1;
  prefixSeq.clear();
  latestKeySeq.clear();
  cacheStore.clear();
  inflightStore.clear();
  bgRevalidating.clear();
  swrSubscribers.clear();
  swrErrorSubscribers.clear();
  totalBytes = 0;
  stats.invalidations += 1;
}

export function invalidateRequestCachePrefix(prefix) {
  mutationSeq += 1;
  stats.invalidations += 1;
  const scopePrefix = `${getScopePrefix()}:${prefix}`;
  if (prefixSeq.size >= MAX_PREFIX_SEQ_ENTRIES) {
    clearGen += 1;
    prefixSeq.clear();
  } else {
    prefixSeq.set(scopePrefix, mutationSeq);
  }
  for (const key of Array.from(cacheStore.keys())) {
    if (key.startsWith(scopePrefix)) deleteEntry(key);
  }
  for (const key of Array.from(inflightStore.keys())) {
    if (key.startsWith(scopePrefix)) inflightStore.delete(key);
  }
  for (const key of Array.from(bgRevalidating.keys())) {
    if (key.startsWith(scopePrefix)) bgRevalidating.delete(key);
  }
  for (const key of Array.from(swrSubscribers.keys())) {
    if (key.startsWith(scopePrefix)) swrSubscribers.delete(key);
  }
  for (const key of Array.from(swrErrorSubscribers.keys())) {
    if (key.startsWith(scopePrefix)) swrErrorSubscribers.delete(key);
  }
}

/**
 * Synchronously return a valid (fresh or stale) cached snapshot with accurate `fetchedAt`.
 */
export function getCachedSnapshot(key, { allowStale = true } = {}) {
  const scopedKey = `${getScopePrefix()}:${key}`;
  const entry = cacheStore.get(scopedKey);
  if (!entry) return null;
  const now = Date.now();
  if (now < entry.expiresAt) {
    touchLru(scopedKey, entry);
    return { data: entry.data, isStale: false, fetchedAt: entry.fetchedAt };
  }
  if (allowStale && now < entry.staleUntil) {
    touchLru(scopedKey, entry);
    return { data: entry.data, isStale: true, fetchedAt: entry.fetchedAt };
  }
  deleteEntry(scopedKey);
  return null;
}

function resolvePolicy(ttlOrOptions) {
  if (typeof ttlOrOptions === 'string' && FRONTEND_CACHE_POLICIES[ttlOrOptions]) {
    return {
      ...FRONTEND_CACHE_POLICIES[ttlOrOptions],
      forceRefresh: false,
      onUpdate: null,
      onBgError: null,
      allowUnsubscribedSwr: false,
    };
  }
  if (typeof ttlOrOptions === 'number') {
    return {
      ttlMs: ttlOrOptions,
      swrMs: 0,
      maxBytes: DEFAULT_MAX_ENTRY_BYTES,
      forceRefresh: false,
      onUpdate: null,
      onBgError: null,
      allowUnsubscribedSwr: false,
    };
  }
  if (ttlOrOptions && typeof ttlOrOptions === 'object') {
    const base =
      ttlOrOptions.policy && FRONTEND_CACHE_POLICIES[ttlOrOptions.policy]
        ? FRONTEND_CACHE_POLICIES[ttlOrOptions.policy]
        : { ttlMs: 15000, swrMs: 0, maxBytes: DEFAULT_MAX_ENTRY_BYTES };
    return {
      ttlMs: ttlOrOptions.ttlMs ?? base.ttlMs,
      swrMs: ttlOrOptions.swrMs ?? base.swrMs,
      maxBytes: ttlOrOptions.maxBytes ?? base.maxBytes,
      forceRefresh: Boolean(ttlOrOptions.forceRefresh),
      onUpdate: typeof ttlOrOptions.onUpdate === 'function' ? ttlOrOptions.onUpdate : null,
      onBgError: typeof ttlOrOptions.onBgError === 'function' ? ttlOrOptions.onBgError : null,
      allowUnsubscribedSwr: Boolean(ttlOrOptions.allowUnsubscribedSwr),
    };
  }
  return {
    ttlMs: 15000,
    swrMs: 0,
    maxBytes: DEFAULT_MAX_ENTRY_BYTES,
    forceRefresh: false,
    onUpdate: null,
    onBgError: null,
    allowUnsubscribedSwr: false,
  };
}

function storeEntry(scopedKey, data, policy, startClearGen, startMutationSeq, reqSeq) {
  if (!isRequestFreshForStorage(scopedKey, startClearGen, startMutationSeq, reqSeq)) {
    stats.staleRejected += 1;
    return { stored: false, stale: true, fetchedAt: null };
  }
  const fetchedAt = Date.now();
  const bytes = estimateBytes(data);
  if (bytes > policy.maxBytes) {
    stats.oversized += 1;
    return { stored: false, stale: false, oversized: true, fetchedAt };
  }
  deleteEntry(scopedKey);
  evictIfNeeded(bytes);
  cacheStore.set(scopedKey, {
    data,
    bytes,
    fetchedAt,
    expiresAt: fetchedAt + policy.ttlMs,
    staleUntil: fetchedAt + policy.ttlMs + Math.max(0, policy.swrMs || 0),
    gen: startClearGen,
    seq: startMutationSeq,
  });
  totalBytes += bytes;
  return { stored: true, stale: false, fetchedAt };
}

function addSubscriber(map, scopedKey, callback) {
  if (typeof callback !== 'function') return;
  let set = map.get(scopedKey);
  if (!set) {
    set = new Set();
    map.set(scopedKey, set);
  }
  set.add(callback);
}

function notifySubscribers(map, scopedKey, arg1, arg2) {
  const set = map.get(scopedKey);
  if (!set || set.size === 0) return;
  map.delete(scopedKey);
  for (const cb of set) {
    try {
      cb(arg1, arg2);
    } catch {
      // Never let a subscriber error break cache notifications
    }
  }
}

export async function cachedFetchWithMeta(key, fetcher, ttlOrOptions = 15000) {
  const policy = resolvePolicy(ttlOrOptions);
  const scopedKey = `${getScopePrefix()}:${key}`;

  if (!policy.forceRefresh) {
    const entry = cacheStore.get(scopedKey);
    const now = Date.now();
    if (entry) {
      if (now < entry.expiresAt) {
        stats.hits += 1;
        touchLru(scopedKey, entry);
        return { data: entry.data, isStale: false, fetchedAt: entry.fetchedAt, source: 'CACHE_FRESH' };
      }
      const canServeStale = Boolean(policy.onUpdate || policy.allowUnsubscribedSwr);
      if (canServeStale && now < entry.staleUntil) {
        stats.swrHits += 1;
        touchLru(scopedKey, entry);
        addSubscriber(swrSubscribers, scopedKey, policy.onUpdate);
        addSubscriber(swrErrorSubscribers, scopedKey, policy.onBgError);

        if (!bgRevalidating.has(scopedKey) && !inflightStore.has(scopedKey)) {
          const startClearGen = clearGen;
          const startMutationSeq = mutationSeq;
          const reqSeq = ++globalReqSeq;
          latestKeySeq.set(scopedKey, reqSeq);

          const bgPromise = Promise.resolve()
            .then(() => fetcher())
            .then((fresh) => {
              const result = storeEntry(scopedKey, fresh, policy, startClearGen, startMutationSeq, reqSeq);
              if (!result.stale) {
                if (bgRevalidating.get(scopedKey) === bgPromise) {
                  notifySubscribers(swrSubscribers, scopedKey, fresh, {
                    isStale: false,
                    fetchedAt: result.fetchedAt,
                    source: 'NETWORK',
                  });
                  swrErrorSubscribers.delete(scopedKey);
                }
              }
            })
            .catch((err) => {
              stats.bgFailures += 1;
              if (bgRevalidating.get(scopedKey) === bgPromise) {
                notifySubscribers(swrErrorSubscribers, scopedKey, err);
                swrSubscribers.delete(scopedKey);
              }
            })
            .finally(() => {
              if (bgRevalidating.get(scopedKey) === bgPromise) {
                bgRevalidating.delete(scopedKey);
              }
            });
          bgRevalidating.set(scopedKey, bgPromise);
        }
        return { data: entry.data, isStale: true, fetchedAt: entry.fetchedAt, source: 'CACHE_STALE' };
      }
      if (now >= entry.staleUntil) {
        deleteEntry(scopedKey);
      }
    }
  } else {
    stats.bypasses += 1;
  }

  if (!policy.forceRefresh && inflightStore.has(scopedKey)) {
    stats.deduped += 1;
    return inflightStore.get(scopedKey);
  }

  stats.misses += 1;
  const startClearGen = clearGen;
  const startMutationSeq = mutationSeq;
  const reqSeq = ++globalReqSeq;
  latestKeySeq.set(scopedKey, reqSeq);

  const promise = (async () => {
    try {
      const data = await fetcher();
      const result = storeEntry(scopedKey, data, policy, startClearGen, startMutationSeq, reqSeq);
      return {
        data,
        isStale: false,
        superseded: result.stale,
        fetchedAt: result.fetchedAt || Date.now(),
        source: 'NETWORK',
      };
    } finally {
      if (inflightStore.get(scopedKey) === promise) {
        inflightStore.delete(scopedKey);
      }
    }
  })();

  inflightStore.set(scopedKey, promise);
  return promise;
}

export async function cachedFetch(key, fetcher, ttlOrOptions = 15000) {
  const result = await cachedFetchWithMeta(key, fetcher, ttlOrOptions);
  if (result.superseded) {
    const err = new Error('Request was superseded by a newer request or cache invalidation.');
    err.name = 'AbortError';
    err.code = 'REQUEST_SUPERSEDED';
    err.superseded = true;
    throw err;
  }
  return result.data;
}

export function getRequestCacheStats() {
  const totalReads = stats.hits + stats.swrHits + stats.misses;
  return {
    ...stats,
    entries: cacheStore.size,
    inFlight: inflightStore.size,
    bgRevalidating: bgRevalidating.size,
    totalBytes,
    hitRatePct:
      totalReads > 0 ? Number((((stats.hits + stats.swrHits) / totalReads) * 100).toFixed(2)) : 0,
  };
}
