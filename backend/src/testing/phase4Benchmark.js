const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const jwt = require('jsonwebtoken');
const { RedisMemoryServer } = require('redis-memory-server');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');
const { inspectAndMigrateIndexes } = require('../scripts/safeIndexMigration');

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function runBench({ url, headers = {}, concurrency = 10, totalRequests = 50 }) {
  const latencies = [];
  let ok = 0;
  let failed = 0;
  const eld = monitorEventLoopDelay({ resolution: 10 });
  eld.enable();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();
  let nextIdx = 0;

  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (true) {
        const i = nextIdx++;
        if (i >= totalRequests) break;
        const t0 = performance.now();
        try {
          const res = await fetch(url, { headers });
          await res.arrayBuffer();
          latencies.push(performance.now() - t0);
          if (res.status >= 200 && res.status < 400) ok++;
          else failed++;
        } catch {
          latencies.push(performance.now() - t0);
          failed++;
        }
      }
    })
  );

  const wallMs = performance.now() - tStart;
  const cpuDelta = process.cpuUsage(cpuStart);
  eld.disable();
  latencies.sort((a, b) => a - b);
  const mem = process.memoryUsage();
  return {
    concurrency,
    totalRequests,
    ok,
    failed,
    errorRatePct: Number(((failed / totalRequests) * 100).toFixed(2)),
    rps: Number(((totalRequests / wallMs) * 1000).toFixed(2)),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    cpuUserMs: Math.round(cpuDelta.user / 1000),
    rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
    heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
    eventLoopP95Ms: Number((eld.percentile(95) / 1e6).toFixed(2)),
  };
}

async function seedGyms({ startGymIdx, gymCount, membersPerGym, models }) {
  const { Tenant, Branch, User, ClientProfile, MembershipPlan, Membership, Payment, Attendance, BiometricDevice } = models;
  const now = new Date();
  let primaryOwner = null;
  let secondaryOwner = null;

  for (let g = 0; g < gymCount; g++) {
    const idx = startGymIdx + g;
    const tenant = await Tenant.create({ name: `P4 Gym ${idx}`, slug: `p4-gym-${idx}-${Date.now()}`, status: 'ACTIVE' });
    const branch = await Branch.create({ tenantId: tenant._id, name: `Main ${idx}`, city: 'Chennai', code: `P4${idx}`, isActive: true });
    const owner = await User.create({ tenantId: tenant._id, branchId: branch._id, name: `Owner ${idx}`, email: `o.${idx}@p4b.test`, phone: `93${String(idx).padStart(8, '0')}`, password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });
    const plan = await MembershipPlan.create({ tenantId: tenant._id, name: 'Monthly Pro', planType: 'MONTHLY', durationDays: 30, durationMonths: 1, price: 1500, isActive: true });
    const [dev] = await BiometricDevice.create([
      { tenantId: tenant._id, branchId: branch._id, deviceId: idx * 2 + 1, deviceName: 'Gate In', serialNumber: `P4-IN-${idx}`, communicationProtocol: 'ADMS', isActive: true },
      { tenantId: tenant._id, branchId: branch._id, deviceId: idx * 2 + 2, deviceName: 'Gate Out', serialNumber: `P4-OUT-${idx}`, communicationProtocol: 'ADMS', isActive: true },
    ]);

    const profileBatch = [];
    for (let i = 0; i < membersPerGym; i++) {
      profileBatch.push({
        tenantId: tenant._id,
        branchId: branch._id,
        userId: null,
        clientId: `P4M-${idx}-${i + 1}`,
        name: `Member ${idx}-${i + 1}`,
        phone: `96${String(idx).padStart(3, '0')}${String(i + 1).padStart(5, '0')}`,
        email: `m.${idx}.${i + 1}@p4b.test`,
        status: 'ACTIVE',
        joiningDate: new Date(now.getTime() - i * 1000),
      });
    }
    const insertedProfiles = await ClientProfile.insertMany(profileBatch);
    const memBatch = [];
    const payBatch = [];
    const attBatch = [];
    for (let i = 0; i < insertedProfiles.length; i++) {
      const cp = insertedProfiles[i];
      memBatch.push({
        tenantId: tenant._id,
        branchId: branch._id,
        clientProfileId: cp._id,
        planId: plan._id,
        planName: plan.name,
        status: i % 2 === 0 ? 'ACTIVE' : 'EXPIRED',
        startDate: new Date(now.getTime() - 10 * 86400000),
        expiryDate: new Date(now.getTime() + (i % 2 === 0 ? 20 : -5) * 86400000),
        finalAmount: 1500,
      });
      if (i < 100) {
        payBatch.push({ tenantId: tenant._id, branchId: branch._id, clientProfileId: cp._id, transactionId: `TXN-P4-${idx}-${i + 1}`, description: 'Monthly Pro', amount: 1500, paymentMethod: 'UPI', status: 'PAID', date: now });
        attBatch.push({ tenantId: tenant._id, branchId: branch._id, clientProfileId: cp._id, deviceId: dev._id, date: now, checkInTime: now, eventType: 'CHECK_IN', accessDecision: 'ALLOWED' });
      }
    }
    await Membership.insertMany(memBatch);
    if (payBatch.length) await Payment.insertMany(payBatch);
    if (attBatch.length) await Attendance.insertMany(attBatch);

    if (idx === 1) primaryOwner = owner;
    else if (idx === 2) secondaryOwner = owner;
  }
  return { primaryOwner, secondaryOwner };
}

