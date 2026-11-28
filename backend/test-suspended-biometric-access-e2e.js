const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { io: ioClient } = require('../frontend/node_modules/socket.io-client');

const app = require('./src/server');
const { initSocketServer, closeSocketServer } = require('./src/services/socketService');
const User = require('./src/models/User');
const Branch = require('./src/models/Branch');
const ClientProfile = require('./src/models/ClientProfile');
const Membership = require('./src/models/Membership');
const BiometricDevice = require('./src/models/BiometricDevice');
const BiometricEnrollment = require('./src/models/BiometricEnrollment');
const BiometricUserMapping = require('./src/models/BiometricUserMapping');
const Attendance = require('./src/models/Attendance');
const AttendanceNotification = require('./src/models/AttendanceNotification');
const biometricEnrollmentService = require('./src/services/biometricEnrollmentService');
const generateToken = require('./src/utils/generateToken');

const req = (server, method, urlPath, body = null, token = null, isText = false) =>
  new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body ? (isText ? String(body) : JSON.stringify(body)) : null;
    const headers = {};
    if (payload) {
      headers['Content-Type'] = isText ? 'text/plain' : 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (token) headers.Authorization = `Bearer ${token}`;

    const r = http.request({ hostname: '127.0.0.1', port: addr.port, path: urlPath, method, headers }, (res) => {
      let raw = '';
      res.on('data', (c) => (raw += c));
      res.on('end', () => {
        let data = raw;
        if (!isText) {
          try {
            data = JSON.parse(raw);
          } catch {
            // keep raw
          }
        }
        resolve({ status: res.statusCode, data });
      });
    });
    r.on('error', reject);
    if (payload) r.write(payload);
    r.end();
  });

