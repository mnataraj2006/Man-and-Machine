const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('./src/server');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const ClientProfile = require('./src/models/ClientProfile');
const BiometricDevice = require('./src/models/BiometricDevice');
const BiometricEnrollment = require('./src/models/BiometricEnrollment');
const BiometricUserMapping = require('./src/models/BiometricUserMapping');
const Attendance = require('./src/models/Attendance');
const biometricDeviceService = require('./src/services/biometricDeviceService');

const httpReq = (server, { method = 'GET', path, body = null, headers = {} }) =>
  new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body !== null ? String(body) : null;
    const reqHeaders = { ...headers };
    if (payload !== null) {
      reqHeaders['Content-Type'] = reqHeaders['Content-Type'] || 'text/plain';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path,
        method,
        headers: reqHeaders,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => resolve({ status: res.statusCode, body: raw }));
      }
    );
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });

(async () => {
  process.env.NODE_ENV = 'test';
  const prevSecret = process.env.ADMS_SHARED_SECRET;
  const prevReqSecret = process.env.ADMS_REQUIRE_SECRET;
  process.env.ADMS_SHARED_SECRET = 'test-adms-secret';
  process.env.ADMS_REQUIRE_SECRET = 'true';

  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([Attendance.init(), BiometricUserMapping.init(), BiometricDevice.init()]);

  const server = app.listen(0);
  let passed = 0;
  const check = async (name, fn) => {
    await fn();
    passed += 1;
    console.log(`PASS [${passed}]: ${name}`);
  };

  try {
    const adminUser = await User.create({
      name: 'Global Admin',
      email: 'admin@test.local',
      phone: '9000000000',
      password: 'Password@123',
      role: 'ADMIN',
      adminScope: 'GLOBAL',
    });

    const kvpBranch = await Branch.create({
      name: 'Man & Machine Kovilpatti',
      city: 'Kovilpatti',
      code: 'KVP',
      address: 'Kovilpatti Main Road',
      phone: '9000000001',
    });

    const svkBranch = await Branch.create({
      name: 'Man & Machine Sivakasi',
      city: 'Sivakasi',
      code: 'SVK',
      address: 'Sivakasi Main Road',
      phone: '9000000002',
    });

    const kvpUser = await User.create({
      name: 'KVP Client',
      email: 'kvp@test.local',
      phone: '9000000011',
      password: 'Password@123',
      role: 'CLIENT',
      branchId: kvpBranch._id,
    });
    const kvpClient = await ClientProfile.create({
      userId: kvpUser._id,
      branchId: kvpBranch._id,
      name: 'KVP Client',
      phone: '9000000011',
      status: 'ACTIVE',
      biometricConsentStatus: 'GRANTED',
    });

    const svkUser = await User.create({
      name: 'SVK Client',
      email: 'svk@test.local',
      phone: '9000000012',
      password: 'Password@123',
      role: 'CLIENT',
      branchId: svkBranch._id,
    });
    const svkClient = await ClientProfile.create({
      userId: svkUser._id,
      branchId: svkBranch._id,
      name: 'SVK Client',
      phone: '9000000012',
      status: 'ACTIVE',
      biometricConsentStatus: 'GRANTED',
    });

    const kvpDevice = await BiometricDevice.create({
      branchId: kvpBranch._id,
      deviceId: 1,
      deviceName: 'KVP Main Entrance',
      model: 'X2008',
      serialNumber: 'TDBD242100623',
      communicationProtocol: 'ADMS',
      isActive: true,
      status: 'OFFLINE',
    });

    const svkDevice = await BiometricDevice.create({
      branchId: svkBranch._id,
      deviceId: 1,
      deviceName: 'SVK Main Entrance',
      model: 'X2008',
      serialNumber: 'SVK242100999',
      communicationProtocol: 'ADMS',
      isActive: true,
      status: 'OFFLINE',
    });

    await BiometricEnrollment.create({
      clientProfileId: kvpClient._id,
      branchId: kvpBranch._id,
      assignedDeviceId: kvpDevice._id,
      biometricUserId: '1001',
      consentStatus: 'GRANTED',
      status: 'ENROLLED',
    });

    await BiometricEnrollment.create({
      clientProfileId: svkClient._id,
      branchId: svkBranch._id,
      assignedDeviceId: svkDevice._id,
      biometricUserId: '1001',
      consentStatus: 'GRANTED',
      status: 'ENROLLED',
    });

    await BiometricUserMapping.create({
      deviceId: kvpDevice._id,
      branchId: kvpBranch._id,
      subjectType: 'CLIENT',
      clientProfileId: kvpClient._id,
      biometricUserId: '1001',
      source: 'MANUAL',
      status: 'ACTIVE',
    });

    await BiometricUserMapping.create({
      deviceId: svkDevice._id,
      branchId: svkBranch._id,
      subjectType: 'CLIENT',
      clientProfileId: svkClient._id,
      biometricUserId: '1001',
      source: 'MANUAL',
      status: 'ACTIVE',
    });

    const authHeaders = { 'x-adms-secret': 'test-adms-secret' };

    await check('1. /iclock/devices/allowed requires secret and returns active devices', async () => {
      const unauth = await httpReq(server, { path: '/iclock/devices/allowed' });
      assert.strictEqual(unauth.status, 401);

      const auth = await httpReq(server, { path: '/iclock/devices/allowed', headers: authHeaders });
      assert.strictEqual(auth.status, 200);
      const data = JSON.parse(auth.body);
      assert.strictEqual(data.success, true);
      assert.ok(data.serials.includes('TDBD242100623'));
      assert.ok(data.serials.includes('SVK242100999'));
    });

    await check('2. Existing X2008 handshake & ATTLOG work and store lastKnownNetworkAddress', async () => {
      const hs = await httpReq(server, {
        path: '/iclock/cdata?SN=TDBD242100623&options=all',
        headers: { ...authHeaders, 'x-device-ip': '192.168.31.204' },
      });
      assert.strictEqual(hs.status, 200);

      const att = await httpReq(server, {
        method: 'POST',
        path: '/iclock/cdata?SN=TDBD242100623&table=ATTLOG',
        body: '1001\t2026-11-29 09:00:00\t0\t15\t0\t0\n',
        headers: { ...authHeaders, 'x-device-ip': '192.168.31.204' },
      });
      assert.strictEqual(att.status, 200);
      assert.strictEqual(att.body, 'OK: 1');

      const refreshed = await BiometricDevice.findById(kvpDevice._id).lean();
      assert.strictEqual(refreshed.lastKnownNetworkAddress, '192.168.31.204');
      assert.strictEqual(refreshed.status, 'ONLINE');
    });

    await check('3. IP change does not break mappings or attendance and updates lastKnownNetworkAddress', async () => {
      const att = await httpReq(server, {
        method: 'POST',
        path: '/iclock/cdata?SN=TDBD242100623&table=ATTLOG',
        body: '1001\t2026-11-29 09:05:00\t0\t15\t0\t0\n',
        headers: { ...authHeaders, 'x-device-ip': '192.168.1.50' },
      });
      assert.strictEqual(att.status, 200);
      assert.strictEqual(att.body, 'OK: 1');

      const refreshed = await BiometricDevice.findById(kvpDevice._id).lean();
      assert.strictEqual(refreshed.lastKnownNetworkAddress, '192.168.1.50');
    });

    await check('4. Multi-branch isolation: same PIN 1001 on SVK maps only to SVK client', async () => {
      const att = await httpReq(server, {
        method: 'POST',
        path: '/iclock/cdata?SN=SVK242100999&table=ATTLOG',
        body: '1001\t2026-11-29 09:10:00\t0\t15\t0\t0\n',
        headers: { ...authHeaders, 'x-device-ip': '10.0.0.25' },
      });
      assert.strictEqual(att.status, 200);
      assert.strictEqual(att.body, 'OK: 1');

      const svkAttendance = await Attendance.find({ branchId: svkBranch._id }).lean();
      assert.strictEqual(svkAttendance.length, 1);
      assert.strictEqual(String(svkAttendance[0].clientProfileId), String(svkClient._id));
    });

    await check('5. ADMS testDeviceConnection uses heartbeat rather than cloud-to-LAN TCP ping', async () => {
      const onlineRes = await biometricDeviceService.testDeviceConnection(kvpDevice._id, adminUser);
      assert.strictEqual(onlineRes.reachable, true);
      assert.strictEqual(onlineRes.effectiveStatus, 'ONLINE');

      await BiometricDevice.updateOne(
        { _id: svkDevice._id },
        { $set: { lastSeenAt: new Date(Date.now() - 3600 * 1000), status: 'OFFLINE', localIp: '10.0.0.25' } }
      );
      const offlineRes = await biometricDeviceService.testDeviceConnection(svkDevice._id, adminUser);
      assert.strictEqual(offlineRes.reachable, false);
      assert.strictEqual(offlineRes.effectiveStatus, 'OFFLINE');
      assert.match(offlineRes.message, /ADMS device offline/i);
    });

    await check('6. Normal device edit (same serial) updates config without replacing record', async () => {
      const res = await biometricDeviceService.updateDevice(
        kvpDevice._id,
        { deviceName: 'KVP Front Gate', localIp: '192.168.1.50', serialNumber: 'TDBD242100623' },
        adminUser
      );
      assert.strictEqual(res.replaced, false);
      assert.strictEqual(String(res.device._id), String(kvpDevice._id));
      assert.strictEqual(res.device.deviceName, 'KVP Front Gate');
    });

    await check('7. Replacement failure (duplicate serial) leaves old device active', async () => {
      await assert.rejects(
        () =>
          biometricDeviceService.updateDevice(
            kvpDevice._id,
            { serialNumber: 'SVK242100999' },
            adminUser
          ),
        (err) => err.statusCode === 409
      );
      const stillActive = await BiometricDevice.findById(kvpDevice._id).lean();
      assert.strictEqual(stillActive.isActive, true);
      assert.notStrictEqual(stillActive.status, 'REPLACED');
    });

    let replacedNewDeviceId;
    await check('8. Serial-number replacement preserves history, migrates mappings, and revokes old device', async () => {
      const res = await biometricDeviceService.updateDevice(
        kvpDevice._id,
        { serialNumber: 'KVP_NEW_2027', deviceName: 'KVP Front Gate v2' },
        adminUser
      );
      assert.strictEqual(res.replaced, true);
      assert.strictEqual(res.device.serialNumber, 'KVP_NEW_2027');
      assert.strictEqual(String(res.device.branchId), String(kvpBranch._id));
      assert.strictEqual(res.migrationSummary.migratedCount, 1);
      replacedNewDeviceId = res.device._id;

      const oldDoc = await BiometricDevice.findById(kvpDevice._id).lean();
      assert.strictEqual(oldDoc.isActive, false);
      assert.strictEqual(oldDoc.status, 'REPLACED');
      assert.strictEqual(String(oldDoc.replacedByDeviceId), String(replacedNewDeviceId));

      // Historical attendance on old device remains intact
      const oldAttendance = await Attendance.find({ deviceId: kvpDevice._id }).lean();
      assert.strictEqual(oldAttendance.length, 2);

      // Old serial rejected; new serial accepted and in /iclock/devices/allowed
      const oldPush = await httpReq(server, {
        method: 'POST',
        path: '/iclock/cdata?SN=TDBD242100623&table=ATTLOG',
        body: '1001\t2026-11-29 09:20:00\t0\t15\t0\t0\n',
        headers: authHeaders,
      });
      assert.strictEqual(oldPush.status, 403);

      const allowed = await httpReq(server, { path: '/iclock/devices/allowed', headers: authHeaders });
      const allowedJson = JSON.parse(allowed.body);
      assert.ok(!allowedJson.serials.includes('TDBD242100623'));
      assert.ok(allowedJson.serials.includes('KVP_NEW_2027'));

      const newPush = await httpReq(server, {
        method: 'POST',
        path: '/iclock/cdata?SN=KVP_NEW_2027&table=ATTLOG',
        body: '1001\t2026-11-29 09:25:00\t0\t15\t0\t0\n',
        headers: authHeaders,
      });
      assert.strictEqual(newPush.status, 200);
      assert.strictEqual(newPush.body, 'OK: 1');
    });

    await check('9. Unknown serial is rejected with 404', async () => {
      const res = await httpReq(server, {
        path: '/iclock/cdata?SN=UNKNOWN_SN_999&options=all',
        headers: authHeaders,
      });
      assert.strictEqual(res.status, 404);
    });

    await check('10. Suspend produces DENIED (not UNMAPPED_USER) and reactivation restores access & missing mapping', async () => {
      const Membership = require('./src/models/Membership');
      await Membership.create({
        clientProfileId: kvpClient._id,
        userId: kvpUser._id,
        branchId: kvpBranch._id,
        planName: 'Monthly Pro',
        status: 'ACTIVE',
        startDate: new Date(Date.now() - 86400000),
        expiryDate: new Date(Date.now() + 30 * 86400000),
      });

      // Suspend client
      kvpClient.status = 'SUSPENDED';
      await kvpClient.save();
      const { syncBiometricAccessForClient } = require('./src/services/membershipEligibilityService');
      await syncBiometricAccessForClient(kvpClient, { actorUserId: adminUser._id });

      const suspendedPush = await httpReq(server, {
        method: 'POST',
        path: '/iclock/cdata?SN=KVP_NEW_2027&table=ATTLOG',
        body: '1001\t2026-11-29 09:30:00\t0\t15\t0\t0\n',
        headers: authHeaders,
      });
      assert.strictEqual(suspendedPush.status, 200);
      const suspendedAtt = await Attendance.findOne({
        deviceId: replacedNewDeviceId,
        checkInTime: new Date('2026-11-29T09:30:00+05:30'),
      }).lean();
      assert.strictEqual(suspendedAtt.accessDecision, 'DENIED');
      assert.notStrictEqual(suspendedAtt.attendanceStatus, 'UNMAPPED_USER');
      assert.notStrictEqual(suspendedAtt.accessDenialReason, 'UNMAPPED_USER');

      // Simulate missing BiometricUserMapping while BiometricEnrollment remains ENROLLED + GRANTED
      await BiometricUserMapping.deleteMany({ clientProfileId: kvpClient._id });

      // Reactivate client -> syncBiometricAccessForClient restores mapping & ALLOWED state
      kvpClient.status = 'ACTIVE';
      await kvpClient.save();
      await syncBiometricAccessForClient(kvpClient, { actorUserId: adminUser._id });

      const restoredMapping = await BiometricUserMapping.findOne({
        deviceId: replacedNewDeviceId,
        biometricUserId: '1001',
        status: 'ACTIVE',
      }).lean();
      assert.ok(restoredMapping, 'Expected BiometricUserMapping to be restored on reactivation');

      // Also verify processAttendanceEvent self-heals if mapping is missing while enrollment is ENROLLED
      await BiometricUserMapping.deleteMany({ clientProfileId: kvpClient._id });
      const selfHealPush = await httpReq(server, {
        method: 'POST',
        path: '/iclock/cdata?SN=KVP_NEW_2027&table=ATTLOG',
        body: '1001\t2026-11-29 09:35:00\t0\t15\t0\t0\n',
        headers: authHeaders,
      });
      assert.strictEqual(selfHealPush.status, 200);
      const healedAtt = await Attendance.findOne({
        deviceId: replacedNewDeviceId,
        checkInTime: new Date('2026-11-29T09:35:00+05:30'),
      }).lean();
      assert.strictEqual(healedAtt.accessDecision, 'ALLOWED');
      assert.strictEqual(healedAtt.attendanceStatus, 'SUCCESS');
    });

    await check('11. Explicit unmapBiometricUser updates BiometricEnrollment so genuine unmapped user stays UNMAPPED_USER', async () => {
      const mappingToUnmap = await BiometricUserMapping.findOne({
        deviceId: replacedNewDeviceId,
        biometricUserId: '1001',
      }).lean();
      assert.ok(mappingToUnmap);
      await biometricDeviceService.unmapBiometricUser(mappingToUnmap._id, adminUser);

      const enrAfterUnmap = await BiometricEnrollment.findOne({
        clientProfileId: kvpClient._id,
        branchId: kvpBranch._id,
      }).lean();
      assert.strictEqual(enrAfterUnmap.status, 'NOT_STARTED');
      assert.strictEqual(enrAfterUnmap.biometricUserId, '');

      const unmappedPush = await httpReq(server, {
        method: 'POST',
        path: '/iclock/cdata?SN=KVP_NEW_2027&table=ATTLOG',
        body: '1001\t2026-11-29 09:40:00\t0\t15\t0\t0\n',
        headers: authHeaders,
      });
      assert.strictEqual(unmappedPush.status, 200);
      const unmappedAtt = await Attendance.findOne({
        deviceId: replacedNewDeviceId,
        checkInTime: new Date('2026-11-29T09:40:00+05:30'),
      }).lean();
      assert.strictEqual(unmappedAtt.attendanceStatus, 'UNMAPPED_USER');
      assert.strictEqual(unmappedAtt.accessDenialReason, 'UNMAPPED_USER');
    });

    console.log(`\nALL ${passed} TESTS PASSED!`);
  } finally {
    process.env.ADMS_SHARED_SECRET = prevSecret;
    process.env.ADMS_REQUIRE_SECRET = prevReqSecret;
    await server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
})().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
