const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { monitorEventLoopDelay } = require('perf_hooks');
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
  const { Tenant, Branch, User, ClientProfile, MembershipPlan, Membership, Payment, Attendance, BiometricDevice, BiometricEnrollment, BiometricUserMapping } = models;
  const now = new Date();
  let primaryOwner = null;
  let secondaryOwner = null;
  let primaryDevice = null;

  for (let g = 0; g < gymCount; g++) {
    const idx = startGymIdx + g;
    const tenant = await Tenant.create({ name: `P5 Gym ${idx}`, slug: `p5-gym-${idx}-${Date.now()}`, status: 'ACTIVE' });
    const branch = await Branch.create({ tenantId: tenant._id, name: `Main ${idx}`, city: 'Chennai', code: `P5${idx}`, isActive: true });
    const owner = await User.create({ tenantId: tenant._id, branchId: branch._id, name: `Owner ${idx}`, email: `o.${idx}@p5b.test`, phone: `96${String(idx).padStart(8, '0')}`, password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });
    const plan = await MembershipPlan.create({ tenantId: tenant._id, name: 'Monthly Pro', planType: 'MONTHLY', durationDays: 30, durationMonths: 1, price: 1500, isActive: true });
    const [dev] = await BiometricDevice.create([
      { tenantId: tenant._id, branchId: branch._id, deviceId: idx * 2 + 1, deviceName: 'Gate In', serialNumber: `P5-IN-${idx}`, communicationProtocol: 'ADMS', isActive: true },
      { tenantId: tenant._id, branchId: branch._id, deviceId: idx * 2 + 2, deviceName: 'Gate Out', serialNumber: `P5-OUT-${idx}`, communicationProtocol: 'ADMS', isActive: true },
    ]);

    const profileBatch = [];
    for (let i = 0; i < membersPerGym; i++) {
      profileBatch.push({
        tenantId: tenant._id,
        branchId: branch._id,
        userId: null,
        clientId: `P5M-${idx}-${i + 1}`,
        name: `Member ${idx}-${i + 1}`,
        phone: `95${String(idx).padStart(3, '0')}${String(i + 1).padStart(5, '0')}`,
        email: `m.${idx}.${i + 1}@p5b.test`,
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
        payBatch.push({ tenantId: tenant._id, branchId: branch._id, clientProfileId: cp._id, transactionId: `TXN-P5-${idx}-${i + 1}`, description: 'Monthly Pro', amount: 1500, paymentMethod: 'UPI', status: 'PAID', date: now });
        attBatch.push({ tenantId: tenant._id, branchId: branch._id, clientProfileId: cp._id, deviceId: dev._id, date: now, checkInTime: now, eventType: 'CHECK_IN', accessDecision: 'ALLOWED' });
      }
    }
    await Membership.insertMany(memBatch);
    if (payBatch.length) await Payment.insertMany(payBatch);
    if (attBatch.length) await Attendance.insertMany(attBatch);

    if (idx === 1) {
      primaryOwner = owner;
      primaryDevice = dev;
      await BiometricEnrollment.create({ tenantId: tenant._id, branchId: branch._id, clientProfileId: insertedProfiles[0]._id, assignedDeviceId: dev._id, biometricUserId: '101', status: 'ENROLLED', consentStatus: 'GRANTED', accessState: 'ALLOWED' });
      await BiometricUserMapping.create({ tenantId: tenant._id, branchId: branch._id, deviceId: dev._id, subjectType: 'CLIENT', clientProfileId: insertedProfiles[0]._id, biometricUserId: '101', status: 'ACTIVE' });
    } else if (idx === 2) {
      secondaryOwner = owner;
    }
  }
  return { primaryOwner, secondaryOwner, primaryDevice };
}

