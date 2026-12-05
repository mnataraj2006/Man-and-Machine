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

async function runConcurrentLoad({ url, method = 'GET', headers = {}, body = null, concurrency = 1, totalRequests = 30 }) {
  const latencies = [];
  let ok = 0;
  let failed = 0;
  let totalBytes = 0;
  const payloadStr = body ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;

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
          headers: {
            ...(payloadStr && !headers['Content-Type'] ? { 'Content-Type': 'application/json' } : {}),
            ...headers,
          },
          body: payloadStr,
        });
        const buf = await res.arrayBuffer();
        totalBytes += buf.byteLength;
        const dt = performance.now() - t0;
        latencies.push(dt);
        if (res.status >= 200 && res.status < 400) ok += 1;
        else failed += 1;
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
    minMs: latencies.length ? Number(latencies[0].toFixed(2)) : 0,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    maxMs: latencies.length ? Number(latencies[latencies.length - 1].toFixed(2)) : 0,
    avgPayloadBytes: totalRequests ? Math.round(totalBytes / totalRequests) : 0,
    cpuUserMs: Math.round(cpuDelta.user / 1000),
    cpuSystemMs: Math.round(cpuDelta.system / 1000),
    rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
    heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
    eventLoopP95Ms: Number((eld.percentile(95) / 1e6).toFixed(2)),
  };
}

