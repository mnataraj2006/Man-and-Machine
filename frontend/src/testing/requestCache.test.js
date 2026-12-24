import assert from 'node:assert/strict';
import {
  cachedFetch,
  cachedFetchWithMeta,
  clearRequestCache,
  getCachedSnapshot,
  getRequestCacheStats,
  invalidateRequestCachePrefix,
  setCacheScope,
} from '../utils/requestCache.js';

async function run() {
  clearRequestCache();
  setCacheScope({ userId: 'u1', tenantId: 't1', role: 'GYM_OWNER', sessionEpoch: 1 });

  // 1. Cold miss -> fresh hit with accurate fetchedAt timestamp
  let calls = 0;
  const r1 = await cachedFetchWithMeta('admin:/plans', async () => {
    calls += 1;
    return [{ name: 'Monthly', price: 1000 }];
  }, { ttlMs: 80, swrMs: 300 });
  const r2 = await cachedFetchWithMeta('admin:/plans', async () => {
    calls += 1;
    return [{ name: 'SHOULD NOT RUN' }];
  }, { ttlMs: 80, swrMs: 300 });
  assert.equal(calls, 1);
  assert.equal(r1.source, 'NETWORK');
  assert.equal(r2.source, 'CACHE_FRESH');
  assert.equal(r2.isStale, false);
  assert.equal(r2.fetchedAt, r1.fetchedAt, 'Cache hit must preserve original fetchedAt timestamp');

  // 2. Synchronous snapshot includes fetchedAt
  const snap = getCachedSnapshot('admin:/plans');
  assert.ok(snap && snap.isStale === false && snap.fetchedAt === r1.fetchedAt);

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

  // 4. Policy callers WITHOUT onUpdate subscriber MUST NOT serve stale data indefinitely
  let unsubCalls = 0;
  await cachedFetch('admin:/unsub', async () => {
    unsubCalls += 1;
    return { v: unsubCalls };
  }, { ttlMs: 40, swrMs: 300 });
  await new Promise((r) => setTimeout(r, 60));
  const unsubAfter = await cachedFetch('admin:/unsub', async () => {
    unsubCalls += 1;
    return { v: unsubCalls };
  }, { ttlMs: 40, swrMs: 300 });
  assert.equal(unsubAfter.v, 2, 'Callers without onUpdate must use strict TTL instead of stale SWR');

  // 5. Opt-in SWR returns stale immediately with original fetchedAt & notifies MULTIPLE subscribers
  await new Promise((r) => setTimeout(r, 40));
  let sub1 = null;
  let sub2 = null;
  let sub1Meta = null;
  const [stale1, stale2] = await Promise.all([
    cachedFetchWithMeta('admin:/plans', async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 20));
      return [{ name: 'Monthly v2', price: 1200 }];
    }, { ttlMs: 80, swrMs: 300, onUpdate: (d, m) => { sub1 = d; sub1Meta = m; } }),
    cachedFetchWithMeta('admin:/plans', async () => {
      calls += 1;
      return [{ name: 'SHOULD DEDUPE' }];
    }, { ttlMs: 80, swrMs: 300, onUpdate: (d) => { sub2 = d; } }),
  ]);
  assert.equal(stale1.isStale, true);
  assert.equal(stale1.source, 'CACHE_STALE');
  assert.equal(stale1.fetchedAt, r1.fetchedAt, 'Stale SWR response must preserve original fetchedAt');
  assert.equal(stale1.data[0].name, 'Monthly');
  assert.equal(stale2.data[0].name, 'Monthly');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(sub1?.[0]?.name, 'Monthly v2', 'First SWR subscriber must receive fresh data');
  assert.equal(sub2?.[0]?.name, 'Monthly v2', 'Second SWR subscriber must receive fresh data');
  assert.equal(sub1Meta?.isStale, false);
  assert.ok(sub1Meta?.fetchedAt > r1.fetchedAt, 'Fresh SWR update must carry newer fetchedAt');

  // 6. Per-prefix generation race guard & superseded flag returned to caller
  const slowRace = cachedFetchWithMeta('admin:/race', async () => {
    await new Promise((r) => setTimeout(r, 60));
    return { val: 'STALE_IN_FLIGHT' };
  }, { ttlMs: 5000 });
  const unrelatedSlow = cachedFetch('admin:/branches', async () => {
    await new Promise((r) => setTimeout(r, 60));
    return [{ name: 'Main' }];
  }, { ttlMs: 5000 });
  await new Promise((r) => setTimeout(r, 10));
  invalidateRequestCachePrefix('admin:/race');
  const [raceMeta] = await Promise.all([slowRace, unrelatedSlow]);
  assert.equal(raceMeta.superseded, true, 'Invalidated in-flight request must report superseded=true to caller');
  assert.equal(getCachedSnapshot('admin:/race'), null, 'Pre-invalidation in-flight fetch must not repopulate cache');
  assert.equal(getCachedSnapshot('admin:/branches')?.data?.[0]?.name, 'Main', 'Narrow invalidation must not discard unrelated in-flight fetches');

  // 7. forceRefresh cannot be overwritten by a slower earlier request
  let finishSlow;
  const slowFirst = cachedFetchWithMeta('admin:/force', () => new Promise((res) => { finishSlow = res; }), { ttlMs: 5000 });
  const fastForce = await cachedFetchWithMeta('admin:/force', async () => ({ v: 'FORCE_FRESH' }), { ttlMs: 5000, forceRefresh: true });
  assert.equal(fastForce.data.v, 'FORCE_FRESH');
  finishSlow({ v: 'SLOW_OLD' });
  const slowRes = await slowFirst;
  assert.equal(slowRes.superseded, true, 'Older slow request must be marked superseded after forceRefresh');
  assert.equal(getCachedSnapshot('admin:/force')?.data?.v, 'FORCE_FRESH', 'forceRefresh value must not be overwritten by slower earlier request');

  // 8. Promise ownership cleanup + ordinary cachedFetch rejects superseded response
  let finishOld;
  const oldReq = cachedFetch('admin:/owner', () => new Promise((res) => { finishOld = res; }), { ttlMs: 5000 });
  invalidateRequestCachePrefix('admin:/owner');
  let finishNew;
  const newReq = cachedFetch('admin:/owner', () => new Promise((res) => { finishNew = res; }), { ttlMs: 5000 });
  finishOld({ v: 'OLD' });
  let oldSupersededErr = null;
  try {
    await oldReq;
  } catch (err) {
    oldSupersededErr = err;
  }
  assert.equal(oldSupersededErr?.code, 'REQUEST_SUPERSEDED', 'Ordinary cachedFetch must reject superseded response so caller cannot overwrite state');
  assert.equal(oldSupersededErr?.name, 'AbortError');
  assert.equal(getRequestCacheStats().inFlight, 1, 'Old invalidated fetch cleanup must not remove newer in-flight promise');
  finishNew({ v: 'NEW' });
  await newReq;
  assert.equal(getCachedSnapshot('admin:/owner')?.data?.v, 'NEW');

  // 9. Scope isolation: switching tenant or role clears previous cache
  setCacheScope({ userId: 'u1', tenantId: 't2', role: 'GYM_OWNER', sessionEpoch: 1 });
  assert.equal(getCachedSnapshot('admin:/plans'), null);
  setCacheScope({ userId: 'u1', tenantId: 't2', role: 'RECEPTIONIST', sessionEpoch: 1 });
  assert.equal(getCachedSnapshot('admin:/owner'), null);

  // 10. Oversized entry is NOT stored, but valid fresh data IS still returned to caller
  const big = 'a'.repeat(200 * 1024);
  const bigRes = await cachedFetch('admin:/big', async () => ({ big }), { ttlMs: 5000, maxBytes: 1024 });
  assert.equal(bigRes.big.length, big.length);
  assert.equal(getCachedSnapshot('admin:/big'), null);

  const stats = getRequestCacheStats();
  assert.ok(stats.swrHits >= 2);
  assert.ok(stats.oversized >= 1);
  assert.ok(stats.staleRejected >= 3);
  assert.ok(stats.superseded >= 1);
  console.log(`PASS: Phase 3 requestCache full verification passed (hitRate=${stats.hitRatePct}%, staleRejected=${stats.staleRejected}, superseded=${stats.superseded}).`);
}

run().catch((err) => {
  console.error('PHASE 3 REQUEST CACHE TEST FAIL:', err);
  process.exit(1);
});
