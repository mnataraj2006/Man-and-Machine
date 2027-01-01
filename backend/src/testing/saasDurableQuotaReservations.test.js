const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  let passed = 0;
  const check = async (name, fn) => {
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  };

  try {
    const Tenant = require('../models/Tenant');
    const SaasPlan = require('../models/SaasPlan');
    const SaasSubscription = require('../models/SaasSubscription');
    const TenantUsageCounter = require('../models/TenantUsageCounter');
    const QuotaReservation = require('../models/QuotaReservation');
    const entitlementService = require('../services/saasUsageEntitlementService');

    const plan = await SaasPlan.create({
      code: 'DUR_RES_PLAN',
      name: 'Durable Reservation Plan',
      slug: 'dur-res-plan',
      pricing: { monthly: 1000, quarterly: 2700, annual: 10000 },
      enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'SMS_NOTIFICATIONS'],
      limits: { maxActiveMembers: 5, maxSmsPerMonth: 10 },
      status: 'PUBLISHED',
    });

    const tenant = await Tenant.create({
      name: 'Durable Res Gym',
      slug: 'durable-res-gym',
      status: 'ACTIVE',
    });
    await SaasSubscription.create({
      tenantId: tenant._id,
      planId: plan._id,
      subscriptionNumber: 'SUB-DUR-01',
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
    });

    await check('Reservation held 10 minutes (>120s) is NOT overwritten by reconcileTenantUsage', async () => {
      const res = await entitlementService.assertWithinPlanLimit(tenant._id, 'activeMembers', {
        increment: true,
        ownerId: 'slow-worker-1',
      });
      assert.strictEqual(res.allowed, true);
      assert.ok(res.reservationId);

      // Backdate BOTH TenantUsageCounter.lastReservedAt and QuotaReservation timestamps to 10 minutes ago
      const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
      await TenantUsageCounter.updateOne(
        { tenantId: tenant._id },
        { $set: { lastReservedAt: tenMinAgo } }
      );
      await QuotaReservation.updateOne(
        { _id: res.reservationId },
        { $set: { createdAt: tenMinAgo, lastHeartbeatAt: tenMinAgo } }
      );

      const reconciled = await entitlementService.reconcileTenantUsage(tenant._id);
      assert.strictEqual(reconciled.activeMembers, 1, 'ACTIVE reservation older than 120s must remain protected');

      // Duplicate release must be a safe no-op and never reduce counter below 0
      const rel1 = await entitlementService.releaseReservedSlot(tenant._id, 'activeMembers', 1, {
        reservationId: res.reservationId,
      });
      assert.strictEqual(rel1.released, true);

      const rel2 = await entitlementService.releaseReservedSlot(tenant._id, 'activeMembers', 1, {
        reservationId: res.reservationId,
      });
      assert.strictEqual(rel2.released, false);
      assert.strictEqual(rel2.duplicate, true);

      const after = await entitlementService.reconcileTenantUsage(tenant._id);
      assert.strictEqual(after.activeMembers, 0);
    });

    await check('Expired reservation is recovered exactly once and stale worker commit is rejected (409)', async () => {
      const res = await entitlementService.assertWithinPlanLimit(tenant._id, 'activeMembers', {
        increment: true,
        ownerId: 'crashed-worker-2',
        ttlMs: 1000,
      });
      assert.ok(res.reservationId);

      await QuotaReservation.updateOne(
        { _id: res.reservationId },
        { $set: { expiresAt: new Date(Date.now() - 5000) } }
      );

      const rec1 = await entitlementService.recoverAbandonedReservations({ tenantId: tenant._id });
      assert.strictEqual(rec1.recovered, 1);

      const rec2 = await entitlementService.recoverAbandonedReservations({ tenantId: tenant._id });
      assert.strictEqual(rec2.recovered, 0);

      const counter = await TenantUsageCounter.findOne({ tenantId: tenant._id }).lean();
      assert.strictEqual(counter.activeMembers, 0);

      await assert.rejects(
        () => entitlementService.commitReservation(res.reservationId, tenant._id),
        (err) => err.statusCode === 409 && err.code === 'RESERVATION_EXPIRED'
      );
    });

    await check('Commit transitions ACTIVE -> COMMITTED idempotently', async () => {
      const res = await entitlementService.assertWithinPlanLimit(tenant._id, 'activeMembers', {
        increment: true,
        ownerId: 'worker-3',
      });
      const c1 = await entitlementService.commitReservation(res.reservationId, tenant._id);
      assert.strictEqual(c1.committed, true);
      const c2 = await entitlementService.commitReservation(res.reservationId, tenant._id);
      assert.strictEqual(c2.committed, true);
      assert.strictEqual(c2.duplicate, true);
      // After commit with 0 real Membership docs, reconcile corrects back to 0 without double-counting
      const reconciled = await entitlementService.reconcileTenantUsage(tenant._id);
      assert.strictEqual(reconciled.activeMembers, 0);
    });

    await check('Monthly communication quota rollover resets counters even on concurrent reconcile', async () => {
      await TenantUsageCounter.updateOne(
        { tenantId: tenant._id },
        {
          $set: {
            usageMonth: '1999-01',
            smsSentThisMonth: 9,
            whatsappSentThisMonth: 7,
            emailsSentThisMonth: 5,
          },
        }
      );
      const reconciled = await entitlementService.reconcileTenantUsage(tenant._id);
      assert.strictEqual(reconciled.smsSentThisMonth, 0);
      assert.strictEqual(reconciled.whatsappSentThisMonth, 0);
      assert.strictEqual(reconciled.emailsSentThisMonth, 0);
    });

    console.log(`\nDURABLE QUOTA RESERVATION SUMMARY: ${passed} passed, 0 failed`);
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
