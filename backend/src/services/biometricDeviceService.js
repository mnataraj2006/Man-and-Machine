const net = require('net');
const crypto = require('crypto');
const mongoose = require('mongoose');
const BiometricDevice = require('../models/BiometricDevice');
const AdmsBridgeState = require('../models/AdmsBridgeState');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceLog = require('../models/BiometricDeviceLog');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const PendingBiometricDevice = require('../models/PendingBiometricDevice');
const Attendance = require('../models/Attendance');
const ClientProfile = require('../models/ClientProfile');
require('../models/Employee');
require('../models/TrainerProfile');
const Membership = require('../models/Membership');
const User = require('../models/User');
const {
  getKolkataParts,
  getKolkataDayRange,
  getKolkataMonthRange,
} = require('./financeService');
const { runWithOptionalTransaction } = require('../utils/membershipSync');
const { assertSameTenant, assertBranchBelongsToTenant, getTenantId } = require('../utils/tenantContext');
const entitlementService = require('./saasUsageEntitlementService');
const dashboardCache = require('../utils/dashboardCache');
const {
  findSupportedModel,
  getDeviceCapabilities,
  resolveDeviceAccessConfig,
  generateDeviceConfigurationGuide,
  SUPPORTED_DEVICE_MODELS,
} = require('./biometricAdapters/deviceCatalog');
const { resolveTimezone, getTzOffsetMinutes } = require('./membershipValidityService');

const normalizeIpStr = (ip) => String(ip || '').trim().replace(/^::ffff:/, '');

const isValidIpAddress = (ip) => {
  const clean = normalizeIpStr(ip);
  if (!clean) return true;
  return net.isIP(clean) !== 0;
};

const validateDeviceNetworkInputs = ({ localIp, tcpPort, admsServerPort, macAddress } = {}) => {
  if (localIp !== undefined && String(localIp).trim() !== '' && !isValidIpAddress(localIp)) {
    const err = new Error('Please enter a valid IPv4 or IPv6 local device IP address.');
    err.statusCode = 400;
    throw err;
  }
  if (tcpPort !== undefined && tcpPort !== '') {
    const p = Number(tcpPort);
    if (!Number.isInteger(p) || p < 1 || p > 65535) {
      const err = new Error('TCP communication port must be between 1 and 65535.');
      err.statusCode = 400;
      throw err;
    }
  }
  if (admsServerPort !== undefined && admsServerPort !== '') {
    const p = Number(admsServerPort);
    if (!Number.isInteger(p) || p < 1 || p > 65535) {
      const err = new Error('ADMS port must be between 1 and 65535.');
      err.statusCode = 400;
      throw err;
    }
  }
  if (macAddress !== undefined && String(macAddress).trim() !== '') {
    const mac = String(macAddress).trim();
    if (!/^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/.test(mac)) {
      const err = new Error('MAC address must follow XX:XX:XX:XX:XX:XX format.');
      err.statusCode = 400;
      throw err;
    }
  }
};

const computeIpTelemetry = (device) => {
  const configuredIp = normalizeIpStr(device?.localIp);
  const detectedIp = normalizeIpStr(device?.lastKnownNetworkAddress);
  const ipMismatch = Boolean(configuredIp && detectedIp && configuredIp !== detectedIp);
  return {
    configuredIp,
    detectedIp,
    ipMismatch,
    ipMismatchWarning: ipMismatch
      ? `Configured IP (${configuredIp}) differs from last detected IP (${detectedIp}). The machine's DHCP IP may have changed.`
      : '',
  };
};

const getLatestDeviceHeartbeatAt = (device) => {
  if (!device) return null;
  const candidates = [device.lastSeenAt, device.lastDeviceHeartbeatAt, device.lastHeartbeatAt]
    .filter(Boolean)
    .map((v) => new Date(v))
    .filter((d) => !Number.isNaN(d.getTime()));
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.getTime() - a.getTime());
  return candidates[0];
};

/**
 * Compute real device status from isActive + lastSeenAt/lastDeviceHeartbeatAt heartbeat window.
 * Never returns ONLINE unless device actually communicated within heartbeatTimeoutSeconds.
 */
const computeEffectiveStatus = (device, nowMs = Date.now()) => {
  if (!device) return 'OFFLINE';
  if (device.isDeleted || device.status === 'DELETED') return 'DELETED';
  if (device.status === 'REPLACED') return 'REPLACED';
  if (!device.isActive || device.status === 'DISABLED') return 'DISABLED';
  if (device.status === 'SYNCING') return 'SYNCING';

  const timeoutMs = Math.max(device.heartbeatTimeoutSeconds || 180, 300) * 1000;
  const latestHb = getLatestDeviceHeartbeatAt(device);
  if (latestHb) {
    const elapsed = nowMs - latestHb.getTime();
    if (elapsed >= -60000 && elapsed <= timeoutMs) return 'ONLINE';
  }

  if (device.status === 'CONNECTING') return 'CONNECTING';
  if (device.status === 'ERROR' && device.errorMessage) return 'ERROR';
  return 'OFFLINE';
};

const getDeviceConnectivityInfo = (device, bridge = null, nowMs = Date.now()) => {
  const effectiveStatus = computeEffectiveStatus(device, nowMs);
  const latestHb = getLatestDeviceHeartbeatAt(device);
  const bridgeHbMs = bridge?.lastHeartbeatAt ? new Date(bridge.lastHeartbeatAt).getTime() : 0;
  const bridgeOnline = Boolean(
    bridge &&
    bridge.status === 'ONLINE' &&
    (!bridgeHbMs || nowMs - bridgeHbMs <= 5 * 60 * 1000)
  );

  let connectivityState = 'OFFLINE';
  if (effectiveStatus === 'DISABLED' || effectiveStatus === 'REPLACED' || effectiveStatus === 'DELETED') {
    connectivityState = 'DISABLED';
  } else if (effectiveStatus === 'ONLINE' || effectiveStatus === 'SYNCING') {
    connectivityState = 'ONLINE';
  } else if (effectiveStatus === 'CONNECTING') {
    connectivityState = 'CONNECTING';
  } else if (!latestHb && device?.status !== 'ERROR') {
    connectivityState = 'UNKNOWN';
  }

  return {
    effectiveStatus,
    connectivityState,
    isOnline: effectiveStatus === 'ONLINE' || effectiveStatus === 'SYNCING',
    lastSeenAt: device?.lastSeenAt || latestHb || null,
    lastHeartbeatAt: latestHb,
    bridgeOnline,
  };
};

const computeHealthIndicator = (effectiveStatus) => {
  switch (effectiveStatus) {
    case 'ONLINE':
      return { color: 'GREEN', label: 'Healthy' };
    case 'SYNCING':
    case 'CONNECTING':
      return { color: 'YELLOW', label: 'Syncing / Connecting' };
    case 'DISABLED':
      return { color: 'GRAY', label: 'Disabled' };
    case 'REPLACED':
      return { color: 'GRAY', label: 'Replaced' };
    case 'ERROR':
      return { color: 'RED', label: 'Error' };
    case 'OFFLINE':
    default:
      return { color: 'RED', label: 'Offline / Not Connected' };
  }
};

/**
 * Compute Phase 5 granular operational status for UI & monitoring.
 * Never marks a device CONNECTED merely because a bridge is online.
 */
const computeOperationalStatus = (
  device,
  { pendingCommands = 0, failedCommands = 0, enrollmentRequiredCount = 0 } = {},
  nowMs = Date.now()
) => {
  if (!device) return 'DISCONNECTED';
  if (
    device.onboarding?.isDraft ||
    !device.serialNumber ||
    (device.connectionType === 'BRIDGE_ADMS' && !device.bridgeId)
  ) {
    return 'CONFIGURATION_REQUIRED';
  }
  if (!device.isActive || device.status === 'DISABLED' || device.status === 'REPLACED') {
    return 'DISCONNECTED';
  }

  const effective = computeEffectiveStatus(device, nowMs);
  if (effective !== 'ONLINE') {
    if (!device.lastSeenAt && !device.lastDeviceHeartbeatAt) {
      return 'NEVER_CONNECTED';
    }
    return 'DISCONNECTED';
  }

  if (failedCommands > 0 || device.status === 'ERROR' || Boolean(device.lastAdmsError)) {
    return 'SYNC_FAILED';
  }
  if (pendingCommands > 0 || effective === 'SYNCING') {
    return 'SYNC_PENDING';
  }
  if (device.accessControlSyncEnabled && !device.hardwareRelayVerified) {
    return 'ACCESS_CONTROL_NOT_VERIFIED';
  }
  if (enrollmentRequiredCount > 0) {
    return 'ENROLLMENT_REQUIRED';
  }
  return 'CONNECTED';
};

const parseAdmsVerifyCode = (code) => {
  const num = Number(code);
  if (num === 15) return 'FACE';
  if (num === 1 || num === 6 || num === 8 || num === 10) return 'FINGERPRINT';
  if (num === 0 || num === 3) return 'PASSWORD';
  if (num === 2 || num === 4 || num === 11) return 'CARD';
  return 'UNKNOWN';
};

const parseAdmsEventType = (statusVal) => {
  const num = Number(statusVal);
  if (num === 1 || num === 5) return 'CHECK_OUT';
  if (num === 0 || num === 4) return 'CHECK_IN';
  return 'CHECK_IN';
};

const VALID_DEVICE_PURPOSES = ['CHECK_IN', 'CHECK_OUT'];

const normalizeDevicePurpose = (value, fallback = 'CHECK_IN') => {
  if (value === undefined || value === null || value === '') return fallback;
  const clean = String(value).trim().toUpperCase();
  if (!VALID_DEVICE_PURPOSES.includes(clean)) {
    const err = new Error('Invalid device purpose. Must be CHECK_IN or CHECK_OUT.');
    err.statusCode = 400;
    throw err;
  }
  return clean;
};

const assertUniqueActiveBranchPurpose = async ({
  branchId,
  devicePurpose,
  excludeDeviceId = null,
  session = null,
}) => {
  const filter = {
    branchId,
    devicePurpose,
    isActive: true,
    isDeleted: { $ne: true },
    status: { $nin: ['REPLACED', 'DELETED'] },
  };
  if (excludeDeviceId) {
    filter._id = { $ne: excludeDeviceId };
  }
  const opts = session ? { session } : {};
  const conflict = await BiometricDevice.findOne(filter, 'deviceName serialNumber', opts).lean();
  if (conflict) {
    const label = devicePurpose === 'CHECK_OUT' ? 'Check-out' : 'Check-in';
    const err = new Error(
      `This branch already has an active ${label} device (${conflict.deviceName}, SN: ${conflict.serialNumber}). Disable or replace it before assigning another.`
    );
    err.statusCode = 409;
    throw err;
  }
};

const logDeviceEvent = async ({
  tenantId = null,
  deviceId = null,
  branchId = null,
  category,
  status = 'INFO',
  action = '',
  message,
  actorUserId = null,
  metadata = null,
}) => {
  try {
    await BiometricDeviceLog.create({
      tenantId,
      deviceId,
      branchId,
      category,
      status,
      action,
      message,
      actorUserId,
      metadata,
    });
  } catch (err) {
    console.error('BiometricDeviceLog error:', err.message);
  }
};

const tcpPing = (host, port, timeoutMs = 2500) =>
  new Promise((resolve) => {
    if (!host || !port) return resolve({ reachable: false, reason: 'No local IP or TCP port configured' });
    const socket = new net.Socket();
    let settled = false;
    const finish = (reachable, reason = '') => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ reachable, reason });
    };
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => finish(true, 'TCP port reachable'));
    socket.on('timeout', () => finish(false, `Connection timed out after ${timeoutMs}ms`));
    socket.on('error', (err) => finish(false, err.message || 'TCP connection refused'));
    socket.connect(Number(port), host);
  });

// ==========================================
// 1. DEVICE MANAGEMENT (ADMIN)
// ==========================================

let indexesSynced = false;
const ensureBiometricDevicePartialIndexes = async () => {
  if (indexesSynced || mongoose.connection.readyState !== 1) return;
  try {
    const existingIndexes = await BiometricDevice.collection.indexes();
    const legacyNames = ['serialNumber_1', 'tenantId_1_serialNumber_1', 'branchId_1_deviceId_1'];
    for (const idx of existingIndexes) {
      if (legacyNames.includes(idx.name) && idx.unique && !idx.partialFilterExpression) {
        await BiometricDevice.collection.dropIndex(idx.name).catch(() => {});
      }
    }
    await BiometricDevice.syncIndexes().catch(() => {});
    indexesSynced = true;
  } catch {
    // Non-fatal in case collection doesn't exist yet
  }
};

const reconcileReRegisteredDeviceMappings = async ({ newDevice, tenantId, branchId, serialNumber }) => {
  const deletedDevices = await BiometricDevice.find({
    tenantId,
    branchId,
    serialNumber,
    isDeleted: true,
    _id: { $ne: newDevice._id },
  })
    .select('_id')
    .lean();

  if (!deletedDevices.length) return { reconciledEnrollments: 0, reconciledMappings: 0 };
  const deletedIds = deletedDevices.map((d) => d._id);

  const enrollmentRes = await BiometricEnrollment.updateMany(
    { assignedDeviceId: { $in: deletedIds }, branchId },
    { $set: { assignedDeviceId: newDevice._id } }
  );

  const oldMappings = await BiometricUserMapping.find({
    deviceId: { $in: deletedIds },
    branchId,
  }).lean();

  let reconciledMappings = 0;
  for (const m of oldMappings) {
    const upserted = await BiometricUserMapping.findOneAndUpdate(
      { deviceId: newDevice._id, biometricUserId: m.biometricUserId },
      {
        $setOnInsert: {
          tenantId: m.tenantId || tenantId,
          biometricUserId: m.biometricUserId,
          subjectType: m.subjectType || 'CLIENT',
          clientProfileId: m.clientProfileId || null,
          employeeId: m.employeeId || null,
          trainerProfileId: m.trainerProfileId || null,
          userId: m.userId || null,
          deviceId: newDevice._id,
          branchId: m.branchId || branchId,
          status: 'ACTIVE',
          mappingType: m.mappingType || 'UNIFIED',
        },
      },
      { upsert: true, returnDocument: 'after' }
    ).catch(() => null);
    if (upserted) reconciledMappings += 1;
  }

  return {
    reconciledEnrollments: enrollmentRes?.modifiedCount || 0,
    reconciledMappings,
  };
};

const registerDevice = async (data, adminUser) => {
  await ensureBiometricDevicePartialIndexes();
  const {
    branchId,
    deviceName,
    devicePurpose: rawDevicePurpose,
    manufacturer = '',
    model = '',
    serialNumber,
    deviceId: rawDeviceId,
    bridgeId = null,
    registrationSource = 'MANUAL_FALLBACK',
    macAddress = '',
    localIp = '',
    tcpPort = 4370,
    communicationProtocol = 'ADMS',
    connectionType = 'BRIDGE_ADMS',
    deviceTimezone = 'Asia/Kolkata',
    admsServerAddress = '',
    admsServerPort = 8081,
    firmwareVersion = '',
    userCapacity = 1000,
    fingerprintCapacity = 5000,
    faceCapacity = 1500,
    isActive = true,
    isDraft = false,
    onboardingStep = 8,
  } = data;

  if (!branchId || !mongoose.Types.ObjectId.isValid(branchId)) {
    const err = new Error('Valid branch is required.');
    err.statusCode = 400;
    throw err;
  }
  if (!deviceName?.trim() || !serialNumber?.trim()) {
    const err = new Error('Device name and serial number are required.');
    err.statusCode = 400;
    throw err;
  }
  validateDeviceNetworkInputs({ localIp, tcpPort, admsServerPort, macAddress });

  const branchDoc = await assertBranchBelongsToTenant(branchId, adminUser);
  const resolvedTenantId = branchDoc.tenantId || getTenantId(adminUser) || null;
  const cleanSN = serialNumber.trim().toUpperCase();

  // Check if same tenant already has this serial
  const existingSameTenant = await BiometricDevice.findOne({
    tenantId: resolvedTenantId,
    serialNumber: cleanSN,
    isDeleted: { $ne: true },
    status: { $ne: 'DELETED' },
  });
  if (existingSameTenant) {
    const err = new Error(`A biometric device with serial number ${cleanSN} is already registered.`);
    err.statusCode = 409;
    throw err;
  }

  // Prevent another tenant from claiming an active physical device serial without explicit reassignment
  const existingOtherTenant = await BiometricDevice.collection.findOne(
    {
      serialNumber: cleanSN,
      tenantId: { $ne: new mongoose.Types.ObjectId(String(resolvedTenantId)) },
      isActive: true,
      isDeleted: { $ne: true },
      status: { $nin: ['DISABLED', 'REPLACED', 'DELETED'] },
    },
    { projection: { _id: 1 } }
  );
  if (existingOtherTenant) {
    const err = new Error(
      `Serial number ${cleanSN} is currently active under another gym tenant. Use an authorized device reassignment workflow to transfer it.`
    );
    err.statusCode = 409;
    throw err;
  }

  const deviceId = rawDeviceId ? Number(rawDeviceId) : await resolveReplacementDeviceId(branchId, null);
  const existingBranchDeviceId = await BiometricDevice.findOne({ branchId, deviceId, isDeleted: { $ne: true } });
  if (existingBranchDeviceId) {
    const err = new Error(`Device ID ${deviceId} already exists in this branch.`);
    err.statusCode = 409;
    throw err;
  }

  const devicePurpose = normalizeDevicePurpose(rawDevicePurpose, 'CHECK_IN');
  const activeFlag = isDraft ? false : Boolean(isActive);

  if (activeFlag) {
    await assertUniqueActiveBranchPurpose({ branchId, devicePurpose });
  }

  const catalogInfo = getDeviceCapabilities(manufacturer, model);
  const { assertWithinPlanLimit, releaseReservedSlot } = require('./saasUsageEntitlementService');

  let validatedBridge = null;
  if (bridgeId) {
    if (!mongoose.Types.ObjectId.isValid(bridgeId)) {
      const err = new Error('Invalid GymOS Connect bridge identifier.');
      err.statusCode = 400;
      throw err;
    }
    const BridgeRegistration = require('../models/BridgeRegistration');
    validatedBridge = await BridgeRegistration.findOne({
      _id: bridgeId,
      tenantId: resolvedTenantId,
      branchId,
    }).lean();
    if (!validatedBridge) {
      const err = new Error('Selected GymOS Connect installation does not belong to this gym and branch.');
      err.statusCode = 403;
      throw err;
    }
    if (validatedBridge.status !== 'ACTIVE') {
      const err = new Error('Selected GymOS Connect installation is revoked or inactive.');
      err.statusCode = 400;
      throw err;
    }
  }

  let deviceReservationId = null;
  if (resolvedTenantId) {
    const devRes = await assertWithinPlanLimit(resolvedTenantId, 'biometricDevices', { increment: true });
    deviceReservationId = devRes?.reservationId || null;
  }

  let device;
  try {
    device = await BiometricDevice.create({
    tenantId: resolvedTenantId,
    branchId,
    bridgeId: validatedBridge ? validatedBridge._id : null,
    registrationSource: ['ASSISTED_WIZARD', 'MANUAL_FALLBACK', 'BRIDGE_CONNECT', 'LEGACY'].includes(registrationSource)
      ? registrationSource
      : 'MANUAL_FALLBACK',
    deviceName: deviceName.trim(),
    devicePurpose,
    manufacturer: String(manufacturer || '').trim(),
    model: String(model || '').trim(),
    serialNumber: cleanSN,
    deviceId,
    macAddress: macAddress.trim().toLowerCase(),
    localIp: localIp.trim(),
    tcpPort: Number(tcpPort) || 4370,
    communicationProtocol,
    connectionType,
    deviceTimezone: String(deviceTimezone || 'Asia/Kolkata').trim(),
    admsServerAddress: validatedBridge?.localIp || admsServerAddress.trim(),
    admsServerPort: Number(validatedBridge?.bridgePort || admsServerPort) || 8081,
    firmwareVersion: firmwareVersion.trim(),
    userCapacity: Number(userCapacity) || 1000,
    fingerprintCapacity: Number(fingerprintCapacity) || 5000,
    faceCapacity: Number(faceCapacity) || 1500,
    capabilities: catalogInfo.capabilities,
    accessControlSyncEnabled:
      data.accessControlSyncEnabled !== undefined
        ? Boolean(data.accessControlSyncEnabled)
        : Boolean(
            catalogInfo.capabilities?.supportsAccessControl &&
              communicationProtocol === 'ADMS' &&
              devicePurpose === 'CHECK_IN'
          ),
    accessControlSyncManuallyConfigured: data.accessControlSyncEnabled !== undefined,
    onboarding: {
      currentStep: Math.min(8, Math.max(1, Number(onboardingStep) || (isDraft ? 2 : 8))),
      isDraft: Boolean(isDraft),
      activatedAt: activeFlag ? new Date() : null,
    },
    isActive: activeFlag,
    status: activeFlag ? 'OFFLINE' : 'DISABLED',
    admsSecretKey: crypto.randomBytes(24).toString('hex'),
    });
    if (deviceReservationId && resolvedTenantId) {
      await entitlementService.commitReservation(deviceReservationId, resolvedTenantId, 'createDevice');
    }
  } catch (createErr) {
    if (deviceReservationId && resolvedTenantId) {
      await releaseReservedSlot(resolvedTenantId, 'biometricDevices', 1, { reservationId: deviceReservationId }).catch(() => {});
    }
    throw createErr;
  }

  if (validatedBridge) {
    const BridgeRegistration = require('../models/BridgeRegistration');
    await BridgeRegistration.updateOne(
      { _id: validatedBridge._id },
      { $addToSet: { assignedDeviceIds: device._id } }
    ).catch(() => {});
  }

  const reconciliation = await reconcileReRegisteredDeviceMappings({
    newDevice: device,
    tenantId: resolvedTenantId,
    branchId,
    serialNumber: cleanSN,
  }).catch(() => ({ reconciledEnrollments: 0, reconciledMappings: 0 }));

  await logDeviceEvent({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'ADMIN_ACTION',
    status: 'SUCCESS',
    action: reconciliation.reconciledMappings > 0 || reconciliation.reconciledEnrollments > 0
      ? 'RE_REGISTER_DEVICE'
      : 'ADD_DEVICE',
    message: `Admin registered ${device.manufacturer} ${device.model} (SN: ${device.serialNumber})`,
    actorUserId: adminUser?._id || null,
    metadata: reconciliation,
  });

  return device;
};

const resolveReplacementDeviceId = async (branchId, preferredDeviceId, session = null) => {
  const opts = session ? { session } : {};
  const candidate = Number(preferredDeviceId);
  if (Number.isInteger(candidate) && candidate >= 1) {
    const collision = await BiometricDevice.findOne({ branchId, deviceId: candidate, isDeleted: { $ne: true } }, null, opts)
      .select('_id')
      .lean();
    if (!collision) return candidate;
  }
  const latest = await BiometricDevice.findOne({ branchId, isDeleted: { $ne: true } }, null, opts)
    .sort({ deviceId: -1 })
    .select('deviceId')
    .lean();
  return (latest?.deviceId || 0) + 1;
};

const updateDevice = async (id, data, adminUser) => {
  const device = await BiometricDevice.findById(id);
  if (!device || device.isDeleted || device.status === 'DELETED') {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, device.branchId);
  assertSameTenant(adminUser, device.tenantId, 'Biometric device');
  if (data.branchId !== undefined) {
    assertAdminBranchAccess(adminUser, data.branchId);
    await assertBranchBelongsToTenant(data.branchId, adminUser);
  }

  const incomingSn =
    data.serialNumber !== undefined
      ? String(data.serialNumber || '').trim().toUpperCase()
      : device.serialNumber;

  if (!incomingSn || !/^[A-Za-z0-9_-]{3,40}$/.test(incomingSn)) {
    const err = new Error('Valid serial number (3-40 alphanumeric/dash/underscore characters) is required.');
    err.statusCode = 400;
    throw err;
  }

  if (incomingSn !== device.serialNumber) {
    const err = new Error('Serial number cannot be changed while editing. Use the dedicated Replace Device workflow.');
    err.statusCode = 400;
    throw err;
  }

  validateDeviceNetworkInputs({
    localIp: data.localIp,
    tcpPort: data.tcpPort,
    admsServerPort: data.admsServerPort,
    macAddress: data.macAddress,
  });

  const nextBranchId = data.branchId !== undefined ? data.branchId : device.branchId;
  const currentPurpose = device.devicePurpose || 'CHECK_IN';
  const nextPurpose =
    data.devicePurpose !== undefined
      ? normalizeDevicePurpose(data.devicePurpose, currentPurpose)
      : currentPurpose;

  if (nextPurpose !== currentPurpose) {
    const pendingCommands = await BiometricDeviceCommand.countDocuments({
      deviceId: device._id,
      status: { $in: ['PENDING', 'SENT'] },
    });
    if (pendingCommands > 0) {
      const err = new Error(
        'Cannot change device purpose while commands are pending for this device. Cancel or complete pending commands first.'
      );
      err.statusCode = 409;
      throw err;
    }
  }

  if (
    device.isActive &&
    (nextPurpose !== currentPurpose || String(nextBranchId) !== String(device.branchId))
  ) {
    await assertUniqueActiveBranchPurpose({
      branchId: nextBranchId,
      devicePurpose: nextPurpose,
      excludeDeviceId: device._id,
    });
  }

  const allowed = [
    'branchId',
    'deviceName',
    'manufacturer',
    'model',
    'deviceId',
    'macAddress',
    'localIp',
    'tcpPort',
    'communicationProtocol',
    'admsServerAddress',
    'admsServerPort',
    'firmwareVersion',
    'userCapacity',
    'fingerprintCapacity',
    'faceCapacity',
    'heartbeatTimeoutSeconds',
    'supportsRemoteEnrollment',
    'accessControlSyncEnabled',
  ];

  const prevAccessSyncEnabled = Boolean(device.accessControlSyncEnabled);
  for (const field of allowed) {
    if (data[field] !== undefined) {
      if (field === 'localIp') {
        device.localIp = normalizeIpStr(data.localIp);
      } else if (field === 'macAddress') {
        device.macAddress = String(data.macAddress || '').trim().toLowerCase();
      } else {
        device[field] = data[field];
      }
      if (field === 'accessControlSyncEnabled') {
        device.accessControlSyncManuallyConfigured = true;
      }
    }
  }
  device.devicePurpose = nextPurpose;
  await device.save();

  if (!prevAccessSyncEnabled && device.accessControlSyncEnabled && device.isActive && mongoose.connection.readyState === 1) {
    const { reconcileDeviceAccess } = require('./biometricAccessControlService');
    reconcileDeviceAccess(device._id, { actorUserId: adminUser?._id || null }).catch(() => {});
  }

  await logDeviceEvent({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'ADMIN_ACTION',
    status: 'INFO',
    action: 'EDIT_DEVICE',
    message: `Admin updated configuration for ${device.deviceName} (SN: ${device.serialNumber})`,
    actorUserId: adminUser?._id || null,
  });

  return { device, replaced: false };
};

const getDeviceReplacePreview = async (id, adminUser) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid biometric device identifier.');
    err.statusCode = 400;
    throw err;
  }
  const device = await BiometricDevice.findById(id).populate('branchId', 'name city code').lean();
  if (!device || device.isDeleted || device.status === 'DELETED') {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  if (device.status === 'REPLACED') {
    const err = new Error('This device has already been replaced.');
    err.statusCode = 409;
    throw err;
  }
  assertAdminBranchAccess(adminUser, device.branchId?._id || device.branchId);
  assertSameTenant(adminUser, device.tenantId, 'Biometric device');

  const [activeMappingsCount, enrollmentsCount, pendingCommandsCount, pendingSyncJobsCount, historicalAttendanceCount] =
    await Promise.all([
      BiometricUserMapping.countDocuments({ deviceId: device._id, status: 'ACTIVE' }),
      BiometricEnrollment.countDocuments({
        assignedDeviceId: device._id,
        status: { $in: ['DEVICE_USER_READY', 'FACE_ENROLLMENT_PENDING', 'ENROLLED'] },
      }),
      BiometricDeviceCommand.countDocuments({
        deviceId: device._id,
        status: { $in: ['PENDING', 'SENT'] },
      }),
      BiometricDeviceSyncJob.countDocuments({
        deviceId: device._id,
        status: { $in: ['PENDING', 'SENT'] },
      }),
      Attendance.countDocuments({ deviceId: device._id }),
    ]);

  const ipTelemetry = computeIpTelemetry(device);
  return {
    deviceId: String(device._id),
    deviceName: device.deviceName,
    serialNumber: device.serialNumber,
    manufacturer: device.manufacturer,
    model: device.model,
    devicePurpose: device.devicePurpose || 'CHECK_IN',
    communicationProtocol: device.communicationProtocol || 'ADMS',
    branchId: device.branchId?._id ? String(device.branchId._id) : String(device.branchId || ''),
    branchName: device.branchId?.name || device.branchId?.city || 'Branch',
    ...ipTelemetry,
    connectionStatus: computeEffectiveStatus(device),
    associatedMembersCount: Math.max(activeMappingsCount, enrollmentsCount),
    pendingCommandsCount,
    pendingSyncJobsCount,
    pendingSyncCount: Math.max(pendingCommandsCount, pendingSyncJobsCount),
    historicalAttendanceCount,
    requiresPhysicalEnrollmentNote: true,
  };
};

