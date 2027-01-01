const crypto = require('node:crypto');
const redisManager = require('../config/redis');

const MAX_PAYLOAD_BYTES = 512 * 1024;
const LOCAL_MAX_KEYS = 1500;

const localStore = new Map();
const localGenerations = new Map();
const nsMemCache = new Map(); // { ns -> { version, fetchedAt } }
const inFlight = new Map();

const LUA_RELEASE_LOCK = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

const metrics = {
  hits: 0,
  misses: 0,
  redisHits: 0,
  localHits: 0,
  swrHits: 0,
  sets: 0,
  invalidations: 0,
  errors: 0,
  evictedOrOversized: 0,
  stampedeCoalesced: 0,
  lockAcquired: 0,
  lockContention: 0,
};

function canonicalizeParams(params = {}) {
  const keys = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort();
  const obj = {};
  for (const k of keys) obj[k] = params[k];
  return JSON.stringify(obj);
}

function buildKey({ schemaVersion = 'v1', tenantId = 'GLOBAL', branchScope = 'ALL', resource, params = {} }) {
  const cfg = redisManager.getConfig();
  const hash = crypto.createHash('sha256').update(canonicalizeParams(params)).digest('hex').slice(0, 16);
  return `${cfg.keyPrefix}${schemaVersion}:${tenantId}:${branchScope}:${resource}:${hash}`;
}

