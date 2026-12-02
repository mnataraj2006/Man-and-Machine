const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-phase-3-onboarding-secret-123456';

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const User = require('./src/models/User');
const Branch = require('./src/models/Branch');
const MembershipPlan = require('./src/models/MembershipPlan');
const FinanceConfig = require('./src/models/FinanceConfig');
const SmsSettings = require('./src/models/SmsSettings');
const onboardingService = require('./src/services/onboardingService');

function httpReq(server, { method = 'GET', path, body = null, headers = {} }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body !== null ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload !== null) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      { hostname: '127.0.0.1', port: addr.port, path, method, headers: reqHeaders },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, data: JSON.parse(raw), raw });
          } catch {
            resolve({ status: res.statusCode, raw });
          }
        });
      }
    );

    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const server = app.listen(0);

  try {
    console.log('1. Testing public gym registration & tenant/owner/config provisioning...');
    const regRes = await httpReq(server, {
      method: 'POST',
      path: '/api/auth/register-gym',
      body: {
        gymName: 'Iron Peak Gym',
        ownerName: 'Karthik Raja',
        email: 'owner@ironpeak.test',
        phone: '9876543210',
        password: 'Password123',
        confirmPassword: 'Password123',
        country: 'India',
        state: 'Tamil Nadu',
        city: 'Chennai',
        role: 'PLATFORM_ADMIN', // Must be ignored
        tenantId: new mongoose.Types.ObjectId(), // Must be ignored
      },
    });
    assert.strictEqual(regRes.status, 201, `Expected 201, got ${regRes.status}: ${JSON.stringify(regRes.data)}`);
    assert.ok(regRes.data.token);
    assert.strictEqual(regRes.data.user.role, 'ADMIN');
    assert.strictEqual(regRes.data.tenant.slug, 'iron-peak-gym');

    const tenant1 = await Tenant.findOne({ slug: 'iron-peak-gym' }).lean();
    assert.ok(tenant1);
    assert.strictEqual(String(regRes.data.user.tenantId), String(tenant1._id));

    const [cfg1, sms1] = await Promise.all([
      FinanceConfig.findOne({ tenantId: tenant1._id, key: 'default' }).lean(),
      SmsSettings.findOne({ tenantId: tenant1._id, scopeKey: 'GLOBAL' }).lean(),
    ]);
    assert.ok(cfg1, 'Default FinanceConfig must be created');
    assert.ok(sms1, 'Default SmsSettings must be created');

    console.log('2. Testing duplicate email and duplicate slug handling...');
    const dupEmailRes = await httpReq(server, {
      method: 'POST',
      path: '/api/auth/register-gym',
      body: {
        gymName: 'Another Gym',
        ownerName: 'Someone Else',
        email: 'owner@ironpeak.test',
        phone: '9876543211',
        password: 'Password123',
        country: 'India',
        state: 'Tamil Nadu',
        city: 'Madurai',
      },
    });
    assert.strictEqual(dupEmailRes.status, 409);

    const dupSlugRes = await httpReq(server, {
      method: 'POST',
      path: '/api/auth/register-gym',
      body: {
        gymName: 'Iron Peak Gym',
        slug: 'iron-peak-gym',
        ownerName: 'Owner Two',
        email: 'owner2@ironpeak.test',
        phone: '9876543212',
        password: 'Password123',
        country: 'India',
        state: 'Tamil Nadu',
        city: 'Coimbatore',
      },
    });
    assert.strictEqual(dupSlugRes.status, 409);

    // Auto-slug suffix when same gymName is used without explicit slug
    const autoSlugRes = await httpReq(server, {
      method: 'POST',
      path: '/api/auth/register-gym',
      body: {
        gymName: 'Iron Peak Gym',
        ownerName: 'Owner Two',
        email: 'owner2@ironpeak.test',
        phone: '9876543212',
        password: 'Password123',
        country: 'India',
        state: 'Tamil Nadu',
        city: 'Coimbatore',
      },
    });
    assert.strictEqual(autoSlugRes.status, 201);
    assert.strictEqual(autoSlugRes.data.tenant.slug, 'iron-peak-gym-2');

    console.log('3. Testing public tenant resolution GET /api/auth/tenant/:slug...');
    const pubTenantRes = await httpReq(server, { path: '/api/auth/tenant/iron-peak-gym' });
    assert.strictEqual(pubTenantRes.status, 200);
    assert.strictEqual(pubTenantRes.data.tenant.name, 'Iron Peak Gym');
    assert.strictEqual(pubTenantRes.data.tenant._id, undefined, 'Must not expose internal tenantId');
    assert.strictEqual(pubTenantRes.data.tenant.config?.admsBridgeKey, undefined, 'Must never expose admsBridgeKey');

    console.log('4. Testing incomplete onboarding, branch creation, optional skipping, and completion...');
    const auth1 = { Authorization: `Bearer ${regRes.data.token}` };
    const statusInit = await httpReq(server, { path: '/api/admin/onboarding', headers: auth1 });
    assert.strictEqual(statusInit.status, 200);
    assert.strictEqual(statusInit.data.isCompleted, false);
    assert.strictEqual(statusInit.data.isReadyToOperate, false);

    // Cannot complete onboarding before firstBranch
    const earlyComplete = await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/onboarding/step/completed',
      headers: auth1,
      body: {},
    });
    assert.strictEqual(earlyComplete.status, 400);

    // Step 2: firstBranch
    const stepBranch = await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/onboarding/step/firstBranch',
      headers: auth1,
      body: { name: 'Iron Peak Anna Nagar', city: 'Chennai', code: 'CHN' },
    });
    assert.strictEqual(stepBranch.status, 200);
    assert.strictEqual(stepBranch.data.isReadyToOperate, true);

    // Re-saving firstBranch updates instead of duplicating
    await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/onboarding/step/firstBranch',
      headers: auth1,
      body: { name: 'Iron Peak Anna Nagar HQ', city: 'Chennai', code: 'CHN' },
    });
    assert.strictEqual(await Branch.countDocuments({ tenantId: tenant1._id }), 1);

    // Step 3: skip businessHours
    const stepHours = await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/onboarding/step/businessHours',
      headers: auth1,
      body: { skip: true },
    });
    assert.strictEqual(stepHours.status, 200);

    // Step 4: membershipPlans
    await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/onboarding/step/membershipPlans',
      headers: auth1,
      body: { name: 'Monthly Pro', durationDays: 30, price: 2000 },
    });
    assert.strictEqual(await MembershipPlan.countDocuments({ tenantId: tenant1._id }), 1);

    // Step 5 & 6: paymentPreferences + skip notifications
    await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/onboarding/step/paymentPreferences',
      headers: auth1,
      body: { prefix: 'IPG', gstEnabled: true, gstRate: 18 },
    });
    await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/onboarding/step/notifications',
      headers: auth1,
      body: { skip: true },
    });

    // Step 7: complete
    const completeRes = await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/onboarding/step/completed',
      headers: auth1,
      body: {},
    });
    assert.strictEqual(completeRes.status, 200);
    assert.strictEqual(completeRes.data.isCompleted, true);
    assert.strictEqual(completeRes.data.completionPercentage, 100);

    console.log('5. Testing cross-tenant login/signup protection & legacy login compatibility...');
    const crossLogin = await httpReq(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { email: 'owner@ironpeak.test', password: 'Password123', tenantSlug: 'iron-peak-gym-2' },
    });
    assert.strictEqual(crossLogin.status, 401);

    const branch1 = await Branch.findOne({ tenantId: tenant1._id }).lean();
    const crossReg = await httpReq(server, {
      method: 'POST',
      path: '/api/auth/register',
      body: {
        name: 'Bad Member',
        email: 'bad@member.test',
        phone: '9888888888',
        password: 'Password123',
        confirmPassword: 'Password123',
        branchId: branch1._id,
        tenantSlug: 'iron-peak-gym-2',
      },
    });
    assert.strictEqual(crossReg.status, 403);

    // Existing/legacy login without tenantSlug
    const normalLogin = await httpReq(server, {
      method: 'POST',
      path: '/api/auth/login',
      body: { email: 'owner@ironpeak.test', password: 'Password123' },
    });
    assert.strictEqual(normalLogin.status, 200);
    assert.ok(normalLogin.data.token);

    console.log('6. Testing rollback after partial registration failure...');
    await assert.rejects(
      onboardingService.registerGymTenant({
        gymName: 'Rollback Gym',
        ownerName: 'Fail Owner',
        email: 'rollback@fail.test',
        phone: '9777777777',
        password: 'Password123',
        country: 'India',
        state: 'Kerala',
        city: 'Kochi',
        _simulateFailureAfterTenant: true,
      })
    );
    const orphanTenant = await Tenant.findOne({ slug: 'rollback-gym' }).lean();
    const orphanUser = await User.findOne({ email: 'rollback@fail.test' }).lean();
    assert.strictEqual(orphanTenant, null, 'Rollback must delete partially created Tenant');
    assert.strictEqual(orphanUser, null, 'Rollback must not leave orphaned User');

    console.log('ALL PHASE 3 SAAS ONBOARDING TESTS PASSED!');
  } finally {
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
})();
