const crypto = require('node:crypto');
const redisManager = require('../config/redis');

const MAX_PAYLOAD_BYTES = 512 * 1024;
const LOCAL_MAX_KEYS = 1000;

const localStore = new Map();
const localGenerations = new Map();
const inFlight = new Map();

const metrics = {
  hits: 0,
  misses: 0,
  redisHits: 0,
  localHits: 0,
  sets: 0,
  invalidations: 0,
  errors: 0,
  evictedOrOversized: 0,
  stampedeCoalesced: 0,
};

function canonicalizeParams(params = {}) {
  const keys = Object.keys(params).filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '').sort();
  const obj = {};
  for (const k of keys) obj[k] = params[k];
  return JSON.stringify(obj);
}

function buildKey({ schemaVersion = 'v1', tenantId = 'GLOBAL', branchScope = 'ALL', resource, params = {} }) {
  const cfg = redisManager.getConfig();
  const hash = crypto.createHash('sha256').update(canonicalizeParams(params)).digest('hex').slice(0, 16);
  return `${cfg.keyPrefix}${schemaVersion}:${tenantId}:${branchScope}:${resource}:${hash}`;
}

async function getNamespaceVersion(namespace) {
  const cfg = redisManager.getConfig();
  const client = redisManager.getClient();
  if (cfg.cacheEnabled && client && client.status === 'ready') {
    try {
      const v = await client.get(`${cfg.keyPrefix}nsver:${namespace}`);
      return Number(v || 0);
    } catch {
      metrics.errors += 1;
    }
  }
  return localGenerations.get(namespace) || 0;
}

async function incrNamespaceVersion(namespace) {
  metrics.invalidations += 1;
  const nextLocal = (localGenerations.get(namespace) || 0) + 1;
  localGenerations.set(namespace, nextLocal);

  // Also clear matching local entries
  for (const k of localStore.keys()) {
    if (k.includes(`:${namespace}:`) || k.startsWith(namespace)) {
      localStore.delete(k);
    }
  }

  const cfg = redisManager.getConfig();
  const client = redisManager.getClient();
  if (cfg.cacheEnabled && client && client.status === 'ready') {
    try {
      return await client.incr(`${cfg.keyPrefix}nsver:${namespace}`);
    } catch {
      metrics.errors += 1;
    }
  }
  return nextLocal;
}

function getLocal(key) {
  const entry = localStore.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    localStore.delete(key);
    return null;
  }
  return entry.value;
}

function setLocal(key, value, ttlMs) {
  if (localStore.size >= LOCAL_MAX_KEYS) {
    const firstKey = localStore.keys().next().value;
    if (firstKey) localStore.delete(firstKey);
  }
  localStore.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function get(key) {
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
          return parsed;
        } catch {
          // Corrupted cache entry: self-heal by deleting
          await client.del(key).catch(() => {});
        }
      }
      metrics.misses += 1;
      return null;
    } catch {
      metrics.errors += 1;
    }
  }

  const localVal = getLocal(key);
  if (localVal !== null) {
    metrics.hits += 1;
    metrics.localHits += 1;
    return localVal;
  }
  metrics.misses += 1;
  return null;
}

async function set(key, value, ttlMs = 30000) {
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return false;
  }
  if (Buffer.byteLength(serialized, 'utf8') > MAX_PAYLOAD_BYTES) {
    metrics.evictedOrOversized += 1;
    return false;
  }

  // Add +/-10% TTL jitter to prevent synchronized expirations
  const jitter = Math.floor(ttlMs * 0.1 * Math.random());
  const effectiveTtlMs = Math.max(1000, ttlMs + jitter);

  metrics.sets += 1;
  setLocal(key, value, effectiveTtlMs);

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

/**
 * Stampede-protected cache-aside retrieval with generation-counter stale-refill guard.
 */
async function getOrSet(key, ttlMs, fetcher, { namespace = null } = {}) {
  const existing = await get(key);
  if (existing !== null) return existing;

  if (inFlight.has(key)) {
    metrics.stampedeCoalesced += 1;
    return inFlight.get(key);
  }

  const promise = (async () => {
    const startGen = namespace ? await getNamespaceVersion(namespace) : null;
    const val = await fetcher();
    if (val !== undefined && val !== null) {
      const endGen = namespace ? await getNamespaceVersion(namespace) : null;
      // Do not write stale result if invalidation occurred mid-fetch
      if (startGen === endGen) {
        await set(key, val, ttlMs);
      }
    }
    return val;
  })().finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, promise);
  return promise;
}

function clearLocal() {
  localStore.clear();
  localGenerations.clear();
}

function getStats() {
  const total = metrics.hits + metrics.misses;
  return {
    ...metrics,
    hitRatioPct: total > 0 ? Number(((metrics.hits / total) * 100).toFixed(2)) : 0,
    localSize: localStore.size,
  };
}

module.exports = {
  buildKey,
  getNamespaceVersion,
  incrNamespaceVersion,
  get,
  set,
  del,
  getOrSet,
  clearLocal,
  getStats,
};
