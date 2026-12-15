process.env.BIOMETRIC_REMOTE_USER_SYNC_ENABLED = 'true';
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const Membership = require('../models/Membership');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');

const {
  getMemberBiometrics360,
  syncMemberBiometrics360,
} = require('../controllers/memberProfile360Controller');
const { verifyAndReconcileEnrollment } = require('../services/biometricDeviceService');

const mockRes = () => {
  const out = { statusCode: 200, body: null };
  return {
    status(c) {
      out.statusCode = c;
      return this;
    },
    json(b) {
      out.body = b;
      return this;
    },
    _out: out,
  };
};

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    const tenant = await Tenant.create({ name: 'Bio Gym', slug: 'bio-gym', ownerEmail: 'owner@biogym.local' });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main Branch', code: 'MAIN', city: 'Chennai' });
    const admin = await User.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Gym Admin',
      email: 'admin@biogym.local',
      phone: '9876500010',
      password: 'Password123!',
      role: 'GYM_ADMIN',
    });

    const onlineDevice = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 101,
      deviceName: 'Front Gate',
      model: 'eSSL X2008',
      serialNumber: 'SN-ONLINE-01',
      connectionType: 'BRIDGE_ADMS',
      communicationProtocol: 'ADMS',
      capabilities: { supportsRemoteUserSync: true, supportsAccessControl: true, allowLeadingZeros: true },
      isActive: true,
      status: 'ONLINE',
      lastSeenAt: new Date(),
      lastDeviceHeartbeatAt: new Date(),
      accessControlSyncEnabled: true,
    });

    const offlineDevice = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 102,
      deviceName: 'Back Door',
      model: 'eSSL X2008',
      serialNumber: 'SN-OFFLINE-01',
      connectionType: 'BRIDGE_ADMS',
      communicationProtocol: 'ADMS',
      capabilities: { supportsRemoteUserSync: true, supportsAccessControl: true, allowLeadingZeros: true },
      isActive: true,
      status: 'OFFLINE',
      lastSeenAt: new Date(Date.now() - 3600 * 1000),
      accessControlSyncEnabled: true,
    });

    // Migrated active member with original PIN '1288' (different from clientId '5001')
    const migratedMember = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientId: '5001',
      legacyMemberId: 'LEG-1288',
      name: 'Migrated Member',
      phone: '9876543211',
      status: 'ACTIVE',
    });

    await Membership.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: migratedMember._id,
      planName: 'Annual Plan',
      startDate: new Date(Date.now() - 86400000),
      expiryDate: new Date(Date.now() + 30 * 86400000),
      status: 'ACTIVE',
    });

    await BiometricUserMapping.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: onlineDevice._id,
      clientProfileId: migratedMember._id,
      biometricUserId: '1288',
      status: 'ACTIVE',
    });

    await BiometricEnrollment.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: migratedMember._id,
      subjectType: 'CLIENT',
      assignedDeviceId: onlineDevice._id,
      biometricUserId: '1288',
      status: 'ENROLLED',
      fingerprintEnrollmentStatus: 'ENROLLED',
      consentStatus: 'GRANTED',
    });

    // 1. Check getMemberBiometrics360 PIN consistency & accurate statuses
    const reqGet = { user: admin, params: { id: String(migratedMember._id) } };
    const resGet = mockRes();
    await getMemberBiometrics360(reqGet, resGet, (err) => { throw err; });

    assert.equal(resGet._out.statusCode, 200);
    assert.equal(resGet._out.body.biometricPin, '1288');
    assert.equal(resGet._out.body.pinConflict, false);
    assert.equal(resGet._out.body.membershipEligibility.eligible, true);
    assert.equal(resGet._out.body.devices.length, 1);
    const devCard = resGet._out.body.devices[0];
    assert.equal(devCard.connectivity.connectivityState, 'ONLINE');
    assert.equal(devCard.biometricPin, '1288');
    assert.equal(devCard.userSyncStatus, 'MAPPING_ONLY'); // Not falsely "SYNCHRONIZED" just because mapping is ACTIVE
    assert.equal(devCard.enrollment.fingerprintStatus, 'ENROLLED');
    assert.equal(devCard.enrollment.faceStatus, 'NOT_VERIFIED'); // Not falsely "Not enrolled"

    // 2. Individual syncMemberBiometrics360 works without bulk memberIds & preserves '1288'
    const resSync = mockRes();
    await syncMemberBiometrics360({ user: admin, params: { id: String(migratedMember._id) }, body: {} }, resSync, (err) => { throw err; });
    assert.equal(resSync._out.statusCode, 200);
    assert.equal(resSync._out.body.biometricPin, '1288');
    if (resSync._out.body.queued !== 1) console.log('SYNC BODY:', JSON.stringify(resSync._out.body));
    assert.equal(resSync._out.body.queued, 1);

    const cmds = await BiometricDeviceCommand.find({ tenantId: tenant._id }).lean();
    assert.ok(cmds.length >= 1);
    assert.ok(cmds.some((c) => c.targetPin === '1288' || String(c.commandPayload || '').includes('PIN=1288')));

    // 3. Verify enrollment on offline device reports DEVICE_OFFLINE
    const offlineMember = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientId: '5002',
      name: 'Offline Member',
      phone: '9876543212',
      status: 'ACTIVE',
    });
    await BiometricEnrollment.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: offlineMember._id,
      subjectType: 'CLIENT',
      assignedDeviceId: offlineDevice._id,
      biometricUserId: '5002',
      status: 'DEVICE_USER_READY',
    });

    const verOffline = await verifyAndReconcileEnrollment(
      { subjectType: 'CLIENT', subjectId: String(offlineMember._id), deviceId: String(offlineDevice._id) },
      admin
    );
    assert.equal(verOffline.status, 'DEVICE_OFFLINE');

    // 4. Conflicting PINs across enrollments are reported instead of silently overwritten
    await BiometricEnrollment.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: migratedMember._id,
      subjectType: 'CLIENT',
      assignedDeviceId: offlineDevice._id,
      biometricUserId: '99999',
      status: 'DEVICE_USER_READY',
    });

    const resConflict = mockRes();
    await getMemberBiometrics360(reqGet, resConflict, (err) => { throw err; });
    assert.equal(resConflict._out.body.pinConflict, true);
    assert.deepEqual(resConflict._out.body.conflictingPins.sort(), ['1288', '99999']);

    const resSyncConflict = mockRes();
    await syncMemberBiometrics360({ user: admin, params: { id: String(migratedMember._id) }, body: {} }, resSyncConflict, (err) => { throw err; });
    assert.equal(resSyncConflict._out.statusCode, 409);
    assert.equal(resSyncConflict._out.body.code, 'BIOMETRIC_PIN_CONFLICT');

    console.log('ALL MEMBER PROFILE BIOMETRIC SYNC TESTS PASSED');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
