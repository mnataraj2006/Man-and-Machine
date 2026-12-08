const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'biometric_deletion' });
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
  const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
  const BiometricDeviceLog = require('../models/BiometricDeviceLog');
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
      code: 'PRO_BIO_DEL',
      name: 'Pro Biometric Plan',
      slug: 'pro-bio-del',
      pricing: { monthly: 2499, quarterly: 6999, annual: 24990 },
      enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'BIOMETRIC_INTEGRATION'],
      limits: { maxBranches: 5, maxActiveClients: 500, maxBiometricDevices: 5 },
      isActive: true,
    });

    const tenantA = await Tenant.create({ name: 'Apex Gym', slug: 'apex-gym', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Bolt Gym', slug: 'bolt-gym', status: 'ACTIVE' });

    await SaasSubscription.create([
      {
        tenantId: tenantA._id,
        planId: saasPlan._id,
        subscriptionNumber: 'SUB-DEL-A',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
      },
      {
        tenantId: tenantB._id,
        planId: saasPlan._id,
        subscriptionNumber: 'SUB-DEL-B',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
      },
    ]);

    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Apex Main', city: 'Chennai', code: 'APX', isActive: true });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Bolt Main', city: 'Madurai', code: 'BLT', isActive: true });

    const ownerA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Owner A',
      email: 'ownera@del.test',
      phone: '9100001001',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    const ownerB = await User.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      name: 'Owner B',
      email: 'ownerb@del.test',
      phone: '9100001002',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    const clientUserA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Member One',
      email: 'member1@del.test',
      phone: '9100001003',
      password: 'Password123!',
      role: 'CLIENT',
      status: 'ACTIVE',
    });

    const tokenA = signToken(ownerA);
    const tokenB = signToken(ownerB);
    const tokenClientA = signToken(clientUserA);

    const clientProfileA = await ClientProfile.create({
      tenantId: tenantA._id,
      userId: clientUserA._id,
      branchId: branchA._id,
      clientId: '1001',
      name: 'Member One',
      phone: '9100001003',
      status: 'ACTIVE',
    });

    // Register Bridge A
    const bridgeResult = await bridgeService.registerBridge(
      { branchId: branchA._id, bridgeName: 'Apex Reception Bridge' },
      ownerA
    );
    const bridgeA = bridgeResult.bridge;
    const bridgeCredentialA = bridgeResult.bridgeCredential;

    // 1. Register Online Device (CHECK_IN) & Offline Device (CHECK_OUT)
    const regOnline = await api('/api/biometric/devices', {
      method: 'POST',
      token: tokenA,
      body: {
        branchId: branchA._id,
        deviceName: 'Front Gate Face',
        devicePurpose: 'CHECK_IN',
        manufacturer: 'eSSL',
        model: 'X2008',
        serialNumber: 'SN-ONLINE-01',
        localIp: '192.168.1.50',
        bridgeId: bridgeA._id,
      },
    });
    assert.strictEqual(regOnline.status, 201, `Expected 201, got ${JSON.stringify(regOnline)}`);
    const devOnline = regOnline.data.device;

    // Mark devOnline as ONLINE with recent heartbeat
    await BiometricDevice.updateOne({ _id: devOnline._id }, { $set: { lastSeenAt: new Date(), status: 'ONLINE' } });

    const regOffline = await api('/api/biometric/devices', {
      method: 'POST',
      token: tokenA,
      body: {
        branchId: branchA._id,
        deviceName: 'Exit Gate',
        devicePurpose: 'CHECK_OUT',
        manufacturer: 'eSSL',
        model: 'X2008',
        serialNumber: 'SN-OFFLINE-02',
        localIp: '192.168.1.51',
        bridgeId: bridgeA._id,
      },
    });
    assert.strictEqual(regOffline.status, 201);
    const devOffline = regOffline.data.device;

    // Associate member, enrollment, attendance, pending command, and pending sync job with devOnline
    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      biometricUserId: '1001',
      subjectType: 'CLIENT',
      clientProfileId: clientProfileA._id,
      userId: clientUserA._id,
      deviceId: devOnline._id,
      branchId: branchA._id,
      status: 'ACTIVE',
    });

    const enrollment = await BiometricEnrollment.create({
      tenantId: tenantA._id,
      subjectType: 'CLIENT',
      clientProfileId: clientProfileA._id,
      userId: clientUserA._id,
      branchId: branchA._id,
      assignedDeviceId: devOnline._id,
      biometricUserId: '1001',
      status: 'ENROLLED',
      faceEnrollmentStatus: 'ENROLLED',
    });

    await Attendance.create({
      tenantId: tenantA._id,
      clientProfileId: clientProfileA._id,
      userId: clientUserA._id,
      branchId: branchA._id,
      deviceId: devOnline._id,
      biometricUserId: '1001',
      checkInTime: new Date(Date.now() - 3600000),
      date: new Date(Date.now() - 3600000),
      source: 'BIOMETRIC_ADMS',
      direction: 'IN',
      dateStr: new Date().toISOString().slice(0, 10),
    });

    const syncJob = await BiometricDeviceSyncJob.create({
      tenantId: tenantA._id,
      enrollmentId: enrollment._id,
      clientProfileId: clientProfileA._id,
      deviceId: devOnline._id,
      branchId: branchA._id,
      biometricUserId: '1001',
      clientName: 'Member One',
      status: 'PENDING',
    });

    await BiometricDeviceCommand.create({
      tenantId: tenantA._id,
      deviceId: devOnline._id,
      branchId: branchA._id,
      commandId: 'CMD-PENDING-1',
      commandType: 'DATA_UPDATE_USERINFO',
      commandPayload: 'DATA UPDATE USERINFO PIN=1001\tName=Member One',
      syncJobId: syncJob._id,
      targetPin: '1001',
      status: 'PENDING',
    });

    // 2. Unauthorized deletion attempt (CLIENT role)
    const unauthDel = await api(`/api/biometric/devices/${devOnline._id}`, {
      method: 'DELETE',
      token: tokenClientA,
    });
    assert.strictEqual(unauthDel.status, 403, 'Client role must be forbidden from deleting biometric devices');

    // 3. Cross-tenant deletion attempt (Owner B trying to delete Tenant A device)
    const crossTenantDel = await api(`/api/biometric/devices/${devOnline._id}`, {
      method: 'DELETE',
      token: tokenB,
    });
    assert.ok([403, 404].includes(crossTenantDel.status), `Cross-tenant delete must be rejected, got ${crossTenantDel.status}`);
    const stillExists = await BiometricDevice.findById(devOnline._id).lean();
    assert.ok(stillExists && !stillExists.isDeleted, 'Device must not be deleted by another tenant');

    // 4. Delete preview check
    const previewRes = await api(`/api/biometric/devices/${devOnline._id}/delete-preview`, {
      token: tokenA,
    });
    assert.strictEqual(previewRes.status, 200);
    assert.strictEqual(previewRes.data.preview.serialNumber, 'SN-ONLINE-01');
    assert.strictEqual(previewRes.data.preview.associatedMembersCount, 1);
    assert.strictEqual(previewRes.data.preview.pendingSyncCount, 2);

    // 5. Concurrent deletion requests on devOnline (online device with enrolled member + pending sync)
    const [del1, del2] = await Promise.all([
      api(`/api/biometric/devices/${devOnline._id}`, { method: 'DELETE', token: tokenA }),
      api(`/api/biometric/devices/${devOnline._id}`, { method: 'DELETE', token: tokenA }),
    ]);
    assert.strictEqual(del1.status, 200);
    assert.strictEqual(del2.status, 200);
    assert.ok(
      (del1.data.alreadyDeleted === false && del2.data.alreadyDeleted === true) ||
        (del1.data.alreadyDeleted === true && del2.data.alreadyDeleted === false),
      'Exactly one concurrent delete should claim deletion and the other should be idempotent'
    );

    // Verify soft-delete state & credential revocation
    const deletedDoc = await BiometricDevice.findById(devOnline._id).select('+admsSecretKey').lean();
    assert.strictEqual(deletedDoc.isDeleted, true);
    assert.strictEqual(deletedDoc.status, 'DELETED');
    assert.strictEqual(deletedDoc.isActive, false);
    assert.strictEqual(deletedDoc.admsSecretKey, '');

    // Verify pending commands & sync jobs cancelled safely, and NO factory reset command queued
    const cmdsAfter = await BiometricDeviceCommand.find({ deviceId: devOnline._id }).lean();
    assert.strictEqual(cmdsAfter.length, 1);
    assert.strictEqual(cmdsAfter[0].status, 'CANCELLED');
    const jobsAfter = await BiometricDeviceSyncJob.find({ deviceId: devOnline._id }).lean();
    assert.strictEqual(jobsAfter[0].status, 'CANCELLED');

    // Verify historical attendance & member profile remain intact
    const attAfter = await Attendance.find({ deviceId: devOnline._id }).lean();
    assert.strictEqual(attAfter.length, 1, 'Historical attendance must remain intact');
    const profileAfter = await ClientProfile.findById(clientProfileA._id).lean();
    assert.strictEqual(profileAfter.clientId, '1001', 'Unified member ID must remain unchanged');

    // Verify mapping inactivated (not destroyed)
    const mappingAfter = await BiometricUserMapping.findOne({ deviceId: devOnline._id, biometricUserId: '1001' }).lean();
    assert.strictEqual(mappingAfter.status, 'INACTIVE');

    // Verify BridgeRegistration still ACTIVE & still has devOffline, but not devOnline
    const bridgeAfter = await BridgeRegistration.findById(bridgeA._id).lean();
    assert.strictEqual(bridgeAfter.status, 'ACTIVE', 'Bridge must remain active after deleting one device');
    const assignedIds = bridgeAfter.assignedDeviceIds.map(String);
    assert.ok(!assignedIds.includes(String(devOnline._id)), 'Deleted device must be removed from bridge assignedDeviceIds');
    assert.ok(assignedIds.includes(String(devOffline._id)), 'Other connected/registered devices must remain assigned');

    // Verify /iclock/devices/allowed excludes devOnline and includes devOffline
    const allowedRes = await api('/iclock/devices/allowed', {
      headers: { 'x-adms-secret': bridgeCredentialA },
    });
    assert.strictEqual(allowedRes.status, 200);
    assert.ok(!allowedRes.data.serials.includes('SN-ONLINE-01'));
    assert.ok(allowedRes.data.serials.includes('SN-OFFLINE-02'));

    // Verify active device list excludes deleted device
    const listRes = await api('/api/biometric/devices', { token: tokenA });
    assert.strictEqual(listRes.status, 200);
    assert.ok(!listRes.data.devices.some((d) => String(d._id) === String(devOnline._id)));
    assert.ok(listRes.data.devices.some((d) => String(d._id) === String(devOffline._id)));

    // Verify audit logs recorded
    const deviceAudit = await BiometricDeviceLog.findOne({ deviceId: devOnline._id, action: 'DELETE_DEVICE' }).lean();
    assert.ok(deviceAudit, 'BiometricDeviceLog DELETE_DEVICE must be recorded');
    const platformAudit = await PlatformAuditLog.findOne({ targetId: String(devOnline._id), action: 'BIOMETRIC_DEVICE_DELETED' }).lean();
    assert.ok(platformAudit, 'PlatformAuditLog BIOMETRIC_DEVICE_DELETED must be recorded');

    // 6. Verify offline queued replay reconciliation:
    // Pre-deletion punch (before deletedAt) is reconciled; post-deletion punch (after deletedAt) is rejected!
    const beforeDeleteTs = new Date(new Date(deletedDoc.deletedAt).getTime() - 60000).toISOString();
    const afterDeleteTs = new Date(new Date(deletedDoc.deletedAt).getTime() + 60000).toISOString();

    const replayRes = await fetch(`${baseUrl}/iclock/cdata?SN=SN-ONLINE-01&table=ATTLOG`, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
        'x-adms-secret': bridgeCredentialA,
        'x-adms-queued': 'true',
      },
      body: `1001\t${beforeDeleteTs}\t0\t15\n1001\t${afterDeleteTs}\t0\t15\n`,
    });
    assert.strictEqual(replayRes.status, 200);
    const replayText = await replayRes.text();
    assert.strictEqual(replayText, 'OK: 1', `Expected OK: 1 (only pre-deletion punch reconciled), got ${replayText}`);

    // Non-queued live punch for deleted device must be rejected with 404
    const livePunchRes = await fetch(`${baseUrl}/iclock/cdata?SN=SN-ONLINE-01&table=ATTLOG`, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
        'x-adms-secret': bridgeCredentialA,
      },
      body: `1001\t${afterDeleteTs}\t0\t15\n`,
    });
    assert.strictEqual(livePunchRes.status, 404);

    // 7. Delete offline device as well
    const delOffline = await api(`/api/biometric/devices/${devOffline._id}`, { method: 'DELETE', token: tokenA });
    assert.strictEqual(delOffline.status, 200);

    // 8. Re-register previously deleted device (same serial number SN-ONLINE-01)
    const reReg = await api('/api/biometric/devices', {
      method: 'POST',
      token: tokenA,
      body: {
        branchId: branchA._id,
        deviceName: 'Front Gate Face Re-registered',
        devicePurpose: 'CHECK_IN',
        manufacturer: 'eSSL',
        model: 'X2008',
        serialNumber: 'SN-ONLINE-01',
        localIp: '192.168.1.50',
        bridgeId: bridgeA._id,
      },
    });
    assert.strictEqual(reReg.status, 201, `Re-registration must succeed without E11000, got ${JSON.stringify(reReg)}`);
    const newDev = reReg.data.device;
    assert.notStrictEqual(String(newDev._id), String(devOnline._id));

    // Verify old commands are NOT on the new device
    const newDevCmds = await BiometricDeviceCommand.find({ deviceId: newDev._id }).lean();
    assert.strictEqual(newDevCmds.length, 0, 'Old commands must not be replayed on re-registered device');

    // Verify enrollments & mappings reconciled to new device
    const reconciledEnrollment = await BiometricEnrollment.findById(enrollment._id).lean();
    assert.strictEqual(String(reconciledEnrollment.assignedDeviceId), String(newDev._id));
    const reconciledMapping = await BiometricUserMapping.findOne({ deviceId: newDev._id, biometricUserId: '1001' }).lean();
    assert.ok(reconciledMapping && reconciledMapping.status === 'ACTIVE');

    console.log('ALL BIOMETRIC DEVICE DELETION TESTS PASSED!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