const replaceDevice = async (id, data = {}, adminUser = null, req = null) => {
  await ensureBiometricDevicePartialIndexes();
  const device = await BiometricDevice.findById(id);
  if (!device || device.isDeleted || device.status === 'DELETED') {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, device.branchId);
  assertSameTenant(adminUser, device.tenantId, 'Biometric device');

  if (device.status === 'REPLACED') {
    const err = new Error('This device has already been replaced. Manage the active replacement device instead.');
    err.statusCode = 409;
    throw err;
  }

  const incomingSn = String(data.newSerialNumber || data.serialNumber || '').trim().toUpperCase();
  if (!incomingSn || !/^[A-Za-z0-9_-]{3,40}$/.test(incomingSn)) {
    const err = new Error('Valid replacement serial number (3-40 alphanumeric/dash/underscore characters) is required.');
    err.statusCode = 400;
    throw err;
  }
  if (incomingSn === device.serialNumber) {
    const err = new Error('Replacement serial number must be different from the existing device serial number.');
    err.statusCode = 400;
    throw err;
  }

  validateDeviceNetworkInputs({
    localIp: data.localIp,
    tcpPort: data.tcpPort,
    admsServerPort: data.admsServerPort,
    macAddress: data.macAddress,
  });

  const targetBranchId = data.branchId || device.branchId;
  if (!targetBranchId || !mongoose.Types.ObjectId.isValid(targetBranchId)) {
    const err = new Error('Valid branch is required.');
    err.statusCode = 400;
    throw err;
  }
  assertAdminBranchAccess(adminUser, targetBranchId);
  await assertBranchBelongsToTenant(targetBranchId, adminUser);

  // Cross-tenant serial number conflict precheck (intentional raw collection check projecting only _id)
  const existingWithSn = await BiometricDevice.collection.findOne(
    {
      serialNumber: incomingSn,
      isDeleted: { $ne: true },
      status: { $ne: 'DELETED' },
    },
    { projection: { _id: 1, tenantId: 1 } }
  );
  if (existingWithSn) {
    const err = new Error(`A biometric device with serial number ${incomingSn} is already registered.`);
    err.statusCode = 409;
    throw err;
  }

  // Safe 1:1 replacement: replacing an active device does not consume an extra slot; replacing a disabled device enforces quota
  const wasSourceActive = Boolean(device.isActive);
  let reservedReplacementSlot = false;
  if (!wasSourceActive && device.tenantId) {
    const repRes = await entitlementService.assertWithinPlanLimit(device.tenantId, 'biometricDevices', { increment: true });
    reservedReplacementSlot = repRes?.reservationId || true;
  }

  const now = new Date();
  const replacementReason = String(data.replacementReason || 'Hardware replacement').trim().slice(0, 300);
  const nextManufacturer = String(data.manufacturer ?? device.manufacturer ?? 'eSSL').trim();
  const nextModel = String(data.model ?? device.model ?? 'X2008').trim();
  const catalogInfo = getDeviceCapabilities(nextManufacturer, nextModel);
  const sameHardwareFamily =
    nextManufacturer.toLowerCase() === String(device.manufacturer || '').toLowerCase() &&
    nextModel.toLowerCase() === String(device.model || '').toLowerCase();

  const replacementResult = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const nextDeviceId = await resolveReplacementDeviceId(targetBranchId, data.deviceId, session);

    const newDevicePayload = {
      tenantId: device.tenantId || null,
      branchId: targetBranchId,
      bridgeId: device.bridgeId || null,
      registrationSource: device.registrationSource || 'MANUAL_FALLBACK',
      deviceName: String(data.deviceName ?? device.deviceName).trim(),
      devicePurpose:
        data.devicePurpose !== undefined
          ? normalizeDevicePurpose(data.devicePurpose, device.devicePurpose || 'CHECK_IN')
          : (device.devicePurpose || 'CHECK_IN'),
      manufacturer: nextManufacturer,
      model: nextModel,
      serialNumber: incomingSn,
      deviceId: nextDeviceId,
      macAddress: String(data.macAddress ?? '').trim().toLowerCase(),
      localIp: normalizeIpStr(data.localIp ?? ''),
      lastKnownNetworkAddress: '',
      tcpPort: Number(data.tcpPort ?? device.tcpPort) || 4370,
      communicationProtocol: data.communicationProtocol ?? device.communicationProtocol ?? 'ADMS',
      connectionType: device.connectionType || 'BRIDGE_ADMS',
      admsServerAddress: String(data.admsServerAddress ?? device.admsServerAddress ?? '').trim(),
      admsServerPort: Number(data.admsServerPort ?? device.admsServerPort) || 8081,
      firmwareVersion: String(data.firmwareVersion ?? '').trim(),
      userCapacity: Number(data.userCapacity ?? device.userCapacity) || 1000,
      fingerprintCapacity: Number(data.fingerprintCapacity ?? device.fingerprintCapacity) || 5000,
      faceCapacity: Number(data.faceCapacity ?? device.faceCapacity) || 1500,
      capabilities: catalogInfo.capabilities,
      heartbeatTimeoutSeconds: Number(data.heartbeatTimeoutSeconds ?? device.heartbeatTimeoutSeconds) || 180,
      supportsRemoteEnrollment: Boolean(catalogInfo.capabilities?.supportsRemoteEnrollment),
      admsSecretKey: crypto.randomBytes(24).toString('hex'),
      isActive: false,
      status: 'OFFLINE',
      replacesDeviceId: device._id,
    };

    const createdDocs = await BiometricDevice.create([newDevicePayload], opts);
    const newDevice = createdDocs[0];

    try {
      const [cmdCancelRes, jobCancelRes, activeMappings] = await Promise.all([
        BiometricDeviceCommand.updateMany(
          { deviceId: device._id, status: { $in: ['PENDING', 'SENT', 'ACKNOWLEDGED'] } },
          { $set: { status: 'CANCELLED', error: `Cancelled due to device replacement (${incomingSn}).` } },
          opts
        ),
        BiometricDeviceSyncJob.updateMany(
          { deviceId: device._id, status: { $in: ['PENDING', 'SENT', 'ACKNOWLEDGED'] } },
          { $set: { status: 'CANCELLED', failureReason: `Cancelled due to device replacement (${incomingSn}).` } },
          opts
        ),
        BiometricUserMapping.find({ deviceId: device._id, status: 'ACTIVE' }, null, opts).lean(),
      ]);

      const seenPins = new Set();
      let migratedCount = 0;
      const conflicts = [];

      for (const mapping of activeMappings) {
        const pin = String(mapping.biometricUserId || '').trim();
        if (!pin || seenPins.has(pin)) {
          conflicts.push({ biometricUserId: pin, reason: 'Duplicate PIN in source mappings' });
          continue;
        }
        seenPins.add(pin);

        await BiometricUserMapping.findOneAndUpdate(
          { deviceId: newDevice._id, biometricUserId: pin },
          {
            $setOnInsert: {
              tenantId: mapping.tenantId || device.tenantId || null,
              deviceId: newDevice._id,
              branchId: targetBranchId,
              subjectType: mapping.subjectType || 'CLIENT',
              clientProfileId: mapping.clientProfileId || null,
              employeeId: mapping.employeeId || null,
              trainerProfileId: mapping.trainerProfileId || null,
              userId: mapping.userId || null,
              biometricUserId: pin,
              mappingType: mapping.mappingType || 'UNIFIED',
              status: 'ACTIVE',
            },
          },
          { ...opts, upsert: true }
        );
        migratedCount += 1;
      }

      await BiometricUserMapping.updateMany(
        { deviceId: device._id, status: 'ACTIVE' },
        { $set: { status: 'INACTIVE' } },
        opts
      );

      await BiometricEnrollment.updateMany(
        { assignedDeviceId: device._id },
        { $set: { assignedDeviceId: newDevice._id } },
        opts
      );

      const oldDeviceUpdated = await BiometricDevice.findByIdAndUpdate(
        device._id,
        {
          $set: {
            isActive: false,
            status: 'REPLACED',
            admsSecretKey: '',
            replacedByDeviceId: newDevice._id,
            replacedAt: now,
            replacedByUserId: adminUser?._id || null,
            replacementReason,
            errorMessage: `Replaced by ${newDevice.serialNumber} on ${now.toISOString()}`,
          },
        },
        { ...opts, returnDocument: 'after' }
      );

      const activatedNewDevice = await BiometricDevice.findByIdAndUpdate(
        newDevice._id,
        { $set: { isActive: true } },
        { ...opts, returnDocument: 'after' }
      );

      if (typeof reservedReplacementSlot === 'string' && device.tenantId) {
        await entitlementService.commitReservation(reservedReplacementSlot, device.tenantId, 'replaceDevice', session ? { session } : {});
      }
      return {
        newDevice: activatedNewDevice || newDevice,
        previousDevice: oldDeviceUpdated,
        migrationSummary: {
          totalSourceMappings: activeMappings.length,
          migratedCount,
          conflictCount: conflicts.length,
          conflicts,
          cancelledCommandsCount: cmdCancelRes?.modifiedCount || 0,
          cancelledSyncJobsCount: jobCancelRes?.modifiedCount || 0,
          sameHardwareFamily,
          faceTemplatesNote:
            'Physical face/fingerprint enrollment on the replacement machine may be required; templates are never assumed transferable across hardware.',
        },
      };
    } catch (innerErr) {
      if (reservedReplacementSlot && device.tenantId) {
        await entitlementService.releaseReservedSlot(
          device.tenantId,
          'biometricDevices',
          1,
          typeof reservedReplacementSlot === 'string' ? { reservationId: reservedReplacementSlot } : {}
        ).catch(() => {});
      }
      if (!session) {
        await BiometricUserMapping.deleteMany({ deviceId: newDevice._id }).catch(() => {});
        await BiometricDevice.deleteOne({ _id: newDevice._id }).catch(() => {});
      }
      throw innerErr;
    }
  });

  if (device.bridgeId) {
    const BridgeRegistration = require('../models/BridgeRegistration');
    await BridgeRegistration.updateOne(
      { _id: device.bridgeId },
      {
        $pull: { assignedDeviceIds: device._id },
      }
    ).catch(() => {});
    await BridgeRegistration.updateOne(
      { _id: device.bridgeId },
      {
        $addToSet: { assignedDeviceIds: replacementResult.newDevice._id },
      }
    ).catch(() => {});
  }

  await Promise.all([
    logDeviceEvent({
      deviceId: replacementResult.previousDevice._id,
      branchId: replacementResult.previousDevice.branchId,
      category: 'ADMIN_ACTION',
      status: 'WARNING',
      action: 'REPLACE_DEVICE',
      message: `Device ${device.serialNumber} marked REPLACED by ${replacementResult.newDevice.serialNumber} (${replacementResult.migrationSummary.migratedCount} mappings migrated).`,
      actorUserId: adminUser?._id || null,
      metadata: {
        newDeviceId: String(replacementResult.newDevice._id),
        newSerialNumber: replacementResult.newDevice.serialNumber,
        ...replacementResult.migrationSummary,
      },
    }),
    logDeviceEvent({
      deviceId: replacementResult.newDevice._id,
      branchId: replacementResult.newDevice.branchId,
      category: 'ADMIN_ACTION',
      status: 'SUCCESS',
      action: 'REPLACE_DEVICE',
      message: `Registered replacement device ${replacementResult.newDevice.serialNumber} replacing ${device.serialNumber}.`,
      actorUserId: adminUser?._id || null,
      metadata: {
        previousDeviceId: String(device._id),
        previousSerialNumber: device.serialNumber,
        ...replacementResult.migrationSummary,
      },
    }),
    PlatformAuditLog.create({
      actorUserId: adminUser?._id || null,
      actorRole: adminUser?.role || 'GYM_ADMIN',
      action: 'BIOMETRIC_DEVICE_REPLACED',
      module: 'BIOMETRIC_ATTENDANCE',
      targetEntity: 'BiometricDevice',
      targetId: String(device._id),
      tenantId: device.tenantId || null,
      branchId: device.branchId || null,
      previousState: {
        deviceId: String(device._id),
        serialNumber: device.serialNumber,
        deviceName: device.deviceName,
      },
      newState: {
        newDeviceId: String(replacementResult.newDevice._id),
        newSerialNumber: replacementResult.newDevice.serialNumber,
        migratedCount: replacementResult.migrationSummary.migratedCount,
      },
      reason: replacementReason,
      ipAddress: req?.ip || req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || '',
      userAgent: req?.headers?.['user-agent'] || '',
    }).catch(() => {}),
  ]);

  return {
    device: replacementResult.newDevice,
    previousDevice: replacementResult.previousDevice,
    replaced: true,
    migrationSummary: replacementResult.migrationSummary,
  };
};

const toggleDeviceStatus = async (id, enable, adminUser) => {
  const device = await BiometricDevice.findById(id);
  if (!device || device.isDeleted || device.status === 'DELETED') {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, device.branchId);
  assertSameTenant(adminUser, device.tenantId, 'Biometric device');

  if (enable) {
    await assertUniqueActiveBranchPurpose({
      branchId: device.branchId,
      devicePurpose: device.devicePurpose || 'CHECK_IN',
      excludeDeviceId: device._id,
    });
  }

  let toggleReservationId = null;
  if (enable && !device.isActive && device.tenantId) {
    const togRes = await entitlementService.assertWithinPlanLimit(device.tenantId, 'biometricDevices', { increment: true });
    toggleReservationId = togRes?.reservationId || null;
  }

  device.isActive = Boolean(enable);
  device.status = enable ? computeEffectiveStatus({ ...device.toObject(), isActive: true, status: 'OFFLINE' }) : 'DISABLED';
  if (enable) device.errorMessage = '';
  try {
    await device.save();
    if (toggleReservationId && device.tenantId) {
      await entitlementService.commitReservation(toggleReservationId, device.tenantId, 'toggleDeviceStatus');
    }
  } catch (saveErr) {
    if (toggleReservationId && device.tenantId) {
      await entitlementService.releaseReservedSlot(device.tenantId, 'biometricDevices', 1, { reservationId: toggleReservationId }).catch(() => {});
    }
    throw saveErr;
  }

  await logDeviceEvent({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'ADMIN_ACTION',
    status: 'INFO',
    action: enable ? 'ENABLE_DEVICE' : 'DISABLE_DEVICE',
    message: `Admin ${enable ? 'enabled' : 'disabled'} ${device.deviceName} (SN: ${device.serialNumber})`,
    actorUserId: adminUser?._id || null,
  });

  return device;
};

const getDeviceDeletePreview = async (id, adminUser) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid biometric device identifier.');
    err.statusCode = 400;
    throw err;
  }
  const device = await BiometricDevice.findById(id).populate('branchId', 'name city code').lean();
  if (!device || device.isDeleted || device.status === 'DELETED') {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, device.branchId?._id || device.branchId);
  assertSameTenant(adminUser, device.tenantId, 'Biometric device');

  const [activeMappingsCount, enrollmentsCount, pendingCommandsCount, pendingSyncJobsCount, historicalAttendanceCount] =
    await Promise.all([
      BiometricUserMapping.countDocuments({ deviceId: device._id, status: 'ACTIVE' }),
      BiometricEnrollment.countDocuments({
        assignedDeviceId: device._id,
        status: { $in: ['DEVICE_USER_READY', 'FACE_ENROLLMENT_PENDING', 'ENROLLED'] },
      }),
      BiometricDeviceCommand.countDocuments({
        deviceId: device._id,
        status: { $in: ['PENDING', 'SENT', 'ACKNOWLEDGED'] },
      }),
      BiometricDeviceSyncJob.countDocuments({
        deviceId: device._id,
        status: { $in: ['PENDING', 'SENT', 'ACKNOWLEDGED'] },
      }),
      Attendance.countDocuments({ deviceId: device._id }),
    ]);

  return {
    deviceId: String(device._id),
    deviceName: device.deviceName,
    serialNumber: device.serialNumber,
    branchId: device.branchId?._id ? String(device.branchId._id) : String(device.branchId || ''),
    branchName: device.branchId?.name || 'Branch',
    ipAddress: device.localIp || device.lastKnownNetworkAddress || '',
    connectionStatus: computeEffectiveStatus(device),
    associatedMembersCount: Math.max(activeMappingsCount, enrollmentsCount),
    pendingCommandsCount,
    pendingSyncJobsCount,
    pendingSyncCount: pendingCommandsCount + pendingSyncJobsCount,
    historicalAttendanceCount,
  };
};

const deleteDevice = async (id, adminUser, { reason = '', req = null } = {}) => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid biometric device identifier.');
    err.statusCode = 400;
    throw err;
  }
  await ensureBiometricDevicePartialIndexes();

  const device = await BiometricDevice.findById(id);
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, device.branchId);
  assertSameTenant(adminUser, device.tenantId, 'Biometric device');

  if (device.isDeleted || device.status === 'DELETED') {
    return {
      deleted: true,
      alreadyDeleted: true,
      deviceId: String(device._id),
      serialNumber: device.serialNumber,
      deviceName: device.deviceName,
      cancelledCommandsCount: 0,
      cancelledSyncJobsCount: 0,
      deactivatedMappingsCount: 0,
      message: 'Biometric device was already deleted.',
    };
  }

  const now = new Date();
  const previousState = {
    deviceName: device.deviceName,
    serialNumber: device.serialNumber,
    branchId: device.branchId ? String(device.branchId) : null,
    status: device.status,
    isActive: device.isActive,
    bridgeId: device.bridgeId ? String(device.bridgeId) : null,
  };

  const claimed = await BiometricDevice.findOneAndUpdate(
    { _id: device._id, isDeleted: { $ne: true }, status: { $ne: 'DELETED' } },
    {
      $set: {
        isDeleted: true,
        deletedAt: now,
        deletedBy: adminUser?._id || null,
        deletionReason: String(reason || '').trim().slice(0, 300),
        isActive: false,
        status: 'DELETED',
        admsSecretKey: '',
        bridgeId: null,
      },
    },
    { returnDocument: 'after' }
  );

  if (!claimed) {
    return {
      deleted: true,
      alreadyDeleted: true,
      deviceId: String(device._id),
      serialNumber: device.serialNumber,
      deviceName: device.deviceName,
      cancelledCommandsCount: 0,
      cancelledSyncJobsCount: 0,
      deactivatedMappingsCount: 0,
      message: 'Biometric device was already deleted.',
    };
  }

  const BridgeRegistration = require('../models/BridgeRegistration');
  const BridgePairingCode = require('../models/BridgePairingCode');

  const [cmdRes, syncJobRes, mappingRes] = await Promise.all([
    BiometricDeviceCommand.updateMany(
      { deviceId: device._id, status: { $in: ['PENDING', 'SENT', 'ACKNOWLEDGED'] } },
      { $set: { status: 'CANCELLED', error: 'Cancelled because biometric device was deleted.' } }
    ),
    BiometricDeviceSyncJob.updateMany(
      { deviceId: device._id, status: { $in: ['PENDING', 'SENT', 'ACKNOWLEDGED'] } },
      { $set: { status: 'CANCELLED', failureReason: 'Cancelled because biometric device was deleted.' } }
    ),
    BiometricUserMapping.updateMany(
      { deviceId: device._id, status: 'ACTIVE' },
      { $set: { status: 'INACTIVE' } }
    ),
    BridgeRegistration.updateMany(
      { assignedDeviceIds: device._id },
      { $pull: { assignedDeviceIds: device._id } }
    ).catch(() => null),
    BridgePairingCode.updateMany(
      { assignedDeviceIds: device._id },
      { $pull: { assignedDeviceIds: device._id } }
    ).catch(() => null),
    PendingBiometricDevice.updateMany(
      {
        ...(device.tenantId ? { tenantId: device.tenantId } : {}),
        serialNumber: device.serialNumber,
        status: 'PENDING_APPROVAL',
      },
      { $set: { status: 'DISMISSED' } }
    ).catch(() => null),
  ]);

  if (device.tenantId) {
    const { reconcileTenantUsage } = require('./saasUsageEntitlementService');
    await reconcileTenantUsage(device.tenantId).catch(() => {});
  }

  const cancelledCommandsCount = cmdRes?.modifiedCount || 0;
  const cancelledSyncJobsCount = syncJobRes?.modifiedCount || 0;
  const deactivatedMappingsCount = mappingRes?.modifiedCount || 0;

  await Promise.all([
    logDeviceEvent({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'ADMIN_ACTION',
      status: 'WARNING',
      action: 'DELETE_DEVICE',
      message: `Admin deleted ${device.deviceName} (SN: ${device.serialNumber}) from GymOS. Cancelled ${cancelledCommandsCount} pending command(s) and ${cancelledSyncJobsCount} sync job(s). Physical device data and historical attendance preserved.`,
      actorUserId: adminUser?._id || null,
      metadata: {
        cancelledCommandsCount,
        cancelledSyncJobsCount,
        deactivatedMappingsCount,
        reason: String(reason || '').trim(),
      },
    }),
    PlatformAuditLog.create({
      actorUserId: adminUser?._id || null,
      actorRole: adminUser?.role || 'GYM_ADMIN',
      action: 'BIOMETRIC_DEVICE_DELETED',
      module: 'BIOMETRIC_ATTENDANCE',
      targetEntity: 'BiometricDevice',
      targetId: String(device._id),
      tenantId: device.tenantId || null,
      branchId: device.branchId || null,
      previousState,
      newState: {
        isDeleted: true,
        status: 'DELETED',
        isActive: false,
        deletedAt: now.toISOString(),
        cancelledCommandsCount,
        cancelledSyncJobsCount,
        deactivatedMappingsCount,
      },
      reason: String(reason || '').trim(),
      ipAddress: req?.ip || req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || '',
      userAgent: req?.headers?.['user-agent'] || '',
    }).catch(() => {}),
  ]);

  return {
    deleted: true,
    alreadyDeleted: false,
    deviceId: String(device._id),
    serialNumber: device.serialNumber,
    deviceName: device.deviceName,
    cancelledCommandsCount,
    cancelledSyncJobsCount,
    deactivatedMappingsCount,
    message: 'Biometric device deleted successfully.',
  };
};

const isWildcardOrLoopbackIp = (value) => {
  const ip = String(value || '').trim().toLowerCase();
  return ip === '0.0.0.0' || ip === '::' || ip === '::1' || ip === '127.0.0.1' || ip === 'localhost';
};

const isLanIpv4 = (value) => {
  const ip = String(value || '').trim();
  if (!ip || isWildcardOrLoopbackIp(ip)) return false;
  const parts = ip.split('.');
  return parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
};

const resolveBridgeConnectivityState = async ({ tenantId = null, branchId = null, bridgeId = null } = {}) => {
  const nowMs = Date.now();
  const cleanTenantId = tenantId && mongoose.Types.ObjectId.isValid(tenantId) ? new mongoose.Types.ObjectId(tenantId) : null;
  const cleanBranchId = branchId && mongoose.Types.ObjectId.isValid(branchId) ? new mongoose.Types.ObjectId(branchId) : null;

  let registeredBridge = null;
  try {
    const BridgeRegistration = mongoose.model('BridgeRegistration');
    const selectFields =
      'bridgeId bridgeName lastHeartbeatAt lastSyncAt localIp bindAddress bridgePort backendUrl queuePending queueFailed lastError softwareVersion installerVersion osInfo hostName status';
    if (bridgeId && mongoose.Types.ObjectId.isValid(bridgeId)) {
      registeredBridge = await BridgeRegistration.findOne({ _id: bridgeId, status: 'ACTIVE' })
        .select(selectFields)
        .lean();
    }
    if (!registeredBridge && cleanTenantId) {
      const filter = { tenantId: cleanTenantId, status: 'ACTIVE' };
      if (cleanBranchId) filter.branchId = cleanBranchId;
      registeredBridge = await BridgeRegistration.findOne(filter)
        .sort({ lastHeartbeatAt: -1 })
        .select(selectFields)
        .lean();
    }
  } catch {
    // BridgeRegistration model may not be loaded in isolated unit tests
  }

  const admsState = await AdmsBridgeState.findOne({
    tenantId: cleanTenantId,
    ...(registeredBridge?.bridgeId ? { bridgeId: registeredBridge.bridgeId } : {}),
  })
    .sort({ lastBridgeHeartbeatAt: -1 })
    .lean()
    .catch(() => null);

  const regMs = registeredBridge?.lastHeartbeatAt ? new Date(registeredBridge.lastHeartbeatAt).getTime() : 0;
  const admsMs = admsState?.lastBridgeHeartbeatAt ? new Date(admsState.lastBridgeHeartbeatAt).getTime() : 0;
  const newestMs = Math.max(regMs, admsMs);
  const lastBridgeHeartbeatAt = newestMs > 0 ? new Date(newestMs).toISOString() : null;
  const elapsed = newestMs > 0 ? nowMs - newestMs : null;
  const available = elapsed !== null && elapsed >= -60000 && elapsed <= 180_000;

  // Prefer the authoritative BridgeRegistration telemetry when it has reported a heartbeat
  const rawLocalIp = String(registeredBridge?.localIp || admsState?.bridgeHost || '').trim();
  const rawBind = String(registeredBridge?.bindAddress || admsState?.bridgeHost || '').trim();
  const lanIp = isLanIpv4(rawLocalIp) ? rawLocalIp : null;
  const bindAddress =
    rawBind && isWildcardOrLoopbackIp(rawBind)
      ? rawBind
      : isWildcardOrLoopbackIp(rawLocalIp)
        ? rawLocalIp
        : rawBind || null;

  const hasTelemetry = Boolean(regMs > 0 || admsMs > 0);
  const regQueuePending =
    regMs > 0 && typeof registeredBridge?.queuePending === 'number' && Number.isFinite(registeredBridge.queuePending)
      ? registeredBridge.queuePending
      : null;
  const admsQueuePending =
    admsMs > 0 && typeof admsState?.queuePending === 'number' && Number.isFinite(admsState.queuePending)
      ? admsState.queuePending
      : null;
  const regQueueFailed =
    regMs > 0 && typeof registeredBridge?.queueFailed === 'number' && Number.isFinite(registeredBridge.queueFailed)
      ? registeredBridge.queueFailed
      : null;
  const admsQueueFailed =
    admsMs > 0 && typeof admsState?.queueFailed === 'number' && Number.isFinite(admsState.queueFailed)
      ? admsState.queueFailed
      : null;

  const queuePending = regMs >= admsMs ? (regQueuePending ?? admsQueuePending) : (admsQueuePending ?? regQueuePending);
  const queueFailed = regMs >= admsMs ? (regQueueFailed ?? admsQueueFailed) : (admsQueueFailed ?? regQueueFailed);

  return {
    available,
    status: available ? 'BRIDGE_CONNECTED' : 'BRIDGE_DISCONNECTED',
    lastBridgeHeartbeatAt,
    lastSyncAt: registeredBridge?.lastSyncAt || null,
    bridgeId: registeredBridge?.bridgeId || admsState?.bridgeId || null,
    bridgeName: registeredBridge?.bridgeName || '',
    lanIp,
    bindAddress,
    bridgeHost: lanIp || '',
    bridgePort: registeredBridge?.bridgePort || admsState?.bridgePort || 8081,
    backendUrl: registeredBridge?.backendUrl || admsState?.backendUrl || '',
    queuePending: hasTelemetry ? queuePending : null,
    queueFailed: hasTelemetry ? queueFailed : null,
    lastError: registeredBridge?.lastError || admsState?.lastError || '',
    lastUnregisteredSerial: admsState?.lastUnregisteredSerial || '',
    lastUnregisteredAt: admsState?.lastUnregisteredAt || null,
    lastUnregisteredIp: admsState?.lastUnregisteredIp || '',
    softwareVersion: registeredBridge?.softwareVersion || registeredBridge?.installerVersion || null,
    osInfo: registeredBridge?.osInfo || '',
    hostName: registeredBridge?.hostName || '',
  };
};

const testDeviceConnection = async (id, adminUser) => {
  const device = await BiometricDevice.findById(id);
  if (!device || device.isDeleted || device.status === 'DELETED') {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, device.branchId);
  assertSameTenant(adminUser, device.tenantId, 'Biometric device');

  if (!device.isActive || device.status === 'DISABLED') {
    return {
      reachable: false,
      effectiveStatus: 'DISABLED',
      message: 'Device is currently disabled by administrator.',
    };
  }

  const effectiveBefore = computeEffectiveStatus(device);
  const ipTelemetry = computeIpTelemetry(device);
  if (effectiveBefore === 'ONLINE') {
    await logDeviceEvent({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'CONNECTION_TEST',
      status: 'SUCCESS',
      action: 'TEST_CONNECTION',
      message: `ADMS connection healthy. Last heartbeat received at ${device.lastSeenAt.toISOString()}`,
      actorUserId: adminUser?._id || null,
    });
    return {
      reachable: true,
      effectiveStatus: 'ONLINE',
      message: 'ADMS heartbeat active and healthy.',
      lastSeenAt: device.lastSeenAt,
      ...ipTelemetry,
    };
  }

  // ADMS devices push outbound from private LAN via the local bridge; cloud backend cannot TCP-ping LAN IPs.
  if (device.communicationProtocol === 'ADMS') {
    const bridgeConnectivity = await resolveBridgeConnectivityState({
      tenantId: device.tenantId,
      branchId: device.branchId,
      bridgeId: device.bridgeId,
    });
    const bridgeAvailable = bridgeConnectivity.available;

    let msg;
    if (device.connectionType === 'BRIDGE_ADMS' && !bridgeAvailable) {
      msg = 'GymOS Connect is not running on the local network. Start GymOS Connect before testing the biometric machine.';
    } else if (ipTelemetry.ipMismatch) {
      msg = `Device is offline. ${ipTelemetry.ipMismatchWarning}`;
    } else if (device.lastSeenAt) {
      msg = `Device offline. Last heartbeat received at ${new Date(device.lastSeenAt).toISOString()}.`;
    } else {
      msg = 'Waiting for initial ADMS heartbeat from GymOS Connect.';
    }

    await logDeviceEvent({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'CONNECTION_TEST',
      status: 'WARNING',
      action: 'TEST_CONNECTION',
      message: msg,
      actorUserId: adminUser?._id || null,
    });

    return {
      reachable: false,
      effectiveStatus: effectiveBefore,
      bridgeAvailable,
      message: msg,
      lastSeenAt: device.lastSeenAt,
      lastKnownNetworkAddress: ipTelemetry.detectedIp || ipTelemetry.configuredIp || '',
      ...ipTelemetry,
    };
  }

  // Fallback real TCP socket check for non-ADMS (TCP) devices
  const tcpRes = await tcpPing(device.localIp, device.tcpPort || 4370, 2500);
  if (!tcpRes.reachable) {
    device.status = 'OFFLINE';
    device.errorMessage = `Not connected via ADMS; TCP ${device.localIp || 'N/A'}:${device.tcpPort} — ${tcpRes.reason}`;
    await device.save();

    await logDeviceEvent({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'CONNECTION_TEST',
      status: 'ERROR',
      action: 'TEST_CONNECTION',
      message: `Connection test failed: ${device.errorMessage}`,
      actorUserId: adminUser?._id || null,
    });

    return {
      reachable: false,
      effectiveStatus: 'OFFLINE',
      message: device.errorMessage,
      lastSeenAt: device.lastSeenAt,
    };
  }

  // TCP reachable but ADMS hasn't pushed yet
  await logDeviceEvent({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'CONNECTION_TEST',
    status: 'WARNING',
    action: 'TEST_CONNECTION',
    message: `TCP port ${device.tcpPort} reachable at ${device.localIp}, waiting for ADMS push heartbeat.`,
    actorUserId: adminUser?._id || null,
  });

  return {
    reachable: true,
    effectiveStatus: effectiveBefore,
    message: `Device TCP port ${device.tcpPort} is reachable. Waiting for ADMS push on port ${device.admsServerPort}.`,
    lastSeenAt: device.lastSeenAt,
  };
};

