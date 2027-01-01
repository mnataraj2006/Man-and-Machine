const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

(async () => {
  const fixture = await createTestEnvironment({ name: 'p1_sec_hardening' });

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const BiometricDevice = require('../models/BiometricDevice');
  const BridgeRegistration = require('../models/BridgeRegistration');
  const serverApp = require('../server');
  const { runWithSystemTenantContext } = require('../utils/tenantContext');

  const tenantA = await Tenant.create({ name: 'Security Gym Alpha', slug: 'sec-gym-alpha', status: 'ACTIVE' });
  const tenantB = await Tenant.create({ name: 'Security Gym Beta', slug: 'sec-gym-beta', status: 'ACTIVE' });

  const planAll = await SaasPlan.create({
    name: 'Sec All Features',
    code: 'SEC_ALL',
    pricing: { monthly: 10, quarterly: 25, annual: 90 },
    enabledFeatures: [
      'GYM_ADMINISTRATION',
      'CLIENT_MANAGEMENT',
      'MEMBERSHIP_MANAGEMENT',
      'TRAINER_MANAGEMENT',
      'CLIENT_LOGIN',
      'CLIENT_PORTAL',
      'BIOMETRIC_INTEGRATION',
      'FINANCIAL_ANALYTICS',
      'DATA_EXPORTS',
    ],
    limits: { maxBranches: -1, maxActiveClients: -1 },
  });

  const planNoBio = await SaasPlan.create({
    name: 'Sec No Biometric',
    code: 'SEC_NO_BIO',
    pricing: { monthly: 5, quarterly: 12, annual: 45 },
    enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'CLIENT_LOGIN', 'CLIENT_PORTAL'],
    limits: { maxBranches: -1, maxActiveClients: -1 },
  });

  await SaasSubscription.create({
    subscriptionNumber: 'SUB-SEC-A',
    tenantId: tenantA._id,
    planId: planAll._id,
    status: 'ACTIVE',
    billingInterval: 'MONTHLY',
    startDate: new Date(),
    currentPeriodStart: new Date(),
    currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
  });

  await SaasSubscription.create({
    subscriptionNumber: 'SUB-SEC-B',
    tenantId: tenantB._id,
    planId: planNoBio._id,
    status: 'ACTIVE',
    billingInterval: 'MONTHLY',
    startDate: new Date(),
    currentPeriodStart: new Date(),
    currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
  });

  const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Alpha Main', code: 'SA1', city: 'Chennai' });
  const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Beta Main', code: 'SB1', city: 'Madurai' });

  const ownerA = await User.create({
    tenantId: tenantA._id,
    branchId: branchA._id,
    name: 'Owner Alpha',
    email: 'owner-alpha@test.invalid',
    phone: '+919876543210',
    password: 'Password123',
    role: 'GYM_OWNER',
    status: 'ACTIVE',
  });

  const receptionistA = await User.create({
    tenantId: tenantA._id,
    branchId: branchA._id,
    name: 'Receptionist Alpha',
    email: 'recep-alpha@test.invalid',
    phone: '+919876543211',
    password: 'Password123',
    role: 'RECEPTIONIST',
    status: 'ACTIVE',
  });

  const accountantA = await User.create({
    tenantId: tenantA._id,
    branchId: branchA._id,
    name: 'Accountant Alpha',
    email: 'acc-alpha@test.invalid',
    phone: '+919876543212',
    password: 'Password123',
    role: 'ACCOUNTANT',
    status: 'ACTIVE',
  });

  const deletedUserA = await User.create({
    tenantId: tenantA._id,
    branchId: branchA._id,
    name: 'Deleted User',
    email: 'deleted-alpha@test.invalid',
    phone: '+919876543213',
    password: 'Password123',
    role: 'CLIENT',
    status: 'ACTIVE',
    isDeleted: true,
  });

  const clientB = await User.create({
    tenantId: tenantB._id,
    branchId: branchB._id,
    name: 'Client Beta',
    email: 'client-beta@test.invalid',
    phone: '+919876543214',
    password: 'Password123',
    role: 'CLIENT',
    status: 'ACTIVE',
  });

  const profileAFormula = await ClientProfile.create({
    tenantId: tenantA._id,
    branchId: branchA._id,
    name: '=CMD|"/C calc"!A0',
    phone: '+919876543299',
    email: 'formula@test.invalid',
    status: 'ACTIVE',
  });

  const deviceB = await BiometricDevice.create({
    tenantId: tenantB._id,
    branchId: branchB._id,
    deviceId: 101,
    deviceName: 'Beta Gate 1',
    serialNumber: 'BETASN0001',
    deviceType: 'ESSL_ZKTECO',
    status: 'OFFLINE',
    isActive: true,
    lastSeenAt: null,
    lastKnownNetworkAddress: '',
  });

  const bridgeASecret = 'mmb_test_bridge_alpha_secret_123456';
  const bridgeAHash = crypto.createHash('sha256').update(bridgeASecret).digest('hex');
  await BridgeRegistration.create({
    tenantId: tenantA._id,
    branchId: branchA._id,
    bridgeId: 'BR-ALPHA-01',
    bridgeName: 'Alpha Bridge',
    credentialHash: bridgeAHash,
    credentialPrefix: bridgeASecret.slice(0, 10),
    status: 'ACTIVE',
  });

  const server = markTestServer(http.createServer(serverApp), fixture);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  await fixture.verifyServer(server);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const tokenFor = (user) =>
    jwt.sign(
      { id: String(user._id), tokenVersion: user.tokenVersion || 0, tenantId: user.tenantId ? String(user.tenantId) : undefined },
      process.env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '1h' }
    );

  const ownerAToken = tokenFor(ownerA);
  const recepAToken = tokenFor(receptionistA);
  const accAToken = tokenFor(accountantA);
  const deletedAToken = tokenFor(deletedUserA);
  const clientBToken = tokenFor(clientB);

  try {
    // 1. ADMS cross-tenant device metadata overwrite prevention
    const admsCdataRes = await fetch(`${baseUrl}/iclock/cdata?SN=BETASN0001&options=all`, {
      headers: {
        'x-adms-secret': bridgeASecret,
        'x-device-ip': '10.99.99.99',
      },
    });
    assert.equal(admsCdataRes.status, 403, 'Tenant A bridge must be rejected for Tenant B device on GET /iclock/cdata');

    const admsRegRes = await fetch(`${baseUrl}/iclock/registry?SN=BETASN0001`, {
      method: 'POST',
      headers: {
        'x-adms-secret': bridgeASecret,
        'x-device-ip': '10.99.99.99',
      },
    });
    assert.equal(admsRegRes.status, 403, 'Tenant A bridge must be rejected for Tenant B device on POST /iclock/registry');

    const deviceBAfter = await BiometricDevice.findById(deviceB._id).lean();
    assert.equal(deviceBAfter.status, 'OFFLINE', 'Tenant B device status must NOT be overwritten to ONLINE');
    assert.equal(deviceBAfter.lastSeenAt, null, 'Tenant B device lastSeenAt must NOT be mutated');
    assert.equal(deviceBAfter.lastKnownNetworkAddress, '', 'Tenant B device network address must NOT be overwritten');

    // 2. BFLA enforcement on /api/admin & /api/admin/finance
    const bflaChecks = [
      { method: 'DELETE', path: `/api/admin/clients/${profileAFormula._id}/permanent`, token: recepAToken, role: 'RECEPTIONIST' },
      { method: 'POST', path: '/api/admin/clients/bulk-permanent-delete', token: accAToken, role: 'ACCOUNTANT', body: { memberIds: [String(profileAFormula._id)], confirmationText: 'DELETE' } },
      { method: 'PUT', path: `/api/admin/clients/${profileAFormula._id}/reset-password`, token: recepAToken, role: 'RECEPTIONIST', body: { newPassword: 'NewPassword123' } },
      { method: 'PUT', path: '/api/admin/settings/value-configuration', token: recepAToken, role: 'RECEPTIONIST', body: {} },
      { method: 'PUT', path: '/api/admin/sms/settings', token: accAToken, role: 'ACCOUNTANT', body: {} },
      { method: 'GET', path: '/api/admin/finance/summary', token: recepAToken, role: 'RECEPTIONIST' },
      { method: 'POST', path: '/api/admin/finance/invoices', token: recepAToken, role: 'RECEPTIONIST', body: {} },
    ];
    for (const c of bflaChecks) {
      const r = await fetch(`${baseUrl}${c.path}`, {
        method: c.method,
        headers: {
          Authorization: `Bearer ${c.token}`,
          'Content-Type': 'application/json',
        },
        ...(c.body ? { body: JSON.stringify(c.body) } : {}),
      });
      assert.equal(r.status, 403, `${c.role} must receive 403 on ${c.method} ${c.path}`);
    }

    // Legitimate ACCOUNTANT workflow on /api/admin/finance/summary remains functional
    const accFinRes = await fetch(`${baseUrl}/api/admin/finance/summary`, {
      headers: { Authorization: `Bearer ${accAToken}` },
    });
    assert.equal(accFinRes.status, 200, 'ACCOUNTANT must retain access to /api/admin/finance/summary');

    // Legitimate RECEPTIONIST workflow on /api/admin/clients remains functional
    const recepClientsRes = await fetch(`${baseUrl}/api/admin/clients`, {
      headers: { Authorization: `Bearer ${recepAToken}` },
    });
    assert.equal(recepClientsRes.status, 200, 'RECEPTIONIST must retain access to /api/admin/clients');

    // 3. Soft-deleted user rejected by protect middleware
    const delUserRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${deletedAToken}` },
    });
    assert.equal(delUserRes.status, 403, 'Soft-deleted user must be rejected with 403 even if status=ACTIVE');

    // 4. Missing feature guard on POST /api/client/biometric/capture
    const bioCapRes = await fetch(`${baseUrl}/api/client/biometric/capture`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${clientBToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sample: 'test' }),
    });
    assert.equal(bioCapRes.status, 403, 'POST /api/client/biometric/capture must enforce BIOMETRIC_INTEGRATION feature');

    // 5. WhatsApp verifyWebhook rejects empty/missing server verify token
    const prevWaToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    const waRes = await fetch(`${baseUrl}/api/whatsapp/webhook?hub.mode=subscribe&hub.challenge=12345`);
    assert.equal(waRes.status, 403, 'WhatsApp webhook verify must return 403 when WHATSAPP_WEBHOOK_VERIFY_TOKEN is unset');
    if (prevWaToken !== undefined) process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = prevWaToken;

    // 6. CSV formula injection neutralization in exportTenantData
    const csvRes = await fetch(`${baseUrl}/api/admin/data-export/members`, {
      headers: { Authorization: `Bearer ${ownerAToken}` },
    });
    assert.equal(csvRes.status, 200, 'GYM_OWNER must be able to export members CSV');
    const csvText = await csvRes.text();
    assert.ok(csvText.includes("'=CMD"), 'Formula-prefixed member name must be neutralized with leading single quote');

    // 7. runWithSystemTenantContext 3-arg signature verification
    let ctxTenant = null;
    await runWithSystemTenantContext(tenantA._id, 'test-context', async () => {
      const { getActiveTenantContext } = require('../utils/tenantContext');
      ctxTenant = getActiveTenantContext()?.tenantId;
    });
    assert.equal(String(ctxTenant), String(tenantA._id), 'runWithSystemTenantContext must bind tenantId');

    console.log('PASS: phase1CoreSecurityHardening verified all 7 security control groups.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fixture.cleanup();
  }
})();