async function main() {
  const env = await createTestEnvironment({ name: 'phase1_audit' });
  const app = require('../server');
  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const MembershipPlan = require('../models/MembershipPlan');
  const Membership = require('../models/Membership');
  const Invoice = require('../models/Invoice');
  const Payment = require('../models/Payment');
  const Attendance = require('../models/Attendance');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const BiometricUserMapping = require('../models/BiometricUserMapping');

  const outDir = path.resolve(__dirname, '../../../docs/performance-optimization/phase-01/evidence');
  fs.mkdirSync(outDir, { recursive: true });

  try {
    // Seed realistic synthetic multi-tenant dataset (10 gyms, 5000 members, 20 devices)
    const saasPlan = await SaasPlan.create({
      code: 'SCALE_PRO',
      name: 'Scale Pro',
      slug: 'scale-pro',
      pricing: { monthly: 2999, quarterly: 8499, annual: 29990 },
      enabledFeatures: [
        'GYM_ADMINISTRATION',
        'CLIENT_MANAGEMENT',
        'MEMBERSHIP_MANAGEMENT',
        'FINANCIAL_ANALYTICS',
        'ATTENDANCE_TRACKING',
        'BIOMETRIC_INTEGRATION',
        'TRAINER_MANAGEMENT',
        'EMPLOYEE_MANAGEMENT',
      ],
      limits: { maxBranches: -1, maxActiveClients: -1, maxBiometricDevices: -1 },
      isActive: true,
    });

    const tenants = [];
    const branches = [];
    const devices = [];
    let primaryOwner = null;
    let primaryBranch = null;
    let primaryDevice = null;

    for (let t = 0; t < 10; t += 1) {
      const tenant = await Tenant.create({ name: `Audit Gym ${t + 1}`, slug: `audit-gym-${t + 1}`, status: 'ACTIVE' });
      tenants.push(tenant);
      await SaasSubscription.create({
        tenantId: tenant._id,
        planId: saasPlan._id,
        subscriptionNumber: `SUB-AUD-${t + 1}`,
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
      });

      const br = await Branch.create({ tenantId: tenant._id, name: `Branch ${t + 1}`, city: 'Chennai', code: `B${t + 1}`, isActive: true });
      branches.push(br);

      const owner = await User.create({
        tenantId: tenant._id,
        branchId: br._id,
        name: `Owner ${t + 1}`,
        email: `owner${t + 1}@audit.test`,
        phone: `90000030${String(t).padStart(2, '0')}`,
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
        branchPricing: [{ branchId: br._id, isAvailable: true, basePrice: 1500, finalPrice: 1500 }],
      });

      // 2 devices per gym = 20 devices total
      for (let d = 0; d < 2; d += 1) {
        const dev = await BiometricDevice.create({
          tenantId: tenant._id,
          branchId: br._id,
          deviceId: t * 2 + d + 1,
          deviceName: `Gate ${d + 1}`,
          serialNumber: `SN-AUD-${t + 1}-${d + 1}`,
          devicePurpose: d === 0 ? 'CHECK_IN' : 'CHECK_OUT',
          communicationProtocol: 'ADMS',
          status: 'ONLINE',
          lastSeenAt: new Date(),
          isActive: true,
        });
        devices.push(dev);
        if (t === 0 && d === 0) primaryDevice = dev;
      }

      // 500 members per gym = 5,000 members total
      const profilesBatch = [];
      for (let m = 0; m < 500; m += 1) {
        profilesBatch.push({
          tenantId: tenant._id,
          branchId: br._id,
          name: `Member ${t + 1}-${m + 1}`,
          email: `m${t + 1}_${m + 1}@audit.test`,
          phone: `91${String(t).padStart(2, '0')}${String(m).padStart(6, '0')}`,
          clientId: `M-${t + 1}-${m + 1}`,
          status: 'ACTIVE',
        });
      }
      const insertedProfiles = await ClientProfile.insertMany(profilesBatch);

      // Create memberships & invoices for first gym (500 records) + 50 per other gym
      const memLimit = t === 0 ? 500 : 50;
      const memBatch = [];
      const invBatch = [];
      const payBatch = [];
      const now = new Date();
      for (let i = 0; i < memLimit; i += 1) {
        const p = insertedProfiles[i];
        memBatch.push({
          tenantId: tenant._id,
          clientProfileId: p._id,
          branchId: br._id,
          planId: plan._id,
          planName: plan.name,
          status: 'ACTIVE',
          startDate: new Date(now.getTime() - 5 * 86400000),
          expiryDate: new Date(now.getTime() + 25 * 86400000),
          finalAmount: 1500,
          amount: 1500,
        });
        invBatch.push({
          tenantId: tenant._id,
          invoiceNumber: `INV-${t + 1}-${i + 1}`,
          clientProfileId: p._id,
          branchId: br._id,
          category: 'MEMBERSHIP_PURCHASE',
          description: 'Monthly Pro',
          subtotal: 1500,
          totalAmount: 1500,
          paidAmount: 1500,
          balanceAmount: 0,
          status: 'PAID',
          invoiceDate: now,
        });
        payBatch.push({
          tenantId: tenant._id,
          clientProfileId: p._id,
          branchId: br._id,
          transactionId: `TXN-AUD-${t + 1}-${i + 1}`,
          description: 'Monthly Pro',
          amount: 1500,
          paymentMethod: 'UPI',
          status: 'PAID',
          date: now,
        });
      }
      await Membership.insertMany(memBatch);
      await Invoice.insertMany(invBatch);
      await Payment.insertMany(payBatch);

      if (t === 0) {
        primaryOwner = owner;
        primaryBranch = br;
        // Map biometric PIN 101 for ADMS ingestion benchmark
        await BiometricEnrollment.create({
          tenantId: tenant._id,
          branchId: br._id,
          clientProfileId: insertedProfiles[0]._id,
          assignedDeviceId: primaryDevice._id,
          biometricUserId: '101',
          status: 'ENROLLED',
          consentStatus: 'GRANTED',
          accessState: 'ALLOWED',
        });
        await BiometricUserMapping.create({
          tenantId: tenant._id,
          branchId: br._id,
          deviceId: primaryDevice._id,
          subjectType: 'CLIENT',
          clientProfileId: insertedProfiles[0]._id,
          biometricUserId: '101',
          status: 'ACTIVE',
        });
      }
    }

    const token = jwt.sign(
      { id: primaryOwner._id, role: primaryOwner.role, tenantId: primaryOwner.tenantId, tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: '2h' }
    );
    const authHeaders = { Authorization: `Bearer ${token}` };

    // 1. MongoDB Explain Analysis on Critical Queries
    const db = mongoose.connection.db;
    const explainQueries = [
      {
        name: 'ClientProfile list by tenant + branch + sort createdAt',
        collection: 'clientprofiles',
        filter: { tenantId: tenants[0]._id, branchId: primaryBranch._id },
        sort: { createdAt: -1 },
      },
      {
        name: 'Membership active expiry lookup by tenant + status + expiryDate',
        collection: 'memberships',
        filter: { tenantId: tenants[0]._id, status: 'ACTIVE', expiryDate: { $gte: new Date() } },
        sort: { expiryDate: -1 },
      },
      {
        name: 'Invoice list by tenant + status + invoiceDate',
        collection: 'invoices',
        filter: { tenantId: tenants[0]._id, status: 'PAID' },
        sort: { invoiceDate: -1 },
      },
      {
        name: 'Payment list by tenant + branch + date',
        collection: 'payments',
        filter: { tenantId: tenants[0]._id, branchId: primaryBranch._id },
        sort: { date: -1 },
      },
      {
        name: 'Attendance lookup by tenant + branch + date',
        collection: 'attendances',
        filter: { tenantId: tenants[0]._id, branchId: primaryBranch._id },
        sort: { date: -1 },
      },
    ];

    const explainResults = [];
    for (const q of explainQueries) {
      const exp = await db.collection(q.collection).find(q.filter).sort(q.sort).limit(20).explain('executionStats');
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
        winningPlanStage: winPlan.stage || winPlan.inputStage?.stage || 'UNKNOWN',
      });
    }

    // 2. Endpoint Baselines (Warm-up + Measured)
    await fetch(`${baseUrl}/api/health`);
    await fetch(`${baseUrl}/api/admin/dashboard`, { headers: authHeaders });

    const endpointBaselines = {
      health: await runConcurrentLoad({ url: `${baseUrl}/api/health`, concurrency: 10, totalRequests: 100 }),
      authLogin: await runConcurrentLoad({
        url: `${baseUrl}/api/auth/login`,
        method: 'POST',
        body: { email: 'owner1@audit.test', password: 'Password123!' },
        concurrency: 5,
        totalRequests: 20,
      }),
      dashboardWarm: await runConcurrentLoad({ url: `${baseUrl}/api/admin/dashboard`, headers: authHeaders, concurrency: 10, totalRequests: 50 }),
      clientsList: await runConcurrentLoad({ url: `${baseUrl}/api/admin/clients?limit=25`, headers: authHeaders, concurrency: 10, totalRequests: 50 }),
      membershipsList: await runConcurrentLoad({ url: `${baseUrl}/api/admin/memberships`, headers: authHeaders, concurrency: 10, totalRequests: 50 }),
      paymentsList: await runConcurrentLoad({ url: `${baseUrl}/api/admin/payments`, headers: authHeaders, concurrency: 10, totalRequests: 50 }),
      biometricAdmsIngest: await runConcurrentLoad({
        url: `${baseUrl}/iclock/cdata?SN=${primaryDevice.serialNumber}&table=ATTLOG&Stamp=9999`,
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: `101\t${new Date().toISOString().slice(0, 19).replace('T', ' ')}\t0\t15\t0\t0\n`,
        concurrency: 10,
        totalRequests: 40,
      }),
    };

    // 3. Controlled Concurrency Ramp on /api/admin/clients?limit=25 (1, 5, 10, 25, 50, 100)
    const stages = [1, 5, 10, 25, 50, 100];
    const concurrencyResults = [];
    let stoppedReason = null;
    for (const c of stages) {
      if (stoppedReason) {
        concurrencyResults.push({ concurrency: c, status: 'SKIPPED', reason: stoppedReason });
        continue;
      }
      const res = await runConcurrentLoad({
        url: `${baseUrl}/api/admin/clients?limit=25`,
        headers: authHeaders,
        concurrency: c,
        totalRequests: Math.max(20, c * 3),
      });
      concurrencyResults.push({ ...res, status: 'COMPLETED' });
      if (res.errorRatePct > 10 || res.p95Ms > 5000) {
        stoppedReason = `Stop condition triggered at concurrency=${c} (errorRate=${res.errorRatePct}%, p95=${res.p95Ms}ms)`;
      }
    }

    const summary = {
      timestamp: new Date().toISOString(),
      dataset: { gyms: 10, totalMembers: 5000, totalDevices: 20 },
      explainResults,
      endpointBaselines,
      concurrencyResults,
      mongoVersion: (await db.admin().serverInfo()).version,
    };

    fs.writeFileSync(path.join(outDir, 'raw_benchmark_output.json'), JSON.stringify(summary, null, 2));
    console.log('AUDIT_BENCHMARK_COMPLETE', JSON.stringify({
      mongoVersion: summary.mongoVersion,
      healthRps: endpointBaselines.health.rps,
      dashboardWarmP95: endpointBaselines.dashboardWarm.p95Ms,
      clientsP95: endpointBaselines.clientsList.p95Ms,
      admsRps: endpointBaselines.biometricAdmsIngest.rps,
      explainCollScans: explainResults.filter((e) => e.hasCollScan).length,
    }));
  } finally {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('AUDIT_BENCHMARK_FAILED:', err);
    process.exit(1);
  });
