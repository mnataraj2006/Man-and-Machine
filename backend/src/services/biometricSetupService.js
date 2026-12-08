const mongoose = require('mongoose');
const Branch = require('../models/Branch');
const BridgeRegistration = require('../models/BridgeRegistration');
const BiometricDevice = require('../models/BiometricDevice');
const PendingBiometricDevice = require('../models/PendingBiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const Attendance = require('../models/Attendance');
const bridgeService = require('./bridgeService');
const biometricDeviceService = require('./biometricDeviceService');
const entitlementService = require('./saasUsageEntitlementService');

const BRIDGE_ONLINE_THRESHOLD_MS = 120 * 1000;
const PENDING_TTL_MS = 30 * 60 * 1000;

function isBridgeOnline(bridge, nowMs = Date.now()) {
  if (!bridge || bridge.status !== 'ACTIVE' || !bridge.lastHeartbeatAt) return false;
  return nowMs - new Date(bridge.lastHeartbeatAt).getTime() <= BRIDGE_ONLINE_THRESHOLD_MS;
}

async function getSetupContext({ tenantId, actorUser, requestedBranchId = null }) {
  const branchQuery = { tenantId, isActive: { $ne: false } };
  const adminBranchId = actorUser?.branchId?._id || actorUser?.branchId || null;
  if (adminBranchId && !['GYM_OWNER', 'ADMIN', 'GYM_ADMIN'].includes(actorUser?.role)) {
    branchQuery._id = adminBranchId;
  }

  const branches = await Branch.find(branchQuery).select('name code city isActive timezone').sort({ createdAt: 1 }).lean();
  const selectedBranch =
    (requestedBranchId && branches.find((b) => String(b._id) === String(requestedBranchId))) ||
    branches[0] ||
    null;

  const [entitlements, activeDeviceCount, bridges, pendingDevices, release] = await Promise.all([
    entitlementService.getTenantEntitlements(tenantId),
    BiometricDevice.countDocuments({ tenantId, isActive: true, status: { $nin: ['DISABLED', 'REPLACED'] } }),
    selectedBranch
      ? BridgeRegistration.find({ tenantId, branchId: selectedBranch._id, status: 'ACTIVE' })
          .select('-credentialHash')
          .sort({ lastHeartbeatAt: -1, createdAt: -1 })
          .lean()
      : Promise.resolve([]),
    selectedBranch
      ? PendingBiometricDevice.find({
          tenantId,
          branchId: selectedBranch._id,
          status: 'PENDING_APPROVAL',
          expiresAt: { $gt: new Date() },
        })
          .sort({ lastSeenAt: -1 })
          .lean()
      : Promise.resolve([]),
    Promise.resolve(bridgeService.getReleaseMetadata()),
  ]);

  const maxDevices = Number(entitlements?.limits?.maxBiometricDevices ?? -1);
  const unlimited = maxDevices < 0;
  const remaining = unlimited ? null : Math.max(0, maxDevices - activeDeviceCount);

  const nowMs = Date.now();
  const mappedBridges = bridges.map((b) => ({
    _id: b._id,
    bridgeId: b.bridgeId,
    bridgeName: b.bridgeName,
    hostName: b.hostName || b.bridgeName,
    localIp: b.localIp || '',
    bridgePort: b.bridgePort || 8081,
    softwareVersion: b.softwareVersion || '',
    installerVersion: b.installerVersion || '',
    status: b.status,
    isOnline: isBridgeOnline(b, nowMs),
    lastHeartbeatAt: b.lastHeartbeatAt || null,
    assignedDeviceCount: Array.isArray(b.assignedDeviceIds) ? b.assignedDeviceIds.length : 0,
  }));

  const safeRelease = { ...release };
  delete safeRelease.installerPath;

  return {
    branches,
    selectedBranchId: selectedBranch ? String(selectedBranch._id) : null,
    bridges: mappedBridges,
    pendingDevices,
    capacity: {
      used: activeDeviceCount,
      limit: unlimited ? null : maxDevices,
      remaining,
      unlimited,
      limitReached: !unlimited && activeDeviceCount >= maxDevices,
    },
    gymOsConnect: safeRelease,
  };
}

async function recordPendingDeviceObservation({ bridge, payload }) {
  const serialNumber = String(payload?.serialNumber || '').trim().toUpperCase();
  if (!serialNumber || !/^[A-Z0-9_-]{3,40}$/.test(serialNumber)) {
    const err = new Error('Valid serial number is required for pending device observation.');
    err.statusCode = 400;
    throw err;
  }

  // Check if already registered to this tenant
  const sameTenant = await BiometricDevice.findOne({
    tenantId: bridge.tenantId,
    serialNumber,
    isDeleted: { $ne: true },
    status: { $nin: ['REPLACED', 'DELETED'] },
  }).lean();
  if (sameTenant) {
    return { ignored: true, reason: 'ALREADY_REGISTERED', deviceId: String(sameTenant._id) };
  }

  // Check if claimed by another tenant (never leak other tenant's info)
  const mongoose = require('mongoose');
  const otherTenant = await BiometricDevice.collection.findOne(
    {
      serialNumber,
      tenantId: { $ne: new mongoose.Types.ObjectId(String(bridge.tenantId)) },
      isActive: true,
      status: { $nin: ['DISABLED', 'REPLACED'] },
    },
    { projection: { _id: 1 } }
  );
  if (otherTenant) {
    return { ignored: true, reason: 'SERIAL_UNAVAILABLE' };
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + PENDING_TTL_MS);

  const updateSet = {
    tenantId: bridge.tenantId,
    branchId: bridge.branchId,
    lastSeenAt: now,
    expiresAt,
    status: 'PENDING_APPROVAL',
  };
  if (payload.localIp) updateSet.localIp = String(payload.localIp).trim();
  if (payload.manufacturer) updateSet.manufacturer = String(payload.manufacturer).trim();
  if (payload.model) updateSet.model = String(payload.model).trim();
  if (payload.firmwareVersion) updateSet.firmwareVersion = String(payload.firmwareVersion).trim();
  if (payload.macAddress) updateSet.macAddress = String(payload.macAddress).trim().toLowerCase();
  if (payload.lastRequestPath) updateSet.lastRequestPath = String(payload.lastRequestPath).trim();

  const pending = await PendingBiometricDevice.findOneAndUpdate(
    { bridgeId: bridge._id, serialNumber },
    {
      $set: updateSet,
      $setOnInsert: {
        bridgeId: bridge._id,
        serialNumber,
        firstSeenAt: now,
        communicationProtocol: 'ADMS',
      },
      $inc: { observationCount: 1 },
    },
    { upsert: true, returnDocument: 'after' }
  );

  return { ignored: false, pendingDevice: pending };
}

async function listPendingDevices({ tenantId, branchId = null, bridgeId = null }) {
  const query = {
    tenantId,
    status: 'PENDING_APPROVAL',
    expiresAt: { $gt: new Date() },
  };
  if (branchId && mongoose.Types.ObjectId.isValid(branchId)) query.branchId = branchId;
  if (bridgeId && mongoose.Types.ObjectId.isValid(bridgeId)) query.bridgeId = bridgeId;

  return PendingBiometricDevice.find(query).sort({ lastSeenAt: -1 }).lean();
}

async function dismissPendingDevice({ tenantId, pendingId }) {
  const doc = await PendingBiometricDevice.findOneAndUpdate(
    { _id: pendingId, tenantId },
    { $set: { status: 'DISMISSED' } },
    { returnDocument: 'after' }
  );
  if (!doc) {
    const err = new Error('Pending device observation not found.');
    err.statusCode = 404;
    throw err;
  }
  return doc;
}

async function registerDeviceAssisted({ payload, adminUser, tenantId }) {
  const { pendingDeviceId, bridgeId, ...rest } = payload || {};

  let pendingDoc = null;
  if (pendingDeviceId) {
    pendingDoc = await PendingBiometricDevice.findOne({
      _id: pendingDeviceId,
      tenantId,
      status: 'PENDING_APPROVAL',
    });
    if (!pendingDoc) {
      const err = new Error('Selected pending device observation is expired or no longer valid.');
      err.statusCode = 404;
      throw err;
    }
  }

  const resolvedData = {
    ...rest,
    branchId: rest.branchId || (pendingDoc ? String(pendingDoc.branchId) : undefined),
    bridgeId: bridgeId || (pendingDoc ? String(pendingDoc.bridgeId) : null),
    serialNumber: rest.serialNumber || pendingDoc?.serialNumber || '',
    localIp: rest.localIp || pendingDoc?.localIp || '',
    manufacturer: rest.manufacturer !== undefined ? rest.manufacturer : pendingDoc?.manufacturer || '',
    model: rest.model !== undefined ? rest.model : pendingDoc?.model || '',
    firmwareVersion: rest.firmwareVersion || pendingDoc?.firmwareVersion || '',
    macAddress: rest.macAddress || pendingDoc?.macAddress || '',
    registrationSource: pendingDoc ? 'ASSISTED_WIZARD' : rest.registrationSource || 'MANUAL_FALLBACK',
  };

  const device = await biometricDeviceService.registerDevice(resolvedData, adminUser);

  if (pendingDoc) {
    pendingDoc.status = 'APPROVED';
    await pendingDoc.save().catch(() => {});
  }

  return device;
}

async function verifyDeviceSetup({ deviceId, tenantId, actorUser }) {
  const device = await BiometricDevice.findOne({ _id: deviceId, tenantId }).lean();
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  biometricDeviceService.assertAdminBranchAccess(actorUser, device.branchId);

  const [bridge, enrollmentsCount, recentCommands, recentAttendance] = await Promise.all([
    device.bridgeId
      ? BridgeRegistration.findOne({ _id: device.bridgeId, tenantId }).select('-credentialHash').lean()
      : BridgeRegistration.findOne({ tenantId, branchId: device.branchId, status: 'ACTIVE' })
          .select('-credentialHash')
          .sort({ lastHeartbeatAt: -1 })
          .lean(),
    BiometricEnrollment.countDocuments({ assignedDeviceId: device._id, status: 'ENROLLED' }),
    BiometricDeviceCommand.find({ deviceId: device._id }).sort({ createdAt: -1 }).limit(5).lean(),
    Attendance.findOne({ deviceId: device._id }).sort({ createdAt: -1 }).lean(),
  ]);

  const nowMs = Date.now();
  const bridgeOnline = isBridgeOnline(bridge, nowMs);
  const effectiveDeviceStatus = biometricDeviceService.computeEffectiveStatus(device, nowMs);
  const deviceCommunicated = Boolean(device.lastSeenAt || device.lastDeviceHeartbeatAt);

  const checks = [
    {
      key: 'bridge_connection',
      label: 'GymOS Connect connection',
      status: !bridge ? 'FAILED' : bridgeOnline ? 'PASSED' : 'WARNING',
      detail: !bridge
        ? 'No active GymOS Connect installation is assigned to this branch.'
        : bridgeOnline
        ? `Connected (${bridge.bridgeName} · ${bridge.localIp || 'LAN'})`
        : 'GymOS Connect is currently offline.',
    },
    {
      key: 'bridge_auth',
      label: 'Bridge authentication',
      status: bridge?.status === 'ACTIVE' ? 'PASSED' : 'FAILED',
      detail: bridge?.status === 'ACTIVE' ? 'Bridge credential is active and valid.' : 'Bridge credential is missing or revoked.',
    },
    {
      key: 'branch_association',
      label: 'Branch association',
      status: device.branchId ? 'PASSED' : 'FAILED',
      detail: 'Device is scoped to the selected gym branch.',
    },
    {
      key: 'device_authorization',
      label: 'Device authorization',
      status: device.isActive && device.status !== 'DISABLED' ? 'PASSED' : 'FAILED',
      detail: device.isActive ? `Authorized (${device.serialNumber}, ${device.devicePurpose})` : 'Device is disabled.',
    },
    {
      key: 'adms_communication',
      label: 'Device ADMS communication',
      status: effectiveDeviceStatus === 'ONLINE' ? 'PASSED' : deviceCommunicated ? 'WARNING' : 'PENDING',
      detail:
        effectiveDeviceStatus === 'ONLINE'
          ? `Communicating normally (last seen ${new Date(device.lastSeenAt).toLocaleTimeString()}).`
          : deviceCommunicated
          ? 'Device communicated previously, but no recent heartbeat was received.'
          : 'Waiting for first communication from the physical machine.',
    },
    {
      key: 'event_sync',
      label: 'Attendance event synchronization',
      status: recentAttendance ? 'PASSED' : enrollmentsCount === 0 ? 'NOT_TESTED' : 'PENDING',
      detail: recentAttendance
        ? `Attendance events verified (last event ${new Date(recentAttendance.createdAt).toLocaleString()}).`
        : enrollmentsCount === 0
        ? 'No members enrolled on this device yet. Enroll your first member to test live attendance.'
        : 'No attendance scans received from this device yet.',
    },
    {
      key: 'command_communication',
      label: 'Device command channel',
      status:
        recentCommands.some((c) => c.status === 'CONFIRMED')
          ? 'PASSED'
          : recentCommands.some((c) => c.status === 'FAILED')
          ? 'FAILED'
          : 'NOT_TESTED',
      detail:
        recentCommands.some((c) => c.status === 'CONFIRMED')
          ? 'Device acknowledged remote command execution.'
          : recentCommands.some((c) => c.status === 'FAILED')
          ? 'A queued device command failed.'
          : 'No remote commands have been tested yet.',
    },
  ];

  const isFullyVerified = checks.slice(0, 5).every((c) => c.status === 'PASSED');
  if (isFullyVerified && !device.isVerified) {
    await BiometricDevice.updateOne(
      { _id: device._id },
      { $set: { isVerified: true, verifiedAt: new Date() } }
    ).catch(() => {});
  }

  return {
    device: { ...device, effectiveStatus: effectiveDeviceStatus },
    bridge: bridge ? { _id: bridge._id, bridgeName: bridge.bridgeName, localIp: bridge.localIp, bridgePort: bridge.bridgePort, isOnline: bridgeOnline } : null,
    enrollmentsCount,
    isFullyVerified,
    checks,
  };
}

module.exports = {
  getSetupContext,
  recordPendingDeviceObservation,
  listPendingDevices,
  dismissPendingDevice,
  registerDeviceAssisted,
  verifyDeviceSetup,
};
