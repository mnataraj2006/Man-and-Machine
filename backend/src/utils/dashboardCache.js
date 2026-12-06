/**
 * Distributed-ready dashboard summary cache backed by distributedCacheService (Redis + L1 micro-cache)
 * with strict tenant/branch/role isolation and tenant-scoped generation-counter invalidation.
 */
const distributedCache = require('../services/distributedCacheService');
const redisManager = require('../config/redis');

function extractNamespace(key = '') {
  const parts = String(key).split(':');
  // Expected formats:
  // admin:dashboard:<tenantId>:...
  // trainer:dashboard:<tenantId>:...
  // client:dashboard:<tenantId>:...
  if (parts.length >= 3 && ['admin', 'trainer', 'client'].includes(parts[0]) && parts[1] === 'dashboard') {
    return `${parts[0]}:dashboard:${parts[2] || 'GLOBAL'}`;
  }
  if (key.startsWith('admin:dashboard:')) return 'admin:dashboard';
  if (key.startsWith('trainer:dashboard:')) return 'trainer:dashboard';
  if (key.startsWith('client:dashboard:')) return 'client:dashboard';
  return 'dashboard';
}

async function resolveVersionedKey(key) {
  const cfg = redisManager.getConfig();
  const ns = extractNamespace(key);
  const ver = await distributedCache.getNamespaceVersion(ns);
  return {
    ns,
    fullKey: `${cfg.keyPrefix}dash:v${ver}:${key}`,
  };
}

function getCached() {
  return null;
}

async function getCachedAsync(key) {
  const { fullKey } = await resolveVersionedKey(key);
  return distributedCache.get(fullKey, { useL1: true });
}

async function setCached(key, value, ttlMs = 30000) {
  const { fullKey } = await resolveVersionedKey(key);
  return distributedCache.set(fullKey, value, ttlMs, { l1TtlMs: 2500, swrMs: 10000 });
}

async function getOrSetCached(key, ttlMs, fetcher, options = {}) {
  const { ns, fullKey } = await resolveVersionedKey(key);
  return distributedCache.getOrSet(fullKey, ttlMs, fetcher, {
    namespace: ns,
    useL1: options.useL1 !== false,
    l1TtlMs: options.l1TtlMs ?? 2500,
    swrMs: options.swrMs ?? 15000,
    distributedLock: options.distributedLock !== false,
  });
}

function invalidatePrefix(prefix, tenantId = null) {
  const base = prefix.startsWith('admin:dashboard')
    ? 'admin:dashboard'
    : prefix.startsWith('trainer:dashboard')
    ? 'trainer:dashboard'
    : prefix.startsWith('client:dashboard')
    ? 'client:dashboard'
    : 'dashboard';
  const ns = tenantId ? `${base}:${String(tenantId)}` : base;
  distributedCache.incrNamespaceVersion(ns).catch(() => {});
}

function invalidateAdminDashboards(tenantId = null) {
  invalidatePrefix('admin:dashboard:', tenantId);
}

function invalidateTrainerDashboard(trainerId, tenantId = null) {
  if (tenantId) {
    distributedCache.incrNamespaceVersion(`trainer:dashboard:${String(tenantId)}`).catch(() => {});
  } else if (trainerId) {
    distributedCache.incrNamespaceVersion('trainer:dashboard').catch(() => {});
  } else {
    invalidatePrefix('trainer:dashboard:');
  }
}

function invalidateClientDashboard(userId, tenantId = null) {
  if (tenantId) {
    distributedCache.incrNamespaceVersion(`client:dashboard:${String(tenantId)}`).catch(() => {});
  } else if (userId) {
    distributedCache.incrNamespaceVersion('client:dashboard').catch(() => {});
  } else {
    invalidatePrefix('client:dashboard:');
  }
}

function invalidateOnAttendance(tenantId = null) {
  invalidatePrefix('admin:dashboard:', tenantId);
  invalidatePrefix('trainer:dashboard:', tenantId);
  invalidatePrefix('client:dashboard:', tenantId);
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
