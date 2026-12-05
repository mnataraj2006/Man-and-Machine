const fs = require('fs');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { monitorEventLoopDelay } = require('perf_hooks');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function runConcurrentLoad({ url, method = 'GET', headers = {}, concurrency = 1, totalRequests = 30 }) {
  const latencies = [];
  let ok = 0;
  let failed = 0;
  let totalWireBytes = 0;
  let totalUncompressedBytes = 0;
  let lastRecordCount = null;

  const eld = monitorEventLoopDelay({ resolution: 10 });
  eld.enable();
  const cpuStart = process.cpuUsage();
  const startWall = performance.now();

  let nextIdx = 0;
  const workers = Array.from({ length: concurrency }, async () => {
    while (true) {
      const idx = nextIdx++;
      if (idx >= totalRequests) break;
      const t0 = performance.now();
      try {
        const res = await fetch(url, {
          method,
          headers: { 'Accept-Encoding': 'gzip', ...headers },
        });
        const text = await res.text();
        const uncomp = Buffer.byteLength(text, 'utf8');
        const comp = zlib.gzipSync(text).byteLength;
        totalUncompressedBytes += uncomp;
        totalWireBytes += comp;
        const dt = performance.now() - t0;
        latencies.push(dt);
        if (res.status >= 200 && res.status < 400) {
          ok += 1;
          if (lastRecordCount === null) {
            try {
              const parsed = JSON.parse(text);
              if (Array.isArray(parsed.clients)) lastRecordCount = parsed.clients.length;
              else if (Array.isArray(parsed.memberships)) lastRecordCount = parsed.memberships.length;
              else if (Array.isArray(parsed.payments)) lastRecordCount = parsed.payments.length;
            } catch {}
          }
        } else {
          failed += 1;
        }
      } catch {
        latencies.push(performance.now() - t0);
        failed += 1;
      }
    }
  });

  await Promise.all(workers);
  const wallMs = performance.now() - startWall;
  const cpuDelta = process.cpuUsage(cpuStart);
  eld.disable();

  latencies.sort((a, b) => a - b);
  const avgMs = latencies.length ? Number((latencies.reduce((s, v) => s + v, 0) / latencies.length).toFixed(2)) : 0;
  const rps = Number(((totalRequests / wallMs) * 1000).toFixed(2));
  const mem = process.memoryUsage();

  return {
    concurrency,
    totalRequests,
    successfulRequests: ok,
    failedRequests: failed,
    errorRatePct: Number(((failed / totalRequests) * 100).toFixed(2)),
    rps,
    avgMs,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    avgPayloadBytes: totalRequests ? Math.round(totalUncompressedBytes / totalRequests) : 0,
    avgCompressedBytes: totalRequests ? Math.round(totalWireBytes / totalRequests) : 0,
    returnedRecords: lastRecordCount,
    cpuUserMs: Math.round(cpuDelta.user / 1000),
    cpuSystemMs: Math.round(cpuDelta.system / 1000),
    rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
    heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
    eventLoopP95Ms: Number((eld.percentile(95) / 1e6).toFixed(2)),
  };
}

