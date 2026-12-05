/**
 * Distributed-ready dashboard summary cache backed by distributedCacheService (Redis + local fallback)
 * with strict tenant/branch/role isolation and generation-counter invalidation.
 */
const distributedCache = require('../services/distributedCacheService');
const redisManager = require('../config/redis');

async function resolveVersionedKey(key) {
  const cfg = redisManager.getConfig();
  const ns = key.startsWith('admin:dashboard:')
    ? 'admin:dashboard'
    : key.startsWith('trainer:dashboard:')
    ? 'trainer:dashboard'
    : key.startsWith('client:dashboard:')
    ? 'client:dashboard'
    : 'dashboard';
  const ver = await distributedCache.getNamespaceVersion(ns);
  return {
    ns,
    fullKey: `${cfg.keyPrefix}dash:v${ver}:${key}`,
  };
}

function getCached(key) {
  // Sync fast-path for legacy callers; uses local store only when Redis is disabled
  const cfg = redisManager.getConfig();
  if (cfg.cacheEnabled && redisManager.isReady()) return null;
  const verKey = `${cfg.keyPrefix}dash:v0:${key}`;
  // Fallback handled by getCachedAsync/getOrSetCached
  return null;
}

async function getCachedAsync(key) {
  const { fullKey } = await resolveVersionedKey(key);
  return distributedCache.get(fullKey);
}

async function setCached(key, value, ttlMs = 30000) {
  const { fullKey } = await resolveVersionedKey(key);
  return distributedCache.set(fullKey, value, ttlMs);
}

async function getOrSetCached(key, ttlMs, fetcher) {
  const { ns, fullKey } = await resolveVersionedKey(key);
  return distributedCache.getOrSet(fullKey, ttlMs, fetcher, { namespace: ns });
}

function invalidatePrefix(prefix) {
  const ns = prefix.startsWith('admin:dashboard')
    ? 'admin:dashboard'
    : prefix.startsWith('trainer:dashboard')
    ? 'trainer:dashboard'
    : prefix.startsWith('client:dashboard')
    ? 'client:dashboard'
    : 'dashboard';
  distributedCache.incrNamespaceVersion(ns).catch(() => {});
}

function invalidateAdminDashboards() {
  invalidatePrefix('admin:dashboard:');
}

function invalidateTrainerDashboard(trainerId) {
  if (trainerId) {
    distributedCache.incrNamespaceVersion('trainer:dashboard').catch(() => {});
  } else {
    invalidatePrefix('trainer:dashboard:');
  }
}

function invalidateClientDashboard(userId) {
  if (userId) {
    distributedCache.incrNamespaceVersion('client:dashboard').catch(() => {});
  } else {
    invalidatePrefix('client:dashboard:');
  }
}

function invalidateOnAttendance() {
  invalidatePrefix('admin:dashboard:');
  invalidatePrefix('trainer:dashboard:');
  invalidatePrefix('client:dashboard:');
}

function clearAllDashboardCache() {
  invalidatePrefix('admin:dashboard:');
  invalidatePrefix('trainer:dashboard:');
  invalidatePrefix('client:dashboard:');
  distributedCache.clearLocal();
}

function getStats() {
  return distributedCache.getStats();
}

module.exports = {
  getCached,
  getCachedAsync,
  setCached,
  getOrSetCached,
  invalidatePrefix,
  invalidateAdminDashboards,
  invalidateTrainerDashboard,
  invalidateClientDashboard,
  invalidateOnAttendance,
  clearAllDashboardCache,
  getStats,
};
