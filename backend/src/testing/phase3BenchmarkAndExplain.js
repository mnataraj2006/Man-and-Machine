const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const { monitorEventLoopDelay } = require('perf_hooks');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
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

async function runMixedWorkload({ urls, headersList, concurrency = 15, totalRequests = 90 }) {
  const latencies = [];
  let ok = 0;
  let failed = 0;
  const eld = monitorEventLoopDelay({ resolution: 10 });
  eld.enable();
  const tStart = performance.now();
  let nextIdx = 0;

  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (true) {
        const i = nextIdx++;
        if (i >= totalRequests) break;
        const url = urls[i % urls.length];
        const headers = headersList[i % headersList.length];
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
  eld.disable();
  latencies.sort((a, b) => a - b);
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
    eventLoopP95Ms: Number((eld.percentile(95) / 1e6).toFixed(2)),
  };
}

async function seedGyms({ startGymIdx, gymCount, membersPerGym, models }) {
  const { Tenant, Branch, User, ClientProfile, MembershipPlan, Membership, Payment, Attendance, BiometricDevice } = models;
  const now = new Date();
  let primaryOwner = null;
  let primaryBranch = null;
  let primaryTenant = null;
  let secondaryOwner = null;

  for (let g = 0; g < gymCount; g++) {
    const idx = startGymIdx + g;
    const tenant = await Tenant.create({ name: `P3 Gym ${idx}`, slug: `p3-gym-${idx}-${Date.now()}`, status: 'ACTIVE' });
    const branch = await Branch.create({ tenantId: tenant._id, name: `Main ${idx}`, city: 'Chennai', code: `P3${idx}`, isActive: true });
    const owner = await User.create({ tenantId: tenant._id, branchId: branch._id, name: `Owner ${idx}`, email: `o.${idx}@p3b.test`, phone: `92${String(idx).padStart(8, '0')}`, password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });
    const plan = await MembershipPlan.create({ tenantId: tenant._id, name: 'Monthly Pro', planType: 'MONTHLY', durationDays: 30, durationMonths: 1, price: 1500, isActive: true });
    const [dev] = await BiometricDevice.create([
      { tenantId: tenant._id, branchId: branch._id, deviceId: idx * 2 + 1, deviceName: 'Gate In', serialNumber: `P3-IN-${idx}`, communicationProtocol: 'ADMS', isActive: true },
      { tenantId: tenant._id, branchId: branch._id, deviceId: idx * 2 + 2, deviceName: 'Gate Out', serialNumber: `P3-OUT-${idx}`, communicationProtocol: 'ADMS', isActive: true },
    ]);

    const profileBatch = [];
    for (let i = 0; i < membersPerGym; i++) {
      profileBatch.push({
        tenantId: tenant._id,
        branchId: branch._id,
        userId: null,
        clientId: `P3M-${idx}-${i + 1}`,
        name: `Member ${idx}-${i + 1}`,
        phone: `97${String(idx).padStart(3, '0')}${String(i + 1).padStart(5, '0')}`,
        email: `m.${idx}.${i + 1}@p3b.test`,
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
        payBatch.push({
          tenantId: tenant._id,
          branchId: branch._id,
          clientProfileId: cp._id,
          transactionId: `TXN-P3B-${idx}-${i + 1}`,
          description: 'Monthly Pro',
          amount: 1500,
          paymentMethod: 'UPI',
          status: 'PAID',
          date: now,
        });
        attBatch.push({
          tenantId: tenant._id,
          branchId: branch._id,
          clientProfileId: cp._id,
          deviceId: dev._id,
          date: now,
          checkInTime: now,
          eventType: 'CHECK_IN',
          accessDecision: 'ALLOWED',
        });
      }
    }
    await Membership.insertMany(memBatch);
    if (payBatch.length) await Payment.insertMany(payBatch);
    if (attBatch.length) await Attendance.insertMany(attBatch);

    if (idx === 1) {
      primaryOwner = owner;
      primaryBranch = branch;
      primaryTenant = tenant;
    } else if (idx === 2) {
      secondaryOwner = owner;
    }
  }
  return { primaryOwner, primaryBranch, primaryTenant, secondaryOwner };
}

async function main() {
  const env = await createTestEnvironment({ name: 'phase3_bench' });
  const app = require('../server');
  const { protect } = require('../middleware/authMiddleware');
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

  // Apply additive indexes via our safe index migration script
  const indexMig = await inspectAndMigrateIndexes({ apply: true });

  const authProbeApp = express();
  authProbeApp.get('/api/_test/auth-probe', protect, (req, res) => {
    res.status(200).json({ ok: true, userId: req.user._id, role: req.user.role, tenantId: req.tenantId });
  });
  const authProbeServer = http.createServer(authProbeApp);
  await new Promise((resolve) => authProbeServer.listen(0, '127.0.0.1', resolve));
  const authProbeUrl = `http://127.0.0.1:${authProbeServer.address().port}/api/_test/auth-probe`;

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const { primaryOwner, primaryBranch, primaryTenant, secondaryOwner } = await seedGyms({
      startGymIdx: 1,
      gymCount: 10,
      membersPerGym: 500,
      models,
    });

    const trainer = await models.User.create({ tenantId: primaryTenant._id, branchId: primaryBranch._id, name: 'Trainer 1', email: 't1@p3b.test', phone: '9300000001', password: 'Password123!', role: 'TRAINER', status: 'ACTIVE' });
    const client = await models.User.create({ tenantId: primaryTenant._id, branchId: primaryBranch._id, name: 'Client 1', email: 'c1@p3b.test', phone: '9300000002', password: 'Password123!', role: 'CLIENT', status: 'ACTIVE' });
    const superAdmin = await models.User.create({ name: 'Platform Owner', email: 'po@p3b.test', phone: '9300000003', password: 'Password123!', role: 'PLATFORM_OWNER', status: 'ACTIVE' });

    const sign = (u) =>
      jwt.sign(
        { id: String(u._id), role: u.role, tenantId: u.tenantId ? String(u.tenantId) : null, tokenVersion: 0, jti: `jti-${u._id}` },
        process.env.JWT_SECRET,
        { expiresIn: '2h' }
      );
    const tokens = {
      GYM_OWNER: sign(primaryOwner),
      TRAINER: sign(trainer),
      CLIENT: sign(client),
      PLATFORM_OWNER: sign(superAdmin),
      SECONDARY_OWNER: sign(secondaryOwner),
    };

    // 1. Measure exact auth DB op counts + latency AFTER Phase 3
    const clientDriver = mongoose.connection.getClient();
    let opCount = 0;
    const prevDebug = mongoose.get('debug');
    mongoose.set('debug', () => { opCount += 1; });

    const authQueryCounts = {};
    for (const role of ['GYM_OWNER', 'TRAINER', 'CLIENT', 'PLATFORM_OWNER']) {
      opCount = 0;
      const r = await fetch(authProbeUrl, { headers: { Authorization: `Bearer ${tokens[role]}` } });
      await r.json();
      authQueryCounts[role] = opCount;
    }
    mongoose.set('debug', prevDebug || false);

    const authLatency = {};
    for (const role of ['GYM_OWNER', 'TRAINER', 'CLIENT', 'PLATFORM_OWNER']) {
      authLatency[role] = await runBench({
        url: authProbeUrl,
        headers: { Authorization: `Bearer ${tokens[role]}` },
        concurrency: 10,
        totalRequests: 100,
      });
    }

    // 2. Comprehensive 15+ Explain plans on populated 5k dataset
    const db = mongoose.connection.db;
    const explainQueries = [
      { name: 'User auth lookup by _id', coll: 'users', filter: { _id: primaryOwner._id }, sort: null },
      { name: 'RevokedToken exists by jti', coll: 'revokedtokens', filter: { jti: 'non-existent-jti' }, sort: null },
      { name: 'User client list by tenant + role + createdAt', coll: 'users', filter: { tenantId: primaryTenant._id, role: 'CLIENT' }, sort: { createdAt: -1 } },
      { name: 'ClientProfile walk-in pagination', coll: 'clientprofiles', filter: { tenantId: primaryTenant._id, userId: null }, sort: { createdAt: -1 } },
      { name: 'Membership active expiry lookup', coll: 'memberships', filter: { tenantId: primaryTenant._id, status: 'ACTIVE', expiryDate: { $gte: new Date() } }, sort: { expiryDate: 1 } },
      { name: 'Membership default expiry list', coll: 'memberships', filter: { tenantId: primaryTenant._id }, sort: { expiryDate: 1 } },
      { name: 'Payment list by tenant + status + date', coll: 'payments', filter: { tenantId: primaryTenant._id, status: 'PAID' }, sort: { date: -1 } },
      { name: 'Payment branch list by branchId + status + date', coll: 'payments', filter: { branchId: primaryBranch._id, status: 'PAID' }, sort: { date: -1 } },
      { name: 'Attendance list by tenant + date', coll: 'attendances', filter: { tenantId: primaryTenant._id }, sort: { date: -1 } },
      { name: 'Attendance events by tenant + branch + checkInTime', coll: 'attendances', filter: { tenantId: primaryTenant._id, branchId: primaryBranch._id }, sort: { checkInTime: 1 } },
      { name: 'BiometricDevice list by tenant', coll: 'biometricdevices', filter: { tenantId: primaryTenant._id, isActive: true }, sort: null },
      { name: 'Branch list by tenant', coll: 'branches', filter: { tenantId: primaryTenant._id, isActive: true }, sort: null },
    ];
    const explainResults = [];
    for (const q of explainQueries) {
      let cur = db.collection(q.coll).find(q.filter);
      if (q.sort) cur = cur.sort(q.sort);
      const exp = await cur.limit(25).explain('executionStats');
      const stats = exp.executionStats || {};
      const planStr = JSON.stringify(exp.queryPlanner?.winningPlan || {});
      explainResults.push({
        name: q.name,
        collection: q.coll,
        executionTimeMillis: stats.executionTimeMillis ?? null,
        totalDocsExamined: stats.totalDocsExamined ?? null,
        totalKeysExamined: stats.totalKeysExamined ?? null,
        nReturned: stats.nReturned ?? null,
        hasCollScan: planStr.includes('COLLSCAN'),
        hasBlockingSort: planStr.includes('"stage":"SORT"') || planStr.includes('"stage": "SORT"'),
      });
    }

    // 3. Endpoint benchmarks at c=10 (10 gyms / 5k members)
    const authH = { Authorization: `Bearer ${tokens.GYM_OWNER}` };
    await fetch(`${baseUrl}/api/admin/dashboard`, { headers: authH }); // warm cache
    const endpoints = {
      clientsList: await runBench({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: authH, concurrency: 10, totalRequests: 50 }),
      membershipsList: await runBench({ url: `${baseUrl}/api/admin/memberships?limit=25`, headers: authH, concurrency: 10, totalRequests: 50 }),
      paymentsList: await runBench({ url: `${baseUrl}/api/admin/payments?limit=25`, headers: authH, concurrency: 10, totalRequests: 50 }),
      dashboardWarm: await runBench({ url: `${baseUrl}/api/admin/dashboard`, headers: authH, concurrency: 10, totalRequests: 50 }),
      financialOverview: await runBench({ url: `${baseUrl}/api/admin/financial-overview`, headers: authH, concurrency: 10, totalRequests: 50 }),
      attendanceEvents: await runBench({ url: `${baseUrl}/api/admin/attendance/events?limit=25`, headers: authH, concurrency: 10, totalRequests: 50 }),
      trainersList: await runBench({ url: `${baseUrl}/api/admin/trainers?limit=25`, headers: authH, concurrency: 10, totalRequests: 50 }),
    };

    // 4. Concurrency Ramp (c=1, 5, 10, 25, 50, 100)
    const clientsRamp = [];
    const membershipsRamp = [];
    for (const c of [1, 5, 10, 25, 50, 100]) {
      const reqs = Math.max(20, c * 2);
      const cr = await runBench({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: authH, concurrency: c, totalRequests: reqs });
      clientsRamp.push({ ...cr, stopped: cr.p95Ms > 5000 || cr.errorRatePct > 5 });
      if (cr.p95Ms > 5000 || cr.errorRatePct > 5) break;
    }
    for (const c of [1, 5, 10, 25, 50, 100]) {
      const reqs = Math.max(20, c * 2);
      const mr = await runBench({ url: `${baseUrl}/api/admin/memberships?limit=25`, headers: authH, concurrency: c, totalRequests: reqs });
      membershipsRamp.push({ ...mr, stopped: mr.p95Ms > 5000 || mr.errorRatePct > 5 });
      if (mr.p95Ms > 5000 || mr.errorRatePct > 5) break;
    }

    // 5. Mixed multi-tenant workload
    const mixedWorkload = await runMixedWorkload({
      urls: [
        `${baseUrl}/api/admin/clients?limit=25`,
        `${baseUrl}/api/admin/memberships?limit=25`,
        `${baseUrl}/api/admin/payments?limit=25`,
        `${baseUrl}/api/admin/financial-overview`,
        `${baseUrl}/api/admin/dashboard`,
      ],
      headersList: [authH, { Authorization: `Bearer ${tokens.SECONDARY_OWNER}` }],
      concurrency: 15,
      totalRequests: 90,
    });

    // 6. Dataset Scalability (10 -> 50 -> 100 gyms / 5k -> 25k -> 50k members)
    const scalability = [
      {
        gyms: 10,
        members: 5000,
        clientsList: await runBench({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: authH, concurrency: 10, totalRequests: 30 }),
        membershipsList: await runBench({ url: `${baseUrl}/api/admin/memberships?limit=25`, headers: authH, concurrency: 10, totalRequests: 30 }),
      },
    ];
    await seedGyms({ startGymIdx: 11, gymCount: 40, membersPerGym: 500, models });
    scalability.push({
      gyms: 50,
      members: 25000,
      clientsList: await runBench({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: authH, concurrency: 10, totalRequests: 30 }),
      membershipsList: await runBench({ url: `${baseUrl}/api/admin/memberships?limit=25`, headers: authH, concurrency: 10, totalRequests: 30 }),
    });
    await seedGyms({ startGymIdx: 51, gymCount: 50, membersPerGym: 500, models });
    scalability.push({
      gyms: 100,
      members: 50000,
      clientsList: await runBench({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: authH, concurrency: 10, totalRequests: 30 }),
      membershipsList: await runBench({ url: `${baseUrl}/api/admin/memberships?limit=25`, headers: authH, concurrency: 10, totalRequests: 30 }),
    });

    const outDir = path.resolve(__dirname, '../../../docs/performance-optimization/phase-03/evidence');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, 'raw_phase3_benchmark.json'),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          indexMigrationSummary: {
            totalModels: indexMig.totalModels,
            totalSchemaIndexes: indexMig.totalSchemaIndexes,
            totalLiveIndexes: indexMig.totalLiveIndexes,
            totalCreated: indexMig.totalCreated,
            totalConflicts: indexMig.totalConflicts,
          },
          authQueryCounts,
          authLatency,
          explainResults,
          endpoints,
          clientsRamp,
          membershipsRamp,
          mixedWorkload,
          scalability,
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    console.log('Phase 3 benchmark complete:', {
      authQueryCounts,
      ownerAuthP95: authLatency.GYM_OWNER.p95Ms,
      clientsP95: endpoints.clientsList.p95Ms,
      membershipsP95: endpoints.membershipsList.p95Ms,
      financialP95: endpoints.financialOverview.p95Ms,
    });
  } finally {
    await new Promise((resolve) => authProbeServer.close(resolve));
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

main().catch((err) => {
  console.error('P3 BENCH FAIL:', err);
  process.exit(1);
});
