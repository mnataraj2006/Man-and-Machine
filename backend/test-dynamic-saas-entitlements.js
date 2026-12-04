const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { createTestEnvironment, assertFixture, markTestServer } = require('./src/testing/testEnvironment');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_dynamic_saas_secret';

let app, SaasPlan, SaasPlanVersion, SaasFeature, SaasSubscription, Tenant, Branch, User, ClientProfile, saasSubscriptionService, entitlementService;

async function reqJson(baseUrl, method, path, body = null, token = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function run() {
  const fixture = await createTestEnvironment({ name: 'dynamic_saas_entitlements' });
  await assertFixture(fixture);
  app = require('./src/server');
  SaasPlan = require('./src/models/SaasPlan');
  SaasPlanVersion = require('./src/models/SaasPlanVersion');
  SaasFeature = require('./src/models/SaasFeature');
  SaasSubscription = require('./src/models/SaasSubscription');
  Tenant = require('./src/models/Tenant');
  Branch = require('./src/models/Branch');
  User = require('./src/models/User');
  ClientProfile = require('./src/models/ClientProfile');
  saasSubscriptionService = require('./src/services/saasSubscriptionService');
  entitlementService = require('./src/services/saasUsageEntitlementService');

  const server = markTestServer(http.createServer(app), fixture);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  await fixture.verifyServer(server);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Seed defaults & verify Basic / Premium + Feature Registry + Version History
    await saasSubscriptionService.ensureDefaultPlans();
    const plans = await SaasPlan.find({}).sort({ sortOrder: 1 }).lean();
    assert.strictEqual(plans.length, 2, 'Expected 2 initial default plans (Basic and Premium)');
    const basicPlan = plans.find((p) => p.code === 'BASIC');
    const premiumPlan = plans.find((p) => p.code === 'PREMIUM');
    assert(basicPlan && premiumPlan, 'Basic and Premium plans should exist');
    assert(!basicPlan.enabledFeatures.includes('CLIENT_LOGIN'), 'Basic must not include CLIENT_LOGIN');
    assert(!basicPlan.enabledFeatures.includes('CLIENT_PORTAL'), 'Basic must not include CLIENT_PORTAL');
    assert(premiumPlan.enabledFeatures.includes('CLIENT_LOGIN'), 'Premium must include CLIENT_LOGIN');
    assert(premiumPlan.enabledFeatures.includes('CLIENT_SELF_REGISTRATION'), 'Premium must include CLIENT_SELF_REGISTRATION');

    const registryCount = await SaasFeature.countDocuments();
    assert(registryCount >= 20, 'Central feature registry should be populated');
    const v1 = await SaasPlanVersion.findOne({ planId: basicPlan._id, version: 1 }).lean();
    assert(v1, 'Initial SaasPlanVersion v1 should be recorded');

    // 2. Create Platform Owner + Basic Gym + Premium Gym
    const platformOwner = await User.create({
      name: 'SaaS Owner',
      email: 'owner@gymos.test',
      phone: '9876500001',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });

    const basicTenant = await Tenant.create({ name: 'Iron Basic Gym', slug: 'iron-basic', status: 'ACTIVE' });
    const basicBranch = await Branch.create({ tenantId: basicTenant._id, name: 'Main', city: 'Chennai', isActive: true });
    const basicAdmin = await User.create({
      tenantId: basicTenant._id,
      branchId: basicBranch._id,
      name: 'Basic Admin',
      email: 'admin@ironbasic.test',
      phone: '9876500002',
      password: 'Password123!',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    await saasSubscriptionService.assignPlanToTenant(
      basicTenant._id,
      { planId: basicPlan._id, billingInterval: 'MONTHLY', status: 'ACTIVE' },
      platformOwner
    );

    const premTenant = await Tenant.create({ name: 'Apex Premium Gym', slug: 'apex-prem', status: 'ACTIVE' });
    const premBranch = await Branch.create({ tenantId: premTenant._id, name: 'HQ', city: 'Bengaluru', isActive: true });
    await saasSubscriptionService.assignPlanToTenant(
      premTenant._id,
      { planId: premiumPlan._id, billingInterval: 'HALF_YEARLY', status: 'ACTIVE' },
      platformOwner
    );

    const ownerLogin = await reqJson(baseUrl, 'POST', '/api/auth/login', {
      email: 'owner@gymos.test',
      password: 'Password123!',
    });
    assert.strictEqual(ownerLogin.status, 200);
    const ownerToken = ownerLogin.data.token;

    const basicAdminLogin = await reqJson(baseUrl, 'POST', '/api/auth/login', {
      email: 'admin@ironbasic.test',
      password: 'Password123!',
    });
    assert.strictEqual(basicAdminLogin.status, 200);
    const basicAdminToken = basicAdminLogin.data.token;

    // 3. Tenant isolation: Gym Admin cannot access Platform Plan APIs
    const forbiddenPlanCreate = await reqJson(
      baseUrl,
      'POST',
      '/api/billing/platform/plans',
      { name: 'Hack', code: 'HACK', pricing: { monthly: 1, quarterly: 1, annual: 1 } },
      basicAdminToken
    );
    assert.strictEqual(forbiddenPlanCreate.status, 403, 'Tenant admin must be denied platform plan creation');

    // 4. Feature dependency & unsupported validation
    const invalidCombo = await reqJson(
      baseUrl,
      'POST',
      '/api/billing/platform/plans',
      {
        name: 'Broken Plan',
        code: 'BROKEN',
        pricing: { monthly: 1000, quarterly: 2500, halfYearly: 4500, annual: 8000 },
        enabledFeatures: ['CLIENT_SELF_REGISTRATION'], // missing CLIENT_LOGIN & CLIENT_PORTAL
      },
      ownerToken
    );
    assert.strictEqual(invalidCombo.status, 400, 'Dependent feature combination must be rejected');

    const unsupportedCombo = await reqJson(
      baseUrl,
      'POST',
      '/api/billing/platform/plans',
      {
        name: 'Diet Plan',
        code: 'DIET',
        pricing: { monthly: 1000, quarterly: 2500, halfYearly: 4500, annual: 8000 },
        enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'DIET_MANAGEMENT'],
      },
      ownerToken
    );
    assert.strictEqual(unsupportedCombo.status, 400, 'Unsupported DIET_MANAGEMENT must be rejected');

    // 5. Dynamic plan creation, duplicate, update & version history, and quote validation
    const createdPlanRes = await reqJson(
      baseUrl,
      'POST',
      '/api/billing/platform/plans',
      {
        name: 'Pro Custom',
        code: 'PRO_CUSTOM',
        displayLabel: 'Best Value',
        pricing: {
          monthly: 2000,
          quarterly: 5400,
          halfYearly: 10000,
          annual: 18000,
          setupFee: 500,
          discounts: { monthly: 0, quarterly: 10, halfYearly: 10, annual: 20 },
          currency: 'INR',
        },
        limits: { maxBranches: 2, maxActiveClients: 5, maxTrainers: 2, maxEmployees: 5, maxAdmins: 2, maxBiometricDevices: 2 },
        enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'CLIENT_LOGIN', 'CLIENT_PORTAL'],
        status: 'PUBLISHED',
        isPublic: true,
      },
      ownerToken
    );
    assert.strictEqual(createdPlanRes.status, 201);
    const customPlanId = createdPlanRes.data.plan._id;

    const quoteRes = await reqJson(baseUrl, 'POST', '/api/billing/public/register/quote', {
      planId: customPlanId,
      billingInterval: 'HALF_YEARLY',
    });
    assert.strictEqual(quoteRes.status, 200);
    // 10000 - 10% (1000) + 500 setupFee = 9500
    assert.strictEqual(quoteRes.data.pricing.baseAmount, 9500, 'Backend quote must compute halfYearly discount + setupFee');

    const dupRes = await reqJson(baseUrl, 'POST', `/api/billing/platform/plans/${customPlanId}/duplicate`, {}, ownerToken);
    assert.strictEqual(dupRes.status, 201);
    assert.strictEqual(dupRes.data.plan.status, 'DRAFT');

    // 6. Public gym discovery & self-registration enforcement
    const pubGyms = await reqJson(baseUrl, 'GET', '/api/auth/public-gyms');
    assert.strictEqual(pubGyms.status, 200);
    const basicGymEntry = pubGyms.data.gyms.find((g) => g.slug === 'iron-basic');
    const premGymEntry = pubGyms.data.gyms.find((g) => g.slug === 'apex-prem');
    assert(basicGymEntry && basicGymEntry.onlineRegistrationAvailable === false, 'Basic gym must show onlineRegistrationAvailable: false');
    assert.strictEqual(basicGymEntry.branches.length, 0, 'Basic gym must not expose branches for online signup');
    assert(premGymEntry && premGymEntry.onlineRegistrationAvailable === true, 'Premium gym must show onlineRegistrationAvailable: true');
    assert(premGymEntry.branches.length > 0, 'Premium gym must expose its branches');

    // Branches endpoint must never auto-select a default tenant
    const missingSlugBranches = await reqJson(baseUrl, 'GET', '/api/branches');
    assert.strictEqual(missingSlugBranches.status, 400, 'GET /api/branches without tenantSlug must be rejected');

    // Cross-tenant branch injection must be rejected
    const crossBranchReg = await reqJson(baseUrl, 'POST', '/api/auth/register', {
      name: 'Cross Branch Attacker',
      email: 'cross@member.test',
      phone: '9876543219',
      password: 'Password123',
      confirmPassword: 'Password123',
      tenantSlug: 'apex-prem',
      branchId: basicBranch._id,
    });
    assert.strictEqual(crossBranchReg.status, 403, 'Cross-tenant branch selection must be denied');

    const basicSelfReg = await reqJson(baseUrl, 'POST', '/api/auth/register', {
      name: 'Blocked Self Member',
      email: 'blocked@member.test',
      phone: '9876543210',
      password: 'Password123',
      confirmPassword: 'Password123',
      tenantSlug: 'iron-basic',
      branchId: basicBranch._id,
    });
    assert.strictEqual(basicSelfReg.status, 403, 'Public self-registration on Basic gym must be denied');

    const premSelfReg = await reqJson(baseUrl, 'POST', '/api/auth/register', {
      name: 'Allowed Self Member',
      email: 'allowed@member.test',
      phone: '9876543211',
      password: 'Password123',
      confirmPassword: 'Password123',
      tenantSlug: 'apex-prem',
      branchId: premBranch._id,
    });
    assert.strictEqual(premSelfReg.status, 201, 'Public self-registration on Premium gym must succeed');

    // 7. Basic gym operational client creation (no login) vs login creation blocked
    const walkinRes = await reqJson(
      baseUrl,
      'POST',
      '/api/admin/clients',
      {
        name: 'Walkin Operational Client',
        email: 'walkin@ironbasic.test',
        phone: '9876543212',
        branchId: basicBranch._id,
        createLoginAccess: false,
      },
      basicAdminToken
    );
    assert.strictEqual(walkinRes.status, 201, 'Walk-in operational client creation must succeed on Basic');

    const blockedLoginCreate = await reqJson(
      baseUrl,
      'POST',
      '/api/admin/clients',
      {
        name: 'Login Client Blocked',
        email: 'loginblocked@ironbasic.test',
        phone: '9876543213',
        branchId: basicBranch._id,
        createLoginAccess: true,
      },
      basicAdminToken
    );
    assert.strictEqual(blockedLoginCreate.status, 403, 'Creating client login on Basic plan must be denied');

    const walkinProfile = await ClientProfile.findOne({ email: 'walkin@ironbasic.test' }).lean();
    assert(walkinProfile && !walkinProfile.userId, 'Walk-in client should have no User login yet');

    const blockedLink = await reqJson(
      baseUrl,
      'POST',
      `/api/admin/clients/${walkinProfile._id}/login-access`,
      {},
      basicAdminToken
    );
    assert.strictEqual(blockedLink.status, 403, 'Linking login on Basic plan must be denied');

    // 8. Upgrade Basic -> Premium and verify existing client linking + portal access
    await saasSubscriptionService.assignPlanToTenant(
      basicTenant._id,
      { planId: premiumPlan._id, billingInterval: 'MONTHLY', status: 'ACTIVE' },
      platformOwner
    );

    const linkRes = await reqJson(
      baseUrl,
      'POST',
      `/api/admin/clients/${walkinProfile._id}/login-access`,
      {},
      basicAdminToken
    );
    assert.strictEqual(linkRes.status, 201, 'Linking existing client after upgrade to Premium must succeed');
    const linkedProfile = await ClientProfile.findById(walkinProfile._id).lean();
    assert(linkedProfile.userId, 'Existing ClientProfile should now be linked to a User without duplicate');

    // Activate & test login + client portal, then downgrade back to Basic and verify denial
    const premClientLogin = await reqJson(baseUrl, 'POST', '/api/auth/login', {
      email: 'allowed@member.test',
      password: 'Password123',
    });
    assert.strictEqual(premClientLogin.status, 200);
    const premClientToken = premClientLogin.data.token;

    const portalOk = await reqJson(baseUrl, 'GET', '/api/client/dashboard', null, premClientToken);
    assert.strictEqual(portalOk.status, 200, 'Entitled client must access /api/client/dashboard');

    // Downgrade Premium gym -> Basic
    await saasSubscriptionService.assignPlanToTenant(
      premTenant._id,
      { planId: basicPlan._id, billingInterval: 'MONTHLY', status: 'ACTIVE' },
      platformOwner
    );

    const downgradedPortal = await reqJson(baseUrl, 'GET', '/api/client/dashboard', null, premClientToken);
    assert.strictEqual(downgradedPortal.status, 403, 'Downgraded client must be denied /api/client/dashboard');

    const downgradedLogin = await reqJson(baseUrl, 'POST', '/api/auth/login', {
      email: 'allowed@member.test',
      password: 'Password123',
    });
    assert.strictEqual(downgradedLogin.status, 403, 'Downgraded client login must be denied');

    const preservedProfile = await ClientProfile.findOne({ email: 'allowed@member.test' }).lean();
    assert(preservedProfile, 'Downgrade must NEVER delete existing ClientProfile records');

    // 9. Concurrent usage limit enforcement (maxTrainers = 2)
    await saasSubscriptionService.assignPlanToTenant(
      basicTenant._id,
      { planId: customPlanId, billingInterval: 'MONTHLY', status: 'ACTIVE' },
      platformOwner
    );
    const trainerResults = await Promise.all([
      entitlementService.assertWithinPlanLimit(basicTenant._id, 'trainers', { increment: true }).then(() => 'OK').catch((e) => e.code),
      entitlementService.assertWithinPlanLimit(basicTenant._id, 'trainers', { increment: true }).then(() => 'OK').catch((e) => e.code),
      entitlementService.assertWithinPlanLimit(basicTenant._id, 'trainers', { increment: true }).then(() => 'OK').catch((e) => e.code),
    ]);
    assert.strictEqual(trainerResults.filter((r) => r === 'OK').length, 2, 'Exactly 2 concurrent trainer slots allowed');
    assert.strictEqual(trainerResults.filter((r) => r === 'PLAN_LIMIT_REACHED').length, 1, '3rd concurrent request blocked');

    // 10. Private gym hiding, ADMIN_APPROVAL policy, and existing client verified activation
    await Tenant.updateOne(
      { _id: basicTenant._id },
      { $set: { 'memberRegistrationSettings.isPubliclyListed': false } }
    );
    const hiddenCheck = await reqJson(baseUrl, 'GET', '/api/auth/public-gyms');
    assert(!hiddenCheck.data.gyms.some((g) => g.slug === 'iron-basic'), 'Private gym must be hidden from public discovery');

    await saasSubscriptionService.assignPlanToTenant(
      premTenant._id,
      { planId: premiumPlan._id, billingInterval: 'MONTHLY', status: 'ACTIVE' },
      platformOwner
    );
    await Tenant.updateOne(
      { _id: premTenant._id },
      { $set: { 'memberRegistrationSettings.approvalPolicy': 'ADMIN_APPROVAL' } }
    );
    const pendingReg = await reqJson(baseUrl, 'POST', '/api/auth/register', {
      name: 'Approval Member',
      email: 'approval@member.test',
      phone: '9876543288',
      password: 'Password123',
      confirmPassword: 'Password123',
      tenantSlug: 'apex-prem',
      branchId: premBranch._id,
    });
    assert.strictEqual(pendingReg.status, 201);
    assert.strictEqual(pendingReg.data.pendingApproval, true);
    assert(!pendingReg.data.token, 'ADMIN_APPROVAL must not issue immediate login token');

    // Existing unlinked client profile verified activation (must require matching email AND phone)
    const existingWalkin = await ClientProfile.create({
      tenantId: premTenant._id,
      branchId: premBranch._id,
      name: 'Existing Walkin',
      email: 'existing.walkin@apex.test',
      phone: '+91 98765 11223',
      registrationSource: 'ADMIN_REGISTERED',
      accountAccessStatus: 'NOT_CREATED',
    });
    const wrongPhoneAct = await reqJson(baseUrl, 'POST', '/api/auth/request-member-activation', {
      tenantSlug: 'apex-prem',
      email: 'existing.walkin@apex.test',
      phone: '9999999999',
    });
    assert.strictEqual(wrongPhoneAct.status, 404, 'Mismatched phone must not link existing profile');

    const okAct = await reqJson(baseUrl, 'POST', '/api/auth/request-member-activation', {
      tenantSlug: 'apex-prem',
      email: 'existing.walkin@apex.test',
      phone: '9876511223',
    });
    assert.strictEqual(okAct.status, 200, 'Matching email + phone must send activation without duplicating profile');
    const profileCount = await ClientProfile.countDocuments({ tenantId: premTenant._id, email: 'existing.walkin@apex.test' });
    assert.strictEqual(profileCount, 1, 'Existing ClientProfile must not be duplicated');
    const updatedWalkin = await ClientProfile.findById(existingWalkin._id).lean();
    assert(updatedWalkin.userId, 'Existing ClientProfile should now be linked to pending User');

    console.log('ALL DYNAMIC SAAS SUBSCRIPTION & ENTITLEMENT TESTS PASSED!');
  } finally {
    await fixture.cleanup();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exitCode = 1;
});
