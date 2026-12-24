const assert = require('node:assert/strict');
const { RedisMemoryServer } = require('redis-memory-server');
const redisManager = require('../config/redis');
const distributedCache = require('../services/distributedCacheService');
const cacheRegistry = require('../services/cacheRegistry');

async function run() {
  const redisServer = new RedisMemoryServer();
  const host = await redisServer.getHost();
  const port = await redisServer.getPort();
  process.env.REDIS_ENABLED = 'true';
  process.env.REDIS_URL = `redis://${host}:${port}`;
  process.env.REDIS_CACHE_ENABLED = 'true';
  process.env.REDIS_KEY_PREFIX = 'gymos:phase2test:';
  redisManager.initRedis();
  await new Promise((r) => setTimeout(r, 300));

  try {
    // 1. Cold load -> Warm hit (MEMBERSHIP_PLANS)
    let dbCalls = 0;
    const t0Cold = performance.now();
    const r1 = await cacheRegistry.getOrSetDomain(
      'MEMBERSHIP_PLANS',
      { tenantId: 'tenantA', branchScope: 'branch1', params: { catalog: 'all' } },
      async () => {
        dbCalls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return [{ name: 'Gold Plan', price: 1500 }];
      }
    );
    const coldMs = performance.now() - t0Cold;
    const t0Warm = performance.now();
    const r2 = await cacheRegistry.getOrSetDomain(
      'MEMBERSHIP_PLANS',
      { tenantId: 'tenantA', branchScope: 'branch1', params: { catalog: 'all' } },
      async () => {
        dbCalls += 1;
        return [{ name: 'SHOULD NOT RUN' }];
      }
    );
    const warmMs = performance.now() - t0Warm;
    assert.equal(dbCalls, 1, 'Second read must hit cache');
    assert.deepEqual(r1, r2);

    // 2. Tenant isolation
    const rTenantB = await cacheRegistry.getOrSetDomain(
      'MEMBERSHIP_PLANS',
      { tenantId: 'tenantB', branchScope: 'branch1', params: { catalog: 'all' } },
      async () => [{ name: 'Tenant B Plan', price: 2000 }]
    );
    assert.equal(rTenantB[0].name, 'Tenant B Plan', 'Different tenants must stay isolated');

    // 3. Branch isolation
    const rBranch2 = await cacheRegistry.getOrSetDomain(
      'MEMBERSHIP_PLANS',
      { tenantId: 'tenantA', branchScope: 'branch2', params: { catalog: 'all' } },
      async () => [{ name: 'Branch 2 Plan', price: 1800 }]
    );
    assert.equal(rBranch2[0].name, 'Branch 2 Plan', 'Different branches must stay isolated');

    // 4. Platform namespace isolation (ignores tenantId)
    const p1 = await cacheRegistry.getOrSetDomain(
      'PLATFORM_OVERVIEW',
      { tenantId: 'tenantA', params: { days: 30 } },
      async () => ({ totalTenants: 10 })
    );
    const p2 = await cacheRegistry.getOrSetDomain(
      'PLATFORM_OVERVIEW',
      { tenantId: 'tenantB', params: { days: 30 } },
      async () => ({ totalTenants: 999 })
    );
    assert.equal(p2.totalTenants, 10, 'Platform cache uses isolated PLATFORM namespace');

    // 5. Domain-specific invalidation does not affect other domains or tenants
    await cacheRegistry.getOrSetDomain(
      'FINANCE_SUMMARY',
      { tenantId: 'tenantA', branchScope: 'ALL', params: { range: 'month' } },
      async () => ({ collected: 50000 })
    );
    await cacheRegistry.invalidateDomain('MEMBERSHIP_PLANS', 'tenantA');

    // tenantA MEMBERSHIP_PLANS must reload
    const r1After = await cacheRegistry.getOrSetDomain(
      'MEMBERSHIP_PLANS',
      { tenantId: 'tenantA', branchScope: 'branch1', params: { catalog: 'all' } },
      async () => [{ name: 'Gold Plan v2', price: 1700 }]
    );
    assert.equal(r1After[0].name, 'Gold Plan v2', 'Invalidated domain must reload');

    // tenantB MEMBERSHIP_PLANS must remain cached
    const rTenantBAfter = await cacheRegistry.getOrSetDomain(
      'MEMBERSHIP_PLANS',
      { tenantId: 'tenantB', branchScope: 'branch1', params: { catalog: 'all' } },
      async () => [{ name: 'SHOULD STAY CACHED' }]
    );
    assert.equal(rTenantBAfter[0].name, 'Tenant B Plan', 'Other tenant cache must not be invalidated');

    // tenantA FINANCE_SUMMARY must remain cached
    const finAfter = await cacheRegistry.getOrSetDomain(
      'FINANCE_SUMMARY',
      { tenantId: 'tenantA', branchScope: 'ALL', params: { range: 'month' } },
      async () => ({ collected: 999999 })
    );
    assert.equal(finAfter.collected, 50000, 'Unrelated domain must not be invalidated');

    // 6. Verify per-domain observability stats
    const stats = cacheRegistry.getRegistryStats();
    assert.ok(stats.MEMBERSHIP_PLANS.hits >= 2, 'Expected hits recorded for MEMBERSHIP_PLANS');
    assert.ok(stats.MEMBERSHIP_PLANS.invalidations >= 1, 'Expected invalidation recorded');

    // 7. Verify per-domain maxPayloadBytes enforcement (128KB for BRANCHES)
    const oversizedBlob = 'x'.repeat(140 * 1024);
    const overRes = await cacheRegistry.getOrSetDomain(
      'BRANCHES',
      { tenantId: 'tenantBig', branchScope: 'ALL', params: { size: 'big' } },
      async () => ({ data: oversizedBlob })
    );
    assert.equal(overRes.data.length, 140 * 1024, 'Oversized response must still be returned to caller');
    assert.ok(cacheRegistry.getRegistryStats().BRANCHES.oversized >= 1, 'Oversized payload must be counted per domain');

    // 8. Verify namespace generation eviction + simulated backend restart safety
    // Old cached entries must NEVER become reachable again even after nsver eviction AND local memory wipe.
    const e1 = await cacheRegistry.getOrSetDomain(
      'MEMBER_STATS',
      { tenantId: 'tenantEvict', branchScope: 'ALL', params: {} },
      async () => ({ count: 100 })
    );
    assert.equal(e1.count, 100);
    await cacheRegistry.invalidateDomain('MEMBER_STATS', 'tenantEvict');
    const client = redisManager.getClient();
    await client.del('gymos:phase2test:nsver:member_stats:tenantEvict');
    // Simulate full backend process restart (local L1 + localGenerations + nsMemCache wiped)
    distributedCache.clearLocal();
    const afterEvictAndRestart = await cacheRegistry.getOrSetDomain(
      'MEMBER_STATS',
      { tenantId: 'tenantEvict', branchScope: 'ALL', params: {} },
      async () => ({ count: 101 })
    );
    assert.equal(afterEvictAndRestart.count, 101, 'Unique epoch must never re-expose stale evicted keys after restart');

    // 8b. Verify concurrent invalidations always yield distinct epochs
    const [ep1, ep2] = await Promise.all([
      distributedCache.incrNamespaceVersion('concurrent:test'),
      distributedCache.incrNamespaceVersion('concurrent:test'),
    ]);
    assert.notEqual(ep1, ep2, 'Concurrent invalidations must generate distinct epoch tokens');

    // 9. Verify emergency complete bypass (CACHE_BYPASS_ALL skips L1 & L2)
    process.env.CACHE_BYPASS_ALL = 'true';
    const bypassRes = await cacheRegistry.getOrSetDomain(
      'FINANCE_SUMMARY',
      { tenantId: 'tenantA', branchScope: 'ALL', params: { range: 'month' } },
      async () => ({ collected: 77777 })
    );
    assert.equal(bypassRes.collected, 77777, 'CACHE_BYPASS_ALL must skip both L1 and L2');
    delete process.env.CACHE_BYPASS_ALL;

    // 10. Verify safe flushAll (positive allowlist, preserves nsver & non-cache keys)
    await client.set('gymos:phase2test:rl:login:1.2.3.4', '3', 'EX', 60);
    await client.set('gymos:phase2test:auth:minver:u1', '2', 'EX', 60);
    const flushRes = await distributedCache.flushAll();
    assert.equal(flushRes.status, 'COMPLETED');
    assert.equal(flushRes.completed, true);
    assert.ok(flushRes.deletedCount >= 1, `Expected flushAll to delete versioned cache keys, got ${flushRes.deletedCount}`);
    assert.equal(await client.get('gymos:phase2test:rl:login:1.2.3.4'), '3', 'Rate limit key must survive flushAll');
    assert.equal(await client.get('gymos:phase2test:auth:minver:u1'), '2', 'Auth key must survive flushAll');

    console.log(
      `PASS: Phase 2 cache registry verified (cold=${coldMs.toFixed(2)}ms, warm=${warmMs.toFixed(2)}ms, flushDeleted=${flushRes.deletedCount}, hitRate=${distributedCache.getStats().hitRatePct}%).`
    );
  } finally {
    await redisManager.closeAll();
    await redisServer.stop();
  }
}

run().catch((err) => {
  console.error('PHASE 2 CACHE REGISTRY TEST FAIL:', err);
  process.exit(1);
});
