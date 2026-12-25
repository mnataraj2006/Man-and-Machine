const assert = require('assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const Membership = require('../models/Membership');
const MembershipPlan = require('../models/MembershipPlan');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricDeviceLog = require('../models/BiometricDeviceLog');
const Attendance = require('../models/Attendance');

const biometricDeviceService = require('../services/biometricDeviceService');
const biometricEnrollmentService = require('../services/biometricEnrollmentService');

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    const tenant = await Tenant.create({ name: 'Test Gym', slug: 'test-gym-mig-att', status: 'ACTIVE' });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main Branch', city: 'Chennai', code: 'MB1' });
    const device = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 1,
      deviceName: 'Entrance',
      serialNumber: 'TDBDTEST0001',
      devicePurpose: 'CHECK_IN',
      status: 'ONLINE',
      isActive: true,
    });
    const plan = await MembershipPlan.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'WEIGHT TRAINING 1 MONTH',
      durationDays: 30,
      durationMonths: 1,
      price: 1200,
      isActive: true,
    });

    const now = new Date();
    const nextMonth = new Date(now.getTime() + 25 * 86400000);
    const yesterday = new Date(now.getTime() - 2 * 86400000);

    // 1. Migrated member enrolled on physical device with consentStatus: 'PENDING' (exact prod scenario)
    const member = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientId: '454',
      legacyMemberId: '454',
      name: 'Test Migrated Member',
      phone: '9000000454',
      status: 'ACTIVE',
    });
    await Membership.create({
      tenantId: tenant._id,
      clientProfileId: member._id,
      branchId: branch._id,
      planId: plan._id,
      planName: plan.name,
      status: 'ACTIVE',
      startDate: new Date(now.getTime() - 5 * 86400000),
      expiryDate: nextMonth,
      amount: 1200,
      paidAmount: 1200,
    });
    await BiometricUserMapping.create({
      tenantId: tenant._id,
      deviceId: device._id,
      branchId: branch._id,
      biometricUserId: '454',
      subjectType: 'CLIENT',
      clientProfileId: member._id,
      status: 'ACTIVE',
      mappingType: 'UNIFIED',
    });
    const enr = await BiometricEnrollment.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: member._id,
      assignedDeviceId: device._id,
      biometricUserId: '454',
      enrollmentOrigin: 'MIGRATED_EXISTING',
      existingEnrollmentVerificationStatus: 'UNKNOWN',
      status: 'EXISTING_ENROLLMENT_AWAITING_VERIFICATION',
      deviceEnrollmentStatus: 'AWAITING_PHYSICAL',
      faceEnrollmentStatus: 'NOT_ENROLLED',
      consentStatus: 'PENDING',
      accessState: 'ALLOWED',
    });

    // 1a. Before physical face enrollment -> rejected with CONSENT_REQUIRED and logged WITH tenantId + WARNING summary
    const unverifiedPunch = await biometricDeviceService.handleAdmsAttLog(
      device.serialNumber,
      '454\t2026-12-25 19:40:00\t0\t15'
    );
    assert.equal(unverifiedPunch.processed, 0);
    assert.equal(unverifiedPunch.rejected, 1);

    const rejLog = await BiometricDeviceLog.findOne({ action: 'ATTENDANCE_REJECTED_NO_CONSENT' }).sort({ createdAt: -1 }).lean();
    assert.ok(rejLog, 'Rejection log must be persisted');
    assert.equal(String(rejLog.tenantId), String(tenant._id), 'Rejection log must carry tenantId');
    assert.equal(rejLog.metadata?.diagnosticState, 'CONSENT_REQUIRED');

    const attlogSummary = await BiometricDeviceLog.findOne({ action: 'ADMS_ATTLOG' }).sort({ createdAt: -1 }).lean();
    assert.equal(attlogSummary.status, 'WARNING');
    assert.match(attlogSummary.message, /1 rejected/);
    assert.equal(String(attlogSummary.tenantId), String(tenant._id));
    console.log('PASS 1: Unverified migrated member rejected with tenant-scoped diagnostics & WARNING summary');

    // 1b. Physical face enrollment reported via OPERLOG -> promoted to ENROLLED & faceEnrollmentStatus: ENROLLED
    await biometricDeviceService.handleAdmsOperLog(
      device.serialNumber,
      'FACE PIN=454\tFID=0\tSIZE=1024\tVALID=1'
    );
    const enrAfterOper = await BiometricEnrollment.findById(enr._id).lean();
    assert.equal(enrAfterOper.status, 'ENROLLED');
    assert.equal(enrAfterOper.faceEnrollmentStatus, 'ENROLLED');
    assert.equal(enrAfterOper.consentStatus, 'PENDING', 'Consent must not be fabricated as GRANTED');

    // 1c. Subsequent face punch -> ACCEPTED & persisted as CLIENT / SUCCESS / ALLOWED
    const acceptedPunch = await biometricDeviceService.handleAdmsAttLog(
      device.serialNumber,
      '454\t2026-12-25 19:47:37\t0\t15'
    );
    assert.equal(acceptedPunch.processed, 1);
    assert.equal(acceptedPunch.rejected, 0);

    const att = await Attendance.findOne({ clientProfileId: member._id, biometricUserId: '454' }).lean();
    assert.ok(att, 'Attendance must be persisted');
    assert.equal(att.subjectType, 'CLIENT');
    assert.equal(att.attendanceStatus, 'SUCCESS');
    assert.equal(att.accessDecision, 'ALLOWED');
    console.log('PASS 2: Migrated member attendance ACCEPTED after physical face enrollment');

    // 2. Duplicate punch within 30s prevented
    const dupPunch = await biometricDeviceService.handleAdmsAttLog(
      device.serialNumber,
      '454\t2026-12-25 19:47:42\t0\t15'
    );
    assert.equal(dupPunch.processed, 0);
    assert.equal(dupPunch.duplicates, 1);
    console.log('PASS 3: Duplicate bounce punch prevented');

    // 3. Explicitly WITHDRAWN consent still blocks even when physically enrolled
    await BiometricEnrollment.updateOne({ _id: enr._id }, { $set: { consentStatus: 'WITHDRAWN' } });
    const withdrawnPunch = await biometricDeviceService.handleAdmsAttLog(
      device.serialNumber,
      '454\t2026-12-25 19:50:00\t0\t15'
    );
    assert.equal(withdrawnPunch.processed, 0);
    assert.equal(withdrawnPunch.rejected, 1);
    console.log('PASS 4: Withdrawn consent still blocks attendance');

    // Restore consentStatus to PENDING for remaining tests
    await BiometricEnrollment.updateOne({ _id: enr._id }, { $set: { consentStatus: 'PENDING' } });

    // 4. Expired membership access-control preserved
    const expiredMember = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientId: '455',
      legacyMemberId: '455',
      name: 'Expired Member',
      phone: '9000000455',
      status: 'ACTIVE',
    });
    await Membership.create({
      tenantId: tenant._id,
      clientProfileId: expiredMember._id,
      branchId: branch._id,
      planId: plan._id,
      planName: plan.name,
      status: 'EXPIRED',
      startDate: new Date(now.getTime() - 35 * 86400000),
      expiryDate: yesterday,
      amount: 1200,
    });
    await BiometricUserMapping.create({
      tenantId: tenant._id,
      deviceId: device._id,
      branchId: branch._id,
      biometricUserId: '455',
      subjectType: 'CLIENT',
      clientProfileId: expiredMember._id,
      status: 'ACTIVE',
      mappingType: 'UNIFIED',
    });
    await BiometricEnrollment.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: expiredMember._id,
      assignedDeviceId: device._id,
      biometricUserId: '455',
      enrollmentOrigin: 'MIGRATED_EXISTING',
      status: 'ENROLLED',
      faceEnrollmentStatus: 'ENROLLED',
      consentStatus: 'PENDING',
    });
    const expPunch = await biometricDeviceService.handleAdmsAttLog(
      device.serialNumber,
      '455\t2026-12-25 19:52:00\t0\t15'
    );
    assert.equal(expPunch.processed, 1);
    const expAtt = await Attendance.findOne({ clientProfileId: expiredMember._id }).lean();
    assert.equal(expAtt.accessDecision, 'DENIED');
    console.log('PASS 5: Expired membership access-control preserved');

    // 5. Existing employee attendance
    const emp = await Employee.create({
      tenantId: tenant._id,
      branchId: branch._id,
      employeeId: 'S37',
      fullName: 'Staff Member',
      phone: '9000000037',
      department: 'Operations',
      designation: 'Trainer',
      biometricUserId: 'S37',
      assignedDeviceId: device._id,
      employmentStatus: 'ACTIVE',
    });
    await BiometricUserMapping.create({
      tenantId: tenant._id,
      deviceId: device._id,
      branchId: branch._id,
      biometricUserId: 'S37',
      subjectType: 'EMPLOYEE',
      employeeId: emp._id,
      status: 'ACTIVE',
      mappingType: 'UNIFIED',
    });
    const empPunch = await biometricDeviceService.handleAdmsAttLog(
      device.serialNumber,
      'S37\t2026-12-25 19:53:00\t0\t15'
    );
    assert.equal(empPunch.processed, 1);
    const empAtt = await Attendance.findOne({ employeeId: emp._id }).lean();
    assert.equal(empAtt.subjectType, 'EMPLOYEE');
    assert.equal(empAtt.attendanceStatus, 'SUCCESS');
    console.log('PASS 6: Employee attendance succeeds');

    // 6. Unknown PIN logged with tenantId and diagnosticState
    await biometricDeviceService.handleAdmsAttLog(
      device.serialNumber,
      '9999\t2026-12-25 19:54:00\t0\t15'
    );
    const unkLog = await BiometricDeviceLog.findOne({ action: 'UNMAPPED_BIOMETRIC_PUNCH' }).sort({ createdAt: -1 }).lean();
    assert.ok(unkLog);
    assert.equal(String(unkLog.tenantId), String(tenant._id));
    assert.equal(unkLog.metadata?.diagnosticState, 'UNMAPPED_BIOMETRIC_PIN');
    const unkAtt = await Attendance.findOne({ biometricUserId: '9999' }).lean();
    assert.equal(unkAtt.subjectType, 'UNKNOWN');
    assert.equal(unkAtt.accessDenialReason, 'UNMAPPED_USER');
    console.log('PASS 7: Unknown PIN preserved as UNKNOWN with tenant-scoped diagnostic log');

    // 7. getClientBiometricSummary diagnostic states
    const summaryReady = await biometricEnrollmentService.getClientBiometricSummary({
      clientProfileId: member._id,
      branchId: branch._id,
      hasActiveMembership: true,
    });
    assert.equal(summaryReady.attendanceOperational, true);
    assert.equal(summaryReady.attendanceDiagnosticState, 'READY');
    assert.equal(summaryReady.hasActiveMapping, true);
    assert.equal(summaryReady.gymAccessStatus, 'GRANTED');

    // Without active mapping -> must NOT report as operational
    await BiometricUserMapping.updateOne({ clientProfileId: member._id }, { $set: { status: 'INACTIVE' } });
    const summaryUnmapped = await biometricEnrollmentService.getClientBiometricSummary({
      clientProfileId: member._id,
      branchId: branch._id,
      hasActiveMembership: true,
    });
    assert.equal(summaryUnmapped.attendanceOperational, false);
    assert.equal(summaryUnmapped.hasActiveMapping, false);
    console.log('PASS 8: Biometric summary accurately reports operational vs non-operational diagnostics');

    console.log('\nALL 8 TARGETED REGRESSION CHECKS PASSED.');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
