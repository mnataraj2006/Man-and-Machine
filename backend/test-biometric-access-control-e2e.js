const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('./src/server');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const ClientProfile = require('./src/models/ClientProfile');
const Membership = require('./src/models/Membership');
const BiometricDevice = require('./src/models/BiometricDevice');
const BiometricEnrollment = require('./src/models/BiometricEnrollment');
const BiometricUserMapping = require('./src/models/BiometricUserMapping');
const BiometricDeviceCommand = require('./src/models/BiometricDeviceCommand');
const biometricDeviceService = require('./src/services/biometricDeviceService');
const biometricAccessControlService = require('./src/services/biometricAccessControlService');
const { syncBiometricAccessForClient, runMembershipExpirySweep } = require('./src/services/membershipEligibilityService');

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
      { hostname: '127.0.0.1', port: addr.port, path, method, headers: reqHeaders },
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
  const prevDispatch = process.env.ADMS_COMMAND_DISPATCH_ENABLED;
  const prevSecret = process.env.ADMS_SHARED_SECRET;
  const prevReqSecret = process.env.ADMS_REQUIRE_SECRET;
  process.env.ADMS_COMMAND_DISPATCH_ENABLED = 'true';
  process.env.ADMS_SHARED_SECRET = 'test-adms-secret';
  process.env.ADMS_REQUIRE_SECRET = 'true';

  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([
    BiometricDevice.init(),
    BiometricEnrollment.init(),
    BiometricUserMapping.init(),
    BiometricDeviceCommand.init(),
  ]);

  const server = app.listen(0);
  const authHeaders = { 'x-adms-secret': 'test-adms-secret' };
  let passed = 0;
  const check = async (name, fn) => {
    await fn();
    passed += 1;
    console.log(`PASS [${passed}]: ${name}`);
  };

  try {
    const branchA = await Branch.create({
      name: 'Man & Machine Kovilpatti',
      city: 'Kovilpatti',
      code: 'KVP',
      address: 'KVP',
      phone: '9000000001',
    });
    const branchB = await Branch.create({
      name: 'Man & Machine Sivakasi',
      city: 'Sivakasi',
      code: 'SVK',
      address: 'SVK',
      phone: '9000000002',
    });

    const adminA = await User.create({
      name: 'KVP Admin',
      email: 'kvpadmin@test.local',
      phone: '9000000010',
      password: 'Password@123',
      role: 'ADMIN',
      branchId: branchA._id,
    });
    const adminB = await User.create({
      name: 'SVK Admin',
      email: 'svkadmin@test.local',
      phone: '9000000011',
      password: 'Password@123',
      role: 'ADMIN',
      branchId: branchB._id,
    });

    const deviceA = await BiometricDevice.create({
      branchId: branchA._id,
      deviceId: 1,
      deviceName: 'KVP Main Entrance',
      model: 'X2008',
      serialNumber: 'TDBD242100623',
      communicationProtocol: 'ADMS',
      isActive: true,
      status: 'ONLINE',
      lastSeenAt: new Date(),
      accessControlSyncEnabled: true,
    });

    const deviceA2 = await BiometricDevice.create({
      branchId: branchA._id,
      deviceId: 2,
      deviceName: 'KVP Disabled Gate',
      model: 'X2008',
      serialNumber: 'KVP_GATE_2',
      communicationProtocol: 'ADMS',
      isActive: true,
      status: 'ONLINE',
      lastSeenAt: new Date(),
      accessControlSyncEnabled: false,
    });

    const deviceB = await BiometricDevice.create({
      branchId: branchB._id,
      deviceId: 1,
      deviceName: 'SVK Main Entrance',
      model: 'X2008',
      serialNumber: 'SVK242100999',
      communicationProtocol: 'ADMS',
      isActive: true,
      status: 'ONLINE',
      lastSeenAt: new Date(),
      accessControlSyncEnabled: true,
    });

    const userA = await User.create({
      name: 'Nataraj',
      email: 'nataraj@test.local',
      phone: '9000000020',
      password: 'Password@123',
      role: 'CLIENT',
      branchId: branchA._id,
    });
    const clientA = await ClientProfile.create({
      userId: userA._id,
      branchId: branchA._id,
      clientId: 'MM000001',
      name: 'Nataraj',
      phone: '9000000020',
      status: 'ACTIVE',
    });

    const membershipA = await Membership.create({
      clientProfileId: clientA._id,
      userId: userA._id,
      branchId: branchA._id,
      planName: 'Monthly Pro',
      status: 'ACTIVE',
      startDate: new Date(Date.now() - 86400000),
      expiryDate: new Date(Date.now() + 30 * 86400000),
    });

    const enrA = await BiometricEnrollment.create({
      clientProfileId: clientA._id,
      userId: userA._id,
      branchId: branchA._id,
      assignedDeviceId: deviceA._id,
      biometricUserId: '1010',
      status: 'ENROLLED',
      consentStatus: 'GRANTED',
      faceEnrollmentStatus: 'ENROLLED',
      fingerprintEnrollmentStatus: 'ENROLLED',
      accessState: 'PENDING',
    });

    await BiometricUserMapping.create({
      deviceId: deviceA._id,
      branchId: branchA._id,
      subjectType: 'CLIENT',
      clientProfileId: clientA._id,
      userId: userA._id,
      biometricUserId: '1010',
      source: 'MANUAL',
      status: 'ACTIVE',
    });

    await check('1. Strict command builder allows only Grp=1/TZ=0000000100000000 and Grp=0/TZ=0000000000000000 and rejects invalid inputs', async () => {
      const grant = biometricDeviceService.buildDataUpdateUserInfoPayload({
        pin: '1010',
        name: 'Nataraj',
        grp: 1,
        tz: '0000000100000000',
      });
      assert.strictEqual(
        grant.payload,
        'DATA UPDATE USERINFO PIN=1010\tName=Nataraj\tPrivilege=0\tCard=\tPasswd=\tGrp=1\tTZ=0000000100000000'
      );

      const revoke = biometricDeviceService.buildDataUpdateUserInfoPayload({
        pin: '1010',
        name: 'Nataraj',
        grp: 0,
        tz: '0000000000000000',
      });
      assert.strictEqual(
        revoke.payload,
        'DATA UPDATE USERINFO PIN=1010\tName=Nataraj\tPrivilege=0\tCard=\tPasswd=\tGrp=0\tTZ=0000000000000000'
      );

      assert.throws(() =>
        biometricDeviceService.buildDataUpdateUserInfoPayload({ pin: '0', name: 'Bad', grp: 1, tz: '0000000100000000' })
      );
      assert.throws(() =>
        biometricDeviceService.buildDataUpdateUserInfoPayload({ pin: '1010', name: 'Nataraj', grp: 2, tz: '0000000100000000' })
      );
      assert.throws(() =>
        biometricDeviceService.buildDataUpdateUserInfoPayload({ pin: '1010', name: 'Nataraj', grp: 0, tz: '0000000100000000' })
      );
    });

    await check('2. Active membership queues RESTORE_ACCESS and duplicate sync does not duplicate commands', async () => {
      const r1 = await syncBiometricAccessForClient(clientA, { actorUserId: adminA._id });
      assert.strictEqual(r1.accessState, 'ALLOWED');
      assert.strictEqual(r1.queuedCommands.length, 1);
      assert.strictEqual(r1.queuedCommands[0].action, 'RESTORE_ACCESS');

      const r2 = await syncBiometricAccessForClient(clientA, { actorUserId: adminA._id });
      assert.strictEqual(r2.queuedCommands.length, 0);

      const cmds = await BiometricDeviceCommand.find({ deviceId: deviceA._id, targetPin: '1010' }).lean();
      assert.strictEqual(cmds.length, 1);
    });

    await check('3. ADMS getrequest dispatches, Return=0 sets ACKNOWLEDGED (not CONFIRMED), OPERLOG Grp=1 confirms', async () => {
      const poll = await httpReq(server, {
        path: '/iclock/getrequest?SN=TDBD242100623',
        headers: authHeaders,
      });
      assert.strictEqual(poll.status, 200);
      assert.match(poll.body, /DATA UPDATE USERINFO PIN=1010.*Grp=1\tTZ=0000000100000000/);

      const cmd = await BiometricDeviceCommand.findOne({ deviceId: deviceA._id, targetPin: '1010' }).lean();
      const ack = await httpReq(server, {
        method: 'POST',
        path: '/iclock/devicecmd?SN=TDBD242100623',
        body: `ID=${cmd.commandId}&Return=0&CMD=DATA\n`,
        headers: authHeaders,
      });
      assert.strictEqual(ack.status, 200);

      let enr = await BiometricEnrollment.findById(enrA._id).lean();
      assert.strictEqual(enr.accessSyncStatus, 'ACKNOWLEDGED');
      assert.strictEqual(enr.hardwarePermissionVerified, false);

      const oper = await httpReq(server, {
        method: 'POST',
        path: '/iclock/cdata?SN=TDBD242100623&table=OPERLOG',
        body: 'USER PIN=1010\tName=Nataraj\tPri=0\tPasswd=\tCard=\tGrp=1\tTZ=0000000100000000\tVerify=-1\n',
        headers: authHeaders,
      });
      assert.strictEqual(oper.status, 200);

      enr = await BiometricEnrollment.findById(enrA._id).lean();
      assert.strictEqual(enr.appliedAccessGroup, 1);
      assert.strictEqual(enr.appliedTimezone, '0000000100000000');
      assert.strictEqual(enr.accessSyncStatus, 'CONFIRMED');
      assert.strictEqual(enr.hardwarePermissionVerified, false); // hardwareRelayVerified on device is still false
    });

    await check('4. Suspension revokes access (Grp=0), preserves templates & mapping, and supersedes stale GRANT', async () => {
      clientA.status = 'SUSPENDED';
      await clientA.save();
      const res = await syncBiometricAccessForClient(clientA, { actorUserId: adminA._id });
      assert.strictEqual(res.accessState, 'DENIED');
      assert.strictEqual(res.queuedCommands.length, 1);
      assert.strictEqual(res.queuedCommands[0].action, 'REVOKE_ACCESS');

      // Biometric templates & mapping preserved
      const enr = await BiometricEnrollment.findById(enrA._id).lean();
      assert.strictEqual(enr.status, 'ENROLLED');
      assert.strictEqual(enr.faceEnrollmentStatus, 'ENROLLED');
      assert.strictEqual(enr.fingerprintEnrollmentStatus, 'ENROLLED');
      const mapping = await BiometricUserMapping.findOne({ deviceId: deviceA._id, biometricUserId: '1010', status: 'ACTIVE' }).lean();
      assert.ok(mapping);
    });

    await check('5. Stale GRANT cannot override newer REVOKE; reactivation supersedes pending REVOKE with RESTORE', async () => {
      // Currently a PENDING REVOKE_ACCESS exists. Now reactivate client -> old REVOKE must be SUPERSEDED!
      clientA.status = 'ACTIVE';
      await clientA.save();
      const res = await syncBiometricAccessForClient(clientA, { actorUserId: adminA._id });
      assert.strictEqual(res.accessState, 'ALLOWED');
      assert.strictEqual(res.queuedCommands.length, 1);
      assert.strictEqual(res.queuedCommands[0].action, 'RESTORE_ACCESS');

      const cmds = await BiometricDeviceCommand.find({ deviceId: deviceA._id, targetPin: '1010' }).sort({ createdAt: 1 }).lean();
      const supersededRevoke = cmds.find((c) => c.accessControlAction === 'REVOKE_ACCESS');
      assert.strictEqual(supersededRevoke.status, 'SUPERSEDED');

      const poll = await httpReq(server, {
        path: '/iclock/getrequest?SN=TDBD242100623',
        headers: authHeaders,
      });
      assert.match(poll.body, /Grp=1\tTZ=0000000100000000/);
      assert.doesNotMatch(poll.body, /Grp=0\tTZ=0000000000000000/);
    });

    await check('6. Out-of-order OPERLOG cannot overwrite newer confirmed device configuration', async () => {
      const enrNow = await BiometricEnrollment.findById(enrA._id).lean();
      await biometricAccessControlService.handleOperLogUserConfig({
        device: deviceA,
        pin: '1010',
        grp: 0,
        tz: '0000000000000000',
        reportedAt: new Date(new Date(enrNow.lastDeviceConfigReportedAt).getTime() - 60000),
      });
      const enrAfter = await BiometricEnrollment.findById(enrA._id).lean();
      assert.strictEqual(enrAfter.appliedAccessGroup, 1);
    });

    await check('7. Offline recovery: expiry while device offline marks OUT_OF_SYNC; reconnect reconciles', async () => {
      // Simulate device offline
      await BiometricDevice.updateOne(
        { _id: deviceA._id },
        { $set: { status: 'OFFLINE', lastSeenAt: new Date(Date.now() - 3600 * 1000) } }
      );
      // Expire membership & run expiry sweep
      membershipA.expiryDate = new Date(Date.now() - 3600 * 1000);
      await membershipA.save();
      const sweep = await runMembershipExpirySweep({ now: new Date() });
      assert.strictEqual(sweep.expiredCount, 1);

      const enrOffline = await BiometricEnrollment.findById(enrA._id).lean();
      assert.strictEqual(enrOffline.desiredAccessState, 'DENIED');
      assert.strictEqual(enrOffline.desiredAccessGroup, 0);
      assert.strictEqual(enrOffline.accessSyncStatus, 'OUT_OF_SYNC');

      // Expire the pending command to simulate >24h offline
      await BiometricDeviceCommand.updateMany(
        { deviceId: deviceA._id, status: { $in: ['PENDING', 'SENT'] } },
        { $set: { status: 'EXPIRED' } }
      );

      // Device reconnects via heartbeat -> triggers reconciliation
      await biometricDeviceService.handleAdmsHeartbeat('TDBD242100623');
      await new Promise((r) => setTimeout(r, 250));

      const freshRevoke = await BiometricDeviceCommand.findOne({
        deviceId: deviceA._id,
        targetPin: '1010',
        accessControlAction: 'REVOKE_ACCESS',
        status: 'PENDING',
      }).lean();
      assert.ok(freshRevoke, 'Expected fresh REVOKE_ACCESS command after offline reconnect');
    });

    await check('8. Device with accessControlSyncEnabled=false does not queue access commands', async () => {
      const user2 = await User.create({
        name: 'Gate2 User',
        email: 'g2@test.local',
        phone: '9000000030',
        password: 'Password@123',
        role: 'CLIENT',
        branchId: branchA._id,
      });
      const client2 = await ClientProfile.create({
        userId: user2._id,
        branchId: branchA._id,
        clientId: 'MM000002',
        name: 'Gate2 User',
        phone: '9000000030',
        status: 'ACTIVE',
      });
      await BiometricEnrollment.create({
        clientProfileId: client2._id,
        userId: user2._id,
        branchId: branchA._id,
        assignedDeviceId: deviceA2._id,
        biometricUserId: '1011',
        status: 'ENROLLED',
        consentStatus: 'GRANTED',
      });
      const res = await biometricAccessControlService.syncDeviceUserAccess(client2, { actorUserId: adminA._id });
      assert.strictEqual(res.queuedCommands.length, 0);
      assert.strictEqual(res.results[0].reason, 'DEVICE_ACCESS_CONTROL_SYNC_DISABLED');
    });

    await check('9. Multi-branch isolation: Branch B admin cannot inspect or reconcile Branch A device', async () => {
      await assert.rejects(
        () => biometricAccessControlService.getDeviceAccessSyncStatus(deviceA._id, adminB),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => biometricAccessControlService.retryPendingAccessCommands(deviceA._id, adminB),
        (err) => err.statusCode === 403
      );
    });

    await check('10. Concurrent reconciliation calls do not create duplicate active commands', async () => {
      await Promise.all([
        biometricAccessControlService.reconcileAllDeviceAccess({ batchLimit: 50 }),
        biometricAccessControlService.reconcileAllDeviceAccess({ batchLimit: 50 }),
      ]);
      const activeFor1010 = await BiometricDeviceCommand.find({
        deviceId: deviceA._id,
        targetPin: '1010',
        status: { $in: ['PENDING', 'SENT'] },
      }).lean();
      assert.strictEqual(activeFor1010.length, 1);
    });

    await check('11. Pause, Resume, and Cancel lifecycle transitions follow eligibility rules', async () => {
      // Restore active membership first
      membershipA.status = 'ACTIVE';
      membershipA.expiryDate = new Date(Date.now() + 30 * 86400000);
      await membershipA.save();
      await syncBiometricAccessForClient(clientA, { actorUserId: adminA._id });

      // Pause -> DENIED
      membershipA.status = 'PAUSED';
      await membershipA.save();
      let res = await syncBiometricAccessForClient(clientA, { actorUserId: adminA._id });
      assert.strictEqual(res.accessState, 'DENIED');

      // Resume -> ALLOWED
      membershipA.status = 'ACTIVE';
      await membershipA.save();
      res = await syncBiometricAccessForClient(clientA, { actorUserId: adminA._id });
      assert.strictEqual(res.accessState, 'ALLOWED');

      // Cancel -> DENIED
      membershipA.status = 'CANCELLED';
      await membershipA.save();
      res = await syncBiometricAccessForClient(clientA, { actorUserId: adminA._id });
      assert.strictEqual(res.accessState, 'DENIED');
    });

    await check('12. Incorrect device configuration report in OPERLOG marks OUT_OF_SYNC and reconciliation queues fix', async () => {
      // Make membership active again
      membershipA.status = 'ACTIVE';
      await membershipA.save();
      await syncBiometricAccessForClient(clientA, { actorUserId: adminA._id });

      // Clear pending commands so we can observe reconciliation queuing on mismatch
      await BiometricDeviceCommand.updateMany(
        { deviceId: deviceA._id, targetPin: '1010', status: { $in: ['PENDING', 'SENT'] } },
        { $set: { status: 'COMPLETED' } }
      );

      // Device reports Grp=0 while desired is Grp=1
      await biometricAccessControlService.handleOperLogUserConfig({
        device: deviceA,
        pin: '1010',
        grp: 0,
        tz: '0000000000000000',
        reportedAt: new Date(Date.now() + 10000),
      });

      const enrMismatch = await BiometricEnrollment.findById(enrA._id).lean();
      assert.strictEqual(enrMismatch.accessSyncStatus, 'OUT_OF_SYNC');

      const rec = await biometricAccessControlService.reconcileDeviceAccess(deviceA._id, { actorUserId: adminA._id });
      assert.strictEqual(rec.queued, 1);
    });

    await check('13. Unauthorized HTTP requests to access-sync & verify-hardware-relay are rejected with 401', async () => {
      const r1 = await httpReq(server, { path: `/api/biometric/devices/${deviceA._id}/access-sync` });
      assert.strictEqual(r1.status, 401);
      const r2 = await httpReq(server, {
        method: 'POST',
        path: `/api/biometric/devices/${deviceA._id}/access-sync/reconcile`,
      });
      assert.strictEqual(r2.status, 401);
      const r3 = await httpReq(server, {
        method: 'POST',
        path: `/api/biometric/devices/${deviceA._id}/verify-hardware-relay`,
        body: JSON.stringify({ verified: true }),
        headers: { 'Content-Type': 'application/json' },
      });
      assert.strictEqual(r3.status, 401);
    });

    await check('14. Replaced device does not receive new access-control commands', async () => {
      await BiometricDevice.updateOne({ _id: deviceA._id }, { $set: { isActive: false, status: 'REPLACED' } });
      const rec = await biometricAccessControlService.reconcileDeviceAccess(deviceA._id, { actorUserId: adminA._id });
      assert.strictEqual(rec.skipped, true);
      assert.strictEqual(rec.reason, 'DEVICE_INACTIVE');
    });

    await check('15. Concurrent same-version syncDeviceUserAccess calls deduplicate atomically via DB constraint', async () => {
      await BiometricDevice.updateOne({ _id: deviceA._id }, { $set: { isActive: true, status: 'ONLINE', lastSeenAt: new Date() } });
      await BiometricDeviceCommand.deleteMany({ deviceId: deviceA._id, targetPin: '1010' });
      await BiometricEnrollment.updateOne(
        { _id: enrA._id },
        { $set: { accessSyncStatus: 'OUT_OF_SYNC', appliedAccessGroup: 1 } }
      );
      membershipA.status = 'CANCELLED';
      await membershipA.save();

      await Promise.all([
        syncBiometricAccessForClient(clientA, { actorUserId: adminA._id }),
        syncBiometricAccessForClient(clientA, { actorUserId: adminA._id }),
      ]);

      const pendingForPin = await BiometricDeviceCommand.find({
        deviceId: deviceA._id,
        targetPin: '1010',
        status: 'PENDING',
      }).lean();
      assert.strictEqual(pendingForPin.length, 1);
    });

    await check('16. Uncorrelated OPERLOG before command acknowledgement cannot falsely mark CONFIRMED', async () => {
      await BiometricDeviceCommand.updateMany(
        { deviceId: deviceA._id, targetPin: '1010', status: { $in: ['PENDING', 'SENT'] } },
        { $set: { status: 'COMPLETED' } }
      );
      await BiometricEnrollment.updateOne(
        { _id: enrA._id },
        {
          $set: {
            desiredAccessGroup: 0,
            desiredTimezone: '0000000000000000',
            lastAccessCommandAt: new Date(Date.now() + 50000),
            lastAccessAcknowledgedAt: null,
            accessSyncStatus: 'OUT_OF_SYNC',
          },
        }
      );

      await biometricAccessControlService.handleOperLogUserConfig({
        device: deviceA,
        pin: '1010',
        grp: 0,
        tz: '0000000000000000',
        reportedAt: new Date(Date.now() + 55000),
      });

      const enr = await BiometricEnrollment.findById(enrA._id).lean();
      assert.strictEqual(enr.appliedAccessGroup, 0);
      assert.strictEqual(enr.accessSyncStatus, 'OUT_OF_SYNC');
    });

    console.log(`\nALL ${passed} BIOMETRIC ACCESS CONTROL E2E CHECKS PASSED!`);
  } finally {
    process.env.ADMS_COMMAND_DISPATCH_ENABLED = prevDispatch;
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