function generateUniqueEpoch() {
  return `${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
}

async function getNamespaceVersion(namespace) {
  const cachedNs = nsMemCache.get(namespace);
  if (cachedNs && Date.now() - cachedNs.fetchedAt < 750) {
    return cachedNs.version;
  }

  const cfg = redisManager.getConfig();
  const client = redisManager.getClient();
  const nsKey = `${cfg.keyPrefix}nsver:${namespace}`;
  const localEpoch = localGenerations.get(namespace) || null;

  if (cfg.cacheEnabled && client && client.status === 'ready') {
    try {
      const redisEpoch = await client.get(nsKey);
      if (redisEpoch) {
        // Only accept Redis epoch as-is; it is globally unique per rotation.
        nsMemCache.set(namespace, { version: redisEpoch, fetchedAt: Date.now() });
        localGenerations.set(namespace, redisEpoch);
        return redisEpoch;
      }
      // Key missing (first access, Redis restart, or eviction).
      // Atomically seed with a brand-new unique epoch using SET ... NX so we never
      // collide with previously cached keys and never overwrite a concurrent instance's epoch.
      const seedEpoch = generateUniqueEpoch();
      const setOk = await client.set(nsKey, seedEpoch, 'NX');
      const finalEpoch = setOk === 'OK' ? seedEpoch : (await client.get(nsKey)) || seedEpoch;
      nsMemCache.set(namespace, { version: finalEpoch, fetchedAt: Date.now() });
      localGenerations.set(namespace, finalEpoch);
      return finalEpoch;
    } catch {
      metrics.errors += 1;
    }
  }

  if (localEpoch) return localEpoch;
  const fallbackEpoch = generateUniqueEpoch();
  localGenerations.set(namespace, fallbackEpoch);
  return fallbackEpoch;
}

async function incrNamespaceVersion(namespace) {
  metrics.invalidations += 1;
  const nextEpoch = generateUniqueEpoch();
  localGenerations.set(namespace, nextEpoch);
  nsMemCache.delete(namespace);

  const nsParts = String(namespace || '').split(':');
  const nsResource = nsParts.length >= 2 ? nsParts[0] : '';
  const nsTenant = nsParts.length >= 2 ? nsParts.slice(1).join(':') : '';

  for (const k of localStore.keys()) {
    const directMatch = k.includes(`:${namespace}:`) || k.includes(namespace);
    const registryMatch =
      nsResource && nsTenant && k.includes(`:${nsTenant}:`) && k.includes(`:${nsResource}:`);
    if (directMatch || registryMatch) {
      localStore.delete(k);
    }
  }

  const cfg = redisManager.getConfig();
  const client = redisManager.getClient();
  if (cfg.cacheEnabled && client && client.status === 'ready') {
    try {
      await client.set(`${cfg.keyPrefix}nsver:${namespace}`, nextEpoch);
      nsMemCache.set(namespace, { version: nextEpoch, fetchedAt: Date.now() });
      return nextEpoch;
    } catch {
      metrics.errors += 1;
    }
  }
  return nextEpoch;
}

function getLocalEntry(key, { allowStale = false } = {}) {
  const entry = localStore.get(key);
  if (!entry) return null;
  const now = Date.now();
  if (now <= entry.expiresAt) {
    return { value: entry.value, isStale: false };
  }
  if (allowStale && entry.staleUntil && now <= entry.staleUntil) {
    return { value: entry.value, isStale: true };
  }
  localStore.delete(key);
  return null;
}

function setLocal(key, value, ttlMs, { l1TtlMs = null, swrMs = 0 } = {}) {
  if (localStore.size >= LOCAL_MAX_KEYS) {
    const firstKey = localStore.keys().next().value;
    if (firstKey) localStore.delete(firstKey);
  }
  const effectiveL1 = l1TtlMs ? Math.min(ttlMs, l1TtlMs) : ttlMs;
  const now = Date.now();
  localStore.set(key, {
    value,
    expiresAt: now + effectiveL1,
    staleUntil: swrMs > 0 ? now + effectiveL1 + swrMs : 0,
  });
}

async function get(key, { useL1 = false, swrMs = 0 } = {}) {
  if (useL1) {
    const l1 = getLocalEntry(key, { allowStale: swrMs > 0 });
    if (l1 && !l1.isStale) {
      metrics.hits += 1;
      metrics.localHits += 1;
      return l1.value;
    }
  }

  const cfg = redisManager.getConfig();
  const client = redisManager.getClient();

  if (cfg.cacheEnabled && client && client.status === 'ready') {
    try {
      const raw = await client.get(key);
      if (raw !== null) {
        try {
          const parsed = JSON.parse(raw);
          metrics.hits += 1;
          metrics.redisHits += 1;
          if (useL1) {
            setLocal(key, parsed, 2500, { l1TtlMs: 2500, swrMs });
          }
          return parsed;
        } catch {
          await client.del(key).catch(() => {});
        }
      }
      metrics.misses += 1;
      return null;
    } catch {
      metrics.errors += 1;
    }
  }

  const localEntry = getLocalEntry(key);
  if (localEntry !== null) {
    metrics.hits += 1;
    metrics.localHits += 1;
    return localEntry.value;
  }
  metrics.misses += 1;
  return null;
}

async function set(
  key,
  value,
  ttlMs = 30000,
  { l1TtlMs = 2500, swrMs = 0, maxPayloadBytes = MAX_PAYLOAD_BYTES } = {}
) {
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return false;
  }
  const effectiveMaxBytes = Math.min(
    MAX_PAYLOAD_BYTES,
    Number.isFinite(Number(maxPayloadBytes)) && Number(maxPayloadBytes) > 0
      ? Number(maxPayloadBytes)
      : MAX_PAYLOAD_BYTES
  );
  if (Buffer.byteLength(serialized, 'utf8') > effectiveMaxBytes) {
    metrics.evictedOrOversized += 1;
    return false;
  }

  const jitter = Math.floor(ttlMs * 0.1 * Math.random());
  const effectiveTtlMs = Math.max(1000, ttlMs + jitter);

  metrics.sets += 1;
  setLocal(key, value, effectiveTtlMs, { l1TtlMs, swrMs });

  const cfg = redisManager.getConfig();
  const client = redisManager.getClient();
  if (cfg.cacheEnabled && client && client.status === 'ready') {
    try {
      await client.set(key, serialized, 'PX', effectiveTtlMs);
      return true;
    } catch {
      metrics.errors += 1;
    }
  }
  return true;
}

async function del(key) {
  metrics.invalidations += 1;
  localStore.delete(key);
  const cfg = redisManager.getConfig();
  const client = redisManager.getClient();
  if (cfg.cacheEnabled && client && client.status === 'ready') {
    try {
      await client.del(key);
    } catch {
      metrics.errors += 1;
    }
  }
}

async function acquireLock(lockKey, lockTtlMs = 8000) {
  const cfg = redisManager.getConfig();
  const client = redisManager.getClient();
  if (!cfg.cacheEnabled || !client || client.status !== 'ready') {
    return null;
  }
  const token = crypto.randomBytes(12).toString('hex');
  try {
    const ok = await client.set(lockKey, token, 'PX', lockTtlMs, 'NX');
    if (ok === 'OK') {
      metrics.lockAcquired += 1;
      return token;
    }
    metrics.lockContention += 1;
    return false;
  } catch {
    return null;
  }
}

async function releaseLock(lockKey, token) {
  if (!token) return;
  const client = redisManager.getClient();
  if (!client || client.status !== 'ready') return;
  try {
    await client.eval(LUA_RELEASE_LOCK, 1, lockKey, token);
  } catch {
    // Lock expires automatically via PX
  }
}

/**
 * Stampede-protected cache-aside retrieval with:
 * - Optional L1 micro-cache & stale-while-revalidate (for non-authoritative read summaries)
 * - In-process single-flight coalescing
 * - Optional distributed Redis lock with bounded wait + ownership-aware release
 * - Generation-counter stale-refill guard
 */
async function getOrSet(
  key,
  ttlMs,
  fetcher,
  {
    namespace = null,
    useL1 = false,
    l1TtlMs = 2500,
    swrMs = 0,
    distributedLock = false,
    lockTtlMs = 8000,
    lockWaitMs = 450,
    maxPayloadBytes = MAX_PAYLOAD_BYTES,
    onOutcome = null,
  } = {}
) {
  const report = (outcome) => {
    if (typeof onOutcome === 'function') {
      try { onOutcome(outcome); } catch {}
    }
  };

  // Emergency complete cache bypass (skips both L1 and Redis L2)
  if (process.env.CACHE_BYPASS_ALL === 'true') {
    report('BYPASS');
    return fetcher();
  }

  if (useL1) {
    const l1 = getLocalEntry(key, { allowStale: swrMs > 0 });
    if (l1 && !l1.isStale) {
      metrics.hits += 1;
      metrics.localHits += 1;
      report('L1_HIT');
      return l1.value;
    }
    if (l1 && l1.isStale) {
      metrics.hits += 1;
      metrics.swrHits += 1;
      report('SWR_HIT');
      // Trigger non-blocking background refresh
      if (!inFlight.has(key)) {
        const bg = (async () => {
          const startGen = namespace ? await getNamespaceVersion(namespace) : null;
          const fresh = await fetcher();
          if (fresh !== undefined && fresh !== null) {
            const endGen = namespace ? await getNamespaceVersion(namespace) : null;
            if (startGen === endGen) {
              await set(key, fresh, ttlMs, { l1TtlMs, swrMs, maxPayloadBytes });
            }
          }
        })()
          .catch(() => {})
          .finally(() => inFlight.delete(key));
        inFlight.set(key, bg);
      }
      return l1.value;
    }
  }

  const existing = await get(key, { useL1: false });
  if (existing !== null) {
    if (useL1) setLocal(key, existing, ttlMs, { l1TtlMs, swrMs });
    report('L2_HIT');
    return existing;
  }

  if (inFlight.has(key)) {
    metrics.stampedeCoalesced += 1;
    report('COALESCED');
    return inFlight.get(key);
  }

  const promise = (async () => {
    const lockKey = `${key}:lock`;
    let lockToken = null;
    if (distributedLock) {
      lockToken = await acquireLock(lockKey, lockTtlMs);
      if (lockToken === false) {
        // Another worker/process is rebuilding; wait briefly then re-check Redis
        const deadline = Date.now() + lockWaitMs;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 40 + Math.floor(Math.random() * 25)));
          const populated = await get(key, { useL1: false });
          if (populated !== null) {
            if (useL1) setLocal(key, populated, ttlMs, { l1TtlMs, swrMs });
            report('L2_HIT');
            return populated;
          }
        }
      }
    }

    try {
      const startGen = namespace ? await getNamespaceVersion(namespace) : null;
      const val = await fetcher();
      if (val !== undefined && val !== null) {
        const endGen = namespace ? await getNamespaceVersion(namespace) : null;
        if (startGen === endGen) {
          const stored = await set(key, val, ttlMs, { l1TtlMs, swrMs, maxPayloadBytes });
          report(stored ? 'MISS' : 'OVERSIZED');
        } else {
          report('MISS');
        }
      } else {
        report('MISS');
      }
      return val;
    } finally {
      if (lockToken) {
        await releaseLock(lockKey, lockToken);
      }
    }
  })().finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, promise);
  return promise;
}

function getStats() {
  const total = metrics.hits + metrics.misses;
  return {
    ...metrics,
    hitRatePct: total > 0 ? Number(((metrics.hits / total) * 100).toFixed(2)) : 0,
    localSize: localStore.size,
    inFlightSize: inFlight.size,
    redisReady: redisManager.isReady(),
  };
}

function clearLocal() {
  localStore.clear();
  localGenerations.clear();
  nsMemCache.clear();
}

async function flushAll() {
  clearLocal();
  const cfg = redisManager.getConfig();
  if (!cfg.enabled || !cfg.url) {
    return {
      status: 'DISABLED',
      completed: true,
      deletedCount: 0,
      failedBatchCount: 0,
      iterations: 0,
      partial: false,
    };
  }
  const client = redisManager.getClient();
  if (!client || client.status !== 'ready') {
    return {
      status: 'UNAVAILABLE',
      completed: false,
      deletedCount: 0,
      failedBatchCount: 0,
      iterations: 0,
      partial: false,
    };
  }

  // Strictly positive allowlist of disposable cache value keys using non-blocking SCAN + UNLINK.
  // Deliberately excludes nsver:* (generation counters) so concurrent reads/writes can never
  // reset a namespace version to 0 and re-expose stale entries.
  // Never touches BullMQ queues, auth keys, rate-limit buckets, platform settings, or other envs.
  const prefix = cfg.keyPrefix;
  const ALLOWED_CACHE_PREFIXES = [
    `${prefix}dash:`,
    `${prefix}v1:`,
    `${prefix}v1_g`,
    `${prefix}v2:`,
    `${prefix}v2_g`,
  ];
  const pattern = `${prefix}*`;
  let cursor = '0';
  let iterations = 0;
  let deletedCount = 0;
  let failedBatchCount = 0;
  const MAX_ITERATIONS = 500;

  try {
    do {
      const [nextCursor, keys] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
      cursor = nextCursor;
      iterations += 1;

      const safeKeys = (keys || []).filter((k) =>
        ALLOWED_CACHE_PREFIXES.some((allowed) => k.startsWith(allowed))
      );

      if (safeKeys.length > 0) {
        let batchDeleted = false;
        if (typeof client.unlink === 'function') {
          try {
            const n = await client.unlink(...safeKeys);
            deletedCount += Number(n) || 0;
            batchDeleted = true;
          } catch {
            // Fall through to DEL fallback
          }
        }
        if (!batchDeleted) {
          try {
            const n = await client.del(...safeKeys);
            deletedCount += Number(n) || 0;
          } catch {
            failedBatchCount += 1;
            metrics.errors += 1;
          }
        }
      }
    } while (cursor !== '0' && iterations < MAX_ITERATIONS);

    const partial = cursor !== '0' || failedBatchCount > 0;
    const status =
      failedBatchCount > 0 && deletedCount === 0
        ? 'FAILED'
        : partial
          ? 'PARTIAL'
          : 'COMPLETED';
    return { status, completed: status === 'COMPLETED', deletedCount, failedBatchCount, iterations, partial };
  } catch (err) {
    metrics.errors += 1;
    return {
      status: deletedCount > 0 ? 'PARTIAL' : 'FAILED',
      completed: false,
      deletedCount,
      failedBatchCount: failedBatchCount + 1,
      iterations,
      partial: deletedCount > 0,
      error: err?.message || 'SCAN failed',
    };
  }
}

module.exports = {
  buildKey,
  get,
  set,
  del,
  getOrSet,
  getNamespaceVersion,
  incrNamespaceVersion,
  getStats,
  clearLocal,
  flushAll,
};
