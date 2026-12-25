const assert = require('assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const SaasPlan = require('../models/SaasPlan');
const SaasSubscription = require('../models/SaasSubscription');
const ClientProfile = require('../models/ClientProfile');
const Membership = require('../models/Membership');
const MembershipPlan = require('../models/MembershipPlan');

const entitlementService = require('../services/saasUsageEntitlementService');

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    const plan = await SaasPlan.create({
      name: 'Test Limit Plan',
      code: 'TEST_LIMIT_3',
      isActive: true,
      pricing: { monthly: 1000, quarterly: 2700, annual: 10000, currency: 'INR' },
      limits: {
        maxBranches: 5,
        maxActiveMembers: 3,
        maxActiveClients: 3,
        maxTrainers: 5,
        maxEmployees: 10,
        maxAdmins: 5,
        maxBiometricDevices: 5,
      },
      enabledFeatures: ['GYM_ADMINISTRATION'],
    });

    const tenantA = await Tenant.create({ name: 'Human Mission Fitness Test', slug: 'hmf-test', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Other Gym', slug: 'other-gym-test', status: 'ACTIVE' });
    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Main A', city: 'Chennai', code: 'MA' });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Main B', city: 'Chennai', code: 'MB' });

    await SaasSubscription.create({
      subscriptionNumber: 'SUB-TEST-001',
      tenantId: tenantA._id,
      planId: plan._id,
      status: 'ACTIVE',
      billingInterval: 'MONTHLY',
      currentPeriodStart: new Date(Date.now() - 86400000),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    });

    const mPlan = await MembershipPlan.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Monthly',
      durationDays: 30,
      durationMonths: 1,
      price: 1000,
      isActive: true,
    });

    const now = new Date();
    const future = new Date(now.getTime() + 20 * 86400000);
    const past = new Date(now.getTime() - 5 * 86400000);

    // 1. 5 expired migrated members (ClientProfile.status === 'ACTIVE') -> 0 active quota
    for (let i = 1; i <= 5; i++) {
      const c = await ClientProfile.create({
        tenantId: tenantA._id,
        branchId: branchA._id,
        clientId: String(100 + i),
        name: `Expired ${i}`,
        phone: `900000010${i}`,
        status: 'ACTIVE',
      });
      await Membership.create({
        tenantId: tenantA._id,
        clientProfileId: c._id,
        branchId: branchA._id,
        planId: mPlan._id,
        planName: mPlan.name,
        status: 'EXPIRED',
        startDate: new Date(now.getTime() - 40 * 86400000),
        expiryDate: past,
        amount: 1000,
      });
    }

    // 2. 2 registered profiles with NO memberships -> 0 active quota
    for (let i = 1; i <= 2; i++) {
      await ClientProfile.create({
        tenantId: tenantA._id,
        branchId: branchA._id,
        clientId: String(200 + i),
        name: `NoMem ${i}`,
        phone: `900000020${i}`,
        status: 'ACTIVE',
      });
    }

    // 3. 1 active member with TWO active memberships -> counts as 1
    const multiMemClient = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientId: '301',
      name: 'Multi Active',
      phone: '9000000301',
      status: 'ACTIVE',
    });
    await Membership.create({
      tenantId: tenantA._id,
      clientProfileId: multiMemClient._id,
      branchId: branchA._id,
      planId: mPlan._id,
      planName: 'Plan 1',
      status: 'ACTIVE',
      startDate: now,
      expiryDate: future,
      amount: 1000,
    });
    await Membership.create({
      tenantId: tenantA._id,
      clientProfileId: multiMemClient._id,
      branchId: branchA._id,
      planId: mPlan._id,
      planName: 'Plan 2',
      status: 'ACTIVE',
      startDate: now,
      expiryDate: new Date(now.getTime() + 40 * 86400000),
      amount: 1500,
    });

    // 4. 1 soft-deleted member with ACTIVE membership -> 0 active quota
    const deletedClient = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientId: '401',
      name: 'Deleted Member',
      phone: '9000000401',
      status: 'ACTIVE',
      isDeleted: true,
    });
    await Membership.create({
      tenantId: tenantA._id,
      clientProfileId: deletedClient._id,
      branchId: branchA._id,
      planId: mPlan._id,
      planName: mPlan.name,
      status: 'ACTIVE',
      startDate: now,
      expiryDate: future,
      amount: 1000,
    });

    // 5. 1 frozen member -> 0 active quota
    const frozenClient = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientId: '501',
      name: 'Frozen Member',
      phone: '9000000501',
      status: 'ACTIVE',
    });
    await Membership.create({
      tenantId: tenantA._id,
      clientProfileId: frozenClient._id,
      branchId: branchA._id,
      planId: mPlan._id,
      planName: mPlan.name,
      status: 'FROZEN',
      startDate: now,
      expiryDate: future,
      amount: 1000,
    });

    // 6. 1 reversed membership -> 0 active quota
    const revClient = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientId: '601',
      name: 'Reversed Member',
      phone: '9000000601',
      status: 'ACTIVE',
    });
    await Membership.create({
      tenantId: tenantA._id,
      clientProfileId: revClient._id,
      branchId: branchA._id,
      planId: mPlan._id,
      planName: mPlan.name,
      status: 'ACTIVE',
      startDate: now,
      expiryDate: future,
      amount: 1000,
      reversal: { isReversed: true },
    });

    // 7. Tenant B active member -> must NOT affect Tenant A
    const otherClient = await ClientProfile.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      clientId: '701',
      name: 'Other Tenant Member',
      phone: '9000000701',
      status: 'ACTIVE',
    });
    await Membership.create({
      tenantId: tenantB._id,
      clientProfileId: otherClient._id,
      branchId: branchB._id,
      planId: mPlan._id,
      planName: mPlan.name,
      status: 'ACTIVE',
      startDate: now,
      expiryDate: future,
      amount: 1000,
    });

    // Reconcile: 11 total profiles in Tenant A, ONLY 1 active unique member!
    const counter1 = await entitlementService.reconcileTenantUsage(tenantA._id);
    assert.equal(counter1.activeMembers, 1, 'Expected exactly 1 unique active member despite 11 profiles');
    console.log('PASS 1: Expired, no-membership, deleted, frozen, reversed, duplicate & cross-tenant excluded (1/3)');

    // 8. At 1/3 -> allowed
    const check1 = await entitlementService.assertWithinPlanLimit(tenantA._id, 'activeMembers', { increment: false });
    assert.equal(check1.allowed, true);
    assert.equal(check1.current, 1);
    assert.equal(check1.limit, 3);
    console.log('PASS 2: Registration allowed when below active member limit (1/3)');

    // 9. Add 2 more active members -> 3/3 -> at limit, blocked!
    for (let i = 1; i <= 2; i++) {
      const c = await ClientProfile.create({
        tenantId: tenantA._id,
        branchId: branchA._id,
        clientId: String(800 + i),
        name: `Active Extra ${i}`,
        phone: `900000080${i}`,
        status: 'ACTIVE',
      });
      await Membership.create({
        tenantId: tenantA._id,
        clientProfileId: c._id,
        branchId: branchA._id,
        planId: mPlan._id,
        planName: mPlan.name,
        status: 'ACTIVE',
        startDate: now,
        expiryDate: future,
        amount: 1000,
      });
    }

    const counter2 = await entitlementService.reconcileTenantUsage(tenantA._id);
    entitlementService.invalidateEntitlementCache(tenantA._id);
    assert.equal(counter2.activeMembers, 3);

    await assert.rejects(
      () => entitlementService.assertWithinPlanLimit(tenantA._id, 'activeMembers', { increment: false }),
      (err) => {
        assert.equal(err.code, 'PLAN_LIMIT_REACHED');
        assert.match(err.message, /current usage: 3\/3/);
        return true;
      }
    );
    console.log('PASS 3: Blocked cleanly when actual unique active members hit limit (3/3)');

    console.log('\nALL SAAS ACTIVE MEMBER LIMIT REGRESSION CHECKS PASSED.');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
