const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const sharp = require('sharp');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-phase-4-config-secret-123456';

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const SaasPlan = require('./src/models/SaasPlan');
const SaasSubscription = require('./src/models/SaasSubscription');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const Invoice = require('./src/models/Invoice');
const financeService = require('./src/services/financeService');
const generateToken = require('./src/utils/generateToken');

function httpReq(server, { method = 'GET', path, body = null, headers = {}, rawBody = null }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = rawBody !== null ? rawBody : body !== null ? JSON.stringify(body) : null;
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
          const buf = Buffer.concat(chunks);
          const raw = buf.toString('utf8');
          try {
            resolve({ status: res.statusCode, data: JSON.parse(raw), raw, buf });
          } catch {
            resolve({ status: res.statusCode, raw, buf });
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
    console.log('1. Seeding two tenants (Iron Peak & Apex Athletic)...');
    const [tenantA, tenantB] = await Tenant.create([
      { name: 'Iron Peak', slug: 'iron-peak', status: 'ACTIVE', config: { admsBridgeKey: 'secret-bridge-a' } },
      { name: 'Apex Athletic', slug: 'apex-athletic', status: 'ACTIVE', config: { admsBridgeKey: 'secret-bridge-b' } },
    ]);

    const proPlan = await SaasPlan.create({
      code: 'P4_TEST_PRO',
      name: 'Phase 4 Test Pro',
      pricing: { monthly: 2499, quarterly: 6999, annual: 24990, currency: 'INR' },
      enabledFeatures: ['FINANCIAL_ANALYTICS', 'ADVANCED_REPORTS', 'MULTI_BRANCH'],
      limits: { maxBranches: 10, maxActiveMembers: 1000, maxEmployees: 50, maxBiometricDevices: 10, maxStorageMb: 2048 },
      isActive: true,
    });
    const periodEnd = new Date(Date.now() + 30 * 86400000);
    await SaasSubscription.create({
      subscriptionNumber: `SUB-P4-${Date.now()}`,
      tenantId: tenantA._id,
      planId: proPlan._id,
      billingInterval: 'MONTHLY',
      status: 'ACTIVE',
      startDate: new Date(),
      currentPeriodStart: new Date(),
      currentPeriodEnd: periodEnd,
      nextBillingDate: periodEnd,
    });

    const [branchA, branchB] = await Branch.create([
      { tenantId: tenantA._id, name: 'Iron Peak NYC', city: 'NewYork', code: 'NYC', isActive: true },
      { tenantId: tenantB._id, name: 'Apex Chennai', city: 'Chennai', code: 'CHN', isActive: true },
    ]);

    const [adminA, adminB, clientA] = await User.create([
      { tenantId: tenantA._id, branchId: null, name: 'Admin A', email: 'adma@p4.test', phone: '9111100001', password: 'Password123', role: 'ADMIN', status: 'ACTIVE' },
      { tenantId: tenantB._id, branchId: null, name: 'Admin B', email: 'admb@p4.test', phone: '9111100002', password: 'Password123', role: 'ADMIN', status: 'ACTIVE' },
      { tenantId: tenantA._id, branchId: branchA._id, name: 'Client A', email: 'clia@p4.test', phone: '9111100003', password: 'Password123', role: 'CLIENT', status: 'ACTIVE' },
    ]);

    const authA = { Authorization: `Bearer ${generateToken(adminA._id, 0, tenantA._id)}` };
    const authB = { Authorization: `Bearer ${generateToken(adminB._id, 0, tenantB._id)}` };
    const authClientA = { Authorization: `Bearer ${generateToken(clientA._id, 0, tenantA._id)}` };

    console.log('2. Testing independent branding, validation, and logo upload/asset isolation...');
    const badColor = await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/tenant-config/branding',
      headers: authA,
      body: { primaryColor: 'not-a-color' },
    });
    assert.strictEqual(badColor.status, 400);

    const brandARes = await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/tenant-config/branding',
      headers: authA,
      body: { primaryColor: '#112233', secondaryColor: '#000000', accentColor: '#FFAA00', tenantId: tenantB._id },
    });
    assert.strictEqual(brandARes.status, 200);
    assert.strictEqual(brandARes.data.tenant.branding.primaryColor, '#112233');
    assert.strictEqual(brandARes.data.tenant.config.admsBridgeKey, undefined, 'admsBridgeKey must never be exposed');

    const brandBRes = await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/tenant-config/branding',
      headers: authB,
      body: { primaryColor: '#AA4400' },
    });
    assert.strictEqual(brandBRes.status, 200);
    assert.strictEqual(brandBRes.data.tenant.branding.primaryColor, '#AA4400');

    // Upload valid PNG logo for Tenant A via multipart/form-data
    const pngBuf = await sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 235, g: 62, b: 46 } } })
      .png()
      .toBuffer();
    const boundary = '----Phase4Boundary123';
    const mpHeader = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="logo.png"\r\nContent-Type: image/png\r\n\r\n`
    );
    const mpFooter = Buffer.from(`\r\n--${boundary}--\r\n`);
    const multipartBody = Buffer.concat([mpHeader, pngBuf, mpFooter]);

    const uploadRes = await httpReq(server, {
      method: 'POST',
      path: '/api/admin/tenant-config/assets/logo',
      headers: { ...authA, 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      rawBody: multipartBody,
    });
    assert.strictEqual(uploadRes.status, 200);
    assert.ok(uploadRes.data.assetUrl.startsWith('/api/auth/tenant-asset/iron-peak/logo-'));

    // Valid tenant asset access succeeds; cross-tenant slug access returns 404
    const assetFilename = uploadRes.data.assetUrl.split('/').pop();
    const ownAssetRes = await httpReq(server, { path: uploadRes.data.assetUrl });
    assert.strictEqual(ownAssetRes.status, 200);
    const crossAssetRes = await httpReq(server, { path: `/api/auth/tenant-asset/apex-athletic/${assetFilename}` });
    assert.strictEqual(crossAssetRes.status, 404, 'Tenant B slug must not serve Tenant A asset');

    console.log('3. Testing currency & regional localization isolation + validation...');
    const badTz = await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/tenant-config/localization',
      headers: authA,
      body: { timezone: 'Invalid/Zone' },
    });
    assert.strictEqual(badTz.status, 400);

    const locARes = await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/tenant-config/localization',
      headers: authA,
      body: { currency: 'USD', timezone: 'America/New_York', dateFormat: 'MM/DD/YYYY', timeFormat: '24h', language: 'en' },
    });
    assert.strictEqual(locARes.status, 200);
    assert.strictEqual(locARes.data.tenant.config.currency, 'USD');
    assert.strictEqual(locARes.data.tenant.config.currencySymbol, '$');

    const locBRes = await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/tenant-config/localization',
      headers: authB,
      body: { currency: 'INR', timezone: 'Asia/Kolkata', dateFormat: 'DD/MM/YYYY', timeFormat: '12h', language: 'ta' },
    });
    assert.strictEqual(locBRes.status, 200);
    assert.strictEqual(locBRes.data.tenant.config.language, 'ta');
    assert.strictEqual(locBRes.data.tenant.config.currencySymbol, '₹');

    console.log('4. Testing finance numbering configuration, branch config & unauthorized protection...');
    await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/tenant-config/finance',
      headers: authA,
      body: { invoiceSettings: { prefix: 'IPF', receiptPrefix: 'IPR', expensePrefix: 'IPE' } },
    });
    await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/tenant-config/finance',
      headers: authB,
      body: { invoiceSettings: { prefix: 'APX' } },
    });

    const numA = await financeService.generateSequentialNumber({ kind: 'INVOICE', branchId: branchA._id });
    const numB = await financeService.generateSequentialNumber({ kind: 'INVOICE', branchId: branchB._id });
    assert.ok(numA.startsWith('IPF-NYC-'), `Expected IPF-NYC-, got ${numA}`);
    assert.ok(numB.startsWith('APX-CHN-'), `Expected APX-CHN-, got ${numB}`);

    const branchUpdateA = await httpReq(server, {
      method: 'PUT',
      path: `/api/admin/tenant-config/branches/${branchA._id}`,
      headers: authA,
      body: { weeklyHolidays: ['Sunday'], timezone: 'America/New_York' },
    });
    assert.strictEqual(branchUpdateA.status, 200);
    assert.deepStrictEqual(branchUpdateA.data.branch.weeklyHolidays, ['Sunday']);

    const crossBranchUpdate = await httpReq(server, {
      method: 'PUT',
      path: `/api/admin/tenant-config/branches/${branchB._id}`,
      headers: authA,
      body: { openingHours: 'Hacked' },
    });
    assert.strictEqual(crossBranchUpdate.status, 403);

    const unauthConfig = await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/tenant-config/branding',
      headers: authClientA,
      body: { primaryColor: '#FFFFFF' },
    });
    assert.strictEqual(unauthConfig.status, 403);

    console.log('5. Testing document branding on Invoice detail...');
    await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/tenant-config/documents',
      headers: authA,
      body: { headerTagline: 'Train Hard NYC', invoiceFooter: 'Iron Peak Invoice Footer' },
    });
    const invA = await Invoice.create({
      tenantId: tenantA._id,
      invoiceNumber: numA,
      clientId: clientA._id,
      branchId: branchA._id,
      description: 'Membership',
      subtotal: 100,
      totalAmount: 100,
    });
    const invRes = await httpReq(server, {
      path: `/api/admin/finance/invoices/${invA._id}`,
      headers: authA,
    });
    assert.strictEqual(invRes.status, 200);
    assert.strictEqual(invRes.data.documentBranding.gymName, 'Iron Peak');
    assert.strictEqual(invRes.data.documentBranding.primaryColor, '#112233');
    assert.strictEqual(invRes.data.documentBranding.currency, 'USD');
    assert.strictEqual(invRes.data.documentBranding.invoiceFooter, 'Iron Peak Invoice Footer');

    console.log('ALL PHASE 4 TENANT CONFIGURATION & WHITE-LABEL TESTS PASSED!');
  } finally {
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
})();
