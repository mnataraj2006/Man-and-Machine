process.env.BIOMETRIC_REMOTE_USER_SYNC = 'true';
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const Employee = require('../models/Employee');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricPinSequence = require('../models/BiometricPinSequence');
const MigrationStagingRecord = require('../models/MigrationStagingRecord');

const migrationController = require('../controllers/migrationController');
const { executeMigrationSession } = require('../services/migrationExecutionService');

const mockRes = () => {
  const out = { statusCode: 200, body: null };
  return {
    status(c) { out.statusCode = c; return this; },
    json(b) { out.body = b; return this; },
    _out: out,
  };
};

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    const tenant = await Tenant.create({ name: 'E2E Staff Gym', slug: 'e2e-staff-gym', ownerEmail: 'owner@e2e.local' });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main Branch', code: 'MAIN', city: 'Chennai' });
    const admin = await User.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Admin',
      email: 'admin@e2e.local',
      phone: '9876500050',
      password: 'Password123!',
      role: 'GYM_ADMIN',
    });

    const dev1 = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 501,
      deviceName: 'Staff Gate 1',
      model: 'ZKTeco Pro',
      serialNumber: 'SN-E2E-01',
      connectionType: 'BRIDGE_ADMS',
      communicationProtocol: 'ADMS',
      isActive: true,
      status: 'ONLINE',
      lastSeenAt: new Date(),
      capabilities: {
        supportsAdms: true,
        supportsRemoteUserSync: true,
        pinConstraints: { allowLeadingZeros: true, allowAlphanumeric: true },
      },
    });

    const dev2 = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 502,
      deviceName: 'Staff Gate 2',
      model: 'ZKTeco Pro',
      serialNumber: 'SN-E2E-02',
      connectionType: 'BRIDGE_ADMS',
      communicationProtocol: 'ADMS',
      isActive: true,
      status: 'ONLINE',
      lastSeenAt: new Date(),
      capabilities: {
        supportsAdms: true,
        supportsRemoteUserSync: true,
        pinConstraints: { allowLeadingZeros: true, allowAlphanumeric: true },
      },
    });

    const numericOnlyDev = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 503,
      deviceName: 'Numeric K30',
      model: 'K30',
      manufacturer: 'eSSL',
      serialNumber: 'SN-NUM-03',
      connectionType: 'BRIDGE_ADMS',
      communicationProtocol: 'ADMS',
      isActive: true,
      status: 'ONLINE',
      lastSeenAt: new Date(),
    });

    // 1. Create STAFF session via controller
    const createRes = mockRes();
    await migrationController.createSession(
      { user: admin, body: { name: 'Real CSV Flow', migrationType: 'STAFF', branchId: String(branch._id) } },
      createRes
    );
    assert.equal(createRes._out.statusCode, 201);
    const sessionId = createRes._out.body.session._id;

    // 2. Upload real CSV buffer with ONLY Full Name, Employee ID (S1, S2, S3, S10), Phone
    const csvText = [
      'Full Name,Employee ID,Phone',
      'Employee A,S1,9876500101',
      'Employee B,S2,9876500102',
      'Employee C,S3,9876500103',
      'Employee D,S10,9876500110',
    ].join('\n');

    const uploadRes = mockRes();
    await migrationController.uploadSourceFile(
      {
        user: admin,
        params: { id: String(sessionId) },
        body: { category: 'EMPLOYEES' },
        file: { buffer: Buffer.from(csvText, 'utf8'), originalname: 'staff_s_ids.csv' },
      },
      uploadRes
    );
    assert.equal(uploadRes._out.statusCode, 200);

    // 3. Verify staging records already preserved S1, S2, S3, S10 as both legacyEmployeeId AND biometricPin
    const staged = await MigrationStagingRecord.find({ sessionId, category: 'EMPLOYEES' }).sort({ rowIndex: 1 }).lean();
    assert.equal(staged.length, 4);
    assert.deepEqual(staged.map((s) => s.normalizedData.legacyEmployeeId), ['S1', 'S2', 'S3', 'S10']);
    assert.deepEqual(staged.map((s) => s.normalizedData.biometricPin), ['S1', 'S2', 'S3', 'S10']);

    // 4. Test numeric-only device conflict detection during restage
    await migrationController.updateMappingsAndConfig(
      {
        user: admin,
        params: { id: String(sessionId) },
        body: {
          config: {
            destinationBranchId: String(branch._id),
            staffBiometricMode: 'CREATE_NEW',
            selectedDeviceIds: [String(numericOnlyDev._id)],
            useEmployeeIdAsBiometricPin: true,
          },
        },
      },
      mockRes()
    );
    await migrationController.restageSession({ user: admin, params: { id: String(sessionId) }, body: {} }, mockRes());
    const conflictStaged = await MigrationStagingRecord.find({ sessionId, category: 'EMPLOYEES' }).lean();
    assert.ok(conflictStaged.every((s) => s.matchStatus === 'DEVICE_PIN_INCOMPATIBLE'));

    // Also verify default-capabilities eSSL X2008 accepts alphanumeric PINs (S1, S2, S3, S10)
    const defaultX2008 = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 504,
      deviceName: 'Entrance',
      model: 'X2008',
      manufacturer: 'eSSL',
      serialNumber: 'TD8D242100623',
      connectionType: 'BRIDGE_ADMS',
      communicationProtocol: 'ADMS',
      isActive: true,
      status: 'ONLINE',
      lastSeenAt: new Date(),
    });
    await migrationController.updateMappingsAndConfig(
      {
        user: admin,
        params: { id: String(sessionId) },
        body: { config: { selectedDeviceIds: [String(defaultX2008._id)] } },
      },
      mockRes()
    );
    await migrationController.restageSession({ user: admin, params: { id: String(sessionId) }, body: {} }, mockRes());
    const x2008Staged = await MigrationStagingRecord.find({ sessionId, category: 'EMPLOYEES' }).lean();
    assert.ok(x2008Staged.every((s) => s.matchStatus === 'NEW_MEMBER' && s.resolutionAction === 'CREATE_NEW'));

    // 5. Switch to compatible devices (dev1 + dev2), restage, preview, approve, and execute
    await migrationController.updateMappingsAndConfig(
      {
        user: admin,
        params: { id: String(sessionId) },
        body: {
          config: {
            destinationBranchId: String(branch._id),
            staffBiometricMode: 'CREATE_NEW',
            selectedDeviceIds: [String(dev1._id), String(dev2._id)],
            staffBiometricConsentConfirmed: true,
            useEmployeeIdAsBiometricPin: true,
          },
        },
      },
      mockRes()
    );
    await migrationController.restageSession({ user: admin, params: { id: String(sessionId) }, body: {} }, mockRes());
    await migrationController.generatePreview({ user: admin, params: { id: String(sessionId) } }, mockRes());
    await migrationController.approveSession({ user: admin, params: { id: String(sessionId) }, body: { note: 'OK' } }, mockRes());

    await executeMigrationSession({ sessionId, tenantId: tenant._id, actorUserId: admin._id });

    // 6. Verify Employee.employeeId AND Employee.biometricUserId are S1, S2, S3, S10
    const emps = await Employee.find({ tenantId: tenant._id }).lean();
    assert.equal(emps.length, 4);
    assert.deepEqual(emps.map((e) => e.employeeId).sort(), ['S1', 'S10', 'S2', 'S3']);
    assert.deepEqual(emps.map((e) => e.biometricUserId).sort(), ['S1', 'S10', 'S2', 'S3']);

    // 7. Verify BiometricPinSequence was NEVER touched
    assert.equal(await BiometricPinSequence.countDocuments({}), 0);

    // 8. Verify enrollments, mappings, sync jobs, and ADMS commands exist across BOTH devices (4 * 2 = 8)
    const [enrCount, mapCount, jobCount, cmdCount] = await Promise.all([
      BiometricEnrollment.countDocuments({ tenantId: tenant._id, subjectType: 'EMPLOYEE' }),
      BiometricUserMapping.countDocuments({ tenantId: tenant._id, subjectType: 'EMPLOYEE', status: 'ACTIVE' }),
      BiometricDeviceSyncJob.countDocuments({ tenantId: tenant._id, subjectType: 'EMPLOYEE' }),
      BiometricDeviceCommand.countDocuments({ tenantId: tenant._id, commandType: 'DATA_UPDATE_USERINFO' }),
    ]);
    assert.equal(enrCount, 8);
    assert.equal(mapCount, 8);
    assert.equal(jobCount, 8);
    assert.equal(cmdCount, 8);

    console.log('ALL E2E EMPLOYEE MIGRATION TESTS PASSED');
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
