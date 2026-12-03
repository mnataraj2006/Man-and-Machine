const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_platform_owner';
process.env.PLATFORM_OWNER_EMAIL = 'platform.owner@manandmachine.test';
process.env.PLATFORM_OWNER_INITIAL_PASSWORD = 'OwnerSecurePassword123!';
process.env.PLATFORM_OWNER_NAME = 'Platform Owner QA';

const app = require('./src/server');
const User = require('./src/models/User');
const PlatformAuditLog = require('./src/models/PlatformAuditLog');
const bootstrapPlatformOwner = require('./src/scripts/bootstrapPlatformOwner');

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Bootstrap Platform Owner from env
    const owner = await bootstrapPlatformOwner();
    assert(owner, 'Platform owner must be bootstrapped');
    assert.strictEqual(owner.role, 'PLATFORM_OWNER');
    assert.strictEqual(owner.tenantId, null);
    assert.strictEqual(owner.branchId, null);

    // 2. Platform Login
    const loginRes = await fetch(`${baseUrl}/platform/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: process.env.PLATFORM_OWNER_EMAIL,
        password: process.env.PLATFORM_OWNER_INITIAL_PASSWORD,
      }),
    });
    const loginData = await loginRes.json();
    assert.strictEqual(loginRes.status, 200);
    assert(loginData.token && loginData.user.role === 'PLATFORM_OWNER');
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${loginData.token}`,
    };
    console.log('PASS [1]: Platform Owner bootstrap & /platform/auth/login verified');

    // 3. Dashboard, Feature Catalog, Plans
    const [dashRes, featRes, plansRes] = await Promise.all([
      fetch(`${baseUrl}/platform/dashboard`, { headers }),
      fetch(`${baseUrl}/platform/features`, { headers }),
      fetch(`${baseUrl}/billing/plans`),
    ]);
    assert.strictEqual(dashRes.status, 200);
    assert.strictEqual(featRes.status, 200);
    assert.strictEqual(plansRes.status, 200);
    const featData = await featRes.json();
    const plansData = await plansRes.json();
    assert(featData.features.length >= 10, 'Feature catalog should list all platform features');
    const starter = plansData.plans.find((p) => p.code === 'STARTER');
    assert(starter, 'Starter plan should exist');
    console.log('PASS [2]: Dashboard & Feature Catalog verified');

    // 4. Edit Starter Plan price & features -> public landing plans reflect immediately
    const updateRes = await fetch(`${baseUrl}/billing/platform/plans/${starter._id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        pricing: { ...starter.pricing, monthly: 1799 },
        enabledFeatures: [...starter.enabledFeatures, 'ADVANCED_REPORTS'],
      }),
    });
    assert.strictEqual(updateRes.status, 200);
    const updatedPlansRes = await fetch(`${baseUrl}/billing/plans`);
    const updatedPlansData = await updatedPlansRes.json();
    const updatedStarter = updatedPlansData.plans.find((p) => p.code === 'STARTER');
    assert.strictEqual(updatedStarter.pricing.monthly, 1799);
    assert(updatedStarter.enabledFeatures.includes('ADVANCED_REPORTS'));
    console.log('PASS [3]: Plan update immediately reflected on public landing plans');

    // 5. Gym Admin cannot access /platform/*
    const gymAdmin = await User.create({
      name: 'Gym Admin',
      email: 'gym.admin@test.local',
      phone: '9876543210',
      password: 'Password123',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    const gymLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'gym.admin@test.local', password: 'Password123' }),
    });
    const gymLogin = await gymLoginRes.json();
    const blockedRes = await fetch(`${baseUrl}/platform/dashboard`, {
      headers: { Authorization: `Bearer ${gymLogin.token}` },
    });
    assert.strictEqual(blockedRes.status, 403, 'Gym Admin must be blocked from /platform/dashboard');
    assert(gymAdmin._id);

    // 6. Audit logs recorded
    const auditCount = await PlatformAuditLog.countDocuments({ actorUserId: owner._id });
    assert(auditCount >= 1, 'Platform audit logs must be recorded');
    console.log('PASS [4]: Privilege isolation & audit logging verified');

    console.log('\nALL PLATFORM OWNER CONTROL CENTER E2E TESTS PASSED!');
  } finally {
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
