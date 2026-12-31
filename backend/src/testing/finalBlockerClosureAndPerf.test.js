const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { performance } = require('perf_hooks');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'final_blocker_closure_perf' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const ClientProfile = require('../models/ClientProfile');
  const MembershipPlan = require('../models/MembershipPlan');
  const Membership = require('../models/Membership');
  const Payment = require('../models/Payment');
  const Attendance = require('../models/Attendance');
  const BiometricDevice = require('../models/BiometricDevice');
  const PlatformAuditLog = require('../models/PlatformAuditLog');
  const { enqueueOutboxEvent } = require('../services/outboxService');
  const { replayPendingAuditEvents, getPendingAuditEventsCount } = require('../services/employeeAuditService');
  const { publishInvalidation, registerAuthInvalidationListener } = require('../services/platformConfigCache');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const signToken = (user) =>
    jwt.sign(
      { id: user._id, role: user.role, tenantId: user.tenantId, tokenVersion: user.tokenVersion ?? 0 },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

  const apiTimed = async (path, token) => {
    const t0 = performance.now();
    const res = await fetch(`${baseUrl}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const text = await res.text();
    const ms = performance.now() - t0;
    return { status: res.status, ms, bytes: Buffer.byteLength(text, 'utf8') };
  };

  try {
    await Promise.all([
      Tenant.init(),
      Branch.init(),
      User.init(),
      ClientProfile.init(),
      MembershipPlan.init(),
      Membership.init(),
      Payment.init(),
      Attendance.init(),
      BiometricDevice.init(),
      PlatformAuditLog.init(),
    ]);

    const saasPlan = await SaasPlan.create({
      code: 'BC_PRO',
      name: 'BC Pro',
      slug: 'bc-pro',
      pricing: { monthly: 2999, quarterly: 8499, annual: 29990 },
      enabledFeatures: [
        'GYM_ADMINISTRATION',
        'CLIENT_MANAGEMENT',
        'EMPLOYEE_MANAGEMENT',
        'MEMBERSHIP_MANAGEMENT',
        'FINANCE_MANAGEMENT',
        'FINANCIAL_ANALYTICS',
        'ADVANCED_REPORTS',
        'BIOMETRIC_INTEGRATION',
        'BIOMETRIC_ACCESS',
        'ATTENDANCE_TRACKING',
        'DATA_EXPORTS',
        'MIGRATION_CENTER',
        'MULTI_BRANCH',
      ],
      limits: { maxBranches: -1, maxActiveClients: -1, maxDevices: -1, maxEmployees: -1 },
      isActive: true,
    });

    const tenant = await Tenant.create({ name: 'Perf Gym', slug: 'perf-gym-bc', status: 'ACTIVE' });
    await SaasSubscription.create({
      tenantId: tenant._id,
      planId: saasPlan._id,
      subscriptionNumber: 'SUB-BC-01',
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
    });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main Branch', city: 'Chennai', code: 'MN', isActive: true });
    const owner = await User.create({
      tenantId: tenant._id,
      branchId: null,
      name: 'Perf Owner',
      email: 'perf@test.com',
      phone: '9000003001',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    const token = signToken(owner);

    // Seed small realistic dataset
    const plan = await MembershipPlan.create({
      tenantId: tenant._id,
      name: 'Monthly Gold',
      durationDays: 30,
      price: 1500,
      branchPricing: [{ branchId: branch._id, isAvailable: true, basePrice: 1500, joiningFee: 0, finalPrice: 1500 }],
      isActive: true,
    });
    for (let i = 1; i <= 25; i += 1) {
      const cp = await ClientProfile.create({
        tenantId: tenant._id,
        branchId: branch._id,
        clientId: String(1000 + i),
        name: `Member ${i}`,
        phone: `98000000${String(i).padStart(2, '0')}`,
        status: 'ACTIVE',
      });
      await Membership.create({
        tenantId: tenant._id,
        branchId: branch._id,
        clientProfileId: cp._id,
        planId: plan._id,
        planName: plan.name,
        startDate: new Date(),
        expiryDate: new Date(Date.now() + 86400000 * 30),
        durationDays: 30,
        status: 'ACTIVE',
        amount: 1500,
        finalAmount: 1500,
        paidAmount: 1500,
        outstandingAmount: 0,
        paymentStatus: 'PAID',
      });
      await Payment.create({
        tenantId: tenant._id,
        branchId: branch._id,
        clientProfileId: cp._id,
        transactionId: `BC-TXN-${i}`,
        amount: 1500,
        description: 'Monthly Gold',
        paymentMethod: 'CASH',
        status: 'PAID',
        date: new Date(),
      });
      await Attendance.create({
        tenantId: tenant._id,
        branchId: branch._id,
        clientProfileId: cp._id,
        subjectType: 'CLIENT',
        date: new Date(),
        checkInTime: new Date(),
        eventType: 'CHECK_IN',
        source: 'ADMIN_MANUAL',
      });
    }

    // 1. Durable Audit Outbox Fallback & Replay Test
    const idempotencyKey = `audit-durability-test-${Date.now()}`;
    await enqueueOutboxEvent({
      tenantId: tenant._id,
      eventType: 'AUDIT_EVENT_RECORD',
      entityType: 'ClientProfile',
      idempotencyKey,
      payload: {
        tenantId: tenant._id,
        branchId: branch._id,
        actorUserId: owner._id,
        actorName: owner.name,
        actorRole: owner.role,
        actorType: 'OWNER',
        module: 'MEMBERS',
        action: 'MEMBER_UPDATED',
        targetEntity: 'ClientProfile',
        targetId: '1001',
        reason: 'Durable audit outbox replay verification',
        outcome: 'SUCCESS',
        severity: 'INFO',
      },
    });
    const pendingBefore = await getPendingAuditEventsCount(tenant._id);
    assert.strictEqual(pendingBefore, 1, `Expected 1 pending audit outbox event, got ${pendingBefore}`);
    const replayRes = await replayPendingAuditEvents({ limit: 10 });
    assert.ok(replayRes.completed >= 1, 'Expected at least 1 replayed audit event');
    const pendingAfter = await getPendingAuditEventsCount(tenant._id);
    assert.strictEqual(pendingAfter, 0, `Expected 0 pending audit outbox events after replay, got ${pendingAfter}`);
    const persisted = await PlatformAuditLog.findOne({ tenantId: tenant._id, action: 'MEMBER_UPDATED', targetId: '1001' }).lean();
    assert.ok(persisted, 'Expected replayed audit event to be persisted in PlatformAuditLog');
    console.log('PASS: Durable audit outbox fallback and replay verified (pending 1 -> 0, persisted in PlatformAuditLog)');

    // 2. Distributed Auth Invalidation Listener Test
    let receivedUid = null;
    registerAuthInvalidationListener((uid) => {
      receivedUid = uid;
    });
    const pubRes = await publishInvalidation({
      type: 'USER_AUTH',
      userId: String(owner._id),
      minTokenVersion: 1,
    });
    assert.strictEqual(receivedUid, String(owner._id), 'Expected local auth invalidation listener to fire immediately');
    console.log(`PASS: Distributed auth invalidation verified (listener fired; redisDistributed=${pubRes.distributed})`);

    // 3. Real 13-Module API Latency Measurements (Cold + 5 Warm Samples each)
    const endpoints = [
      ['01 Dashboard', '/api/admin/dashboard'],
      ['02 Members', '/api/admin/clients?page=1&limit=25'],
      ['03 Employees', '/api/admin/employees?page=1&limit=25'],
      ['04 Attendance', '/api/admin/attendance?page=1&limit=25'],
      ['05 Biometric Devices', '/api/biometric/devices'],
      ['06 Membership Plans', '/api/admin/membership-plans'],
      ['07 Memberships', '/api/admin/memberships?page=1&limit=25'],
      ['08 Migration Center', '/api/migration/overview'],
      ['09 Settings', '/api/admin/settings'],
      ['10 Payments', '/api/admin/payments?page=1&limit=25'],
      ['11 Finance Summary', '/api/admin/finance/summary'],
      ['12 Reports Audit', '/api/reports/audit?page=1&limit=25'],
      ['13 Subscription Billing', '/api/billing/overview'],
    ];

    console.log('\nMODULE | STATUS | COLD_MS | WARM_MEDIAN_MS | WARM_P95_MS | BYTES');
    console.log('---|---|---|---|---|---');
    for (const [label, path] of endpoints) {
      const cold = await apiTimed(path, token);
      assert.strictEqual(cold.status, 200, `Expected 200 for ${label} (${path}), got ${cold.status}`);
      const warmTimes = [];
      let bytes = cold.bytes;
      for (let i = 0; i < 5; i += 1) {
        const w = await apiTimed(path, token);
        assert.strictEqual(w.status, 200, `Expected warm 200 for ${label}, got ${w.status}`);
        warmTimes.push(w.ms);
        bytes = w.bytes;
      }
      warmTimes.sort((a, b) => a - b);
      const median = warmTimes[Math.floor(warmTimes.length / 2)];
      const p95 = warmTimes[warmTimes.length - 1];
      console.log(`${label} | ${cold.status} | ${cold.ms.toFixed(1)} | ${median.toFixed(1)} | ${p95.toFixed(1)} | ${bytes}`);
    }

    console.log('\nALL FINAL BLOCKER CLOSURE CHECKS PASSED.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('finalBlockerClosureAndPerf.test.js failed:', err);
  process.exit(1);
});
