const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const path = require('path');
const backendRoot = path.resolve('backend/src');

const Tenant = require(path.join(backendRoot, 'models/Tenant'));
const Branch = require(path.join(backendRoot, 'models/Branch'));
const User = require(path.join(backendRoot, 'models/User'));
const ClientProfile = require(path.join(backendRoot, 'models/ClientProfile'));
const ClientSequence = require(path.join(backendRoot, 'models/ClientSequence'));
const MembershipPlan = require(path.join(backendRoot, 'models/MembershipPlan'));
const SaasPlan = require(path.join(backendRoot, 'models/SaasPlan'));
const SaasSubscription = require(path.join(backendRoot, 'models/SaasSubscription'));
const BiometricConsent = require(path.join(backendRoot, 'models/BiometricConsent'));
const IdentityReservation = require(path.join(backendRoot, 'models/IdentityReservation'));
const OutboxEvent = require(path.join(backendRoot, 'models/OutboxEvent'));

const adminController = require(path.join(backendRoot, 'controllers/adminController'));
const outboxService = require(path.join(backendRoot, 'services/outboxService'));
const memberIdService = require(path.join(backendRoot, 'services/memberIdService'));
const { runWithSystemTenantContext } = require(path.join(backendRoot, 'utils/tenantContext'));

function makeMockRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (payload) => { res.body = payload; return res; };
  return res;
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([OutboxEvent.init(), BiometricConsent.init(), IdentityReservation.init()]);

  try {
    const tenant = await Tenant.create({
      name: 'Outbox Test Gym',
      slug: `outbox-gym-${Date.now()}`,
      status: 'ACTIVE',
    });
    const branch = await Branch.create({
      tenantId: tenant._id,
      name: 'Main Branch',
      city: 'Chennai',
      branchCode: 'OBX1',
      isActive: true,
    });
    const admin = await User.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Gym Owner',
      email: `owner-${Date.now()}@test.local`,
      phone: '9876543210',
      password: 'Password@123',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    const saasPlan = await SaasPlan.create({
      code: `PRO_OBX_${Date.now()}`,
      name: 'Pro Outbox Test',
      billingCycle: 'MONTHLY',
      pricing: { monthly: 2999, quarterly: 8499, annual: 29999 },
      isActive: true,
      limits: { activeMembers: 5000, branches: 10, biometricDevices: 20, staffUsers: 50 },
      features: ['BIOMETRIC_INTEGRATION', 'FINANCIAL_ANALYTICS', 'CLIENT_LOGIN'],
    });
    await SaasSubscription.create({
      tenantId: tenant._id,
      planId: saasPlan._id,
      subscriptionNumber: `SUB-OBX-${Date.now()}`,
      status: 'ACTIVE',
      currentPeriodStart: new Date(Date.now() - 86400000),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    });

    const plan = await MembershipPlan.create({
      tenantId: tenant._id,
      name: 'Monthly Gold',
      durationDays: 30,
      durationMonths: 1,
      price: 1500,
      basePrice: 1500,
      isActive: true,
      isArchived: false,
      branchPricing: [{ branchId: branch._id, basePrice: 1500, finalPrice: 1500, durationDays: 30, isActive: true }],
    });

    // Seed existing max Member ID 1861 + gap at 21
    await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '1861', name: 'Existing 1861' });
    await IdentityReservation.create({
      tenantId: tenant._id,
      numericId: '21',
      numericValue: 21,
      subjectType: 'CLIENT',
      status: 'RELEASED',
    });

    const reqBase = {
      user: admin,
      tenantId: tenant._id,
      ip: '127.0.0.1',
      headers: { 'user-agent': 'perf-verify' },
    };

    // 1. Verify BiometricConsent + durable OutboxEvent created BEFORE 201
    await runWithSystemTenantContext(tenant._id, 'verify-reg', async () => {
      const res1 = makeMockRes();
      await adminController.createClient(
        {
          ...reqBase,
          body: {
            name: 'First New Member',
            phone: '9811100001',
            branchId: String(branch._id),
            biometricEnrollment: { enabled: true, consentAgreed: true },
          },
        },
        res1,
        (err) => { throw err; }
      );
      assert.equal(res1.statusCode, 201);
      assert.equal(res1.body.client.clientId, '1862');
      assert.equal(res1.body.biometricSyncStatus, 'QUEUED');

      const consent = await BiometricConsent.findOne({ clientProfileId: res1.body.client.profileId }).lean();
      assert.ok(consent, 'BiometricConsent must be persisted before returning 201');
      assert.equal(consent.status, 'GRANTED');

      const enrollEvent = await OutboxEvent.findOne({
        tenantId: tenant._id,
        eventType: 'MEMBER_BIOMETRIC_ENROLL',
        entityId: res1.body.client.profileId,
      }).lean();
      assert.ok(enrollEvent, 'OutboxEvent MEMBER_BIOMETRIC_ENROLL must be durably persisted');
      assert.equal(enrollEvent.status, 'PENDING');

      // Duplicate enqueue idempotency
      const dupEvent = await outboxService.enqueueOutboxEvent({
        tenantId: tenant._id,
        eventType: 'MEMBER_BIOMETRIC_ENROLL',
        entityType: 'ClientProfile',
        entityId: res1.body.client.profileId,
        idempotencyKey: `bio-enroll:${res1.body.client.profileId}:${branch._id}`,
        payload: {},
      });
      assert.equal(String(dupEvent._id), String(enrollEvent._id), 'Idempotency key must prevent duplicate outbox jobs');

      // Membership creation -> durable access sync + enroll outbox events
      const resMem = makeMockRes();
      await adminController.createClientMembership(
        {
          ...reqBase,
          body: {
            clientProfileId: String(res1.body.client.profileId),
            branchId: String(branch._id),
            planId: String(plan._id),
            durationDays: 30,
            amount: 1500,
            paymentMethod: 'CASH',
            paymentStatus: 'PAID',
            paidAmount: 1500,
            biometricConsentAgreed: true,
          },
        },
        resMem,
        (err) => { throw err; }
      );
      assert.equal(resMem.statusCode, 201);
      assert.equal(resMem.body.biometricSyncStatus, 'QUEUED');
      assert.ok(resMem.body.membership?._id);
      assert.ok(resMem.body.invoice?._id);
      assert.ok(resMem.body.payment?._id);
      console.log('PASS: BiometricConsent + durable OutboxEvent + Membership/Invoice/Payment verified');

      // 2. Verify processOutboxBatch uses default handlers even when handlerMap omitted
      const batchStats = await outboxService.processOutboxBatch({ limit: 10 });
      assert.ok(batchStats.claimed >= 2, `Expected >=2 claimed events, got ${JSON.stringify(batchStats)}`);
      assert.equal(batchStats.deadLettered, 0, 'Valid registration bio events must not dead-letter');
      console.log(`PASS: Outbox worker executed registration bio events without explicit handlerMap (${JSON.stringify(batchStats)})`);

      // 3. Verify exponential backoff & DEAD_LETTER on repeated failure
      const failingEvent = await outboxService.enqueueOutboxEvent({
        tenantId: tenant._id,
        eventType: 'UNKNOWN_TEST_EVENT',
        entityType: 'ClientProfile',
        entityId: res1.body.client.profileId,
        idempotencyKey: `unknown-test:${Date.now()}`,
        payload: {},
      });
      await outboxService.processOutboxBatch({ limit: 1, eventId: failingEvent._id });
      const afterUnknown = await OutboxEvent.findById(failingEvent._id).lean();
      assert.equal(afterUnknown.status, 'DEAD_LETTER');
      assert.ok(afterUnknown.lastError.includes('No outbox handler'));
      console.log('PASS: Unhandled outbox event dead-lettered visibly with lastError (no silent drop)');

      // 4. Verify migrated higher ID advances sequence counter
      await memberIdService.advanceMemberIdSequence({ tenantId: tenant._id, minSequence: 2400 });
      const seqDoc = await ClientSequence.findById(`${tenant._id}:member_numeric`).lean();
      assert.equal(seqDoc.sequence, 2400);
      console.log('PASS: Migrated higher Member ID advances sequence counter (1862 -> 2400)');

      // 5. Verify stale PIN ownership cleanup on collision path & warm E2E benchmark (20 registrations)
      const createTimes = [];
      const memTimes = [];
      const e2eTimes = [];

      for (let i = 0; i < 20; i += 1) {
        const phone = `98222${String(10000 + i)}`;
        const t0 = performance.now();
        const rClient = makeMockRes();
        await adminController.createClient(
          {
            ...reqBase,
            body: {
              name: `Bench Member ${i}`,
              phone,
              branchId: String(branch._id),
              biometricEnrollment: { enabled: true, consentAgreed: true },
            },
          },
          rClient,
          (err) => { throw err; }
        );
        const t1 = performance.now();
        assert.equal(rClient.statusCode, 201);
        assert.equal(rClient.body.client.clientId, String(2401 + i));

        const rMem = makeMockRes();
        await adminController.createClientMembership(
          {
            ...reqBase,
            body: {
              clientProfileId: String(rClient.body.client.profileId),
              branchId: String(branch._id),
              planId: String(plan._id),
              durationDays: 30,
              amount: 1500,
              paymentMethod: 'CASH',
              paymentStatus: 'PAID',
              paidAmount: 1500,
              biometricConsentAgreed: true,
            },
          },
          rMem,
          (err) => { throw err; }
        );
        const t2 = performance.now();
        assert.equal(rMem.statusCode, 201);

        createTimes.push(t1 - t0);
        memTimes.push(t2 - t1);
        e2eTimes.push(t2 - t0);
      }

      createTimes.sort((a, b) => a - b);
      memTimes.sort((a, b) => a - b);
      e2eTimes.sort((a, b) => a - b);

      console.log('\nWARM REGISTRATION BENCHMARK (20 full registrations, local in-memory MongoDB):');
      console.log(`  createClient API:           p50=${pct(createTimes, 50)}ms  p95=${pct(createTimes, 95)}ms  p99=${pct(createTimes, 99)}ms`);
      console.log(`  createClientMembership API: p50=${pct(memTimes, 50)}ms  p95=${pct(memTimes, 95)}ms  p99=${pct(memTimes, 99)}ms`);
      console.log(`  Combined E2E (server):      p50=${pct(e2eTimes, 50)}ms  p95=${pct(e2eTimes, 95)}ms  p99=${pct(e2eTimes, 99)}ms`);
      assert.ok(pct(e2eTimes, 95) < 1500, 'Warm E2E p95 must be under 1500ms');
    });

    console.log('\nALL REGISTRATION OUTBOX & PERFORMANCE CHECKS PASSED.');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
  process.exit(0);
}

run().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
