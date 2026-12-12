process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BridgeRegistration = require('../models/BridgeRegistration');
const SaasPlan = require('../models/SaasPlan');
const SaasSubscription = require('../models/SaasSubscription');

const biometricDeviceService = require('../services/biometricDeviceService');
const biometricDeviceSyncService = require('../services/biometricDeviceSyncService');

function sha256(val) {
  return crypto.createHash('sha256').update(val).digest('hex');
}

test('Provisioning, retry with populated clientProfileId, orphaned mapping recovery, ADMS dispatch/ack, and bridgeStatus', async (t) => {
  const prevSync = process.env.BIOMETRIC_REMOTE_USER_SYNC;
  const prevDispatch = process.env.ADMS_COMMAND_DISPATCH_ENABLED;
  delete process.env.BIOMETRIC_REMOTE_USER_SYNC;
  delete process.env.ADMS_COMMAND_DISPATCH_ENABLED;

  const replset = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replset.getUri('gymos_test_provisioning_recovery'));

  t.after(async () => {
    if (prevSync === undefined) delete process.env.BIOMETRIC_REMOTE_USER_SYNC;
    else process.env.BIOMETRIC_REMOTE_USER_SYNC = prevSync;
    if (prevDispatch === undefined) delete process.env.ADMS_COMMAND_DISPATCH_ENABLED;
    else process.env.ADMS_COMMAND_DISPATCH_ENABLED = prevDispatch;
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

  const plan = await SaasPlan.create({
    code: 'PRO_PROV',
    name: 'Pro Prov',
    slug: 'pro-prov',
    pricing: { monthly: 1499, quarterly: 4299, annual: 14990 },
    enabledFeatures: ['BIOMETRIC_INTEGRATION'],
    limits: { maxBranches: 5, maxActiveClients: 500, maxBiometricDevices: 10 },
    isActive: true,
  });

  const tenant = await Tenant.create({
    name: 'Man And Machine Fitness',
    slug: 'man-and-machine-prov',
    status: 'ACTIVE',
  });
  await SaasSubscription.create({
    tenantId: tenant._id,
    planId: plan._id,
    subscriptionNumber: 'SUB-PROV-1',
    status: 'ACTIVE',
    billingCycle: 'MONTHLY',
    currentPeriodStart: new Date(),
    currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
  });

  const branch = await Branch.create({
    tenantId: tenant._id,
    name: 'Kovilpatti',
    city: 'Kovilpatti',
    code: 'KVP',
    isActive: true,
  });

  const adminUser = await User.create({
    tenantId: tenant._id,
    branchId: branch._id,
    name: 'Admin',
    email: 'admin@prov.test',
    phone: '9000001000',
    password: 'Password123!',
    role: 'GYM_OWNER',
    status: 'ACTIVE',
  });

  const bridge = await BridgeRegistration.create({
    tenantId: tenant._id,
    branchId: branch._id,
    bridgeId: 'brg_kvp_desk',
    bridgeName: 'KVP Desk',
    credentialHash: sha256('mmb_prov_secret'),
    credentialPrefix: 'mmb_prov_sec',
    status: 'ACTIVE',
    lastHeartbeatAt: new Date(),
  });

  // Note: supportsRemoteEnrollment is false (realistic X2008 DB doc), but catalog supportsRemoteUserSync is true
  const device = await BiometricDevice.create({
    deviceId: 1,
    tenantId: tenant._id,
    branchId: branch._id,
    bridgeId: bridge._id,
    deviceName: 'Entrance',
    serialNumber: 'TDBD242100623',
    manufacturer: 'eSSL',
    model: 'X2008',
    devicePurpose: 'CHECK_IN',
    localIp: '192.168.0.200',
    communicationProtocol: 'ADMS',
    connectionType: 'BRIDGE_ADMS',
    supportsRemoteEnrollment: false,
    isActive: true,
    status: 'ONLINE',
    lastSeenAt: new Date(),
  });

  const nataraj = await ClientProfile.create({
    tenantId: tenant._id,
    branchId: branch._id,
    clientId: '1001',
    name: 'NATARAJ M',
    phone: '9000001001',
    status: 'ACTIVE',
  });

  const ramesh = await ClientProfile.create({
    tenantId: tenant._id,
    branchId: branch._id,
    clientId: '1002',
    name: 'RAMESH',
    phone: '9000001002',
    status: 'ACTIVE',
  });

  // Simulate existing mapping + failed enrollment for NATARAJ M (1001)
  await BiometricUserMapping.create({
    tenantId: tenant._id,
    branchId: branch._id,
    deviceId: device._id,
    clientProfileId: nataraj._id,
    biometricUserId: '1001',
    status: 'ACTIVE',
  });

  const enrollment = await BiometricEnrollment.create({
    tenantId: tenant._id,
    branchId: branch._id,
    clientProfileId: nataraj._id,
    assignedDeviceId: device._id,
    biometricUserId: '1001',
    status: 'FAILED',
    deviceUserSyncStatus: 'FAILED',
    faceEnrollmentStatus: 'PENDING',
  });

  // 1. Retry Setup must reuse NATARAJ M's mapping (no [object Object] false conflict!) and queue DATA_UPDATE_USERINFO
  const retry1 = await biometricDeviceSyncService.retryDeviceUserSync(enrollment._id, adminUser);
  assert.equal(retry1.job.status, 'PENDING');
  assert.equal(retry1.enrollment.status, 'DEVICE_USER_SYNCING');

  const cmdsAfterRetry1 = await BiometricDeviceCommand.find({ deviceId: device._id, targetPin: '1001' }).lean();
  assert.equal(cmdsAfterRetry1.length, 1);
  assert.match(cmdsAfterRetry1[0].commandPayload, /^DATA UPDATE USERINFO PIN=1001\tName=NATARAJ M/);

  // 2. Clicking Retry Setup again reuses the existing active command (no duplicate commands)
  const retry2 = await biometricDeviceSyncService.retryDeviceUserSync(enrollment._id, adminUser);
  assert.equal(retry2.job.status, 'PENDING');
  const cmdsAfterRetry2 = await BiometricDeviceCommand.find({ deviceId: device._id, targetPin: '1001' }).lean();
  assert.equal(cmdsAfterRetry2.length, 1);

  // 3. Genuine conflict: RAMESH cannot take PIN 1001 while NATARAJ M owns it
  const rameshConflictEnrollment = await BiometricEnrollment.create({
    tenantId: tenant._id,
    branchId: branch._id,
    clientProfileId: ramesh._id,
    assignedDeviceId: device._id,
    biometricUserId: '1001',
    status: 'APPROVED',
  });
  await assert.rejects(
    () =>
      biometricDeviceSyncService.syncEnrollmentDeviceUser({
        enrollment: rameshConflictEnrollment,
        device,
        clientProfile: ramesh,
        adminUser,
      }),
    /already mapped to another user/
  );

  // 4. ADMS poll dispatches command and Return=0 ack moves enrollment to AWAITING_PHYSICAL_ENROLLMENT
  const dispatched = await biometricDeviceService.dispatchPendingCommandsForDevice(device);
  assert.equal(dispatched.commandLines.length, 1);
  assert.match(dispatched.commandLines[0], /^C:\d+:DATA UPDATE USERINFO PIN=1001/);

  const cmdId = cmdsAfterRetry1[0].commandId;
  const ackRes = await biometricDeviceService.handleAdmsDeviceCmdResponse(
    'TDBD242100623',
    `ID=${cmdId}&Return=0&CMD=DATA`
  );
  assert.equal(ackRes.found, true);

  const updatedCmd = await BiometricDeviceCommand.findOne({ commandId: cmdId }).lean();
  assert.equal(updatedCmd.status, 'ACKNOWLEDGED');
  const updatedEnrollment = await BiometricEnrollment.findById(enrollment._id).lean();
  assert.equal(updatedEnrollment.deviceUserSyncStatus, 'ACKNOWLEDGED');
  assert.equal(updatedEnrollment.status, 'AWAITING_PHYSICAL_ENROLLMENT');

  // 5. getDeviceDetails reports bridgeStatus.available === true via BridgeRegistration (even without AdmsBridgeState 'default')
  const details = await biometricDeviceService.getDeviceDetails(device._id, adminUser);
  assert.equal(details.device.bridgeStatus.available, true);
  assert.equal(details.device.bridgeStatus.status, 'BRIDGE_CONNECTED');
});
