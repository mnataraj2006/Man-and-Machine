import assert from 'node:assert/strict';
import {
  cachedFetch,
  clearRequestCache,
  getCachedSnapshot,
  getRequestCacheStats,
  invalidateRequestCachePrefix,
  setCacheScope,
} from '../utils/requestCache.js';

async function run() {
  clearRequestCache();
  setCacheScope({ userId: 'u1', tenantId: 't1' });

  // 1. Cold miss -> fresh hit
  let calls = 0;
  const r1 = await cachedFetch('admin:/plans', async () => {
    calls += 1;
    return [{ name: 'Monthly', price: 1000 }];
  }, { ttlMs: 80, swrMs: 300 });
  const r2 = await cachedFetch('admin:/plans', async () => {
    calls += 1;
    return [{ name: 'SHOULD NOT RUN' }];
  }, { ttlMs: 80, swrMs: 300 });
  assert.equal(calls, 1);
  assert.deepEqual(r1, r2);

  // 2. Synchronous snapshot for 0ms first-paint
  const snap = getCachedSnapshot('admin:/plans');
  assert.ok(snap && snap.isStale === false);

  // 3. Wait past fresh TTL into SWR window -> returns stale immediately & triggers background refresh
  await new Promise((r) => setTimeout(r, 100));
  let updatedData = null;
  const staleRes = await cachedFetch('admin:/plans', async () => {
    calls += 1;
    return [{ name: 'Monthly v2', price: 1200 }];
  }, { ttlMs: 80, swrMs: 300, onUpdate: (d) => { updatedData = d; } });
  assert.equal(staleRes[0].name, 'Monthly', 'SWR must immediately return stale data');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(updatedData?.[0]?.name, 'Monthly v2', 'SWR background refresh must update cache & invoke onUpdate');

  // 4. Generation race guard: in-flight fetch started before invalidation must NOT overwrite cache
  invalidateRequestCachePrefix('admin:/race');
  const slowFetch = cachedFetch('admin:/race', async () => {
    await new Promise((r) => setTimeout(r, 60));
    return { val: 'STALE_IN_FLIGHT' };
  }, { ttlMs: 5000 });
  await new Promise((r) => setTimeout(r, 10));
  invalidateRequestCachePrefix('admin:/race');
  await slowFetch;
  assert.equal(getCachedSnapshot('admin:/race'), null, 'Pre-invalidation in-flight fetch must not repopulate cache');

  // 5. Scope isolation: switching tenant clears previous tenant cache
  setCacheScope({ userId: 'u1', tenantId: 't2' });
  assert.equal(getCachedSnapshot('admin:/plans'), null, 'Switching tenant must clear previous tenant cache');

  // 6. Per-entry maxBytes guard
  const big = 'a'.repeat(200 * 1024);
  await cachedFetch('admin:/big', async () => ({ big }), { ttlMs: 5000, maxBytes: 1024 });
  assert.equal(getCachedSnapshot('admin:/big'), null, 'Oversized entry must not be stored');

  const stats = getRequestCacheStats();
  assert.ok(stats.swrHits >= 1, 'Expected swrHits >= 1');
  assert.ok(stats.oversized >= 1, 'Expected oversized >= 1');
  console.log(`PASS: Phase 3 requestCache SWR, race guard, scope isolation & bounds verified (hitRate=${stats.hitRatePct}%).`);
}

run().catch((err) => {
  console.error('PHASE 3 REQUEST CACHE TEST FAIL:', err);
  process.exit(1);
});
