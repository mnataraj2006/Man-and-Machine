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
  setCacheScope({ userId: 'u1', tenantId: 't1', role: 'GYM_OWNER', sessionEpoch: 1 });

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

  // 2. Synchronous snapshot for instant first-paint
  const snap = getCachedSnapshot('admin:/plans');
  assert.ok(snap && snap.isStale === false);

  // 3. Legacy numeric TTL callers MUST preserve strict freshness (no implicit SWR)
  let legacyCalls = 0;
  await cachedFetch('admin:/legacy', async () => {
    legacyCalls += 1;
    return { v: legacyCalls };
  }, 50);
  await new Promise((r) => setTimeout(r, 70));
  const legacyAfter = await cachedFetch('admin:/legacy', async () => {
    legacyCalls += 1;
    return { v: legacyCalls };
  }, 50);
  assert.equal(legacyAfter.v, 2, 'Numeric TTL callers must NOT serve stale data implicitly');

  // 4. Opt-in SWR returns stale immediately & notifies MULTIPLE subscribers
  await new Promise((r) => setTimeout(r, 40));
  let sub1 = null;
  let sub2 = null;
  const [stale1, stale2] = await Promise.all([
    cachedFetch('admin:/plans', async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return [{ name: 'Monthly v2', price: 1200 }];
    }, { ttlMs: 80, swrMs: 300, onUpdate: (d) => { sub1 = d; } }),
    cachedFetch('admin:/plans', async () => {
      calls += 1;
      return [{ name: 'SHOULD DEDUPE' }];
    }, { ttlMs: 80, swrMs: 300, onUpdate: (d) => { sub2 = d; } }),
  ]);
  assert.equal(stale1[0].name, 'Monthly', 'SWR must immediately return stale data');
  assert.equal(stale2[0].name, 'Monthly', 'Concurrent SWR read must immediately return stale data');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(sub1?.[0]?.name, 'Monthly v2', 'First SWR subscriber must receive fresh data');
  assert.equal(sub2?.[0]?.name, 'Monthly v2', 'Second SWR subscriber must receive fresh data');

  // 5. Per-prefix generation race guard:
  //    - Invalidated prefix in-flight fetch must NOT repopulate cache
  //    - Unrelated prefix in-flight fetch MUST still store successfully
  const slowRace = cachedFetch('admin:/race', async () => {
    await new Promise((r) => setTimeout(r, 60));
    return { val: 'STALE_IN_FLIGHT' };
  }, { ttlMs: 5000 });
  const unrelatedSlow = cachedFetch('admin:/branches', async () => {
    await new Promise((r) => setTimeout(r, 60));
    return [{ name: 'Main' }];
  }, { ttlMs: 5000 });
  await new Promise((r) => setTimeout(r, 10));
  invalidateRequestCachePrefix('admin:/race');
  await Promise.all([slowRace, unrelatedSlow]);
  assert.equal(getCachedSnapshot('admin:/race'), null, 'Pre-invalidation in-flight fetch must not repopulate cache');
  assert.equal(getCachedSnapshot('admin:/branches')?.data?.[0]?.name, 'Main', 'Narrow invalidation must not discard unrelated in-flight fetches');

  // 6. Promise ownership cleanup: settling an invalidated old fetch must not delete a newer in-flight fetch
  let finishOld;
  const oldReq = cachedFetch('admin:/owner', () => new Promise((res) => { finishOld = res; }), { ttlMs: 5000 });
  invalidateRequestCachePrefix('admin:/owner');
  let finishNew;
  const newReq = cachedFetch('admin:/owner', () => new Promise((res) => { finishNew = res; }), { ttlMs: 5000 });
  finishOld({ v: 'OLD' });
  await oldReq;
  assert.equal(getRequestCacheStats().inFlight, 1, 'Old invalidated fetch cleanup must not remove newer in-flight promise');
  finishNew({ v: 'NEW' });
  await newReq;
  assert.equal(getCachedSnapshot('admin:/owner')?.data?.v, 'NEW');

  // 7. Scope isolation: switching tenant or role clears previous cache
  setCacheScope({ userId: 'u1', tenantId: 't2', role: 'GYM_OWNER', sessionEpoch: 1 });
  assert.equal(getCachedSnapshot('admin:/plans'), null, 'Switching tenant must clear previous tenant cache');
  setCacheScope({ userId: 'u1', tenantId: 't2', role: 'RECEPTIONIST', sessionEpoch: 1 });
  assert.equal(getCachedSnapshot('admin:/owner'), null, 'Switching role must clear previous role cache');

  // 8. Oversized entry is NOT stored, but valid fresh data IS still returned to caller
  const big = 'a'.repeat(200 * 1024);
  const bigRes = await cachedFetch('admin:/big', async () => ({ big }), { ttlMs: 5000, maxBytes: 1024 });
  assert.equal(bigRes.big.length, big.length, 'Oversized response must still be returned to active UI caller');
  assert.equal(getCachedSnapshot('admin:/big'), null, 'Oversized entry must not be stored in cache');

  const stats = getRequestCacheStats();
  assert.ok(stats.swrHits >= 2, 'Expected swrHits >= 2');
  assert.ok(stats.oversized >= 1, 'Expected oversized >= 1');
  assert.ok(stats.staleRejected >= 2, 'Expected staleRejected >= 2');
  console.log(`PASS: Phase 3 requestCache SWR, multi-subscriber, numeric-TTL strictness, ownership cleanup, per-prefix race guard, scope isolation & bounds verified (hitRate=${stats.hitRatePct}%, staleRejected=${stats.staleRejected}).`);
}

run().catch((err) => {
  console.error('PHASE 3 REQUEST CACHE TEST FAIL:', err);
  process.exit(1);
});
