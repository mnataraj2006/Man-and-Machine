const assert = require('assert');
const { createTestEnvironment } = require('./testEnvironment');
const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const SaasPlan = require('../models/SaasPlan');
const SaasSubscription = require('../models/SaasSubscription');
const SaasInvoice = require('../models/SaasInvoice');
const saasSubscriptionService = require('../services/saasSubscriptionService');
const entitlementService = require('../services/saasUsageEntitlementService');

async function run() {
  const env = await createTestEnvironment({ name: 'sub_billing' });
  try {
    await entitlementService.ensureFeatureRegistrySynced({ force: true });

    const [basicPlan, premiumPlan, enterprisePlan] = await SaasPlan.create([
      {
        code: 'BASIC',
        name: 'Basic',
        description: 'Core gym operations',
        pricing: { monthly: 1499, quarterly: 3999, halfYearly: 7499, annual: 14999, currency: 'INR' },
        limits: { maxBranches: 1, maxActiveMembers: 250, maxActiveClients: 250, maxEmployees: 10, maxTrainers: 5, maxBiometricDevices: 2 },
        enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT'],
        isPublic: true,
        status: 'PUBLISHED',
        sortOrder: 1,
      },
      {
        code: 'PREMIUM',
        name: 'Premium',
        description: 'Multi-branch & WhatsApp',
        pricing: { monthly: 2999, quarterly: 7999, halfYearly: 14999, annual: 29999, currency: 'INR' },
        limits: { maxBranches: 5, maxActiveMembers: 1500, maxActiveClients: 1500, maxEmployees: 50, maxTrainers: 25, maxBiometricDevices: 10 },
        enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'MULTI_BRANCH', 'WHATSAPP_NOTIFICATIONS'],
        isPublic: true,
        status: 'PUBLISHED',
        sortOrder: 2,
      },
      {
        code: 'ENTERPRISE',
        name: 'Enterprise',
        description: 'Unlimited scale',
        pricing: { monthly: 5999, quarterly: 15999, halfYearly: 29999, annual: 59999, currency: 'INR' },
        limits: { maxBranches: -1, maxActiveMembers: -1, maxActiveClients: -1, maxEmployees: -1, maxTrainers: -1, maxBiometricDevices: -1 },
        enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'MULTI_BRANCH', 'WHATSAPP_NOTIFICATIONS', 'CUSTOM_BRANDING'],
        isPublic: true,
        status: 'PUBLISHED',
        sortOrder: 3,
      },
    ]);

    const tenant = await Tenant.create({
      name: 'Titan Gym',
      slug: `titan-${Date.now()}`,
      contactEmail: 'billing@titangym.in',
      contactPhone: '9000000099',
      state: 'Tamil Nadu',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
    });
    const otherTenant = await Tenant.create({
      name: 'Other Gym',
      slug: `other-${Date.now()}`,
      contactEmail: 'other@gym.in',
      contactPhone: '9000000088',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
    });

    const branch1 = await Branch.create({ tenantId: tenant._id, name: 'HQ', city: 'Chennai', code: 'CHN', isActive: true });
    const branch2 = await Branch.create({ tenantId: tenant._id, name: 'West', city: 'Coimbatore', code: 'CBE', isActive: true });
    const adminUser = await User.create({
      tenantId: tenant._id,
      name: 'Titan Owner',
      email: `titan-${Date.now()}@gymos.local`,
      phone: '9000000099',
      password: 'hashedpassword123',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });

    // Active member (with active Membership) + soft-deleted member (with active Membership) + active employee
    const [activeProfile, deletedProfile] = await ClientProfile.create([
      { tenantId: tenant._id, branchId: branch1._id, clientId: 'CHN-001', name: 'Active Member', phone: '9888888801', status: 'ACTIVE', isDeleted: false },
      { tenantId: tenant._id, branchId: branch1._id, clientId: 'CHN-002', name: 'Deleted Member', phone: '9888888802', status: 'ACTIVE', isDeleted: true },
    ]);
    const Membership = require('../models/Membership');
    const nowMem = new Date();
    const expMem = new Date(nowMem.getTime() + 30 * 86400000);
    await Membership.create([
      { tenantId: tenant._id, branchId: branch1._id, clientProfileId: activeProfile._id, planName: 'Monthly', status: 'ACTIVE', startDate: nowMem, expiryDate: expMem, amount: 1000 },
      { tenantId: tenant._id, branchId: branch1._id, clientProfileId: deletedProfile._id, planName: 'Monthly', status: 'ACTIVE', startDate: nowMem, expiryDate: expMem, amount: 1000 },
    ]);
    await Employee.create({
      tenantId: tenant._id,
      branchId: branch1._id,
      employeeId: 'EMP-001',
      fullName: 'Front Desk Staff',
      phone: '9888888803',
      designation: 'Receptionist',
      department: 'Operations',
      employmentStatus: 'ACTIVE',
    });

    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 86400000);
    await SaasSubscription.create({
      subscriptionNumber: `SUB-TITAN-${Date.now()}`,
      tenantId: tenant._id,
      planId: premiumPlan._id,
      status: 'ACTIVE',
      billingInterval: 'MONTHLY',
      startDate: now,
      currentPeriodStart: now,
      currentPeriodEnd: nextMonth,
      nextBillingDate: nextMonth,
    });

    // 1. Usage reconciliation
    const usage = await entitlementService.reconcileTenantUsage(tenant._id);
    assert.strictEqual(usage.activeMembers, 1, 'Soft-deleted members must not be counted');
    assert.strictEqual(usage.employees, 1, 'Active employees using employmentStatus=ACTIVE must be counted');
    assert.strictEqual(usage.branches, 2);

    // 2. Overview & authoritative plan actions
    const overview = await saasSubscriptionService.getTenantBillingOverview(tenant._id);
    assert.strictEqual(overview.planActions[String(premiumPlan._id)].MONTHLY.actionType, 'CURRENT_PLAN');
    assert.strictEqual(overview.planActions[String(premiumPlan._id)].ANNUAL.actionType, 'CHANGE_BILLING_CYCLE');
    assert.strictEqual(overview.planActions[String(basicPlan._id)].MONTHLY.actionType, 'DOWNGRADE');
    assert.strictEqual(overview.planActions[String(enterprisePlan._id)].MONTHLY.actionType, 'UPGRADE');
    assert.strictEqual(overview.autoRenewalSupported, false);

    // 3. Downgrade blocked when usage exceeds target limits (2 branches > Basic maxBranches 1)
    const downgradePreview = await saasSubscriptionService.previewPlanChange(tenant._id, {
      targetPlanId: basicPlan._id,
      billingInterval: 'MONTHLY',
    });
    assert.strictEqual(downgradePreview.actionType, 'DOWNGRADE');
    assert.strictEqual(downgradePreview.eligible, false);
    assert(downgradePreview.exceededLimits.some((l) => l.resource === 'branches'));

    await assert.rejects(
      () => saasSubscriptionService.requestPlanChange(tenant._id, { targetPlanId: basicPlan._id, billingInterval: 'MONTHLY' }, adminUser),
      (err) => err.code === 'DOWNGRADE_LIMIT_EXCEEDED' && err.statusCode === 409
    );

    // 4. Upgrade preview + sandbox checkout + complete + invoice immutability
    const upgradePreview = await saasSubscriptionService.previewPlanChange(tenant._id, {
      targetPlanId: enterprisePlan._id,
      billingInterval: 'QUARTERLY',
    });
    assert.strictEqual(upgradePreview.actionType, 'UPGRADE');
    assert.strictEqual(upgradePreview.eligible, true);
    assert(upgradePreview.newlyUnlockedFeatures.includes('CUSTOM_BRANDING'));

    const orderRes = await saasSubscriptionService.createBillingCheckoutOrder(
      tenant._id,
      { planId: enterprisePlan._id, billingInterval: 'QUARTERLY' },
      adminUser
    );
    assert.strictEqual(orderRes.invoice.isTestInvoice, true);
    assert.strictEqual(orderRes.invoice.customerInfo.name, 'Titan Gym');

    // Cross-tenant access must fail
    await assert.rejects(
      () => saasSubscriptionService.getTenantInvoiceById(otherTenant._id, orderRes.invoice._id),
      (err) => err.statusCode === 403
    );

    const captured = await saasSubscriptionService.completeSandboxPayment(
      tenant._id,
      { orderId: orderRes.order.orderId },
      adminUser
    );
    assert.strictEqual(captured.payment.status, 'CAPTURED');
    assert.strictEqual(captured.subscription.status, 'ACTIVE');
    assert.strictEqual(String(captured.subscription.planId), String(enterprisePlan._id));

    // Update billing profile -> historical invoice must remain unchanged
    await saasSubscriptionService.updateBillingProfile(tenant._id, { name: 'Titan Gym Updated' }, adminUser);
    const historicalInv = await SaasInvoice.findById(orderRes.invoice._id).lean();
    assert.strictEqual(historicalInv.customerInfo.name, 'Titan Gym', 'Historical invoice must remain immutable');

    // 5. Eligible downgrade + withdraw + cancel/resume
    await Branch.updateOne({ _id: branch2._id }, { $set: { isActive: false } });
    await entitlementService.reconcileTenantUsage(tenant._id);
    const eligibleDowngrade = await saasSubscriptionService.requestPlanChange(
      tenant._id,
      { targetPlanId: basicPlan._id, billingInterval: 'MONTHLY' },
      adminUser
    );
    assert.strictEqual(eligibleDowngrade.scheduled, true);

    const withdrawn = await saasSubscriptionService.withdrawScheduledChanges(tenant._id, adminUser);
    assert.strictEqual(withdrawn.scheduledPlanId, null);

    const cancelled = await saasSubscriptionService.cancelSubscription(tenant._id, { immediate: false, reason: 'Testing' }, adminUser);
    assert.strictEqual(cancelled.cancelAtPeriodEnd, true);

    const resumed = await saasSubscriptionService.withdrawScheduledChanges(tenant._id, adminUser);
    assert.strictEqual(resumed.cancelAtPeriodEnd, false);

    console.log('PASS: All subscription & billing lifecycle, usage, downgrade validation, sandbox, and tenant isolation assertions passed.');
  } finally {
    await env.cleanup();
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { run };