(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-suspended-secret';
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const server = http.createServer(app);
  initSocketServer(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  let passed = 0;
  const check = (name, fn) =>
    Promise.resolve()
      .then(fn)
      .then(() => {
        passed += 1;
        console.log(`PASS [${passed}]: ${name}`);
      });

  let socketA = null;
  try {
    const branchA = await Branch.create({ name: 'Kovilpatti', city: 'Kovilpatti', code: 'KVP', address: 'KVP', phone: '9000000010', isActive: true });
    const branchB = await Branch.create({ name: 'Karur', city: 'Karur', code: 'KRR', address: 'KRR', phone: '9000000011', isActive: true });

    const adminA = await User.create({ name: 'KVP Admin', email: 'kvp@test.local', phone: '9000000020', password: 'Password123!', role: 'ADMIN', branchId: branchA._id, status: 'ACTIVE' });
    const adminB = await User.create({ name: 'KRR Admin', email: 'krr@test.local', phone: '9000000021', password: 'Password123!', role: 'ADMIN', branchId: branchB._id, status: 'ACTIVE' });
    const clientUser = await User.create({ name: 'Nataraj', email: 'nataraj@test.local', phone: '9000000022', password: 'Password123!', role: 'CLIENT', branchId: branchA._id, status: 'ACTIVE' });

    const tokenA = generateToken(adminA._id, 0);
    const tokenB = generateToken(adminB._id, 0);

    const deviceA = await BiometricDevice.create({
      deviceId: 1,
      deviceName: 'KVP Main Entrance',
      model: 'X2008',
      serialNumber: 'TDBD242100623',
      branchId: branchA._id,
      isActive: true,
      status: 'ONLINE',
      supportsRemoteEnrollment: true,
    });

    const profile = await ClientProfile.create({
      clientId: 'MM000001',
      userId: clientUser._id,
      name: 'Nataraj',
      phone: '9876543210',
      branchId: branchA._id,
      registrationSource: 'SELF_REGISTERED',
      status: 'ACTIVE',
    });

    await Membership.create({
      clientProfileId: profile._id,
      userId: clientUser._id,
      branchId: branchA._id,
      planName: 'Monthly Pro',
      status: 'ACTIVE',
      startDate: new Date(Date.now() - 86400000),
      expiryDate: new Date(Date.now() + 30 * 86400000),
    });

    const initRes = await biometricEnrollmentService.autoInitiateBiometricEnrollment({
      clientProfileId: profile._id,
      userId: clientUser._id,
      branchId: branchA._id,
      consentAgreed: true,
      source: 'WEB',
    });
    assert.strictEqual(initRes.initiated, true);
    const pin = initRes.enrollment.biometricUserId;
    await BiometricEnrollment.updateOne(
      { _id: initRes.enrollment._id },
      { $set: { status: 'ENROLLED', faceEnrollmentStatus: 'ENROLLED' } }
    );

    socketA = ioClient(baseUrl, { auth: { token: tokenA }, transports: ['websocket'] });
    await new Promise((resolve, reject) => {
      socketA.on('connect', resolve);
      socketA.on('connect_error', reject);
    });
    const receivedNotifications = [];
    socketA.on('attendance:client', (payload) => receivedNotifications.push(payload));

    await check('1. Active client scans face -> identity resolves and access is allowed', async () => {
      const res = await req(server, 'POST', `/iclock/cdata?SN=${deviceA.serialNumber}&table=ATTLOG`, `${pin}\t2026-11-29 08:00:00\t0\t15\t0\t0`, null, true);
      assert.strictEqual(res.status, 200);
      const att = await Attendance.findOne({ clientProfileId: profile._id }).sort({ createdAt: -1 }).lean();
      assert(att);
      assert.strictEqual(att.subjectType, 'CLIENT');
      assert.strictEqual(att.accessDecision, 'ALLOWED');
      assert.strictEqual(att.attendanceStatus, 'SUCCESS');
    });

    await check('7. Branch isolation: cross-branch admin cannot suspend client', async () => {
      const res = await req(server, 'PUT', `/api/admin/clients/${clientUser._id}/status`, { status: 'SUSPENDED' }, tokenB);
      assert.strictEqual(res.status, 403);
    });

    await check('4 & 6. Suspension immediately updates BiometricEnrollment.accessState=DENIED and preserves PIN, face template, and mapping', async () => {
      const res = await req(server, 'PUT', `/api/admin/clients/${clientUser._id}/status`, { status: 'SUSPENDED' }, tokenA);
      assert.strictEqual(res.status, 200);

      const updatedUser = await User.findById(clientUser._id).lean();
      const updatedProfile = await ClientProfile.findById(profile._id).lean();
      const updatedEnroll = await BiometricEnrollment.findById(initRes.enrollment._id).lean();
      const mapping = await BiometricUserMapping.findOne({ clientProfileId: profile._id, deviceId: deviceA._id }).lean();

      assert.strictEqual(updatedUser.status, 'SUSPENDED');
      assert.strictEqual(updatedProfile.status, 'SUSPENDED');
      assert.strictEqual(updatedEnroll.accessState, 'DENIED');
      assert.strictEqual(updatedEnroll.accessDenialReason, 'MEMBERSHIP_SUSPENDED');
      assert.strictEqual(updatedEnroll.biometricUserId, pin);
      assert.strictEqual(updatedEnroll.faceEnrollmentStatus, 'ENROLLED');
      assert(mapping && mapping.status === 'ACTIVE');
      assert(updatedEnroll.history.some((h) => h.action === 'BIOMETRIC_ACCESS_SUSPENDED'));
    });

    await check('2, 3, 8 & 9. Suspended client scans face -> resolves client (not Unmapped), DENIED/FLAGGED_SUSPENDED, no duplicates, realtime denied notification', async () => {
      const beforeCount = receivedNotifications.length;
      const res1 = await req(server, 'POST', `/iclock/cdata?SN=${deviceA.serialNumber}&table=ATTLOG`, `${pin}\t2026-11-29 08:05:00\t0\t15\t0\t0`, null, true);
      assert.strictEqual(res1.status, 200);
      const resDup = await req(server, 'POST', `/iclock/cdata?SN=${deviceA.serialNumber}&table=ATTLOG`, `${pin}\t2026-11-29 08:05:00\t0\t15\t0\t0`, null, true);
      assert.strictEqual(resDup.status, 200);

      const atts = await Attendance.find({ clientProfileId: profile._id, checkInTime: new Date('2026-11-29T08:05:00+05:30') }).lean();
      assert.strictEqual(atts.length, 1);
      const att = atts[0];
      assert.strictEqual(att.subjectType, 'CLIENT');
      assert.strictEqual(String(att.clientProfileId), String(profile._id));
      assert.strictEqual(att.faceAuthStatus, 'SUCCESS');
      assert.strictEqual(att.accessDecision, 'DENIED');
      assert.strictEqual(att.accessDenialReason, 'MEMBERSHIP_SUSPENDED');
      assert.strictEqual(att.attendanceStatus, 'FLAGGED_SUSPENDED');

      const bioAttRes = await req(server, 'GET', `/api/biometric/attendance?date=2026-11-29`, null, tokenA);
      assert.strictEqual(bioAttRes.status, 200);
      const suspendedRow = bioAttRes.data.records.find((r) => String(r.id) === String(att._id));
      assert(suspendedRow);
      assert.strictEqual(suspendedRow.memberName, 'Nataraj');
      assert.notStrictEqual(suspendedRow.memberName, 'Unmapped Biometric User');
      assert.strictEqual(suspendedRow.accessDecision, 'DENIED');
      assert.strictEqual(suspendedRow.accessDenialReason, 'MEMBERSHIP_SUSPENDED');

      await new Promise((r) => setTimeout(r, 150));
      assert(receivedNotifications.length > beforeCount, 'Expected realtime notification for denied client');
      const notif = receivedNotifications[receivedNotifications.length - 1];
      assert.strictEqual(notif.title, 'Client Access Alert');
      assert(/access denied/i.test(notif.message));
      assert(/MEMBERSHIP_SUSPENDED/i.test(notif.message));

      const notifDoc = await AttendanceNotification.findOne({ attendanceId: att._id }).lean();
      assert(notifDoc);
    });

    await check('5. Reactivating client restores eligibility and allows subsequent biometric access', async () => {
      const reactivateRes = await req(server, 'PUT', `/api/admin/clients/${clientUser._id}/status`, { status: 'ACTIVE' }, tokenA);
      assert.strictEqual(reactivateRes.status, 200);

      const updatedEnroll = await BiometricEnrollment.findById(initRes.enrollment._id).lean();
      assert.strictEqual(updatedEnroll.accessState, 'ALLOWED');
      assert.strictEqual(updatedEnroll.accessDenialReason, '');

      const punchRes = await req(server, 'POST', `/iclock/cdata?SN=${deviceA.serialNumber}&table=ATTLOG`, `${pin}\t2026-11-29 08:10:00\t0\t15\t0\t0`, null, true);
      assert.strictEqual(punchRes.status, 200);
      const att = await Attendance.findOne({ clientProfileId: profile._id, checkInTime: new Date('2026-11-29T08:10:00+05:30') }).lean();
      assert(att);
      assert.strictEqual(att.accessDecision, 'ALLOWED');
      assert.strictEqual(att.attendanceStatus, 'SUCCESS');
    });

    await check('10. Unknown Bio ID remains genuinely unmapped', async () => {
      const res = await req(server, 'POST', `/iclock/cdata?SN=${deviceA.serialNumber}&table=ATTLOG`, `9999\t2026-11-29 08:15:00\t0\t15\t0\t0`, null, true);
      assert.strictEqual(res.status, 200);
      const att = await Attendance.findOne({ biometricUserId: '9999' }).lean();
      assert(att);
      assert.strictEqual(att.subjectType, 'UNKNOWN');
      assert.strictEqual(att.attendanceStatus, 'UNMAPPED_USER');
      assert.strictEqual(att.accessDecision, 'DENIED');
      assert.strictEqual(att.accessDenialReason, 'UNMAPPED_USER');
    });

    console.log(`\nALL ${passed} SUSPENDED BIOMETRIC ACCESS E2E CHECKS PASSED!`);
  } finally {
    if (socketA) socketA.disconnect();
    await closeSocketServer?.();
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
})().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
