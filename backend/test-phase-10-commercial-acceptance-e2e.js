const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const ClientProfile = require('./src/models/ClientProfile');
const Invoice = require('./src/models/Invoice');
const SaasPlan = require('./src/models/SaasPlan');
const SaasSubscription = require('./src/models/SaasSubscription');
const OutboxEvent = require('./src/models/OutboxEvent');
const PlatformAuditLog = require('./src/models/PlatformAuditLog');
const IdempotencyRecord = require('./src/models/IdempotencyRecord');
const generateToken = require('./src/utils/generateToken');
const { generateTotpCode } = require('./src/utils/totpMfa');
const { runMigrations } = require('./src/scripts/migrationRunner');
const { compareSchemaVsDbIndexes } = require('./src/scripts/indexAudit');
const { getSystemHealth } = require('./src/services/platformService');

const reqJson = (baseUrl, method, path, body = null, token = null, headers = {}) =>
  new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      `${baseUrl}${path}`,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, data: JSON.parse(raw || '{}') });
          } catch {
            resolve({ status: res.statusCode, data: raw });
          }
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });

(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'phase10-test-secret-key-min-32-chars!!';
  const replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri());
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    let passed = 0;
    const check = async (name, fn) => {
      await fn();
      passed += 1;
      console.log(`PASS [${passed}]: ${name}`);
    };

    const plan = await SaasPlan.create({
      name: 'Phase 10 Pro',
      code: 'P10_PRO',
      pricing: { monthly: 2499, quarterly: 6999, annual: 24990 },
      enabledFeatures: ['MULTI_BRANCH', 'FINANCIAL_ANALYTICS', 'ADVANCED_REPORTS', 'BIOMETRIC_INTEGRATION'],
    });
    const tenant = await Tenant.create({ name: 'P10 Gym', slug: 'p10-gym', status: 'ACTIVE' });
    await SaasSubscription.create({
      subscriptionNumber: 'SUB-P10-1',
      tenantId: tenant._id,
      planId: plan._id,
      status: 'ACTIVE',
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main', city: 'Chennai', code: 'P10M' });
    const owner = await User.create({
      name: 'P10 Owner',
      email: 'owner@p10.test',
      phone: '9000001001',
      password: 'Password123!',
      role: 'GYM_OWNER',
      tenantId: tenant._id,
      status: 'ACTIVE',
    });
    const receptionist = await User.create({
      name: 'P10 Desk',
      email: 'desk@p10.test',
      phone: '9000001002',
      password: 'Password123!',
      role: 'RECEPTIONIST',
      tenantId: tenant._id,
      branchId: branch._id,
      status: 'ACTIVE',
    });

    await check('1. Staging migration rehearsal (dry-run -> apply -> index audit -> idempotency)', async () => {
      const dry = await runMigrations({ dryRun: true });
      assert.ok(dry.length >= 8);
      const applied = await runMigrations({ dryRun: false });
      assert.ok(applied.every((m) => m.status === 'COMPLETED' || m.skipped));
      const idxReport = await compareSchemaVsDbIndexes(mongoose.connection);
      assert.ok(idxReport.modelsChecked >= 65);
      const repeat = await runMigrations({ dryRun: false });
      assert.ok(repeat.every((m) => m.skipped && m.reason === 'ALREADY_COMPLETED'));
    });

    await check('2. Production TOTP MFA enrollment, verification, login challenge, and single-use recovery code', async () => {
      const ownerToken = generateToken(owner._id, 0, tenant._id);
      const enroll = await reqJson(baseUrl, 'POST', '/api/auth/mfa/enroll', {}, ownerToken);
      assert.strictEqual(enroll.status, 200);
      assert.ok(enroll.data.secret);
      assert.strictEqual(enroll.data.recoveryCodes.length, 6);

      const totp = generateTotpCode(enroll.data.secret);
      const verify = await reqJson(baseUrl, 'POST', '/api/auth/mfa/verify', { code: totp }, ownerToken);
      assert.strictEqual(verify.status, 200);
      assert.strictEqual(verify.data.mfaEnabled, true);

      // Login without code rejected with MFA_REQUIRED
      const blockedLogin = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'owner@p10.test',
        password: 'Password123!',
      });
      assert.strictEqual(blockedLogin.status, 401);
      assert.strictEqual(blockedLogin.data.code, 'MFA_REQUIRED');

      // Login with valid TOTP succeeds
      const mfaLogin = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'owner@p10.test',
        password: 'Password123!',
        mfaCode: generateTotpCode(enroll.data.secret),
      });
      assert.strictEqual(mfaLogin.status, 200);
      assert.ok(mfaLogin.data.token);

      // Login with single-use recovery code succeeds once, fails second time
      const recLogin = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'owner@p10.test',
        password: 'Password123!',
        recoveryCode: enroll.data.recoveryCodes[0],
      });
      assert.strictEqual(recLogin.status, 200);

      const recReplay = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'owner@p10.test',
        password: 'Password123!',
        recoveryCode: enroll.data.recoveryCodes[0],
      });
      assert.strictEqual(recReplay.status, 401);
    });

    await check('3. Granular Phase 4 RBAC enforced on admin/finance routes in HTTP runtime', async () => {
      const deskToken = generateToken(receptionist._id, 0, tenant._id);
      const me = await reqJson(baseUrl, 'GET', '/api/auth/me', null, deskToken);
      assert.strictEqual(me.status, 200);
      assert.ok(Array.isArray(me.data.user.effectivePermissions));

      // Receptionist denied creating branch & viewing financial reports (403 PERMISSION_DENIED)
      const denyBranch = await reqJson(baseUrl, 'POST', '/api/admin/branches', { name: 'X', city: 'Y', code: 'XY' }, deskToken);
      assert.strictEqual(denyBranch.status, 403);
      assert.strictEqual(denyBranch.data.code, 'PERMISSION_DENIED');

      const denyReports = await reqJson(baseUrl, 'GET', '/api/admin/reports', null, deskToken);
      assert.strictEqual(denyReports.status, 403);

      const denyRefund = await reqJson(baseUrl, 'PATCH', `/api/admin/finance/invoices/${new mongoose.Types.ObjectId()}/refund`, {}, deskToken);
      assert.strictEqual(denyRefund.status, 403);
    });

    await check('4. recordInvoicePayment executes with IdempotencyRecord, FinancialAudit, and OutboxEvent', async () => {
      const ownerToken = generateToken(owner._id, 0, tenant._id);
      const client = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: 'MM000001', name: 'P10 Member', phone: '9000002001' });
      const inv = await Invoice.create({
        tenantId: tenant._id,
        branchId: branch._id,
        clientProfileId: client._id,
        invoiceNumber: 'INV-P10-001',
        description: 'Monthly Pro',
        subtotal: 2000,
        totalAmount: 2000,
        paidAmount: 0,
        balanceAmount: 2000,
        status: 'PENDING',
      });

      const idemKey = 'p10-pay-idem-1';
      const p1 = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/invoices/${inv._id}/record-payment`,
        { amount: 2000, paymentMethod: 'CASH' },
        ownerToken,
        { 'idempotency-key': idemKey }
      );
      assert.strictEqual(p1.status, 201);

      const p2 = await reqJson(
        baseUrl,
        'POST',
        `/api/admin/invoices/${inv._id}/record-payment`,
        { amount: 2000, paymentMethod: 'CASH' },
        ownerToken,
        { 'idempotency-key': idemKey }
      );
      assert.strictEqual(p2.status, 201);
      assert.strictEqual(String(p1.data.payment._id), String(p2.data.payment._id));

      assert.strictEqual(await IdempotencyRecord.countDocuments({ tenantId: tenant._id, idempotencyKey: idemKey }), 1);
      assert.strictEqual(await PlatformAuditLog.countDocuments({ action: 'RECORD_INVOICE_PAYMENT', tenantId: tenant._id }), 1);
      assert.strictEqual(await OutboxEvent.countDocuments({ eventType: 'PAYMENT_CONFIRMED', tenantId: tenant._id }), 1);

      const health = await getSystemHealth();
      assert.strictEqual(health.schedulers.outboxWorker, 'ACTIVE');
      assert.ok(health.outbox && typeof health.outbox.pendingCount === 'number');
    });

    console.log(`\nALL ${passed} PHASE 10 COMMERCIAL ACCEPTANCE TESTS PASSED!`);
  } finally {
    server.close();
    await mongoose.disconnect();
    await replset.stop();
  }
})();
