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
  const PlatformAuditLog = require('../models/PlatformAuditLog');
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

    const regularUser = await User.create({
      name: 'Regular User',
      email: 'user@regular.test',
      phone: '9999977777',
      password: 'Password123!',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    const regularToken = jwt.sign(
      { id: regularUser._id, role: regularUser.role, tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

    const makeRegPayload = (email, keySuffix) => ({
      planId: plan._id,
      billingInterval: 'MONTHLY',
      idempotencyKey: `idem_${keySuffix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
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

    // 2. Enable ALLOW_SANDBOX_PAYMENTS=true -> without configured reusable code, sandbox completion is rejected
    // Even if legacy env vars are present, they must NOT bypass DB reusable access code
    process.env.ALLOW_SANDBOX_PAYMENTS = 'true';
    process.env.SANDBOX_ALLOWED_EMAILS = 'legacy-bypass@gymos.test';
    process.env.SANDBOX_TEST_ACCESS_KEY = 'legacy-env-key-should-not-work';

    const initNoCode = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('legacy-bypass@gymos.test', 'nocode'),
    });
    assert.strictEqual(initNoCode.status, 201);
    assert.strictEqual(initNoCode.data.sandboxTestingEnabled, true);
    assert.strictEqual(initNoCode.data.sandboxAuthorized, false);

    const compNoCode = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: initNoCode.data.order.orderId, sandboxAccessKey: 'legacy-env-key-should-not-work' },
    });
    assert.strictEqual(compNoCode.status, 403, 'Legacy env vars must not bypass DB reusable access code');

    // 3. Unauthorized user cannot access platform payment config or sandbox settings
    const unauthCfg = await api('/api/platform/settings/payment-config', { token: regularToken });
    assert.strictEqual(unauthCfg.status, 403, 'Non-platform user must be rejected from payment-config');
    const unauthManage = await api('/api/platform/settings/sandbox-testers', {
      method: 'POST',
      token: regularToken,
      body: { action: 'SET_REUSABLE_CODE', accessCode: 'HackCode123' },
    });
    assert.strictEqual(unauthManage.status, 403, 'Non-platform user must be rejected from sandbox-testers');

    // Obsolete actions must be rejected
    const obsoleteRes = await api('/api/platform/settings/sandbox-testers', {
      method: 'POST',
      token: ownerToken,
      body: { action: 'ADD_EMAIL', email: 'qa@gymos.test' },
    });
    assert.strictEqual(obsoleteRes.status, 400, 'Obsolete ADD_EMAIL action must be rejected');

    // 4. Platform Owner sets ONE reusable sandbox access code
    const shortCodeRes = await api('/api/platform/settings/sandbox-testers', {
      method: 'POST',
      token: ownerToken,
      body: { action: 'SET_REUSABLE_CODE', accessCode: '123', enabled: true },
    });
    assert.strictEqual(shortCodeRes.status, 400, 'Short access code (<6 chars) must be rejected');

    const setReusableRes = await api('/api/platform/settings/sandbox-testers', {
      method: 'POST',
      token: ownerToken,
      body: { action: 'SET_REUSABLE_CODE', accessCode: 'MyReusableCode2026', enabled: true },
    });
    assert.strictEqual(setReusableRes.status, 200);
    assert.strictEqual(setReusableRes.data.config.reusableAccessCode.enabled, true);
    assert.strictEqual(setReusableRes.data.config.reusableAccessCode.configured, true);
    assert.strictEqual(setReusableRes.data.config.authorizedEmails, undefined);
    assert.strictEqual(setReusableRes.data.config.inviteTokens, undefined);
    assert.strictEqual(setReusableRes.data.config.envAllowedEmails, undefined);
    assert(!JSON.stringify(setReusableRes.data).includes('MyReusableCode2026'), 'Raw access code must never be exposed');

    // Incorrect code must be rejected
    const compWrongCode = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: initNoCode.data.order.orderId, sandboxAccessKey: 'WrongCode999' },
    });
    assert.strictEqual(compWrongCode.status, 403, 'Incorrect reusable code must be rejected');

    // 5. Register multiple test gyms with different arbitrary emails using the same reusable code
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
    assert(compReuse1.data.token, 'Owner JWT token should be returned on activation');
    assert(compReuse1.data.tenant?._id, 'Tenant should be provisioned');
    assert(compReuse1.data.branch?._id, 'First branch should be provisioned');
    assert.strictEqual(compReuse1.data.subscription?.status, 'ACTIVE');
    assert(
      Array.isArray(compReuse1.data.entitlements?.features) &&
        compReuse1.data.entitlements.features.includes('BIOMETRIC_ATTENDANCE'),
      'Subscription features should be assigned'
    );

    // Owner login verification
    const loginRes = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'arbitrary-email-1@example.com', password: 'StrongPassword123!' },
    });
    assert.strictEqual(loginRes.status, 200, 'Newly registered gym owner must be able to sign in');
    assert(loginRes.data.token, 'Owner login must return JWT token');

    const createdTenant = await Tenant.findById(compReuse1.data.tenant._id).lean();
    assert.strictEqual(createdTenant.isTestTenant, true, 'Sandbox tenant must be marked isTestTenant=true');
    assert.strictEqual(createdTenant.billingEnvironment, 'SANDBOX');

    const createdPayment = await SaasPayment.findOne({ tenantId: createdTenant._id }).lean();
    assert.strictEqual(createdPayment.isTestTransaction, true, 'Sandbox payment must be marked isTestTransaction=true');
    assert.strictEqual(createdPayment.environment, 'SANDBOX');

    const createdInvoice = await SaasInvoice.findOne({ tenantId: createdTenant._id }).lean();
    assert.strictEqual(createdInvoice.isTestInvoice, true);

    // Duplicate request protection -> idempotent replay without new token or duplicate records
    const compDup = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: regA.data.order.orderId, sandboxAccessKey: 'MyReusableCode2026' },
    });
    assert.strictEqual(compDup.status, 200);
    assert.strictEqual(compDup.data.alreadyCompleted, true);
    assert.strictEqual(compDup.data.token, null);
    assert.strictEqual(await Tenant.countDocuments({ contactEmail: 'arbitrary-email-1@example.com' }), 1);

    // Simulate legacy global unique indexes from pre-multi-tenant DB (when 1 gym exists)
    const FinanceConfig = require('../models/FinanceConfig');
    const SmsSettings = require('../models/SmsSettings');
    const PendingGymRegistration = require('../models/PendingGymRegistration');
    const { ensureRegistrationMultiTenantIndexes } = require('../services/registrationIndexService');

    await FinanceConfig.collection.createIndex({ key: 1 }, { unique: true, name: 'key_1' });
    await SmsSettings.collection.createIndex({ scopeKey: 1 }, { unique: true, name: 'scopeKey_1' });
    await Branch.collection.createIndex({ city: 1 }, { unique: true, name: 'city_1' });

    // Second gym with same reusable code, same city ("Chennai"), and "Main Branch":
    // Self-healing must resolve legacy global unique indexes & succeed!
    const regB = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('arbitrary-email-2@example.com', 'reuse2'),
    });
    assert.strictEqual(regB.status, 201);
    const compReuse2 = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: regB.data.order.orderId, sandboxAccessKey: 'MyReusableCode2026' },
    });
    assert.strictEqual(compReuse2.status, 200, 'Same reusable code should work for second arbitrary email & self-heal legacy indexes');

    const fcIdxs = await FinanceConfig.collection.indexes();
    assert(!fcIdxs.some((i) => i.name === 'key_1'), 'Legacy financeconfigs.key_1 should be dropped');
    const smsIdxs = await SmsSettings.collection.indexes();
    assert(!smsIdxs.some((i) => i.name === 'scopeKey_1'), 'Legacy smssettings.scopeKey_1 should be dropped');
    const brIdxs = await Branch.collection.indexes();
    assert(!brIdxs.some((i) => i.name === 'city_1'), 'Legacy branches.city_1 should be dropped');

    // 6. Rotate/generate random code -> old code must be rejected, new generated code must work
    const rotateRes = await api('/api/platform/settings/sandbox-testers', {
      method: 'POST',
      token: ownerToken,
      body: { action: 'SET_REUSABLE_CODE', enabled: true, rotate: true },
    });
    assert.strictEqual(rotateRes.status, 200);
    assert(rotateRes.data.generatedCode && rotateRes.data.generatedCode.startsWith('GYMOS-SBX-'));
    const rotatedCode = rotateRes.data.generatedCode;

    // Subsequent GET payment-config must NEVER expose the generated code
    const cfgAfterRotate = await api('/api/platform/settings/payment-config', { token: ownerToken });
    assert.strictEqual(cfgAfterRotate.status, 200);
    assert(!JSON.stringify(cfgAfterRotate.data).includes(rotatedCode), 'GET payment-config must not expose raw code');

    const regRotated = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('arbitrary-email-3@example.com', 'rotated'),
    });
    const compOldCode = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: regRotated.data.order.orderId, sandboxAccessKey: 'MyReusableCode2026' },
    });
    assert.strictEqual(compOldCode.status, 403, 'Old code must be rejected after rotation');

    const compNewCode = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: regRotated.data.order.orderId, sandboxAccessKey: rotatedCode },
    });
    assert.strictEqual(compNewCode.status, 200, 'Newly rotated code must authorize registration');

    // 7. Cancelled & Failed sandbox payment -> no tenant created
    const regCancel = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('cancelled-gym@example.com', 'cancel1'),
    });
    const cancelRes = await api('/api/billing/public/register/cancel', {
      method: 'POST',
      body: { orderId: regCancel.data.order.orderId, status: 'CANCELLED' },
    });
    assert.strictEqual(cancelRes.status, 200);
    assert.strictEqual(cancelRes.data.status, 'CANCELLED');
    assert.strictEqual(await User.findOne({ email: 'cancelled-gym@example.com' }).lean(), null);

    // 8. Financial isolation & accurate counts (3 test gyms, 3 test transactions)
    const analytics = await saasSubscriptionService.getPlatformAnalytics();
    assert.strictEqual(analytics.collectedRevenue, 0, 'Sandbox payment must not inflate live collectedRevenue');
    assert.strictEqual(analytics.totalGyms, 0, 'Test tenant must not inflate live totalGyms');
    assert.strictEqual(analytics.mrr, 0, 'Test subscriptions must not inflate live MRR');
    assert.strictEqual(analytics.arr, 0, 'Test subscriptions must not inflate live ARR');
    assert.strictEqual(analytics.testTenantCount, 3);
    assert.strictEqual(analytics.testTransactionCount, 3);

    const cfgSummary = await api('/api/platform/settings/payment-config', { token: ownerToken });
    assert.strictEqual(cfgSummary.data.config.testTenantCount, 3);
    assert.strictEqual(cfgSummary.data.config.testTransactionCount, 3);

    // 9. Disable reusable code -> subsequent attempt with rotated code must fail
    const disableRes = await api('/api/platform/settings/sandbox-testers', {
      method: 'POST',
      token: ownerToken,
      body: { action: 'SET_REUSABLE_CODE', enabled: false },
    });
    assert.strictEqual(disableRes.status, 200);
    assert.strictEqual(disableRes.data.config.reusableAccessCode.enabled, false);

    const regDisabledCode = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('arbitrary-email-4@example.com', 'disabled_code'),
    });
    const compDisabledCode = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: regDisabledCode.data.order.orderId, sandboxAccessKey: rotatedCode },
    });
    assert.strictEqual(compDisabledCode.status, 403, 'Disabled reusable code must be rejected');

    // Audit log check
    const auditActions = await PlatformAuditLog.find({ targetEntity: 'PlatformSettings' }).distinct('action');
    assert(auditActions.includes('SANDBOX_REUSABLE_CODE_UPDATED'), 'Update must be audited');
    assert(auditActions.includes('SANDBOX_REUSABLE_CODE_ROTATED'), 'Rotation must be audited');
    assert(auditActions.includes('SANDBOX_REUSABLE_CODE_DISABLED'), 'Disable must be audited');

    // 10. Duplicate email, RECOVERY_REQUIRED recovery, and concurrent double-click verification
    process.env.PAYMENT_MODE = 'sandbox';
    process.env.ALLOW_SANDBOX_PAYMENTS = 'true';
    await api('/api/platform/settings/sandbox-testers', {
      method: 'POST',
      token: ownerToken,
      body: { action: 'SET_REUSABLE_CODE', accessCode: 'LegacyFix2026', enabled: true },
    });

    // Duplicate owner email rejection with clear message
    const dupEmailInit = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('arbitrary-email-2@example.com', 'dup_email'),
    });
    assert.strictEqual(dupEmailInit.status, 409);
    assert(
      dupEmailInit.data.message.includes('already exists'),
      `Expected clear duplicate email message, got: ${dupEmailInit.data.message}`
    );

    // RECOVERY_REQUIRED recovery verification
    const regRec = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('recovery-gym@example.com', 'rec1'),
    });
    await PendingGymRegistration.updateOne(
      { 'payment.orderId': regRec.data.order.orderId },
      {
        $set: {
          status: 'RECOVERY_REQUIRED',
          'payment.status': 'CAPTURED',
          'payment.paymentId': `pay_sbx_rec_${Date.now()}`,
        },
      }
    );
    const compRec = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: regRec.data.order.orderId, sandboxAccessKey: 'LegacyFix2026' },
    });
    assert.strictEqual(compRec.status, 200, 'RECOVERY_REQUIRED registration must recover cleanly');
    assert.strictEqual(await Tenant.countDocuments({ contactEmail: 'recovery-gym@example.com' }), 1);

    // Concurrent double-click protection
    const regConc = await api('/api/billing/public/register/initiate', {
      method: 'POST',
      body: makeRegPayload('concurrent-gym@example.com', 'conc1'),
    });
    const [c1, c2] = await Promise.all([
      api('/api/billing/public/register/sandbox-complete', {
        method: 'POST',
        body: { orderId: regConc.data.order.orderId, sandboxAccessKey: 'LegacyFix2026' },
      }),
      api('/api/billing/public/register/sandbox-complete', {
        method: 'POST',
        body: { orderId: regConc.data.order.orderId, sandboxAccessKey: 'LegacyFix2026' },
      }),
    ]);
    assert(c1.status === 200 || c2.status === 200, 'At least one concurrent request must succeed');
    assert.strictEqual(
      await Tenant.countDocuments({ contactEmail: 'concurrent-gym@example.com' }),
      1,
      'Concurrent requests must create exactly one tenant'
    );

    // Re-disable before live mode & rate limit checks
    await api('/api/platform/settings/sandbox-testers', {
      method: 'POST',
      token: ownerToken,
      body: { action: 'SET_REUSABLE_CODE', enabled: false },
    });
    await ensureRegistrationMultiTenantIndexes();

    // 11. Live mode blocks sandbox completion
    process.env.PAYMENT_MODE = 'live';
    process.env.ALLOW_SANDBOX_PAYMENTS = 'false';
    process.env.RAZORPAY_KEY_ID = 'rzp_live_test';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_live_secret';

    const compLive = await api('/api/billing/public/register/sandbox-complete', {
      method: 'POST',
      body: { orderId: regDisabledCode.data.order.orderId, sandboxAccessKey: rotatedCode },
    });
    assert.strictEqual(compLive.status, 403, 'Sandbox completion must be blocked in live mode');

    // 12. Rate limiting check on sandbox-complete (max 15 per 15m -> returns 429)
    let got429 = false;
    for (let i = 0; i < 10; i += 1) {
      const rlRes = await api('/api/billing/public/register/sandbox-complete', {
        method: 'POST',
        body: { orderId: regDisabledCode.data.order.orderId, sandboxAccessKey: 'bad' },
      });
      if (rlRes.status === 429) {
        got429 = true;
        break;
      }
    }
    assert(got429, 'Rate limiter should return 429 after repeated sandbox-complete attempts');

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
