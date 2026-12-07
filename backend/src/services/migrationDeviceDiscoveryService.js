const crypto = require('node:crypto');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const biometricDeviceService = require('./biometricDeviceService');
const { getDeviceCapabilities } = require('./biometricAdapters/deviceCatalog');
const MigrationSession = require('../models/MigrationSession');
const { stageAndReconcileSourceRows } = require('./migrationReconciliationService');

/**
 * Read-Only Biometric Device User Discovery Service.
 *
 * Strictly read-only:
 * - Never sends DATA UPDATE USERINFO, DATA DELETE, CLEAR, or RESET
 * - Never stores raw biometric templates (face/fingerprint binary data)
 * - Uses UNKNOWN when enrollment status is not returned or independently verified
 */

const getDeviceDiscoveryCapabilityMatrix = (device) => {
  const catalog = getDeviceCapabilities(device?.manufacturer, device?.model);
  const supportsAdms = Boolean(device?.capabilities?.supportsAdms ?? catalog?.capabilities?.supportsAdms);
  const supportsRemoteUserQuery = supportsAdms && ['ADMS'].includes(String(device?.communicationProtocol || 'ADMS').toUpperCase());

  return {
    deviceId: String(device._id),
    deviceName: device.deviceName,
    serialNumber: device.serialNumber,
    manufacturer: device.manufacturer,
    model: device.model,
    status: device.status,
    verifiedWithHardware: false, // User enumeration on eSSL X2008 is currently verified in simulation only
    capabilityClassification: supportsRemoteUserQuery ? 'SIMULATED_ONLY' : 'UNSUPPORTED',
    supportsUserEnumeration: supportsRemoteUserQuery,
    supportsPinRetrieval: supportsRemoteUserQuery,
    supportsNameRetrieval: supportsRemoteUserQuery,
    supportsEnrollmentMetadata: supportsRemoteUserQuery,
    supportsAttendanceHistory: false, // Standard ADMS push does not pull historical ATTLOG on demand without stamp reset
    readOnlyMode: true,
    fallbackMethods: ['USB_EXPORT_CSV', 'SOFTWARE_EXPORT_XLSX', 'MANUAL_BIOMETRIC_MAPPING'],
  };
};

/**
 * Queues a read-only DATA QUERY USERINFO command on a tenant-owned device.
 * Never modifies or deletes device users.
 */
const requestReadOnlyDeviceUserDiscovery = async ({ deviceId, tenantId, adminUser }) => {
  const device = await BiometricDevice.findOne({ _id: deviceId, tenantId });
  if (!device) {
    const err = new Error('Biometric device not found in this tenant.');
    err.statusCode = 404;
    throw err;
  }

  const capability = getDeviceDiscoveryCapabilityMatrix(device);
  if (!capability.supportsUserEnumeration) {
    return {
      queued: false,
      supported: false,
      capability,
      message: `${device.manufacturer} ${device.model} does not support remote ADMS user enumeration. Use USB export or CSV/Excel import instead.`,
    };
  }

  const cmd = await biometricDeviceService.queueDeviceCommand(
    device._id,
    { commandType: 'DATA_QUERY_USERINFO' },
    adminUser
  );

  return {
    queued: true,
    supported: true,
    commandId: cmd.commandId,
    deviceCommandId: cmd._id,
    capability,
    discoveredUsersCount: (device.discoveredUsers || []).length,
  };
};

/**
 * Returns currently discovered users on a device with honest enrollment metadata
 * (ENROLLED only when independently verified via OPERLOG/FACE/FP, otherwise UNKNOWN).
 */
