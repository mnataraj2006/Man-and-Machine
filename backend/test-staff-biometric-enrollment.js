const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const ClientProfile = require('./src/models/ClientProfile');
const Employee = require('./src/models/Employee');
const TrainerProfile = require('./src/models/TrainerProfile');
const MembershipPlan = require('./src/models/MembershipPlan');
const Membership = require('./src/models/Membership');
const BiometricDevice = require('./src/models/BiometricDevice');
const BiometricEnrollment = require('./src/models/BiometricEnrollment');
const BiometricUserMapping = require('./src/models/BiometricUserMapping');
const BiometricDeviceLog = require('./src/models/BiometricDeviceLog');
const Attendance = require('./src/models/Attendance');
const biometricRoutes = require('./src/routes/biometricRoutes');
const biometricEnrollmentService = require('./src/services/biometricEnrollmentService');
const biometricDeviceService = require('./src/services/biometricDeviceService');

const makeToken = (userId) =>
  jwt.sign({ id: String(userId), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });

const requestJson = (baseUrl, method, path, { token = null, body = null } = {}) =>
  new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(
      url,
      {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, body: raw ? JSON.parse(raw) : {} });
          } catch {
            resolve({ status: res.statusCode, body: raw });
          }
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });

async function run() {
  process.env.JWT_SECRET = 'test-jwt-secret-staff-bio';
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const app = express();
  app.use(express.json());
  app.use('/api/biometric', biometricRoutes);
  app.use((err, req, res, _next) => {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const branchA = await Branch.create({ name: 'Kovilpatti', city: 'Kovilpatti', code: 'KVP', address: 'Main Rd', phone: '9000000001' });
    const branchB = await Branch.create({ name: 'Karur', city: 'Karur', code: 'KRR', address: 'West Rd', phone: '9000000002' });

    const superAdmin = await User.create({ name: 'Super Admin', email: 'superadmin@test.com', phone: '9000000010', password: 'Password@123', role: 'ADMIN', status: 'ACTIVE', branchId: null });
    const branchBAdmin = await User.create({ name: 'Karur Admin', email: 'karuradmin@test.com', phone: '9000000011', password: 'Password@123', role: 'ADMIN', status: 'ACTIVE', branchId: branchB._id });
    const trainerUser = await User.create({ name: 'Coach Vikram', email: 'vikram@test.com', phone: '9000000012', password: 'Password@123', role: 'TRAINER', status: 'ACTIVE', branchId: branchA._id });
    const clientUser = await User.create({ name: 'Client Arjun', email: 'arjun@test.com', phone: '9000000013', password: 'Password@123', role: 'CLIENT', status: 'ACTIVE', branchId: branchA._id });

    const adminToken = makeToken(superAdmin._id);
    const branchBAdminToken = makeToken(branchBAdmin._id);
    const trainerToken = makeToken(trainerUser._id);
    const clientToken = makeToken(clientUser._id);

    const device = await BiometricDevice.create({
      deviceId: 1,
      deviceName: 'Kovilpatti X2008',
      serialNumber: 'X2008TEST001',
      branchId: branchA._id,
      model: 'eSSL X2008',
      isActive: true,
      status: 'ONLINE',
    });

    const employee = await Employee.create({
      employeeId: 'EMP001',
      fullName: 'Suresh Kumar',
      phone: '9876543210',
      department: 'Operations',
      designation: 'Front Desk',
      branchId: branchA._id,
      employmentStatus: 'ACTIVE',
    });

    const trainerProfile = await TrainerProfile.create({
      userId: trainerUser._id,
      branchId: branchA._id,
    });

    // 1. Authorization checks
    const unauthRes = await requestJson(baseUrl, 'POST', '/api/biometric/enrollments/staff/start', {
      body: { subjectType: 'EMPLOYEE', subjectId: employee._id },
    });
    assert.equal(unauthRes.status, 401, 'Unauthenticated request must return 401');

    const trainerRes = await requestJson(baseUrl, 'POST', '/api/biometric/enrollments/staff/start', {
      token: trainerToken,
      body: { subjectType: 'TRAINER', subjectId: trainerProfile._id },
    });
    assert.equal(trainerRes.status, 403, 'Trainer self-enrollment must be rejected with 403');

    const clientRes = await requestJson(baseUrl, 'POST', '/api/biometric/enrollments/staff/start', {
      token: clientToken,
      body: { subjectType: 'EMPLOYEE', subjectId: employee._id },
    });
    assert.equal(clientRes.status, 403, 'Client attempting staff enrollment must be rejected with 403');

    const crossBranchRes = await requestJson(baseUrl, 'POST', '/api/biometric/enrollments/staff/start', {
      token: branchBAdminToken,
      body: { subjectType: 'EMPLOYEE', subjectId: employee._id },
    });
    assert.equal(crossBranchRes.status, 403, 'Cross-branch admin must be rejected with 403');

    // 2. Employee Admin-only enrollment + duplicate protection
    const empStart = await requestJson(baseUrl, 'POST', '/api/biometric/enrollments/staff/start', {
      token: adminToken,
      body: { subjectType: 'EMPLOYEE', subjectId: employee._id, deviceId: device._id },
    });
    assert.equal(empStart.status, 201, 'Admin should initiate employee enrollment');
    assert.equal(empStart.body.initiated, true);
    assert.notEqual(empStart.body.enrollment.status, 'ENROLLED', 'Must NOT mark ENROLLED before machine confirmation');

    const empAfterStart = await Employee.findById(employee._id).lean();
    assert.equal(empAfterStart.biometricEnrollmentStatus, 'PENDING_VERIFICATION');
    const empPin = empAfterStart.biometricUserId;
    assert.ok(empPin, 'Employee PIN must be allocated');

    // Duplicate double-click protection
    const empDup = await requestJson(baseUrl, 'POST', '/api/biometric/enrollments/staff/start', {
      token: adminToken,
      body: { subjectType: 'EMPLOYEE', subjectId: employee._id, deviceId: device._id },
    });
    assert.equal(empDup.status, 200);
    assert.equal(empDup.body.idempotentReused, true);
    assert.equal(empDup.body.reason, 'ENROLLMENT_ALREADY_ACTIVE');

    // 3. Trainer Admin-only enrollment
    const trStart = await requestJson(baseUrl, 'POST', '/api/biometric/enrollments/staff/start', {
      token: adminToken,
      body: { subjectType: 'TRAINER', subjectId: trainerProfile._id, deviceId: device._id },
    });
    assert.equal(trStart.status, 201, 'Admin should initiate trainer enrollment');
    const trAfterStart = await TrainerProfile.findById(trainerProfile._id).lean();
    assert.equal(trAfterStart.biometricEnrollmentStatus, 'PENDING_VERIFICATION');
    assert.notEqual(trAfterStart.biometricUserId, empPin, 'Trainer PIN must not collide with Employee PIN');

    // 4. Simulate X2008 OPERLOG face confirmation for Employee & ATTLOG punch for Trainer
    await biometricDeviceService.handleAdmsOperLog(
      device.serialNumber,
      `FACE PIN=${empPin}\tFID=0\tSIZE=1024\tVALID=1`
    );
    const empVerified = await Employee.findById(employee._id).lean();
    assert.equal(empVerified.biometricEnrollmentStatus, 'VERIFIED', 'Employee must become VERIFIED after OPERLOG');
    const empEnr = await BiometricEnrollment.findOne({ employeeId: employee._id }).lean();
    assert.equal(empEnr.status, 'ENROLLED');

    await biometricDeviceService.handleAdmsAttLog(
      device.serialNumber,
      `${trAfterStart.biometricUserId}\t2026-11-30 10:30:00\t0\t15\t0\t0`
    );
    const trVerified = await TrainerProfile.findById(trainerProfile._id).lean();
    assert.equal(trVerified.biometricEnrollmentStatus, 'VERIFIED', 'Trainer must become VERIFIED after FACE ATTLOG punch');
    const trEnr = await BiometricEnrollment.findOne({ trainerProfileId: trainerProfile._id }).lean();
    assert.equal(trEnr.status, 'ENROLLED');
    const trAttendance = await Attendance.findOne({ trainerProfileId: trainerProfile._id, subjectType: 'TRAINER' }).lean();
    assert.ok(trAttendance, 'Trainer biometric attendance should be recorded');

    // 5. Safe re-enrollment + cancellation preserves previous verified status
    const reEnrollRes = await requestJson(baseUrl, 'POST', '/api/biometric/enrollments/staff/start', {
      token: adminToken,
      body: { subjectType: 'EMPLOYEE', subjectId: employee._id, reEnroll: true },
    });
    assert.equal(reEnrollRes.status, 201);
    const cancelRes = await requestJson(baseUrl, 'POST', '/api/biometric/enrollments/staff/cancel', {
      token: adminToken,
      body: { subjectType: 'EMPLOYEE', subjectId: employee._id },
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.restoredPrevious, true);
    const empRestored = await Employee.findById(employee._id).lean();
    assert.equal(empRestored.biometricEnrollmentStatus, 'VERIFIED', 'Cancelling re-enrollment must preserve prior verified status');

    // 6. Existing Client automatic biometric enrollment regression check
    const plan = await MembershipPlan.create({
      name: 'Monthly',
      durationDays: 30,
      price: 1500,
      branchId: branchA._id,
    });
    const clientProfile = await ClientProfile.create({
      userId: clientUser._id,
      name: 'Client Arjun',
      email: 'arjun@test.com',
      phone: '9888888888',
      branchId: branchA._id,
      registrationSource: 'SELF_REGISTERED',
    });
    await Membership.create({
      userId: clientUser._id,
      clientProfileId: clientProfile._id,
      branchId: branchA._id,
      planId: plan._id,
      planName: 'Monthly',
      durationDays: 30,
      amount: 1500,
      status: 'ACTIVE',
      startDate: new Date(),
      expiryDate: new Date(Date.now() + 30 * 86400000),
    });

    const clientAuto = await biometricEnrollmentService.autoInitiateBiometricEnrollment({
      clientProfileId: clientProfile._id,
      branchId: branchA._id,
      consentAgreed: true,
      source: 'WEB',
    });
    assert.equal(clientAuto.initiated, true, 'Web Client auto biometric enrollment must still work');
    assert.ok(
      clientAuto.enrollment.biometricUserId !== empPin &&
        clientAuto.enrollment.biometricUserId !== trAfterStart.biometricUserId,
      'Client PIN must not collide with Employee or Trainer PINs'
    );

    // 7. Audit log verification
    const auditLogs = await BiometricDeviceLog.find({ action: 'BIOMETRIC_ENROLLMENT_STARTED' }).lean();
    assert.ok(auditLogs.length >= 2, 'Audit logs must record BIOMETRIC_ENROLLMENT_STARTED for staff');

    console.log('ALL STAFF & REGRESSION BIOMETRIC ENROLLMENT TESTS PASSED');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongod.stop();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
