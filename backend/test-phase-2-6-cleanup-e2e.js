const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-phase-2-6-secret-123456';

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const ClientProfile = require('./src/models/ClientProfile');
const MembershipPlan = require('./src/models/MembershipPlan');
const Membership = require('./src/models/Membership');
const Invoice = require('./src/models/Invoice');
const Payment = require('./src/models/Payment');
const Expense = require('./src/models/Expense');
const SmsSettings = require('./src/models/SmsSettings');
const EmailLog = require('./src/models/EmailLog');
const SmsLog = require('./src/models/SmsLog');
const FinanceCounter = require('./src/models/FinanceCounter');
const financeService = require('./src/services/financeService');
const { runScheduledSmsPass } = require('./src/services/smsSchedulerService');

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
  await Promise.all([Invoice.init(), Payment.init(), Expense.init(), FinanceCounter.init()]);
  const server = app.listen(0);

  try {
    console.log('1. Testing Public Signup Single-Tenant Compatibility & Multi-Tenant Context...');
    const tenantAlpha = await Tenant.create({
      name: 'Gym Alpha',
      slug: 'gym-alpha',
      status: 'ACTIVE',
    });
    const branchAlpha = await Branch.create({
      tenantId: tenantAlpha._id,
      name: 'Alpha KVP',
      city: 'Kovilpatti',
      code: 'KVP',
      isActive: true,
    });

    // Single active tenant -> /api/branches works without tenantSlug
    const singleTenantRes = await httpReq(server, { path: '/api/branches' });
    assert.strictEqual(singleTenantRes.status, 200);
    assert.strictEqual(singleTenantRes.data.branches.length, 1);
    assert.strictEqual(singleTenantRes.data.branches[0].name, 'Alpha KVP');

    // Add second active tenant
    const tenantBeta = await Tenant.create({
      name: 'Gym Beta',
      slug: 'gym-beta',
      status: 'ACTIVE',
    });
    const branchBeta = await Branch.create({
      tenantId: tenantBeta._id,
      name: 'Beta KVP',
      city: 'Kovilpatti',
      code: 'KVP',
      isActive: true,
    });

    // Missing tenantSlug when >1 active tenants -> 400
    const missingSlugRes = await httpReq(server, { path: '/api/branches' });
    assert.strictEqual(missingSlugRes.status, 400, 'Missing tenantSlug must return 400 in multi-tenant mode');

    // Invalid tenantSlug -> 404
    const invalidSlugRes = await httpReq(server, { path: '/api/branches?tenantSlug=unknown-gym-99' });
    assert.strictEqual(invalidSlugRes.status, 404, 'Invalid tenantSlug must return 404');

    // Valid tenantSlug -> 200 with only Alpha branches and no internal tenantId exposed
    const validSlugRes = await httpReq(server, { path: '/api/branches?tenantSlug=gym-alpha' });
    assert.strictEqual(validSlugRes.status, 200);
    assert.strictEqual(validSlugRes.data.branches.length, 1);
    assert.strictEqual(validSlugRes.data.branches[0].name, 'Alpha KVP');
    assert.strictEqual(validSlugRes.data.tenant.slug, 'gym-alpha');
    assert.strictEqual(validSlugRes.data.tenant._id, undefined);

    // Register with mismatched tenantSlug & branchId -> 403
    const mismatchRegRes = await httpReq(server, {
      method: 'POST',
      path: '/api/auth/register',
      body: {
        name: 'Rogue User',
        email: 'rogue@alpha.test',
        phone: '9876543210',
        password: 'Password123',
        confirmPassword: 'Password123',
        branchId: branchBeta._id,
        tenantSlug: 'gym-alpha',
      },
    });
    assert.strictEqual(mismatchRegRes.status, 403, 'Registering with another tenant branchId must fail with 403');

    // Register with matching tenantSlug & branchId -> 201
    const validRegRes = await httpReq(server, {
      method: 'POST',
      path: '/api/auth/register',
      body: {
        name: 'Alice Alpha',
        email: 'alice@alpha.test',
        phone: '9876543211',
        password: 'Password123',
        confirmPassword: 'Password123',
        branchId: branchAlpha._id,
        tenantSlug: 'gym-alpha',
      },
    });
    assert.strictEqual(validRegRes.status, 201);
    const registeredAlice = await User.findOne({ email: 'alice@alpha.test' }).lean();
    assert.strictEqual(String(registeredAlice.tenantId), String(tenantAlpha._id));

    console.log('2. Testing Tenant-Scoped Finance Numbers & FinanceCounter...');
    const invNumA = await financeService.generateSequentialNumber({ kind: 'INVOICE', branchId: branchAlpha._id });
    const invNumB = await financeService.generateSequentialNumber({ kind: 'INVOICE', branchId: branchBeta._id });
    assert.strictEqual(invNumA, invNumB, 'Both tenants with same branch code must generate identical independent sequence');

    const counters = await FinanceCounter.find({ key: /^INVOICE:/ }).lean();
    assert.strictEqual(counters.length, 2, 'Each tenant must have its own FinanceCounter');

    const [userA, userB] = await User.create([
      { tenantId: tenantAlpha._id, branchId: branchAlpha._id, name: 'Member A', email: 'mema@alpha.test', phone: '9000011101', password: 'Password123', role: 'CLIENT', status: 'ACTIVE' },
      { tenantId: tenantBeta._id, branchId: branchBeta._id, name: 'Member B', email: 'memb@beta.test', phone: '9000011102', password: 'Password123', role: 'CLIENT', status: 'ACTIVE' },
    ]);
    const [adminA, adminB] = await User.create([
      { tenantId: tenantAlpha._id, branchId: branchAlpha._id, name: 'Admin A', email: 'adma@alpha.test', phone: '9000011103', password: 'Password123', role: 'ADMIN', status: 'ACTIVE' },
      { tenantId: tenantBeta._id, branchId: branchBeta._id, name: 'Admin B', email: 'admb@beta.test', phone: '9000011104', password: 'Password123', role: 'ADMIN', status: 'ACTIVE' },
    ]);

    // Same invoiceNumber across Tenant A and Tenant B -> allowed; duplicate in Tenant A -> 11000
    await Invoice.create({ tenantId: tenantAlpha._id, invoiceNumber: 'INV-000001', clientId: userA._id, branchId: branchAlpha._id, description: 'Test A', subtotal: 100, totalAmount: 100 });
    await Invoice.create({ tenantId: tenantBeta._id, invoiceNumber: 'INV-000001', clientId: userB._id, branchId: branchBeta._id, description: 'Test B', subtotal: 100, totalAmount: 100 });
    await assert.rejects(
      Invoice.create({ tenantId: tenantAlpha._id, invoiceNumber: 'INV-000001', clientId: userA._id, branchId: branchAlpha._id, description: 'Dup A', subtotal: 100, totalAmount: 100 }),
      (err) => err.code === 11000
    );

    // Same receiptNumber across Tenant A and Tenant B -> allowed; duplicate in Tenant A -> 11000
    await Payment.create({ tenantId: tenantAlpha._id, userId: userA._id, branchId: branchAlpha._id, amount: 100, status: 'PAID', description: 'Pay A', transactionId: 'TXN-P26-A1', receiptNumber: 'RCP-000001' });
    await Payment.create({ tenantId: tenantBeta._id, userId: userB._id, branchId: branchBeta._id, amount: 100, status: 'PAID', description: 'Pay B', transactionId: 'TXN-P26-B1', receiptNumber: 'RCP-000001' });
    await assert.rejects(
      Payment.create({ tenantId: tenantAlpha._id, userId: userA._id, branchId: branchAlpha._id, amount: 100, status: 'PAID', description: 'Dup A', transactionId: 'TXN-P26-A2', receiptNumber: 'RCP-000001' }),
      (err) => err.code === 11000
    );

    // Same expenseNumber across Tenant A and Tenant B -> allowed; duplicate in Tenant A -> 11000
    await Expense.create({ tenantId: tenantAlpha._id, expenseNumber: 'EXP-000001', branchId: branchAlpha._id, category: 'Rent', description: 'Exp A', amount: 100, createdBy: adminA._id });
    await Expense.create({ tenantId: tenantBeta._id, expenseNumber: 'EXP-000001', branchId: branchBeta._id, category: 'Rent', description: 'Exp B', amount: 100, createdBy: adminB._id });
    await assert.rejects(
      Expense.create({ tenantId: tenantAlpha._id, expenseNumber: 'EXP-000001', branchId: branchAlpha._id, category: 'Rent', description: 'Dup A', amount: 100, createdBy: adminA._id }),
      (err) => err.code === 11000
    );

    console.log('3. Testing smsSchedulerService Tenant Isolation...');
    // Configure Tenant A: emailEnabled=true, MEMBER_MEMBERSHIP_EXPIRY=true
    // Configure Tenant B: emailEnabled=false, smsEnabled=false (all disabled)
    await SmsSettings.create([
      {
        tenantId: tenantAlpha._id,
        scopeKey: 'GLOBAL',
        smsEnabled: false,
        emailEnabled: true,
        emailMemberNotifications: { MEMBER_MEMBERSHIP_EXPIRY: true },
        membershipExpiryNotificationDays: 7,
      },
      {
        tenantId: tenantBeta._id,
        scopeKey: 'GLOBAL',
        smsEnabled: false,
        emailEnabled: false,
        emailMemberNotifications: { MEMBER_MEMBERSHIP_EXPIRY: false },
        membershipExpiryNotificationDays: 7,
      },
    ]);

    const [profileA, profileB] = await ClientProfile.create([
      { tenantId: tenantAlpha._id, userId: userA._id, branchId: branchAlpha._id, clientId: 'C-A1', name: 'Member A', phone: '9000011101', email: 'mema@alpha.test', status: 'ACTIVE' },
      { tenantId: tenantBeta._id, userId: userB._id, branchId: branchBeta._id, clientId: 'C-B1', name: 'Member B', phone: '9000011102', email: 'memb@beta.test', status: 'ACTIVE' },
    ]);

    const [planA, planB] = await MembershipPlan.create([
      { tenantId: tenantAlpha._id, name: 'Plan A', durationDays: 30, price: 1000 },
      { tenantId: tenantBeta._id, name: 'Plan B', durationDays: 30, price: 1000 },
    ]);

    const in2Days = new Date(Date.now() + 2 * 86400000);
    await Membership.create([
      { tenantId: tenantAlpha._id, userId: userA._id, clientProfileId: profileA._id, branchId: branchAlpha._id, planId: planA._id, planName: 'Plan A', startDate: new Date(), expiryDate: in2Days, status: 'ACTIVE' },
      { tenantId: tenantBeta._id, userId: userB._id, clientProfileId: profileB._id, branchId: branchBeta._id, planId: planB._id, planName: 'Plan B', startDate: new Date(), expiryDate: in2Days, status: 'ACTIVE' },
    ]);

    // Run scoped pass for Tenant A -> must ONLY generate log for Tenant A
    const passA = await runScheduledSmsPass(new Date(), { tenantId: tenantAlpha._id });
    assert.strictEqual(passA.tenantsProcessed, 1);

    const logsA = await EmailLog.find({ tenantId: tenantAlpha._id }).lean();
    const logsB = await EmailLog.find({ tenantId: tenantBeta._id }).lean();
    assert.strictEqual(logsA.length, 1, 'Tenant A scheduler pass must process Tenant A member');
    assert.strictEqual(logsB.length, 0, 'Tenant A scheduler pass must NEVER process Tenant B member');

    // Full multi-tenant scheduler pass -> processes Tenant A (deduplicated) and Tenant B (disabled -> 0 logs)
    const fullPass = await runScheduledSmsPass(new Date());
    assert.strictEqual(fullPass.tenantsProcessed, 2);
    const logsAAfter = await EmailLog.find({ tenantId: tenantAlpha._id }).lean();
    const logsBAfter = await EmailLog.find({ tenantId: tenantBeta._id }).lean();
    assert.strictEqual(logsAAfter.length, 1, 'Duplicate scheduler run must not create duplicate logs');
    assert.strictEqual(logsBAfter.length, 0, 'Tenant B disabled settings must prevent any Tenant B messages');

    console.log('ALL PHASE 2.6 CLEANUP TESTS PASSED!');
  } finally {
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
})();
