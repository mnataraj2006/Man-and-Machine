const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'biometric_setup' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const BridgeRegistration = require('../models/BridgeRegistration');
  const BiometricDevice = require('../models/BiometricDevice');
  const PendingBiometricDevice = require('../models/PendingBiometricDevice');
  const bridgeService = require('../services/bridgeService');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const signToken = (user) =>
    jwt.sign({ id: user._id, role: user.role, tenantId: user.tenantId, tokenVersion: user.tokenVersion ?? 0 }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    });

  const api = async (path, { method = 'GET', token, body, headers = {} } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  try {
    const saasPlan = await SaasPlan.create({
      code: 'BASIC_BIO',
      name: 'Basic Biometric Plan',
      slug: 'basic-bio',
      pricing: { monthly: 1499, quarterly: 4299, annual: 14990 },
      enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'BIOMETRIC_INTEGRATION'],
      limits: { maxBranches: 2, maxActiveClients: 100, maxBiometricDevices: 2 },
      isActive: true,
    });

    const tenantA = await Tenant.create({ name: 'FitZone A', slug: 'fitzone-a', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'FitZone B', slug: 'fitzone-b', status: 'ACTIVE' });

    await SaasSubscription.create([
      { tenantId: tenantA._id, planId: saasPlan._id, subscriptionNumber: 'SUB-BIO-A', status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000 * 30) },
      { tenantId: tenantB._id, planId: saasPlan._id, subscriptionNumber: 'SUB-BIO-B', status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000 * 30) },
    ]);

    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'FitZone Main', city: 'Pune', code: 'FZM', isActive: true });
    const branchA2 = await Branch.create({ tenantId: tenantA._id, name: 'FitZone West', city: 'Pune', code: 'FZW', isActive: true });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Beta Main', city: 'Surat', code: 'BET', isActive: true });

    const ownerA = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Owner A', email: 'ownera@bio.test', phone: '9000002001', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });
    const ownerB = await User.create({ tenantId: tenantB._id, branchId: branchB._id, name: 'Owner B', email: 'ownerb@bio.test', phone: '9000002002', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });

    const ownerAToken = signToken(ownerA);
    const ownerBToken = signToken(ownerB);

    // Pair Bridge A via secure credential hash
    const rawSecretA = 'bridge-secret-alpha-123456';
    const bridgeA = await BridgeRegistration.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      bridgeId: 'BRG-ALPHA-01',
      bridgeName: 'Reception PC',
      hostName: 'RECEPTION-WIN11',
      localIp: '192.168.1.105',
      bridgePort: 8081,
      credentialHash: bridgeService.hashBridgeCredential(rawSecretA),
      credentialPrefix: rawSecretA.slice(0, 8),
      status: 'ACTIVE',
      lastHeartbeatAt: new Date(),
    });

    const rawSecretRevoked = 'bridge-secret-revoked-999';
    const bridgeRevoked = await BridgeRegistration.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      bridgeId: 'BRG-REVOKED-01',
      bridgeName: 'Old PC',
      credentialHash: bridgeService.hashBridgeCredential(rawSecretRevoked),
      credentialPrefix: rawSecretRevoked.slice(0, 8),
      status: 'REVOKED',
    });

    // 1. Setup Context returns branch, active bridge, and capacity (0 of 2 used)
    const ctx1 = await api(`/api/biometric/setup-context?branchId=${branchA._id}`, { token: ownerAToken });
    assert.strictEqual(ctx1.status, 200);
    assert.strictEqual(ctx1.data.branches.length, 2);
    assert.strictEqual(ctx1.data.bridges.length, 1);
    assert.strictEqual(ctx1.data.bridges[0].localIp, '192.168.1.105');
    assert.strictEqual(ctx1.data.bridges[0].bridgePort, 8081);
    assert.strictEqual(ctx1.data.capacity.used, 0);
    assert.strictEqual(ctx1.data.capacity.limit, 2);

    // 2. Bridge reports unknown device observation -> creates PendingBiometricDevice without counting toward limit
    const pend1 = await api('/api/bridge/pending-devices', {
      method: 'POST',
      headers: { 'x-adms-secret': rawSecretA },
      body: { serialNumber: 'SN-NEW-1001', localIp: '192.168.1.210', lastRequestPath: '/iclock/cdata' },
    });
    assert.strictEqual(pend1.status, 200);
    assert.strictEqual(pend1.data.ignored, false);
    assert.strictEqual(pend1.data.pendingDevice.status, 'PENDING_APPROVAL');

    // Capacity must still be 0 used
    const ctx2 = await api('/api/biometric/setup-context', { token: ownerAToken });
    assert.strictEqual(ctx2.data.capacity.used, 0);
    assert.strictEqual(ctx2.data.pendingDevices.length, 1);

    // Cross-tenant admin cannot see Tenant A's pending devices
    const crossPend = await api('/api/biometric/pending-devices', { token: ownerBToken });
    assert.strictEqual(crossPend.status, 200);
    assert.strictEqual(crossPend.data.pendingDevices.length, 0);

    // 3. Assisted Registration approves pending device, no hardcoded eSSL/X2008 defaults, accessControlSyncEnabled = false
    const reg1 = await api('/api/biometric/devices/register-assisted', {
      method: 'POST',
      token: ownerAToken,
      body: {
        branchId: branchA._id,
        bridgeId: bridgeA._id,
        pendingDeviceId: pend1.data.pendingDevice._id,
        deviceName: 'Main entrance',
        devicePurpose: 'CHECK_IN',
      },
    });
    assert.strictEqual(reg1.status, 201, `reg1 failed: ${reg1.status} ${JSON.stringify(reg1.data)}`);
    assert.strictEqual(reg1.data.device.manufacturer, '', 'Must not hardcode eSSL');
    assert.strictEqual(reg1.data.device.model, '', 'Must not hardcode X2008');
    assert.strictEqual(reg1.data.device.accessControlSyncEnabled, false, 'Door access must start disabled');
    assert.strictEqual(reg1.data.device.devicePurpose, 'CHECK_IN');
    assert.strictEqual(reg1.data.device.registrationSource, 'ASSISTED_WIZARD');

    // 4. Verify Setup returns honest check statuses (communication pending since device hasn't heartbeated as registered yet)
    const ver1 = await api(`/api/biometric/devices/${reg1.data.device._id}/verify-setup`, {
      method: 'POST',
      token: ownerAToken,
    });
    assert.strictEqual(ver1.status, 200);
    assert.strictEqual(ver1.data.isFullyVerified, false, 'Must not claim verified before device communicates');
    const commCheck = ver1.data.checks.find((c) => c.key === 'adms_communication');
    assert.strictEqual(commCheck.status, 'PENDING');

    // 5. Register 2nd device (CHECK_OUT) via manual fallback -> succeeds (2 of 2)
    const reg2 = await api('/api/biometric/devices/register-assisted', {
      method: 'POST',
      token: ownerAToken,
      body: {
        branchId: branchA._id,
        bridgeId: bridgeA._id,
        deviceName: 'Main exit',
        devicePurpose: 'CHECK_OUT',
        serialNumber: 'SN-EXIT-2002',
      },
    });
    assert.strictEqual(reg2.status, 201);

    // 6. Attempt 3rd device on branchA2 -> blocked by subscription limit (maxBiometricDevices: 2)
    const reg3 = await api('/api/biometric/devices/register-assisted', {
      method: 'POST',
      token: ownerAToken,
      body: {
        branchId: branchA2._id,
        deviceName: 'Third Gate',
        devicePurpose: 'CHECK_IN',
        serialNumber: 'SN-THIRD-3003',
      },
    });
    assert.ok([402, 403].includes(reg3.status), `Expected 402/403 limit error, got ${reg3.status}`);

    // 7. Revoked bridge cannot be used for registration
    const revReg = await api('/api/biometric/devices/register-assisted', {
      method: 'POST',
      token: ownerAToken,
      body: {
        branchId: branchA2._id,
        bridgeId: bridgeRevoked._id,
        deviceName: 'Revoked Test',
        devicePurpose: 'CHECK_IN',
        serialNumber: 'SN-REV-4004',
      },
    });
    assert.ok([400, 403].includes(revReg.status), `Expected 400/403 for revoked bridge, got ${revReg.status}`);

    // 8. Tenant B cannot claim Tenant A's active serial number
    const stealSerial = await api('/api/biometric/devices/register-assisted', {
      method: 'POST',
      token: ownerBToken,
      body: {
        branchId: branchB._id,
        deviceName: 'Stolen Gate',
        devicePurpose: 'CHECK_IN',
        serialNumber: 'SN-NEW-1001',
      },
    });
    assert.strictEqual(stealSerial.status, 409);

    console.log('PASS: Biometric device setup wizard, pending discovery, subscription limits, no legacy defaults, and multi-tenant isolation verified on isolated fixtures.');
  } finally {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('FAIL:', err);
    process.exit(1);
  });
