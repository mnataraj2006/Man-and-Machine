const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'sandbox_payment_testing' });
  const app = require('../server');

  const SaasPlan = require('../models/SaasPlan');
  const Tenant = require('../models/Tenant');
  const User = require('../models/User');
  const Branch = require('../models/Branch');
  const SaasSubscription = require('../models/SaasSubscription');
  const SaasPayment = require('../models/SaasPayment');
  const SaasInvoice = require('../models/SaasInvoice');
  const saasSubscriptionService = require('../services/saasSubscriptionService');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const api = async (path, { method = 'GET', token, body, headers = {} } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  const origEnv = { ...process.env };

  try {
    // Seed a published paid plan
    const plan = await SaasPlan.create({
      name: 'Pro Growth',
      code: 'PRO_GROWTH',
      status: 'PUBLISHED',
      isPublic: true,
      pricing: { monthly: 2999, quarterly: 7999, annual: 29999, currency: 'INR' },
      quotas: { maxBranches: 3, maxMembers: 1000, maxBiometricDevices: 4 },
      enabledFeatures: ['BIOMETRIC_ATTENDANCE', 'WHATSAPP_ALERTS'],
    });

    const platformOwner = await User.create({
      name: 'Platform Owner',
      email: 'owner@platform.test',
      phone: '9999988888',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });
    const ownerToken = jwt.sign(
      { id: platformOwner._id, role: platformOwner.role, tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    const makeRegPayload = (email, keySuffix) => ({
      planId: plan._id,
      billingInterval: 'MONTHLY',
      idempotencyKey: `idem_${keySuffix}_${Date.now()}`,
      gym: {
        name: `Test Gym ${keySuffix}`,
        email,
        phone: '9876543210',
        country: 'India',
        state: 'Tamil Nadu',
        city: 'Chennai',
        address: '100 Anna Salai',
      },
      owner: {
        name: `Owner ${keySuffix}`,
        email,
        phone: '9876543210',
        password: 'StrongPassword123!',
      },
      branch: {
        name: 'Main Branch',
        timezone: 'Asia/Kolkata',
        currency: 'INR',
      },
    });

    // 1. In NODE_ENV=production WITHOUT ALLOW_SANDBOX_PAYMENTS=true -> sandbox must be disabled!
    process.env.NODE_ENV = 'production';
    process.env.PAYMENT_MODE = 'sandbox';
    delete process.env.ALLOW_SANDBOX_PAYMENTS;
    delete process.env.ALLOW_SANDBOX_BILLING;

    const initDisabled = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('public1@gym.test', 'disabled'),
    });
    assert.strictEqual(initDisabled.status, 201);
    assert.strictEqual(initDisabled.data.sandboxTestingEnabled, false);
    assert.strictEqual(initDisabled.data.sandboxAuthorized, false);

    const compDisabled = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: initDisabled.data.order.orderId },
    });
    assert.strictEqual(compDisabled.status, 403, 'Sandbox completion must be rejected when disabled in production');

    // 2. Enable ALLOW_SANDBOX_PAYMENTS=true + allowlist -> unauthorized public user MUST STILL BE REJECTED!
    process.env.ALLOW_SANDBOX_PAYMENTS = 'true';
    process.env.SANDBOX_ALLOWED_EMAILS = 'qa-tester@gymos.test';
    process.env.SANDBOX_TEST_ACCESS_KEY = 'secret-tester-key-2026';

    const initUnauth = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('random-public@gym.test', 'unauth'),
    });
    assert.strictEqual(initUnauth.status, 201);
    assert.strictEqual(initUnauth.data.sandboxTestingEnabled, true);
    assert.strictEqual(initUnauth.data.sandboxAuthorized, false);

    const compUnauth = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: initUnauth.data.order.orderId },
    });
    assert.strictEqual(compUnauth.status, 403, 'Unauthorized user must be rejected from sandbox completion');

    // 3. Authorized tester via SANDBOX_ALLOWED_EMAILS -> completes full provisioning!
    const initAuth = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('qa-tester@gymos.test', 'auth1'),
    });
    assert.strictEqual(initAuth.status, 201);
    assert.strictEqual(initAuth.data.sandboxTestingEnabled, true);
    assert.strictEqual(initAuth.data.sandboxAuthorized, true);

    const compAuth = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: initAuth.data.order.orderId },
    });
    assert.strictEqual(compAuth.status, 200, 'Authorized tester should complete sandbox registration');
    assert(compAuth.data.token, 'Owner JWT token should be returned on initial activation');
    assert(compAuth.data.tenant?._id, 'Tenant should be provisioned');
    assert(compAuth.data.branch?._id, 'First branch should be provisioned');
    assert.strictEqual(compAuth.data.subscription?.status, 'ACTIVE');

    const createdTenant = await Tenant.findById(compAuth.data.tenant._id).lean();
    assert.strictEqual(createdTenant.isTestTenant, true, 'Sandbox tenant must be marked isTestTenant=true');
    assert.strictEqual(createdTenant.billingEnvironment, 'SANDBOX');

    const createdPayment = await SaasPayment.findOne({ tenantId: createdTenant._id }).lean();
    assert.strictEqual(createdPayment.isTestTransaction, true, 'Sandbox payment must be marked isTestTransaction=true');
    assert.strictEqual(createdPayment.environment, 'SANDBOX');

    const createdInvoice = await SaasInvoice.findOne({ tenantId: createdTenant._id }).lean();
    assert.strictEqual(createdInvoice.isTestInvoice, true);

    // 4. Duplicate payment completion request -> idempotent replay without new token or duplicate tenant
    const compDup = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: initAuth.data.order.orderId },
    });
    assert.strictEqual(compDup.status, 200);
    assert.strictEqual(compDup.data.alreadyCompleted, true);
    assert.strictEqual(compDup.data.token, null);

    // 5. Failed & Cancelled sandbox payment -> no tenant created
    const initFail = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('qa-tester2@gymos.test', 'fail1'),
      headers: { 'x-sandbox-test-key': 'secret-tester-key-2026' },
    });
    assert.strictEqual(initFail.data.sandboxAuthorized, true);
    const failRes = await api('/api/billing/public/register/cancel', {
      method: 'POST',
      body: { orderId: initFail.data.order.orderId, status: 'FAILED', reason: 'Simulated failure' },
    });
    assert.strictEqual(failRes.status, 200);
    assert.strictEqual(failRes.data.status, 'FAILED');
    const failedOwner = await User.findOne({ email: 'qa-tester2@gymos.test' }).lean();
    assert.strictEqual(failedOwner, null, 'Failed sandbox payment must not create owner user');

    // 6. Financial isolation: getPlatformAnalytics must exclude sandbox revenue & test tenants from live totals
    const analytics = await saasSubscriptionService.getPlatformAnalytics();
    assert.strictEqual(analytics.collectedRevenue, 0, 'Sandbox payment must not inflate live collectedRevenue');
    assert.strictEqual(analytics.totalGyms, 0, 'Test tenant must not inflate live totalGyms');
    assert.strictEqual(analytics.testTenantCount, 1);
    assert.strictEqual(analytics.testTransactionCount, 1);

    // 7. Platform Owner Payment Config & Tester Management
    const cfgRes = await api('/api/platform/settings/payment-config', { token: ownerToken });
    assert.strictEqual(cfgRes.status, 200);
    assert.strictEqual(cfgRes.data.config.paymentMode, 'SANDBOX');
    assert.strictEqual(cfgRes.data.config.sandboxTestingEnabled, true);
    assert.strictEqual(cfgRes.data.config.testTenantCount, 1);
    assert.strictEqual(cfgRes.data.config.testTransactionCount, 1);

    const inviteRes = await api('/api/platform/settings/sandbox-testers', {
      method: 'POST',
      token: ownerToken,
      body: { action: 'CREATE_TOKEN', label: 'QA Run', expiresInHours: 12 },
    });
    assert.strictEqual(inviteRes.status, 201);
    assert(inviteRes.data.token.startsWith('sbx_'));

    // 7b. Platform Owner sets ONE reusable sandbox access code -> reused across multiple arbitrary emails!
    const setReusableRes = await api('/api/platform/settings/sandbox-testers', {
      method: 'POST',
      token: ownerToken,
      body: { action: 'SET_REUSABLE_CODE', accessCode: 'MyReusableCode2026', enabled: true },
    });
    assert.strictEqual(setReusableRes.status, 200);
    assert.strictEqual(setReusableRes.data.config.reusableAccessCode.enabled, true);
    assert(!JSON.stringify(setReusableRes.data).includes('MyReusableCode2026'), 'Raw access code must never be exposed in config response');

    const regA = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('arbitrary-email-1@example.com', 'reuse1'),
    });
    assert.strictEqual(regA.status, 201);
    const compReuse1 = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: regA.data.order.orderId, sandboxAccessKey: 'MyReusableCode2026' },
    });
    assert.strictEqual(compReuse1.status, 200, 'Reusable code should work for first arbitrary email');

    const regB = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('arbitrary-email-2@example.com', 'reuse2'),
    });
    assert.strictEqual(regB.status, 201);
    const compReuse2 = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: regB.data.order.orderId, sandboxAccessKey: 'MyReusableCode2026' },
    });
    assert.strictEqual(compReuse2.status, 200, 'Same reusable code should work for second arbitrary email');

    // Disable reusable code -> subsequent attempt with that code must fail
    const disableRes = await api('/api/platform/settings/sandbox-testers', {
      method: 'POST',
      token: ownerToken,
      body: { action: 'SET_REUSABLE_CODE', enabled: false },
    });
    assert.strictEqual(disableRes.status, 200);
    assert.strictEqual(disableRes.data.config.reusableAccessCode.enabled, false);

    const regC = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('arbitrary-email-3@example.com', 'reuse3'),
    });
    const compDisabledCode = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: regC.data.order.orderId, sandboxAccessKey: 'MyReusableCode2026' },
    });
    assert.strictEqual(compDisabledCode.status, 403, 'Disabled reusable code must be rejected');

    // 8. Live mode blocks sandbox completion & rejects pay_sbx_ bypass
    process.env.PAYMENT_MODE = 'live';
    process.env.RAZORPAY_KEY_ID = 'rzp_live_test';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_live_secret';

    const compLive = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: initUnauth.data.order.orderId, sandboxAccessKey: inviteRes.data.token },
    });
    assert.strictEqual(compLive.status, 403, 'Sandbox completion must be blocked in live mode');

    console.log('✅ All Sandbox Payment Testing E2E tests passed!');
  } finally {
    process.env = origEnv;
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('❌ Sandbox Payment Testing tests failed:', err);
  process.exit(1);
});
