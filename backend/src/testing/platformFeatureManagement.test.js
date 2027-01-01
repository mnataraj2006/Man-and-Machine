const assert = require('assert');
const http = require('http');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function reqJson(port, method, path, token = null, body = null, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
          ...extraHeaders,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          let parsed = {};
          try {
            parsed = raw ? JSON.parse(raw) : {};
          } catch {
            parsed = { raw };
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function run() {
  const env = await createTestEnvironment({ name: 'platform_feature_mgmt' });
  const app = require('../server');
  const User = require('../models/User');
  const Tenant = require('../models/Tenant');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const entitlementService = require('../services/saasUsageEntitlementService');
  const saasSubscriptionService = require('../services/saasSubscriptionService');
  const passwordService = require('../services/passwordService');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    await saasSubscriptionService.ensureDefaultPlans();

    await User.create({
      name: 'Platform Admin',
      email: 'platform-admin@gymos.local',
      phone: '9999990001',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });

    const pLogin = await reqJson(port, 'POST', '/api/auth/login', null, {
      email: 'platform-admin@gymos.local',
      password: 'Password123!',
    });
    assert.strictEqual(pLogin.status, 200);
    const pToken = pLogin.body.token;

    // Create isolated test plans & 8 gyms + subscriptions so pagination > page 1 (limit=5) is tested
    await SaasPlan.create([
      {
        code: 'BASIC_TEST',
        name: 'Basic',
        status: 'PUBLISHED',
        isPublic: true,
        sortOrder: 1,
        pricing: { monthly: 1499, quarterly: 3999, halfYearly: 7499, annual: 14990, currency: 'INR' },
        enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT'],
      },
      {
        code: 'PRO_TEST',
        name: 'Pro',
        status: 'PUBLISHED',
        isPublic: true,
        sortOrder: 2,
        pricing: { monthly: 2999, quarterly: 7999, halfYearly: 14999, annual: 29990, currency: 'INR' },
        enabledFeatures: [
          'GYM_ADMINISTRATION',
          'CLIENT_MANAGEMENT',
          'MEMBERSHIP_MANAGEMENT',
          'ATTENDANCE_TRACKING',
          'BIOMETRIC_INTEGRATION',
          'FINANCIAL_ANALYTICS',
          'ADVANCED_REPORTS',
        ],
      },
    ]);
    const plans = await SaasPlan.find({}).sort({ sortOrder: 1 }).lean();
    assert.ok(plans.length >= 2, 'Expected default SaaS plans');
    const basicPlan = plans[0];

    const createdTenants = [];
    for (let i = 1; i <= 8; i++) {
      const t = await Tenant.create({
        name: `Test Gym ${String(i).padStart(2, '0')}`,
        slug: `test-gym-${i}`,
        city: i === 7 ? 'Bengaluru' : 'Mumbai',
        status: 'ACTIVE',
      });
      await SaasSubscription.create({
        subscriptionNumber: `SUB-FM-${i}`,
        tenantId: t._id,
        planId: basicPlan._id,
        planVersion: basicPlan.version || 1,
        status: 'ACTIVE',
        billingInterval: 'MONTHLY',
        planSnapshot: {
          planVersion: basicPlan.version || 1,
          planName: basicPlan.name,
          agreedPrice: basicPlan.pricing?.monthly || 0,
          currency: 'INR',
          enabledFeatures: [...(basicPlan.enabledFeatures || [])],
          limits: basicPlan.limits,
          capturedAt: new Date(),
        },
      });
      createdTenants.push(t);
    }

    // Create a Gym Admin for Tenant 1 to verify RBAC + entitlement enforcement
    await User.create({
      name: 'Gym 1 Owner',
      email: 'owner1@gymos.local',
      phone: '9999990002',
      password: 'Password123!',
      role: 'ADMIN',
      tenantId: createdTenants[0]._id,
      status: 'ACTIVE',
    });
    const gLogin = await reqJson(port, 'POST', '/api/auth/login', null, {
      email: 'owner1@gymos.local',
      password: 'Password123!',
    });
    assert.strictEqual(gLogin.status, 200);
    const gymToken = gLogin.body.token;

    // 1. Non-platform user must be blocked from /api/platform/features*
    const unauthCatalog = await reqJson(port, 'GET', '/api/platform/features', gymToken);
    assert.strictEqual(unauthCatalog.status, 403);

    // 2. Feature Catalog loads real features, plans, and summary
    const catRes = await reqJson(port, 'GET', '/api/platform/features', pToken);
    assert.strictEqual(catRes.status, 200);
    assert.ok(Array.isArray(catRes.body.features) && catRes.body.features.length >= 20);
    assert.strictEqual(catRes.body.summary.totalPlans, plans.length);
    assert.strictEqual(catRes.body.summary.gymsWithOverrides, 0);

    const getStepUpHeader = async (action, targetId = '') => {
      const su = await reqJson(port, 'POST', '/api/platform/auth/step-up', pToken, {
        action,
        targetId,
        password: 'Password123!',
      });
      assert.strictEqual(su.status, 200, `Step-up failed for ${action}: ${JSON.stringify(su.body)}`);
      return { 'x-step-up-token': su.body.stepUpToken };
    };

    // 3. Protected core capability cannot be disabled
    const coreDisable = await reqJson(
      port,
      'PATCH',
      '/api/platform/features/GYM_ADMINISTRATION/status',
      pToken,
      { isActive: false },
      await getStepUpHeader('FEATURE_STATUS_CHANGE', 'GYM_ADMINISTRATION')
    );
    assert.strictEqual(coreDisable.status, 400);

    // 4. Unimplemented feature cannot be enabled
    const unimplEnable = await reqJson(
      port,
      'PATCH',
      '/api/platform/features/DIET_MANAGEMENT/status',
      pToken,
      { isActive: true },
      await getStepUpHeader('FEATURE_STATUS_CHANGE', 'DIET_MANAGEMENT')
    );
    assert.strictEqual(unimplEnable.status, 400);

    // 5. Plan matrix rejects missing dependencies
    const badMatrix = await reqJson(port, 'PUT', '/api/platform/features/plan-matrix', pToken, {
      updates: [
        {
          planId: basicPlan._id,
          expectedVersion: basicPlan.version || 1,
          enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'BIOMETRIC_INTEGRATION'],
        },
      ],
    });
    assert.strictEqual(badMatrix.status, 400);

    // 6. Plan preview returns accurate subscriber impact counts
    const nextBasicFeatures = Array.from(
      new Set([...(basicPlan.enabledFeatures || []), 'ATTENDANCE_TRACKING', 'DATA_EXPORTS'])
    );
    const previewRes = await reqJson(
      port,
      'POST',
      `/api/billing/platform/plans/${basicPlan._id}/preview-changes`,
      pToken,
      { enabledFeatures: nextBasicFeatures }
    );
    assert.strictEqual(previewRes.status, 200);
    assert.strictEqual(previewRes.body.preview.affectedSubscribersCount, 8);
    assert.strictEqual(previewRes.body.preview.grandfatheredCount, 8);

    // 7. Plan matrix bulk update succeeds and bumps version; stale expectedVersion returns 409
    const saveMatrix = await reqJson(port, 'PUT', '/api/platform/features/plan-matrix', pToken, {
      updates: [
        {
          planId: basicPlan._id,
          expectedVersion: basicPlan.version || 1,
          enabledFeatures: nextBasicFeatures,
        },
      ],
      changeSummary: 'Added Attendance Tracking and Data Exports to Basic',
    });
    assert.strictEqual(saveMatrix.status, 200);

    const staleMatrix = await reqJson(port, 'PUT', '/api/platform/features/plan-matrix', pToken, {
      updates: [
        {
          planId: basicPlan._id,
          expectedVersion: basicPlan.version || 1,
          enabledFeatures: nextBasicFeatures,
        },
      ],
    });
    assert.strictEqual(staleMatrix.status, 409);

    // 8. Server-side paginated gym search returns page 2 gyms & search match
    const page2Res = await reqJson(port, 'GET', '/api/platform/features/gyms?page=2&limit=5', pToken);
    assert.strictEqual(page2Res.status, 200);
    assert.strictEqual(page2Res.body.gyms.length, 3);
    assert.strictEqual(page2Res.body.pagination.total, 8);

    const searchGym7 = await reqJson(port, 'GET', '/api/platform/features/gyms?search=Bengaluru', pToken);
    assert.strictEqual(searchGym7.status, 200);
    assert.strictEqual(searchGym7.body.gyms.length, 1);
    assert.strictEqual(searchGym7.body.gyms[0].slug, 'test-gym-7');

    // 9. Gym overrides: require reason, enforce dependencies, grant temporary override, verify expiry & audit history
    const gym1Id = String(createdTenants[0]._id);
    const missingReason = await reqJson(
      port,
      'PUT',
      `/api/platform/features/gyms/${gym1Id}/overrides`,
      pToken,
      {
        featureKey: 'WHATSAPP_NOTIFICATIONS',
        mode: 'GRANT',
        reason: '',
      },
      await getStepUpHeader('TENANT_FEATURE_OVERRIDE', gym1Id)
    );
    assert.strictEqual(missingReason.status, 400);

    // Restricting protected core feature must be blocked
    const restrictCore = await reqJson(
      port,
      'PUT',
      `/api/platform/features/gyms/${gym1Id}/overrides`,
      pToken,
      {
        featureKey: 'GYM_ADMINISTRATION',
        mode: 'RESTRICT',
        reason: 'Testing core protection',
      },
      await getStepUpHeader('TENANT_FEATURE_OVERRIDE', gym1Id)
    );
    assert.strictEqual(restrictCore.status, 400);

    // Grant WHATSAPP_NOTIFICATIONS temporarily (future expiry)
    const futureExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const grantRes = await reqJson(
      port,
      'PUT',
      `/api/platform/features/gyms/${gym1Id}/overrides`,
      pToken,
      {
        featureKey: 'WHATSAPP_NOTIFICATIONS',
        mode: 'GRANT',
        reason: 'Promotional trial',
        expiresAt: futureExpiry,
      },
      await getStepUpHeader('TENANT_FEATURE_OVERRIDE', gym1Id)
    );
    assert.strictEqual(grantRes.status, 200);
    const whatsappRow = grantRes.body.features.find((f) => f.key === 'WHATSAPP_NOTIFICATIONS');
    assert.strictEqual(whatsappRow.effectiveEnabled, true);
    assert.strictEqual(whatsappRow.overrideMode, 'GRANT');
    assert.strictEqual(grantRes.body.history.length, 1);

    const entGranted = await entitlementService.getTenantEntitlements(gym1Id, { bypassCache: true });
    assert.ok(entGranted.features.includes('WHATSAPP_NOTIFICATIONS'));

    // Simulate elapsed expiry in DB -> authoritative backend check must stop granting without scheduler
    await SaasSubscription.updateOne(
      { tenantId: gym1Id, 'tenantOverrides.featureOverrides.featureKey': 'WHATSAPP_NOTIFICATIONS' },
      { $set: { 'tenantOverrides.featureOverrides.$.expiresAt': new Date(Date.now() - 60 * 1000) } }
    );
    entitlementService.invalidateEntitlementCache(gym1Id);
    const entExpired = await entitlementService.getTenantEntitlements(gym1Id, { bypassCache: true });
    assert.ok(!entExpired.features.includes('WHATSAPP_NOTIFICATIONS'), 'Expired override must stop applying immediately');

    // Restore plan default & verify audit history is preserved
    const restoreRes = await reqJson(
      port,
      'PUT',
      `/api/platform/features/gyms/${gym1Id}/overrides`,
      pToken,
      {
        featureKey: 'WHATSAPP_NOTIFICATIONS',
        mode: 'PLAN_DEFAULT',
        reason: 'Restoring plan default',
      },
      await getStepUpHeader('TENANT_FEATURE_OVERRIDE', gym1Id)
    );
    assert.strictEqual(restoreRes.status, 200);
    assert.strictEqual(restoreRes.body.history.length, 2);

    // Suspended tenant cannot bypass suspension via active GRANT override
    await reqJson(
      port,
      'PUT',
      `/api/platform/features/gyms/${gym1Id}/overrides`,
      pToken,
      {
        featureKey: 'WHATSAPP_NOTIFICATIONS',
        mode: 'GRANT',
        reason: 'Complimentary access before suspension check',
      },
      await getStepUpHeader('TENANT_FEATURE_OVERRIDE', gym1Id)
    );
    await Tenant.updateOne({ _id: gym1Id }, { $set: { status: 'SUSPENDED' } });
    entitlementService.invalidateEntitlementCache(gym1Id);
    const entSuspended = await entitlementService.getTenantEntitlements(gym1Id, { bypassCache: true });
    assert.strictEqual(entSuspended.isEntitled, false);
    assert.strictEqual(entSuspended.features.length, 0);

    console.log(
      'PASS: Platform Feature Management catalog, core protections, plan matrix concurrency/dependencies, impact preview, paginated gym overrides, expiry, audit history, and RBAC verified.'
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await passwordService.shutdown();
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('PLATFORM FEATURE MGMT TEST FAIL:', err);
  process.exit(1);
});
