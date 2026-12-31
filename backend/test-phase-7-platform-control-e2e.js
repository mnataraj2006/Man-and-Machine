const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-phase-7-platform-secret-123456';

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const Payment = require('./src/models/Payment');
const BiometricDevice = require('./src/models/BiometricDevice');
const SaasPlan = require('./src/models/SaasPlan');
const SaasSubscription = require('./src/models/SaasSubscription');
const SaasPayment = require('./src/models/SaasPayment');
const PlatformAuditLog = require('./src/models/PlatformAuditLog');
const generateToken = require('./src/utils/generateToken');

function httpReq(server, { method = 'GET', path, body = null, headers = {} }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body !== null ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload !== null) {
      if (!reqHeaders['Content-Type']) reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      { hostname: '127.0.0.1', port: addr.port, path, method, headers: reqHeaders },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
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

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const ownerUser = await User.create({
      name: 'Platform Owner',
      email: 'owner@manandmachine.test',
      phone: '9999999001',
      password: 'Password@123',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });
    const financeUser = await User.create({
      name: 'Platform Finance',
      email: 'finance@manandmachine.test',
      phone: '9999999002',
      password: 'Password@123',
      role: 'PLATFORM_FINANCE',
      status: 'ACTIVE',
    });
    const supportUser = await User.create({
      name: 'Platform Support',
      email: 'support@manandmachine.test',
      phone: '9999999003',
      password: 'Password@123',
      role: 'PLATFORM_SUPPORT',
      status: 'ACTIVE',
    });

    const tenantA = await Tenant.create({ name: 'Olympus Gym', slug: 'olympus-gym', contactEmail: 'a@olympus.test', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Sparta Gym', slug: 'sparta-gym', contactEmail: 'b@sparta.test', status: 'ACTIVE' });
    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Olympus Main', code: 'OLY1', city: 'Chennai' });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Sparta Main', code: 'SPA1', city: 'Coimbatore' });

    const adminA = await User.create({
      name: 'Olympus Admin',
      email: 'admin@olympus.test',
      phone: '9000000001',
      password: 'Password@123',
      role: 'ADMIN',
      tenantId: tenantA._id,
      status: 'ACTIVE',
    });
    const adminB = await User.create({
      name: 'Sparta Admin',
      email: 'admin@sparta.test',
      phone: '9000000002',
      password: 'Password@123',
      role: 'ADMIN',
      tenantId: tenantB._id,
      status: 'ACTIVE',
    });

    const ownerToken = generateToken(ownerUser);
    const financeToken = generateToken(financeUser);
    const supportToken = generateToken(supportUser);
    const tokenA = generateToken(adminA);
    const tokenB = generateToken(adminB);

    // 1. Platform login (accepts PLATFORM_OWNER, rejects tenant ADMIN)
    const platLoginOk = await httpReq(server, {
      method: 'POST',
      path: '/api/platform/auth/login',
      body: { email: 'owner@manandmachine.test', password: 'Password@123' },
    });
    assert.strictEqual(platLoginOk.status, 200);
    assert.ok(platLoginOk.data.token);

    const platLoginReject = await httpReq(server, {
      method: 'POST',
      path: '/api/platform/auth/login',
      body: { email: 'admin@olympus.test', password: 'Password@123' },
    });
    assert.strictEqual(platLoginReject.status, 403);
    console.log('PASS [1]: Platform login accepts platform staff and rejects tenant admin');

    // 2. Unauthorized tenant access to platform routes
    const tenantAccessPlat = await httpReq(server, {
      method: 'GET',
      path: '/api/platform/dashboard',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(tenantAccessPlat.status, 403);
    console.log('PASS [2]: Unauthorized tenant access to platform routes rejected (403)');

    // 3, 17, 18. Role-based platform permissions (CSV export, announcements, device fleet)
    const supportCsv = await httpReq(server, {
      method: 'GET',
      path: '/api/platform/billing/export-csv',
      headers: { Authorization: `Bearer ${supportToken}` },
    });
    assert.strictEqual(supportCsv.status, 403);

    const financeCsv = await httpReq(server, {
      method: 'GET',
      path: '/api/platform/billing/export-csv',
      headers: { Authorization: `Bearer ${financeToken}` },
    });
    assert.strictEqual(financeCsv.status, 200);

    const financeDevices = await httpReq(server, {
      method: 'GET',
      path: '/api/platform/devices',
      headers: { Authorization: `Bearer ${financeToken}` },
    });
    assert.strictEqual(financeDevices.status, 403);

    const supportAnn = await httpReq(server, {
      method: 'POST',
      path: '/api/platform/announcements',
      headers: { Authorization: `Bearer ${supportToken}` },
      body: { title: 'Test', message: 'Denied' },
    });
    assert.strictEqual(supportAnn.status, 403);

    const ownerAnn = await httpReq(server, {
      method: 'POST',
      path: '/api/platform/announcements',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: { title: 'Maintenance Window', message: 'Sunday 2 AM IST' },
    });
    assert.strictEqual(ownerAnn.status, 201);
    console.log('PASS [3, 17, 18]: Role-based platform permissions, CSV export, and announcements enforced');

    // 4 & 5. Tenant listing, pagination & tenant details isolation
    const page1 = await httpReq(server, {
      method: 'GET',
      path: '/api/platform/tenants?page=1&limit=1',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.strictEqual(page1.status, 200);
    assert.strictEqual(page1.data.items.length, 1);
    assert.strictEqual(page1.data.pagination.total, 2);

    const detailA = await httpReq(server, {
      method: 'GET',
      path: `/api/platform/tenants/${tenantA._id}`,
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.strictEqual(detailA.status, 200);
    assert.strictEqual(detailA.data.tenant.slug, 'olympus-gym');
    console.log('PASS [4-5]: Tenant listing pagination and tenant details isolation verified');

    // 6 & 7. Tenant suspension and reactivation (with legitimate step-up verification)
    const { issueStepUpToken } = require('./src/services/stepUpAuthService');
    const stepUpSusp = await issueStepUpToken({
      userId: ownerUser._id,
      action: 'TENANT_STATUS_CHANGE',
      targetId: String(tenantA._id),
      password: 'Password@123',
    });
    const suspRes = await httpReq(server, {
      method: 'PATCH',
      path: `/api/platform/tenants/${tenantA._id}/status`,
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'x-step-up-token': stepUpSusp.stepUpToken,
      },
      body: { status: 'SUSPENDED', reason: 'Compliance hold' },
    });
    assert.strictEqual(suspRes.status, 200);
    assert.strictEqual(suspRes.data.tenant.status, 'SUSPENDED');

    const stepUpReact = await issueStepUpToken({
      userId: ownerUser._id,
      action: 'TENANT_STATUS_CHANGE',
      targetId: String(tenantA._id),
      password: 'Password@123',
    });
    const reactRes = await httpReq(server, {
      method: 'PATCH',
      path: `/api/platform/tenants/${tenantA._id}/status`,
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'x-step-up-token': stepUpReact.stepUpToken,
      },
      body: { status: 'ACTIVE', reason: 'Compliance cleared' },
    });
    assert.strictEqual(reactRes.status, 200);
    assert.strictEqual(reactRes.data.tenant.status, 'ACTIVE');
    console.log('PASS [6-7]: Tenant suspension and reactivation verified');

    // 8, 9, 10, 11. Plan management, SaaS revenue calculations, and gym finance exclusion
    const planRes = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/platform/plans',
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: {
        code: 'PLAT_P7',
        name: 'P7 Plan',
        pricing: { monthly: 3000, quarterly: 8500, annual: 30000, currency: 'INR' },
        status: 'PUBLISHED',
      },
    });
    assert.strictEqual(planRes.status, 201);
    const planP7 = planRes.data.plan;

    const subA = await SaasSubscription.create({
      subscriptionNumber: 'SUB-P7-001',
      tenantId: tenantA._id,
      planId: planP7._id,
      status: 'ACTIVE',
      billingInterval: 'MONTHLY',
    });
    await SaasPayment.create({
      tenantId: tenantA._id,
      subscriptionId: subA._id,
      planId: planP7._id,
      amount: 3000,
      amountPaise: 300000,
      currency: 'INR',
      provider: 'RAZORPAY',
      environment: 'LIVE',
      isTestTransaction: false,
      providerOrderId: 'ord_p7_001',
      status: 'CAPTURED',
      paidAt: new Date(),
    });
    // Gym-level member payment of 50,000 INR must be EXCLUDED from SaaS revenue!
    await Payment.create({
      tenantId: tenantA._id,
      userId: adminA._id,
      branchId: branchA._id,
      amount: 50000,
      paymentMethod: 'UPI',
      status: 'PAID',
      transactionId: 'GYM-TXN-001',
      description: 'Gym member annual PT package',
      receiptNumber: 'GYM-REC-001',
    });

    const dashRes = await httpReq(server, {
      method: 'GET',
      path: '/api/platform/dashboard',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.strictEqual(dashRes.status, 200);
    assert.strictEqual(dashRes.data.revenueOverview.mrr, 3000);
    assert.strictEqual(dashRes.data.revenueOverview.collectedRevenue, 3000);
    console.log('PASS [8-11]: SaaS revenue calculation excludes gym-level member payments');

    // 12. Device fleet isolation & no secret exposure
    await BiometricDevice.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      deviceName: 'Olympus X2008',
      serialNumber: 'OLY_SN_001',
      deviceId: 1,
      admsSecretKey: 'super-secret-device-key',
    });
    const fleetRes = await httpReq(server, {
      method: 'GET',
      path: '/api/platform/devices',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.strictEqual(fleetRes.status, 200);
    assert.strictEqual(fleetRes.data.items.length, 1);
    assert.strictEqual(fleetRes.data.items[0].admsSecretKey, undefined);
    assert.ok(!fleetRes.raw.includes('super-secret-device-key'));
    console.log('PASS [12]: Global biometric device fleet excludes sensitive keys');

    // 13 & 14. Support ticket isolation & internal note privacy
    const tktCreate = await httpReq(server, {
      method: 'POST',
      path: '/api/support/tickets',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { subject: 'Device offline', description: 'Need help with ADMS bridge' },
    });
    assert.strictEqual(tktCreate.status, 201);
    const ticketId = tktCreate.data.ticket._id;

    // Cross-tenant ticket access rejected
    const crossTkt = await httpReq(server, {
      method: 'GET',
      path: `/api/support/tickets/${ticketId}`,
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.strictEqual(crossTkt.status, 403);

    // Platform adds internal note
    const intNote = await httpReq(server, {
      method: 'POST',
      path: `/api/platform/support/tickets/${ticketId}/reply`,
      headers: { Authorization: `Bearer ${supportToken}` },
      body: { body: 'INTERNAL: Customer forgot to plug in LAN cable', isInternalNote: true },
    });
    assert.strictEqual(intNote.status, 200);

    // Tenant A reads ticket -> internal note MUST NOT be visible!
    const tktAView = await httpReq(server, {
      method: 'GET',
      path: `/api/support/tickets/${ticketId}`,
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(tktAView.status, 200);
    assert.ok(!tktAView.raw.includes('INTERNAL: Customer forgot'));
    console.log('PASS [13-14]: Support ticket isolation and internal note privacy verified');

    // 15. Platform user permissions
    const nonOwnerCreateUser = await httpReq(server, {
      method: 'POST',
      path: '/api/platform/users',
      headers: { Authorization: `Bearer ${supportToken}` },
      body: { name: 'Bad', email: 'bad@test.com', password: 'Password@123', role: 'PLATFORM_OWNER' },
    });
    assert.strictEqual(nonOwnerCreateUser.status, 403);

    const stepUpCreateUser = await issueStepUpToken({
      userId: ownerUser._id,
      action: 'PLATFORM_USER_PRIVILEGE_CHANGE',
      password: 'Password@123',
    });
    const ownerCreateUser = await httpReq(server, {
      method: 'POST',
      path: '/api/platform/users',
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        'x-step-up-token': stepUpCreateUser.stepUpToken,
      },
      body: { name: 'Tech Support', email: 'tech@manandmachine.test', password: 'Password@123', role: 'PLATFORM_TECHNICAL_SUPPORT' },
    });
    assert.strictEqual(ownerCreateUser.status, 201);
    console.log('PASS [15]: Platform user management permissions enforced');

    // 16. Audit log integrity (append-only)
    const logsRes = await httpReq(server, {
      method: 'GET',
      path: '/api/platform/audit-logs',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.strictEqual(logsRes.status, 200);
    assert.ok(logsRes.data.items.length >= 4);
    await assert.rejects(async () => {
      await PlatformAuditLog.updateOne({ _id: logsRes.data.items[0]._id }, { $set: { action: 'TAMPERED' } });
    }, /immutable/);
    console.log('PASS [16]: Audit logs recorded and immutable');

    // 19. Concurrent platform operations
    const [c1, c2, c3, c4] = await Promise.all([
      httpReq(server, { method: 'GET', path: '/api/platform/dashboard', headers: { Authorization: `Bearer ${ownerToken}` } }),
      httpReq(server, { method: 'GET', path: '/api/platform/tenants', headers: { Authorization: `Bearer ${ownerToken}` } }),
      httpReq(server, { method: 'GET', path: '/api/platform/devices', headers: { Authorization: `Bearer ${ownerToken}` } }),
      httpReq(server, { method: 'GET', path: '/api/platform/health', headers: { Authorization: `Bearer ${ownerToken}` } }),
    ]);
    assert.ok(c1.status === 200 && c2.status === 200 && c3.status === 200 && c4.status === 200);
    console.log('PASS [19]: Concurrent platform operations succeeded cleanly');

    // 20. Support access start & revocation
    const saStart = await httpReq(server, {
      method: 'POST',
      path: '/api/platform/support-access/start',
      headers: { Authorization: `Bearer ${supportToken}` },
      body: { tenantId: String(tenantA._id), reason: 'Investigating ADMS issue', durationMinutes: 30 },
    });
    assert.strictEqual(saStart.status, 201);
    const saId = saStart.data.session._id;

    const saRevoke = await httpReq(server, {
      method: 'POST',
      path: `/api/platform/support-access/${saId}/revoke`,
      headers: { Authorization: `Bearer ${supportToken}` },
    });
    assert.strictEqual(saRevoke.status, 200);
    assert.strictEqual(saRevoke.data.session.status, 'REVOKED');
    console.log('PASS [20]: Controlled support access start and revocation verified');

    console.log('\nALL 20 PHASE 7 PLATFORM CONTROL CENTER E2E TESTS PASSED!');
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongod.stop();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Phase 7 E2E test failed:', err);
    process.exit(1);
  });
