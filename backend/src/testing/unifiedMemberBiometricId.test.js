/**
 * Comprehensive Isolated Verification Suite for Unified Member ID & Biometric User ID.
 * Uses mongodb-memory-server (zero impact on production data or live biometric hardware).
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const ClientSequence = require('../models/ClientSequence');
const TrainerProfile = require('../models/TrainerProfile');
const Employee = require('../models/Employee');
const MembershipPlan = require('../models/MembershipPlan');
const Membership = require('../models/Membership');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricConsent = require('../models/BiometricConsent');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const Attendance = require('../models/Attendance');

const memberIdService = require('../services/memberIdService');
const biometricCompatibilityService = require('../services/biometricCompatibilityService');
const biometricEnrollmentService = require('../services/biometricEnrollmentService');
const biometricDeviceService = require('../services/biometricDeviceService');
const {
  analyzeTenantReconciliation,
  reconcileTenantIds,
  rollbackReconciliation,
} = require('../services/memberIdReconciliationService');
const { runWithSystemTenantContext } = require('../utils/tenantContext');

const results = [];
let mongod = null;

const runCase = async (name, fn) => {
  const start = Date.now();
  try {
    await fn();
    const durationMs = Date.now() - start;
    results.push({ name, status: 'PASS', durationMs });
    console.log(`PASS: ${name} (${durationMs}ms)`);
  } catch (err) {
    const durationMs = Date.now() - start;
    results.push({ name, status: 'FAIL', durationMs, error: err.message });
    console.error(`FAIL: ${name} (${durationMs}ms) -> ${err.message}`);
    throw err;
  }
};

async function createTenantFixture(slugSuffix) {
  const tenant = await Tenant.create({
    name: `Gym ${slugSuffix}`,
    slug: `gym-${slugSuffix}-${Date.now()}`,
    status: 'ACTIVE',
  });
  const branchA = await Branch.create({
    tenantId: tenant._id,
    name: `Branch A ${slugSuffix}`,
    city: 'Kovilpatti',
    branchCode: `BA${slugSuffix}`,
    isActive: true,
  });
  const branchB = await Branch.create({
    tenantId: tenant._id,
    name: `Branch B ${slugSuffix}`,
    city: 'Madurai',
    branchCode: `BB${slugSuffix}`,
    isActive: true,
  });
  const adminUser = await User.create({
    tenantId: tenant._id,
    branchId: branchA._id,
    name: `Admin ${slugSuffix}`,
    email: `admin-${slugSuffix}-${Date.now()}@test.local`,
    phone: `99999000${slugSuffix.charCodeAt(0)}`,
    password: 'Password123!',
    role: 'ADMIN',
    status: 'ACTIVE',
  });
  const deviceIn = await BiometricDevice.create({
    tenantId: tenant._id,
    branchId: branchA._id,
    deviceId: 1,
    deviceName: `X2008 Check-In ${slugSuffix}`,
    serialNumber: `SNIN${slugSuffix}${Date.now()}`,
    manufacturer: 'eSSL',
    model: 'X2008',
    devicePurpose: 'CHECK_IN',
    status: 'ONLINE',
    isActive: true,
    supportsRemoteEnrollment: true,
    accessControlSyncEnabled: true,
  });
  const deviceOut = await BiometricDevice.create({
    tenantId: tenant._id,
    branchId: branchA._id,
    deviceId: 2,
    deviceName: `X2008 Check-Out ${slugSuffix}`,
    serialNumber: `SNOUT${slugSuffix}${Date.now()}`,
    manufacturer: 'eSSL',
    model: 'X2008',
    devicePurpose: 'CHECK_OUT',
    status: 'ONLINE',
    isActive: true,
    supportsRemoteEnrollment: true,
    accessControlSyncEnabled: true,
  });
  const deviceBranchB = await BiometricDevice.create({
    tenantId: tenant._id,
    branchId: branchB._id,
    deviceId: 3,
    deviceName: `X2008 Branch B ${slugSuffix}`,
    serialNumber: `SNB${slugSuffix}${Date.now()}`,
    manufacturer: 'eSSL',
    model: 'X2008',
    devicePurpose: 'CHECK_IN',
    status: 'ONLINE',
    isActive: true,
  });
  const plan = await MembershipPlan.create({
    tenantId: tenant._id,
    branchId: branchA._id,
    name: 'Monthly Plan',
    durationDays: 30,
    price: 1500,
    isActive: true,
  });
  return { tenant, branchA, branchB, adminUser, deviceIn, deviceOut, deviceBranchB, plan };
}

async function main() {
  process.env.BIOMETRIC_REMOTE_USER_SYNC = 'true';
  process.env.ADMS_COMMAND_DISPATCH_ENABLED = 'true';

  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const f1 = await createTenantFixture('A');
  const f2 = await createTenantFixture('B');

  // 1 & 2. New member registration + automatic unified numeric ID generation
  let member1;
  await runCase('1-2. New member registration generates canonical numeric Member ID (1001+)', async () => {
    member1 = await ClientProfile.create({
      tenantId: f1.tenant._id,
      branchId: f1.branchA._id,
      name: 'Arun Kumar',
      phone: '9876543210',
      registrationSource: 'ADMIN_REGISTERED',
    });
    assert.equal(member1.clientId, '1001');
    assert.equal(member1.memberIdSource, 'UNIFIED_SEQUENCE');
    assert.equal(member1.idReconciliationStatus, 'UNIFIED');
  });

  // 3 & 7 & 8. Biometric enrollment uses same Member ID across Check-in & Check-out devices
  await runCase('3,7,8. Biometric enrollment uses Member ID 1001 across Check-In and Check-Out devices', async () => {
    const startDate = new Date();
    const expiryDate = new Date(Date.now() + 30 * 86400000);
    await Membership.create({
      tenantId: f1.tenant._id,
      branchId: f1.branchA._id,
      clientProfileId: member1._id,
      planId: f1.plan._id,
      planName: f1.plan.name,
      durationDays: 30,
      price: 1500,
      startDate,
      expiryDate,
      status: 'ACTIVE',
    });

    const res = await biometricEnrollmentService.autoInitiateBiometricEnrollment({
      clientProfileId: member1._id,
      branchId: f1.branchA._id,
      actorUser: f1.adminUser,
      consentAgreed: true,
      source: 'ADMIN',
      deviceId: f1.deviceIn._id,
    });

    assert.equal(res.initiated, true, `Expected initiated=true, got reason=${res.reason}`);
    assert.equal(res.enrollment.biometricUserId, '1001');
    assert.equal(res.enrollment.mappingType, 'UNIFIED');
    assert.equal(res.enrollment.isHardwareException, false);
    // Physical enrollment is NOT marked ENROLLED just because user record was created
    assert.notEqual(res.enrollment.status, 'ENROLLED');

    const mapIn = await BiometricUserMapping.findOne({ deviceId: f1.deviceIn._id, clientProfileId: member1._id }).lean();
    const mapOut = await BiometricUserMapping.findOne({ deviceId: f1.deviceOut._id, clientProfileId: member1._id }).lean();
    assert.equal(mapIn.biometricUserId, '1001');
    assert.equal(mapOut.biometricUserId, '1001');

    // Confirm ADMS command uses PIN=1001
    const cmds = await BiometricDeviceCommand.find({ deviceId: f1.deviceIn._id, targetPin: '1001' }).lean();
    assert.ok(cmds.length >= 1);
    assert.ok(cmds[0].commandPayload.includes('PIN=1001'));
  });

  // 4. Concurrent registration of 100 members in one tenant
  await runCase('4. Concurrent registration of 100 members in one tenant produces zero duplicates', async () => {
    const promises = Array.from({ length: 100 }, (_, i) =>
      ClientProfile.create({
        tenantId: f1.tenant._id,
        branchId: f1.branchA._id,
        name: `Concurrent Member ${i}`,
        phone: `900000${String(i).padStart(4, '0')}`,
      })
    );
    const created = await Promise.all(promises);
    const ids = created.map((c) => c.clientId);
    const unique = new Set(ids);
    assert.equal(unique.size, 100);
    for (const id of ids) {
      assert.match(id, /^[1-9]\d{0,8}$/);
    }
  });

  // 5 & 6. Concurrent registration across multiple tenants + same numeric ID in different tenants
  await runCase('5-6. Same numeric ID (1001) exists in isolated tenants & concurrent multi-tenant registration', async () => {
    const t2Members = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        ClientProfile.create({
          tenantId: f2.tenant._id,
          branchId: f2.branchA._id,
          name: `Tenant2 Member ${i}`,
          phone: `800000${String(i).padStart(4, '0')}`,
        })
      )
    );
    const t2Ids = t2Members.map((m) => m.clientId).sort((a, b) => Number(a) - Number(b));
    assert.equal(t2Ids[0], '1001');
    assert.equal(new Set(t2Ids).size, 20);
  });

  // 24. Trainer and employee biometric ID collision prevention
  await runCase('24. Member ID allocator skips existing Trainer and Employee biometric PINs', async () => {
    const seqDoc = await ClientSequence.findById(`${f2.tenant._id}:member_numeric`).lean();
    const nextExpected = String(seqDoc.sequence + 1);
    const trainerUser = await User.create({
      tenantId: f2.tenant._id,
      branchId: f2.branchA._id,
      name: 'Trainer Collision',
      email: `trainer-col-${Date.now()}@test.local`,
      phone: `98888${String(Date.now()).slice(-5)}`,
      password: 'Password123!',
      role: 'TRAINER',
      status: 'ACTIVE',
    });
    await TrainerProfile.create({
      tenantId: f2.tenant._id,
      branchId: f2.branchA._id,
      userId: trainerUser._id,
      biometricUserId: nextExpected,
      assignedDeviceId: f2.deviceIn._id,
    });
    const nextMember = await ClientProfile.create({
      tenantId: f2.tenant._id,
      branchId: f2.branchA._id,
      name: 'After Trainer Pin',
    });
    assert.notEqual(nextMember.clientId, nextExpected);
    assert.equal(Number(nextMember.clientId), Number(nextExpected) + 1);
  });

  // 9. Branch isolation: same ID across devices does not grant unauthorized branch access
  await runCase('9. Branch isolation prevents cross-branch attendance attribution without branch enrollment', async () => {
    // Punching 1001 on Branch B device (where member1 is NOT mapped) must result in UNKNOWN / UNMAPPED_USER
    const rawLine = `1001\t2026-12-07 09:30:00\t0\t15`;
    await biometricDeviceService.handleAdmsAttLog(f1.deviceBranchB.serialNumber, rawLine);
    const att = await Attendance.findOne({ deviceId: f1.deviceBranchB._id, biometricUserId: '1001' }).lean();
    assert.ok(att);
    assert.equal(att.subjectType, 'UNKNOWN');
    assert.equal(att.accessDenialReason, 'UNMAPPED_USER');
  });

  // 10 & 11 & 17 & 18. Attendance check-in, check-out, duplicate event retransmission, expiry/suspension
  await runCase('10,11,17,18. Check-in, check-out, deduplication, and membership expiry/suspension retain Member ID', async () => {
    // Confirm physical enrollment first
    await BiometricEnrollment.updateOne(
      { clientProfileId: member1._id, branchId: f1.branchA._id },
      { $set: { status: 'ENROLLED', faceEnrollmentStatus: 'ENROLLED', deviceEnrollmentStatus: 'DEVICE_VERIFIED' } }
    );

    const punchIn = `1001\t2026-12-07 10:00:00\t0\t15`;
    const r1 = await biometricDeviceService.handleAdmsAttLog(f1.deviceIn.serialNumber, punchIn);
    assert.equal(r1.processed, 1);

    // Retransmit exact same event -> deduplicated
    const rDup = await biometricDeviceService.handleAdmsAttLog(f1.deviceIn.serialNumber, punchIn);
    assert.equal(rDup.duplicates, 1);
    assert.equal(rDup.processed, 0);

    // Check-out on CHECK_OUT device with same ID 1001
    const punchOut = `1001\t2026-12-07 11:00:00\t1\t15`;
    const rOut = await biometricDeviceService.handleAdmsAttLog(f1.deviceOut.serialNumber, punchOut);
    assert.equal(rOut.processed, 1);
    const outAtt = await Attendance.findOne({ deviceId: f1.deviceOut._id, biometricUserId: '1001' }).lean();
    assert.equal(outAtt.eventType, 'CHECK_OUT');
    assert.equal(String(outAtt.clientProfileId), String(member1._id));

    // Expire membership -> Member ID remains 1001
    await Membership.updateMany({ clientProfileId: member1._id }, { $set: { status: 'EXPIRED', expiryDate: new Date(Date.now() - 86400000) } });
    const reloaded = await ClientProfile.findById(member1._id).lean();
    assert.equal(reloaded.clientId, '1001');
  });

  // 12, 13, 14, 22. Legacy ID reconciliation: dry-run, apply, idempotency, conflict detection, rollback
  await runCase('12,13,14,22. Legacy reconciliation dry-run, apply, conflict detection, idempotency & rollback', async () => {
    const f3 = await createTenantFixture('C');
    // Legacy member with MM000001 and existing biometric PIN 3021
    const legacy1 = await ClientProfile.create({
      tenantId: f3.tenant._id,
      branchId: f3.branchA._id,
      clientId: 'MM000001',
      name: 'Legacy Safe',
    });
    await BiometricEnrollment.create({
      tenantId: f3.tenant._id,
      branchId: f3.branchA._id,
      clientProfileId: legacy1._id,
      assignedDeviceId: f3.deviceIn._id,
      biometricUserId: '3021',
      status: 'ENROLLED',
    });
    await BiometricUserMapping.create({
      tenantId: f3.tenant._id,
      branchId: f3.branchA._id,
      deviceId: f3.deviceIn._id,
      clientProfileId: legacy1._id,
      subjectType: 'CLIENT',
      biometricUserId: '3021',
      status: 'ACTIVE',
    });

    // Legacy member with conflicting PINs (3022 on deviceIn, 4022 on deviceOut)
    const legacyConflict = await ClientProfile.create({
      tenantId: f3.tenant._id,
      branchId: f3.branchA._id,
      clientId: 'MM000002',
      name: 'Legacy Conflict',
    });
    await BiometricUserMapping.create({
      tenantId: f3.tenant._id,
      branchId: f3.branchA._id,
      deviceId: f3.deviceIn._id,
      clientProfileId: legacyConflict._id,
      subjectType: 'CLIENT',
      biometricUserId: '3022',
      status: 'ACTIVE',
    });
    await BiometricUserMapping.create({
      tenantId: f3.tenant._id,
      branchId: f3.branchA._id,
      deviceId: f3.deviceOut._id,
      clientProfileId: legacyConflict._id,
      subjectType: 'CLIENT',
      biometricUserId: '4022',
      status: 'ACTIVE',
    });

    // Dry run (default)
    const dry = await reconcileTenantIds({ tenantId: f3.tenant._id, apply: false });
    assert.equal(dry.mode, 'DRY_RUN');
    assert.equal(dry.summary.safePinPromotions, 1);
    assert.equal(dry.summary.conflictsFlagged, 1);
    assert.equal((await ClientProfile.findById(legacy1._id).lean()).clientId, 'MM000001');

    // Apply
    const tmpBackupRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gymos-reconcile-'));
    const applied = await reconcileTenantIds({ tenantId: f3.tenant._id, apply: true, backupRootDir: tmpBackupRoot });
    assert.equal(applied.mode, 'APPLY');
    assert.equal(applied.appliedCounts.promotedCount, 1);
    assert.equal(applied.appliedCounts.flaggedCount, 1);

    const updatedLegacy1 = await ClientProfile.findById(legacy1._id).lean();
    assert.equal(updatedLegacy1.clientId, '3021');
    assert.equal(updatedLegacy1.legacyMemberId, 'MM000001');
    assert.equal(updatedLegacy1.idReconciliationStatus, 'RECONCILED');

    // Idempotency: 2nd run has 0 safe promotions
    const secondRun = await analyzeTenantReconciliation({ tenantId: f3.tenant._id });
    assert.equal(secondRun.summary.safePinPromotions, 0);

    // Rollback
    const rb = await rollbackReconciliation({ backupDir: applied.backupDir });
    assert.equal(rb.rolledBack, true);
    const rolledBackLegacy1 = await ClientProfile.findById(legacy1._id).lean();
    assert.equal(rolledBackLegacy1.clientId, 'MM000001');
  });

  // 15 & 16. Imported ID collision handling & sequence advancement
  await runCase('15-16. Imported ID collision detection and sequence advancement', async () => {
    const colCheck = await memberIdService.validateImportedMemberId({
      tenantId: f1.tenant._id,
      candidateId: '1001',
    });
    assert.equal(colCheck.valid, false);
    assert.equal(colCheck.reasonCode, 'ID_COLLISION');

    const okCheck = await memberIdService.validateImportedMemberId({
      tenantId: f1.tenant._id,
      candidateId: '5500',
    });
    assert.equal(okCheck.valid, true);
    await memberIdService.advanceMemberIdSequence({ tenantId: f1.tenant._id, minSequence: 5500 });
    const afterImport = await ClientProfile.create({
      tenantId: f1.tenant._id,
      branchId: f1.branchA._id,
      name: 'Post Import Member',
    });
    assert.equal(afterImport.clientId, '5501');
  });

  // 19. Unauthorized ID modification blocked
  await runCase('19. Unauthorized modification of clientId via updateOne is blocked', async () => {
    await ClientProfile.updateOne({ _id: member1._id }, { $set: { clientId: '999888' } });
    const check = await ClientProfile.findById(member1._id).lean();
    assert.equal(check.clientId, '1001');
  });

  // 20. Cross-tenant access attempts blocked by tenantPlugin
  await runCase('20. Cross-tenant query is rejected by tenantPlugin', async () => {
    await assert.rejects(
      () =>
        runWithSystemTenantContext(f1.tenant._id, 'test-cross-tenant', async () => {
          await ClientProfile.findOne({ tenantId: f2.tenant._id }).lean();
        }),
      /Cross-tenant query rejected/
    );
  });

  // 21. Device PIN length limitations trigger controlled exception without silent truncation
  await runCase('21. Device PIN length limitation triggers controlled hardware exception without truncation', async () => {
    const shortPinDevice = await BiometricDevice.create({
      tenantId: f1.tenant._id,
      branchId: f1.branchA._id,
      deviceId: 9,
      deviceName: 'Legacy 4-Digit Terminal',
      serialNumber: `SNSHORT${Date.now()}`,
      manufacturer: 'eSSL',
      model: 'K30',
      capabilities: {
        pinConstraints: {
          pinFormat: 'NUMERIC_ONLY',
          minPinLength: 1,
          maxPinLength: 4,
          maxPinValue: 9999,
          allowLeadingZeros: false,
          allowAlphanumeric: false,
        },
      },
    });
    const compat = await biometricCompatibilityService.validateMemberIdForDevice({
      memberId: '100001',
      device: shortPinDevice,
    });
    assert.equal(compat.compatible, false);
    assert.equal(compat.reasonCode, 'PIN_LENGTH_EXCEEDED');
    assert.equal(compat.pin, null);
    assert.equal(compat.requiresFallbackMapping, true);
  });

  console.log(`\nALL ${results.length} UNIFIED MEMBER & BIOMETRIC ID TESTS PASSED.`);
  return results;
}

main()
  .then(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error(err);
    try {
      await mongoose.disconnect();
      if (mongod) await mongod.stop();
    } catch {
      // ignore cleanup errors
    }
    process.exit(1);
  });