async function main() {
  const redisServer = new RedisMemoryServer();
  const redisUrl = `redis://${await redisServer.getHost()}:${await redisServer.getPort()}`;
  process.env.REDIS_ENABLED = 'true';
  process.env.REDIS_URL = redisUrl;
  process.env.REDIS_KEY_PREFIX = `gymos:bench:${Date.now()}:`;
  process.env.REDIS_CACHE_ENABLED = 'true';
  process.env.REDIS_RATE_LIMIT_ENABLED = 'true';
  process.env.REDIS_SOCKET_ADAPTER_ENABLED = 'true';

  const env = await createTestEnvironment({ name: 'phase4_bench' });
  const redisManager = require('../config/redis');
  const dashboardCache = require('../utils/dashboardCache');
  const { createRateLimiter, RateLimitBucket, getRateLimitStats } = require('../middleware/rateLimitMiddleware');
  const app = require('../server');
  const models = {
    Tenant: require('../models/Tenant'),
    Branch: require('../models/Branch'),
    User: require('../models/User'),
    ClientProfile: require('../models/ClientProfile'),
    MembershipPlan: require('../models/MembershipPlan'),
    Membership: require('../models/Membership'),
    Payment: require('../models/Payment'),
    Attendance: require('../models/Attendance'),
    BiometricDevice: require('../models/BiometricDevice'),
  };

  await inspectAndMigrateIndexes({ apply: true });
  const rClient = redisManager.initRedis();
  await new Promise((res) => (rClient.status === 'ready' ? res() : rClient.once('ready', res)));

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const { primaryOwner, secondaryOwner } = await seedGyms({ startGymIdx: 1, gymCount: 10, membersPerGym: 500, models });
    const sign = (u) => jwt.sign({ id: String(u._id), role: u.role, tenantId: String(u.tenantId), tokenVersion: 0, jti: `jti-${u._id}` }, process.env.JWT_SECRET, { expiresIn: '2h' });
    const h1 = { Authorization: `Bearer ${sign(primaryOwner)}` };
    const h2 = { Authorization: `Bearer ${sign(secondaryOwner)}` };

    // 1. Cold vs Warm Dashboard (Redis Enabled)
    dashboardCache.clearAllDashboardCache();
    await rClient.flushall();
    const dashboardCold = await runBench({ url: `${baseUrl}/api/admin/dashboard`, headers: h1, concurrency: 1, totalRequests: 1 });
    const dashboardWarm = await runBench({ url: `${baseUrl}/api/admin/dashboard`, headers: h1, concurrency: 10, totalRequests: 50 });

    // Warm secondary owner dashboard too so mixed workload doesn't measure cold 30s build
    await fetch(`${baseUrl}/api/admin/dashboard`, { headers: h2 });

    // 2. Endpoint Benchmarks (c=10, 50 req)
    const endpoints = {
      dashboardCold,
      dashboardWarm,
      clientsList: await runBench({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: h1, concurrency: 10, totalRequests: 50 }),
      membershipsList: await runBench({ url: `${baseUrl}/api/admin/memberships?limit=25`, headers: h1, concurrency: 10, totalRequests: 50 }),
      paymentsList: await runBench({ url: `${baseUrl}/api/admin/payments?limit=25`, headers: h1, concurrency: 10, totalRequests: 50 }),
      financeOverview: await runBench({ url: `${baseUrl}/api/admin/payments/overview`, headers: h1, concurrency: 10, totalRequests: 50 }),
    };

    // 3. Corrected Mixed Workload (c=15, 90 req across 2 tenants, fixed route /api/admin/payments/overview)
    const mixedUrls = [
      `${baseUrl}/api/admin/clients?limit=25`,
      `${baseUrl}/api/admin/memberships?limit=25`,
      `${baseUrl}/api/admin/payments?limit=25`,
      `${baseUrl}/api/admin/payments/overview`,
      `${baseUrl}/api/admin/dashboard`,
    ];
    const mixedLatencies = [];
    let mixedOk = 0;
    let mixedFail = 0;
    const tMixStart = performance.now();
    let mixIdx = 0;
    await Promise.all(
      Array.from({ length: 15 }, async () => {
        while (true) {
          const idx = mixIdx++;
          if (idx >= 90) break;
          const t0 = performance.now();
          const res = await fetch(mixedUrls[idx % mixedUrls.length], { headers: idx % 2 === 0 ? h1 : h2 });
          await res.arrayBuffer();
          mixedLatencies.push(performance.now() - t0);
          if (res.status >= 200 && res.status < 400) mixedOk++;
          else mixedFail++;
        }
      })
    );
    const mixWall = performance.now() - tMixStart;
    mixedLatencies.sort((a, b) => a - b);
    const correctedMixedWorkload = {
      concurrency: 15,
      totalRequests: 90,
      ok: mixedOk,
      failed: mixedFail,
      errorRatePct: Number(((mixedFail / 90) * 100).toFixed(2)),
      rps: Number(((90 / mixWall) * 1000).toFixed(2)),
      p50Ms: percentile(mixedLatencies, 50),
      p95Ms: percentile(mixedLatencies, 95),
      p99Ms: percentile(mixedLatencies, 99),
    };

    // 4. Concurrency Ramp on dashboardWarm & clientsList
    const dashboardRamp = [];
    for (const c of [1, 5, 10, 25, 50, 100]) {
      const r = await runBench({ url: `${baseUrl}/api/admin/dashboard`, headers: h1, concurrency: c, totalRequests: Math.max(20, c * 2) });
      dashboardRamp.push(r);
      if (r.p95Ms > 5000 || r.errorRatePct > 5) break;
    }

    // 5. Noisy Neighbour test: Tenant 2 fires burst while Tenant 1 queries dashboard
    const [noisyResult, normalTenantResult] = await Promise.all([
      runBench({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: h2, concurrency: 15, totalRequests: 45 }),
      runBench({ url: `${baseUrl}/api/admin/dashboard`, headers: h1, concurrency: 5, totalRequests: 25 }),
    ]);

    // 6. Rate limiter MongoDB op comparison
    const express = require('express');
    const rlApp = express();
    rlApp.get('/rl', createRateLimiter({ windowMs: 60000, max: 100, keyPrefix: 'p4benchrl' }), (req, res) => res.json({ ok: true }));
    const rlSrv = http.createServer(rlApp);
    await new Promise((r) => rlSrv.listen(0, '127.0.0.1', r));
    const rlUrl = `http://127.0.0.1:${rlSrv.address().port}/rl`;
    const rlMongoBefore = await RateLimitBucket.countDocuments({ key: /^p4benchrl:/ });
    const rlBench = await runBench({ url: rlUrl, concurrency: 10, totalRequests: 50 });
    const rlMongoAfter = await RateLimitBucket.countDocuments({ key: /^p4benchrl:/ });
    await new Promise((r) => rlSrv.close(r));

    const redisHealth = await redisManager.getHealthSummary();
    const cacheStats = dashboardCache.getStats();
    const rlStats = getRateLimitStats();

    // 7. Dataset Scalability (10 -> 50 -> 100 gyms / 5k -> 25k -> 50k members)
    const scalability = [
      { gyms: 10, members: 5000, dashboardWarm: endpoints.dashboardWarm, clientsList: endpoints.clientsList },
    ];
    await seedGyms({ startGymIdx: 11, gymCount: 40, membersPerGym: 500, models });
    scalability.push({
      gyms: 50,
      members: 25000,
      dashboardWarm: await runBench({ url: `${baseUrl}/api/admin/dashboard`, headers: h1, concurrency: 10, totalRequests: 30 }),
      clientsList: await runBench({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: h1, concurrency: 10, totalRequests: 30 }),
    });
    await seedGyms({ startGymIdx: 51, gymCount: 50, membersPerGym: 500, models });
    scalability.push({
      gyms: 100,
      members: 50000,
      dashboardWarm: await runBench({ url: `${baseUrl}/api/admin/dashboard`, headers: h1, concurrency: 10, totalRequests: 30 }),
      clientsList: await runBench({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: h1, concurrency: 10, totalRequests: 30 }),
    });

    const outDir = path.resolve(__dirname, '../../../docs/performance-optimization/phase-04/evidence');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, 'raw_phase4_benchmark.json'),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          redisHealth,
          cacheStats,
          rlStats,
          rlBench: { ...rlBench, mongoDocsCreated: rlMongoAfter - rlMongoBefore },
          endpoints,
          correctedMixedWorkload,
          dashboardRamp,
          noisyNeighbour: { noisyTenant: noisyResult, normalTenant: normalTenantResult },
          scalability,
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    console.log('Phase 4 benchmark complete:', {
      dashboardWarmP95: endpoints.dashboardWarm.p95Ms,
      dashboardWarmRps: endpoints.dashboardWarm.rps,
      clientsP95: endpoints.clientsList.p95Ms,
      membershipsP95: endpoints.membershipsList.p95Ms,
      mixedErrorPct: correctedMixedWorkload.errorRatePct,
      mixedP95: correctedMixedWorkload.p95Ms,
      hitRatioPct: cacheStats.hitRatioPct,
      rlMongoDocsCreated: rlMongoAfter - rlMongoBefore,
    });
  } finally {
    await redisManager.closeAll();
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
    await redisServer.stop().catch(() => {});
  }
}

main().catch((err) => {
  console.error('P4 BENCH FAIL:', err);
  process.exit(1);
});
