const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'biometric_management' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const Attendance = require('../models/Attendance');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const BridgeRegistration = require('../models/BridgeRegistration');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const BiometricUserMapping = require('../models/BiometricUserMapping');
  const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
  const PlatformAuditLog = require('../models/PlatformAuditLog');
  const bridgeService = require('../services/bridgeService');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const signToken = (user) =>
    jwt.sign(
      { id: user._id, role: user.role, tenantId: user.tenantId, tokenVersion: user.tokenVersion ?? 0 },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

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
    const text = await res.text();
    let data = {};
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    return { status: res.status, data };
  };

  try {
    const saasPlan = await SaasPlan.create({
      code: 'PRO_BIO_MGT',
      name: 'Pro Biometric Management Plan',
      slug: 'pro-bio-mgt',
      pricing: { monthly: 2499, quarterly: 6999, annual: 24990 },
      enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'BIOMETRIC_INTEGRATION'],
      limits: { maxBranches: 5, maxActiveClients: 500, maxBiometricDevices: 5 },
      isActive: true,
    });

    const tenantA = await Tenant.create({ name: 'Titan Gym', slug: 'titan-gym', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Other Gym', slug: 'other-gym', status: 'ACTIVE' });

    await SaasSubscription.create([
      {
        tenantId: tenantA._id,
        planId: saasPlan._id,
        subscriptionNumber: 'SUB-MGT-A',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
      },
      {
        tenantId: tenantB._id,
        planId: saasPlan._id,
        subscriptionNumber: 'SUB-MGT-B',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
      },
    ]);

    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Titan Main', city: 'Kovilpatti', code: 'TTN', isActive: true });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Other Main', city: 'Madurai', code: 'OTH', isActive: true });

    const ownerA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Owner Titan',
      email: 'owner@titan.test',
      phone: '9200001001',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    const ownerB = await User.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      name: 'Owner Other',
      email: 'owner@other.test',
      phone: '9200001002',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });

    const tokenA = signToken(ownerA);
    const tokenB = signToken(ownerB);

    const bridgeRes = await bridgeService.registerBridge(
      { branchId: branchA._id, bridgeName: 'Titan Reception PC' },
      ownerA
    );
    const bridgeA = bridgeRes.bridge;
    const bridgeCredA = bridgeRes.bridgeCredential;

    // 1. Register device with configured IP 192.168.0.102
    const regRes = await api('/api/biometric/devices', {
      method: 'POST',
      token: tokenA,
      body: {
        branchId: branchA._id,
        deviceName: 'Main Entrance',
        devicePurpose: 'CHECK_IN',
        manufacturer: 'eSSL',
        model: 'X2008',
        serialNumber: 'SN-MGT-001',
        localIp: '192.168.0.102',
        tcpPort: 4370,
        admsServerPort: 8081,
        bridgeId: bridgeA._id,
      },
    });
    assert.strictEqual(regRes.status, 201);
    const device = regRes.data.device;

    // 2. Simulate ADMS heartbeat from a different detected IP (192.168.31.120)
    const hbRes = await fetch(`${baseUrl}/iclock/getrequest?SN=SN-MGT-001`, {
      method: 'GET',
      headers: {
        'x-adms-secret': bridgeCredA,
        'x-device-ip': '192.168.31.120',
      },
    });
    assert.strictEqual(hbRes.status, 200);

    // Verify configuredIp (192.168.0.102) was NOT overwritten by detectedIp (192.168.31.120), and ipMismatch is flagged
    const detailRes = await api(`/api/biometric/devices/${device._id}`, { token: tokenA });
    assert.strictEqual(detailRes.status, 200);
    assert.strictEqual(detailRes.data.device.configuredIp, '192.168.0.102');
    assert.strictEqual(detailRes.data.device.detectedIp, '192.168.31.120');
    assert.strictEqual(detailRes.data.device.ipMismatch, true);
    assert.ok(detailRes.data.device.ipMismatchWarning.includes('192.168.0.102'));
    assert.ok(detailRes.data.device.ipMismatchWarning.includes('192.168.31.120'));

    // 3. Edit device configuration: reject serial number change & invalid IP/port, allow valid IP + port update
    const badSnEdit = await api(`/api/biometric/devices/${device._id}`, {
      method: 'PUT',
      token: tokenA,
      body: { serialNumber: 'SN-DIFFERENT' },
    });
    assert.strictEqual(badSnEdit.status, 400);

    const badIpEdit = await api(`/api/biometric/devices/${device._id}`, {
      method: 'PUT',
      token: tokenA,
      body: { localIp: 'not-an-ip' },
    });
    assert.strictEqual(badIpEdit.status, 400);

    const goodEdit = await api(`/api/biometric/devices/${device._id}`, {
      method: 'PUT',
      token: tokenA,
      body: { localIp: '192.168.31.120', tcpPort: 4371, admsServerPort: 8082 },
    });
    assert.strictEqual(goodEdit.status, 200);

    const detailAfterEdit = await api(`/api/biometric/devices/${device._id}`, { token: tokenA });
    assert.strictEqual(detailAfterEdit.data.device.configuredIp, '192.168.31.120');
    assert.strictEqual(detailAfterEdit.data.device.ipMismatch, false);
    assert.strictEqual(detailAfterEdit.data.device.tcpPort, 4371);
    assert.strictEqual(detailAfterEdit.data.device.admsServerPort, 8082);

    // 4. Create member, enrollment, attendance, and pending command
    const memberUser = await User.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Arun Kumar',
      email: 'arun@titan.test',
      phone: '9200001003',
      password: 'Password123!',
      role: 'CLIENT',
      status: 'ACTIVE',
    });
    const memberProfile = await ClientProfile.create({
      tenantId: tenantA._id,
      userId: memberUser._id,
      branchId: branchA._id,
      clientId: '1001',
      name: 'Arun Kumar',
      phone: '9200001003',
      status: 'ACTIVE',
    });

    await BiometricEnrollment.create({
      tenantId: tenantA._id,
      subjectType: 'CLIENT',
      clientProfileId: memberProfile._id,
      userId: memberUser._id,
      branchId: branchA._id,
      assignedDeviceId: device._id,
      biometricUserId: '1001',
      status: 'ENROLLED',
      deviceUserSyncStatus: 'VERIFIED',
    });

    await Attendance.create({
      tenantId: tenantA._id,
      clientProfileId: memberProfile._id,
      userId: memberUser._id,
      branchId: branchA._id,
      deviceId: device._id,
      biometricUserId: '1001',
      checkInTime: new Date(),
      date: new Date(),
      source: 'BIOMETRIC_ADMS',
      direction: 'IN',
      dateStr: new Date().toISOString().slice(0, 10),
    });

    // 5. Reconcile missing mapping & test paginated User Mappings + Connection Logs
    const reconcileRes = await api(`/api/biometric/devices/${device._id}/mappings/reconcile`, {
      method: 'POST',
      token: tokenA,
    });
    assert.strictEqual(reconcileRes.status, 200);
    assert.strictEqual(reconcileRes.data.reconciledCount, 1);

    const mappingsRes = await api(`/api/biometric/devices/${device._id}/mappings?search=Arun&page=1&limit=10`, {
      token: tokenA,
    });
    assert.strictEqual(mappingsRes.status, 200);
    assert.strictEqual(mappingsRes.data.items.length, 1);
    assert.strictEqual(mappingsRes.data.items[0].biometricUserId, '1001');
    assert.strictEqual(mappingsRes.data.items[0].syncStatus, 'VERIFIED');

    const logsRes = await api(`/api/biometric/devices/${device._id}/logs?page=1&limit=5`, {
      token: tokenA,
    });
    assert.strictEqual(logsRes.status, 200);
    assert.ok(logsRes.data.items.length >= 1);

    // 6. Disconnect & Reconnect Device
    const discRes = await api(`/api/biometric/devices/${device._id}/toggle`, {
      method: 'PATCH',
      token: tokenA,
      body: { isActive: false },
    });
    assert.strictEqual(discRes.status, 200);
    assert.strictEqual(discRes.data.device.isActive, false);

    // Test Connection on disconnected device must NOT report reachable
    const testDiscRes = await api(`/api/biometric/devices/${device._id}/test-connection`, {
      method: 'POST',
      token: tokenA,
    });
    assert.strictEqual(testDiscRes.status, 200);
    assert.strictEqual(testDiscRes.data.reachable, false);

    const reconnRes = await api(`/api/biometric/devices/${device._id}/toggle`, {
      method: 'PATCH',
      token: tokenA,
      body: { isActive: true },
    });
    assert.strictEqual(reconnRes.status, 200);
    assert.strictEqual(reconnRes.data.device.isActive, true);

    // 7. Dedicated Replace Device workflow
    await BiometricDeviceCommand.create({
      tenantId: tenantA._id,
      deviceId: device._id,
      branchId: branchA._id,
      commandId: 'CMD-OLD-1',
      commandType: 'INFO',
      commandPayload: 'INFO',
      status: 'PENDING',
    });

    const replacePreviewRes = await api(`/api/biometric/devices/${device._id}/replace-preview`, {
      token: tokenA,
    });
    assert.strictEqual(replacePreviewRes.status, 200);
    assert.strictEqual(replacePreviewRes.data.preview.associatedMembersCount, 1);
    assert.strictEqual(replacePreviewRes.data.preview.pendingSyncCount, 1);

    // Cross-tenant replace attempt must be rejected
    const crossReplace = await api(`/api/biometric/devices/${device._id}/replace`, {
      method: 'POST',
      token: tokenB,
      body: { newSerialNumber: 'SN-CROSS-999' },
    });
    assert.ok([403, 404].includes(crossReplace.status));

    const replaceRes = await api(`/api/biometric/devices/${device._id}/replace`, {
      method: 'POST',
      token: tokenA,
      body: {
        newSerialNumber: 'SN-MGT-002',
        localIp: '192.168.31.125',
        replacementReason: 'Hardware upgrade',
      },
    });
    assert.strictEqual(replaceRes.status, 200);
    assert.strictEqual(replaceRes.data.replaced, true);
    assert.strictEqual(replaceRes.data.migrationSummary.migratedCount, 1);
    const newDevice = replaceRes.data.device;

    // Verify old device marked REPLACED & credentials cleared, pending commands cancelled
    const oldDevAfter = await BiometricDevice.findById(device._id).select('+admsSecretKey').lean();
    assert.strictEqual(oldDevAfter.status, 'REPLACED');
    assert.strictEqual(oldDevAfter.isActive, false);
    assert.strictEqual(oldDevAfter.admsSecretKey, '');
    const oldCmdAfter = await BiometricDeviceCommand.findOne({ deviceId: device._id }).lean();
    assert.strictEqual(oldCmdAfter.status, 'CANCELLED');

    // Verify bridge updated & audit log recorded
    const bridgeAfter = await BridgeRegistration.findById(bridgeA._id).lean();
    assert.ok(bridgeAfter.assignedDeviceIds.map(String).includes(String(newDevice._id)));
    assert.ok(!bridgeAfter.assignedDeviceIds.map(String).includes(String(device._id)));
    const replaceAudit = await PlatformAuditLog.findOne({ action: 'BIOMETRIC_DEVICE_REPLACED', targetId: String(device._id) }).lean();
    assert.ok(replaceAudit);

    // Verify historical attendance & unified member ID preserved
    const attAfter = await Attendance.find({ deviceId: device._id }).lean();
    assert.strictEqual(attAfter.length, 1);
    const profileAfter = await ClientProfile.findById(memberProfile._id).lean();
    assert.strictEqual(profileAfter.clientId, '1001');

    console.log('ALL BIOMETRIC DEVICE MANAGEMENT TESTS PASSED!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
