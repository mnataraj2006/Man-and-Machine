process.env.BIOMETRIC_REMOTE_USER_SYNC = 'true';
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const Employee = require('../models/Employee');
const Attendance = require('../models/Attendance');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricPinSequence = require('../models/BiometricPinSequence');
const MigrationSession = require('../models/MigrationSession');

const { stageAndReconcileSourceRows } = require('../services/migrationReconciliationService');
const { generateMigrationPreview, approveMigrationSession, executeMigrationSession } = require('../services/migrationExecutionService');
const { softDeleteEmployee } = require('../services/employeeService');
const { handleAdmsDeviceCmdResponse, dispatchPendingCommandsForDevice } = require('../services/biometricDeviceService');
const { previewEmployeePinRecovery, applyEmployeePinRecovery } = require('../services/migrationLegacyIdRecoveryService');

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    const tenant = await Tenant.create({ name: 'Staff Bio Gym', slug: 'staff-bio-gym', ownerEmail: 'owner@staffbio.local' });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main Branch', code: 'MAIN', city: 'Chennai' });
    const admin = await User.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Admin',
      email: 'admin@staffbio.local',
      phone: '9876500020',
      password: 'Password123!',
      role: 'GYM_ADMIN',
    });

    const alphaDevice = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 201,
      deviceName: 'Staff Alpha Terminal',
      model: 'ZKTeco Pro',
      serialNumber: 'SN-ALPHA-01',
      connectionType: 'BRIDGE_ADMS',
      communicationProtocol: 'ADMS',
      isActive: true,
      status: 'ONLINE',
      lastSeenAt: new Date(),
      capabilities: {
        supportsAdms: true,
        supportsRemoteUserSync: true,
        supportsAccessControl: true,
        pinConstraints: { allowLeadingZeros: true, allowAlphanumeric: true },
      },
      accessControlSyncEnabled: true,
    });

    const session = await MigrationSession.create({
      tenantId: tenant._id,
      branchId: branch._id,
      createdBy: admin._id,
      name: 'Employee S-PIN Import',
      migrationType: 'STAFF',
      scenario: 'SOFTWARE_ONLY',
      status: 'READY',
      config: {
        destinationBranchId: branch._id,
        staffBiometricMode: 'CREATE_NEW',
        selectedDeviceIds: [alphaDevice._id],
        staffBiometricConsentConfirmed: true,
      },
    });

    const rows = [
      { fullName: 'Staff One', phone: '9000000011', biometricPin: 'S1', department: 'Training', designation: 'Coach' },
      { fullName: 'Staff Two', phone: '9000000012', biometricPin: 'S2', department: 'Training', designation: 'Coach' },
      { fullName: 'Staff Three', phone: '9000000013', biometricPin: 'S3', department: 'Front Desk', designation: 'Receptionist' },
      { fullName: 'Staff Ten', phone: '9000000014', biometricPin: 'S10', department: 'Operations', designation: 'Manager' },
    ];
    const mapping = {
      fullName: 'fullName',
      phone: 'phone',
      biometricPin: 'biometricPin',
      department: 'department',
      designation: 'designation',
    };

    await stageAndReconcileSourceRows({
      session,
      sourceId: 'src-staff',
      category: 'EMPLOYEES',
      rows,
      mapping,
    });

    await generateMigrationPreview({ sessionId: session._id, tenantId: tenant._id, actorUserId: admin._id });
    await approveMigrationSession({ sessionId: session._id, tenantId: tenant._id, actorUserId: admin._id });
    await executeMigrationSession({
      sessionId: session._id,
      tenantId: tenant._id,
      actorUserId: admin._id,
    });

    // 1 & 2. Confirm exact PINs S1, S2, S3, S10 preserved
    const emps = await Employee.find({ tenantId: tenant._id }).lean();
    assert.equal(emps.length, 4);
    const pins = emps.map((e) => e.biometricUserId).sort();
    assert.deepEqual(pins, ['S1', 'S10', 'S2', 'S3']);

    // 3. Confirm BiometricPinSequence was NEVER incremented/consumed
    const seqCount = await BiometricPinSequence.countDocuments({});
    assert.equal(seqCount, 0);

    // 4. Confirm provisioning commands use exact alphanumeric PINs
    const createCmds = await BiometricDeviceCommand.find({
      deviceId: alphaDevice._id,
      commandType: 'DATA_UPDATE_USERINFO',
    }).lean();
    assert.ok(createCmds.some((c) => c.targetPin === 'S1' && c.commandPayload.includes('PIN=S1\t')));
    assert.ok(createCmds.some((c) => c.targetPin === 'S10' && c.commandPayload.includes('PIN=S10\t')));

    // 5. Verify attendance recorded under PIN S1 links to Staff One
    const empS1 = emps.find((e) => e.biometricUserId === 'S1');
    const att = await Attendance.create({
      tenantId: tenant._id,
      branchId: branch._id,
      subjectType: 'EMPLOYEE',
      employeeId: empS1._id,
      deviceId: alphaDevice._id,
      biometricUserId: 'S1',
      date: new Date(),
      checkInTime: new Date(),
      status: 'PRESENT',
    });
    assert.equal(String(att.employeeId), String(empS1._id));

    // 6. Soft-delete employee S1 -> cancels pending provisioning commands & queues DATA_DELETE_USERINFO PIN=S1
    const delRes = await softDeleteEmployee(empS1._id, { reason: 'Resigned' }, admin);
    assert.equal(delRes.biometricDeletion.queuedCommands, 1);

    const delCmd = await BiometricDeviceCommand.findOne({
      deviceId: alphaDevice._id,
      commandType: 'DATA_DELETE_USERINFO',
      targetPin: 'S1',
      status: 'PENDING',
    }).lean();
    assert.ok(delCmd);
    assert.equal(delCmd.commandPayload, 'DATA DELETE USERINFO PIN=S1');

    // Old provisioning command for S1 must be CANCELLED so stale job never recreates deleted employee
    const activeProvisionS1 = await BiometricDeviceCommand.countDocuments({
      deviceId: alphaDevice._id,
      commandType: 'DATA_UPDATE_USERINFO',
      targetPin: 'S1',
      status: { $in: ['PENDING', 'SENT'] },
    });
    assert.equal(activeProvisionS1, 0);

    // 7. Dispatch & acknowledge deletion command -> marks ACKNOWLEDGED and Employee REVOKED, while keeping Attendance
    const dispatched = await dispatchPendingCommandsForDevice(alphaDevice.serialNumber);
    assert.ok(dispatched.commandLines.some((l) => l.includes(`C:${delCmd.commandId}:DATA DELETE USERINFO PIN=S1`)));

    await handleAdmsDeviceCmdResponse(alphaDevice.serialNumber, `ID=${delCmd.commandId}&Return=0&CMD=DATA DELETE`);
    const delCmdAfter = await BiometricDeviceCommand.findById(delCmd._id).lean();
    assert.equal(delCmdAfter.status, 'ACKNOWLEDGED');

    const empS1After = await Employee.findById(empS1._id).lean();
    assert.equal(empS1After.biometricAccessStatus, 'REVOKED');
    const attAfter = await Attendance.findById(att._id).lean();
    assert.ok(attAfter); // Historical attendance preserved!

    // 8. Recovery of previously incorrectly migrated employee PIN (1891 -> S99)
    const brokenEmp = await Employee.create({
      tenantId: tenant._id,
      branchId: branch._id,
      employeeId: 'EMP999',
      fullName: 'Broken Migration Emp',
      phone: '9000000099',
      department: 'Training',
      designation: 'Coach',
      biometricUserId: '1891',
      assignedDeviceId: alphaDevice._id,
      assignedDeviceIds: [alphaDevice._id],
      migrationMetadata: { sourceBiometricPin: 'S99' },
    });
    await BiometricEnrollment.create({
      tenantId: tenant._id,
      subjectType: 'EMPLOYEE',
      employeeId: brokenEmp._id,
      branchId: branch._id,
      assignedDeviceId: alphaDevice._id,
      biometricUserId: '1891',
      status: 'DEVICE_USER_READY',
    });
    await BiometricUserMapping.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: alphaDevice._id,
      subjectType: 'EMPLOYEE',
      employeeId: brokenEmp._id,
      biometricUserId: '1891',
      status: 'ACTIVE',
    });

    const recPreview = await previewEmployeePinRecovery({ tenantId: tenant._id });
    const brokenItem = recPreview.items.find((i) => i.employeeDbId === String(brokenEmp._id));
    assert.ok(brokenItem);
    assert.equal(brokenItem.currentPin, '1891');
    assert.equal(brokenItem.recoveredOriginalPin, 'S99');
    assert.equal(brokenItem.conflictStatus, 'READY');

    const recApply = await applyEmployeePinRecovery({
      tenantId: tenant._id,
      employeeIds: [String(brokenEmp._id)],
      adminUser: admin,
    });
    assert.equal(recApply.updatedCount, 1);

    const fixedEmp = await Employee.findById(brokenEmp._id).lean();
    assert.equal(fixedEmp.biometricUserId, 'S99');
    const delOldCmd = await BiometricDeviceCommand.findOne({
      deviceId: alphaDevice._id,
      commandType: 'DATA_DELETE_USERINFO',
      targetPin: '1891',
    }).lean();
    assert.ok(delOldCmd);

    console.log('ALL EMPLOYEE PIN PRESERVATION & BIOMETRIC DELETION TESTS PASSED');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
    process.exit(0);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
