const assert = require('assert');
const http = require('http');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function reqJson(port, method, path, token = null, body = null) {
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
  const env = await createTestEnvironment({ name: 'platform_plans_redesign' });
  const app = require('../server');
  const User = require('../models/User');
  const Tenant = require('../models/Tenant');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const passwordService = require('../services/passwordService');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    await User.create({
      name: 'Platform Admin',
      email: 'plans-admin@gymos.local',
      phone: '9999980001',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });

    const loginRes = await reqJson(port, 'POST', '/api/auth/login', null, {
      email: 'plans-admin@gymos.local',
      password: 'Password123!',
    });
    assert.strictEqual(loginRes.status, 200);
    const pToken = loginRes.body.token;

    // 1. Create a DRAFT plan with finite & unlimited (-1) limits
    const createRes = await reqJson(port, 'POST', '/api/billing/platform/plans', pToken, {
      code: 'STUDIO_PRO',
      name: 'Studio Pro',
      displayLabel: 'Boutique Fitness',
      description: 'Built for growing boutique gyms.',
      status: 'DRAFT',
      pricing: {
        monthly: 1999,
        quarterly: 5399,
        halfYearly: 9999,
        annual: 18999,
        currency: 'INR',
        setupFee: 500,
        discounts: { monthly: 0, quarterly: 0, halfYearly: 0, annual: 0 },
        taxSettings: { taxMode: 'PLATFORM_DEFAULT', customTaxRatePercent: 18, taxInclusive: false },
      },
      trialDays: 14,
      limits: {
        maxBranches: 2,
        maxActiveClients: -1,
        maxActiveMembers: -1,
        maxTrainers: 10,
        maxEmployees: 10,
        maxAdmins: 3,
        maxBiometricDevices: 4,
        maxSmsPerMonth: 500,
        maxWhatsappPerMonth: 0,
        maxEmailsPerMonth: -1,
        maxStorageMb: 2048,
        maxIntegrations: 3,
      },
      enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT'],
      isPublic: true,
      isRecommended: false,
      subscriberPolicy: 'GRANDFATHER_EXISTING',
      sortOrder: 1,
    });
    assert.strictEqual(createRes.status, 201);
    const plan = createRes.body.plan;
    assert.strictEqual(plan.limits.maxActiveClients, -1);

    // 2. Update plan with expectedVersion -> bumps version to 2; stale v1 returns 409
    const updateRes = await reqJson(port, 'PUT', `/api/billing/platform/plans/${plan._id}`, pToken, {
      expectedVersion: plan.version,
      status: 'PUBLISHED',
      pricing: { ...plan.pricing, monthly: 2499 },
      changeSummary: 'Published Studio Pro',
    });
    assert.strictEqual(updateRes.status, 200);
    assert.strictEqual(updateRes.body.plan.version, 2);

    const staleRes = await reqJson(port, 'PUT', `/api/billing/platform/plans/${plan._id}`, pToken, {
      expectedVersion: 1,
      pricing: { ...plan.pricing, monthly: 2599 },
    });
    assert.strictEqual(staleRes.status, 409);

    // 3. Version history & safe restore creates v3 without deleting v1/v2
    const verRes = await reqJson(port, 'GET', `/api/billing/platform/plans/${plan._id}/versions`, pToken);
    assert.strictEqual(verRes.status, 200);
    assert.strictEqual(verRes.body.versions.length, 2);

    const restoreRes = await reqJson(port, 'POST', `/api/billing/platform/plans/${plan._id}/versions/1/restore`, pToken, {});
    assert.strictEqual(restoreRes.status, 200);
    assert.strictEqual(restoreRes.body.plan.version, 3);
    assert.strictEqual(restoreRes.body.plan.pricing.monthly, 1999);

    // 4. Plan with version history (>1) cannot be deleted (409), must be archived instead
    const delBlocked = await reqJson(port, 'DELETE', `/api/billing/platform/plans/${plan._id}`, pToken);
    assert.strictEqual(delBlocked.status, 409);

    const archiveRes = await reqJson(port, 'PATCH', `/api/billing/platform/plans/${plan._id}/status`, pToken, {
      status: 'ARCHIVED',
    });
    assert.strictEqual(archiveRes.status, 200);
    assert.strictEqual(archiveRes.body.plan.status, 'ARCHIVED');

    // 5. Duplicate plan creates a clean DRAFT copy with 0 subscribers
    const dupRes = await reqJson(port, 'POST', `/api/billing/platform/plans/${plan._id}/duplicate`, pToken, {
      name: 'Studio Pro v2',
      code: 'STUDIO_PRO_V2',
      status: 'DRAFT',
    });
    assert.strictEqual(dupRes.status, 201);
    assert.strictEqual(dupRes.body.plan.status, 'DRAFT');

    // Unused v1 draft plan CAN be safely deleted
    const delUnused = await reqJson(port, 'DELETE', `/api/billing/platform/plans/${dupRes.body.plan._id}`, pToken);
    assert.strictEqual(delUnused.status, 200);

    // 6. Tenant list supports ?planId= filter for "View Subscribed Gyms"
    const t1 = await Tenant.create({ name: 'Alpha Gym', slug: 'alpha-gym', status: 'ACTIVE' });
    await SaasSubscription.create({
      subscriptionNumber: 'SUB-PLANS-1',
      tenantId: t1._id,
      planId: plan._id,
      status: 'ACTIVE',
      billingInterval: 'MONTHLY',
    });
    const filteredTenants = await reqJson(port, 'GET', `/api/platform/tenants?planId=${plan._id}`, pToken);
    assert.strictEqual(filteredTenants.status, 200);
    assert.strictEqual(filteredTenants.body.items.length, 1);
    assert.strictEqual(filteredTenants.body.items[0].slug, 'alpha-gym');

    // 7. Public pricing endpoint reflects only PUBLISHED + isPublic plans
    await SaasPlan.updateOne({ _id: plan._id }, { $set: { status: 'PUBLISHED', isPublic: true } });
    const publicPlans = await reqJson(port, 'GET', '/api/billing/plans');
    assert.strictEqual(publicPlans.status, 200);
    assert.ok(publicPlans.body.plans.some((p) => p.code === 'STUDIO_PRO'));

    console.log(
      'PASS: Plans & Subscriptions lifecycle, concurrency check, version restore, safe delete vs archive, tenant planId filter, and public pricing sync verified.'
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await passwordService.shutdown();
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('PLANS REDESIGN TEST FAIL:', err);
  process.exit(1);
});
