/**
 * Targeted Verification Suite for Scheduled & Immediate Membership Upgrades.
 */

const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const MembershipPlan = require('../models/MembershipPlan');
const Membership = require('../models/Membership');
const MembershipUpgrade = require('../models/MembershipUpgrade');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const PlatformAuditLog = require('../models/PlatformAuditLog');

const membershipUpgradeService = require('../services/membershipUpgradeService');

async function main() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    const tenant = await Tenant.create({ name: 'Upgrade Gym', slug: `upg-${Date.now()}`, status: 'ACTIVE' });
    const SaasPlan = require('../models/SaasPlan');
    const SaasSubscription = require('../models/SaasSubscription');
    const saasPlan = await SaasPlan.create({
      code: `UPG_TEST_${Date.now()}`,
      name: 'Upgrade Test Plan',
      pricing: { monthly: 1000, quarterly: 2700, annual: 10000, currency: 'INR' },
      limits: { maxBranches: -1, maxActiveMembers: -1, maxActiveClients: -1 },
      enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT'],
      status: 'PUBLISHED',
      isPublic: true,
    });
    await SaasSubscription.create({
      subscriptionNumber: `SUB-UPG-${Date.now()}`,
      tenantId: tenant._id,
      planId: saasPlan._id,
      status: 'ACTIVE',
      billingInterval: 'MONTHLY',
      currentPeriodStart: new Date(Date.now() - 86400000),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main Branch', city: 'Chennai', code: 'MB', isActive: true });
    const admin = await User.create({ tenantId: tenant._id, branchId: branch._id, name: 'Admin', email: 'admin@upg.local', phone: '9800012345', password: 'Password@123', role: 'GYM_OWNER', status: 'ACTIVE' });
    const planBasic = await MembershipPlan.create({ tenantId: tenant._id, name: 'Weight Training', durationDays: 30, price: 1000, isActive: true });
    const planPro = await MembershipPlan.create({ tenantId: tenant._id, name: 'Weight Training + Cardio', durationDays: 30, price: 1500, isActive: true });

    const member1 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Member One', phone: '9111122221' });
    const today = new Date();
    const in14Days = new Date(today.getTime() + 14 * 86400000);
    const ago15Days = new Date(today.getTime() - 15 * 86400000);

    // 1. Scheduled upgrade preserves active membership and starts day after expiry
    const cur1 = await Membership.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: member1._id,
      planId: planBasic._id,
      planName: planBasic.name,
      status: 'ACTIVE',
      startDate: ago15Days,
      expiryDate: in14Days,
      durationDays: 30,
      finalAmount: 1000,
      amount: 1000,
      paidAmount: 1000,
      paymentStatus: 'PAID',
    });

    const schedRes = await membershipUpgradeService.executeUpgrade({
      tenantId: tenant._id,
      membershipId: cur1._id,
      targetPlanId: planPro._id,
      upgradeType: 'SCHEDULED',
      paymentMethod: 'CASH',
      paymentOption: 'FULL',
      reason: 'Member wants cardio after current month',
      idempotencyKey: 'sched-key-1',
      user: admin,
    });
    assert.equal(schedRes.upgrade.status, 'SCHEDULED');
    assert.equal(schedRes.membership.status, 'UPCOMING');
    assert.equal(schedRes.payment.status, 'PAID');
    assert.equal(schedRes.payment.paymentMethod, 'CASH');
    const cur1Reload = await Membership.findById(cur1._id).lean();
    assert.equal(cur1Reload.status, 'ACTIVE');
    console.log('PASS: 1. Scheduled upgrade creates UPCOMING membership with instant CASH confirmation');

    // 2. Idempotency prevents duplicate upgrade
    const schedDup = await membershipUpgradeService.executeUpgrade({
      tenantId: tenant._id,
      membershipId: cur1._id,
      targetPlanId: planPro._id,
      upgradeType: 'SCHEDULED',
      paymentMethod: 'CASH',
      paymentOption: 'FULL',
      reason: 'Duplicate click',
      idempotencyKey: 'sched-key-1',
      user: admin,
    });
    assert.equal(schedDup.replayed, true);
    assert.equal(await MembershipUpgrade.countDocuments({ tenantId: tenant._id }), 1);
    console.log('PASS: 2. Duplicate upgrade prevented via idempotency key');

    // 3. Cancel scheduled upgrade preserves original active membership
    const cancelRes = await membershipUpgradeService.cancelScheduledUpgrade({
      tenantId: tenant._id,
      upgradeId: schedRes.upgrade._id,
      reason: 'Member changed mind',
      user: admin,
    });
    assert.equal(cancelRes.upgrade.status, 'CANCELLED');
    assert.equal((await Membership.findById(schedRes.membership._id).lean()).status, 'CANCELLED');
    assert.equal((await Membership.findById(cur1._id).lean()).status, 'ACTIVE');
    console.log('PASS: 3. Scheduled upgrade cancellation preserves active membership');

    // 4. Immediate upgrade calculates prorated credit from actually PAID amount
    const member2 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Member Two', phone: '9111122222' });
    const cur2 = await Membership.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: member2._id,
      planId: planBasic._id,
      planName: planBasic.name,
      status: 'ACTIVE',
      startDate: ago15Days,
      expiryDate: in14Days,
      durationDays: 30,
      finalAmount: 1000,
      amount: 1000,
      paidAmount: 1000,
      paymentStatus: 'PAID',
    });
    const quote = await membershipUpgradeService.getUpgradeQuote({
      tenantId: tenant._id,
      membershipId: cur2._id,
      targetPlanId: planPro._id,
      upgradeType: 'IMMEDIATE',
      user: admin,
    });
    assert.ok(quote.pricing.creditApplied > 0 && quote.pricing.creditApplied <= 1000);
    assert.equal(quote.pricing.finalPayableAmount, Math.round((1500 - quote.pricing.creditApplied) * 100) / 100);

    const immRes = await membershipUpgradeService.executeUpgrade({
      tenantId: tenant._id,
      membershipId: cur2._id,
      targetPlanId: planPro._id,
      upgradeType: 'IMMEDIATE',
      paymentMethod: 'CASH',
      paymentOption: 'FULL',
      reason: 'Immediate switch to cardio',
      user: admin,
    });
    assert.equal(immRes.upgrade.status, 'COMPLETED');
    assert.equal(immRes.membership.status, 'ACTIVE');
    assert.equal((await Membership.findById(cur2._id).lean()).status, 'UPGRADED');
    console.log('PASS: 4. Immediate upgrade applies prorated credit and supersedes previous membership');

    // 5. Complimentary membership receives 0 credit
    const member3 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Free Member', phone: '9111122223' });
    const cur3 = await Membership.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: member3._id,
      planId: planBasic._id,
      planName: planBasic.name,
      status: 'ACTIVE',
      startDate: ago15Days,
      expiryDate: in14Days,
      durationDays: 30,
      finalAmount: 0,
      amount: 0,
      paidAmount: 0,
      isFree: true,
      paymentStatus: 'FREE',
    });
    const freeQuote = await membershipUpgradeService.getUpgradeQuote({
      tenantId: tenant._id,
      membershipId: cur3._id,
      targetPlanId: planPro._id,
      upgradeType: 'IMMEDIATE',
      user: admin,
    });
    assert.equal(freeQuote.pricing.creditApplied, 0);
    assert.equal(freeQuote.pricing.finalPayableAmount, 1500);
    console.log('PASS: 5. Complimentary membership receives 0 credit');

    // 6. Scheduled upgrade automatic activation
    const member4 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Due Member', phone: '9111122224' });
    const oldMem = await Membership.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: member4._id,
      planId: planBasic._id,
      planName: planBasic.name,
      status: 'ACTIVE',
      startDate: new Date(Date.now() - 31 * 86400000),
      expiryDate: new Date(Date.now() - 1 * 86400000),
      durationDays: 30,
      paidAmount: 1000,
      paymentStatus: 'PAID',
    });
    const dueUpcoming = await Membership.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: member4._id,
      previousMembershipId: oldMem._id,
      planId: planPro._id,
      planName: planPro.name,
      status: 'UPCOMING',
      startDate: new Date(Date.now() - 3600000),
      expiryDate: new Date(Date.now() + 29 * 86400000),
      durationDays: 30,
      paidAmount: 1500,
      paymentStatus: 'PAID',
      transactionType: 'UPGRADE',
    });
    await MembershipUpgrade.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: member4._id,
      previousMembershipId: oldMem._id,
      newMembershipId: dueUpcoming._id,
      previousPlanName: planBasic.name,
      newPlanName: planPro.name,
      upgradeType: 'SCHEDULED',
      status: 'SCHEDULED',
      effectiveDate: dueUpcoming.startDate,
      newExpiryDate: dueUpcoming.expiryDate,
      reason: 'Scheduled activation test',
    });
    const actRes = await membershipUpgradeService.activateDueScheduledUpgrades({ tenantId: tenant._id });
    assert.equal(actRes.activatedCount, 1);
    assert.equal((await Membership.findById(dueUpcoming._id).lean()).status, 'ACTIVE');
    assert.equal((await Membership.findById(oldMem._id).lean()).status, 'EXPIRED');
    console.log('PASS: 6. Due scheduled upgrade activates automatically and expires previous membership');

    // 7. Upgrade report aggregates accurately + audit logs exist
    const report = await membershipUpgradeService.getUpgradeReport({ preset: 'last_30_days' }, admin);
    assert.equal(report.kpis.totalUpgrades, 3);
    assert.equal(report.kpis.cancelledCount, 1);
    assert.equal(report.kpis.completedCount, 2);
    assert.ok(report.kpis.totalCreditApplied > 0);
    const auditCount = await PlatformAuditLog.countDocuments({ tenantId: tenant._id, module: 'MEMBERSHIPS' });
    assert.ok(auditCount >= 3);
    console.log('PASS: 7. Upgrade report KPIs and centralized audit events verified');

    console.log('\nALL 7 MEMBERSHIP UPGRADE TESTS PASSED.');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
