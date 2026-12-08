const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');
const { classifyPlanType, resolvePlanPricingState } = require('../utils/planClassification');

async function run() {
  // 1. Unit checks for duration classification & pricing state
  assert.strictEqual(classifyPlanType(1), 'DAILY');
  assert.strictEqual(classifyPlanType(7), 'WEEKLY');
  assert.strictEqual(classifyPlanType(30), 'MONTHLY');
  assert.strictEqual(classifyPlanType(92), 'QUARTERLY');
  assert.strictEqual(classifyPlanType(182), 'HALF_YEARLY');
  assert.strictEqual(classifyPlanType(367), 'YEARLY');
  assert.strictEqual(classifyPlanType(45), 'CUSTOM');
  assert.strictEqual(classifyPlanType(30, 'SESSION'), 'SESSION');

  const unpricedState = resolvePlanPricingState({ price: 0, isFree: false, branchPricing: [] });
  assert.strictEqual(unpricedState.pricingStatus, 'NEEDS_CONFIGURATION');

  const freeState = resolvePlanPricingState({ price: 0, isFree: true, branchPricing: [] });
  assert.strictEqual(freeState.pricingStatus, 'FREE');
  assert.strictEqual(freeState.minPrice, 0);

  const env = await createTestEnvironment({ name: 'membership_plans' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const MembershipPlan = require('../models/MembershipPlan');
  const Membership = require('../models/Membership');
  const Payment = require('../models/Payment');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');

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

  const api = async (path, { method = 'GET', token, body } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  try {
    const saasPlan = await SaasPlan.create({
      code: 'PRO_PLANS_TEST',
      name: 'Pro Membership Plans',
      slug: 'pro-plans-test',
      pricing: { monthly: 2499, quarterly: 6999, annual: 24990 },
      enabledFeatures: [
        'GYM_ADMINISTRATION',
        'CLIENT_MANAGEMENT',
        'MEMBERSHIP_MANAGEMENT',
      ],
      limits: { maxBranches: 5, maxActiveClients: 500, maxBiometricDevices: 5 },
      isActive: true,
    });

    const tenantA = await Tenant.create({ name: 'Titan Gym', slug: 'titan-gym', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Apex Gym', slug: 'apex-gym', status: 'ACTIVE' });

    await SaasSubscription.create([
      {
        tenantId: tenantA._id,
        planId: saasPlan._id,
        subscriptionNumber: 'SUB-PLN-A',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
      },
      {
        tenantId: tenantB._id,
        planId: saasPlan._id,
        subscriptionNumber: 'SUB-PLN-B',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
      },
    ]);

    const branchA1 = await Branch.create({ tenantId: tenantA._id, name: 'Titan Main', city: 'Madurai', code: 'TM1', isActive: true });
    const branchA2 = await Branch.create({ tenantId: tenantA._id, name: 'Titan West', city: 'Madurai', code: 'TW1', isActive: true });
    const branchB1 = await Branch.create({ tenantId: tenantB._id, name: 'Apex Main', city: 'Trichy', code: 'AP1', isActive: true });

    const ownerA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Owner Titan',
      email: 'owner.titan@example.com',
      phone: '9000000001',
      password: 'Password123!',
      role: 'ADMIN',
      status: 'ACTIVE',
    });

    const ownerB = await User.create({
      tenantId: tenantB._id,
      branchId: branchB1._id,
      name: 'Owner Apex',
      email: 'owner.apex@example.com',
      phone: '9000000002',
      password: 'Password123!',
      role: 'ADMIN',
      status: 'ACTIVE',
    });

    const tokenA = signToken(ownerA);
    const tokenB = signToken(ownerB);

    // 2. Creating a non-free ₹0 plan marks it NEEDS_CONFIGURATION (never silently FREE)
    const unpricedCreateRes = await api('/api/admin/membership-plans', {
      method: 'POST',
      token: tokenA,
      body: {
        name: 'Unpriced Draft Plan',
        durationDays: 30,
        isFree: false,
        branchPricing: [
          { branchId: branchA1._id, isAvailable: true, basePrice: 0 },
        ],
      },
    });
    assert.strictEqual(unpricedCreateRes.status, 201);
    assert.strictEqual(unpricedCreateRes.data.plan.isFree, false);
    assert.strictEqual(unpricedCreateRes.data.plan.pricingStatus, 'NEEDS_CONFIGURATION');
    await MembershipPlan.deleteOne({ _id: unpricedCreateRes.data.plan._id });

    // 3. Create Free plan explicitly
    const freeRes = await api('/api/admin/membership-plans', {
      method: 'POST',
      token: tokenA,
      body: {
        name: '7-Day Free Trial',
        durationDays: 7,
        isFree: true,
        category: 'Trial',
        accessType: 'ALL_BRANCHES',
        branchPricing: [
          { branchId: branchA1._id, isAvailable: true, basePrice: 0 },
        ],
      },
    });
    assert.strictEqual(freeRes.status, 201);
    assert.strictEqual(freeRes.data.plan.planType, 'WEEKLY');
    assert.strictEqual(freeRes.data.plan.pricingStatus, 'FREE');
    assert.strictEqual(freeRes.data.plan.isFree, true);

    // 4. Create 92-day Quarterly plan with branch-specific pricing
    const qtrRes = await api('/api/admin/membership-plans', {
      method: 'POST',
      token: tokenA,
      body: {
        name: 'Quarterly Pro',
        code: 'QTR-PRO',
        durationDays: 92,
        accessType: 'SELECTED_BRANCHES',
        branchPricing: [
          { branchId: branchA1._id, isAvailable: true, basePrice: 4500 },
          { branchId: branchA2._id, isAvailable: true, basePrice: 4000 },
        ],
        benefits: ['Gym Floor Access', 'Steam & Sauna'],
      },
    });
    assert.strictEqual(qtrRes.status, 201);
    assert.strictEqual(qtrRes.data.plan.planType, 'QUARTERLY');
    assert.strictEqual(qtrRes.data.plan.pricingStatus, 'CONFIGURED');

    // 5. Simulate migrated plan with unconfigured price (92/182/367-day legacy import)
    const migratedUnpriced = await MembershipPlan.create({
      tenantId: tenantA._id,
      name: 'Migrated Annual 367',
      durationDays: 367,
      planType: 'YEARLY',
      price: 0,
      isFree: false,
      pricingStatus: 'NEEDS_CONFIGURATION',
      allBranches: true,
      isActive: true,
    });

    // 6. Create client + active membership + payment linked to Quarterly Pro
    const clientA = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientId: 'MM-PLN-001',
      fullName: 'Karthik Raja',
      phone: '9888877777',
      status: 'ACTIVE',
    });

    const originalEndDate = new Date(Date.now() + 86400000 * 5);
    const activeMembership = await Membership.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientId: clientA._id,
      planId: qtrRes.data.plan._id,
      planName: 'Quarterly Pro',
      startDate: new Date(),
      expiryDate: originalEndDate,
      price: 4500,
      pricePaid: 4500,
      finalAmount: 4500,
      status: 'ACTIVE',
    });

    await Payment.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientProfileId: clientA._id,
      membershipId: activeMembership._id,
      transactionId: 'TXN-PLN-001',
      description: 'Quarterly Pro Membership',
      amount: 4500,
      paymentMethod: 'UPI',
      status: 'PAID',
      date: new Date(),
    });

    // 7. Block assigning unconfigured plan on paid enrollment
    const unconfiguredEnrollRes = await api('/api/admin/memberships', {
      method: 'POST',
      token: tokenA,
      body: {
        clientId: clientA._id,
        planId: migratedUnpriced._id,
        branchId: branchA1._id,
        startDate: new Date().toISOString(),
      },
    });
    assert.strictEqual(unconfiguredEnrollRes.status, 400, 'Expected 400 when enrolling in unconfigured plan');

    // 8. List plans and verify summary, counts, and branchesCovered (no hardcoded 3!)
    const listRes = await api('/api/admin/membership-plans', { token: tokenA });
    assert.strictEqual(listRes.status, 200);
    assert.strictEqual(listRes.data.summary.totalPlans, 3);
    assert.strictEqual(listRes.data.summary.activePlans, 2);
    assert.strictEqual(listRes.data.summary.needsConfigurationPlans, 1);
    assert.strictEqual(listRes.data.summary.branchesCovered, 2);

    const listedQtr = listRes.data.plans.find((p) => String(p._id) === String(qtrRes.data.plan._id));
    assert(listedQtr, 'Quarterly Pro should be listed');
    assert.strictEqual(listedQtr.activeMembersCount, 1);
    assert.strictEqual(listedQtr.pricingSummary.minPrice, 4000);
    assert.strictEqual(listedQtr.pricingSummary.maxPrice, 4500);

    // 9. Details endpoint returns real revenue & upcoming expirations
    const detailRes = await api(`/api/admin/membership-plans/${qtrRes.data.plan._id}`, { token: tokenA });
    assert.strictEqual(detailRes.status, 200);
    assert.strictEqual(detailRes.data.activeMembershipsCount, 1);
    assert.strictEqual(detailRes.data.totalMembershipsCount, 1);
    assert.strictEqual(detailRes.data.upcomingExpirationsCount, 1);
    assert.strictEqual(detailRes.data.revenueTotal, 4500);

    // 10. Updating plan price does NOT alter existing purchased Membership
    const updateRes = await api(`/api/admin/membership-plans/${qtrRes.data.plan._id}`, {
      method: 'PUT',
      token: tokenA,
      body: {
        name: 'Quarterly Pro',
        durationDays: 95,
        branchPricing: [
          { branchId: branchA1._id, isAvailable: true, basePrice: 5200 },
          { branchId: branchA2._id, isAvailable: true, basePrice: 4800 },
        ],
      },
    });
    assert.strictEqual(updateRes.status, 200);
    const refreshedMembership = await Membership.findById(activeMembership._id).lean();
    assert.strictEqual(refreshedMembership.finalAmount, 4500, 'Existing membership finalAmount must remain unchanged');
    assert.strictEqual(
      new Date(refreshedMembership.expiryDate).getTime(),
      originalEndDate.getTime(),
      'Existing membership expiry must remain unchanged'
    );

    // 11. Delete preview blocks hard deletion for referenced plan, allows archiving
    const previewLinked = await api(`/api/admin/membership-plans/${qtrRes.data.plan._id}/delete-preview`, {
      token: tokenA,
    });
    assert.strictEqual(previewLinked.status, 200);
    assert.strictEqual(previewLinked.data.preview.canHardDelete, false);
    assert.strictEqual(previewLinked.data.preview.activeMembershipsCount, 1);
    assert.strictEqual(previewLinked.data.preview.paymentsCount, 1);

    const deleteLinkedRes = await api(`/api/admin/membership-plans/${qtrRes.data.plan._id}`, {
      method: 'DELETE',
      token: tokenA,
    });
    assert.strictEqual(deleteLinkedRes.status, 400, 'Referenced plan should not be hard deleted');

    const archiveRes = await api(`/api/admin/membership-plans/${qtrRes.data.plan._id}/archive`, {
      method: 'POST',
      token: tokenA,
    });
    assert.strictEqual(archiveRes.status, 200);
    assert.strictEqual(archiveRes.data.plan.isArchived, true);
    assert.strictEqual(archiveRes.data.plan.isActive, false);

    // 12. Duplicate & hard-delete unreferenced plan
    const dupRes = await api(`/api/admin/membership-plans/${freeRes.data.plan._id}/duplicate`, {
      method: 'POST',
      token: tokenA,
    });
    assert.strictEqual(dupRes.status, 201);
    const dupId = dupRes.data.plan._id;

    const previewUnused = await api(`/api/admin/membership-plans/${dupId}/delete-preview`, {
      token: tokenA,
    });
    assert.strictEqual(previewUnused.status, 200);
    assert.strictEqual(previewUnused.data.preview.canHardDelete, true);

    const hardDeleteRes = await api(`/api/admin/membership-plans/${dupId}`, {
      method: 'DELETE',
      token: tokenA,
    });
    assert.strictEqual(hardDeleteRes.status, 200);

    // 13. Cross-tenant isolation check
    const crossTenantDetail = await api(`/api/admin/membership-plans/${freeRes.data.plan._id}`, {
      token: tokenB,
    });
    assert.strictEqual(crossTenantDetail.status, 404);

    const crossTenantArchive = await api(`/api/admin/membership-plans/${freeRes.data.plan._id}/archive`, {
      method: 'POST',
      token: tokenB,
    });
    assert.strictEqual(crossTenantArchive.status, 404);

    console.log('✅ All membershipPlans functional tests passed!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('❌ membershipPlans tests failed:', err);
  process.exit(1);
});