const syncDevice = async (id, adminUser) => {
  const device = await BiometricDevice.findById(id);
  if (!device || device.isDeleted || device.status === 'DELETED') {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, device.branchId);
  assertSameTenant(adminUser, device.tenantId, 'Biometric device');

  if (!device.isActive || device.status === 'DISABLED') {
    const err = new Error('Cannot sync a disabled device. Enable it first.');
    err.statusCode = 400;
    throw err;
  }

  const effective = computeEffectiveStatus(device);
  if (effective !== 'ONLINE') {
    device.status = 'OFFLINE';
    device.errorMessage = 'Device offline — cannot sync until ADMS heartbeat resumes.';
    await device.save();

    await logDeviceEvent({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'ERROR',
      status: 'ERROR',
      action: 'SYNC_DEVICE',
      message: 'Manual sync requested while device is offline / not connected.',
      actorUserId: adminUser?._id || null,
    });

    return {
      synced: false,
      effectiveStatus: 'OFFLINE',
      message: 'Device is offline / not connected via ADMS. Check network & ADMS server configuration.',
    };
  }

  device.lastSyncAt = new Date();
  device.errorMessage = '';
  await device.save();

  await logDeviceEvent({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'ATTENDANCE_SYNC',
    status: 'SUCCESS',
    action: 'SYNC_DEVICE',
    message: `Admin triggered manual ADMS sync check on ${device.deviceName}.`,
    actorUserId: adminUser?._id || null,
  });

  return {
    synced: true,
    effectiveStatus: 'ONLINE',
    lastSyncAt: device.lastSyncAt,
    message: 'Device is online and synchronized via ADMS.',
  };
};

// ==========================================
// 2. BIOMETRIC USER MAPPING
// ==========================================

const mapBiometricUser = async ({ deviceId, biometricUserId, clientProfileId }, adminUser) => {
  if (!clientProfileId || !mongoose.Types.ObjectId.isValid(clientProfileId)) {
    const err = new Error('A valid ClientProfile ID is required for biometric user mapping.');
    err.statusCode = 400;
    throw err;
  }

  const [device, profile] = await Promise.all([
    BiometricDevice.findById(deviceId),
    ClientProfile.findById(clientProfileId),
  ]);

  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!profile) {
    const err = new Error('ClientProfile not found for the selected member. Ensure the client has a valid profile before biometric mapping.');
    err.statusCode = 404;
    throw err;
  }

  assertAdminBranchAccess(adminUser, device.branchId);
  assertAdminBranchAccess(adminUser, profile.branchId);
  assertSameTenant(adminUser, device.tenantId, 'Biometric device');
  assertSameTenant(adminUser, profile.tenantId, 'Client profile');

  if (String(profile.branchId) !== String(device.branchId)) {
    const err = new Error('Branch mismatch: client belongs to a different branch than the selected biometric device.');
    err.statusCode = 409;
    throw err;
  }

  const cleanBioId = String(biometricUserId).trim();
  if (!cleanBioId) {
    const err = new Error('Biometric User ID is required.');
    err.statusCode = 400;
    throw err;
  }

  const existing = await BiometricUserMapping.findOne({ deviceId: device._id, biometricUserId: cleanBioId });
  if (existing && String(existing.clientProfileId) !== String(profile._id)) {
    const err = new Error(`Biometric ID ${cleanBioId} is already mapped to another member on this device.`);
    err.statusCode = 409;
    throw err;
  }

  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const [clientActiveMapping, pendingPinEnrollment, clientOtherEnrollment] = await Promise.all([
    BiometricUserMapping.findOne({
      deviceId: device._id,
      clientProfileId: profile._id,
      status: 'ACTIVE',
    }).lean(),
    BiometricEnrollment.findOne({
      assignedDeviceId: device._id,
      biometricUserId: cleanBioId,
      status: { $nin: ['REJECTED', 'REVOKED', 'FAILED'] },
    }).lean(),
    BiometricEnrollment.findOne({
      assignedDeviceId: device._id,
      clientProfileId: profile._id,
      status: {
        $in: [
          'APPROVED',
          'AWAITING_PHYSICAL_ENROLLMENT',
          'REMOTE_ENROLLMENT_PENDING',
          'DEVICE_ENROLLMENT_IN_PROGRESS',
          'ENROLLED',
        ],
      },
      biometricUserId: { $nin: ['', null, cleanBioId] },
    }).lean(),
  ]);

  if (clientActiveMapping && clientActiveMapping.biometricUserId !== cleanBioId) {
    const err = new Error(
      `This member already has an active Biometric ID (${clientActiveMapping.biometricUserId}) on this device. Unmap it first.`
    );
    err.statusCode = 409;
    throw err;
  }
  if (pendingPinEnrollment && String(pendingPinEnrollment.clientProfileId) !== String(profile._id)) {
    const err = new Error(
      `Biometric ID ${cleanBioId} is already reserved for another member's enrollment on this device.`
    );
    err.statusCode = 409;
    throw err;
  }
  if (clientOtherEnrollment) {
    const err = new Error(
      `This member already has Biometric ID (${clientOtherEnrollment.biometricUserId}) assigned on this device.`
    );
    err.statusCode = 409;
    throw err;
  }

  const prevMappingSnapshot = await BiometricUserMapping.findOne({
    deviceId: device._id,
    biometricUserId: cleanBioId,
  }).lean();

  const mapping = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const savedMapping = await BiometricUserMapping.findOneAndUpdate(
      { deviceId: device._id, biometricUserId: cleanBioId },
      {
        biometricUserId: cleanBioId,
        clientProfileId: profile._id,
        userId: profile.userId || null,
        deviceId: device._id,
        branchId: device.branchId,
        status: 'ACTIVE',
      },
      { upsert: true, new: true, ...opts }
    );

    try {
      // Sync BiometricEnrollment so overview KPIs and client status reflect the mapped terminal record
      let enrollment = await BiometricEnrollment.findOne(
        { clientProfileId: profile._id, branchId: device.branchId },
        null,
        opts
      );
      const prevStatus = enrollment?.status || 'NOT_STARTED';
      if (!enrollment) {
        enrollment = new BiometricEnrollment({
          clientProfileId: profile._id,
          userId: profile.userId || null,
          branchId: device.branchId,
          enrollmentMethod: 'MANUAL_PHYSICAL',
          enrollmentRequestedAt: new Date(),
        });
      }
      enrollment.assignedDeviceId = device._id;
      enrollment.biometricUserId = cleanBioId;
      enrollment.status = 'ENROLLED';
      enrollment.adminApprovalStatus = 'APPROVED';
      enrollment.deviceEnrollmentStatus = 'ADMIN_CONFIRMED';
      if (enrollment.faceEnrollmentStatus === 'NOT_ENROLLED') {
        enrollment.faceEnrollmentStatus = 'ENROLLED';
      }
      enrollment.enrolledAt = enrollment.enrolledAt || new Date();
      enrollment.enrolledBy = enrollment.enrolledBy || adminUser?._id || null;
      enrollment.failureReason = '';
      enrollment.history.push({
        action: 'ADMIN_MAPPED_USER',
        fromStatus: prevStatus,
        toStatus: 'ENROLLED',
        actorUserId: adminUser?._id || null,
        note: `Mapped Biometric ID ${cleanBioId} on ${device.deviceName} to ${profile.name}`,
      });
      await enrollment.save(opts);
    } catch (enrErr) {
      // Compensating rollback when running without MongoDB replica-set transactions
      if (!session) {
        if (prevMappingSnapshot) {
          await BiometricUserMapping.updateOne(
            { _id: prevMappingSnapshot._id },
            {
              $set: {
                clientProfileId: prevMappingSnapshot.clientProfileId,
                userId: prevMappingSnapshot.userId,
                status: prevMappingSnapshot.status,
              },
            }
          ).catch(() => {});
        } else {
          await BiometricUserMapping.deleteOne({ _id: savedMapping._id }).catch(() => {});
        }
      }
      throw enrErr;
    }

    return savedMapping;
  });

  await logDeviceEvent({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'ADMIN_ACTION',
    status: 'SUCCESS',
    action: 'MAP_USER',
    message: `Mapped Biometric ID ${cleanBioId} -> ${profile.name} (${profile.clientId || profile._id})`,
    actorUserId: adminUser?._id || null,
  });

  return mapping;
};

const unmapBiometricUser = async (mappingId, adminUser) => {
  const mapping = await BiometricUserMapping.findById(mappingId);
  if (!mapping) {
    const err = new Error('Mapping not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, mapping.branchId);
  assertSameTenant(adminUser, mapping.tenantId, 'Biometric mapping');

  await BiometricUserMapping.deleteOne({ _id: mapping._id });

  if (mapping.clientProfileId) {
    const enrollment = await BiometricEnrollment.findOne({
      clientProfileId: mapping.clientProfileId,
      branchId: mapping.branchId,
      biometricUserId: mapping.biometricUserId,
    });
    if (enrollment) {
      const prevStatus = enrollment.status;
      enrollment.status = 'NOT_STARTED';
      enrollment.biometricUserId = '';
      enrollment.accessState = 'DENIED';
      enrollment.accessDenialReason = 'UNMAPPED_BY_ADMIN';
      enrollment.history.push({
        action: 'ADMIN_UNMAPPED_USER',
        fromStatus: prevStatus,
        toStatus: 'NOT_STARTED',
        actorUserId: adminUser?._id || null,
        note: `Admin unmapped Biometric ID ${mapping.biometricUserId}`,
      });
      await enrollment.save();
    }
  }

  await logDeviceEvent({
    deviceId: mapping.deviceId,
    branchId: mapping.branchId,
    category: 'ADMIN_ACTION',
    status: 'INFO',
    action: 'UNMAP_USER',
    message: `Unmapped Biometric ID ${mapping.biometricUserId}`,
    actorUserId: adminUser?._id || null,
  });

  return true;
};

// ==========================================
// 3. ATTENDANCE EVENT PROCESSING & MEMBERSHIP VALIDATION
// ==========================================

const validateMembershipForProfile = async (profile, { branchId = null } = {}) => {
  const { evaluateClientMembershipEligibility } = require('./membershipEligibilityService');
  return evaluateClientMembershipEligibility(profile, { branchId });
};

/**
 * Process a single attendance punch from a registered biometric device.
 * Idempotent: duplicate punches with the same rawEventReference are ignored cleanly.
 */
const processAttendanceEvent = async ({
  device,
  biometricUserId,
  timestamp,
  verificationMethod = 'UNKNOWN',
  eventType = 'CHECK_IN',
  rawEventReference = null,
  allowDeletedQueuedReplay = false,
}) => {
  if (!device || (!allowDeletedQueuedReplay && (!device.isActive || device.status === 'DISABLED' || device.isDeleted || device.status === 'DELETED'))) {
    const err = new Error('Device is not registered or is disabled.');
    err.statusCode = 403;
    throw err;
  }

  const cleanBioId = String(biometricUserId || '').trim();
  if (!cleanBioId) {
    const err = new Error('Biometric user ID is missing in event.');
    err.statusCode = 400;
    throw err;
  }

  const eventTime = timestamp ? new Date(timestamp) : new Date();
  if (Number.isNaN(eventTime.getTime())) {
    const err = new Error('Invalid event timestamp.');
    err.statusCode = 400;
    throw err;
  }

  // Authoritative event type comes from the registered device's configured purpose
  const authoritativeEventType =
    device.devicePurpose === 'CHECK_OUT'
      ? 'CHECK_OUT'
      : device.devicePurpose === 'CHECK_IN'
      ? 'CHECK_IN'
      : eventType;

  const dedupKey = rawEventReference || `${device._id}:${cleanBioId}:${eventTime.toISOString()}`;

  // Idempotency check (exact timestamp / rawEventReference)
  const existing = await Attendance.findOne({ deviceId: device._id, rawEventReference: dedupKey }).lean();
  if (existing) {
    return { duplicate: true, record: existing };
  }

  // Camera/sensor bounce deduplication: ignore repeat punches of the same eventType on the same device within 30 seconds
  const bounceWindowMs = 30 * 1000;
  const recentBounce = await Attendance.findOne({
    deviceId: device._id,
    biometricUserId: cleanBioId,
    eventType: authoritativeEventType,
    checkInTime: {
      $gte: new Date(eventTime.getTime() - bounceWindowMs),
      $lte: new Date(eventTime.getTime() + bounceWindowMs),
    },
  }).lean();
  if (recentBounce) {
    return { duplicate: true, record: recentBounce };
  }

  // Lookup BiometricUserMapping (device-specific first, then branch-level fallback for Check-in/Check-out pair)
  let mapping = await BiometricUserMapping.findOne({
    deviceId: device._id,
    biometricUserId: cleanBioId,
    status: allowDeletedQueuedReplay ? { $in: ['ACTIVE', 'INACTIVE'] } : 'ACTIVE',
  })
    .populate('clientProfileId')
    .populate('employeeId')
    .populate({ path: 'trainerProfileId', populate: { path: 'userId', select: 'name email status' } });

  if (!mapping && device.branchId) {
    mapping = await BiometricUserMapping.findOne({
      branchId: device.branchId,
      biometricUserId: cleanBioId,
      status: 'ACTIVE',
    })
      .populate('clientProfileId')
      .populate('employeeId')
      .populate({ path: 'trainerProfileId', populate: { path: 'userId', select: 'name email status' } });
  }

  // Self-heal if an ENROLLED + GRANTED BiometricEnrollment exists for this device & PIN but mapping was missing
  let fallbackProfile = null;
  if (!mapping) {
    const fallbackEnrollment = await BiometricEnrollment.findOne({
      assignedDeviceId: device._id,
      branchId: device.branchId,
      biometricUserId: cleanBioId,
      status: 'ENROLLED',
      consentStatus: 'GRANTED',
    }).populate('clientProfileId');

    if (fallbackEnrollment?.clientProfileId) {
      const anyPinMapping = await BiometricUserMapping.findOne({
        deviceId: device._id,
        biometricUserId: cleanBioId,
      }).lean();
      if (!anyPinMapping) {
        fallbackProfile = fallbackEnrollment.clientProfileId;
        await BiometricUserMapping.create({
          tenantId: device.tenantId || null,
          deviceId: device._id,
          branchId: device.branchId,
          subjectType: 'CLIENT',
          clientProfileId: fallbackProfile._id,
          userId: fallbackProfile.userId || null,
          biometricUserId: cleanBioId,
          mappingType: 'UNIFIED',
          status: 'ACTIVE',
        }).catch(() => {});
      }
    }
  }

  const dateStr = getKolkataParts(eventTime).dateStr;
  const dayStart = new Date(`${dateStr}T00:00:00+05:30`);

  // Employee biometric attendance path
  if (mapping && (mapping.subjectType === 'EMPLOYEE' || mapping.employeeId)) {
    const employee = mapping.employeeId;
    if (!employee) {
      await logDeviceEvent({
        deviceId: device._id,
        branchId: device.branchId,
        category: 'ATTENDANCE_SYNC',
        status: 'WARNING',
        action: 'UNMAPPED_BIOMETRIC_PUNCH',
        message: `Biometric ID ${cleanBioId} references a missing employee record on ${device.deviceName}.`,
      });
    } else {
      const isInactive = employee.employmentStatus !== 'ACTIVE';
      if (isInactive) {
        await logDeviceEvent({
          deviceId: device._id,
          branchId: device.branchId,
          category: 'ATTENDANCE_SYNC',
          status: 'WARNING',
          action: 'INACTIVE_EMPLOYEE_PUNCH',
          message: `Biometric punch received for inactive employee ${employee.fullName} (${employee.employeeId}, Biometric ID ${cleanBioId}).`,
        });
      } else if (['LINKED', 'PENDING_VERIFICATION'].includes(employee.biometricEnrollmentStatus)) {
        const Employee = require('../models/Employee');
        await Employee.updateOne(
          { _id: employee._id },
          {
            $set: {
              biometricEnrollmentStatus: 'VERIFIED',
              biometricVerifiedAt: new Date(),
              biometricError: '',
            },
          }
        );
      }

      if (!isInactive && ['FACE', 'FINGERPRINT'].includes(verificationMethod)) {
        const staffEnr = await BiometricEnrollment.findOne({
          subjectType: 'EMPLOYEE',
          employeeId: employee._id,
          assignedDeviceId: device._id,
          status: { $in: ['ENROLLED', 'DEVICE_USER_READY', 'FACE_ENROLLMENT_PENDING', 'AWAITING_PHYSICAL_ENROLLMENT', 'APPROVED'] },
        });
        if (staffEnr && staffEnr.status !== 'ENROLLED') {
          const prevStatus = staffEnr.status;
          const nowVerify = new Date();
          staffEnr.status = 'ENROLLED';
          staffEnr.deviceEnrollmentStatus = 'DEVICE_VERIFIED';
          if (verificationMethod === 'FACE') staffEnr.faceEnrollmentStatus = 'ENROLLED';
          if (verificationMethod === 'FINGERPRINT') staffEnr.fingerprintEnrollmentStatus = 'ENROLLED';
          staffEnr.enrolledAt = staffEnr.enrolledAt || nowVerify;
          staffEnr.lastVerifiedAt = nowVerify;
          staffEnr.failureReason = '';
          staffEnr.history.push({
            action: 'BIOMETRIC_VERIFIED_BY_PUNCH',
            fromStatus: prevStatus,
            toStatus: 'ENROLLED',
            timestamp: nowVerify,
            note: `Employee physical ${verificationMethod} verified via ADMS punch on ${device.deviceName}.`,
          });
          await staffEnr.save();
        }
      }

      try {
        const record = await Attendance.create({
          tenantId: device.tenantId || null,
          userId: null,
          clientProfileId: null,
          employeeId: employee._id,
          subjectType: 'EMPLOYEE',
          branchId: device.branchId,
          date: dayStart,
          checkInTime: eventTime,
          eventTime,
          method: 'BIOMETRIC',
          biometricUserId: cleanBioId,
          deviceId: device._id,
          devicePurpose: device.devicePurpose || 'CHECK_IN',
          deviceSerialNumber: device.serialNumber || '',
          eventType: authoritativeEventType,
          verificationMethod,
          source: 'BIOMETRIC_ADMS',
          membershipStatusAtEvent: 'N/A',
          attendanceStatus: isInactive ? 'FLAGGED_SUSPENDED' : 'SUCCESS',
          rawEventReference: dedupKey,
        });
        if (!isInactive) {
          const attendanceNotificationService = require('./attendanceNotificationService');
          await attendanceNotificationService.createAndEmitForEmployeeAttendance({
            attendance: record,
            employee,
            device,
          });
        }
        const { emitAttendanceUpdated } = require('./socketService');
        emitAttendanceUpdated({
          attendanceId: String(record._id),
          tenantId: record.tenantId ? String(record.tenantId) : null,
          branchId: String(record.branchId),
          subjectType: 'EMPLOYEE',
          employeeId: String(employee._id),
          subjectName: employee.fullName,
          eventType: record.eventType,
          checkInTime: record.checkInTime,
          attendanceStatus: record.attendanceStatus,
          deviceId: String(device._id),
          deviceName: device.deviceName,
        });
        return { duplicate: false, record };
      } catch (err) {
        if (err.code === 11000) {
          const dup = await Attendance.findOne({ deviceId: device._id, rawEventReference: dedupKey }).lean();
          return { duplicate: true, record: dup };
        }
        throw err;
      }
    }
  }

  // Trainer biometric attendance path
  if (mapping && (mapping.subjectType === 'TRAINER' || mapping.trainerProfileId)) {
    const trainer = mapping.trainerProfileId;
    if (!trainer) {
      await logDeviceEvent({
        deviceId: device._id,
        branchId: device.branchId,
        category: 'ATTENDANCE_SYNC',
        status: 'WARNING',
        action: 'UNMAPPED_BIOMETRIC_PUNCH',
        message: `Biometric ID ${cleanBioId} references a missing trainer record on ${device.deviceName}.`,
      });
    } else {
      const trainerUser = trainer.userId;
      const isInactive = trainerUser && trainerUser.status !== 'ACTIVE';
      if (!isInactive && ['LINKED', 'PENDING_VERIFICATION'].includes(trainer.biometricEnrollmentStatus)) {
        const TrainerProfile = require('../models/TrainerProfile');
        await TrainerProfile.updateOne(
          { _id: trainer._id },
          {
            $set: {
              biometricEnrollmentStatus: 'VERIFIED',
              biometricVerifiedAt: new Date(),
              biometricError: '',
            },
          }
        );
      }

      if (!isInactive && ['FACE', 'FINGERPRINT'].includes(verificationMethod)) {
        const trainerEnr = await BiometricEnrollment.findOne({
          subjectType: 'TRAINER',
          trainerProfileId: trainer._id,
          assignedDeviceId: device._id,
          status: { $in: ['ENROLLED', 'DEVICE_USER_READY', 'FACE_ENROLLMENT_PENDING', 'AWAITING_PHYSICAL_ENROLLMENT', 'APPROVED'] },
        });
        if (trainerEnr && trainerEnr.status !== 'ENROLLED') {
          const prevStatus = trainerEnr.status;
          const nowVerify = new Date();
          trainerEnr.status = 'ENROLLED';
          trainerEnr.deviceEnrollmentStatus = 'DEVICE_VERIFIED';
          if (verificationMethod === 'FACE') trainerEnr.faceEnrollmentStatus = 'ENROLLED';
          if (verificationMethod === 'FINGERPRINT') trainerEnr.fingerprintEnrollmentStatus = 'ENROLLED';
          trainerEnr.enrolledAt = trainerEnr.enrolledAt || nowVerify;
          trainerEnr.lastVerifiedAt = nowVerify;
          trainerEnr.failureReason = '';
          trainerEnr.history.push({
            action: 'BIOMETRIC_VERIFIED_BY_PUNCH',
            fromStatus: prevStatus,
            toStatus: 'ENROLLED',
            timestamp: nowVerify,
            note: `Trainer physical ${verificationMethod} verified via ADMS punch on ${device.deviceName}.`,
          });
          await trainerEnr.save();
        }
      }

      try {
        const record = await Attendance.create({
          tenantId: device.tenantId || null,
          userId: trainerUser?._id || trainer.userId || null,
          clientProfileId: null,
          employeeId: null,
          trainerProfileId: trainer._id,
          subjectType: 'TRAINER',
          branchId: device.branchId,
          date: dayStart,
          checkInTime: eventTime,
          eventTime,
          method: 'BIOMETRIC',
          biometricUserId: cleanBioId,
          deviceId: device._id,
          devicePurpose: device.devicePurpose || 'CHECK_IN',
          deviceSerialNumber: device.serialNumber || '',
          eventType: authoritativeEventType,
          verificationMethod,
          source: 'BIOMETRIC_ADMS',
          membershipStatusAtEvent: 'N/A',
          attendanceStatus: isInactive ? 'FLAGGED_SUSPENDED' : 'SUCCESS',
          rawEventReference: dedupKey,
        });
        const { emitAttendanceUpdated } = require('./socketService');
        emitAttendanceUpdated({
          attendanceId: String(record._id),
          tenantId: record.tenantId ? String(record.tenantId) : null,
          branchId: String(record.branchId),
          subjectType: 'TRAINER',
          trainerProfileId: String(trainer._id),
          subjectName: trainerUser?.name || 'Trainer',
          eventType: record.eventType,
          checkInTime: record.checkInTime,
          attendanceStatus: record.attendanceStatus,
          deviceId: String(device._id),
          deviceName: device.deviceName,
        });
        return { duplicate: false, record };
      } catch (err) {
        if (err.code === 11000) {
          const dup = await Attendance.findOne({ deviceId: device._id, rawEventReference: dedupKey }).lean();
          return { duplicate: true, record: dup };
        }
        throw err;
      }
    }
  }

  const profile = mapping?.clientProfileId || fallbackProfile || null;
  if (profile) {
    const enrollment = await BiometricEnrollment.findOne({
      clientProfileId: profile._id,
      branchId: device.branchId,
    })
      .select(
        'consentStatus status enrollmentOrigin existingEnrollmentVerificationStatus faceEnrollmentStatus fingerprintEnrollmentStatus'
      )
      .lean();

    const isExplicitlyRevoked =
      !enrollment || enrollment.consentStatus === 'WITHDRAWN' || enrollment.status === 'REVOKED';
    const isMigrated = enrollment?.enrollmentOrigin === 'MIGRATED_EXISTING';
    const isPhysicallyEnrolled = Boolean(
      enrollment &&
        (['ENROLLED', 'FACE_ENROLLED'].includes(enrollment.status) ||
          enrollment.faceEnrollmentStatus === 'ENROLLED' ||
          enrollment.fingerprintEnrollmentStatus === 'ENROLLED')
    );
    const hasEnrollmentAuthorization =
      enrollment &&
      (isMigrated
        ? enrollment.consentStatus === 'GRANTED' || isPhysicallyEnrolled
        : enrollment.consentStatus === 'GRANTED' ||
          ['ENROLLED', 'DEVICE_USER_READY', 'FACE_ENROLLED', 'AWAITING_PHYSICAL_ENROLLMENT', 'APPROVED'].includes(enrollment.status));

    if (isExplicitlyRevoked || !hasEnrollmentAuthorization) {
      await logDeviceEvent({
        tenantId: device.tenantId || null,
        deviceId: device._id,
        branchId: device.branchId,
        category: 'ATTENDANCE_SYNC',
        status: 'WARNING',
        action: 'ATTENDANCE_REJECTED_NO_CONSENT',
        message: `Ignored biometric punch for Biometric ID ${cleanBioId} (${profile.name || profile._id}): biometric authorization is ${enrollment?.consentStatus || 'PENDING'}.`,
        metadata: {
          biometricUserId: cleanBioId,
          clientProfileId: profile._id,
          memberName: profile.name || '',
          enrollmentId: enrollment?._id || null,
          enrollmentOrigin: enrollment?.enrollmentOrigin || '',
          enrollmentStatus: enrollment?.status || '',
          consentStatus: enrollment?.consentStatus || 'PENDING',
          eventTime,
          verificationMethod,
          eventType: authoritativeEventType,
          rawEventReference: dedupKey,
          diagnosticState: 'CONSENT_REQUIRED',
        },
      });
      return {
        duplicate: false,
        accepted: false,
        rejected: true,
        reason: 'CONSENT_REQUIRED',
        record: null,
      };
    }

    if (
      enrollment &&
      !['REVOKED', 'REJECTED'].includes(enrollment.status) &&
      ['FACE', 'FINGERPRINT'].includes(verificationMethod)
    ) {
      const punchTs = eventTime ? new Date(eventTime) : new Date();
      const lastVerTs = enrollment.lastVerifiedAt ? new Date(enrollment.lastVerifiedAt) : null;
      const isNewerOrEqual = !lastVerTs || punchTs.getTime() >= lastVerTs.getTime();
      const needsUpdate =
        isNewerOrEqual &&
        (enrollment.status !== 'ENROLLED' ||
          (verificationMethod === 'FACE' && enrollment.faceEnrollmentStatus !== 'ENROLLED') ||
          (verificationMethod === 'FINGERPRINT' && enrollment.fingerprintEnrollmentStatus !== 'ENROLLED'));

      if (needsUpdate) {
        await BiometricEnrollment.updateOne(
          { _id: enrollment._id },
          {
            $set: {
              status: 'ENROLLED',
              existingEnrollmentVerificationStatus: 'VERIFIED',
              deviceEnrollmentStatus: 'DEVICE_VERIFIED',
              enrolledAt: enrollment.enrolledAt || punchTs,
              lastVerifiedAt: punchTs,
              ...(verificationMethod === 'FACE' ? { faceEnrollmentStatus: 'ENROLLED' } : {}),
              ...(verificationMethod === 'FINGERPRINT' ? { fingerprintEnrollmentStatus: 'ENROLLED' } : {}),
            },
            $push: {
              history: {
                action: 'ENROLLMENT_VERIFIED_BY_ATTENDANCE',
                fromStatus: enrollment.status,
                toStatus: 'ENROLLED',
                note: `Biometric enrollment confirmed via ${verificationMethod} attendance punch on ${device.deviceName}.`,
                timestamp: new Date(),
              },
            },
          }
        );
        try {
          const { getIo } = require('../utils/socket');
          const io = getIo();
          if (io && device.tenantId) {
            io.to(`tenant:${device.tenantId}`).emit('biometric:enrollment-updated', {
              clientProfileId: enrollment.clientProfileId ? String(enrollment.clientProfileId) : null,
              employeeId: enrollment.employeeId ? String(enrollment.employeeId) : null,
              deviceId: String(device._id),
              biometricUserId: cleanBioId,
              verificationMethod,
              status: 'ENROLLED',
            });
          }
        } catch {
          // non-blocking socket emit
        }
      }
    }
  } else {
    // Unknown / unmapped biometric user ? never silently discard; log for admin investigation
    await logDeviceEvent({
      tenantId: device.tenantId || null,
      deviceId: device._id,
      branchId: device.branchId,
      category: 'ATTENDANCE_SYNC',
      status: 'WARNING',
      action: 'UNMAPPED_BIOMETRIC_PUNCH',
      message: `Unmapped biometric punch received for Biometric ID ${cleanBioId} on ${device.deviceName} (${device.serialNumber}).`,
      metadata: {
        biometricUserId: cleanBioId,
        eventTime,
        verificationMethod,
        eventType: authoritativeEventType,
        rawEventReference: dedupKey,
        diagnosticState: 'UNMAPPED_BIOMETRIC_PIN',
      },
    });
  }

    const isCheckOut = authoritativeEventType === 'CHECK_OUT';
  const faceAuthStatus = verificationMethod === 'FACE' ? 'SUCCESS' : 'N/A';

  let membershipStatus = 'N/A';
  let attendanceStatus = 'SUCCESS';
  let accessDecision = 'N/A';
  let accessReason = '';

  // Membership eligibility & access-control grant/revoke apply ONLY to CHECK_IN devices.
  // CHECK_OUT devices record exit independently without triggering entry/door-unlock workflows.
  if (!isCheckOut) {
    const eligibility = await validateMembershipForProfile(profile, { branchId: device.branchId });
    membershipStatus = eligibility.membershipStatus;
    attendanceStatus = eligibility.attendanceStatus;
    accessDecision = eligibility.accessDecision;
    accessReason = eligibility.reason;

    if (profile && (!eligibility.eligible || eligibility.biometricEligible === false)) {
      const { syncBiometricAccessForClient } = require('./membershipEligibilityService');
      syncBiometricAccessForClient(profile).catch(() => {});
    }
  }

  try {
    const record = await Attendance.create({
      tenantId: device.tenantId || null,
      userId: profile?.userId || null,
      clientProfileId: profile?._id || null,
      employeeId: null,
      subjectType: profile ? 'CLIENT' : 'UNKNOWN',
      branchId: device.branchId,
      date: dayStart,
      checkInTime: eventTime,
      eventTime,
      method: 'BIOMETRIC',
      biometricUserId: cleanBioId,
      deviceId: device._id,
      devicePurpose: device.devicePurpose || 'CHECK_IN',
      deviceSerialNumber: device.serialNumber || '',
      eventType: authoritativeEventType,
      verificationMethod,
      source: 'BIOMETRIC_ADMS',
      membershipStatusAtEvent: membershipStatus,
      attendanceStatus,
      faceAuthStatus,
      accessDecision: profile ? (isCheckOut ? 'N/A' : accessDecision) : (isCheckOut ? 'N/A' : 'DENIED'),
      accessDenialReason: profile ? (accessDecision === 'DENIED' ? accessReason : '') : (isCheckOut ? '' : 'UNMAPPED_USER'),
      rawEventReference: dedupKey,
    });

    if (profile) {
      try {
        const attendanceNotificationService = require('./attendanceNotificationService');
        await attendanceNotificationService.createAndEmitForClientAttendance({
          attendance: record,
          client: profile,
          device,
        });
      } catch (notifErr) {
        console.error('Client attendance notification error:', notifErr.message);
      }
    }

    const { emitAttendanceUpdated } = require('./socketService');
    emitAttendanceUpdated({
      attendanceId: String(record._id),
      tenantId: record.tenantId ? String(record.tenantId) : null,
      branchId: String(record.branchId),
      subjectType: record.subjectType,
      clientProfileId: profile ? String(profile._id) : null,
      clientCode: profile?.clientId || '',
      subjectName: profile?.name || `Bio ID ${cleanBioId}`,
      eventType: record.eventType,
      devicePurpose: record.devicePurpose || device.devicePurpose || 'CHECK_IN',
      checkInTime: record.checkInTime,
      eventTime: record.eventTime || record.checkInTime,
      attendanceStatus: record.attendanceStatus,
      accessDecision: record.accessDecision,
      accessDenialReason: record.accessDenialReason || '',
      deviceId: String(device._id),
      deviceName: device.deviceName,
    });

    return { duplicate: false, record };
  } catch (err) {
    if (err.code === 11000) {
      const dup = await Attendance.findOne({ deviceId: device._id, rawEventReference: dedupKey }).lean();
      return { duplicate: true, record: dup };
    }
    throw err;
  }
};

// ==========================================
// 4. ADMS PROTOCOL HANDLERS (eSSL / ZKTeco)
// ==========================================

const findActiveDeviceBySN = async (sn) => {
  if (!sn) return null;
  return BiometricDevice.findOne({
    serialNumber: String(sn).trim().toUpperCase(),
    isDeleted: { $ne: true },
    status: { $ne: 'DELETED' },
  });
};

const findMostRecentDeletedDeviceBySN = async (sn, tenantId = null) => {
  if (!sn) return null;
  const filter = {
    serialNumber: String(sn).trim().toUpperCase(),
    isDeleted: true,
  };
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) {
    filter.tenantId = new mongoose.Types.ObjectId(tenantId);
  }
  return BiometricDevice.findOne(filter).sort({ deletedAt: -1 });
};

const reconcileOfflineAttlogForDeletedDevice = async (
  deletedDevice,
  rawBody,
  { networkAddress = '', requestPath = '' } = {}
) => {
  if (!deletedDevice || !deletedDevice.deletedAt) {
    return { found: false, processed: 0, duplicates: 0, rejected: 0 };
  }
  const lines = String(rawBody || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) {
    return { found: true, processed: 0, duplicates: 0, rejected: 0 };
  }

  const deletedAtMs = new Date(deletedDevice.deletedAt).getTime();
  let processed = 0;
  let duplicates = 0;
  let rejected = 0;

  for (const line of lines) {
    const parts = line.split('\t');
    if (parts.length < 2) {
      rejected += 1;
      continue;
    }
    const pin = parts[0].trim();
    const tsRaw = parts[1].trim();
    const verifyCode = parts[3] !== undefined ? parts[3].trim() : parts[2]?.trim() || '1';
    const parsedTime = new Date(tsRaw.includes('T') ? tsRaw : `${tsRaw.replace(' ', 'T')}+05:30`);
    if (Number.isNaN(parsedTime.getTime()) || parsedTime.getTime() > deletedAtMs) {
      rejected += 1;
      continue;
    }

    const res = await processAttendanceEvent({
      device: deletedDevice,
      biometricUserId: pin,
      timestamp: parsedTime,
      verificationMethod: parseAdmsVerifyCode(verifyCode),
      rawEventReference: `ADMS-DEL-${deletedDevice.serialNumber}-${pin}-${tsRaw}`,
      source: 'BIOMETRIC_ADMS',
      isQueuedReplay: true,
      allowDeletedQueuedReplay: true,
    });
    if (res?.duplicate) duplicates += 1;
    else if (res?.record) processed += 1;
    else rejected += 1;
  }

  if (processed > 0 || duplicates > 0) {
    await logDeviceEvent({
      deviceId: deletedDevice._id,
      branchId: deletedDevice.branchId,
      category: 'ATTENDANCE_SYNC',
      status: 'INFO',
      action: 'OFFLINE_ATTLOG_RECONCILED_POST_DELETE',
      message: `Reconciled ${processed} offline queued punch(es) (${duplicates} duplicate(s), ${rejected} post-delete rejected) from ${networkAddress || 'bridge'} via ${requestPath}`,
    });
  }

  return { found: true, processed, duplicates, rejected };
};

const getAuthorizedAdmsDevices = async (tenantId = null) => {
  const filter = {
    isActive: true,
    isDeleted: { $ne: true },
    status: { $nin: ['DISABLED', 'REPLACED', 'DELETED'] },
  };
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) {
    filter.tenantId = new mongoose.Types.ObjectId(tenantId);
  }
  const devices = await BiometricDevice.find(filter)
    .select('serialNumber tenantId branchId deviceName model communicationProtocol lastSeenAt lastKnownNetworkAddress')
    .sort({ createdAt: 1 })
    .lean();

  return devices.map((d) => ({
    serialNumber: String(d.serialNumber || '').trim().toUpperCase(),
    tenantId: d.tenantId ? String(d.tenantId) : null,
    branchId: d.branchId ? String(d.branchId) : null,
    deviceName: d.deviceName,
    model: d.model,
    communicationProtocol: d.communicationProtocol || 'ADMS',
    lastSeenAt: d.lastSeenAt || null,
    lastKnownNetworkAddress: d.lastKnownNetworkAddress || '',
  }));
};

