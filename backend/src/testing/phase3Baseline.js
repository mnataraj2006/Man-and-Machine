const fs = require('fs');
const path = require('path');
const http = require('http');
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
    rps: Number(((totalRequests / wallMs) * 1000).toFixed(2)),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    cpuUserMs: Math.round(cpuDelta.user / 1000),
    rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
    eventLoopP95Ms: Number((eld.percentile(95) / 1e6).toFixed(2)),
  };
}

async function main() {
  const env = await createTestEnvironment({ name: 'phase3_baseline' });
  const express = require('express');
  const app = require('../server');
  const { protect } = require('../middleware/authMiddleware');

  // Mount an isolated Express app for auth-only probe (avoids server.js 404 catch-all)
  const authProbeApp = express();
  authProbeApp.get('/api/_test/auth-probe', protect, (req, res) => {
    res.status(200).json({ ok: true, userId: req.user._id, role: req.user.role, tenantId: req.tenantId });
  });
  const authProbeServer = http.createServer(authProbeApp);
  await new Promise((resolve) => authProbeServer.listen(0, '127.0.0.1', resolve));
  const authProbeUrl = `http://127.0.0.1:${authProbeServer.address().port}/api/_test/auth-probe`;

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const MembershipPlan = require('../models/MembershipPlan');
  const Membership = require('../models/Membership');
  const Invoice = require('../models/Invoice');
  const Payment = require('../models/Payment');
  const Attendance = require('../models/Attendance');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
  const Enquiry = require('../models/Enquiry');
  const dashboardCache = require('../utils/dashboardCache');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const now = new Date();
    const tenant = await Tenant.create({ name: 'Baseline Gym', slug: 'baseline-gym', status: 'ACTIVE' });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main', city: 'Chennai', code: 'BAS', isActive: true });
    const owner = await User.create({ tenantId: tenant._id, branchId: branch._id, name: 'Owner', email: 'owner@p3.test', phone: '9111111111', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });
    const trainer = await User.create({ tenantId: tenant._id, branchId: branch._id, name: 'Trainer', email: 'trainer@p3.test', phone: '9111111112', password: 'Password123!', role: 'TRAINER', status: 'ACTIVE' });
    const clientUser = await User.create({ tenantId: tenant._id, branchId: branch._id, name: 'Client', email: 'client@p3.test', phone: '9111111113', password: 'Password123!', role: 'CLIENT', status: 'ACTIVE' });
    const superAdmin = await User.create({ name: 'Platform Owner', email: 'sa@p3.test', phone: '9111111114', password: 'Password123!', role: 'PLATFORM_OWNER', status: 'ACTIVE' });

    const plan = await MembershipPlan.create({ tenantId: tenant._id, name: 'Pro', planType: 'MONTHLY', durationDays: 30, durationMonths: 1, price: 1500, isActive: true });
    const device = await BiometricDevice.create({ tenantId: tenant._id, branchId: branch._id, deviceId: 1, deviceName: 'Gate 1', serialNumber: 'SN-P3-1', communicationProtocol: 'ADMS', isActive: true });

    const profiles = [];
    for (let i = 0; i < 500; i++) {
      profiles.push({
        tenantId: tenant._id,
        branchId: branch._id,
        userId: i === 0 ? clientUser._id : null,
        clientId: `P3-${i + 1}`,
        name: `Member ${i + 1}`,
        phone: `98000${String(i + 1).padStart(5, '0')}`,
        email: `m${i + 1}@p3.test`,
        status: 'ACTIVE',
        joiningDate: new Date(now.getTime() - i * 1000),
      });
    }
    const insertedProfiles = await ClientProfile.insertMany(profiles);
    await Membership.insertMany(
      insertedProfiles.map((cp, i) => ({
        tenantId: tenant._id,
        branchId: branch._id,
        userId: i === 0 ? clientUser._id : null,
        clientProfileId: cp._id,
        planId: plan._id,
        planName: plan.name,
        status: i % 2 === 0 ? 'ACTIVE' : 'EXPIRED',
        startDate: new Date(now.getTime() - 10 * 86400000),
        expiryDate: new Date(now.getTime() + (i % 2 === 0 ? 20 : -5) * 86400000),
        finalAmount: 1500,
      }))
    );
    await Payment.insertMany(
      insertedProfiles.slice(0, 200).map((cp, i) => ({
        tenantId: tenant._id,
        branchId: branch._id,
        clientProfileId: cp._id,
        transactionId: `TXN-P3-${i + 1}`,
        description: 'Monthly Pro',
        amount: 1500,
        paymentMethod: 'UPI',
        status: 'PAID',
        date: now,
      }))
    );
    await Attendance.insertMany(
      insertedProfiles.slice(0, 200).map((cp, i) => ({
        tenantId: tenant._id,
        branchId: branch._id,
        clientProfileId: cp._id,
        deviceId: device._id,
        date: now,
        checkInTime: now,
        eventType: 'CHECK_IN',
        accessDecision: 'ALLOWED',
      }))
    );
    await BiometricEnrollment.create({ tenantId: tenant._id, branchId: branch._id, clientProfileId: insertedProfiles[0]._id, assignedDeviceId: device._id, biometricUserId: '101', status: 'ENROLLED', consentStatus: 'GRANTED', accessState: 'ALLOWED' });
    await Enquiry.create({ tenantId: tenant._id, branchId: branch._id, name: 'Lead 1', phone: '9999988888', status: 'NEW' });

    const sign = (u) =>
      jwt.sign(
        { id: String(u._id), role: u.role, tenantId: u.tenantId ? String(u.tenantId) : null, tokenVersion: 0, jti: `jti-${u._id}` },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
      );
    const tokens = {
      GYM_OWNER: sign(owner),
      TRAINER: sign(trainer),
      CLIENT: sign(clientUser),
      PLATFORM_OWNER: sign(superAdmin),
    };

    // 1. Measure exact Mongoose query count per protect() call
    let dbOpsCount = 0;
    const prevDebug = mongoose.get('debug');
    mongoose.set('debug', () => {
      dbOpsCount += 1;
    });

    const authQueryCounts = {};
    for (const [role, tok] of Object.entries(tokens)) {
      dbOpsCount = 0;
      const res = await fetch(authProbeUrl, { headers: { Authorization: `Bearer ${tok}` } });
      const body = await res.json();
      if (!body.ok) throw new Error(`Auth probe failed for ${role}: ${JSON.stringify(body)}`);
      authQueryCounts[role] = dbOpsCount;
    }
    mongoose.set('debug', prevDebug || false);

    // 2. Measure auth middleware latency
    const authLatency = {};
    for (const [role, tok] of Object.entries(tokens)) {
      authLatency[role] = await runBench({
        url: authProbeUrl,
        headers: { Authorization: `Bearer ${tok}` },
        concurrency: 10,
        totalRequests: 100,
      });
    }

    // 3. Measure uncached dashboard & reports
    if (typeof dashboardCache.invalidatePrefix === 'function') dashboardCache.invalidatePrefix('');
    const dashboardUncached = await runBench({
      url: `${baseUrl}/api/admin/dashboard`,
      headers: { Authorization: `Bearer ${tokens.GYM_OWNER}` },
      concurrency: 1,
      totalRequests: 5,
    });

    // 4. Explain on full $unionWith pipeline + key queries
    const db = mongoose.connection.db;
    const unionExplain = await db.collection('users').aggregate([
      { $match: { role: 'CLIENT', tenantId: tenant._id } },
      { $project: { source: { $literal: 'USER' }, name: 1, branchId: 1, createdAt: 1, sortDate: '$createdAt' } },
      {
        $unionWith: {
          coll: 'clientprofiles',
          pipeline: [
            { $match: { userId: null, tenantId: tenant._id } },
            { $project: { source: { $literal: 'WALKIN' }, name: 1, branchId: 1, createdAt: 1, sortDate: { $ifNull: ['$joiningDate', '$createdAt'] } } },
          ],
        },
      },
      { $sort: { sortDate: -1, _id: -1 } },
      { $facet: { metadata: [{ $count: 'total' }], items: [{ $skip: 0 }, { $limit: 25 }] } },
    ]).explain('executionStats');

    const outDir = path.resolve(__dirname, '../../../docs/performance-optimization/phase-03/evidence');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, 'phase3_baseline.json'),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          authQueryCounts,
          authLatency,
          dashboardUncached,
          unionExplainSummary: {
            ok: unionExplain.ok,
            stagesCount: Array.isArray(unionExplain.stages) ? unionExplain.stages.length : null,
          },
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    console.log('Phase 3 baseline captured:', { authQueryCounts, ownerP95: authLatency.GYM_OWNER.p95Ms, dashboardUncachedP95: dashboardUncached.p95Ms });
  } finally {
    await new Promise((resolve) => authProbeServer.close(resolve));
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

main().catch((err) => {
  console.error('P3 BASELINE FAIL:', err);
  process.exit(1);
});