async function seedGyms({ startGymIdx, gymCount, membersPerGym, models }) {
  const { Tenant, Branch, User, ClientProfile, MembershipPlan, Membership, Invoice, Payment, BiometricDevice } = models;
  const now = new Date();
  let primaryOwner = null;
  let primaryBranch = null;
  let primaryTenant = null;

  for (let g = 0; g < gymCount; g++) {
    const idx = startGymIdx + g;
    const tenant = await Tenant.create({
      name: `Bench Gym ${idx}`,
      slug: `bench-gym-${idx}-${Date.now()}`,
      status: 'ACTIVE',
    });
    const branch = await Branch.create({
      tenantId: tenant._id,
      name: `Main Branch ${idx}`,
      city: 'Chennai',
      code: `BG${idx}`,
      isActive: true,
    });
    const owner = await User.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: `Owner ${idx}`,
      email: `owner.${idx}@bench.test`,
      phone: `91${String(idx).padStart(8, '0')}`,
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    const plan = await MembershipPlan.create({
      tenantId: tenant._id,
      name: 'Monthly Pro',
      planType: 'MONTHLY',
      durationDays: 30,
      durationMonths: 1,
      price: 1500,
      isActive: true,
    });
    await BiometricDevice.create([
      { tenantId: tenant._id, branchId: branch._id, deviceId: idx * 2 + 1, deviceName: 'Gate In', serialNumber: `SN-IN-${idx}`, communicationProtocol: 'ADMS', isActive: true },
      { tenantId: tenant._id, branchId: branch._id, deviceId: idx * 2 + 2, deviceName: 'Gate Out', serialNumber: `SN-OUT-${idx}`, communicationProtocol: 'ADMS', isActive: true },
    ]);

    const profileBatch = [];
    for (let i = 0; i < membersPerGym; i++) {
      profileBatch.push({
        tenantId: tenant._id,
        branchId: branch._id,
        userId: null,
        clientId: `M-${idx}-${i + 1}`,
        name: `Member ${idx}-${i + 1}`,
        phone: `98${String(idx).padStart(3, '0')}${String(i + 1).padStart(5, '0')}`,
        email: `m.${idx}.${i + 1}@bench.test`,
        status: 'ACTIVE',
        accountAccessStatus: 'NOT_CREATED',
        joiningDate: new Date(now.getTime() - i * 1000),
      });
    }
    const insertedProfiles = await ClientProfile.insertMany(profileBatch);

    const memBatch = [];
    const payBatch = [];
    for (let i = 0; i < insertedProfiles.length; i++) {
      const cp = insertedProfiles[i];
      const exp = new Date(now.getTime() + ((i % 2 === 0 ? 20 : -5) * 86400000));
      memBatch.push({
        tenantId: tenant._id,
        branchId: branch._id,
        clientProfileId: cp._id,
        planId: plan._id,
        planName: plan.name,
        status: i % 2 === 0 ? 'ACTIVE' : 'EXPIRED',
        startDate: new Date(now.getTime() - 10 * 86400000),
        expiryDate: exp,
        finalAmount: 1500,
      });
      if (i < 100) {
        payBatch.push({
          tenantId: tenant._id,
          branchId: branch._id,
          clientProfileId: cp._id,
          transactionId: `TXN-P2-${idx}-${i + 1}`,
          description: 'Monthly Pro',
          amount: 1500,
          paymentMethod: 'UPI',
          status: 'PAID',
          date: now,
        });
      }
    }
    await Membership.insertMany(memBatch);
    if (payBatch.length) await Payment.insertMany(payBatch);

    if (idx === 1) {
      primaryOwner = owner;
      primaryBranch = branch;
      primaryTenant = tenant;
    }
  }
  return { primaryOwner, primaryBranch, primaryTenant };
}

