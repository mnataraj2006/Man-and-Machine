process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const MembershipPlan = require('../models/MembershipPlan');
const Membership = require('../models/Membership');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const SaasPlan = require('../models/SaasPlan');
const SaasSubscription = require('../models/SaasSubscription');

const biometricDeviceService = require('../services/biometricDeviceService');
const biometricAccessControlService = require('../services/biometricAccessControlService');
const membershipEligibilityService = require('../services/membershipEligibilityService');
const { getTzOffsetMinutes } = require('../services/membershipValidityService');

test('Membership expiry, renewal, future-start, multi-device, timeout recovery, leading-zero PIN, consent & plan eligibility', async (t) => {
  const replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri('gymos_test_membership_access'));

  t.after(async () => {
    await mongoose.disconnect();
    await replset.stop({ doCleanup: true, force: true });
    try {
      const redisPath = require.resolve('../config/redis');
      if (require.cache[redisPath]?.exports?.closeAll) {
        await require.cache[redisPath].exports.closeAll();
      }
    } catch {}
    try {
      const pwPath = require.resolve('../services/passwordService');
      if (require.cache[pwPath]?.exports?.shutdown) {
        await require.cache[pwPath].exports.shutdown();
      }
    } catch {}
  });

  const saasPlan = await SaasPlan.create({
    code: 'PRO_ACCESS',
    name: 'Pro Access',
    slug: 'pro-access',
    pricing: { monthly: 1999, quarterly: 5499, annual: 19999 },
    enabledFeatures: ['BIOMETRIC_INTEGRATION', 'MEMBERSHIP_MANAGEMENT'],
    limits: { maxBranches: 5, maxActiveClients: 500, maxBiometricDevices: 10 },
    isActive: true,
  });

  const tenant = await Tenant.create({
    name: 'Access Audit Gym',
    slug: 'access-audit-gym',
    status: 'ACTIVE',
  });

  await SaasSubscription.create({
    tenantId: tenant._id,
    planId: saasPlan._id,
    subscriptionNumber: 'SUB-ACC-1',
    status: 'ACTIVE',
    billingCycle: 'MONTHLY',
    currentPeriodStart: new Date(),
    currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
  });

  const branch = await Branch.create({
    tenantId: tenant._id,
    name: 'Main Branch',
    city: 'Kovilpatti',
    code: 'KVP',
    timezone: 'Asia/Kolkata',
    isActive: true,
  });

  const adminUser = await User.create({
    tenantId: tenant._id,
    branchId: branch._id,
    name: 'Admin',
    email: 'admin@accessaudit.test',
    phone: '9999900001',
    password: 'Password123!',
    role: 'ADMIN',
    status: 'ACTIVE',
  });

  // 1. Auto-onboarding: X2008 CHECK_IN enables accessControlSyncEnabled automatically; K30 keeps it false
  const regX2008 = await biometricDeviceService.registerDevice(
    {
      branchId: branch._id,
      deviceName: 'Gate 1 X2008',
      deviceId: 1,
      serialNumber: 'X2008-GATE-1',
      manufacturer: 'eSSL',
      model: 'X2008',
      communicationProtocol: 'ADMS',
      devicePurpose: 'CHECK_IN',
      isActive: true,
      isDraft: false,
    },
    adminUser
  );
  assert.equal(regX2008.accessControlSyncEnabled, true, 'Compatible ADMS CHECK_IN device must auto-enable accessControlSyncEnabled');

  const regK30 = await biometricDeviceService.registerDevice(
    {
      branchId: branch._id,
      deviceName: 'Attendance K30',
      deviceId: 2,
      serialNumber: 'K30-ATT-2',
      manufacturer: 'eSSL',
      model: 'K30',
      communicationProtocol: 'ADMS',
      devicePurpose: 'CHECK_OUT',
      isActive: true,
      isDraft: false,
    },
    adminUser
  );
  assert.equal(regK30.accessControlSyncEnabled, false, 'Attendance-only K30 must keep accessControlSyncEnabled=false');

  // Secondary access-control device (SpeedFace-V5L) with leading-zero PIN support
  const dev2 = await BiometricDevice.create({
    tenantId: tenant._id,
    branchId: branch._id,
    deviceId: 3,
    deviceName: 'Gate 2 SpeedFace',
    serialNumber: 'SF-GATE-2',
    manufacturer: 'ZKTeco',
    model: 'SpeedFace-V5L',
    communicationProtocol: 'ADMS',
    devicePurpose: 'CHECK_IN',
    isActive: true,
    status: 'ONLINE',
    lastSeenAt: new Date(),
    accessControlSyncEnabled: true,
    capabilities: { supportsAccessControl: true, supportsAdms: true, pinConstraints: { allowLeadingZeros: true } },
  });
  await BiometricDevice.updateOne(
    { _id: regX2008._id },
    { $set: { status: 'ONLINE', lastSeenAt: new Date(), 'capabilities.pinConstraints.allowLeadingZeros': true } }
  );
  const dev1 = await BiometricDevice.findById(regX2008._id);

  // Plans: eligible vs biometric-ineligible
  const eligiblePlan = await MembershipPlan.create({
    tenantId: tenant._id,
    branchId: branch._id,
    name: 'Full Access Monthly',
    durationDays: 30,
    price: 1500,
    biometricAccessEligible: true,
    isActive: true,
  });
  const ineligiblePlan = await MembershipPlan.create({
    tenantId: tenant._id,
    branchId: branch._id,
    name: 'Online / Group Class Only',
    durationDays: 30,
    price: 500,
    biometricAccessEligible: false,
    isActive: true,
  });

  // Member with leading-zero PIN '00125' mapped to BOTH dev1 and dev2
  const member = await ClientProfile.create({
    tenantId: tenant._id,
    branchId: branch._id,
    clientId: '00125',
    name: 'Arjun Member',
    phone: '9876543210',
    status: 'ACTIVE',
  });

  const now = new Date();
  const yesterday = new Date(now.getTime() - 86400000);
  const nextWeek = new Date(now.getTime() + 7 * 86400000);

  const activeMem = await Membership.create({
    tenantId: tenant._id,
    clientProfileId: member._id,
    branchId: branch._id,
    planId: eligiblePlan._id,
    planName: eligiblePlan.name,
    status: 'ACTIVE',
    startDate: yesterday,
    expiryDate: nextWeek,
    amount: 1500,
  });

  await BiometricUserMapping.create([
    { tenantId: tenant._id, deviceId: dev1._id, branchId: branch._id, subjectType: 'CLIENT', clientProfileId: member._id, biometricUserId: '00125', status: 'ACTIVE' },
    { tenantId: tenant._id, deviceId: dev2._id, branchId: branch._id, subjectType: 'CLIENT', clientProfileId: member._id, biometricUserId: '00125', status: 'ACTIVE' },
  ]);

  const enrollment = await BiometricEnrollment.create({
    tenantId: tenant._id,
    branchId: branch._id,
    clientProfileId: member._id,
    assignedDeviceId: dev1._id,
    biometricUserId: '00125',
    status: 'ENROLLED',
    consentStatus: 'GRANTED',
  });

  // 2. Active member receives RESTORE_ACCESS (Grp=1, TZ=0000000100000000) on BOTH devices with preserved leading-zero PIN & omitted Card=/Passwd=
  const activeSync = await biometricAccessControlService.syncDeviceUserAccess(member, { actorUserId: adminUser._id, now });
  assert.equal(activeSync.desiredAccessState, 'ALLOWED');
  assert.equal(activeSync.queuedCommands.length, 2, `Must queue access command on BOTH dev1 and dev2: ${JSON.stringify(activeSync)}`);

  const cmdDev1 = await BiometricDeviceCommand.findOne({ deviceId: dev1._id, targetPin: '00125', status: 'PENDING' }).lean();
  const cmdDev2 = await BiometricDeviceCommand.findOne({ deviceId: dev2._id, targetPin: '00125', status: 'PENDING' }).lean();
  assert.ok(cmdDev1 && cmdDev2);
  assert.equal(
    cmdDev1.commandPayload,
    'DATA UPDATE USERINFO PIN=00125\tName=Arjun Member\tPrivilege=0\tGrp=1\tTZ=0000000100000000'
  );

  // Dispatch & Ack dev1 and dev2
  await biometricDeviceService.dispatchPendingCommandsForDevice(dev1);
  await biometricDeviceService.dispatchPendingCommandsForDevice(dev2);
  await biometricDeviceService.handleAdmsDeviceCmdResponse(dev1.serialNumber, `ID=${cmdDev1.commandId}&Return=0&CMD=DATA UPDATE USERINFO`);
  await biometricDeviceService.handleAdmsDeviceCmdResponse(dev2.serialNumber, `ID=${cmdDev2.commandId}&Return=0&CMD=DATA UPDATE USERINFO`);
  await biometricDeviceService.handleAdmsOperLog(dev1.serialNumber, 'USER PIN=00125\tName=Arjun Member\tPri=0\tGrp=1\tTZ=0000000100000000');
  await biometricDeviceService.handleAdmsOperLog(dev2.serialNumber, 'USER PIN=00125\tName=Arjun Member\tPri=0\tGrp=1\tTZ=0000000100000000');

  const enrAfterAck = await BiometricEnrollment.findById(enrollment._id).lean();
  assert.equal(enrAfterAck.accessSyncStatus, 'CONFIRMED');
  assert.equal(enrAfterAck.deviceAccessStates.length, 2);
  assert.ok(enrAfterAck.deviceAccessStates.every((s) => s.accessSyncStatus === 'CONFIRMED'));

  // 3. Membership expires -> runMembershipExpirySweep revokes access on BOTH devices (Grp=2, TZ=0000000000000000)
  await Membership.updateOne({ _id: activeMem._id }, { $set: { expiryDate: new Date(now.getTime() - 2 * 86400000) } });
  const sweep1 = await membershipEligibilityService.runMembershipExpirySweep({ now });
  assert.equal(sweep1.expiredCount, 1);

  const revokeCmd1 = await BiometricDeviceCommand.findOne({ deviceId: dev1._id, targetPin: '00125', accessControlAction: 'REVOKE_ACCESS', status: 'PENDING' }).lean();
  const revokeCmd2 = await BiometricDeviceCommand.findOne({ deviceId: dev2._id, targetPin: '00125', accessControlAction: 'REVOKE_ACCESS', status: 'PENDING' }).lean();
  assert.ok(revokeCmd1 && revokeCmd2, 'Expiry sweep must queue REVOKE_ACCESS on all mapped devices');
  assert.equal(revokeCmd1.commandPayload, 'DATA UPDATE USERINFO PIN=00125\tName=Arjun Member\tPrivilege=0\tGrp=2\tTZ=0000000000000000');

  // 4. Race condition: Member renews BEFORE revoke executes -> REVOKE_ACCESS superseded, late ack ignored, RESTORE_ACCESS queued
  await biometricDeviceService.dispatchPendingCommandsForDevice(dev1); // revokeCmd1 is now SENT
  const renewalMem = await Membership.create({
    tenantId: tenant._id,
    clientProfileId: member._id,
    branchId: branch._id,
    planId: eligiblePlan._id,
    planName: eligiblePlan.name,
    status: 'ACTIVE',
    startDate: yesterday,
    expiryDate: nextWeek,
    amount: 1500,
  });
  await biometricAccessControlService.syncDeviceUserAccess(member, { actorUserId: adminUser._id, now });

  const supersededRevoke = await BiometricDeviceCommand.findById(revokeCmd1._id).lean();
  assert.equal(supersededRevoke.status, 'SUPERSEDED');
  // Late Return=0 for superseded revoke must NOT overwrite enrollment back to Grp=2
  await biometricDeviceService.handleAdmsDeviceCmdResponse(dev1.serialNumber, `ID=${revokeCmd1.commandId}&Return=0&CMD=DATA UPDATE USERINFO`);
  const enrAfterLateAck = await BiometricEnrollment.findById(enrollment._id).lean();
  assert.equal(enrAfterLateAck.desiredAccessState, 'ALLOWED');

  // 5. Timed-out SENT command recovery -> marks enrollment OUT_OF_SYNC so reconcileDeviceAccess recovers it
  const restoreCmd1 = await BiometricDeviceCommand.findOne({ deviceId: dev1._id, targetPin: '00125', accessControlAction: 'RESTORE_ACCESS', status: 'PENDING' }).lean();
  assert.ok(restoreCmd1);
  await biometricDeviceService.dispatchPendingCommandsForDevice(dev1);
  await BiometricDeviceCommand.updateOne(
    { _id: restoreCmd1._id },
    { $set: { status: 'SENT', retryCount: 3, maxRetries: 3, sentAt: new Date(Date.now() - 200 * 1000) } }
  );
  await biometricDeviceService.recoverStaleDeviceCommands(dev1._id, new Date());
  const timedOutCmd = await BiometricDeviceCommand.findById(restoreCmd1._id).lean();
  assert.equal(timedOutCmd.status, 'FAILED');
  const enrOutOfSync = await BiometricEnrollment.findById(enrollment._id).lean();
  assert.equal(enrOutOfSync.accessSyncStatus, 'OUT_OF_SYNC', 'Timed-out command must move enrollment out of DISPATCHED to OUT_OF_SYNC');

  const recRes = await biometricAccessControlService.reconcileDeviceAccess(dev1._id, { now: new Date() });
  assert.ok(recRes.queued >= 1, 'reconcileDeviceAccess must queue replacement command after timeout');

  // 6. Future-dated renewal: remains DENIED until startDate, then runMembershipExpirySweep activates RESTORE_ACCESS
  await Membership.updateMany({ clientProfileId: member._id }, { $set: { status: 'EXPIRED', expiryDate: yesterday } });
  const futureStart = new Date(now.getTime() + 3 * 86400000);
  const futureEnd = new Date(now.getTime() + 33 * 86400000);
  await Membership.create({
    tenantId: tenant._id,
    clientProfileId: member._id,
    branchId: branch._id,
    planId: eligiblePlan._id,
    planName: eligiblePlan.name,
    status: 'ACTIVE',
    startDate: futureStart,
    expiryDate: futureEnd,
    amount: 1500,
  });
  const preStartSync = await biometricAccessControlService.syncDeviceUserAccess(member, { now });
  assert.equal(preStartSync.desiredAccessState, 'DENIED', 'Future-dated renewal must remain DENIED before startDate');

  // Advance clock past futureStart and run expiry/activation sweep
  const afterStartNow = new Date(futureStart.getTime() + 3600 * 1000);
  const activationSweep = await membershipEligibilityService.runMembershipExpirySweep({ now: afterStartNow });
  assert.ok(activationSweep.activatedFutureCount >= 1, 'Sweep must activate future-dated membership when startDate arrives');
  const enrActivated = await BiometricEnrollment.findById(enrollment._id).lean();
  assert.equal(enrActivated.desiredAccessState, 'ALLOWED');

  // 7. Biometric-ineligible plan: active membership on ineligiblePlan denies biometric access
  await Membership.updateMany({ clientProfileId: member._id }, { $set: { status: 'EXPIRED', expiryDate: yesterday } });
  await Membership.create({
    tenantId: tenant._id,
    clientProfileId: member._id,
    branchId: branch._id,
    planId: ineligiblePlan._id,
    planName: ineligiblePlan.name,
    status: 'ACTIVE',
    startDate: yesterday,
    expiryDate: nextWeek,
    amount: 500,
  });
  const ineligibleSync = await biometricAccessControlService.syncDeviceUserAccess(member, { now });
  assert.equal(ineligibleSync.desiredAccessState, 'DENIED');
  assert.equal(ineligibleSync.accessDenialReason, 'PLAN_BIOMETRIC_INELIGIBLE');

  // 8. Migrated expired member with consentStatus: 'PENDING' -> revokes access WITHOUT changing consentStatus
  const migratedExpired = await ClientProfile.create({
    tenantId: tenant._id,
    branchId: branch._id,
    clientId: '9001',
    name: 'Migrated Expired',
    phone: '9876543999',
    status: 'ACTIVE',
  });
  await Membership.create({
    tenantId: tenant._id,
    clientProfileId: migratedExpired._id,
    branchId: branch._id,
    planId: eligiblePlan._id,
    planName: eligiblePlan.name,
    status: 'EXPIRED',
    startDate: new Date(now.getTime() - 40 * 86400000),
    expiryDate: yesterday,
    amount: 1500,
  });
  const migEnr = await BiometricEnrollment.create({
    tenantId: tenant._id,
    branchId: branch._id,
    clientProfileId: migratedExpired._id,
    assignedDeviceId: dev1._id,
    biometricUserId: '9001',
    status: 'EXISTING_ENROLLMENT_AWAITING_VERIFICATION',
    consentStatus: 'PENDING',
  });
  const migSync = await biometricAccessControlService.syncDeviceUserAccess(migratedExpired, { now });
  assert.equal(migSync.desiredAccessState, 'DENIED');
  assert.equal(migSync.queuedCommands.length, 1, 'Migrated expired member must receive REVOKE_ACCESS even with PENDING consent');
  const migEnrAfter = await BiometricEnrollment.findById(migEnr._id).lean();
  assert.equal(migEnrAfter.consentStatus, 'PENDING', 'Consent must never be fabricated as GRANTED');

  // 9. Staff/Employee remains unaffected by membership sweep
  const emp = await Employee.create({
    tenantId: tenant._id,
    branchId: branch._id,
    employeeId: 'EMP001',
    fullName: 'Staff Coach',
    phone: '9000000099',
    department: 'Training',
    designation: 'Coach',
    biometricUserId: '501',
    assignedDeviceId: dev1._id,
    employmentStatus: 'ACTIVE',
  });
  const empEnr = await BiometricEnrollment.create({
    tenantId: tenant._id,
    branchId: branch._id,
    subjectType: 'EMPLOYEE',
    employeeId: emp._id,
    assignedDeviceId: dev1._id,
    biometricUserId: '501',
    status: 'ENROLLED',
    consentStatus: 'GRANTED',
    accessState: 'ALLOWED',
  });
  await membershipEligibilityService.runMembershipExpirySweep({ now });
  const empEnrAfter = await BiometricEnrollment.findById(empEnr._id).lean();
  assert.equal(empEnrAfter.accessState, 'ALLOWED', 'Employee access must remain unaffected by membership sweep');

  // 10. Non-IST timezone offset resolution check
  assert.equal(getTzOffsetMinutes(new Date('2026-01-15T12:00:00Z'), 'Asia/Kolkata'), 330);
  assert.equal(getTzOffsetMinutes(new Date('2026-01-15T12:00:00Z'), 'America/New_York'), -300);
});
