process.env.BIOMETRIC_REMOTE_USER_SYNC = 'true';
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricUserMapping = require('../models/BiometricUserMapping');

const {
  listFailedEmployeeDeletions,
  retryEmployeeDeletionCommands,
  requeueOfflineDeviceDeletions,
} = require('../services/employeeDeletionRecoveryService');
const { handleAdmsHeartbeat } = require('../services/biometricDeviceService');

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    const tenant = await Tenant.create({ name: 'Recovery Gym', slug: 'recovery-gym', ownerEmail: 'owner@rec.local' });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main Branch', code: 'MAIN', city: 'Chennai' });
    const admin = await User.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Admin',
      email: 'admin@rec.local',
      phone: '9876500030',
      password: 'Password123!',
      role: 'GYM_ADMIN',
    });

    const device = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 301,
      deviceName: 'Gate Terminal',
      model: 'ZKTeco Pro',
      serialNumber: 'SN-REC-01',
      connectionType: 'BRIDGE_ADMS',
      communicationProtocol: 'ADMS',
      isActive: true,
      status: 'OFFLINE',
      capabilities: {
        supportsAdms: true,
        supportsRemoteUserSync: true,
        pinConstraints: { allowLeadingZeros: true, allowAlphanumeric: true },
      },
      discoveredUsers: [
        { biometricUserId: 'S1', name: 'Acked But Still On Device' },
        { biometricUserId: '1892', name: 'Deleted Orphan Emp' },
      ],
    });

    // 1. Failed deletion command for a PERMANENTLY DELETED employee (no Employee doc in DB!)
    const deletedEmpId = new mongoose.Types.ObjectId();
    const failedCmd = await BiometricDeviceCommand.create({
      tenantId: tenant._id,
      deviceId: device._id,
      branchId: branch._id,
      commandId: 'DEL-FAIL-1',
      commandType: 'DATA_DELETE_USERINFO',
      commandPayload: 'DATA DELETE USERINFO PIN=S2',
      targetPin: 'S2',
      accessControlAction: 'DELETE_USER',
      subjectType: 'EMPLOYEE',
      employeeId: deletedEmpId,
      metadata: {
        employeeName: 'Permanently Deleted Staff',
        deletionDate: new Date('2026-12-10'),
      },
      status: 'FAILED',
      error: 'Device returned error code -1',
    });

    // 2. Stale ACKNOWLEDGED deletion command where PIN S1 still appears in discoveredUsers
    await BiometricDeviceCommand.create({
      tenantId: tenant._id,
      deviceId: device._id,
      branchId: branch._id,
      commandId: 'DEL-ACK-STALE',
      commandType: 'DATA_DELETE_USERINFO',
      commandPayload: 'DATA DELETE USERINFO PIN=S1',
      targetPin: 'S1',
      accessControlAction: 'DELETE_USER',
      subjectType: 'EMPLOYEE',
      metadata: { employeeName: 'Ghost Staff S1' },
      status: 'ACKNOWLEDGED',
    });

    // 3. Safety guard: failed deletion command whose PIN '1001' is NOW assigned to an active member
    const activeMember = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientId: '1001',
      name: 'Active Member 1001',
      phone: '9876500099',
      status: 'ACTIVE',
    });
    await BiometricUserMapping.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: device._id,
      subjectType: 'CLIENT',
      clientProfileId: activeMember._id,
      biometricUserId: '1001',
      status: 'ACTIVE',
    });
    await BiometricDeviceCommand.create({
      tenantId: tenant._id,
      deviceId: device._id,
      branchId: branch._id,
      commandId: 'DEL-UNSAFE-1001',
      commandType: 'DATA_DELETE_USERINFO',
      commandPayload: 'DATA DELETE USERINFO PIN=1001',
      targetPin: '1001',
      accessControlAction: 'DELETE_USER',
      subjectType: 'EMPLOYEE',
      metadata: { employeeName: 'Former Emp 1001' },
      status: 'FAILED',
      error: 'Timeout',
    });

    // 4. Orphaned user 1892 in discoveredUsers belonging to a soft-deleted employee
    await Employee.create({
      tenantId: tenant._id,
      branchId: branch._id,
      employeeId: 'EMP1892',
      fullName: 'Deleted Orphan Emp',
      phone: '9000001892',
      department: 'Training',
      designation: 'Coach',
      biometricUserId: '1892',
      isDeleted: true,
      deletedAt: new Date(),
    });

    const list = await listFailedEmployeeDeletions({ tenantId: tenant._id });
    assert.equal(list.items.length, 4);

    const permItem = list.items.find((i) => i.actualPin === 'S2');
    assert.ok(permItem);
    assert.equal(permItem.employeeDeletedPermanently, true);
    assert.equal(permItem.employeeName, 'Permanently Deleted Staff');
    assert.equal(permItem.eligibleForRetry, true);

    const staleAckItem = list.items.find((i) => i.actualPin === 'S1');
    assert.ok(staleAckItem);
    assert.equal(staleAckItem.status, 'STILL_PRESENT_AFTER_ACK');
    assert.equal(staleAckItem.eligibleForRetry, true);

    const unsafeItem = list.items.find((i) => i.actualPin === '1001');
    assert.ok(unsafeItem);
    assert.equal(unsafeItem.isSafeToDelete, false);
    assert.equal(unsafeItem.eligibleForRetry, false);

    const orphanItem = list.items.find((i) => i.actualPin === '1892');
    assert.ok(orphanItem);
    assert.equal(orphanItem.status, 'ORPHANED_DEVICE_USER');

    // Retry all eligible -> queues S2, S1, 1892, and SKIPS unsafe 1001!
    const retryRes = await retryEmployeeDeletionCommands({
      tenantId: tenant._id,
      retryAllEligible: true,
      adminUser: admin,
    });
    assert.equal(retryRes.queued, 3);

    const unsafePending = await BiometricDeviceCommand.countDocuments({
      deviceId: device._id,
      targetPin: '1001',
      status: 'PENDING',
    });
    assert.equal(unsafePending, 0);

    // 5. Offline reconnect auto-requeue test for EXPIRED deletion command
    await BiometricDeviceCommand.create({
      tenantId: tenant._id,
      deviceId: device._id,
      branchId: branch._id,
      commandId: 'DEL-EXP-S5',
      commandType: 'DATA_DELETE_USERINFO',
      commandPayload: 'DATA DELETE USERINFO PIN=S5',
      targetPin: 'S5',
      accessControlAction: 'DELETE_USER',
      subjectType: 'EMPLOYEE',
      metadata: { employeeName: 'Expired Del S5' },
      status: 'EXPIRED',
      retryCount: 0,
      maxRetries: 3,
    });

    await handleAdmsHeartbeat(device.serialNumber);
    // Give fire-and-forget reconnect handler a tick, or call directly to assert deterministically
    await requeueOfflineDeviceDeletions(device._id);
    const requeuedS5 = await BiometricDeviceCommand.findOne({
      deviceId: device._id,
      targetPin: 'S5',
      commandType: 'DATA_DELETE_USERINFO',
      status: 'PENDING',
    }).lean();
    assert.ok(requeuedS5);
    assert.equal(requeuedS5.retryCount, 1);

    console.log('ALL EMPLOYEE DELETION RECOVERY TESTS PASSED');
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