async function main() {
  const env = await createTestEnvironment({ name: 'phase2_bench' });
  const app = require('../server');
  const models = {
    Tenant: require('../models/Tenant'),
    Branch: require('../models/Branch'),
    User: require('../models/User'),
    ClientProfile: require('../models/ClientProfile'),
    MembershipPlan: require('../models/MembershipPlan'),
    Membership: require('../models/Membership'),
    Invoice: require('../models/Invoice'),
    Payment: require('../models/Payment'),
    BiometricDevice: require('../models/BiometricDevice'),
  };

  // Ensure new Phase 2 indexes are built before explain()
  await Promise.all([
    models.Membership.syncIndexes(),
    models.ClientProfile.syncIndexes(),
  ]);

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Seed 10 gyms / 5,000 members
    const { primaryOwner, primaryBranch, primaryTenant } = await seedGyms({
      startGymIdx: 1,
      gymCount: 10,
      membersPerGym: 500,
      models,
    });

    const token = jwt.sign(
      { id: primaryOwner._id, role: primaryOwner.role, tenantId: primaryOwner.tenantId, tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: '2h' }
    );
    const authHeaders = { Authorization: `Bearer ${token}` };

    // Warm up endpoints
    await fetch(`${baseUrl}/api/admin/dashboard`, { headers: authHeaders });
    await fetch(`${baseUrl}/api/admin/clients?limit=25`, { headers: authHeaders });
    await fetch(`${baseUrl}/api/admin/memberships?limit=25`, { headers: authHeaders });

    // Explain checks on 5,000-member dataset
    const db = mongoose.connection.db;
    const explainTargets = [
      {
        name: 'ClientProfile walk-in pagination (tenantId + userId:null + sort createdAt)',
        collection: 'clientprofiles',
        filter: { tenantId: primaryTenant._id, userId: null },
        sort: { createdAt: -1 },
      },
      {
        name: 'Membership active expiry lookup (tenantId + status + expiryDate)',
        collection: 'memberships',
        filter: { tenantId: primaryTenant._id, status: 'ACTIVE', expiryDate: { $gte: new Date() } },
        sort: { expiryDate: 1 },
      },
      {
        name: 'Membership default list (tenantId + sort expiryDate)',
        collection: 'memberships',
        filter: { tenantId: primaryTenant._id },
        sort: { expiryDate: 1 },
      },
    ];
    const explainResults = [];
    for (const q of explainTargets) {
      const exp = await db.collection(q.collection).find(q.filter).sort(q.sort).limit(25).explain('executionStats');
      const stats = exp.executionStats || {};
      const winPlan = exp.queryPlanner?.winningPlan || {};
      const planStr = JSON.stringify(winPlan);
      explainResults.push({
        name: q.name,
        collection: q.collection,
        executionTimeMillis: stats.executionTimeMillis ?? null,
        totalDocsExamined: stats.totalDocsExamined ?? null,
        totalKeysExamined: stats.totalKeysExamined ?? null,
        nReturned: stats.nReturned ?? null,
        hasCollScan: planStr.includes('COLLSCAN'),
        hasBlockingSort: planStr.includes('"stage":"SORT"') || planStr.includes('"stage": "SORT"'),
      });
    }

    // 2. Endpoint Baselines at 10 gyms / 5,000 members (c=10, 50 req)
    const endpoints = {
      clientsList: await runConcurrentLoad({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: authHeaders, concurrency: 10, totalRequests: 50 }),
      membershipsList: await runConcurrentLoad({ url: `${baseUrl}/api/admin/memberships?limit=25`, headers: authHeaders, concurrency: 10, totalRequests: 50 }),
      paymentsList: await runConcurrentLoad({ url: `${baseUrl}/api/admin/payments?limit=25`, headers: authHeaders, concurrency: 10, totalRequests: 50 }),
      dashboardWarm: await runConcurrentLoad({ url: `${baseUrl}/api/admin/dashboard`, headers: authHeaders, concurrency: 10, totalRequests: 50 }),
    };

    // 3. Concurrency Ramp on /api/admin/clients?limit=25 (c=1, 5, 10, 25, 50, 100)
    const concurrencyLevels = [1, 5, 10, 25, 50, 100];
    const clientsConcurrencyRamp = [];
    for (const c of concurrencyLevels) {
      const reqCount = Math.max(20, c * 2);
      const res = await runConcurrentLoad({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: authHeaders, concurrency: c, totalRequests: reqCount });
      const stopped = res.p95Ms > 5000 || res.errorRatePct > 5;
      clientsConcurrencyRamp.push({ ...res, stopped, status: 'COMPLETED' });
      if (stopped) break;
    }

    const membershipsConcurrencyRamp = [];
    for (const c of concurrencyLevels) {
      const reqCount = Math.max(20, c * 2);
      const res = await runConcurrentLoad({ url: `${baseUrl}/api/admin/memberships?limit=25`, headers: authHeaders, concurrency: c, totalRequests: reqCount });
      const stopped = res.p95Ms > 5000 || res.errorRatePct > 5;
      membershipsConcurrencyRamp.push({ ...res, stopped, status: 'COMPLETED' });
      if (stopped) break;
    }

    // 4. Dataset Scalability (10 -> 50 -> 100 gyms / 5k -> 25k -> 50k members)
    const scalabilityResults = [
      {
        gyms: 10,
        members: 5000,
        clientsList: await runConcurrentLoad({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: authHeaders, concurrency: 10, totalRequests: 30 }),
        membershipsList: await runConcurrentLoad({ url: `${baseUrl}/api/admin/memberships?limit=25`, headers: authHeaders, concurrency: 10, totalRequests: 30 }),
      },
    ];

    await seedGyms({ startGymIdx: 11, gymCount: 40, membersPerGym: 500, models });
    scalabilityResults.push({
      gyms: 50,
      members: 25000,
      clientsList: await runConcurrentLoad({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: authHeaders, concurrency: 10, totalRequests: 30 }),
      membershipsList: await runConcurrentLoad({ url: `${baseUrl}/api/admin/memberships?limit=25`, headers: authHeaders, concurrency: 10, totalRequests: 30 }),
    });

    await seedGyms({ startGymIdx: 51, gymCount: 50, membersPerGym: 500, models });
    scalabilityResults.push({
      gyms: 100,
      members: 50000,
      clientsList: await runConcurrentLoad({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: authHeaders, concurrency: 10, totalRequests: 30 }),
      membershipsList: await runConcurrentLoad({ url: `${baseUrl}/api/admin/memberships?limit=25`, headers: authHeaders, concurrency: 10, totalRequests: 30 }),
    });

    const outDir = path.resolve(__dirname, '../../../docs/performance-optimization/phase-02/evidence');
    fs.mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, 'raw_phase2_benchmark.json');
    fs.writeFileSync(
      outPath,
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          datasetBaseline: { gyms: 10, members: 5000, devices: 20 },
          explainResults,
          endpoints,
          clientsConcurrencyRamp,
          membershipsConcurrencyRamp,
          scalabilityResults,
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    console.log('Wrote Phase 2 benchmark evidence to:', outPath);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

main().catch((err) => {
  console.error('BENCHMARK FAIL:', err);
  process.exit(1);
});
