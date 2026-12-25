const assert = require('assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const ClientProfile = require('../models/ClientProfile');
const Membership = require('../models/Membership');
const MembershipPlan = require('../models/MembershipPlan');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricDeviceLog = require('../models/BiometricDeviceLog');
const Attendance = require('../models/Attendance');

const biometricAccessControlService = require('../services/biometricAccessControlService');
const biometricDeviceService = require('../services/biometricDeviceService');

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    const tenant = await Tenant.create({ name: 'Test Gym', slug: 'test-gym-fr', status: 'ACTIVE' });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main Branch', city: 'Chennai', code: 'MB1' });
    const device = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 1,
      deviceName: 'Entrance',
      serialNumber: 'TDBDFRTEST01',
      devicePurpose: 'CHECK_IN',
      communicationProtocol: 'ADMS',
      accessControlSyncEnabled: true,
      status: 'ONLINE',
      lastSeenAt: new Date(),
      lastDeviceHeartbeatAt: new Date(),
      isActive: true,
      discoveredUsers: [
        { biometricUserId: '454', name: 'B Abi', privilege: '0', accessGroup: 1, timezone: '0000000100000000', faceEnrolled: true },
        { biometricUserId: '456', name: 'Unverified Migrated', privilege: '0', accessGroup: 2, timezone: '0000000000000000', faceEnrolled: false },
      ],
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
    const member = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientId: '454',
      legacyMemberId: '454',
      name: 'B Abi',
      phone: '9842165571',
      status: 'ACTIVE',
    });
    const mem = await Membership.create({
      tenantId: tenant._id,
      clientProfileId: member._id,
      branchId: branch._id,
      planId: plan._id,
      planName: plan.name,
      status: 'ACTIVE',
      startDate: new Date(now.getTime() - 5 * 86400000),
      expiryDate: new Date(now.getTime() + 25 * 86400000),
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
      status: 'ENROLLED',
      faceEnrollmentStatus: 'ENROLLED',
      deviceEnrollmentStatus: 'DEVICE_VERIFIED',
      consentStatus: 'PENDING',
      accessState: 'ALLOWED',
      desiredAccessState: 'ALLOWED',
      desiredAccessGroup: 1,
      appliedAccessGroup: 1,
      desiredTimezone: '0000000100000000',
      appliedTimezone: '0000000100000000',
      accessSyncStatus: 'CONFIRMED',
      permissionVersion: 1,
    });

    // 1. FREEZE -> queues REVOKE_ACCESS (Grp=2, TZ=0000000000000000), preserves face enrollment
    await Membership.updateOne({ _id: mem._id }, { $set: { status: 'FROZEN', eligibilityStatus: 'FROZEN' } });
    const freezeRes = await biometricAccessControlService.syncDeviceUserAccess(member, {
      now,
      membershipChangeReason: 'MEMBERSHIP_FROZEN',
    });
    assert.equal(freezeRes.queuedCommands.length, 1, 'Freeze must queue REVOKE_ACCESS');
    const freezeCmd = await BiometricDeviceCommand.findOne({ commandId: freezeRes.queuedCommands[0].commandId }).lean();
    assert.equal(freezeCmd.desiredAccessGroup, 2);
    assert.equal(freezeCmd.desiredTimezone, '0000000000000000');
    assert.match(freezeCmd.commandPayload, /Name=B Abi\t/);
    await biometricDeviceService.handleAdmsDeviceCmdResponse(device.serialNumber, `ID=${freezeCmd.commandId}&Return=0`);
    const enrFrozen = await BiometricEnrollment.findById(enr._id).lean();
    assert.equal(enrFrozen.status, 'ENROLLED');
    assert.equal(enrFrozen.faceEnrollmentStatus, 'ENROLLED');
    assert.equal(enrFrozen.deviceAccessStates[0].desiredAccessState, 'DENIED');
    const revokeLog = await BiometricDeviceLog.findOne({ action: 'REVOKE_ACCESS' }).sort({ createdAt: -1 }).lean();
    assert.equal(String(revokeLog.tenantId), String(tenant._id));
    console.log('PASS 1: Freeze queues REVOKE_ACCESS (Grp=2), preserves face enrollment, logs tenantId');

    // 2. RESUME -> queues RESTORE_ACCESS (Grp=1, TZ=0000000100000000) even with consentStatus: PENDING (migrated enrolled!)
    await Membership.updateOne({ _id: mem._id }, { $set: { status: 'ACTIVE', eligibilityStatus: 'ACTIVE' } });
    const resumeRes = await biometricAccessControlService.syncDeviceUserAccess(
      { _id: member._id, tenantId: tenant._id, branchId: branch._id }, // partial profile without .name
      { now: new Date(now.getTime() + 5000), membershipChangeReason: 'MEMBERSHIP_RESUMED' }
    );
    assert.equal(resumeRes.queuedCommands.length, 1, 'Resume must queue RESTORE_ACCESS for physically enrolled migrated member');
    const restoreCmd = await BiometricDeviceCommand.findOne({ commandId: resumeRes.queuedCommands[0].commandId }).lean();
    assert.equal(restoreCmd.desiredAccessGroup, 1);
    assert.equal(restoreCmd.desiredTimezone, '0000000100000000');
    assert.match(restoreCmd.commandPayload, /Name=B Abi\t/, 'Must preserve display name from discoveredUsers when profile.name absent');
    await biometricDeviceService.handleAdmsDeviceCmdResponse(device.serialNumber, `ID=${restoreCmd.commandId}&Return=0`);
    const enrResumed = await BiometricEnrollment.findById(enr._id).lean();
    assert.equal(enrResumed.consentStatus, 'PENDING', 'Must never fabricate consent as GRANTED');
    assert.equal(enrResumed.deviceAccessStates[0].desiredAccessState, 'ALLOWED');
    assert.equal(enrResumed.deviceAccessStates[0].desiredAccessGroup, 1);
    assert.equal(enrResumed.deviceAccessStates[0].permissionVersion, 3);
    assert.equal(enrResumed.accessSyncStatus, 'ACKNOWLEDGED');
    const restoreLog = await BiometricDeviceLog.findOne({ action: 'RESTORE_ACCESS' }).sort({ createdAt: -1 }).lean();
    assert.equal(String(restoreLog.tenantId), String(tenant._id));
    console.log('PASS 2: Resume restores Grp=1, updates deviceAccessStates, preserves name & consentStatus');

    // 3. Attendance after resume succeeds!
    const punchRes = await biometricDeviceService.handleAdmsAttLog(
      device.serialNumber,
      '454\t2026-12-25 20:30:00\t0\t15'
    );
    assert.equal(punchRes.processed, 1);
    const att = await Attendance.findOne({ clientProfileId: member._id }).lean();
    assert.equal(att.attendanceStatus, 'SUCCESS');
    assert.equal(att.accessDecision, 'ALLOWED');
    console.log('PASS 3: Attendance succeeds immediately after membership resume');

    // 4. Repeated FREEZE -> RESUME rapid cycle (stale PENDING command superseded)
    await Membership.updateOne({ _id: mem._id }, { $set: { status: 'FROZEN', eligibilityStatus: 'FROZEN' } });
    const f2 = await biometricAccessControlService.syncDeviceUserAccess(member, { now: new Date(now.getTime() + 10000) });
    await Membership.updateOne({ _id: mem._id }, { $set: { status: 'ACTIVE', eligibilityStatus: 'ACTIVE' } });
    const r2 = await biometricAccessControlService.syncDeviceUserAccess(member, { now: new Date(now.getTime() + 12000) });
    const f2Cmd = await BiometricDeviceCommand.findOne({ commandId: f2.queuedCommands[0].commandId }).lean();
    const r2Cmd = await BiometricDeviceCommand.findOne({ commandId: r2.queuedCommands[0].commandId }).lean();
    assert.equal(f2Cmd.status, 'SUPERSEDED', 'Stale freeze command must be superseded by newer resume');
    assert.equal(r2Cmd.status, 'PENDING');
    assert.equal(r2Cmd.desiredAccessGroup, 1);
    console.log('PASS 4: Rapid FREEZE->RESUME supersedes stale command, latest ALLOWED wins');

    // 5. Offline device resume persists desired state & marks OUT_OF_SYNC
    await BiometricDevice.updateOne({ _id: device._id }, { $set: { status: 'OFFLINE', lastSeenAt: new Date(Date.now() - 3600000), lastDeviceHeartbeatAt: new Date(Date.now() - 3600000) } });
    const offlineRes = await biometricAccessControlService.syncDeviceUserAccess(member, { now, forceQueue: true });
    assert.equal(offlineRes.queuedCommands.length, 1);
    const enrOffline = await BiometricEnrollment.findById(enr._id).lean();
    assert.equal(enrOffline.accessSyncStatus, 'OUT_OF_SYNC');
    assert.equal(enrOffline.deviceAccessStates[0].desiredAccessState, 'ALLOWED');
    console.log('PASS 5: Offline device resume queues command and marks OUT_OF_SYNC');

    // 6. Withdrawn consent remains blocked from RESTORE_ACCESS
    await BiometricDevice.updateOne({ _id: device._id }, { $set: { status: 'ONLINE', lastSeenAt: new Date(), lastDeviceHeartbeatAt: new Date() } });
    await BiometricEnrollment.updateOne({ _id: enr._id }, { $set: { consentStatus: 'WITHDRAWN', accessState: 'DENIED' } });
    const withdrawnRes = await biometricAccessControlService.syncDeviceUserAccess(member, { now, forceQueue: true });
    assert.equal(withdrawnRes.queuedCommands.length, 0);
    assert.equal(withdrawnRes.results[0].reason, 'CONSENT_WITHDRAWN_OR_REVOKED');
    console.log('PASS 6: Withdrawn consent remains blocked from RESTORE_ACCESS');

    // 7. Unverified migrated member ALREADY ON DEVICE with PENDING consent still blocked from RESTORE_ACCESS
    const unvMember = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientId: '456',
      legacyMemberId: '456',
      name: 'Unverified Migrated',
      phone: '9842165572',
      status: 'ACTIVE',
    });
    await Membership.create({
      tenantId: tenant._id,
      clientProfileId: unvMember._id,
      branchId: branch._id,
      planId: plan._id,
      planName: plan.name,
      status: 'ACTIVE',
      startDate: new Date(now.getTime() - 5 * 86400000),
      expiryDate: new Date(now.getTime() + 25 * 86400000),
      amount: 1200,
    });
    const unvEnr = await BiometricEnrollment.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: unvMember._id,
      assignedDeviceId: device._id,
      biometricUserId: '456',
      enrollmentOrigin: 'MIGRATED_EXISTING',
      status: 'EXISTING_ENROLLMENT_AWAITING_VERIFICATION',
      faceEnrollmentStatus: 'NOT_ENROLLED',
      consentStatus: 'PENDING',
      accessState: 'DENIED',
    });
    const unvRes = await biometricAccessControlService.syncDeviceUserAccess(unvMember, { now });
    assert.equal(unvRes.queuedCommands.length, 0);
    assert.equal(unvRes.results[0].reason, 'CONSENT_NOT_GRANTED');
    const unvAfter = await BiometricEnrollment.findById(unvEnr._id).lean();
    assert.equal(unvAfter.accessSyncStatus, 'OUT_OF_SYNC');
    assert.equal(unvAfter.history[unvAfter.history.length - 1].action, 'BIOMETRIC_ACCESS_RESTORE_PENDING_AUTH');
    console.log('PASS 7: Unverified migrated member already on device remains blocked with truthful OUT_OF_SYNC state');

    // 8. Case C: Renewed migrated member (DEVICE_USER_SYNCING, consentStatus: PENDING) MISSING from physical device IS provisioned
    const missingMember = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientId: '1245',
      legacyMemberId: '1245',
      name: 'maree',
      phone: '9842165599',
      status: 'ACTIVE',
    });
    await Membership.create({
      tenantId: tenant._id,
      clientProfileId: missingMember._id,
      branchId: branch._id,
      planId: plan._id,
      planName: plan.name,
      status: 'ACTIVE',
      transactionType: 'RENEWAL',
      startDate: new Date(now.getTime() - 2 * 86400000),
      expiryDate: new Date(now.getTime() + 28 * 86400000),
      amount: 1200,
    });
    await BiometricUserMapping.create({
      tenantId: tenant._id,
      deviceId: device._id,
      branchId: branch._id,
      biometricUserId: '1245',
      subjectType: 'CLIENT',
      clientProfileId: missingMember._id,
      status: 'ACTIVE',
      mappingType: 'UNIFIED',
    });
    const missingEnr = await BiometricEnrollment.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: missingMember._id,
      assignedDeviceId: device._id,
      biometricUserId: '1245',
      enrollmentOrigin: 'MIGRATED_EXISTING',
      status: 'DEVICE_USER_SYNCING',
      faceEnrollmentStatus: 'PENDING',
      consentStatus: 'PENDING',
      accessState: 'DENIED',
    });
    const provRes = await biometricAccessControlService.syncDeviceUserAccess(missingMember, {
      now,
      membershipChangeReason: 'MEMBERSHIP_RENEWED',
    });
    assert.equal(provRes.queuedCommands.length, 1, 'Missing active member must be provisioned on device even with consentStatus: PENDING');
    const provCmd = await BiometricDeviceCommand.findOne({ commandId: provRes.queuedCommands[0].commandId }).lean();
    assert.match(provCmd.commandPayload, /PIN=1245\tName=maree\t/);
    assert.equal(provCmd.desiredAccessGroup, 1);
    const missingAfter = await BiometricEnrollment.findById(missingEnr._id).lean();
    assert.equal(missingAfter.consentStatus, 'PENDING', 'Consent must never be fabricated as GRANTED');
    assert.equal(missingAfter.deviceUserSyncStatus, 'PENDING');
    assert.equal(missingAfter.status, 'DEVICE_USER_SYNCING');
    console.log('PASS 8: Renewed migrated member missing from physical device is automatically provisioned');

    console.log('\nALL 8 FREEZE/RESUME & RENEWAL PROVISIONING REGRESSION CHECKS PASSED.');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