const getDiscoveredUsersForDevice = async ({ deviceId, tenantId }) => {
  const device = await BiometricDevice.findOne({ _id: deviceId, tenantId }).lean();
  if (!device) {
    const err = new Error('Biometric device not found in this tenant.');
    err.statusCode = 404;
    throw err;
  }

  const users = (device.discoveredUsers || []).map((u) => ({
    biometricPin: String(u.biometricUserId || '').trim(),
    fullName: String(u.name || '').trim(),
    privilege: String(u.privilege || '0'),
    faceStatus: u.faceEnrolled === true ? 'ENROLLED' : 'UNKNOWN',
    fingerprintStatus: u.fingerprintEnrolled === true ? 'ENROLLED' : 'UNKNOWN',
    firstSeenAt: u.firstSeenAt || null,
    seenAt: u.seenAt || null,
  }));

  const pendingCmd = await BiometricDeviceCommand.findOne({
    deviceId: device._id,
    commandType: 'DATA_QUERY_USERINFO',
    status: { $in: ['PENDING', 'SENT'] },
  })
    .sort({ createdAt: -1 })
    .lean();

  const isTimedOut = Boolean(
    pendingCmd && Date.now() - new Date(pendingCmd.createdAt).getTime() > 120000
  );

  return {
    device: getDeviceDiscoveryCapabilityMatrix(device),
    discoveryStatus: isTimedOut
      ? 'TIMEOUT'
      : pendingCmd
        ? 'QUEUED'
        : users.length > 0
          ? 'COMPLETED'
          : 'IDLE',
    pendingDiscoveryCommand: pendingCmd
      ? { commandId: pendingCmd.commandId, status: isTimedOut ? 'TIMEOUT' : pendingCmd.status }
      : null,
    users,
  };
};

/**
 * Imports discovered device users into an authorized MigrationSession as staging records.
 */
const importDiscoveredDeviceUsersToSession = async ({
  sessionId,
  tenantId,
  deviceId,
  users = null,
  actorUserId = null,
}) => {
  const [session, device] = await Promise.all([
    MigrationSession.findOne({ _id: sessionId, tenantId }),
    BiometricDevice.findOne({ _id: deviceId, tenantId }).lean(),
  ]);

  if (!session) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }

  const sourceUsers = Array.isArray(users) && users.length > 0
    ? users
    : (device.discoveredUsers || []).map((u) => ({
        biometricPin: String(u.biometricUserId || '').trim(),
        fullName: String(u.name || '').trim(),
        faceStatus: u.faceEnrolled === true ? 'ENROLLED' : 'UNKNOWN',
        fingerprintStatus: u.fingerprintEnrolled === true ? 'ENROLLED' : 'UNKNOWN',
      }));

  const rows = sourceUsers
    .filter((u) => String(u.biometricPin || u.biometricUserId || '').trim() !== '')
    .map((u) => ({
      biometricPin: String(u.biometricPin || u.biometricUserId || '').trim(),
      fullName: String(u.fullName || u.name || '').trim() || `Device User ${u.biometricPin || u.biometricUserId}`,
      deviceSerial: device.serialNumber,
      faceStatus: u.faceStatus || 'UNKNOWN',
      fingerprintStatus: u.fingerprintStatus || 'UNKNOWN',
    }));

  const sourceId = `dev-${device._id}-${Date.now()}`;
  const checksumSha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify(rows))
    .digest('hex');

  const category = session.scenario === 'DEVICE_ONLY' ? 'MEMBERS' : 'BIOMETRIC_MAPPINGS';
  const mapping = {
    biometricPin: 'biometricPin',
    fullName: 'fullName',
    deviceSerial: 'deviceSerial',
    ...(category === 'BIOMETRIC_MAPPINGS' ? { faceStatus: 'faceStatus', fingerprintStatus: 'fingerprintStatus' } : {}),
  };

  session.sources.push({
    sourceId,
    category,
    sourceType: 'BIOMETRIC_DEVICE',
    fileName: `${device.deviceName} (${device.serialNumber})`,
    checksumSha256,
    deviceId: device._id,
    serialNumber: device.serialNumber,
    rowCount: rows.length,
    headers: Object.keys(mapping),
    sampleRows: rows.slice(0, 5),
  });

  if (['DRAFT', 'UPLOADING'].includes(session.status)) {
    session.status = 'MAPPING';
  }
  session.auditLogs.push({
    action: 'DEVICE_USERS_IMPORTED_TO_SESSION',
    actorUserId,
    timestamp: new Date(),
    details: { deviceId: String(device._id), serialNumber: device.serialNumber, count: rows.length },
  });
  await session.save();

  const staged = await stageAndReconcileSourceRows({
    session,
    sourceId,
    category,
    rows,
    mapping,
  });

  return {
    sourceId,
    category,
    importedCount: rows.length,
    ...staged,
  };
};

module.exports = {
  getDeviceDiscoveryCapabilityMatrix,
  requestReadOnlyDeviceUserDiscovery,
  getDiscoveredUsersForDevice,
  importDiscoveredDeviceUsersToSession,
};
