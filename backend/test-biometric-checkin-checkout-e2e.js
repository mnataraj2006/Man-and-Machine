const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-checkin-checkout-secret-123';
process.env.ADMS_SHARED_SECRET = process.env.ADMS_SHARED_SECRET || 'test-adms-secret-123';

const app = require('./src/server');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const ClientProfile = require('./src/models/ClientProfile');
const Membership = require('./src/models/Membership');
const BiometricDevice = require('./src/models/BiometricDevice');
const BiometricEnrollment = require('./src/models/BiometricEnrollment');
const BiometricUserMapping = require('./src/models/BiometricUserMapping');
const Attendance = require('./src/models/Attendance');
const AttendanceNotification = require('./src/models/AttendanceNotification');
const generateToken = require('./src/utils/generateToken');
const { migrateBiometricDevicePurpose } = require('./src/scripts/migrateBiometricDevicePurpose');

function httpReq(server, { method = 'GET', path, body = null, headers = {}, isText = false }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body === null ? null : isText ? String(body) : JSON.stringify(body);
    const reqHeaders = { ...headers };
    if (payload !== null) {
      reqHeaders['Content-Type'] = isText ? 'text/plain' : 'application/json';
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
  const server = app.listen(0);

  try {
    console.log('1. Seeding branches, admins, and members...');
    const [branchA, branchB] = await Branch.create([
      { name: 'Man & Machine Kovilpatti', city: 'Kovilpatti', code: 'KVP', isActive: true },
      { name: 'Man & Machine Karur', city: 'Karur', code: 'KRR', isActive: true },
    ]);

    const hqAdmin = await User.create({
      name: 'HQ Admin',
      email: 'hq@bio-test.local',
      phone: '9876543210',
      password: 'Password@123',
      role: 'ADMIN',
      branchId: null,
      status: 'ACTIVE',
    });

    const branchAAdmin = await User.create({
      name: 'KVP Admin',
      email: 'kvp@bio-test.local',
      phone: '9876543211',
      password: 'Password@123',
      role: 'ADMIN',
      branchId: branchA._id,
      status: 'ACTIVE',
    });

    const hqToken = generateToken(hqAdmin._id, 0);
    const kvpToken = generateToken(branchAAdmin._id, 0);
    const admsHeaders = { 'x-adms-secret': process.env.ADMS_SHARED_SECRET };

    console.log('2. Testing device purpose registration & uniqueness constraints...');
    const regInA = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${kvpToken}` },
      body: {
        branchId: branchA._id,
        deviceName: 'KVP Main Entrance',
        serialNumber: 'KVP_IN_001',
        deviceId: 1,
        devicePurpose: 'CHECK_IN',
      },
    });
    assert.strictEqual(regInA.status, 201);
    assert.strictEqual(regInA.data.device.devicePurpose, 'CHECK_IN');
    const devInA = regInA.data.device;

    const regOutA = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${kvpToken}` },
      body: {
        branchId: branchA._id,
        deviceName: 'KVP Exit',
        serialNumber: 'KVP_OUT_001',
        deviceId: 2,
        devicePurpose: 'CHECK_OUT',
      },
    });
    assert.strictEqual(regOutA.status, 201);
    assert.strictEqual(regOutA.data.device.devicePurpose, 'CHECK_OUT');
    const devOutA = regOutA.data.device;

    // Reject 2nd active CHECK_IN in Branch A
    const dupInA = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${kvpToken}` },
      body: {
        branchId: branchA._id,
        deviceName: 'KVP Second Entrance',
        serialNumber: 'KVP_IN_002',
        deviceId: 3,
        devicePurpose: 'CHECK_IN',
      },
    });
    assert.strictEqual(dupInA.status, 409);

    // Reject 2nd active CHECK_OUT in Branch A
    const dupOutA = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${kvpToken}` },
      body: {
        branchId: branchA._id,
        deviceName: 'KVP Second Exit',
        serialNumber: 'KVP_OUT_002',
        deviceId: 4,
        devicePurpose: 'CHECK_OUT',
      },
    });
    assert.strictEqual(dupOutA.status, 409);

    // Branch isolation: Branch A admin cannot register device in Branch B
    const crossBranchReg = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${kvpToken}` },
      body: {
        branchId: branchB._id,
        deviceName: 'KRR Exit',
        serialNumber: 'KRR_OUT_001',
        deviceId: 1,
        devicePurpose: 'CHECK_OUT',
      },
    });
    assert.strictEqual(crossBranchReg.status, 403);

    // HQ Admin can register CHECK_OUT in Branch B
    const regOutB = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${hqToken}` },
      body: {
        branchId: branchB._id,
        deviceName: 'KRR Exit',
        serialNumber: 'KRR_OUT_001',
        deviceId: 1,
        devicePurpose: 'CHECK_OUT',
      },
    });
    assert.strictEqual(regOutB.status, 201);

    console.log('3. Testing idempotent migration for legacy devices...');
    await BiometricDevice.collection.insertOne({
      deviceId: 99,
      branchId: branchB._id,
      deviceName: 'Legacy KRR Entrance',
      serialNumber: 'KRR_LEGACY_IN',
      isActive: true,
      status: 'OFFLINE',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const mig1 = await migrateBiometricDevicePurpose();
    assert.strictEqual(mig1.modifiedCount, 1);
    const mig2 = await migrateBiometricDevicePurpose();
    assert.strictEqual(mig2.modifiedCount, 0);
    const legacyDoc = await BiometricDevice.findOne({ serialNumber: 'KRR_LEGACY_IN' }).lean();
    assert.strictEqual(legacyDoc.devicePurpose, 'CHECK_IN');

    console.log('4. Setting up active member & expired member with PIN mappings...');
    const activeUser = await User.create({
      name: 'Nataraj Active',
      email: 'nataraj@bio-test.local',
      phone: '9000000001',
      password: 'Password@123',
      role: 'CLIENT',
      branchId: branchA._id,
      status: 'ACTIVE',
    });
    const activeProfile = await ClientProfile.create({
      clientId: 'MM000001',
      userId: activeUser._id,
      branchId: branchA._id,
      name: 'Nataraj Active',
      phone: '9000000001',
      status: 'ACTIVE',
    });
    await Membership.create({
      userId: activeUser._id,
      clientProfileId: activeProfile._id,
      branchId: branchA._id,
      planName: 'Annual Pro',
      status: 'ACTIVE',
      startDate: new Date(Date.now() - 10 * 86400000),
      expiryDate: new Date(Date.now() + 30 * 86400000),
    });
    await BiometricEnrollment.create({
      clientProfileId: activeProfile._id,
      userId: activeUser._id,
      branchId: branchA._id,
      assignedDeviceId: devInA._id,
      biometricUserId: '1001',
      consentStatus: 'GRANTED',
      status: 'ENROLLED',
    });
    await BiometricUserMapping.create({
      deviceId: devInA._id,
      branchId: branchA._id,
      subjectType: 'CLIENT',
      clientProfileId: activeProfile._id,
      userId: activeUser._id,
      biometricUserId: '1001',
      status: 'ACTIVE',
    });

    const expiredProfile = await ClientProfile.create({
      clientId: 'MM000002',
      branchId: branchA._id,
      name: 'Expired Member',
      phone: '9000000002',
      status: 'ACTIVE',
    });
    await BiometricEnrollment.create({
      clientProfileId: expiredProfile._id,
      branchId: branchA._id,
      assignedDeviceId: devInA._id,
      biometricUserId: '1002',
      consentStatus: 'GRANTED',
      status: 'ENROLLED',
    });
    await BiometricUserMapping.create({
      deviceId: devInA._id,
      branchId: branchA._id,
      subjectType: 'CLIENT',
      clientProfileId: expiredProfile._id,
      biometricUserId: '1002',
      status: 'ACTIVE',
    });

    console.log('5. Testing exact 5-event sequence (05:30 IN, 05:35 IN, 06:45 OUT, 07:10 IN, 08:30 OUT)...');
    // Note: intentionally send spoofed status codes (1 on CHECK_IN, 0 on CHECK_OUT) to verify devicePurpose is authoritative!
    const punches = [
      { sn: 'KVP_IN_001', line: '1001\t2026-12-02 05:30:00\t1\t15\t\t0\t0', expected: 'CHECK_IN' },
      { sn: 'KVP_IN_001', line: '1001\t2026-12-02 05:35:00\t1\t15\t\t0\t0', expected: 'CHECK_IN' },
      { sn: 'KVP_OUT_001', line: '1001\t2026-12-02 06:45:00\t0\t15\t\t0\t0', expected: 'CHECK_OUT' },
      { sn: 'KVP_IN_001', line: '1001\t2026-12-02 07:10:00\t0\t15\t\t0\t0', expected: 'CHECK_IN' },
      { sn: 'KVP_OUT_001', line: '1001\t2026-12-02 08:30:00\t0\t15\t\t0\t0', expected: 'CHECK_OUT' },
    ];

    for (const p of punches) {
      const res = await httpReq(server, {
        method: 'POST',
        path: `/iclock/cdata?SN=${p.sn}&table=ATTLOG`,
        headers: admsHeaders,
        body: p.line,
        isText: true,
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.raw.trim(), 'OK: 1');
    }

    // Duplicate ADMS retry must not create a 6th event or duplicate notification
    const retryRes = await httpReq(server, {
      method: 'POST',
      path: '/iclock/cdata?SN=KVP_OUT_001&table=ATTLOG',
      headers: admsHeaders,
      body: '1001\t2026-12-02 08:30:00\t0\t15\t\t0\t0',
      isText: true,
    });
    assert.strictEqual(retryRes.status, 200);

    const natarajEvents = await Attendance.find({ clientProfileId: activeProfile._id })
      .sort({ checkInTime: 1 })
      .lean();
    assert.strictEqual(natarajEvents.length, 5, 'All 5 scans must be stored independently');
    assert.deepStrictEqual(
      natarajEvents.map((e) => e.eventType),
      ['CHECK_IN', 'CHECK_IN', 'CHECK_OUT', 'CHECK_IN', 'CHECK_OUT']
    );

    const natarajNotifs = await AttendanceNotification.find({ clientProfileId: activeProfile._id })
      .sort({ eventTime: 1 })
      .lean();
    assert.strictEqual(natarajNotifs.length, 5, 'All 5 notifications must be generated without duplicates');
    assert.strictEqual(natarajNotifs[0].title, 'MEMBER CHECKED IN');
    assert.strictEqual(natarajNotifs[2].title, 'MEMBER CHECKED OUT');

    console.log('6. Testing Checkout-first with no Check-in & Expired Member Check-in vs Check-out...');
    // Checkout first for expired member (PIN 1002): should record CHECK_OUT without triggering entry denial/unlock
    const expOut = await httpReq(server, {
      method: 'POST',
      path: '/iclock/cdata?SN=KVP_OUT_001&table=ATTLOG',
      headers: admsHeaders,
      body: '1002\t2026-12-02 08:00:00\t0\t15\t\t0\t0',
      isText: true,
    });
    assert.strictEqual(expOut.status, 200);

    // Check-in for expired member (PIN 1002): must still enforce membership eligibility!
    const expIn = await httpReq(server, {
      method: 'POST',
      path: '/iclock/cdata?SN=KVP_IN_001&table=ATTLOG',
      headers: admsHeaders,
      body: '1002\t2026-12-02 09:00:00\t0\t15\t\t0\t0',
      isText: true,
    });
    assert.strictEqual(expIn.status, 200);

    const expEvents = await Attendance.find({ clientProfileId: expiredProfile._id })
      .sort({ checkInTime: 1 })
      .lean();
    assert.strictEqual(expEvents.length, 2);
    assert.strictEqual(expEvents[0].eventType, 'CHECK_OUT');
    assert.strictEqual(expEvents[0].accessDecision, 'N/A');
    assert.strictEqual(expEvents[1].eventType, 'CHECK_IN');
    assert.strictEqual(expEvents[1].accessDecision, 'DENIED');

    console.log('7. Testing /api/admin/attendance/events, /api/admin/attendance, and branch availability...');
    const eventsApi = await httpReq(server, {
      path: `/api/admin/attendance/events?date=2026-12-02&memberId=${activeProfile._id}`,
      headers: { Authorization: `Bearer ${kvpToken}` },
    });
    assert.strictEqual(eventsApi.status, 200);
    assert.strictEqual(eventsApi.data.events.length, 5);
    assert.strictEqual(eventsApi.data.events[0].deviceName, 'KVP Main Entrance');
    assert.strictEqual(eventsApi.data.events[2].deviceName, 'KVP Exit');

    const attOverview = await httpReq(server, {
      path: `/api/admin/attendance?date=2026-12-02&branchId=${branchA._id}`,
      headers: { Authorization: `Bearer ${kvpToken}` },
    });
    assert.strictEqual(attOverview.status, 200);
    assert.strictEqual(attOverview.data.branchDeviceAvailability[0].checkIn.configured, true);
    assert.strictEqual(attOverview.data.branchDeviceAvailability[0].checkOut.configured, true);

    const natSummary = attOverview.data.dailySummaries.find(
      (s) => String(s.subjectId) === String(activeProfile._id)
    );
    assert.ok(natSummary, 'Daily summary for Nataraj must exist');
    assert.strictEqual(natSummary.entriesCount, 3);
    assert.strictEqual(natSummary.exitsCount, 2);
    assert.strictEqual(natSummary.sessions.length, 2);

    console.log('\nALL BIOMETRIC CHECK-IN & CHECK-OUT E2E TESTS PASSED!');
  } finally {
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
})();
