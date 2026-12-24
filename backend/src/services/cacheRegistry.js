/**
 * Centralized Domain Cache Policy Registry for GymOS Phase 2.
 * Reuses distributedCacheService (L1 + Redis L2 + SWR + Lua lock + namespace generation counters).
 * Redis remains a disposable optimization layer; MongoDB is always authoritative.
 */
const distributedCache = require('./distributedCacheService');

const CACHE_POLICIES = {
  BRANCHES: {
    resource: 'branches',
    schemaVersion: 'v1',
    ttlMs: 10 * 60 * 1000, // 10 min
    l1TtlMs: 30 * 1000,
    swrMs: 60 * 1000,
    distributedLock: true,
    maxPayloadBytes: 128 * 1024,
  },
  MEMBERSHIP_PLANS: {
    resource: 'membership_plans',
    schemaVersion: 'v1',
    ttlMs: 5 * 60 * 1000, // 5 min
    l1TtlMs: 20 * 1000,
    swrMs: 60 * 1000,
    distributedLock: true,
    maxPayloadBytes: 256 * 1024,
  },
  MEMBER_STATS: {
    resource: 'member_stats',
    schemaVersion: 'v1',
    ttlMs: 25 * 1000, // 25s
    l1TtlMs: 3 * 1000,
    swrMs: 10 * 1000,
    distributedLock: true,
    maxPayloadBytes: 128 * 1024,
  },
  EMPLOYEE_STATS: {
    resource: 'employee_stats',
    schemaVersion: 'v1',
    ttlMs: 45 * 1000, // 45s
    l1TtlMs: 5 * 1000,
    swrMs: 15 * 1000,
    distributedLock: false,
    maxPayloadBytes: 128 * 1024,
  },
  ATTENDANCE_SUMMARY: {
    resource: 'attendance_summary',
    schemaVersion: 'v1',
    ttlMs: 20 * 1000, // 20s
    l1TtlMs: 3 * 1000,
    swrMs: 10 * 1000,
    distributedLock: true,
    maxPayloadBytes: 256 * 1024,
  },
  MEMBERSHIP_SUMMARY: {
    resource: 'membership_summary',
    schemaVersion: 'v1',
    ttlMs: 30 * 1000, // 30s
    l1TtlMs: 3 * 1000,
    swrMs: 10 * 1000,
    distributedLock: true,
    maxPayloadBytes: 256 * 1024,
  },
  FINANCE_SUMMARY: {
    resource: 'finance_summary',
    schemaVersion: 'v1',
    ttlMs: 45 * 1000, // 45s
    l1TtlMs: 5 * 1000,
    swrMs: 15 * 1000,
    distributedLock: true,
    maxPayloadBytes: 256 * 1024,
  },
  BIOMETRIC_CATALOG: {
    resource: 'biometric_catalog',
    schemaVersion: 'v1',
    ttlMs: 15 * 60 * 1000, // 15 min (static catalog)
    l1TtlMs: 60 * 1000,
    swrMs: 120 * 1000,
    distributedLock: false,
    maxPayloadBytes: 128 * 1024,
  },
  PLATFORM_OVERVIEW: {
    resource: 'platform_overview',
    schemaVersion: 'v1',
    ttlMs: 60 * 1000, // 60s (isolated strictly under PLATFORM namespace)
    l1TtlMs: 10 * 1000,
    swrMs: 30 * 1000,
    distributedLock: true,
    maxPayloadBytes: 256 * 1024,
  },
  PLATFORM_ANALYTICS: {
    resource: 'platform_analytics',
    schemaVersion: 'v1',
    ttlMs: 90 * 1000, // 90s
    l1TtlMs: 10 * 1000,
    swrMs: 30 * 1000,
    distributedLock: true,
    maxPayloadBytes: 256 * 1024,
  },
};

// Fixed-cardinality per-resource observability counters (no tenant/user/PII labels)
const resourceStats = {};
for (const key of Object.keys(CACHE_POLICIES)) {
  resourceStats[key] = {
    hits: 0,
    l1Hits: 0,
    l2Hits: 0,
    swrHits: 0,
    misses: 0,
    coalesced: 0,
    bypasses: 0,
    oversized: 0,
    invalidations: 0,
  };
}

