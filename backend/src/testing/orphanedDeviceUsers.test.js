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
  fetchFreshDeviceUsers,
  getReconciledDeviceUsers,
  deletePhysicalDeviceUsers,
} = require('../services/deviceUserInventoryService');
const { handleAdmsOperLog } = require('../services/biometricDeviceService');

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    const tenantA = await Tenant.create({ name: 'Gym A', slug: 'gym-a', ownerEmail: 'a@gym.local' });
    const tenantB = await Tenant.create({ name: 'Gym B', slug: 'gym-b', ownerEmail: 'b@gym.local' });
    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Branch A', code: 'BRA', city: 'Chennai' });
    const adminA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Admin A',
      email: 'admina@gym.local',
      phone: '9876500040',
      password: 'Password123!',
      role: 'GYM_ADMIN',
    });

    const device = await BiometricDevice.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      deviceId: 401,
      deviceName: 'Main Door',
      model: 'X2008',
      manufacturer: 'eSSL',
      serialNumber: 'SN-ORPHAN-01',
      connectionType: 'BRIDGE_ADMS',
      communicationProtocol: 'ADMS',
      isActive: true,
      status: 'ONLINE',
      lastSeenAt: new Date(),
      capabilities: { supportsAdms: true, supportsRemoteUserSync: true },
    });

    // Active member (1001), active employee (2001)
    const member = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientId: '1001',
      name: 'Active Member',
      phone: '9876500041',
      status: 'ACTIVE',
    });
    const emp = await Employee.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      employeeId: 'EMP2001',
      fullName: 'Active Staff',
      phone: '9876500042',
      department: 'Training',
      designation: 'Coach',
      biometricUserId: '2001',
    });
    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      deviceId: device._id,
      subjectType: 'CLIENT',
      clientProfileId: member._id,
      biometricUserId: '1001',
      status: 'ACTIVE',
    });

    // Historical provisioning command for permanently deleted employee (PIN 1891 — no Employee doc exists!)
    await BiometricDeviceCommand.create({
      tenantId: tenantA._id,
      deviceId: device._id,
      branchId: branchA._id,
      commandId: 'OLD-PROV-1891',
      commandType: 'DATA_UPDATE_USERINFO',
      commandPayload: 'DATA UPDATE USERINFO PIN=1891\tName=Deleted Legacy Staff\tPrivilege=0\tGrp=1',
      targetPin: '1891',
      status: 'ACKNOWLEDGED',
    });

    // 1. Fetch users from device queues DATA_QUERY_USERINFO
    const fetchRes = await fetchFreshDeviceUsers({ deviceId: device._id, tenantId: tenantA._id, adminUser: adminA });
    assert.equal(fetchRes.queued, true);

    // 2. Simulate ADMS OPERLOG returning 5 users (1001, 2001, 1891, 9999 unlinked, 1 admin)
    await handleAdmsOperLog(
      device.serialNumber,
      [
        'USER PIN=1001\tName=Active Member\tPri=0',
        'USER PIN=2001\tName=Active Staff\tPri=0',
        'USER PIN=1891\tName=Deleted Legacy Staff\tPri=0',
        'USER PIN=9999\tName=External Walkin\tPri=0',
        'USER PIN=1\tName=Device Admin\tPri=14',
      ].join('\n')
    );

    // 3. Reconcile & verify classifications
    const rec = await getReconciledDeviceUsers({ deviceId: device._id, tenantId: tenantA._id });
    assert.ok(rec.device.lastInventoryFetchedAt);
    assert.equal(rec.counts.LINKED_MEMBER, 1);
    assert.equal(rec.counts.LINKED_EMPLOYEE, 1);
    assert.equal(rec.counts.DELETED_ACCOUNT, 1);
    assert.equal(rec.counts.UNLINKED_DEVICE_USER, 1);
    assert.equal(rec.counts.PROTECTED_ADMIN, 1);

    const orphan1891 = rec.users.find((u) => u.pin === '1891');
    assert.equal(orphan1891.classification, 'DELETED_ACCOUNT');
    assert.equal(orphan1891.canSelectForDeletion, true);

    // 4. Tenant isolation: Tenant B cannot access Tenant A's device
    await assert.rejects(
      () => getReconciledDeviceUsers({ deviceId: device._id, tenantId: tenantB._id }),
      /not found/i
    );

    // 5. Direct physical deletion blocks active users, admins, and unlinked (without override), while deleting 1891!
    const delRes = await deletePhysicalDeviceUsers({
      deviceId: device._id,
      tenantId: tenantA._id,
      pins: ['1891', '1001', '2001', '1', '9999'],
      allowUnlinked: false,
      confirmed: true,
      adminUser: adminA,
    });
    assert.equal(delRes.queued, 1); // Only 1891!
    assert.equal(delRes.blocked, 4);

    const delCmd1891 = await BiometricDeviceCommand.findOne({
      deviceId: device._id,
      commandType: 'DATA_DELETE_USERINFO',
      targetPin: '1891',
      status: 'PENDING',
    }).lean();
    assert.ok(delCmd1891);
    assert.equal(delCmd1891.commandPayload, 'DATA DELETE USERINFO PIN=1891');

    console.log('ALL ORPHANED DEVICE USER RECOVERY TESTS PASSED');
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
