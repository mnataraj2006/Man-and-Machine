const assert = require('assert');
const { createTestEnvironment } = require('./testEnvironment');

async function run() {
  const env = await createTestEnvironment({ name: 'platform_phase2' });
  const Tenant = require('../models/Tenant');
  const User = require('../models/User');
  const Branch = require('../models/Branch');
  const ClientProfile = require('../models/ClientProfile');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const SaasFeature = require('../models/SaasFeature');
  const OwnershipTransfer = require('../models/OwnershipTransfer');
  const CustomerOffboarding = require('../models/CustomerOffboarding');
  const p2 = require('../services/platformPhase2Service');

  try {
    await Promise.all([OwnershipTransfer.init(), CustomerOffboarding.init()]);
    const ownerUser = await User.create({
      name: 'Platform Owner',
      email: 'po-p2@test.com',
      phone: '9990001101',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });
    const tenant = await Tenant.create({ name: 'Iron Gym P2', slug: 'iron-gym-p2', status: 'ACTIVE' });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main Branch', city: 'Kovilpatti', code: 'P2M' });
    const oldOwner = await User.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Old Owner',
      email: 'old-owner-p2@test.com',
      phone: '9990001102',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    const newOwner = await User.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'New Owner',
      email: 'new-owner-p2@test.com',
      phone: '9990001103',
      password: 'Password123!',
      role: 'GYM_ADMIN',
      status: 'ACTIVE',
    });
    await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Member One', phone: '9990001104', clientId: 'P2-01' });

    // 1. PO-11 — Ownership transfer & concurrent duplicate rejection
    console.log('1. Testing PO-11 ownership transfer...');
    const transfer = await p2.initiateOwnershipTransfer({
      tenantId: tenant._id,
      recipientEmail: newOwner.email,
      previousOwnerNextRole: 'GYM_ADMIN',
      reason: 'Business sale',
      actorUser: ownerUser,
    });
    assert.strictEqual(transfer.status, 'AWAITING_RECIPIENT_ACCEPTANCE');

    const dupErr = await p2
      .initiateOwnershipTransfer({
        tenantId: tenant._id,
        recipientEmail: newOwner.email,
        reason: 'Duplicate attempt',
        actorUser: ownerUser,
      })
      .catch((e) => e);
    assert.ok(dupErr instanceof Error, 'Concurrent ownership transfer must be prevented');

    // Cross-tenant recipient & platform staff rejected
    const staffErr = await p2
      .initiateOwnershipTransfer({
        tenantId: tenant._id,
        recipientEmail: ownerUser.email,
        reason: 'Invalid staff target',
        actorUser: ownerUser,
      })
      .catch((e) => e);
    assert.strictEqual(staffErr.statusCode, 400, 'Platform staff cannot become gym owner');

    // Executing unaccepted non-recovery transfer rejected with 409
    const unacceptedErr = await p2
      .executeOwnershipTransfer({
        transferId: transfer._id,
        reason: 'Premature execute',
        actorUser: ownerUser,
      })
      .catch((e) => e);
    assert.strictEqual(unacceptedErr.statusCode, 409, 'Unaccepted transfer must not execute');

    // Mark READY_FOR_TRANSFER after acceptance and execute
    transfer.status = 'READY_FOR_TRANSFER';
    transfer.recipientAcceptedAt = new Date();
    await transfer.save();

    const executed = await p2.executeOwnershipTransfer({
      transferId: transfer._id,
      reason: 'Verified sale agreement',
      actorUser: ownerUser,
    });
    assert.strictEqual(executed.status, 'COMPLETED');
    const updatedOld = await User.findById(oldOwner._id).lean();
    const updatedNew = await User.findById(newOwner._id).lean();
    assert.strictEqual(updatedOld.role, 'GYM_ADMIN');
    assert.strictEqual(updatedNew.role, 'GYM_OWNER');
    assert.strictEqual(String(updatedNew.tenantId), String(tenant._id));
    console.log('   ✓ PO-11 verified.');

    // 2. PO-12 — Controlled customer offboarding & retention hold
    console.log('2. Testing PO-12 customer offboarding...');
    const offb = await p2.initiateOffboarding({
      tenantId: tenant._id,
      reason: 'Voluntary closure',
      actorUser: ownerUser,
    });
    assert.strictEqual(offb.stage, 'INITIATED');
    assert.strictEqual(offb.snapshot.membersCount, 1);
    await p2.toggleRetentionHold({ offboardingId: offb._id, hold: true, reason: 'Tax audit', actorUser: ownerUser });
    // Invalid direct jump INITIATED -> ARCHIVED blocked by state machine
    const badJumpErr = await p2
      .advanceOffboardingStage({ offboardingId: offb._id, nextStage: 'ARCHIVED', note: 'Bypass', actorUser: ownerUser })
      .catch((e) => e);
    assert.strictEqual(badJumpErr.statusCode, 400, 'State machine must block INITIATED -> ARCHIVED');

    // Walk valid state transitions
    await p2.advanceOffboardingStage({ offboardingId: offb._id, nextStage: 'REVIEWED', note: 'Reviewed', actorUser: ownerUser });
    await p2.advanceOffboardingStage({ offboardingId: offb._id, nextStage: 'SCHEDULED', note: 'Scheduled', actorUser: ownerUser });
    await p2.advanceOffboardingStage({ offboardingId: offb._id, nextStage: 'RESTRICTED', note: 'Restricted', actorUser: ownerUser });
    await p2.advanceOffboardingStage({ offboardingId: offb._id, nextStage: 'ARCHIVED', note: 'Archived safely', actorUser: ownerUser });
    assert.strictEqual((await Tenant.findById(tenant._id).lean()).status, 'ARCHIVED');

    // Retention hold blocks ARCHIVED -> COMPLETED with 409
    const holdErr = await p2
      .advanceOffboardingStage({ offboardingId: offb._id, nextStage: 'COMPLETED', note: 'Attempt complete', actorUser: ownerUser })
      .catch((e) => e);
    assert.strictEqual(holdErr.statusCode, 409, 'Retention hold must block completion');

    await p2.advanceOffboardingStage({ offboardingId: offb._id, nextStage: 'RESTORED', note: 'Customer returned', actorUser: ownerUser });
    assert.strictEqual((await Tenant.findById(tenant._id).lean()).status, 'ACTIVE');
    console.log('   ✓ PO-12 verified.');

    // 3. PO-13 — Authorized full-tenant data export (secret exclusions & manifest)
    console.log('3. Testing PO-13 tenant data export...');
    const exportJob = await p2.createTenantExportJob({
      tenantId: tenant._id,
      datasets: ['tenant', 'branches', 'members'],
      format: 'JSON',
      purpose: 'Owner portability request',
      actorUser: ownerUser,
    });
    assert.strictEqual(exportJob.manifest.recordCounts.members, 1);
    assert.ok(exportJob.manifest.excludedCategories.includes('passwords'));
    assert.ok(exportJob.manifest.excludedCategories.includes('biometricTemplates'));
    assert.ok(exportJob.manifest.sha256Checksum);
    console.log('   ✓ PO-13 verified.');

    // 4. PO-23 — SaaS coupons (percentage, cap, validation)
    console.log('4. Testing PO-23 SaaS coupons...');
    await p2.createCoupon({
      payload: { code: 'LAUNCH20', name: 'Launch 20%', discountType: 'PERCENTAGE', discountValue: 20, maxDiscountAmount: 500, minPurchaseAmount: 1000 },
      actorUser: ownerUser,
    });
    const quote = await p2.validateAndQuoteCoupon({ code: 'LAUNCH20', amount: 4000, tenantId: tenant._id });
    assert.strictEqual(quote.discountAmount, 500, 'Cap of ₹500 must apply');
    assert.strictEqual(quote.finalAmount, 3500);
    const belowMinErr = await p2.validateAndQuoteCoupon({ code: 'LAUNCH20', amount: 500 }).catch((e) => e);
    assert.strictEqual(belowMinErr.statusCode, 400);
    console.log('   ✓ PO-23 verified.');

    // 5. PO-24 — Churn analytics & dunning policy
    console.log('5. Testing PO-24 churn analytics & dunning...');
    const plan = await SaasPlan.create({ name: 'Pro Plan', code: 'PRO_P2', pricing: { monthly: 2000, quarterly: 5500, annual: 20000 } });
    await SaasSubscription.create({
      subscriptionNumber: 'SUB-P2-001',
      tenantId: tenant._id,
      planId: plan._id,
      status: 'ACTIVE',
      billingInterval: 'MONTHLY',
      planSnapshot: { planName: 'Pro Plan', agreedPrice: 2000, currency: 'INR' },
    });
    const churn = await p2.getChurnAnalytics(6);
    assert.strictEqual(churn.sandboxExcluded, true);
    assert.strictEqual(churn.revenue.mrr, 2000);
    assert.strictEqual(churn.revenue.arr, 24000);
    assert.strictEqual(churn.rates.customerChurnRate, 0);
    const policy = await p2.updateDunningPolicy({ payload: { maxFollowUpAttempts: 5, channels: ['EMAIL', 'WHATSAPP'] }, actorUser: ownerUser });
    assert.strictEqual(policy.maxFollowUpAttempts, 5);
    console.log('   ✓ PO-24 verified.');

    // 6. PO-30 — Feature config history & rollback (creates new version!)
    console.log('6. Testing PO-30 feature config history & rollback...');
    const feat = await SaasFeature.create({ key: 'TEST_FEAT_P2', displayName: 'Test Feature', category: 'OPS', isActive: false });
    const v1 = await p2.recordFeatureConfigVersion({
      scope: 'GLOBAL_FEATURE',
      featureKey: feat.key,
      previousState: { isActive: true },
      newState: { isActive: false },
      reason: 'Temporarily disabled',
      actorUser: ownerUser,
    });
    const rolled = await p2.rollbackFeatureConfigVersion({ versionNumber: v1.versionNumber, reason: 'Issue resolved', actorUser: ownerUser });
    assert.strictEqual(rolled.scope, 'ROLLBACK');
    assert.strictEqual(rolled.versionNumber, v1.versionNumber + 1);
    assert.strictEqual((await SaasFeature.findOne({ key: feat.key }).lean()).isActive, true);
    console.log('   ✓ PO-30 verified.');

    console.log('\nPASS: platformPhase2.test.js');
  } finally {
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