const recordBridgeHeartbeat = async (payload = {}) => {
  if (mongoose.connection.readyState !== 1) return null;
  const {
    tenantId = null,
    bridgeId = 'default',
    backendUrl = '',
    bridgeHost = '',
    bridgePort = 8081,
  } = payload || {};
  const now = new Date();
  const cleanTenantId = tenantId && mongoose.Types.ObjectId.isValid(tenantId) ? new mongoose.Types.ObjectId(tenantId) : null;
  const update = {
    tenantId: cleanTenantId,
    lastBridgeHeartbeatAt: now,
    ...(backendUrl ? { backendUrl: String(backendUrl).trim() } : {}),
    ...(bridgeHost ? { bridgeHost: String(bridgeHost).trim() } : {}),
    ...(Number.isFinite(Number(bridgePort)) ? { bridgePort: Number(bridgePort) } : {}),
  };
  if (
    Object.prototype.hasOwnProperty.call(payload, 'queuePending') &&
    payload.queuePending !== null &&
    payload.queuePending !== undefined &&
    Number.isFinite(Number(payload.queuePending))
  ) {
    update.queuePending = Math.max(0, Number(payload.queuePending));
  }
  if (
    Object.prototype.hasOwnProperty.call(payload, 'queueFailed') &&
    payload.queueFailed !== null &&
    payload.queueFailed !== undefined &&
    Number.isFinite(Number(payload.queueFailed))
  ) {
    update.queueFailed = Math.max(0, Number(payload.queueFailed));
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'lastError')) {
    update.lastError = String(payload.lastError || '').trim();
  }
  return AdmsBridgeState.findOneAndUpdate(
    { tenantId: cleanTenantId, bridgeId: String(bridgeId || 'default').trim() },
    { $set: update },
    { upsert: true, returnDocument: 'after' }
  );
};

const recordUnregisteredAdmsAttempt = async ({
  tenantId = null,
  serialNumber = '',
  networkAddress = '',
  requestPath = '',
} = {}) => {
  if (mongoose.connection.readyState !== 1) return null;
  const cleanSn = String(serialNumber || '').trim().toUpperCase();
  if (!cleanSn) return null;
  const now = new Date();
  const cleanTenantId = tenantId && mongoose.Types.ObjectId.isValid(tenantId) ? new mongoose.Types.ObjectId(tenantId) : null;
  return AdmsBridgeState.findOneAndUpdate(
    { tenantId: cleanTenantId, bridgeId: 'default' },
    {
      $set: {
        tenantId: cleanTenantId,
        lastUnregisteredSerial: cleanSn,
        lastUnregisteredAt: now,
        lastUnregisteredIp: String(networkAddress || '').trim(),
        lastError: `Unregistered device serial "${cleanSn}" (${requestPath || 'ADMS'}) rejected with 404.`,
      },
    },
    { upsert: true, returnDocument: 'after' }
  );
};

const handleAdmsHeartbeat = async (
  sn,
  { firmwareVersion = '', networkAddress = '', requestPath = 'GET /iclock/getrequest', observedAt = null } = {}
) => {
  const device = await findActiveDeviceBySN(sn);
  if (!device) return null;

  const isInactive = !device.isActive || device.status === 'DISABLED' || device.status === 'REPLACED';
  if (isInactive) {
    return device;
  }

  const nowMs = Date.now();
  let observedDate = new Date(nowMs);
  if (observedAt) {
    const parsed = new Date(observedAt);
    if (!Number.isNaN(parsed.getTime()) && parsed.getTime() <= nowMs + 60_000) {
      observedDate = parsed;
    }
  }
  const observedMs = observedDate.getTime();

  const wasOffline = computeEffectiveStatus(device, nowMs) !== 'ONLINE';
  const cleanFw = firmwareVersion ? String(firmwareVersion).trim() : '';
  const cleanIp = networkAddress ? String(networkAddress).trim() : '';
  const cleanReq = String(requestPath || 'GET /iclock/getrequest').trim();
  const prevSeenMs = device.lastSeenAt ? new Date(device.lastSeenAt).getTime() : 0;
  const prevHbMs = device.lastDeviceHeartbeatAt ? new Date(device.lastDeviceHeartbeatAt).getTime() : 0;

  // Never allow an older heartbeat timestamp to overwrite a newer one
  if (prevSeenMs && observedMs < prevSeenMs) {
    return device;
  }

  const fwUnchanged = !cleanFw || device.firmwareVersion === cleanFw;
  const ipUnchanged = !cleanIp || device.lastKnownNetworkAddress === cleanIp;

  // Throttle redundant MongoDB writes on 10s polls when device is already ONLINE and unchanged
  if (
    !wasOffline &&
    device.status === 'ONLINE' &&
    fwUnchanged &&
    ipUnchanged &&
    prevHbMs &&
    observedMs - prevHbMs < 25_000
  ) {
    return device;
  }

  const effectiveAfter = computeEffectiveStatus(
    { ...(device.toObject ? device.toObject() : device), lastSeenAt: observedDate },
    nowMs
  );

  const updateFields = {
    lastSeenAt: observedDate,
    lastDeviceHeartbeatAt: observedDate,
    lastAdmsRequest: cleanReq,
    lastAdmsRequestAt: observedDate,
    lastAdmsError: '',
    status: effectiveAfter,
    errorMessage: '',
  };
  if (cleanFw) updateFields.firmwareVersion = cleanFw;
  if (cleanIp) updateFields.lastKnownNetworkAddress = cleanIp;

  // Atomic monotonic guard so concurrent requests cannot overwrite newer timestamps
  await BiometricDevice.updateOne(
    {
      _id: device._id,
      $or: [{ lastSeenAt: null }, { lastSeenAt: { $lte: observedDate } }],
    },
    { $set: updateFields }
  );
  Object.assign(device, updateFields);

  // Log heartbeat when transitioning from offline and trigger access reconciliation
  if (wasOffline && effectiveAfter === 'ONLINE') {
    try {
      const socketService = require('./socketService');
      const io = socketService.getIO();
      if (io && device.tenantId) {
        io.to(`tenant:${String(device.tenantId)}`).emit('biometric:device-status', {
          deviceId: String(device._id),
          serialNumber: device.serialNumber,
          effectiveStatus: effectiveAfter,
          connectivityState: 'ONLINE',
          lastSeenAt: observedDate.toISOString(),
          lastHeartbeatAt: observedDate.toISOString(),
        });
      }
    } catch {
      // non-fatal
    }
    await logDeviceEvent({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'HEARTBEAT',
      status: 'SUCCESS',
      action: 'ADMS_HEARTBEAT',
      message: `Device heartbeat received (${device.serialNumber}) — Device is ONLINE.`,
    });

    if (device.accessControlSyncEnabled && mongoose.connection.readyState === 1) {
      const { reconcileDeviceAccess } = require('./biometricAccessControlService');
      reconcileDeviceAccess(device._id, { batchLimit: 25 }).catch((err) => {
        console.error('Heartbeat access reconciliation error:', err.message);
      });
    }
    if (mongoose.connection.readyState === 1) {
      const { requeueOfflineDeviceDeletions } = require('./employeeDeletionRecoveryService');
      requeueOfflineDeviceDeletions(device._id).catch(() => {});
    }
  }

  return device;
};

const syncBridgeDeviceHeartbeats = async ({
  tenantId,
  branchId,
  assignedDeviceIds = [],
  deviceStates = [],
} = {}) => {
  if (mongoose.connection.readyState !== 1) return { synced: 0 };
  if (!tenantId || !branchId || !Array.isArray(deviceStates) || deviceStates.length === 0) {
    return { synced: 0 };
  }

  const cleanAssigned = Array.isArray(assignedDeviceIds) && assignedDeviceIds.length > 0
    ? new Set(assignedDeviceIds.map((id) => String(id)))
    : null;

  let synced = 0;
  const nowMs = Date.now();
  for (const entry of deviceStates) {
    const sn = String(entry?.deviceSerial || entry?.serialNumber || '').trim().toUpperCase();
    if (!sn || !/^[A-Z0-9_-]{3,40}$/.test(sn)) continue;
    const rawTs = entry?.lastHeartbeatAt || entry?.lastSeenAt;
    if (!rawTs) continue;
    const parsed = new Date(rawTs);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() > nowMs + 60_000) continue;

    const device = await BiometricDevice.findOne({
      serialNumber: sn,
      tenantId,
      branchId,
      isActive: true,
      isDeleted: { $ne: true },
      status: { $nin: ['DISABLED', 'REPLACED', 'DELETED'] },
    });
    if (!device) continue;
    if (cleanAssigned && !cleanAssigned.has(String(device._id))) continue;

    const prevSeenMs = device.lastSeenAt ? new Date(device.lastSeenAt).getTime() : 0;
    if (prevSeenMs && parsed.getTime() <= prevSeenMs && device.status === computeEffectiveStatus(device, nowMs)) {
      continue;
    }

    await handleAdmsHeartbeat(sn, {
      firmwareVersion: entry?.firmwareVersion || '',
      networkAddress: entry?.lastIp || '',
      requestPath: 'BRIDGE_HEARTBEAT_SYNC',
      observedAt: parsed,
    });
    synced += 1;
  }

  return { synced };
};