async function main() {
  const redisServer = new RedisMemoryServer();
  process.env.REDIS_ENABLED = 'true';
  process.env.REDIS_URL = `redis://${await redisServer.getHost()}:${await redisServer.getPort()}`;
  process.env.REDIS_KEY_PREFIX = `gymos:p5:${Date.now()}:`;

  const env = await createTestEnvironment({ name: 'phase5_bench' });
  const redisManager = require('../config/redis');
  const dashboardCache = require('../utils/dashboardCache');
  const passwordService = require('../services/passwordService');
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
    BiometricEnrollment: require('../models/BiometricEnrollment'),
    BiometricUserMapping: require('../models/BiometricUserMapping'),
  };

  await inspectAndMigrateIndexes({ apply: true });
  const rClient = redisManager.initRedis();
  await new Promise((res) => (rClient.status === 'ready' ? res() : rClient.once('ready', res)));
  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Worker-pool password microbenchmark
    const t0 = performance.now();
    const hash = await passwordService.hashPassword('Password123!', 10);
    const singleHashMs = Number((performance.now() - t0).toFixed(2));
    const t1 = performance.now();
    await passwordService.verifyPassword('Password123!', hash);
    const singleCompareMs = Number((performance.now() - t1).toFixed(2));

    const eldMicro = monitorEventLoopDelay({ resolution: 10 });
    eldMicro.enable();
    const tMicro = performance.now();
    await Promise.all(Array.from({ length: 10 }, () => passwordService.verifyPassword('Password123!', hash)));
    const microWallMs = performance.now() - tMicro;
    eldMicro.disable();

    // 2. Seed 10 gyms / 5,000 members
    const { primaryOwner, secondaryOwner, primaryDevice } = await seedGyms({ startGymIdx: 1, gymCount: 10, membersPerGym: 500, models });
    const sign = (u) => jwt.sign({ id: String(u._id), role: u.role, tenantId: String(u.tenantId), tokenVersion: 0, jti: `jti-${u._id}` }, process.env.JWT_SECRET, { expiresIn: '2h' });
    const h1 = { Authorization: `Bearer ${sign(primaryOwner)}` };
    const h2 = { Authorization: `Bearer ${sign(secondaryOwner)}` };

    // 3. Login c=5 (15 req) + Simultaneous Interference on clientsList + biometric ADMS
    const loginLat = [];
    const apiLat = [];
    const bioLat = [];
    const eldLogin = monitorEventLoopDelay({ resolution: 10 });
    eldLogin.enable();
    const tLoginStart = performance.now();

    await Promise.all([
      Promise.all(
        Array.from({ length: 5 }, async (_, w) => {
          for (let j = 0; j < 3; j++) {
            const s = performance.now();
            const r = await fetch(`${baseUrl}/api/auth/login`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-forwarded-for': `10.2.0.${w + 1}` },
              body: JSON.stringify({ email: primaryOwner.email, password: 'Password123!' }),
            });
            await r.arrayBuffer();
            loginLat.push(performance.now() - s);
          }
        })
      ),
      (async () => {
        for (let k = 0; k < 15; k++) {
          const s = performance.now();
          const r = await fetch(`${baseUrl}/api/admin/clients?limit=25`, { headers: h1 });
          await r.arrayBuffer();
          apiLat.push(performance.now() - s);
        }
      })(),
      (async () => {
        for (let b = 0; b < 10; b++) {
          const s = performance.now();
          const r = await fetch(`${baseUrl}/iclock/cdata?SN=${primaryDevice.serialNumber}&table=ATTLOG`, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: `101\t2026-12-05 16:${String(10 + b).padStart(2, '0')}:00\t0\t1`,
          });
          await r.arrayBuffer();
          bioLat.push(performance.now() - s);
        }
      })(),
    ]);
    const loginWallMs = performance.now() - tLoginStart;
    eldLogin.disable();
    loginLat.sort((a, b) => a - b);
    apiLat.sort((a, b) => a - b);
    bioLat.sort((a, b) => a - b);

    // 4. Repeated Cold Dashboard (5 runs, 10 gyms / 5k members)
    const coldLat = [];
    for (let i = 0; i < 5; i++) {
      dashboardCache.clearAllDashboardCache();
      await rClient.flushall();
      const s = performance.now();
      const r = await fetch(`${baseUrl}/api/admin/dashboard`, { headers: h1 });
      await r.arrayBuffer();
      coldLat.push(Number((performance.now() - s).toFixed(2)));
    }
    const coldSorted = [...coldLat].sort((a, b) => a - b);

    // 5. Client list c=25 + Warm dashboard c=10 + Noisy Neighbour
    const clientsC10 = await runBench({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: h1, concurrency: 10, totalRequests: 50 });
    const clientsC25 = await runBench({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: h1, concurrency: 25, totalRequests: 50 });
    const dashboardWarmC10 = await runBench({ url: `${baseUrl}/api/admin/dashboard`, headers: h1, concurrency: 10, totalRequests: 50 });

    const [noisyT2, normalT1] = await Promise.all([
      runBench({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: h2, concurrency: 15, totalRequests: 45 }),
      runBench({ url: `${baseUrl}/api/admin/dashboard`, headers: h1, concurrency: 5, totalRequests: 25 }),
    ]);

    // 6. Short 10s sustained endurance mixed run
    const endStart = performance.now();
    const endMemStart = process.memoryUsage();
    let endCount = 0;
    let endErrors = 0;
    while (performance.now() - endStart < 10000) {
      const batch = await Promise.all([
        fetch(`${baseUrl}/api/admin/dashboard`, { headers: h1 }),
        fetch(`${baseUrl}/api/admin/clients?limit=25`, { headers: h1 }),
        fetch(`${baseUrl}/api/admin/memberships?limit=25`, { headers: h2 }),
      ]);
      for (const res of batch) {
        await res.arrayBuffer();
        endCount += 1;
        if (res.status >= 400) endErrors += 1;
      }
    }
    const endMemEnd = process.memoryUsage();

    const outDir = path.resolve(__dirname, '../../../docs/performance-optimization/phase-05/evidence');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, 'raw_phase5_benchmark.json'),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          poolStats: passwordService.getPoolStats(),
          microbenchmark: {
            singleHashMs,
            singleCompareMs,
            concurrent10CompareWallMs: Number(microWallMs.toFixed(2)),
            concurrent10EventLoopP95Ms: Number((eldMicro.percentile(95) / 1e6).toFixed(2)),
          },
          loginBurstC5: {
            requests: loginLat.length,
            rps: Number(((loginLat.length / loginWallMs) * 1000).toFixed(2)),
            p50Ms: percentile(loginLat, 50),
            p95Ms: percentile(loginLat, 95),
            eventLoopP95Ms: Number((eldLogin.percentile(95) / 1e6).toFixed(2)),
          },
          clientsDuringLoginBurst: {
            requests: apiLat.length,
            p50Ms: percentile(apiLat, 50),
            p95Ms: percentile(apiLat, 95),
          },
          biometricDuringLoginBurst: {
            requests: bioLat.length,
            p50Ms: percentile(bioLat, 50),
            p95Ms: percentile(bioLat, 95),
          },
          coldDashboardRunsMs: coldLat,
          coldDashboardP50Ms: percentile(coldSorted, 50),
          coldDashboardP95Ms: percentile(coldSorted, 95),
          endpoints: {
            clientsC10,
            clientsC25,
            dashboardWarmC10,
          },
          noisyNeighbour: { noisyTenant: noisyT2, normalTenant: normalT1 },
          endurance10s: {
            durationSec: 10,
            totalRequests: endCount,
            errors: endErrors,
            rssStartMb: Number((endMemStart.rss / (1024 * 1024)).toFixed(1)),
            rssEndMb: Number((endMemEnd.rss / (1024 * 1024)).toFixed(1)),
            heapStartMb: Number((endMemStart.heapUsed / (1024 * 1024)).toFixed(1)),
            heapEndMb: Number((endMemEnd.heapUsed / (1024 * 1024)).toFixed(1)),
          },
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    console.log('Phase 5 benchmark complete:', {
      microElP95: Number((eldMicro.percentile(95) / 1e6).toFixed(2)),
      loginElP95: Number((eldLogin.percentile(95) / 1e6).toFixed(2)),
      clientsDuringLoginP95: percentile(apiLat, 95),
      coldDashboardP95: percentile(coldSorted, 95),
      clientsC25P95: clientsC25.p95Ms,
    });
  } finally {
    await passwordService.shutdown();
    await redisManager.closeAll();
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
    await redisServer.stop().catch(() => {});
  }
}

main().catch((err) => {
  console.error('P5 BENCH FAIL:', err);
  process.exit(1);
});
