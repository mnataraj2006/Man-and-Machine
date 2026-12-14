/**
 * Backend Startup & Route Initialization Smoke Test.
 * Verifies all route modules, middleware, Express app initialization, health endpoint,
 * migration authorization/entitlements, and cross-tenant isolation on an isolated DB.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'smoke-test-jwt-secret-must-be-32-chars';

async function main() {
  // 1. Verify every route module loads cleanly
  const routesDir = path.resolve(__dirname, '../routes');
  for (const file of fs.readdirSync(routesDir)) {
    if (file.endsWith('.js')) {
      require(path.join(routesDir, file));
    }
  }

  // 2. Load full Express app (catches router.use / app.use startup errors)
  const app = require('../server');
  assert.ok(app, 'Express app failed to initialize');

  // 3. Spin up isolated in-memory MongoDB & ephemeral HTTP listener
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const MigrationSession = require('../models/MigrationSession');

  const tenantA = await Tenant.create({
    name: 'Smoke Gym A',
    slug: `smoke-a-${Date.now()}`,
    status: 'ACTIVE',
    subscriptionRef: { status: 'LEGACY_APPROVED', externalId: 'smoke-test' },
  });
  const tenantB = await Tenant.create({ name: 'Smoke Gym B', slug: `smoke-b-${Date.now()}`, status: 'ACTIVE' });
  const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Branch A', city: 'Kovilpatti', branchCode: 'SA' });

  const adminA = await User.create({
    tenantId: tenantA._id,
    branchId: branchA._id,
    name: 'Smoke Admin',
    email: `smoke-admin-${Date.now()}@test.local`,
    phone: '9999933333',
    password: 'Password123!',
    role: 'ADMIN',
    status: 'ACTIVE',
  });
  const clientA = await User.create({
    tenantId: tenantA._id,
    branchId: branchA._id,
    name: 'Smoke Client',
    email: `smoke-client-${Date.now()}@test.local`,
    phone: '9999944444',
    password: 'Password123!',
    role: 'CLIENT',
    status: 'ACTIVE',
  });
  const sessionB = await MigrationSession.create({
    tenantId: tenantB._id,
    name: 'Tenant B Secret Session',
    scenario: 'SOFTWARE_ONLY',
  });

  const adminToken = jwt.sign({ id: adminA._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const clientToken = jwt.sign({ id: clientA._id }, process.env.JWT_SECRET, { expiresIn: '1h' });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 4. Root health endpoint
    const rootRes = await fetch(`${baseUrl}/`);
    assert.equal(rootRes.status, 200);
    const rootJson = await rootRes.json();
    assert.equal(rootJson.status, 'online');

    // 5. Latest GymOS Connect release version
    const relRes = await fetch(`${baseUrl}/api/bridge/updates/latest`);
    assert.equal(relRes.status, 200);
    const relJson = await relRes.json();
    const expectedBridgeVersion = require('../../../gymos-connect/package.json').version;
    assert.equal(relJson.release.version, expectedBridgeVersion);

    // 6. Unauthorized migration access rejected (401)
    const unauthRes = await fetch(`${baseUrl}/api/migration/overview`);
    assert.equal(unauthRes.status, 401);

    // 7. Non-admin role rejected (403)
    const clientRes = await fetch(`${baseUrl}/api/migration/overview`, {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    assert.equal(clientRes.status, 403);

    // 8. Authorized admin migration overview succeeds (200)
    const adminRes = await fetch(`${baseUrl}/api/migration/overview`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const adminJson = await adminRes.json();
    assert.equal(adminRes.status, 200, JSON.stringify(adminJson));
    assert.equal(adminJson.success, true);

    // 9. Cross-tenant migration session access rejected (404/403)
    const crossRes = await fetch(`${baseUrl}/api/migration/sessions/${sessionB._id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.ok([403, 404].includes(crossRes.status), `Expected 403/404 for cross-tenant session, got ${crossRes.status}`);

    console.log('PASS: Backend startup smoke test passed (all routes, health, v2.0.1 release API, auth, entitlements & tenant isolation verified).');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongod.stop();
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('FAIL: Backend startup smoke test failed:', err);
  process.exit(1);
});