const handleAdmsAttLog = async (
  sn,
  rawBody,
  { networkAddress = '', requestPath = 'POST /iclock/cdata?table=ATTLOG', isQueuedReplay = false } = {}
) => {
  const device = await findActiveDeviceBySN(sn);
  if (!device) return { found: false, processed: 0, duplicates: 0 };
  if (!device.isActive || device.status === 'DISABLED' || device.status === 'REPLACED') {
    await logDeviceEvent({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'ERROR',
      status: 'WARNING',
      action: 'ADMS_ATTLOG_REJECTED',
      message: `Rejected attendance push from ${device.status === 'REPLACED' ? 'replaced' : 'disabled'} device ${device.serialNumber}.`,
    });
    return { found: true, disabled: true, processed: 0, duplicates: 0 };
  }
  const nowAtt = new Date();
  device.lastEventAt = nowAtt;
  device.lastAdmsRequest = String(requestPath || 'POST /iclock/cdata?table=ATTLOG').trim();
  device.lastAdmsRequestAt = nowAtt;
  device.lastAdmsError = '';
  if (!isQueuedReplay) {
    device.lastSeenAt = nowAtt;
    device.lastDeviceHeartbeatAt = nowAtt;
    device.status = 'ONLINE';
    device.errorMessage = '';
  }
  if (networkAddress) device.lastKnownNetworkAddress = String(networkAddress).trim();
  await device.save();

  const lines = String(rawBody || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let processed = 0;
  let duplicates = 0;
  let rejected = 0;
  let malformedCount = 0;

  for (const line of lines) {
    // eSSL / ZKTeco ATTLOG tab-separated format:
    // PIN \t DateTime \t Status \t Verify \t WorkCode \t Reserved1 \t Reserved2
    const parts = line.split('\t');
    if (parts.length < 2) {
      malformedCount += 1;
      continue;
    }

    const biometricUserId = parts[0].trim();
    const rawTs = parts[1].trim();
    const statusCode = parts[2] ?? '0';
    const verifyCode = parts[3] ?? '15';

    if (!biometricUserId || !/^[A-Za-z0-9_-]{1,32}$/.test(biometricUserId)) {
      malformedCount += 1;
      continue;
    }

    // Device local time uses branch/device IANA timezone (defaults to Asia/Kolkata +05:30)
    let offsetStr = '+05:30';
    try {
      const Branch = require('../models/Branch');
      const branchDoc = device.branchId ? await Branch.findById(device.branchId).select('timezone').lean() : null;
      const tz = resolveTimezone(branchDoc, { defaults: { timezone: device.deviceTimezone || 'Asia/Kolkata' } });
      const mins = getTzOffsetMinutes(new Date(), tz);
      const sign = mins < 0 ? '-' : '+';
      const abs = Math.abs(mins);
      offsetStr = `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
    } catch {
      offsetStr = '+05:30';
    }
    const isoLike = rawTs.includes('T') ? rawTs : `${rawTs.replace(' ', 'T')}${offsetStr}`;
    const eventTime = new Date(isoLike);
    if (Number.isNaN(eventTime.getTime())) {
      malformedCount += 1;
      continue;
    }

    const authoritativeEventType =
      device.devicePurpose === 'CHECK_OUT' ? 'CHECK_OUT' : 'CHECK_IN';

    const res = await processAttendanceEvent({
      device,
      biometricUserId,
      timestamp: eventTime,
      verificationMethod: parseAdmsVerifyCode(verifyCode),
      eventType: authoritativeEventType,
      rawEventReference: `${device._id}:${biometricUserId}:${rawTs}`,
    });

    if (res.duplicate) duplicates += 1;
    else if (res.rejected) rejected += 1;
    else processed += 1;
  }

  if (lines.length > 0 && processed === 0 && duplicates === 0 && malformedCount > 0) {
    await logDeviceEvent({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'ERROR',
      status: 'ERROR',
      action: 'ADMS_MALFORMED_PAYLOAD',
      message: `Rejected malformed ATTLOG payload from ${device.serialNumber} (${malformedCount} invalid line(s)).`,
    });
    return { found: true, malformed: true, processed: 0, duplicates: 0 };
  }

  const now = new Date();
  if (!isQueuedReplay) {
    device.lastSeenAt = now;
    device.status = 'ONLINE';
    device.errorMessage = '';
  }
  device.lastSyncAt = now;
  if (processed > 0) device.lastEventAt = now;
  await device.save();

  if (processed > 0 || lines.length > 0) {
    const summaryMessage =
      rejected > 0
        ? `Attendance synchronized: ${processed} new, ${duplicates} duplicate(s) skipped, ${rejected} rejected.`
        : `Attendance synchronized: ${processed} new, ${duplicates} duplicate(s) skipped.`;
    await logDeviceEvent({
      tenantId: device.tenantId || null,
      deviceId: device._id,
      branchId: device.branchId,
      category: 'ATTENDANCE_SYNC',
      status: rejected > 0 ? 'WARNING' : 'SUCCESS',
      action: 'ADMS_ATTLOG',
      message: summaryMessage,
      metadata: {
        processed,
        duplicates,
        rejected,
        malformedCount,
        totalLines: lines.length,
      },
    });
  }

  if (processed > 0) {
    dashboardCache.invalidateOnAttendance(device.tenantId);
  }

  return { found: true, processed, duplicates, rejected };
};

const handleAdmsOperLog = async (
  sn,
  rawBody,
  { networkAddress = '', requestPath = 'POST /iclock/cdata?table=OPERLOG', isQueuedReplay = false } = {}
) => {
  const device = await findActiveDeviceBySN(sn);
  if (!device || !device.isActive || device.status === 'DISABLED' || device.status === 'REPLACED') return null;
  const nowOper = new Date();
  device.lastEventAt = nowOper;
  device.lastAdmsRequest = String(requestPath || 'POST /iclock/cdata?table=OPERLOG').trim();
  device.lastAdmsRequestAt = nowOper;
  device.lastAdmsError = '';
  if (!isQueuedReplay) {
    device.lastSeenAt = nowOper;
    device.lastDeviceHeartbeatAt = nowOper;
    device.status = 'ONLINE';
    device.errorMessage = '';
  }
  if (networkAddress) device.lastKnownNetworkAddress = String(networkAddress).trim();

  const text = String(rawBody || '');
  const parseAndApplyDeviceInfoFields = (device, text) => {
  const s = String(text || '');
  if (!s || !device) return false;
  let updated = false;
  const userMatch = s.match(/\bUserCount=(\d+)/i);
  const fpMatch = s.match(/\bFPCount=(\d+)/i);
  const faceMatch = s.match(/\bFaceCount=(\d+)/i);
  const maxUserMatch = s.match(/~?MaxUserCount=(\d+)/i);
  const maxFpMatch = s.match(/~?Max(?:Finger|FP)Count=(\d+)/i);
  const maxFaceMatch = s.match(/~?MaxFaceCount=(\d+)/i);
  const fwMatch = s.match(/\bFWVersion=([^\s\r\n&;,]+)/i);

  if (userMatch) { device.userCount = Number(userMatch[1]); updated = true; }
  if (fpMatch) { device.fingerprintCount = Number(fpMatch[1]); updated = true; }
  if (faceMatch) { device.faceCount = Number(faceMatch[1]); updated = true; }
  if (maxUserMatch && Number(maxUserMatch[1]) > 0) { device.userCapacity = Number(maxUserMatch[1]); updated = true; }
  if (maxFpMatch && Number(maxFpMatch[1]) > 0) { device.fingerprintCapacity = Number(maxFpMatch[1]); updated = true; }
  if (maxFaceMatch && Number(maxFaceMatch[1]) > 0) { device.faceCapacity = Number(maxFaceMatch[1]); updated = true; }
  if (fwMatch) { device.firmwareVersion = fwMatch[1]; updated = true; }
  return updated;
};

// Parse optional INFO / user counts if pushed by device
  parseAndApplyDeviceInfoFields(device, text);

  // Parse USER PIN=... records if sent in OPERLOG (never store Passwd or templates)
  const existingMap = new Map(
    (device.discoveredUsers || []).map((u) => [u.biometricUserId, u])
  );
  let parsedUsersCount = 0;
  let invalidUsersCount = 0;
  const confirmedFacePins = new Set();
  const reportedUserConfigs = [];
  const operLines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const confirmedFpPins = new Set();
  for (const line of operLines) {
    if (/^FACE\b/i.test(line)) {
      const facePinMatch = line.match(/\bPIN=([^\t\s]+)/i);
      const facePin = facePinMatch ? facePinMatch[1].trim() : '';
      const sizeMatch = line.match(/\bSize=(\d+)/i);
      if (facePin && /^[A-Za-z0-9_-]{1,32}$/.test(facePin) && (!sizeMatch || Number(sizeMatch[1]) > 0)) {
        confirmedFacePins.add(facePin);
      }
      continue;
    }
    if (/^(?:FP|BIODATA)\b/i.test(line)) {
      const fpPinMatch = line.match(/\bPIN=([^\t\s]+)/i);
      const fpPin = fpPinMatch ? fpPinMatch[1].trim() : '';
      const typeMatch = line.match(/\bType=(\d+)/i);
      const sizeMatch = line.match(/\bSize=(\d+)/i);
      const isInvalid = /\bValid=0\b/i.test(line);
      if (!isInvalid && fpPin && /^[A-Za-z0-9_-]{1,32}$/.test(fpPin) && (!sizeMatch || Number(sizeMatch[1]) > 0)) {
        const bioType = typeMatch ? Number(typeMatch[1]) : null;
        if (bioType === 9 || bioType === 2) {
          confirmedFacePins.add(fpPin);
        } else if (bioType === 1 || (/^FP\b/i.test(line) && bioType === null)) {
          confirmedFpPins.add(fpPin);
        }
      }
      continue;
    }
    if (/^OPLOG\b/i.test(line)) {
      const parts = line.replace(/^OPLOG\s+/i, '').split('\t');
      const opCode = Number(parts[0]);
      const opPin = String(parts[3] || '').trim();
      // ZKTeco OPLOG: 6 = enroll fingerprint, 30/34 = enroll face
      if (opPin && /^[A-Za-z0-9_-]{1,32}$/.test(opPin)) {
        if (opCode === 6) confirmedFpPins.add(opPin);
        else if (opCode === 30 || opCode === 34) confirmedFacePins.add(opPin);
      }
      continue;
    }
    if (!/^USER\b/i.test(line)) continue;
    const pinMatch = line.match(/\bPIN=([^\t\s]+)/i);
    const pin = pinMatch ? pinMatch[1].trim() : '';
    if (!pin || !/^[A-Za-z0-9_-]{1,32}$/.test(pin)) {
      invalidUsersCount += 1;
      continue;
    }
    const nameMatch = line.match(/\bName=([^\t\r\n]*)/i);
    const priMatch = line.match(/\bPri=([^\t\s]*)/i);
    const grpMatch = line.match(/\bGrp=([^\t\s]*)/i);
    const tzMatch = line.match(/\bTZ=([^\t\s]*)/i);
    const prevDiscovered = existingMap.get(pin);
    const nowSeen = new Date();
    existingMap.set(pin, {
      biometricUserId: pin,
      name: nameMatch ? nameMatch[1].trim() : (prevDiscovered?.name || ''),
      privilege: priMatch ? priMatch[1].trim() : (prevDiscovered?.privilege || '0'),
      accessGroup: grpMatch && grpMatch[1].trim() !== '' && Number.isFinite(Number(grpMatch[1].trim()))
        ? Number(grpMatch[1].trim())
        : (prevDiscovered?.accessGroup ?? null),
      timezone: tzMatch ? tzMatch[1].trim() : (prevDiscovered?.timezone || ''),
      faceEnrolled:
        prevDiscovered?.faceEnrolled === true
          ? true
          : prevDiscovered?.faceEnrolled === false
            ? false
            : null,
      fingerprintEnrolled:
        prevDiscovered?.fingerprintEnrolled === true
          ? true
          : prevDiscovered?.fingerprintEnrolled === false
            ? false
            : null,
      firstSeenAt: prevDiscovered?.firstSeenAt || prevDiscovered?.seenAt || nowSeen,
      seenAt: nowSeen,
    });
    if (grpMatch || tzMatch) {
      reportedUserConfigs.push({
        pin,
        grp: grpMatch ? grpMatch[1].trim() : null,
        tz: tzMatch ? tzMatch[1].trim() : '',
        reportedAt: nowSeen,
      });
    }
    parsedUsersCount += 1;
  }
  if (parsedUsersCount > 0) {
    device.lastInventoryFetchedAt = nowOper;
  }
  if (parsedUsersCount > 0 || confirmedFacePins.size > 0 || confirmedFpPins.size > 0) {
    const nowSeen = new Date();
    for (const pin of confirmedFacePins) {
      const existing = existingMap.get(pin) || {
        biometricUserId: pin,
        name: '',
        privilege: '0',
        firstSeenAt: nowSeen,
        seenAt: nowSeen,
      };
      existing.faceEnrolled = true;
      existing.seenAt = nowSeen;
      existingMap.set(pin, existing);
    }
    for (const pin of confirmedFpPins) {
      const existing = existingMap.get(pin) || {
        biometricUserId: pin,
        name: '',
        privilege: '0',
        firstSeenAt: nowSeen,
        seenAt: nowSeen,
      };
      existing.fingerprintEnrolled = true;
      existing.seenAt = nowSeen;
      existingMap.set(pin, existing);
    }
    device.discoveredUsers = Array.from(existingMap.values());
  }

  device.lastSeenAt = new Date();
  if (device.isActive && device.status !== 'DISABLED') device.status = 'ONLINE';
  await device.save();

  if (reportedUserConfigs.length > 0 && mongoose.connection.readyState === 1) {
    const { handleOperLogUserConfig } = require('./biometricAccessControlService');
    for (const cfg of reportedUserConfigs) {
      await handleOperLogUserConfig({ device, ...cfg }).catch(() => {});
    }
  }

  // Promote SENT / ACKNOWLEDGED device-user sync jobs to VERIFIED only when independent OPERLOG confirms
  // the expected PIN exists on this exact device (matching serial, deviceId, branchId, PIN, and name)
  if (parsedUsersCount > 0 && device.isActive && device.status !== 'DISABLED' && mongoose.connection.readyState === 1) {
    const BiometricEnrollment = require('../models/BiometricEnrollment');
    const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
    const pendingJobs = await BiometricDeviceSyncJob.find({
      deviceId: device._id,
      status: { $in: ['SENT', 'ACKNOWLEDGED'] },
    });
    for (const job of pendingJobs) {
      const discovered = existingMap.get(job.biometricUserId);
      if (!discovered || String(discovered.biometricUserId).trim() !== String(job.biometricUserId).trim()) {
        continue;
      }
      if (!discovered.name || !String(discovered.name).trim()) continue;

      const enrollment = await BiometricEnrollment.findById(job.enrollmentId)
        .populate('clientProfileId', 'name')
        .populate('employeeId', 'fullName');
      if (!enrollment) continue;
      if (String(enrollment.branchId) !== String(device.branchId)) continue;
      if (String(enrollment.biometricUserId || '').trim() !== String(job.biometricUserId).trim()) continue;
      if (['ENROLLED', 'REVOKED', 'REJECTED'].includes(enrollment.status)) continue;

      const clientName = enrollment.employeeId?.fullName || enrollment.clientProfileId?.name || job.clientName || '';
      if (clientName) {
        const normA = String(discovered.name).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t.length >= 2);
        const normB = String(clientName).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t.length >= 2);
        if (normA.length === 0 || normB.length === 0 || !normA.some((t) => normB.includes(t))) continue;
      }

      job.status = 'VERIFIED';
      job.verifiedAt = new Date();
      job.responseStatus = 'OPERLOG_CONFIRMED';
      job.failureReason = '';
      await job.save();

      const prevStatus = enrollment.status;
      enrollment.deviceUserSyncStatus = 'VERIFIED';
      enrollment.deviceUserSyncError = '';
      enrollment.status = 'DEVICE_USER_READY';
      if (enrollment.faceEnrollmentStatus !== 'ENROLLED') {
        enrollment.faceEnrollmentStatus = 'PENDING';
      }
      enrollment.history.push({
        action: 'DEVICE_USER_VERIFIED',
        fromStatus: prevStatus,
        toStatus: enrollment.status,
        note: `Confirmed device user ${job.biometricUserId} (${discovered.name}) via OPERLOG from ${device.serialNumber}.`,
      });
      await enrollment.save();
    }
  }

  // Promote BiometricEnrollment & Employee records when OPERLOG/BIODATA confirms physical FP or Face credentials
  if ((confirmedFacePins.size > 0 || confirmedFpPins.size > 0) && device.isActive && device.status !== 'DISABLED' && mongoose.connection.readyState === 1) {
    const BiometricEnrollment = require('../models/BiometricEnrollment');
    const Employee = require('../models/Employee');
    const allConfirmedPins = Array.from(new Set([...confirmedFacePins, ...confirmedFpPins]));

    const enrollments = await BiometricEnrollment.find({
      tenantId: device.tenantId || null,
      branchId: device.branchId,
      assignedDeviceId: device._id,
      biometricUserId: { $in: allConfirmedPins },
      status: { $nin: ['REVOKED', 'REJECTED'] },
    });

    for (const enr of enrollments) {
      const pin = String(enr.biometricUserId || '').trim();
      const hasFace = confirmedFacePins.has(pin);
      const hasFp = confirmedFpPins.has(pin);
      let changed = false;

      if (hasFace && enr.faceEnrollmentStatus !== 'ENROLLED') {
        enr.faceEnrollmentStatus = 'ENROLLED';
        changed = true;
      }
      if (hasFp && enr.fingerprintEnrollmentStatus !== 'ENROLLED') {
        enr.fingerprintEnrollmentStatus = 'ENROLLED';
        changed = true;
      }
      if (enr.status !== 'ENROLLED') {
        const prev = enr.status;
        enr.status = 'ENROLLED';
        enr.deviceEnrollmentStatus = 'DEVICE_VERIFIED';
        enr.existingEnrollmentVerificationStatus = 'VERIFIED';
        enr.enrolledAt = enr.enrolledAt || nowOper;
        enr.lastVerifiedAt = nowOper;
        enr.history.push({
          action: 'BIOMETRIC_CREDENTIAL_DETECTED',
          fromStatus: prev,
          toStatus: 'ENROLLED',
          note: `Detected ${[hasFp && 'fingerprint', hasFace && 'face'].filter(Boolean).join(' & ')} enrollment on ${device.deviceName} (${device.serialNumber}).`,
          timestamp: nowOper,
        });
        changed = true;
      }
      if (changed) {
        await enr.save();
      }
    }

    await Employee.updateMany(
      {
        assignedDeviceId: device._id,
        biometricUserId: { $in: allConfirmedPins },
        isDeleted: { $ne: true },
        biometricEnrollmentStatus: { $ne: 'VERIFIED' },
      },
      {
        $set: {
          biometricEnrollmentStatus: 'VERIFIED',
          biometricVerifiedAt: nowOper,
          biometricError: '',
        },
      }
    );

    try {
      const { getIo } = require('../utils/socket');
      const io = getIo();
      if (io && device.tenantId) {
        io.to(`tenant:${device.tenantId}`).emit('biometric:enrollment-updated', {
          deviceId: String(device._id),
          pins: allConfirmedPins,
          status: 'ENROLLED',
        });
      }
    } catch {
      // non-blocking
    }
  }

  // Promote DEVICE_USER_READY / AWAITING_PHYSICAL_ENROLLMENT to ENROLLED when OPERLOG reports FACE enrollment for that PIN
  if (confirmedFacePins.size > 0 && device.isActive && device.status !== 'DISABLED' && mongoose.connection.readyState === 1) {
    const BiometricEnrollment = require('../models/BiometricEnrollment');
    const faceEnrollments = await BiometricEnrollment.find({
      assignedDeviceId: device._id,
      branchId: device.branchId,
      biometricUserId: { $in: Array.from(confirmedFacePins) },
      status: { $in: ['DEVICE_USER_READY', 'FACE_ENROLLMENT_PENDING', 'AWAITING_PHYSICAL_ENROLLMENT', 'APPROVED'] },
    });
    const nowFace = new Date();
    for (const enr of faceEnrollments) {
      if (enr.consentStatus === 'WITHDRAWN') continue;
      const prevStatus = enr.status;
      enr.status = 'ENROLLED';
      enr.faceEnrollmentStatus = 'ENROLLED';
      enr.deviceEnrollmentStatus = 'DEVICE_VERIFIED';
      enr.enrolledAt = enr.enrolledAt || nowFace;
      enr.lastVerifiedAt = nowFace;
      enr.history.push({
        action: 'FACE_ENROLLMENT_CONFIRMED_BY_OPERLOG',
        fromStatus: prevStatus,
        toStatus: 'ENROLLED',
        note: `Physical face template confirmed via OPERLOG on ${device.deviceName} (${device.serialNumber}) for PIN ${enr.biometricUserId}.`,
      });
      await enr.save();

      if (enr.subjectType === 'EMPLOYEE' && enr.employeeId) {
        const Employee = require('../models/Employee');
        await Employee.updateOne(
          { _id: enr.employeeId },
          { $set: { biometricEnrollmentStatus: 'VERIFIED', biometricVerifiedAt: nowFace, biometricError: '' } }
        );
      } else if (enr.subjectType === 'TRAINER' && enr.trainerProfileId) {
        const TrainerProfile = require('../models/TrainerProfile');
        await TrainerProfile.updateOne(
          { _id: enr.trainerProfileId },
          { $set: { biometricEnrollmentStatus: 'VERIFIED', biometricVerifiedAt: nowFace, biometricError: '' } }
        );
      }
    }
  }

  await logDeviceEvent({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'USER_SYNC',
    status: 'INFO',
    action: 'ADMS_OPERLOG',
    message: `Received OPERLOG update from ${device.serialNumber}${parsedUsersCount ? ` (${parsedUsersCount} user record(s) parsed, ${invalidUsersCount} invalid)` : ''}.`,
  });

  return device;
};

// ==========================================
// 5. DASHBOARD QUERIES (ADMIN)
// ==========================================

const getDevicesOverview = async (query = {}) => {
  const filter = {
    isDeleted: { $ne: true },
    status: { $ne: 'DELETED' },
  };
  if (query.tenantId && mongoose.Types.ObjectId.isValid(query.tenantId)) {
    filter.tenantId = query.tenantId;
  }
  if (query.branchId && query.branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(query.branchId)) {
    filter.branchId = query.branchId;
  }

  const todayRange = getKolkataDayRange(getKolkataParts().dateStr);

  const devices = await BiometricDevice.find(filter).populate('branchId', 'name city code').sort({ createdAt: 1 }).lean();
  const deviceIds = devices.map((d) => d._id);

  const bridgeStateFilter = filter.tenantId
    ? { tenantId: filter.tenantId, bridgeId: 'default' }
    : { tenantId: null, bridgeId: 'default' };

  const [todayBioAttendance, activeMappings, deviceEnrollments, bridgeState, commandCounts] = await Promise.all([
    Attendance.find({
      ...(filter.tenantId ? { tenantId: filter.tenantId } : {}),
      ...(filter.branchId ? { branchId: filter.branchId } : {}),
      ...(deviceIds.length > 0 ? { deviceId: { $in: deviceIds } } : { source: 'BIOMETRIC_ADMS' }),
      checkInTime: { $gte: todayRange.start, $lte: todayRange.end },
    })
      .select('deviceId')
      .lean(),
    deviceIds.length > 0
      ? BiometricUserMapping.find({ deviceId: { $in: deviceIds }, status: 'ACTIVE' })
          .select('deviceId biometricUserId')
          .lean()
      : Promise.resolve([]),
    deviceIds.length > 0
      ? BiometricEnrollment.find({
          assignedDeviceId: { $in: deviceIds },
          status: { $in: ['DEVICE_USER_READY', 'FACE_ENROLLMENT_PENDING', 'ENROLLED'] },
        })
          .select('assignedDeviceId biometricUserId status faceEnrollmentStatus fingerprintEnrollmentStatus')
          .lean()
      : Promise.resolve([]),
    resolveBridgeConnectivityState({
      tenantId: bridgeStateFilter.tenantId || query.tenantId || null,
      branchId: query.branchId && query.branchId !== 'ALL' ? query.branchId : null,
    }),
    deviceIds.length > 0
      ? BiometricDeviceCommand.aggregate([
          { $match: { deviceId: { $in: deviceIds }, status: { $in: ['PENDING', 'SENT', 'FAILED'] } } },
          {
            $group: {
              _id: '$deviceId',
              pending: { $sum: { $cond: [{ $in: ['$status', ['PENDING', 'SENT']] }, 1, 0] } },
              failed: { $sum: { $cond: [{ $eq: ['$status', 'FAILED'] }, 1, 0] } },
            },
          },
        ])
      : Promise.resolve([]),
  ]);

  const countByDevice = {};
  for (const a of todayBioAttendance) {
    const dId = String(a.deviceId || '');
    countByDevice[dId] = (countByDevice[dId] || 0) + 1;
  }

  const mappingsByDevice = {};
  for (const m of activeMappings) {
    const dId = String(m.deviceId || '');
    mappingsByDevice[dId] = (mappingsByDevice[dId] || 0) + 1;
  }

  const faceByDevice = {};
  const fingerByDevice = {};
  const readyOrEnrolledPinsByDevice = {};
  for (const e of deviceEnrollments) {
    const dId = String(e.assignedDeviceId || '');
    if (e.biometricUserId) {
      if (!readyOrEnrolledPinsByDevice[dId]) readyOrEnrolledPinsByDevice[dId] = new Set();
      readyOrEnrolledPinsByDevice[dId].add(String(e.biometricUserId));
    }
    if (e.faceEnrollmentStatus === 'ENROLLED') {
      faceByDevice[dId] = (faceByDevice[dId] || 0) + 1;
    }
    if (e.fingerprintEnrollmentStatus === 'ENROLLED') {
      fingerByDevice[dId] = (fingerByDevice[dId] || 0) + 1;
    }
  }

  let online = 0;
  let offline = 0;
  let syncing = 0;

  const cmdStatsByDevice = {};
  for (const row of commandCounts || []) {
    cmdStatsByDevice[String(row._id)] = { pending: row.pending || 0, failed: row.failed || 0 };
  }

  const nowMs = Date.now();
  const enrichedDevices = devices.map((d) => {
    const dId = String(d._id);
    const cmdStats = cmdStatsByDevice[dId] || { pending: 0, failed: 0 };
    const effectiveStatus = computeEffectiveStatus(d, nowMs);
    const health = computeHealthIndicator(effectiveStatus);
    const operationalStatus = computeOperationalStatus(
      d,
      { pendingCommands: cmdStats.pending, failedCommands: cmdStats.failed },
      nowMs
    );
    if (effectiveStatus === 'ONLINE') online += 1;
    else if (effectiveStatus === 'SYNCING') syncing += 1;
    else if (effectiveStatus === 'OFFLINE' || effectiveStatus === 'ERROR') offline += 1;

    const lastSeenSecondsAgo = d.lastSeenAt
      ? Math.max(0, Math.floor((nowMs - new Date(d.lastSeenAt).getTime()) / 1000))
      : null;
    const computedUserCount = Math.max(
      d.userCount || 0,
      (d.discoveredUsers || []).length,
      mappingsByDevice[dId] || 0,
      readyOrEnrolledPinsByDevice[dId]?.size || 0
    );
    const computedFaceCount = Math.max(d.faceCount || 0, faceByDevice[dId] || 0);
    const computedFingerCount = Math.max(d.fingerprintCount || 0, fingerByDevice[dId] || 0);

    const ipTelemetry = computeIpTelemetry(d);

    return {
      ...d,
      devicePurpose: d.devicePurpose || 'CHECK_IN',
      ...ipTelemetry,
      userCount: computedUserCount,
      faceCount: computedFaceCount,
      fingerprintCount: computedFingerCount,
      effectiveStatus,
      operationalStatus,
      pendingCommandCount: cmdStats.pending,
      failedCommandCount: cmdStats.failed,
      deviceStatus: effectiveStatus === 'ONLINE' ? 'DEVICE_ONLINE' : effectiveStatus,
      lastDeviceHeartbeatAt: d.lastDeviceHeartbeatAt || d.lastSeenAt || null,
      lastAdmsRequest: d.lastAdmsRequest || '',
      lastAdmsRequestAt: d.lastAdmsRequestAt || d.lastSeenAt || null,
      lastAdmsError: d.lastAdmsError || d.errorMessage || '',
      lastSeenSecondsAgo,
      health,
      todayAttendanceCount: countByDevice[dId] || 0,
    };
  });

  const bridgeHeartbeatMs = bridgeState?.lastBridgeHeartbeatAt
    ? nowMs - new Date(bridgeState.lastBridgeHeartbeatAt).getTime()
    : null;
  const bridgeConnected =
    Boolean(bridgeState?.available) ||
    (bridgeHeartbeatMs !== null && bridgeHeartbeatMs >= -60000 && bridgeHeartbeatMs <= 180_000);

  const branchAvailabilityMap = {};
  for (const d of enrichedDevices) {
    const bId = String(d.branchId?._id || d.branchId || '');
    if (!bId) continue;
    if (!branchAvailabilityMap[bId]) {
      branchAvailabilityMap[bId] = {
        branchId: bId,
        branchName: d.branchId?.city || d.branchId?.name || '',
        checkIn: { configured: false, deviceId: null, deviceName: '', status: 'NOT_CONFIGURED' },
        checkOut: { configured: false, deviceId: null, deviceName: '', status: 'NOT_CONFIGURED' },
      };
    }
    const slot = d.devicePurpose === 'CHECK_OUT' ? 'checkOut' : 'checkIn';
    if (d.isActive && d.status !== 'REPLACED') {
      branchAvailabilityMap[bId][slot] = {
        configured: true,
        deviceId: String(d._id),
        deviceName: d.deviceName,
        status: d.effectiveStatus,
      };
    }
  }

  return {
    summary: {
      totalDevices: devices.length,
      online,
      offline,
      syncing,
      attendanceToday: todayBioAttendance.length,
    },
    branchAvailability: Object.values(branchAvailabilityMap),
    bridge: {
      status: bridgeConnected ? 'BRIDGE_CONNECTED' : 'BRIDGE_DISCONNECTED',
      connected: bridgeConnected,
      bridgeId: bridgeState?.bridgeId || null,
      bridgeName: bridgeState?.bridgeName || '',
      lastBridgeHeartbeatAt: bridgeState?.lastBridgeHeartbeatAt || null,
      lastSyncAt: bridgeState?.lastSyncAt || null,
      backendUrl: bridgeState?.backendUrl || '',
      lanIp: bridgeState?.lanIp || null,
      bindAddress: bridgeState?.bindAddress || null,
      bridgePort: bridgeState?.bridgePort || 8081,
      queuePending:
        typeof bridgeState?.queuePending === 'number' && bridgeState?.lastBridgeHeartbeatAt
          ? bridgeState.queuePending
          : null,
      queueFailed:
        typeof bridgeState?.queueFailed === 'number' && bridgeState?.lastBridgeHeartbeatAt
          ? bridgeState.queueFailed
          : null,
      cloudPendingCommands: Object.values(cmdStatsByDevice).reduce((sum, s) => sum + (s.pending || 0), 0),
      cloudFailedCommands: Object.values(cmdStatsByDevice).reduce((sum, s) => sum + (s.failed || 0), 0),
      lastError: bridgeState?.lastError || '',
      softwareVersion: bridgeState?.softwareVersion || null,
      lastUnregisteredSerial: bridgeState?.lastUnregisteredSerial || '',
      lastUnregisteredAt: bridgeState?.lastUnregisteredAt || null,
      lastUnregisteredIp: bridgeState?.lastUnregisteredIp || '',
      lastError: bridgeState?.lastError || '',
    },
    devices: enrichedDevices,
  };
};

const getDeviceDetails = async (id) => {
  const device = await BiometricDevice.findById(id).populate('branchId', 'name city code').lean();
  if (!device || device.isDeleted || device.status === 'DELETED') {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }

  const nowParts = getKolkataParts();
  const todayRange = getKolkataDayRange(nowParts.dateStr);
  const monthRange = getKolkataMonthRange(nowParts.year, nowParts.month);

  const [todayCount, monthCount, logs, mappings, enrollments, pendingCommandsCount, failedCommandsCount, pendingSyncJobsCount, failedSyncJobsCount, bridgeState] = await Promise.all([
    Attendance.countDocuments({
      deviceId: device._id,
      checkInTime: { $gte: todayRange.start, $lte: todayRange.end },
    }),
    Attendance.countDocuments({
      deviceId: device._id,
      checkInTime: { $gte: monthRange.start, $lte: monthRange.end },
    }),
    BiometricDeviceLog.find({ deviceId: device._id })
      .populate('actorUserId', 'name')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
    BiometricUserMapping.find({ deviceId: device._id })
      .populate('clientProfileId', 'clientId name phone email status')
      .sort({ createdAt: -1 })
      .lean(),
    BiometricEnrollment.find({
      assignedDeviceId: device._id,
      status: { $in: ['DEVICE_USER_READY', 'FACE_ENROLLMENT_PENDING', 'ENROLLED'] },
    })
      .select('faceEnrollmentStatus fingerprintEnrollmentStatus')
      .lean(),
    BiometricDeviceCommand.countDocuments({ deviceId: device._id, status: { $in: ['PENDING', 'SENT'] } }),
    BiometricDeviceCommand.countDocuments({ deviceId: device._id, status: 'FAILED' }),
    BiometricDeviceSyncJob.countDocuments({ deviceId: device._id, status: { $in: ['PENDING', 'SENT'] } }),
    BiometricDeviceSyncJob.countDocuments({ deviceId: device._id, status: 'FAILED' }),
    resolveBridgeConnectivityState({
      tenantId: device.tenantId,
      branchId: device.branchId,
      bridgeId: device.bridgeId,
    }),
  ]);

  const nowMs = Date.now();
  const effectiveStatus = computeEffectiveStatus(device, nowMs);
  const health = computeHealthIndicator(effectiveStatus);
  const ipTelemetry = computeIpTelemetry(device);
  const lastSeenSecondsAgo = device.lastSeenAt
    ? Math.max(0, Math.floor((nowMs - new Date(device.lastSeenAt).getTime()) / 1000))
    : null;
  const bridgeAvailable = Boolean(bridgeState?.available);

  const activeMappingCount = mappings.filter((m) => m.status === 'ACTIVE').length;
  const faceEnrolledCount = enrollments.filter((e) => e.faceEnrollmentStatus === 'ENROLLED').length;
  const fingerEnrolledCount = enrollments.filter((e) => e.fingerprintEnrollmentStatus === 'ENROLLED').length;

  return {
    device: {
      ...device,
      ...ipTelemetry,
      userCount: Math.max(device.userCount || 0, (device.discoveredUsers || []).length, activeMappingCount),
      faceCount: Math.max(device.faceCount || 0, faceEnrolledCount),
      fingerprintCount: Math.max(device.fingerprintCount || 0, fingerEnrolledCount),
      effectiveStatus,
      lastSeenSecondsAgo,
      health,
      attendanceToday: todayCount,
      attendanceThisMonth: monthCount,
      mappedMembersCount: activeMappingCount,
      pendingSyncCount: Math.max(pendingCommandsCount, pendingSyncJobsCount),
      failedSyncCount: failedCommandsCount + failedSyncJobsCount,
      bridgeStatus: {
        available: bridgeAvailable,
        status: bridgeAvailable ? 'BRIDGE_CONNECTED' : 'BRIDGE_DISCONNECTED',
        lastBridgeHeartbeatAt: bridgeState?.lastBridgeHeartbeatAt || null,
        bridgeHost: bridgeState?.bridgeHost || '',
        bridgePort: bridgeState?.bridgePort || 8081,
      },
    },
    logs,
    mappings,
  };
};

const getBiometricAttendance = async (query = {}) => {
  const {
    tenantId,
    branchId,
    date,
    deviceId,
    verificationMethod,
    membershipStatus,
    attendanceStatus,
    search,
    page = 1,
    limit = 20,
  } = query;

  const filter = { source: 'BIOMETRIC_ADMS' };
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) {
    filter.tenantId = tenantId;
  }
  if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)) {
    filter.branchId = branchId;
  }
  if (deviceId && deviceId !== 'ALL' && mongoose.Types.ObjectId.isValid(deviceId)) {
    filter.deviceId = deviceId;
  }
  if (verificationMethod && verificationMethod !== 'ALL') {
    filter.verificationMethod = verificationMethod;
  }
  if (membershipStatus && membershipStatus !== 'ALL') {
    filter.membershipStatusAtEvent = membershipStatus;
  }
  if (attendanceStatus && attendanceStatus !== 'ALL') {
    filter.attendanceStatus = attendanceStatus;
  }

  const targetDateStr = date ? date.slice(0, 10) : getKolkataParts().dateStr;
  const dayRange = getKolkataDayRange(targetDateStr);
  filter.checkInTime = { $gte: dayRange.start, $lte: dayRange.end };

  const records = await Attendance.find(filter)
    .populate('clientProfileId', 'clientId name phone')
    .populate('employeeId', 'employeeId fullName department designation')
    .populate('userId', 'name phone')
    .populate('branchId', 'name city')
    .populate('deviceId', 'deviceName model serialNumber')
    .sort({ checkInTime: -1 })
    .lean();

  let mapped = records.map((r) => ({
    id: r._id,
    subjectType: r.subjectType || (r.employeeId ? 'EMPLOYEE' : r.clientProfileId ? 'CLIENT' : 'UNKNOWN'),
    memberName: r.employeeId?.fullName || r.clientProfileId?.name || r.userId?.name || 'Unmapped Biometric User',
    memberId: r.employeeId?.employeeId || r.clientProfileId?.clientId || 'UNMAPPED',
    biometricUserId: r.biometricUserId,
    branch: r.branchId?.city || r.branchId?.name || '—',
    device: r.deviceId ? `${r.deviceId.model} (${r.deviceId.deviceName})` : '—',
    verificationMethod: r.verificationMethod,
    checkInTime: r.checkInTime,
    membershipStatus: r.membershipStatusAtEvent,
    attendanceStatus: r.attendanceStatus,
    accessDecision: r.accessDecision || 'ALLOWED',
    accessDenialReason: r.accessDenialReason || '',
    faceAuthStatus: r.faceAuthStatus || 'N/A',
  }));

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    mapped = mapped.filter(
      (m) =>
        m.memberName.toLowerCase().includes(q) ||
        m.memberId.toLowerCase().includes(q) ||
        String(m.biometricUserId || '').toLowerCase().includes(q)
    );
  }

  const parsedPage = Math.max(1, parseInt(page, 10) || 1);
  const parsedLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const total = mapped.length;
  const rows = mapped.slice((parsedPage - 1) * parsedLimit, parsedPage * parsedLimit);

  return {
    date: targetDateStr,
    total,
    page: parsedPage,
    limit: parsedLimit,
    totalPages: Math.max(1, Math.ceil(total / parsedLimit)),
    records: rows,
  };
};

// ==========================================
// 6. SAFE ADMS COMMAND QUEUE (STRICT ALLOWLIST)
// ==========================================

const ALLOWED_READ_ONLY_COMMANDS = Object.freeze({
  INFO: 'INFO',
  CHECK: 'CHECK',
  DATA_QUERY_USERINFO: 'DATA QUERY USERINFO',
});

const ALLOWED_REMOTE_USER_COMMAND = 'DATA_UPDATE_USERINFO';
const ALLOWED_DELETE_USER_COMMAND = 'DATA_DELETE_USERINFO';
const RESERVED_TEST_PIN = String(process.env.BIOMETRIC_TEST_PIN || '9999').trim() || '9999';

const isRemoteUserSyncFeatureEnabled = () => process.env.BIOMETRIC_REMOTE_USER_SYNC !== 'false';

const deviceSupportsRemoteUserSync = (device) => {
  if (!device) return false;
  if (device.supportsRemoteEnrollment) return true;
  if (device.capabilities?.supportsRemoteUserSync) return true;
  const spec = findSupportedModel(device.manufacturer, device.model);
  return Boolean(spec?.capabilities?.supportsRemoteUserSync);
};

const FORBIDDEN_COMMAND_PATTERNS = [
  /CLEAR/i,
  /DELETE/i,
  /RESET/i,
  /REBOOT/i,
  /SHUTDOWN/i,
  /DATA[\s_]+UPDATE/i,
  /ENROLL/i,
  /SET[\s_]+OPTION/i,
];

const CONTROL_CHAR_RE = /[\r\n\t\0]/;
const STRICT_NUMERIC_PIN_RE = /^[1-9]\d{0,8}$/;
const LEADING_ZERO_NUMERIC_PIN_RE = /^(?!0+$)\d{1,9}$/;
const ALPHANUMERIC_PIN_RE = /^[A-Za-z0-9_-]{1,24}$/;
const APPROVED_ACCESS_CONFIGS = Object.freeze({
  1: { grp: 1, tz: '0000000100000000' },
  2: { grp: 2, tz: '0000000000000000' },
  0: { grp: 0, tz: '0000000000000000' },
});
const STRICT_DATA_UPDATE_USERINFO_PAYLOAD_RE =
  /^DATA UPDATE USERINFO PIN=(?!0+(?:\t|$))[A-Za-z0-9_-]{1,24}\tName=[A-Za-z0-9 ._-]{1,24}\tPrivilege=0\t(?:Card=\tPasswd=\t)?(?:Grp=1|Grp=1\tTZ=0000000100000000|Grp=(?:0|2)\tTZ=0000000000000000)$/;
const STRICT_DATA_DELETE_USERINFO_PAYLOAD_RE = /^DATA DELETE USERINFO PIN=(?!0+(?:\t|$))[A-Za-z0-9_-]{1,24}$/;

const deviceSupportsAlphanumericPin = (device) => {
  if (!device) return false;
  if (device.capabilities?.pinConstraints?.allowAlphanumeric || device.capabilities?.allowAlphanumeric) {
    return true;
  }
  const spec = findSupportedModel(device.manufacturer, device.model);
  return Boolean(spec?.pinConstraints?.allowAlphanumeric);
};

const validateNumericPin = (pin, { allowLeadingZeros = false, allowAlphanumeric = false } = {}) => {
  const raw = String(pin ?? '');
  if (CONTROL_CHAR_RE.test(raw)) {
    const err = new Error('Invalid biometric PIN: control characters are not allowed.');
    err.statusCode = 400;
    throw err;
  }
  const clean = raw.trim();
  if (allowAlphanumeric) {
    if (!ALPHANUMERIC_PIN_RE.test(clean) || /^0+$/.test(clean)) {
      const err = new Error('Invalid biometric PIN: must be 1-24 alphanumeric, dash, or underscore characters.');
      err.statusCode = 400;
      throw err;
    }
    return clean;
  }
  const re = allowLeadingZeros ? LEADING_ZERO_NUMERIC_PIN_RE : STRICT_NUMERIC_PIN_RE;
  if (!re.test(clean)) {
    const hasLetters = /[A-Za-z]/.test(clean);
    const err = new Error(
      hasLetters
        ? `Device PIN format incompatible: alphanumeric PIN "${clean}" is not supported by this numeric-only device.`
        : allowLeadingZeros
          ? 'Invalid biometric PIN: must be a 1-9 digit non-zero numeric value.'
          : 'Invalid biometric PIN: must be a positive 1-9 digit integer.'
    );
    err.statusCode = 400;
    if (hasLetters) err.code = 'DEVICE_PIN_INCOMPATIBLE';
    throw err;
  }
  return clean;
};

const sanitizeDeviceUserName = (name) => {
  const raw = String(name ?? '');
  if (CONTROL_CHAR_RE.test(raw)) {
    const err = new Error('Invalid client name: CR/LF/tab/null control characters are not allowed.');
    err.statusCode = 400;
    throw err;
  }
  const cleaned = raw
    .replace(/[^A-Za-z0-9 ._-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24)
    .trim();
  if (!cleaned) {
    const err = new Error('Invalid client name: sanitized name cannot be empty.');
    err.statusCode = 400;
    throw err;
  }
  return cleaned;
};

const buildDataUpdateUserInfoPayload = ({
  pin,
  name,
  grp = 1,
  tz = null,
  allowLeadingZeros = false,
  allowAlphanumeric = false,
  preserveCredentials = false,
}) => {
  const cleanPin = validateNumericPin(pin, { allowLeadingZeros, allowAlphanumeric });
  const cleanName = sanitizeDeviceUserName(name);
  const numericGrp = Number(grp);
  if (![0, 1, 2].includes(numericGrp)) {
    const err = new Error('Invalid access group: only Grp=0, Grp=1, or Grp=2 is permitted.');
    err.statusCode = 400;
    throw err;
  }

  const credSegment = preserveCredentials ? '' : 'Card=\tPasswd=\t';
  let payload;
  if (tz !== null && tz !== undefined && String(tz).trim() !== '') {
    const expectedTz = APPROVED_ACCESS_CONFIGS[numericGrp].tz;
    const cleanTz = String(tz).trim();
    if (cleanTz !== expectedTz) {
      const err = new Error(`Invalid timezone "${cleanTz}" for Grp=${numericGrp}. Expected ${expectedTz}.`);
      err.statusCode = 400;
      throw err;
    }
    payload = `DATA UPDATE USERINFO PIN=${cleanPin}\tName=${cleanName}\tPrivilege=0\t${credSegment}Grp=${numericGrp}\tTZ=${cleanTz}`;
  } else {
    if (numericGrp !== 1) {
      const err = new Error(`TZ is required when Grp=${numericGrp}.`);
      err.statusCode = 400;
      throw err;
    }
    payload = `DATA UPDATE USERINFO PIN=${cleanPin}\tName=${cleanName}\tPrivilege=0\t${credSegment}Grp=1`;
  }

  if (!STRICT_DATA_UPDATE_USERINFO_PAYLOAD_RE.test(payload)) {
    const err = new Error('Constructed DATA UPDATE USERINFO payload failed strict validation.');
    err.statusCode = 400;
    throw err;
  }
  return { cleanPin, cleanName, grp: numericGrp, tz: tz ? String(tz).trim() : '', payload };
};

const isValidDataUpdateUserInfoPayload = (payload) =>
  typeof payload === 'string' && STRICT_DATA_UPDATE_USERINFO_PAYLOAD_RE.test(payload);

const assertAdminBranchAccess = (adminUser, targetBranchId) => {
  const adminBranch = adminUser?.branchId?._id || adminUser?.branchId;
  if (!adminBranch || !targetBranchId) return;
  if (String(adminBranch) !== String(targetBranchId)) {
    const err = new Error('Access denied: resource belongs to a different branch.');
    err.statusCode = 403;
    throw err;
  }
};

let commandSeqCounter = 0;
const generateUniqueCommandId = () => {
  commandSeqCounter = (commandSeqCounter + 1) % 1000;
  // 32-bit signed integer safe numeric ID (<= 1,999,999,999) for eSSL/ZKTeco ZMM510 firmware
  const epochSlice = Math.floor(Date.now() / 1000) % 2000000;
  return `${epochSlice}${String(commandSeqCounter).padStart(3, '0')}`;
};

const updateLinkedSyncJobOnCommandState = async (cmd, { jobStatus, enrollmentSyncStatus, enrollmentStatus = null, failureReason = '', responseStatus = '' }) => {
  if (!cmd?.syncJobId || mongoose.connection.readyState !== 1) return;
  try {
    const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
    const BiometricEnrollment = require('../models/BiometricEnrollment');
    const job = await BiometricDeviceSyncJob.findById(cmd.syncJobId);
    if (!job) return;
    // Never downgrade an already VERIFIED job
    if (job.status === 'VERIFIED') return;

    const now = new Date();
    job.status = jobStatus;
    if (responseStatus) job.responseStatus = responseStatus;
    if (failureReason !== undefined) job.failureReason = failureReason;
    if (jobStatus === 'SENT') job.lastAttemptAt = now;
    if (jobStatus === 'ACKNOWLEDGED') job.acknowledgedAt = job.acknowledgedAt || now;
    await job.save();

    const enrollment = await BiometricEnrollment.findById(job.enrollmentId);
    if (!enrollment) return;
    enrollment.deviceUserSyncStatus = enrollmentSyncStatus;
    if (failureReason !== undefined) enrollment.deviceUserSyncError = failureReason;
    if (
      enrollmentStatus &&
      !['ENROLLED', 'REVOKED', 'REJECTED', 'DEVICE_USER_READY'].includes(enrollment.status)
    ) {
      enrollment.status = enrollmentStatus;
    }
    await enrollment.save();
  } catch (err) {
    console.error('SyncJob state update error:', err.message);
  }
};

const queueDeviceCommand = async (
  deviceId,
  {
    commandType,
    rawCommand = '',
    pin = '',
    name = '',
    syncJobId = null,
    isTestCommand = false,
    allowLeadingZeros = false,
    allowAlphanumeric = false,
  } = {},
  adminUser = null
) => {
  const normalizedType = String(commandType || '').trim().toUpperCase();
  const rawStr = String(rawCommand || '');
  if (CONTROL_CHAR_RE.test(rawStr)) {
    const err = new Error('Command rejected: CR/LF control characters are not allowed.');
    err.statusCode = 403;
    throw err;
  }

  let commandPayload = ALLOWED_READ_ONLY_COMMANDS[normalizedType];
  let targetPin = '';

  if (normalizedType === ALLOWED_REMOTE_USER_COMMAND) {
    if (rawStr.trim()) {
      const err = new Error('Command rejected: arbitrary command text is prohibited for DATA_UPDATE_USERINFO.');
      err.statusCode = 403;
      throw err;
    }
    if (!isRemoteUserSyncFeatureEnabled()) {
      const err = new Error('Remote user creation is disabled (BIOMETRIC_REMOTE_USER_SYNC is not enabled).');
      err.statusCode = 403;
      throw err;
    }
    const built = buildDataUpdateUserInfoPayload({ pin, name, allowLeadingZeros, allowAlphanumeric });
    commandPayload = built.payload;
    targetPin = built.cleanPin;
  } else {
    const rawCheck = `${normalizedType} ${rawStr}`;
    if (FORBIDDEN_COMMAND_PATTERNS.some((re) => re.test(rawCheck))) {
      const err = new Error('Command rejected: destructive or mutating device commands are strictly prohibited.');
      err.statusCode = 403;
      throw err;
    }
    if (!commandPayload) {
      const err = new Error(
        `Unsupported commandType "${commandType}". Allowed commands: ${[
          ...Object.keys(ALLOWED_READ_ONLY_COMMANDS),
          ALLOWED_REMOTE_USER_COMMAND,
        ].join(', ')}.`
      );
      err.statusCode = 400;
      throw err;
    }
  }

  const device = await BiometricDevice.findById(deviceId);
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }

  assertAdminBranchAccess(adminUser, device.branchId);
  if (adminUser) {
    assertSameTenant(adminUser, device.tenantId, 'Biometric device');
  }

  if (!device.isActive || device.status === 'DISABLED' || device.status === 'REPLACED') {
    const err = new Error('Cannot queue command for a disabled or replaced device.');
    err.statusCode = 400;
    throw err;
  }

  if (normalizedType === ALLOWED_REMOTE_USER_COMMAND && !deviceSupportsRemoteUserSync(device)) {
    const err = new Error('Device does not support remote user synchronization.');
    err.statusCode = 403;
    throw err;
  }

  if (!isTestCommand) {
    const existingActive = await BiometricDeviceCommand.findOne({
      deviceId: device._id,
      commandType: normalizedType,
      targetPin: targetPin || '',
      commandPayload,
      status: { $in: ['PENDING', 'SENT'] },
    }).sort({ createdAt: -1 });
    if (existingActive) {
      return existingActive;
    }
    if (normalizedType === ALLOWED_REMOTE_USER_COMMAND && targetPin) {
      await BiometricDeviceCommand.updateMany(
        {
          deviceId: device._id,
          commandType: ALLOWED_REMOTE_USER_COMMAND,
          targetPin,
          status: 'PENDING',
        },
        {
          $set: {
            status: 'SUPERSEDED',
            completedAt: new Date(),
            error: 'Superseded by newer DATA_UPDATE_USERINFO command.',
          },
        }
      );
    }
  }

  const cmd = await BiometricDeviceCommand.create({
    tenantId: device.tenantId || null,
    deviceId: device._id,
    branchId: device.branchId,
    commandId: generateUniqueCommandId(),
    commandType: normalizedType,
    commandPayload,
    syncJobId: syncJobId || null,
    targetPin,
    isTestCommand: Boolean(isTestCommand),
    status: 'PENDING',
    createdBy: adminUser?._id || null,
  });

  await logDeviceEvent({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'ADMIN_ACTION',
    status: 'INFO',
    action: 'QUEUE_COMMAND',
    message: `Queued ADMS command ${normalizedType} (ID: ${cmd.commandId}) for ${device.serialNumber}`,
    actorUserId: adminUser?._id || null,
  });

  return cmd;
};

/**
 * Dedicated test-only command helper using the reserved test PIN (default 9999).
 * Never reuses an existing client's biometric PIN or creates enrollment/attendance records.
 */
const queueTestDeviceUserCommand = async (
  deviceId,
  { pin = RESERVED_TEST_PIN, name = 'ADMS Test User' } = {},
  adminUser = null
) => {
  const cleanPin = validateNumericPin(pin);
  if (cleanPin !== RESERVED_TEST_PIN) {
    const err = new Error(`Test-only mode only permits reserved test PIN ${RESERVED_TEST_PIN}.`);
    err.statusCode = 403;
    throw err;
  }

  const [existingMapping, existingEnrollment] = await Promise.all([
    BiometricUserMapping.findOne({ deviceId, biometricUserId: cleanPin }).select('_id').lean(),
    BiometricEnrollment.findOne({
      assignedDeviceId: deviceId,
      biometricUserId: cleanPin,
      status: { $nin: ['REJECTED', 'REVOKED', 'FAILED'] },
    })
      .select('_id')
      .lean(),
  ]);

  if (existingMapping || existingEnrollment) {
    const err = new Error(`Reserved test PIN ${cleanPin} is already in use by an existing client on this device.`);
    err.statusCode = 409;
    throw err;
  }

  return queueDeviceCommand(
    deviceId,
    {
      commandType: ALLOWED_REMOTE_USER_COMMAND,
      pin: cleanPin,
      name,
      isTestCommand: true,
    },
    adminUser
  );
};

const getDeviceCommands = async (deviceId, query = {}, adminUser = null) => {
  const device = await BiometricDevice.findById(deviceId).select('_id branchId tenantId').lean();
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, device.branchId);
  assertSameTenant(adminUser, device.tenantId, 'Biometric device');

  const filter = { deviceId: device._id };
  if (query.status && query.status !== 'ALL') {
    filter.status = String(query.status).toUpperCase();
  }

  const [commands, allStatuses] = await Promise.all([
    BiometricDeviceCommand.find(filter)
      .populate('createdBy', 'name')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
    BiometricDeviceCommand.find({ deviceId: device._id }).select('status').lean(),
  ]);

  const counts = {
    pending: 0,
    sent: 0,
    acknowledged: 0,
    acknowledgedUserSync: 0,
    acknowledgedDeletes: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
    total: allStatuses.length,
  };
  for (const c of allStatuses) {
    if (c.status === 'PENDING') counts.pending += 1;
    else if (c.status === 'SENT') counts.sent += 1;
    else if (c.status === 'ACKNOWLEDGED') {
      counts.acknowledged += 1;
      if (c.commandType === ALLOWED_DELETE_USER_COMMAND) counts.acknowledgedDeletes += 1;
      else counts.acknowledgedUserSync += 1;
    } else if (c.status === 'COMPLETED') counts.completed += 1;
    else if (c.status === 'FAILED' || c.status === 'EXPIRED') counts.failed += 1;
    else if (['CANCELLED', 'SUPERSEDED'].includes(c.status)) counts.cancelled += 1;
  }

  return { counts, commands };
};

const cancelDeviceCommand = async (commandDocId, adminUser = null) => {
  const cmd = await BiometricDeviceCommand.findById(commandDocId);
  if (!cmd) {
    const err = new Error('Device command not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, cmd.branchId);
  assertSameTenant(adminUser, cmd.tenantId, 'Device command');

  if (['COMPLETED', 'CANCELLED', 'EXPIRED'].includes(cmd.status)) {
    const err = new Error(`Command is already ${cmd.status} and cannot be cancelled.`);
    err.statusCode = 409;
    throw err;
  }

  cmd.status = 'CANCELLED';
  cmd.completedAt = new Date();
  await cmd.save();

  await logDeviceEvent({
    deviceId: cmd.deviceId,
    branchId: cmd.branchId,
    category: 'ADMIN_ACTION',
    status: 'INFO',
    action: 'CANCEL_COMMAND',
    message: `Cancelled ADMS command ${cmd.commandType} (ID: ${cmd.commandId})`,
    actorUserId: adminUser?._id || null,
  });

  return cmd;
};

const recoverStaleDeviceCommands = async (deviceId = null, now = new Date()) => {
  const baseFilter = deviceId ? { deviceId } : {};

  // Expire stale commands and mark any linked sync jobs as FAILED (preserving manual fallback)
  const expiredCmds = await BiometricDeviceCommand.find({
    ...baseFilter,
    status: { $in: ['PENDING', 'SENT'] },
    expiresAt: { $lt: now },
  });
  if (expiredCmds.length > 0) {
    await BiometricDeviceCommand.updateMany(
      { _id: { $in: expiredCmds.map((c) => c._id) } },
      { $set: { status: 'EXPIRED', completedAt: now, error: 'Command expired before completion.' } }
    );
    for (const ec of expiredCmds) {
      if (['REVOKE_ACCESS', 'RESTORE_ACCESS'].includes(ec.accessControlAction) && ec.targetPin) {
        await BiometricEnrollment.updateOne(
          {
            assignedDeviceId: ec.deviceId,
            biometricUserId: ec.targetPin,
            lastAccessCommandId: ec.commandId,
          },
          {
            $set: {
              accessSyncStatus: 'OUT_OF_SYNC',
              accessSyncError: 'Command expired while device was offline; queued for reconciliation.',
            },
          }
        ).catch(() => {});
      }
      if (ec.syncJobId) {
        await updateLinkedSyncJobOnCommandState(ec, {
          jobStatus: 'FAILED',
          enrollmentSyncStatus: 'FAILED',
          enrollmentStatus: 'AWAITING_PHYSICAL_ENROLLMENT',
          failureReason: 'Device command expired before completion.',
          responseStatus: 'EXPIRED',
        });
      }
    }
  }

  // Re-queue timed-out SENT commands (older than 120s) or mark FAILED if retries exhausted
  const staleThreshold = new Date(now.getTime() - 120 * 1000);
  const staleSent = await BiometricDeviceCommand.find({
    ...baseFilter,
    status: 'SENT',
    sentAt: { $lt: staleThreshold },
  });
  for (const sc of staleSent) {
    if (sc.retryCount >= sc.maxRetries) {
      const updated = await BiometricDeviceCommand.findOneAndUpdate(
        { _id: sc._id, status: 'SENT' },
        {
          $set: {
            status: 'FAILED',
            error: 'Device response timed out after max retries.',
            completedAt: now,
          },
        },
        { returnDocument: 'after' }
      );
      if (!updated) continue; // Ack arrived concurrently — never overwrite terminal ACKNOWLEDGED/COMPLETED state
      if (['REVOKE_ACCESS', 'RESTORE_ACCESS'].includes(sc.accessControlAction) && sc.targetPin) {
        await BiometricEnrollment.updateMany(
          {
            assignedDeviceId: sc.deviceId,
            biometricUserId: sc.targetPin,
            lastAccessCommandId: sc.commandId,
          },
          {
            $set: {
              accessSyncStatus: 'OUT_OF_SYNC',
              accessSyncError: 'Command timed out after max retries; queued for reconciliation.',
            },
          }
        ).catch(() => {});
        await BiometricEnrollment.updateMany(
          {
            'deviceAccessStates.deviceId': sc.deviceId,
            'deviceAccessStates.lastAccessCommandId': sc.commandId,
          },
          {
            $set: {
              'deviceAccessStates.$.accessSyncStatus': 'OUT_OF_SYNC',
              'deviceAccessStates.$.accessSyncError': 'Command timed out after max retries; queued for reconciliation.',
            },
          }
        ).catch(() => {});
      }
      if (sc.syncJobId) {
        await updateLinkedSyncJobOnCommandState(sc, {
          jobStatus: 'FAILED',
          enrollmentSyncStatus: 'FAILED',
          enrollmentStatus: 'AWAITING_PHYSICAL_ENROLLMENT',
          failureReason: 'Device response timed out after max retries.',
          responseStatus: 'TIMEOUT',
        });
      }
    } else {
      if (sc.commandType === ALLOWED_REMOTE_USER_COMMAND && sc.targetPin) {
        const newerPending = await BiometricDeviceCommand.findOne({
          _id: { $ne: sc._id },
          deviceId: sc.deviceId,
          commandType: ALLOWED_REMOTE_USER_COMMAND,
          targetPin: sc.targetPin,
          status: 'PENDING',
        })
          .select('_id commandId')
          .lean();
        if (newerPending) {
          sc.status = 'SUPERSEDED';
          sc.completedAt = now;
          sc.supersededByCommandId = newerPending.commandId || '';
          sc.error = 'Superseded by newer pending command during timeout recovery.';
          await sc.save();
          continue;
        }
      }
      const nextRetry = Number(sc.retryCount || 0) + 1;
      const prevMeta = sc.metadata && typeof sc.metadata === 'object' && !Array.isArray(sc.metadata) ? sc.metadata : {};
      const attempts = Array.isArray(prevMeta.dispatchAttempts) ? prevMeta.dispatchAttempts.slice(-9) : [];
      attempts.push({
        attempt: nextRetry,
        sentAt: sc.sentAt || null,
        timedOutAt: now,
        reason: 'ACK_TIMEOUT_120S',
      });
      let updated = null;
      try {
        updated = await BiometricDeviceCommand.findOneAndUpdate(
          { _id: sc._id, status: 'SENT' },
          {
            $set: {
              status: 'PENDING',
              retryCount: nextRetry,
              error: `Device acknowledgement timed out after 120s (retry ${nextRetry}/${sc.maxRetries}); re-queued for dispatch.`,
              metadata: { ...prevMeta, dispatchAttempts: attempts },
            },
          },
          { returnDocument: 'after' }
        );
      } catch (err) {
        if (err && err.code === 11000) {
          await BiometricDeviceCommand.updateOne(
            { _id: sc._id, status: 'SENT' },
            {
              $set: {
                status: 'SUPERSEDED',
                completedAt: now,
                error: 'Superseded during timeout recovery: a newer PENDING command already exists for this PIN.',
              },
            }
          ).catch(() => {});
          continue;
        }
        throw err;
      }
      if (!updated) continue; // Ack arrived concurrently — never regress ACKNOWLEDGED/COMPLETED to PENDING
      if (sc.syncJobId) {
        await updateLinkedSyncJobOnCommandState(sc, {
          jobStatus: 'PENDING',
          enrollmentSyncStatus: 'PENDING',
          enrollmentStatus: 'DEVICE_USER_SYNCING',
          failureReason: '',
          responseStatus: 'RETRY_QUEUED',
        });
      }
    }
  }

  // Reconcile orphaned or superseded PENDING/SENT sync jobs (older than 120s)
  let reconciledOrphanJobs = 0;
  try {
    const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
    const staleJobFilter = {
      ...(deviceId ? { deviceId } : {}),
      status: { $in: ['PENDING', 'SENT'] },
      updatedAt: { $lt: staleThreshold },
    };
    const staleJobs = await BiometricDeviceSyncJob.find(staleJobFilter).limit(50);
    for (const job of staleJobs) {
      let cmd = job.deviceCommandId
        ? await BiometricDeviceCommand.findById(job.deviceCommandId).lean()
        : job.commandId
          ? await BiometricDeviceCommand.findOne({ deviceId: job.deviceId, commandId: job.commandId }).lean()
          : null;

      // Follow superseding chain (bounded depth 5)
      let hops = 0;
      while (cmd && cmd.status === 'SUPERSEDED' && cmd.supersededByCommandId && hops < 5) {
        const next = await BiometricDeviceCommand.findOne({
          deviceId: job.deviceId,
          commandId: cmd.supersededByCommandId,
        }).lean();
        if (!next) break;
        cmd = next;
        hops += 1;
      }

      if (!cmd) {
        const backoffMs = Math.min(30 * 60 * 1000, 30 * 1000 * Math.pow(2, Math.max(0, Number(job.attemptCount || 1) - 1)));
        const exhausted = Number(job.attemptCount || 0) >= Number(job.maxAttempts || 5);
        await BiometricDeviceSyncJob.updateOne(
          { _id: job._id },
          {
            $set: {
              status: 'FAILED',
              responseStatus: 'COMMAND_MISSING',
              failureReason: 'Linked device command is missing; queued for bounded retry.',
              nextRetryAt: exhausted ? null : new Date(now.getTime() + backoffMs),
            },
          }
        );
        await BiometricEnrollment.updateOne(
          { _id: job.enrollmentId, status: 'DEVICE_USER_SYNCING' },
          {
            $set: {
              deviceUserSyncStatus: 'FAILED',
              deviceUserSyncError: 'Linked device command is missing; queued for bounded retry.',
              status: 'AWAITING_PHYSICAL_ENROLLMENT',
            },
          }
        ).catch(() => {});
        reconciledOrphanJobs += 1;
      } else if (['ACKNOWLEDGED', 'COMPLETED'].includes(cmd.status)) {
        const ackedAt = cmd.acknowledgedAt || cmd.completedAt || now;
        await BiometricDeviceSyncJob.updateOne(
          { _id: job._id },
          {
            $set: {
              status: 'ACKNOWLEDGED',
              commandId: cmd.commandId,
              deviceCommandId: cmd._id,
              acknowledgedAt: ackedAt,
              responseStatus: hops > 0 ? 'SUPERSEDED_COMMAND_ACKNOWLEDGED' : 'DEVICE_RETURN_0',
              failureReason: '',
              nextRetryAt: null,
            },
          }
        );
        await BiometricEnrollment.updateOne(
          { _id: job.enrollmentId, deviceUserSyncStatus: { $in: ['PENDING', 'FAILED'] } },
          {
            $set: {
              deviceUserSyncStatus: 'ACKNOWLEDGED',
              deviceUserSyncError: '',
            },
          }
        ).catch(() => {});
        await BiometricEnrollment.updateOne(
          { _id: job.enrollmentId, status: 'DEVICE_USER_SYNCING' },
          { $set: { status: 'AWAITING_PHYSICAL_ENROLLMENT' } }
        ).catch(() => {});
        reconciledOrphanJobs += 1;
      } else if (['PENDING', 'SENT'].includes(cmd.status) && hops > 0) {
        await BiometricDeviceSyncJob.updateOne(
          { _id: job._id },
          {
            $set: {
              commandId: cmd.commandId,
              deviceCommandId: cmd._id,
              status: cmd.status,
              responseStatus: 'COMMAND_SUPERSEDED_BY_ACCESS_CONTROL',
            },
          }
        );
        reconciledOrphanJobs += 1;
      } else if (['FAILED', 'EXPIRED'].includes(cmd.status)) {
        const exhausted = Number(job.attemptCount || 0) >= Number(job.maxAttempts || 5);
        const backoffMs = Math.min(30 * 60 * 1000, 30 * 1000 * Math.pow(2, Math.max(0, Number(job.attemptCount || 1) - 1)));
        await BiometricDeviceSyncJob.updateOne(
          { _id: job._id },
          {
            $set: {
              status: 'FAILED',
              responseStatus: cmd.status,
              failureReason: cmd.error || `Device command ${cmd.status.toLowerCase()}.`,
              nextRetryAt: exhausted ? null : new Date(now.getTime() + backoffMs),
            },
          }
        );
        await BiometricEnrollment.updateOne(
          { _id: job.enrollmentId, status: 'DEVICE_USER_SYNCING' },
          {
            $set: {
              deviceUserSyncStatus: 'FAILED',
              deviceUserSyncError: cmd.error || `Device command ${cmd.status.toLowerCase()}.`,
              status: 'AWAITING_PHYSICAL_ENROLLMENT',
            },
          }
        ).catch(() => {});
        reconciledOrphanJobs += 1;
      }
    }
  } catch (err) {
    console.warn('[BiometricRecovery] Orphan sync job reconciliation warning:', err?.message || err);
  }

  return { expiredCount: expiredCmds.length, recoveredSentCount: staleSent.length, reconciledOrphanJobs };
};

const dispatchPendingCommandsForDevice = async (snOrDevice) => {
  const device =
    snOrDevice && typeof snOrDevice === 'object' && snOrDevice._id
      ? snOrDevice
      : await findActiveDeviceBySN(snOrDevice);
  if (!device || !device.isActive || device.status === 'DISABLED' || device.status === 'REPLACED') {
    return { device, commandLines: [] };
  }

  // Physical ADMS command dispatch is enabled unless explicitly disabled
  if (process.env.ADMS_COMMAND_DISPATCH_ENABLED === 'false') {
    return { device, commandLines: [] };
  }

  // When commandQueuePaused is true, allow ONLY read-only queries (e.g., Fetch Fresh Users)
  // while keeping ALL mutation commands (USER_SYNC, REVOKE/RESTORE, DELETE_USER) strictly paused.
  const queuePaused = Boolean(device.commandQueuePaused);
  const now = new Date();
  await recoverStaleDeviceCommands(device._id, now);

  // Adaptive throughput & automatic sequential fallback / failure circuit-breaker
  const modelText = `${device.manufacturer || ''} ${device.model || ''}`.toLowerCase();
  const fwText = String(device.firmwareVersion || '').toLowerCase();
  const isSequentialHardware = /x2008|x-2008/.test(modelText) || /^2\.4\./.test(fwText) || device.sequentialDispatchOnly === true;

  let adaptiveBatchCap = 1; // Conservative sequential default
  let dispatchMode = 'SEQUENTIAL';
  if (!queuePaused) {
    const [inFlightSent, recentResolved, recentAckedCount, recentFailureCount] = await Promise.all([
      BiometricDeviceCommand.countDocuments({
        deviceId: device._id,
        status: 'SENT',
        commandType: { $in: [ALLOWED_REMOTE_USER_COMMAND, ALLOWED_DELETE_USER_COMMAND] },
      }),
      BiometricDeviceCommand.find({
        deviceId: device._id,
        commandType: { $in: [ALLOWED_REMOTE_USER_COMMAND, ALLOWED_DELETE_USER_COMMAND] },
        status: { $in: ['ACKNOWLEDGED', 'COMPLETED', 'FAILED'] },
      })
        .select('status')
        .sort({ completedAt: -1, updatedAt: -1 })
        .limit(5)
        .lean(),
      BiometricDeviceCommand.countDocuments({
        deviceId: device._id,
        commandType: ALLOWED_REMOTE_USER_COMMAND,
        status: { $in: ['ACKNOWLEDGED', 'COMPLETED'] },
        acknowledgedAt: { $gte: new Date(now.getTime() - 15 * 60 * 1000) },
      }),
      BiometricDeviceCommand.countDocuments({
        deviceId: device._id,
        commandType: { $in: [ALLOWED_REMOTE_USER_COMMAND, ALLOWED_DELETE_USER_COMMAND] },
        status: 'FAILED',
        completedAt: { $gte: new Date(now.getTime() - 30 * 60 * 1000) },
      }),
    ]);

    const recentFailures = recentResolved.filter((r) => r.status === 'FAILED').length;
    if (recentResolved.length >= 5 && recentFailures >= 4) {
      await BiometricDevice.updateOne(
        { _id: device._id },
        {
          $set: {
            commandQueuePaused: true,
            commandQueuePausedAt: now,
          },
        }
      ).catch(() => {});
      await logDeviceEvent({
        deviceId: device._id,
        branchId: device.branchId,
        category: 'ERROR',
        status: 'WARNING',
        action: 'ADMS_QUEUE_AUTO_PAUSED',
        message: `Mutation queue automatically paused: ${recentFailures}/${recentResolved.length} recent commands failed or timed out.`,
      }).catch(() => {});
      return { device, commandLines: [], dispatchMode: 'PAUSED' };
    }

    // Automatically fall back to strict sequential (max 1 in flight) for eSSL X2008 / fw 2.4.x
    // or whenever ANY mutation timeout/failure occurred in the last 30 minutes.
    if (isSequentialHardware || recentFailureCount > 0) {
      adaptiveBatchCap = 1;
      dispatchMode = 'SEQUENTIAL';
    } else {
      adaptiveBatchCap = recentAckedCount > 30 ? 5 : recentAckedCount >= 10 ? 3 : 1;
      dispatchMode = adaptiveBatchCap > 1 ? 'ADAPTIVE' : 'SEQUENTIAL';
    }
    if (inFlightSent >= adaptiveBatchCap) {
      return { device, commandLines: [], dispatchMode };
    }
    adaptiveBatchCap = Math.max(1, adaptiveBatchCap - inFlightSent);
  } else {
    // While paused, send at most 1 read-only or pilot command per poll for X2008 stability
    adaptiveBatchCap = 1;
    dispatchMode = 'SEQUENTIAL';
  }

  // Dispatch up to adaptiveBatchCap PENDING allowlisted commands, prioritized by operational urgency.
  // Never dispatch commands marked metadata.syncHold === true.
  // When commandQueuePaused is true, allow ONLY read-only queries OR explicitly approved pilot commands.
  const dispatchFilter = {
    deviceId: device._id,
    status: 'PENDING',
    'metadata.syncHold': { $ne: true },
  };
  if (queuePaused) {
    dispatchFilter.$or = [
      { commandType: { $in: Object.keys(ALLOWED_READ_ONLY_COMMANDS) } },
      { 'metadata.pilotApproved': true },
    ];
  }
  const rawPending = await BiometricDeviceCommand.find(dispatchFilter)
    .sort({ createdAt: 1 })
    .limit(60);

  const priorityRank = (c) => {
    if (c.commandType === ALLOWED_DELETE_USER_COMMAND || c.accessControlAction === 'REVOKE_ACCESS') return 0;
    if (c.commandType === ALLOWED_REMOTE_USER_COMMAND) return 1;
    if (c.commandType === 'DATA_QUERY_USERINFO') return 2;
    return 3;
  };
  const pending = rawPending
    .slice()
    .sort((a, b) => priorityRank(a) - priorityRank(b) || new Date(a.createdAt) - new Date(b.createdAt))
    .slice(0, adaptiveBatchCap);

  const dispatchedKeys = new Set();
  const commandLines = [];
  for (const cmd of pending) {
    const dedupeKey = `${cmd.commandType}:${cmd.targetPin || ''}:${cmd.commandPayload || ''}`;
    if (dispatchedKeys.has(dedupeKey)) {
      await BiometricDeviceCommand.updateOne(
        { _id: cmd._id, status: 'PENDING' },
        { $set: { status: 'SUPERSEDED', error: 'Deduplicated identical pending command.' } }
      ).catch(() => {});
      continue;
    }
    const isReadOnly = Boolean(ALLOWED_READ_ONLY_COMMANDS[cmd.commandType]);
    const isRemoteUser = cmd.commandType === ALLOWED_REMOTE_USER_COMMAND;
    const isDeleteUser = cmd.commandType === ALLOWED_DELETE_USER_COMMAND;
    if (!isReadOnly && !isRemoteUser && !isDeleteUser) continue;

    if (isDeleteUser) {
      if (!deviceSupportsRemoteUserSync(device)) continue;
      if (!STRICT_DATA_DELETE_USERINFO_PAYLOAD_RE.test(String(cmd.commandPayload || ''))) continue;
      if (cmd.targetPin) {
        const ClientProfile = mongoose.models.ClientProfile || require('../models/ClientProfile');
        const Employee = mongoose.models.Employee || require('../models/Employee');
        const [newerActiveMapping, newerClient, newerEmp] = await Promise.all([
          BiometricUserMapping.findOne({
            deviceId: device._id,
            biometricUserId: cmd.targetPin,
            status: 'ACTIVE',
            updatedAt: { $gt: cmd.createdAt },
          })
            .select('_id')
            .lean(),
          ClientProfile.findOne({
            ...(device.tenantId ? { tenantId: device.tenantId } : {}),
            $or: [{ clientId: cmd.targetPin }, { biometricUserId: cmd.targetPin }],
            isDeleted: { $ne: true },
            updatedAt: { $gt: cmd.createdAt },
          })
            .select('_id')
            .lean(),
          Employee.findOne({
            ...(device.tenantId ? { tenantId: device.tenantId } : {}),
            biometricUserId: cmd.targetPin,
            isDeleted: { $ne: true },
            status: { $ne: 'DELETED' },
            updatedAt: { $gt: cmd.createdAt },
          })
            .select('_id')
            .lean(),
        ]);
        if (newerActiveMapping || newerClient || newerEmp) {
          await BiometricDeviceCommand.updateOne(
            { _id: cmd._id, status: 'PENDING' },
            {
              $set: {
                status: 'SUPERSEDED',
                completedAt: now,
                error: newerActiveMapping
                  ? 'Superseded: user mapping was recreated/reactivated after this deletion command was queued.'
                  : 'Superseded: member/employee identity was restored or created after this deletion command was queued.',
              },
            }
          );
          continue;
        }
      }
    }

    if (isRemoteUser) {
      const isAccessControlCmd = ['REVOKE_ACCESS', 'RESTORE_ACCESS'].includes(cmd.accessControlAction);
      if (isAccessControlCmd) {
        if (!device.accessControlSyncEnabled) continue;
        if (!isValidDataUpdateUserInfoPayload(cmd.commandPayload)) continue;
        if (typeof cmd.permissionVersion === 'number' && cmd.targetPin) {
          const enr = await BiometricEnrollment.findOne({
            assignedDeviceId: device._id,
            biometricUserId: cmd.targetPin,
            status: { $in: ['ENROLLED', 'DEVICE_USER_READY'] },
          })
            .select('permissionVersion')
            .lean();
          if (enr && enr.permissionVersion > cmd.permissionVersion) {
            await BiometricDeviceCommand.updateOne(
              { _id: cmd._id, status: 'PENDING' },
              {
                $set: {
                  status: 'SUPERSEDED',
                  error: `Superseded by newer permissionVersion v${enr.permissionVersion}`,
                },
              }
            );
            continue;
          }
        }
      } else {
        if (!isRemoteUserSyncFeatureEnabled() || !deviceSupportsRemoteUserSync(device)) {
          const reason = !isRemoteUserSyncFeatureEnabled()
            ? 'Remote user sync feature is disabled.'
            : 'Device firmware does not support remote user synchronization.';
          await BiometricDeviceCommand.updateOne(
            { _id: cmd._id, status: 'PENDING' },
            { $set: { status: 'FAILED', completedAt: now, error: reason } }
          ).catch(() => {});
          if (cmd.syncJobId) {
            await updateLinkedSyncJobOnCommandState(cmd, {
              jobStatus: 'FAILED',
              enrollmentSyncStatus: 'FAILED',
              enrollmentStatus: 'AWAITING_PHYSICAL_ENROLLMENT',
              failureReason: reason,
              responseStatus: !isRemoteUserSyncFeatureEnabled() ? 'FEATURE_DISABLED' : 'FIRMWARE_UNSUPPORTED',
            });
          }
          continue;
        }
        if (!isValidDataUpdateUserInfoPayload(cmd.commandPayload)) {
          const reason = 'Command payload failed strict ADMS USERINFO validation.';
          await BiometricDeviceCommand.updateOne(
            { _id: cmd._id, status: 'PENDING' },
            { $set: { status: 'FAILED', completedAt: now, error: reason } }
          ).catch(() => {});
          if (cmd.syncJobId) {
            await updateLinkedSyncJobOnCommandState(cmd, {
              jobStatus: 'FAILED',
              enrollmentSyncStatus: 'FAILED',
              enrollmentStatus: 'AWAITING_PHYSICAL_ENROLLMENT',
              failureReason: reason,
              responseStatus: 'INVALID_PAYLOAD',
            });
          }
          continue;
        }
      }
    }

    const locked = await BiometricDeviceCommand.findOneAndUpdate(
      { _id: cmd._id, status: 'PENDING' },
      { $set: { status: 'SENT', sentAt: now } },
      { returnDocument: 'after' }
    );
    if (locked) {
      dispatchedKeys.add(dedupeKey);
      commandLines.push(`C:${locked.commandId}:${locked.commandPayload}`);
      if (['REVOKE_ACCESS', 'RESTORE_ACCESS'].includes(locked.accessControlAction) && locked.targetPin) {
        await BiometricEnrollment.updateOne(
          {
            assignedDeviceId: device._id,
            biometricUserId: locked.targetPin,
            lastAccessCommandId: locked.commandId,
          },
          { $set: { accessSyncStatus: 'DISPATCHED' } }
        ).catch(() => {});
        await BiometricEnrollment.updateOne(
          {
            'deviceAccessStates.deviceId': device._id,
            'deviceAccessStates.lastAccessCommandId': locked.commandId,
          },
          { $set: { 'deviceAccessStates.$.accessSyncStatus': 'DISPATCHED' } }
        ).catch(() => {});
      }
      if (locked.syncJobId) {
        await updateLinkedSyncJobOnCommandState(locked, {
          jobStatus: 'SENT',
          enrollmentSyncStatus: 'SENT',
          enrollmentStatus: 'DEVICE_USER_SYNCING',
          failureReason: '',
          responseStatus: 'COMMAND_SENT',
        });
      }
    }
  }

  return { device, commandLines };
};

const handleAdmsDeviceCmdResponse = async (sn, rawBody) => {
  const device = await findActiveDeviceBySN(sn);
  if (!device) return { found: false, processed: 0 };

  const text = String(rawBody || '').trim();
  if (!text) return { found: true, processed: 0 };

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let processed = 0;

  for (const line of lines) {
    // ADMS devicecmd response format: ID=12345&Return=0&CMD=INFO (also tolerate tab or semicolon delimiters)
    const params = new URLSearchParams(line.replace(/[\t;]+/g, '&'));
    const lowerMap = new Map();
    for (const [k, v] of params.entries()) lowerMap.set(String(k).toLowerCase(), String(v).trim());
    const cmdId = (lowerMap.get('id') || '').trim();
    const returnCode = (lowerMap.get('return') ?? '').trim();

    if (!cmdId || returnCode === '') {
      await logDeviceEvent({
        deviceId: device._id,
        branchId: device.branchId,
        category: 'ERROR',
        status: 'WARNING',
        action: 'ADMS_DEVICECMD_MALFORMED',
        message: `Received malformed devicecmd response from ${device.serialNumber}`,
      });
      continue;
    }

    const cmd = await BiometricDeviceCommand.findOne({ deviceId: device._id, commandId: cmdId });
    if (!cmd) {
      await logDeviceEvent({
        deviceId: device._id,
        branchId: device.branchId,
        category: 'ERROR',
        status: 'WARNING',
        action: 'ADMS_DEVICECMD_UNKNOWN',
        message: `Received devicecmd response for unknown command ID ${cmdId}`,
      });
      continue;
    }

    // Idempotent handling for duplicate acknowledgements or superseded commands
    if (['COMPLETED', 'ACKNOWLEDGED', 'FAILED', 'EXPIRED', 'CANCELLED', 'SUPERSEDED'].includes(cmd.status)) {
      continue;
    }

    const now = new Date();
    const isSuccess = returnCode === '0';
    cmd.acknowledgedAt = cmd.acknowledgedAt || now;
    cmd.completedAt = now;
    cmd.response = line.slice(0, 500);
    // Return=0 for DATA_UPDATE_USERINFO / DATA_DELETE_USERINFO produces ACKNOWLEDGED only — never VERIFIED
    cmd.status = isSuccess
      ? (cmd.commandType === ALLOWED_REMOTE_USER_COMMAND || cmd.commandType === ALLOWED_DELETE_USER_COMMAND
          ? 'ACKNOWLEDGED'
          : 'COMPLETED')
      : 'FAILED';
    cmd.error = isSuccess ? '' : `Device returned error code ${returnCode}`;
    await cmd.save();

    await logDeviceEvent({
      deviceId: device._id,
      branchId: device.branchId,
      category: isSuccess ? 'USER_SYNC' : 'ERROR',
      status: isSuccess ? 'INFO' : 'WARNING',
      action: isSuccess ? 'ADMS_DEVICECMD_ACKNOWLEDGED' : 'ADMS_DEVICECMD_REJECTED',
      message: `CMD ${cmd.commandId} (${cmd.commandType}, PIN ${cmd.targetPin || '-'}) ${isSuccess ? 'acknowledged' : 'rejected'} (Return=${returnCode})`,
    }).catch(() => {});

    if (isSuccess) {
      const infoPatch = { lastSyncAt: now, lastSeenAt: now };
      if (cmd.commandType === 'INFO' || /UserCount=|MaxUserCount=|FWVersion=|FPCount=|FaceCount=/i.test(line)) {
        const tmp = {};
        if (parseAndApplyDeviceInfoFields(tmp, line)) {
          Object.assign(infoPatch, tmp);
        }
      }
      await BiometricDevice.updateOne(
        { _id: device._id },
        { $set: infoPatch }
      ).catch(() => {});
    }

    // Always invalidate discoveredUsers when a user deletion command is acknowledged by the device
    if (isSuccess && cmd.commandType === ALLOWED_DELETE_USER_COMMAND && cmd.targetPin) {
      await BiometricDevice.updateOne(
        { _id: device._id },
        { $pull: { discoveredUsers: { biometricUserId: cmd.targetPin } } }
      ).catch(() => {});
    }

    if (cmd.commandType === ALLOWED_DELETE_USER_COMMAND && cmd.accessControlAction === 'DELETE_USER' && cmd.targetPin) {
      await BiometricEnrollment.updateMany(
        {
          tenantId: device.tenantId || null,
          assignedDeviceId: device._id,
          biometricUserId: cmd.targetPin,
        },
        {
          $set: {
            status: 'REVOKED',
            accessState: 'DENIED',
            accessSyncStatus: isSuccess ? 'ACKNOWLEDGED' : 'FAILED',
            lastAccessCommandAt: now,
            accessSyncError: isSuccess ? '' : cmd.error,
          },
        }
      ).catch(() => {});

      const Employee = require('../models/Employee');
      await Employee.updateMany(
        {
          tenantId: device.tenantId || null,
          assignedDeviceId: device._id,
          biometricUserId: cmd.targetPin,
          isDeleted: true,
        },
        {
          $set: {
            biometricAccessStatus: isSuccess ? 'REVOKED' : 'SYNC_FAILED',
            biometricAccessNote: isSuccess
              ? `Device ${device.deviceName} acknowledged user deletion (physical removal unverified until read-back).`
              : `Device deletion failed: ${cmd.error}`,
            biometricAccessUpdatedAt: now,
            ...(isSuccess ? {} : { biometricError: cmd.error }),
          },
        }
      ).catch(() => {});

      if (isSuccess) {
        await BiometricUserMapping.updateMany(
          {
            tenantId: device.tenantId || null,
            deviceId: device._id,
            biometricUserId: cmd.targetPin,
          },
          { $set: { status: 'INACTIVE' } }
        ).catch(() => {});
      }

      const ClientProfile = mongoose.model('ClientProfile');
      const allDeleteCmds = await BiometricDeviceCommand.find({
        tenantId: device.tenantId || null,
        targetPin: cmd.targetPin,
        accessControlAction: 'DELETE_USER',
      })
        .select('status deviceId commandId error completedAt')
        .sort({ createdAt: -1 })
        .lean();

      const seenDevIds = new Set();
      const latestDeleteCmds = [];
      for (const c of allDeleteCmds) {
        const dKey = c.deviceId ? String(c.deviceId) : String(c._id);
        if (seenDevIds.has(dKey)) continue;
        seenDevIds.add(dKey);
        latestDeleteCmds.push(c);
      }

      const hasFailed = latestDeleteCmds.some((c) => c.status === 'FAILED');
      const hasPending = latestDeleteCmds.some((c) => c.status === 'PENDING' || c.status === 'SENT');
      const hasAck = latestDeleteCmds.some((c) => c.status === 'ACKNOWLEDGED' || c.status === 'COMPLETED');
      const nextRemovalStatus = hasFailed
        ? 'FAILED'
        : hasPending
          ? (hasAck ? 'PARTIAL' : 'PENDING')
          : hasAck
            ? 'ACKNOWLEDGED'
            : 'NONE';

      await ClientProfile.updateOne(
        { tenantId: device.tenantId || null, clientId: cmd.targetPin, isDeleted: true },
        {
          $set: {
            biometricRemovalStatus: nextRemovalStatus,
            biometricRemovalUpdatedAt: now,
          },
        }
      ).catch(() => {});

      if (isSuccess && !hasFailed && !hasPending) {
        const { releaseQuarantinedIdIfClean } = require('./memberIdService');
        await releaseQuarantinedIdIfClean({
          tenantId: device.tenantId || null,
          numericId: cmd.targetPin,
        }).catch(() => {});
      }
    }

    if (['REVOKE_ACCESS', 'RESTORE_ACCESS'].includes(cmd.accessControlAction)) {
      const { handleAccessPermissionAcknowledgement } = require('./biometricAccessControlService');
      await handleAccessPermissionAcknowledgement({
        device,
        cmd,
        isSuccess,
        returnCode,
        now,
      });
    }

    if (cmd.syncJobId) {
      if (isSuccess) {
        await updateLinkedSyncJobOnCommandState(cmd, {
          jobStatus: 'ACKNOWLEDGED',
          enrollmentSyncStatus: 'ACKNOWLEDGED',
          enrollmentStatus: 'AWAITING_PHYSICAL_ENROLLMENT',
          failureReason: '',
          responseStatus: 'DEVICE_RETURN_0',
        });
      } else {
        await updateLinkedSyncJobOnCommandState(cmd, {
          jobStatus: 'FAILED',
          enrollmentSyncStatus: 'FAILED',
          enrollmentStatus: 'AWAITING_PHYSICAL_ENROLLMENT',
          failureReason: `Device returned error code ${returnCode}`,
          responseStatus: `ERROR_${returnCode}`,
        });
      }
    }

    await logDeviceEvent({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'ADMIN_ACTION',
      status: isSuccess ? 'SUCCESS' : 'ERROR',
      action: 'ADMS_DEVICECMD_RESULT',
      message: `Command ${cmd.commandType} (ID: ${cmd.commandId}) ${cmd.status} (Return=${returnCode})`,
    });
    processed += 1;
  }

  return { found: true, processed };
};

const getSupportedDeviceCatalog = () => ({
  models: SUPPORTED_DEVICE_MODELS,
});

const getDeviceSetupGuide = (params = {}) => generateDeviceConfigurationGuide(params);

const saveDeviceOnboardingStep = async (deviceId, payload = {}, adminUser = null) => {
  const device = await BiometricDevice.findById(deviceId);
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, device.branchId);
  assertSameTenant(adminUser, device.tenantId, 'Biometric device');

  const step = Math.min(8, Math.max(1, Number(payload.onboardingStep || device.onboarding?.currentStep || 1)));
  const nextOnboarding = {
    ...(device.onboarding?.toObject ? device.onboarding.toObject() : device.onboarding || {}),
    currentStep: step,
    isDraft: payload.isDraft !== undefined ? Boolean(payload.isDraft) : true,
  };
  if (payload.communicationVerified) nextOnboarding.communicationVerifiedAt = new Date();
  if (payload.usersSynced) nextOnboarding.usersSyncedAt = new Date();
  if (payload.functionalityTested) nextOnboarding.functionalityTestedAt = new Date();

  const updateFields = { onboarding: nextOnboarding };
  if (payload.connectionType) updateFields.connectionType = payload.connectionType;
  if (payload.admsServerAddress !== undefined) updateFields.admsServerAddress = String(payload.admsServerAddress).trim();
  if (payload.admsServerPort !== undefined) updateFields.admsServerPort = Number(payload.admsServerPort) || 8081;
  if (payload.localIp !== undefined) updateFields.localIp = String(payload.localIp).trim();
  if (payload.deviceTimezone !== undefined) updateFields.deviceTimezone = String(payload.deviceTimezone).trim();
  if (payload.manufacturer || payload.model) {
    const mfg = payload.manufacturer || device.manufacturer;
    const mdl = payload.model || device.model;
    updateFields.manufacturer = mfg;
    updateFields.model = mdl;
    updateFields.capabilities = getDeviceCapabilities(mfg, mdl).capabilities;
  }

  const updated = await BiometricDevice.findByIdAndUpdate(
    device._id,
    { $set: updateFields },
    { returnDocument: 'after' }
  ).lean();

  return updated;
};

const activateDevice = async (deviceId, adminUser = null) => {
  const device = await BiometricDevice.findById(deviceId);
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, device.branchId);
  assertSameTenant(adminUser, device.tenantId, 'Biometric device');

  await assertUniqueActiveBranchPurpose({
    branchId: device.branchId,
    devicePurpose: device.devicePurpose || 'CHECK_IN',
    excludeDeviceId: device._id,
  });

  const accessConfig = resolveDeviceAccessConfig(device);
  if (
    !device.accessControlSyncManuallyConfigured &&
    !device.accessControlSyncEnabled &&
    accessConfig.supportsAccessControl &&
    device.communicationProtocol === 'ADMS' &&
    (device.devicePurpose || 'CHECK_IN') === 'CHECK_IN'
  ) {
    device.accessControlSyncEnabled = true;
  }
  const wasInactive = !device.isActive;
  let finalizeReservationId = null;
  if (wasInactive && device.tenantId) {
    const finRes = await entitlementService.assertWithinPlanLimit(device.tenantId, 'biometricDevices', { increment: true });
    finalizeReservationId = finRes?.reservationId || null;
  }

  device.isActive = true;
  device.status = computeEffectiveStatus({ ...device.toObject(), isActive: true, status: 'OFFLINE' });
  device.onboarding = {
    ...(device.onboarding?.toObject ? device.onboarding.toObject() : device.onboarding || {}),
    currentStep: 8,
    isDraft: false,
    activatedAt: new Date(),
  };
  try {
    await device.save();
    if (finalizeReservationId && device.tenantId) {
      await entitlementService.commitReservation(finalizeReservationId, device.tenantId, 'finalizeDeviceOnboarding');
    }
  } catch (saveErr) {
    if (finalizeReservationId && device.tenantId) {
      await entitlementService.releaseReservedSlot(device.tenantId, 'biometricDevices', 1, { reservationId: finalizeReservationId }).catch(() => {});
    }
    throw saveErr;
  }

  if (device.accessControlSyncEnabled && mongoose.connection.readyState === 1) {
    const { reconcileDeviceAccess } = require('./biometricAccessControlService');
    reconcileDeviceAccess(device._id, { actorUserId: adminUser?._id || null }).catch(() => {});
  }

  await logDeviceEvent({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'ADMIN_ACTION',
    status: 'SUCCESS',
    action: 'ACTIVATE_DEVICE',
    message: `Device ${device.deviceName} (${device.serialNumber}) activated via onboarding wizard.`,
    actorUserId: adminUser?._id || null,
  });

  return device;
};

const getDeviceHealthAndDiagnostics = async (deviceId, adminUser = null) => {
  const device = await BiometricDevice.findById(deviceId).populate('branchId', 'name code city').lean();
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  if (adminUser) {
    assertAdminBranchAccess(adminUser, device.branchId?._id || device.branchId);
    assertSameTenant(adminUser, device.tenantId, 'Biometric device');
  }

  const nowMs = Date.now();
  const [pendingCommandCount, failedCommandCount, lastCompletedCmd, bridgeState, enrollmentRequiredCount] = await Promise.all([
    BiometricDeviceCommand.countDocuments({ deviceId: device._id, status: { $in: ['PENDING', 'SENT'] } }),
    BiometricDeviceCommand.countDocuments({ deviceId: device._id, status: 'FAILED' }),
    BiometricDeviceCommand.findOne({ deviceId: device._id, status: 'COMPLETED' }).sort({ completedAt: -1 }).lean(),
    resolveBridgeConnectivityState({
      tenantId: device.tenantId,
      branchId: device.branchId?._id || device.branchId,
      bridgeId: device.bridgeId,
    }),
    BiometricEnrollment.countDocuments({
      assignedDeviceId: device._id,
      status: { $in: ['DEVICE_USER_READY', 'FACE_ENROLLMENT_PENDING', 'AWAITING_PHYSICAL_ENROLLMENT'] },
    }),
  ]);

  const effectiveStatus = computeEffectiveStatus(device, nowMs);
  const ipTelemetry = computeIpTelemetry(device);
  const operationalStatus = computeOperationalStatus(
    device,
    { pendingCommands: pendingCommandCount, failedCommands: failedCommandCount, enrollmentRequiredCount },
    nowMs
  );

  const bridgeAvailable = Boolean(bridgeState?.available);

  let diagnosticState = 'OFFLINE';
  if (device.onboarding?.isDraft) diagnosticState = 'CONFIGURATION_REQUIRED';
  else if (!device.isActive || device.status === 'DISABLED') diagnosticState = 'DISCONNECTED_BY_ADMIN';
  else if (device.status === 'SYNCING') diagnosticState = 'SYNCING';
  else if (device.status === 'CONNECTING') diagnosticState = 'CONNECTING';
  else if (effectiveStatus === 'ONLINE') diagnosticState = 'ONLINE';
  else if (device.status === 'ERROR' || Boolean(device.lastAdmsError) || failedCommandCount > 0) diagnosticState = 'CONNECTION_ERROR';

  const troubleshooting = [];
  if (device.onboarding?.isDraft) {
    troubleshooting.push({
      code: 'CONFIGURATION_REQUIRED',
      severity: 'WARNING',
      message: `Device setup is incomplete (step ${device.onboarding.currentStep || 1} of 8). Resume onboarding to activate.`,
    });
  } else if (!device.isActive || device.status === 'DISABLED') {
    troubleshooting.push({
      code: 'DEVICE_DISABLED',
      severity: 'INFO',
      message: 'Disconnected by administrator. Reconnect the device to resume attendance synchronization.',
    });
  } else if (effectiveStatus !== 'ONLINE') {
    if (device.connectionType === 'BRIDGE_ADMS' && !bridgeAvailable) {
      troubleshooting.push({
        code: 'BRIDGE_NOT_RUNNING',
        severity: 'ERROR',
        message: 'GymOS Connect is not running or cannot reach the cloud backend.',
      });
    } else if (!device.lastSeenAt) {
      troubleshooting.push({
        code: 'INCORRECT_ADMS_CONFIG',
        severity: 'WARNING',
        message: 'Device has not communicated yet. Verify ADMS server address, port, and serial number on the machine.',
      });
    } else {
      troubleshooting.push({
        code: 'DEVICE_CANNOT_REACH_SERVER',
        severity: 'ERROR',
        message: 'Device has not communicated recently. Check machine power, LAN/Wi-Fi, or local firewall.',
      });
    }
  }
  if (ipTelemetry.ipMismatch) {
    troubleshooting.push({
      code: 'IP_ADDRESS_MISMATCH',
      severity: 'WARNING',
      message: ipTelemetry.ipMismatchWarning,
    });
  }

  if (failedCommandCount > 0) {
    troubleshooting.push({
      code: 'COMMAND_FAILURES',
      severity: 'ERROR',
      message: `${failedCommandCount} device command(s) failed after retries. Inspect command queue and device connectivity.`,
    });
  }
  if (pendingCommandCount > 0) {
    troubleshooting.push({
      code: 'SYNC_PENDING',
      severity: 'INFO',
      message: `${pendingCommandCount} command(s) are queued and awaiting next device poll.`,
    });
  }
  if (device.accessControlSyncEnabled && !device.hardwareRelayVerified) {
    troubleshooting.push({
      code: 'ACCESS_CONTROL_NOT_VERIFIED',
      severity: 'WARNING',
      message: 'Access control sync is enabled but hardware relay verification has not been completed.',
    });
  }
  if (device.capabilities && device.capabilities.supportsAccessControl === false && device.accessControlSyncEnabled) {
    troubleshooting.push({
      code: 'UNSUPPORTED_OPERATION',
      severity: 'ERROR',
      message: 'Device model does not support relay access control commands.',
    });
  }

  return {
    deviceId: String(device._id),
    serialNumber: device.serialNumber,
    operationalStatus,
    effectiveStatus,
    diagnosticState,
    bridgeAvailable,
    deviceAvailable: effectiveStatus === 'ONLINE',
    ...ipTelemetry,
    lastHeartbeatAt: device.lastDeviceHeartbeatAt || device.lastSeenAt || null,
    lastSuccessfulCommandAt: lastCompletedCmd?.completedAt || device.lastCommandSuccessAt || null,
    lastUserSyncAt: device.lastSyncSuccessAt || device.lastSyncAt || null,
    lastAttendanceEventAt: device.lastEventAt || null,
    pendingCommandCount,
    failedCommandCount,
    enrollmentRequiredCount,
    lastAdmsError: device.lastAdmsError || device.errorMessage || '',
    troubleshooting,
  };
};

const getDeviceMappingsPaginated = async (deviceId, query = {}, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(deviceId)) {
    const err = new Error('Invalid biometric device identifier.');
    err.statusCode = 400;
    throw err;
  }
  const device = await BiometricDevice.findById(deviceId).select('_id branchId tenantId isDeleted status').lean();
  if (!device || device.isDeleted || device.status === 'DELETED') {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  if (adminUser) {
    assertAdminBranchAccess(adminUser, device.branchId);
    assertSameTenant(adminUser, device.tenantId, 'Biometric device');
  }

  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const search = String(query.search || '').trim().toLowerCase();
  const mappingStatus = String(query.mappingStatus || 'ALL').trim().toUpperCase();
  const syncStatus = String(query.syncStatus || 'ALL').trim().toUpperCase();

  const filter = { deviceId: device._id };
  if (mappingStatus === 'ACTIVE' || mappingStatus === 'INACTIVE') {
    filter.status = mappingStatus;
  }

  const rawMappings = await BiometricUserMapping.find(filter)
    .populate('clientProfileId', 'clientId name phone email status')
    .sort({ createdAt: -1 })
    .lean();

  const profileIds = rawMappings
    .map((m) => m.clientProfileId?._id)
    .filter(Boolean);

  const [enrollments, memberships, syncJobs] = await Promise.all([
    profileIds.length > 0
      ? BiometricEnrollment.find({
          clientProfileId: { $in: profileIds },
          branchId: device.branchId,
        })
          .select('_id clientProfileId assignedDeviceId biometricUserId status deviceUserSyncStatus lastVerifiedAt failureReason')
          .lean()
      : Promise.resolve([]),
    profileIds.length > 0
      ? Membership.find({
          clientId: { $in: profileIds },
          status: { $in: ['ACTIVE', 'EXPIRED', 'FROZEN', 'PENDING'] },
        })
          .sort({ endDate: -1 })
          .select('clientId status endDate')
          .lean()
      : Promise.resolve([]),
    BiometricDeviceSyncJob.find({ deviceId: device._id })
      .sort({ createdAt: -1 })
      .select('enrollmentId biometricUserId status verifiedAt failureReason')
      .lean(),
  ]);

  const enrollmentByProfile = new Map();
  for (const e of enrollments) {
    const pid = String(e.clientProfileId);
    if (!enrollmentByProfile.has(pid) || String(e.assignedDeviceId) === String(device._id)) {
      enrollmentByProfile.set(pid, e);
    }
  }

  const membershipByProfile = new Map();
  for (const ms of memberships) {
    const pid = String(ms.clientId);
    if (!membershipByProfile.has(pid)) membershipByProfile.set(pid, ms);
  }

  const syncJobByPin = new Map();
  for (const j of syncJobs) {
    if (j.biometricUserId && !syncJobByPin.has(j.biometricUserId)) {
      syncJobByPin.set(j.biometricUserId, j);
    }
  }

  const enriched = rawMappings.map((m) => {
    const pid = m.clientProfileId?._id ? String(m.clientProfileId._id) : '';
    const enr = pid ? enrollmentByProfile.get(pid) : null;
    const ms = pid ? membershipByProfile.get(pid) : null;
    const job = syncJobByPin.get(m.biometricUserId) || null;
    const derivedSyncStatus =
      enr?.deviceUserSyncStatus ||
      (job?.status === 'VERIFIED' ? 'VERIFIED' : job?.status === 'FAILED' ? 'FAILED' : job?.status ? 'PENDING' : 'UNSYNCED');

    return {
      ...m,
      enrollmentId: enr?._id ? String(enr._id) : null,
      enrollmentStatus: enr?.status || 'NOT_ENROLLED',
      syncStatus: derivedSyncStatus,
      lastSyncedAt: enr?.lastVerifiedAt || job?.verifiedAt || null,
      membershipStatus: ms?.status || m.clientProfileId?.status || 'UNKNOWN',
      failureReason: enr?.failureReason || job?.failureReason || '',
    };
  });

  const filtered = enriched.filter((m) => {
    if (syncStatus !== 'ALL' && m.syncStatus !== syncStatus) return false;
    if (search) {
      const name = String(m.clientProfileId?.name || '').toLowerCase();
      const cid = String(m.clientProfileId?.clientId || '').toLowerCase();
      const pin = String(m.biometricUserId || '').toLowerCase();
      if (!name.includes(search) && !cid.includes(search) && !pin.includes(search)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const items = filtered.slice((safePage - 1) * limit, safePage * limit);

  return {
    items,
    pagination: { page: safePage, limit, total, totalPages },
  };
};

const reconcileDeviceMappings = async (deviceId, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(deviceId)) {
    const err = new Error('Invalid biometric device identifier.');
    err.statusCode = 400;
    throw err;
  }
  const device = await BiometricDevice.findById(deviceId);
  if (!device || device.isDeleted || device.status === 'DELETED') {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  if (adminUser) {
    assertAdminBranchAccess(adminUser, device.branchId);
    assertSameTenant(adminUser, device.tenantId, 'Biometric device');
  }

  const enrollments = await BiometricEnrollment.find({
    assignedDeviceId: device._id,
    biometricUserId: { $nin: ['', null] },
    status: { $nin: ['REJECTED', 'REVOKED', 'FAILED'] },
  }).lean();

  let reconciledCount = 0;
  const conflicts = [];

  for (const enr of enrollments) {
    const pin = String(enr.biometricUserId || '').trim();
    if (!pin) continue;

    const existing = await BiometricUserMapping.findOne({ deviceId: device._id, biometricUserId: pin });
    if (existing) {
      const sameSubject =
        (enr.clientProfileId && String(existing.clientProfileId || '') === String(enr.clientProfileId)) ||
        (enr.employeeId && String(existing.employeeId || '') === String(enr.employeeId)) ||
        (enr.trainerProfileId && String(existing.trainerProfileId || '') === String(enr.trainerProfileId));
      if (!sameSubject && existing.status === 'ACTIVE') {
        conflicts.push({
          biometricUserId: pin,
          enrollmentId: String(enr._id),
          reason: `Device user ID ${pin} is already mapped to another member.`,
        });
        continue;
      }
      if (sameSubject && existing.status !== 'ACTIVE') {
        existing.status = 'ACTIVE';
        await existing.save();
        reconciledCount += 1;
      }
      continue;
    }

    await BiometricUserMapping.create({
      tenantId: device.tenantId || null,
      biometricUserId: pin,
      subjectType: enr.subjectType || 'CLIENT',
      clientProfileId: enr.clientProfileId || null,
      employeeId: enr.employeeId || null,
      trainerProfileId: enr.trainerProfileId || null,
      userId: enr.userId || null,
      deviceId: device._id,
      branchId: device.branchId,
      status: 'ACTIVE',
      mappingType: enr.mappingType || 'UNIFIED',
    });
    reconciledCount += 1;
  }

  await logDeviceEvent({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'ADMIN_ACTION',
    status: conflicts.length > 0 ? 'WARNING' : 'INFO',
    action: 'RECONCILE_MAPPINGS',
    message: `Reconciled ${reconciledCount} mapping(s) with ${conflicts.length} conflict(s).`,
    actorUserId: adminUser?._id || null,
  });

  return {
    reconciledCount,
    conflictCount: conflicts.length,
    conflicts,
  };
};

const getDeviceLogsPaginated = async (deviceId, query = {}, adminUser = null) => {
  if (!mongoose.Types.ObjectId.isValid(deviceId)) {
    const err = new Error('Invalid biometric device identifier.');
    err.statusCode = 400;
    throw err;
  }
  const device = await BiometricDevice.findById(deviceId).select('_id branchId tenantId isDeleted status').lean();
  if (!device || device.isDeleted || device.status === 'DELETED') {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  if (adminUser) {
    assertAdminBranchAccess(adminUser, device.branchId);
    assertSameTenant(adminUser, device.tenantId, 'Biometric device');
  }

  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const category = String(query.category || 'ALL').trim().toUpperCase();
  const filter = { deviceId: device._id };
  if (category !== 'ALL' && category) {
    filter.category = category;
  }

  const [total, items] = await Promise.all([
    BiometricDeviceLog.countDocuments(filter),
    BiometricDeviceLog.find(filter)
      .populate('actorUserId', 'name')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
  ]);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

const getDashboardBiometricHealth = async ({ tenantId = null, branchId = 'ALL' } = {}) => {
  const scope = { isDeleted: { $ne: true }, status: { $nin: ['DELETED', 'REPLACED'] } };
  const tenantFilter = {};
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) {
    scope.tenantId = new mongoose.Types.ObjectId(tenantId);
    tenantFilter.tenantId = new mongoose.Types.ObjectId(tenantId);
  }
  if (branchId && branchId !== 'ALL' && branchId !== 'all' && mongoose.Types.ObjectId.isValid(branchId)) {
    scope.branchId = new mongoose.Types.ObjectId(branchId);
  }

  const BridgeRegistration = require('../models/BridgeRegistration');
  const bridgeFilter = { ...tenantFilter, status: 'ACTIVE' };
  if (scope.branchId) bridgeFilter.branchId = scope.branchId;

  const [devices, admsStates, bridgeRegs, cmdCounts, syncJobCounts] = await Promise.all([
    BiometricDevice.find(scope)
      .select('deviceName devicePurpose branchId isActive status lastSeenAt lastDeviceHeartbeatAt lastSyncAt heartbeatTimeoutSeconds')
      .populate('branchId', 'city name')
      .lean(),
    AdmsBridgeState.find(tenantFilter)
      .sort({ lastBridgeHeartbeatAt: -1 })
      .limit(5)
      .select('lastBridgeHeartbeatAt queuePending queueFailed lastError')
      .lean(),
    BridgeRegistration.find(bridgeFilter)
      .sort({ lastHeartbeatAt: -1 })
      .limit(5)
      .select('bridgeName lastHeartbeatAt lastSyncAt status')
      .lean(),
    BiometricDeviceCommand.aggregate([
      { $match: { ...tenantFilter, ...(scope.branchId ? { branchId: scope.branchId } : {}), status: { $in: ['PENDING', 'SENT', 'FAILED'] } } },
      {
        $group: {
          _id: null,
          pending: { $sum: { $cond: [{ $in: ['$status', ['PENDING', 'SENT']] }, 1, 0] } },
          failed: { $sum: { $cond: [{ $eq: ['$status', 'FAILED'] }, 1, 0] } },
        },
      },
    ]),
    BiometricDeviceSyncJob.aggregate([
      { $match: { ...tenantFilter, ...(scope.branchId ? { branchId: scope.branchId } : {}), status: { $in: ['PENDING', 'SENT', 'FAILED'] } } },
      {
        $group: {
          _id: null,
          pending: { $sum: { $cond: [{ $in: ['$status', ['PENDING', 'SENT']] }, 1, 0] } },
          failed: { $sum: { $cond: [{ $eq: ['$status', 'FAILED'] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const nowMs = Date.now();
  let onlineDevices = 0;
  let offlineDevices = 0;
  let syncingDevices = 0;
  let disabledDevices = 0;
  let checkInDevices = 0;
  let checkOutDevices = 0;
  let lastSyncMs = 0;
  const offlineDeviceList = [];

  for (const d of devices) {
    const effective = computeEffectiveStatus(d, nowMs);
    if (d.devicePurpose === 'CHECK_OUT') checkOutDevices += 1;
    else checkInDevices += 1;

    if (effective === 'ONLINE') onlineDevices += 1;
    else if (effective === 'SYNCING') syncingDevices += 1;
    else if (effective === 'DISABLED') disabledDevices += 1;
    else {
      offlineDevices += 1;
      offlineDeviceList.push({
        id: String(d._id),
        name: d.deviceName,
        purpose: d.devicePurpose || 'CHECK_IN',
        branchName: d.branchId?.city || d.branchId?.name || '',
        lastSeenAt: d.lastDeviceHeartbeatAt || d.lastSeenAt || null,
      });
    }

    if (d.lastSyncAt) {
      const sMs = new Date(d.lastSyncAt).getTime();
      if (sMs > lastSyncMs) lastSyncMs = sMs;
    }
  }

  let newestBridgeHbMs = 0;
  for (const s of admsStates) {
    if (s.lastBridgeHeartbeatAt) {
      const ms = new Date(s.lastBridgeHeartbeatAt).getTime();
      if (ms > newestBridgeHbMs) newestBridgeHbMs = ms;
    }
  }
  for (const b of bridgeRegs) {
    if (b.lastHeartbeatAt) {
      const ms = new Date(b.lastHeartbeatAt).getTime();
      if (ms > newestBridgeHbMs) newestBridgeHbMs = ms;
    }
    if (b.lastSyncAt) {
      const sMs = new Date(b.lastSyncAt).getTime();
      if (sMs > lastSyncMs) lastSyncMs = sMs;
    }
  }

  const hasBridgeConfigured = bridgeRegs.length > 0 || admsStates.length > 0 || devices.length > 0;
  const bridgeElapsedMs = newestBridgeHbMs > 0 ? nowMs - newestBridgeHbMs : null;
  const bridgeConnected = bridgeElapsedMs !== null && bridgeElapsedMs >= -60000 && bridgeElapsedMs <= 180_000;
  const bridgeStatus = !hasBridgeConfigured
    ? 'NOT_CONFIGURED'
    : bridgeConnected
      ? 'CONNECTED'
      : 'DISCONNECTED';

  const latestAdms = admsStates[0] || null;
  const cmdPending = cmdCounts[0]?.pending || 0;
  const cmdFailed = cmdCounts[0]?.failed || 0;
  const jobPending = syncJobCounts[0]?.pending || 0;
  const jobFailed = syncJobCounts[0]?.failed || 0;
  const queuePending = typeof latestAdms?.queuePending === 'number' && latestAdms?.lastBridgeHeartbeatAt ? latestAdms.queuePending : 0;
  const queueFailed = typeof latestAdms?.queueFailed === 'number' && latestAdms?.lastBridgeHeartbeatAt ? latestAdms.queueFailed : 0;

  return {
    totalDevices: devices.length,
    onlineDevices,
    offlineDevices,
    syncingDevices,
    disabledDevices,
    checkInDevices,
    checkOutDevices,
    hasCheckOutDevice: checkOutDevices > 0,
    bridgeStatus,
    bridgeConnected,
    lastBridgeHeartbeatAt: newestBridgeHbMs > 0 ? new Date(newestBridgeHbMs).toISOString() : null,
    lastSyncAt: lastSyncMs > 0 ? new Date(lastSyncMs).toISOString() : null,
    pendingSyncOperations: cmdPending + jobPending + queuePending,
    failedSyncOperations: cmdFailed + jobFailed + queueFailed,
    offlineDeviceList: offlineDeviceList.slice(0, 5),
  };
};

const verifyAndReconcileEnrollment = async (
  { subjectType = 'CLIENT', subjectId = null, enrollmentId = null, deviceId = null } = {},
  adminUser = null
) => {
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const Employee = require('../models/Employee');
  const ClientProfile = require('../models/ClientProfile');
require('../models/Employee');
require('../models/TrainerProfile');
  const Attendance = require('../models/Attendance');

  const actorTenantId = getTenantId(adminUser);
  const tenantFilter = actorTenantId ? { tenantId: new mongoose.Types.ObjectId(actorTenantId) } : {};
  let enrollment = null;
  let pin = '';
  let targetDeviceId = deviceId || null;

  if (enrollmentId && mongoose.Types.ObjectId.isValid(enrollmentId)) {
    enrollment = await BiometricEnrollment.findOne({ _id: enrollmentId, ...tenantFilter });
  } else if (subjectId && mongoose.Types.ObjectId.isValid(subjectId)) {
    if (String(subjectType).toUpperCase() === 'EMPLOYEE') {
      const emp = await Employee.findOne({ _id: subjectId, ...tenantFilter, isDeleted: { $ne: true } }).lean();
      if (!emp) {
        const err = new Error('Employee not found.');
        err.statusCode = 404;
        throw err;
      }
      assertAdminBranchAccess(adminUser, emp.branchId);
      pin = String(emp.biometricUserId || '').trim();
      targetDeviceId = targetDeviceId || emp.assignedDeviceId || null;
      enrollment = await BiometricEnrollment.findOne({ employeeId: emp._id, ...tenantFilter }).sort({ updatedAt: -1 });
    } else {
      const prof = await ClientProfile.findOne({
        $or: [{ _id: subjectId }, { userId: subjectId }],
        ...tenantFilter,
      }).lean();
      if (!prof) {
        const err = new Error('Member profile not found.');
        err.statusCode = 404;
        throw err;
      }
      assertAdminBranchAccess(adminUser, prof.branchId);
      enrollment = await BiometricEnrollment.findOne({ clientProfileId: prof._id, ...tenantFilter }).sort({ updatedAt: -1 });
      const mapping = await BiometricUserMapping.findOne({ clientProfileId: prof._id, ...tenantFilter }).sort({ updatedAt: -1 }).lean();
      pin = String(mapping?.biometricUserId || enrollment?.biometricUserId || '').trim();
      targetDeviceId = targetDeviceId || mapping?.deviceId || enrollment?.assignedDeviceId || null;
    }
  }

  if (enrollment) {
    pin = pin || String(enrollment.biometricUserId || '').trim();
    targetDeviceId = targetDeviceId || enrollment.assignedDeviceId || null;
  }

  if (!pin || !targetDeviceId) {
    return {
      ok: false,
      status: 'NOT_CONFIGURED',
      message: 'No biometric device or PIN is assigned to this user.',
    };
  }

  const device = await BiometricDevice.findOne({ _id: targetDeviceId, ...tenantFilter });
  if (!device) {
    return { ok: false, status: 'DEVICE_NOT_FOUND', message: 'Assigned biometric device not found.' };
  }

  const discovered = (device.discoveredUsers || []).find(
    (u) => String(u.biometricUserId || '').trim() === pin
  );
  const attMatch = await Attendance.findOne({
    ...tenantFilter,
    deviceId: device._id,
    biometricUserId: pin,
    verificationMethod: { $in: ['FACE', 'FINGERPRINT'] },
  })
    .sort({ checkInTime: -1, date: -1 })
    .select('verificationMethod checkInTime date')
    .lean();

  const hasFp = Boolean(discovered?.fingerprintEnrolled || attMatch?.verificationMethod === 'FINGERPRINT');
  const hasFace = Boolean(discovered?.faceEnrolled || attMatch?.verificationMethod === 'FACE');
  const now = new Date();

  if (hasFp || hasFace) {
    if (enrollment && !['REVOKED', 'REJECTED'].includes(enrollment.status)) {
      enrollment.status = 'ENROLLED';
      enrollment.deviceEnrollmentStatus = 'DEVICE_VERIFIED';
      enrollment.existingEnrollmentVerificationStatus = 'VERIFIED';
      enrollment.enrolledAt = enrollment.enrolledAt || now;
      enrollment.lastVerifiedAt = now;
      if (hasFp) enrollment.fingerprintEnrollmentStatus = 'ENROLLED';
      if (hasFace) enrollment.faceEnrollmentStatus = 'ENROLLED';
      enrollment.history.push({
        action: 'ENROLLMENT_RECONCILED',
        toStatus: 'ENROLLED',
        actorUserId: adminUser?._id || null,
        note: `Verified ${[hasFp && 'fingerprint', hasFace && 'face'].filter(Boolean).join(' & ')} enrollment on ${device.deviceName}.`,
        timestamp: now,
      });
      await enrollment.save();
    }

    if (String(subjectType).toUpperCase() === 'EMPLOYEE' && subjectId) {
      await Employee.updateOne(
        { _id: subjectId, ...tenantFilter },
        { $set: { biometricEnrollmentStatus: 'VERIFIED', biometricVerifiedAt: now, biometricError: '' } }
      );
    }

    return {
      ok: true,
      verified: true,
      fingerprintEnrolled: hasFp,
      faceEnrolled: hasFace,
      status: hasFp && hasFace ? 'ENROLLED' : hasFace ? 'FACE_ENROLLED' : 'FINGERPRINT_ENROLLED',
      message: `Verified ${[hasFp && 'fingerprint', hasFace && 'face'].filter(Boolean).join(' & ')} enrollment for PIN ${pin}.`,
    };
  }

  const conn = getDeviceConnectivityInfo(device);

  // If device explicitly reported user exists with 0 templates, mark confirmed NOT_ENROLLED
  if (discovered && discovered.fingerprintEnrolled === false && discovered.faceEnrolled === false) {
    if (enrollment) {
      enrollment.existingEnrollmentVerificationStatus = 'VERIFIED';
      enrollment.fingerprintEnrollmentStatus = 'NOT_ENROLLED';
      enrollment.faceEnrollmentStatus = 'NOT_ENROLLED';
      enrollment.lastVerifiedAt = now;
      await enrollment.save();
    }
    return {
      ok: true,
      verified: true,
      fingerprintEnrolled: false,
      faceEnrolled: false,
      status: 'NOT_ENROLLED_CONFIRMED',
      lastVerifiedAt: now,
      message: `User PIN ${pin} is present on ${device.deviceName}, with no fingerprint or face templates enrolled yet.`,
    };
  }

  if (device.communicationProtocol !== 'ADMS') {
    return {
      ok: true,
      verified: false,
      queryQueued: false,
      status: 'VERIFICATION_UNAVAILABLE',
      message: `Live enrollment readback is not supported for ${device.communicationProtocol || 'this'} protocol on ${device.deviceName}.`,
    };
  }

  let queryQueued = false;
  let alreadyPending = false;
  if (device.isActive && device.status !== 'DISABLED') {
    const existingCmd = await BiometricDeviceCommand.findOne({
      deviceId: device._id,
      commandType: 'DATA_QUERY_USERINFO',
      targetPin: pin,
      status: { $in: ['PENDING', 'SENT'] },
    }).lean();
    if (existingCmd) {
      alreadyPending = true;
    } else {
      const cmdId = String(Math.floor(100000 + Math.random() * 899999));
      await BiometricDeviceCommand.create({
        tenantId: device.tenantId,
        branchId: device.branchId,
        deviceId: device._id,
        commandId: cmdId,
        commandType: 'DATA_QUERY_USERINFO',
        commandPayload: `DATA QUERY USERINFO PIN=${pin}`,
        targetPin: pin,
        status: 'PENDING',
        createdBy: adminUser?._id || null,
      });
      queryQueued = true;
    }
    if (enrollment && enrollment.existingEnrollmentVerificationStatus !== 'VERIFIED') {
      enrollment.existingEnrollmentVerificationStatus = 'AWAITING_VERIFICATION_SCAN';
      await enrollment.save();
    }
  }

  const finalStatus = !conn.isOnline
    ? 'DEVICE_OFFLINE'
    : queryQueued || alreadyPending
      ? 'VERIFICATION_PENDING'
      : 'NOT_VERIFIED';

  return {
    ok: true,
    verified: false,
    queryQueued,
    status: finalStatus,
    message: !conn.isOnline
      ? `${device.deviceName} is currently offline. Enrollment check for PIN ${pin} is queued and will run when the device reconnects.`
      : queryQueued || alreadyPending
        ? `Enrollment verification request queued for PIN ${pin} on ${device.deviceName}. Status will update once the device responds.`
        : `Enrollment status for PIN ${pin} has not been verified yet.`,
  };
};

const bulkVerifyEnrollments = async (
  { subjectType = 'CLIENT', subjectIds = [], deviceId = null } = {},
  adminUser = null
) => {
  const results = [];
  let verifiedCount = 0;
  let queuedCount = 0;
  let unverifiedCount = 0;

  for (const id of subjectIds.slice(0, 200)) {
    try {
      const r = await verifyAndReconcileEnrollment({ subjectType, subjectId: id, deviceId }, adminUser);
      if (r.verified) verifiedCount++;
      else if (r.queryQueued) queuedCount++;
      else unverifiedCount++;
      results.push({ subjectId: id, ...r });
    } catch (err) {
      unverifiedCount++;
      results.push({ subjectId: id, ok: false, message: err.message });
    }
  }

  return {
    total: results.length,
    verifiedCount,
    queuedCount,
    unverifiedCount,
    results,
  };
};

const reconcileDeviceCommandQueue = async (deviceId, adminUser = null) => {
  const device = await BiometricDevice.findById(deviceId);
  if (!device || device.isDeleted || device.status === 'DELETED') {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, device.branchId);
  assertSameTenant(adminUser, device.tenantId, 'Biometric device');

  const now = new Date();

  // 0. Purge stale device.discoveredUsers entries invalidated by a subsequent confirmed deletion
  const confirmedDeletes = await BiometricDeviceCommand.find({
    deviceId: device._id,
    commandType: ALLOWED_DELETE_USER_COMMAND,
    status: { $in: ['ACKNOWLEDGED', 'COMPLETED'] },
    targetPin: { $ne: '' },
  })
    .select('targetPin acknowledgedAt completedAt updatedAt createdAt')
    .lean();

  const latestDeleteByPin = new Map();
  for (const delCmd of confirmedDeletes) {
    const p = String(delCmd.targetPin || '').trim();
    if (!p) continue;
    const ts = new Date(delCmd.acknowledgedAt || delCmd.completedAt || delCmd.updatedAt || delCmd.createdAt).getTime();
    if (!latestDeleteByPin.has(p) || ts > latestDeleteByPin.get(p)) {
      latestDeleteByPin.set(p, ts);
    }
  }

  let purgedStaleDiscoveries = 0;
  if (Array.isArray(device.discoveredUsers) && device.discoveredUsers.length > 0 && latestDeleteByPin.size > 0) {
    const kept = [];
    for (const u of device.discoveredUsers) {
      const p = String(u.pin || u.biometricUserId || '').trim();
      const delTs = latestDeleteByPin.get(p);
      const seenTs = u.seenAt ? new Date(u.seenAt).getTime() : 0;
      if (delTs && (!seenTs || seenTs <= delTs)) {
        purgedStaleDiscoveries += 1;
      } else {
        kept.push(u);
      }
    }
    if (purgedStaleDiscoveries > 0) {
      device.discoveredUsers = kept;
      await device.save();
    }
  }

  const pendingCmds = await BiometricDeviceCommand.find({
    deviceId: device._id,
    status: { $in: ['PENDING', 'SENT'] },
  })
    .sort({ createdAt: -1 })
    .lean();

  const activeMappings = await BiometricUserMapping.find({
    deviceId: device._id,
    status: 'ACTIVE',
  })
    .select('biometricUserId subjectType clientProfileId employeeId updatedAt')
    .lean();
  const activePinMap = new Map(
    activeMappings
      .filter((m) => String(m.biometricUserId || '').trim())
      .map((m) => [String(m.biometricUserId).trim(), m])
  );
  const activePins = new Set(activePinMap.keys());
  const discoveredByPin = new Map(
    (device.discoveredUsers || []).map((u) => [String(u.pin || u.biometricUserId || '').trim(), u])
  );

  const seenKeys = new Map();
  const duplicateIds = [];
  const obsoleteIds = [];
  const reconciledCmds = [];

  for (const cmd of pendingCmds) {
    const pin = String(cmd.targetPin || '').trim();
    const key = `${cmd.commandType}:${pin}:${cmd.commandPayload || ''}`;

    // 0b. Supersede obsolete pending deletion commands if an active mapping was created/updated after the delete command
    if (cmd.commandType === ALLOWED_DELETE_USER_COMMAND && pin && activePinMap.has(pin)) {
      const activeMap = activePinMap.get(pin);
      if (activeMap.updatedAt && new Date(activeMap.updatedAt).getTime() > new Date(cmd.createdAt).getTime()) {
        duplicateIds.push(cmd._id);
        continue;
      }
    }

    // 1. Reconcile DATA_UPDATE_USERINFO if user is already verified on device
    if (cmd.commandType === ALLOWED_REMOTE_USER_COMMAND && pin && discoveredByPin.has(pin)) {
      reconciledCmds.push(cmd);
      continue;
    }

    // 2. Mark obsolete non-delete user commands if PIN has no active mapping
    if (
      [ALLOWED_REMOTE_USER_COMMAND, 'DATA_QUERY_USERINFO'].includes(cmd.commandType) &&
      pin &&
      !cmd.isTestCommand &&
      !activePins.has(pin)
    ) {
      obsoleteIds.push(cmd._id);
      continue;
    }

    // 3. Deduplicate identical PENDING/SENT commands (keep newest)
    if (seenKeys.has(key) && cmd.status === 'PENDING') {
      duplicateIds.push(cmd._id);
      continue;
    }
    seenKeys.set(key, cmd._id);
  }

  if (duplicateIds.length > 0) {
    await BiometricDeviceCommand.updateMany(
      { _id: { $in: duplicateIds }, status: 'PENDING' },
      {
        $set: {
          status: 'SUPERSEDED',
          completedAt: now,
          error: 'Superseded duplicate command during queue reconciliation.',
        },
      }
    );
  }

  if (obsoleteIds.length > 0) {
    await BiometricDeviceCommand.updateMany(
      { _id: { $in: obsoleteIds }, status: { $in: ['PENDING', 'SENT'] } },
      {
        $set: {
          status: 'CANCELLED',
          completedAt: now,
          error: 'Cancelled obsolete command: no active user mapping owns this PIN.',
        },
      }
    );
  }

  for (const rcmd of reconciledCmds) {
    await BiometricDeviceCommand.updateOne(
      { _id: rcmd._id, status: { $in: ['PENDING', 'SENT'] } },
      {
        $set: {
          status: 'COMPLETED',
          acknowledgedAt: rcmd.acknowledgedAt || now,
          completedAt: now,
          response: 'Reconciled against existing device user discovery.',
          error: '',
        },
      }
    );
    if (rcmd.syncJobId) {
      await updateLinkedSyncJobOnCommandState(rcmd, {
        jobStatus: 'VERIFIED',
        enrollmentSyncStatus: 'VERIFIED',
        enrollmentStatus: 'DEVICE_USER_READY',
        failureReason: '',
        responseStatus: 'EXISTING_DEVICE_USER_MATCHED',
      });
    }
  }

  // 4. Recover active mappings missing from current device.discoveredUsers (e.g. previously deleted users)
  let repairedMappingsQueued = 0;
  if (activeMappings.length > 0 && deviceSupportsRemoteUserSync(device) && isRemoteUserSyncFeatureEnabled()) {
    const { syncEnrollmentDeviceUser, admsRemoteAdapter } = require('./biometricDeviceSyncService');
    const ClientProfile = mongoose.model('ClientProfile');
    const Employee = mongoose.model('Employee');

    const missingMappings = activeMappings.filter((m) => !discoveredByPin.has(String(m.biometricUserId || '').trim()));
    if (missingMappings.length > 0) {
      const cIds = missingMappings.map((m) => m.clientProfileId).filter(Boolean);
      const eIds = missingMappings.map((m) => m.employeeId).filter(Boolean);
      const [clients, employees, enrollments, existingActiveCmds] = await Promise.all([
        cIds.length > 0
          ? ClientProfile.find({ _id: { $in: cIds }, isDeleted: { $ne: true } }).select('_id name clientId branchId userId').lean()
          : Promise.resolve([]),
        eIds.length > 0
          ? Employee.find({ _id: { $in: eIds }, isDeleted: { $ne: true }, employmentStatus: { $nin: ['RESIGNED', 'TERMINATED', 'DELETED'] } }).select('_id fullName employeeId branchId').lean()
          : Promise.resolve([]),
        BiometricEnrollment.find({
          assignedDeviceId: device._id,
          biometricUserId: { $in: missingMappings.map((m) => String(m.biometricUserId).trim()) },
          status: { $nin: ['REVOKED', 'REJECTED'] },
        }),
        BiometricDeviceCommand.find({
          deviceId: device._id,
          commandType: ALLOWED_REMOTE_USER_COMMAND,
          status: { $in: ['PENDING', 'SENT'] },
        })
          .select('targetPin')
          .lean(),
      ]);

      const clientMap = new Map(clients.map((c) => [String(c._id), c]));
      const empMap = new Map(employees.map((e) => [String(e._id), e]));
      const enrByPin = new Map(enrollments.map((e) => [String(e.biometricUserId || '').trim(), e]));
      const queuedPins = new Set(existingActiveCmds.map((c) => String(c.targetPin || '').trim()));

      for (const m of missingMappings) {
        const pin = String(m.biometricUserId || '').trim();
        if (!pin || queuedPins.has(pin)) continue;
        const isEmp = m.subjectType === 'EMPLOYEE' && m.employeeId;
        const subjectDoc = isEmp ? empMap.get(String(m.employeeId)) : clientMap.get(String(m.clientProfileId));
        if (!subjectDoc) continue;

        let enr = enrByPin.get(pin);
        if (!enr) {
          enr = await BiometricEnrollment.create({
            tenantId: device.tenantId || null,
            subjectType: isEmp ? 'EMPLOYEE' : 'CLIENT',
            clientProfileId: isEmp ? null : subjectDoc._id,
            employeeId: isEmp ? subjectDoc._id : null,
            branchId: device.branchId,
            assignedDeviceId: device._id,
            biometricUserId: pin,
            enrollmentOrigin: 'MIGRATED_NEW',
            status: 'AWAITING_PHYSICAL_ENROLLMENT',
            deviceEnrollmentStatus: 'AWAITING_PHYSICAL',
          });
        } else if (
          ['EXISTING_ENROLLMENT_VERIFIED', 'DEVICE_USER_READY'].includes(enr.status) ||
          enr.enrollmentOrigin === 'MIGRATED_EXISTING'
        ) {
          enr.enrollmentOrigin = 'MIGRATED_NEW';
          enr.existingEnrollmentVerificationStatus = 'UNKNOWN';
          enr.status = 'AWAITING_PHYSICAL_ENROLLMENT';
          enr.deviceEnrollmentStatus = 'AWAITING_PHYSICAL';
          await enr.save();
        }

        try {
          await syncEnrollmentDeviceUser({
            enrollment: enr,
            device,
            clientProfile: isEmp ? null : subjectDoc,
            subject: isEmp ? subjectDoc : null,
            adminUser,
            forceRetry: true,
            remoteAdapter: admsRemoteAdapter,
          });
          queuedPins.add(pin);
          repairedMappingsQueued += 1;
        } catch {
          // Non-blocking: continue recovering remaining mappings
        }
      }
    }
  }

  const [remainingPending, remainingSent] = await Promise.all([
    BiometricDeviceCommand.countDocuments({ deviceId: device._id, status: 'PENDING' }),
    BiometricDeviceCommand.countDocuments({ deviceId: device._id, status: 'SENT' }),
  ]);

  await logDeviceEvent({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'ADMIN_ACTION',
    status: 'SUCCESS',
    action: 'RECONCILE_COMMAND_QUEUE',
    message: `Queue reconciled: ${purgedStaleDiscoveries} stale discovery purged, ${duplicateIds.length} duplicate(s) superseded, ${obsoleteIds.length} obsolete cancelled, ${reconciledCmds.length} existing device user(s) verified, ${repairedMappingsQueued} missing user sync(s) queued. Remaining: ${remainingPending} pending, ${remainingSent} sent.`,
    actorUserId: adminUser?._id || null,
  });

  return {
    totalInspected: pendingCmds.length,
    purgedStaleDiscoveries,
    supersededDuplicates: duplicateIds.length,
    cancelledObsolete: obsoleteIds.length,
    reconciledExisting: reconciledCmds.length,
    repairedMappingsQueued,
    remainingPending,
    remainingSent,
  };
};

module.exports = {
  computeEffectiveStatus,
  computeOperationalStatus,
  computeHealthIndicator,
  parseAdmsVerifyCode,
  registerDevice,
  updateDevice,
  toggleDeviceStatus,
  testDeviceConnection,
  syncDevice,
  mapBiometricUser,
  unmapBiometricUser,
  processAttendanceEvent,
  handleAdmsHeartbeat,
  syncBridgeDeviceHeartbeats,
  recordBridgeHeartbeat,
  recordUnregisteredAdmsAttempt,
  handleAdmsAttLog,
  handleAdmsOperLog,
  getAuthorizedAdmsDevices,
  getDevicesOverview,
  getDeviceDetails,
  getBiometricAttendance,
  getSupportedDeviceCatalog,
  getDeviceSetupGuide,
  saveDeviceOnboardingStep,
  activateDevice,
  getDeviceHealthAndDiagnostics,
  ALLOWED_READ_ONLY_COMMANDS,
  ALLOWED_REMOTE_USER_COMMAND,
  RESERVED_TEST_PIN,
  isRemoteUserSyncFeatureEnabled,
  validateNumericPin,
  sanitizeDeviceUserName,
  buildDataUpdateUserInfoPayload,
  isValidDataUpdateUserInfoPayload,
  assertAdminBranchAccess,
  deviceSupportsAlphanumericPin,
  queueDeviceCommand,
  queueTestDeviceUserCommand,
  getDeviceCommands,
  cancelDeviceCommand,
  dispatchPendingCommandsForDevice,
  recoverStaleDeviceCommands,
  handleAdmsDeviceCmdResponse,
  findActiveDeviceBySN,
  findMostRecentDeletedDeviceBySN,
  reconcileOfflineAttlogForDeletedDevice,
  getDeviceDeletePreview,
  deleteDevice,
  getDeviceReplacePreview,
  replaceDevice,
  getDeviceMappingsPaginated,
  reconcileDeviceMappings,
  getDeviceLogsPaginated,
  ensureBiometricDevicePartialIndexes,
  getDashboardBiometricHealth,
  getLatestDeviceHeartbeatAt,
  getDeviceConnectivityInfo,
  verifyAndReconcileEnrollment,
  bulkVerifyEnrollments,
  reconcileDeviceCommandQueue,
};