const PUBLIC_OR_PLATFORM_POLICIES = new Set([
  'BIOMETRIC_CATALOG',
  'PLATFORM_OVERVIEW',
  'PLATFORM_ANALYTICS',
]);

function getPolicy(policyKey) {
  const policy = CACHE_POLICIES[policyKey];
  if (!policy) {
    throw new Error(`[cacheRegistry] Unknown cache policy: ${policyKey}`);
  }
  return policy;
}

function getNamespace(policyKey, tenantId = null) {
  const policy = getPolicy(policyKey);
  if (policyKey.startsWith('PLATFORM_')) {
    return `platform:${policy.resource}`;
  }
  return `${policy.resource}:${tenantId ? String(tenantId) : 'GLOBAL'}`;
}

async function getOrSetDomain(
  policyKey,
  { tenantId = null, branchScope = 'ALL', roleScope = null, params = {} } = {},
  fetcher
) {
  const policy = getPolicy(policyKey);
  const stat = resourceStats[policyKey];

  // Emergency complete bypass (skips both L1 and Redis L2)
  if (process.env.CACHE_BYPASS_ALL === 'true') {
    if (stat) stat.bypasses += 1;
    return fetcher();
  }

  // Never allow tenant-scoped policies to silently fall back to GLOBAL when tenantId is missing
  if (!PUBLIC_OR_PLATFORM_POLICIES.has(policyKey) && (!tenantId || String(tenantId) === 'GLOBAL')) {
    if (stat) stat.bypasses += 1;
    return fetcher();
  }

  const effectiveTenant = policyKey.startsWith('PLATFORM_')
    ? 'PLATFORM'
    : policyKey === 'BIOMETRIC_CATALOG'
      ? 'GLOBAL'
      : String(tenantId);
  const ns = getNamespace(policyKey, effectiveTenant);
  const ver = await distributedCache.getNamespaceVersion(ns);

  const keyParams = roleScope ? { ...params, _roleScope: String(roleScope) } : params;
  const fullKey = distributedCache.buildKey({
    schemaVersion: `${policy.schemaVersion}_g${ver}`,
    tenantId: effectiveTenant,
    branchScope: String(branchScope || 'ALL'),
    resource: policy.resource,
    params: keyParams,
  });

  return distributedCache.getOrSet(fullKey, policy.ttlMs, fetcher, {
    namespace: ns,
    useL1: true,
    l1TtlMs: policy.l1TtlMs,
    swrMs: policy.swrMs,
    distributedLock: policy.distributedLock,
    maxPayloadBytes: policy.maxPayloadBytes,
    onOutcome: (outcome) => {
      if (!stat) return;
      if (outcome === 'L1_HIT') {
        stat.hits += 1;
        stat.l1Hits += 1;
      } else if (outcome === 'L2_HIT') {
        stat.hits += 1;
        stat.l2Hits += 1;
      } else if (outcome === 'SWR_HIT') {
        stat.hits += 1;
        stat.swrHits += 1;
      } else if (outcome === 'COALESCED') {
        stat.coalesced += 1;
      } else if (outcome === 'OVERSIZED') {
        stat.misses += 1;
        stat.oversized += 1;
      } else if (outcome === 'BYPASS') {
        stat.bypasses += 1;
      } else {
        stat.misses += 1;
      }
    },
  });
}

function invalidateDomain(policyKey, tenantId = null) {
  const ns = getNamespace(policyKey, tenantId);
  if (resourceStats[policyKey]) {
    resourceStats[policyKey].invalidations += 1;
  }
  return distributedCache.incrNamespaceVersion(ns).catch(() => null);
}

function invalidateDomains(policyKeys = [], tenantId = null) {
  return Promise.allSettled(policyKeys.map((k) => invalidateDomain(k, tenantId)));
}

function getRegistryStats() {
  const summary = {};
  for (const [k, s] of Object.entries(resourceStats)) {
    const total = s.hits + s.misses;
    summary[k] = {
      ...s,
      hitRatePct: total > 0 ? Number(((s.hits / total) * 100).toFixed(2)) : 0,
    };
  }
  return summary;
}

module.exports = {
  CACHE_POLICIES,
  getOrSetDomain,
  invalidateDomain,
  invalidateDomains,
  getRegistryStats,
};
