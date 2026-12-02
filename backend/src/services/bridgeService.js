const crypto = require('crypto');
const mongoose = require('mongoose');
const BridgeRegistration = require('../models/BridgeRegistration');
const BiometricDevice = require('../models/BiometricDevice');
const Branch = require('../models/Branch');
const Tenant = require('../models/Tenant');
const { SUPPORTED_DEVICE_MODELS } = require('./biometricAdapters/deviceCatalog');

const BRIDGE_ONLINE_THRESHOLD_MS = 180 * 1000;

function hashBridgeCredential(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function generateBridgeToken() {
  return `mmb_${crypto.randomBytes(24).toString('hex')}`;
}

function getTenantId(user) {
  return user?.tenantId?._id || user?.tenantId || null;
}

function assertTenantAdmin(adminUser, targetTenantId) {
  const userTenantId = getTenantId(adminUser);
  if (!userTenantId || String(userTenantId) !== String(targetTenantId)) {
    const err = new Error('Forbidden: bridge belongs to a different gym tenant.');
    err.statusCode = 403;
    throw err;
  }
}

async function assertBranchAndDevicesBelongToTenant({ tenantId, branchId, assignedDeviceIds = [] }) {
  if (!branchId || !mongoose.Types.ObjectId.isValid(branchId)) {
    const err = new Error('Valid branchId is required.');
    err.statusCode = 400;
    throw err;
  }
  const branch = await Branch.findById(branchId).lean();
  if (!branch || String(branch.tenantId || '') !== String(tenantId)) {
    const err = new Error('Forbidden: branch does not belong to your gym tenant.');
    err.statusCode = 403;
    throw err;
  }

  const cleanIds = Array.isArray(assignedDeviceIds)
    ? [...new Set(assignedDeviceIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).map(String))]
    : [];

  if (cleanIds.length > 0) {
    const devices = await BiometricDevice.find({
      _id: { $in: cleanIds },
      tenantId,
      branchId,
    })
      .select('_id')
      .lean();
    if (devices.length !== cleanIds.length) {
      const err = new Error('One or more assigned devices do not belong to the selected branch/tenant.');
      err.statusCode = 403;
      throw err;
    }
  }

  return { branch, deviceIds: cleanIds };
}

function formatBridgeForUi(doc, nowMs = Date.now()) {
  const plain = doc.toObject ? doc.toObject() : { ...doc };
  delete plain.credentialHash;
  const lastHbMs = plain.lastHeartbeatAt ? new Date(plain.lastHeartbeatAt).getTime() : 0;
  const connected = plain.status === 'ACTIVE' && Boolean(lastHbMs && nowMs - lastHbMs <= BRIDGE_ONLINE_THRESHOLD_MS);
  return {
    ...plain,
    connected,
    connectionStatus:
      plain.status === 'REVOKED'
        ? 'REVOKED'
        : connected
          ? 'BRIDGE_CONNECTED'
          : 'BRIDGE_OFFLINE',
  };
}

async function registerBridge({ branchId, bridgeName, assignedDeviceIds = [], bridgePort = 8081 }, adminUser) {
  const tenantId = getTenantId(adminUser);
  if (!tenantId) {
    const err = new Error('Tenant context is required to register a bridge.');
    err.statusCode = 400;
    throw err;
  }
  if (!bridgeName || !String(bridgeName).trim()) {
    const err = new Error('Bridge name is required.');
    err.statusCode = 400;
    throw err;
  }

  const { deviceIds } = await assertBranchAndDevicesBelongToTenant({
    tenantId,
    branchId,
    assignedDeviceIds,
  });

  const token = generateBridgeToken();
  const credentialHash = hashBridgeCredential(token);
  const credentialPrefix = token.slice(0, 12);
  const bridgeId = `brg_${crypto.randomBytes(6).toString('hex')}`;

  const bridge = await BridgeRegistration.create({
    tenantId,
    branchId,
    bridgeId,
    bridgeName: String(bridgeName).trim(),
    credentialHash,
    credentialPrefix,
    assignedDeviceIds: deviceIds,
    status: 'ACTIVE',
    bridgePort: Number(bridgePort) || 8081,
    createdBy: adminUser?._id || null,
    auditLogs: [
      {
        action: 'BRIDGE_REGISTERED',
        actorUserId: adminUser?._id || null,
        note: `Bridge "${String(bridgeName).trim()}" registered with ${deviceIds.length} assigned device(s).`,
      },
    ],
  });

  const populated = await BridgeRegistration.findById(bridge._id)
    .populate('branchId', 'name code city')
    .populate('assignedDeviceIds', 'deviceName serialNumber manufacturer model status isActive')
    .lean();

  return {
    bridge: formatBridgeForUi(populated),
    bridgeCredential: token,
  };
}

async function listBridges(tenantId, branchId = null) {
  const filter = { tenantId };
  if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)) {
    filter.branchId = branchId;
  }
  const rows = await BridgeRegistration.find(filter)
    .populate('branchId', 'name code city')
    .populate('assignedDeviceIds', 'deviceName serialNumber manufacturer model status isActive')
    .sort({ createdAt: -1 })
    .lean();

  const nowMs = Date.now();
  return rows.map((row) => formatBridgeForUi(row, nowMs));
}

async function rotateBridgeCredential(id, adminUser) {
  const bridge = await BridgeRegistration.findById(id);
  if (!bridge) {
    const err = new Error('Bridge registration not found.');
    err.statusCode = 404;
    throw err;
  }
  assertTenantAdmin(adminUser, bridge.tenantId);

  if (bridge.status === 'REVOKED') {
    const err = new Error('Cannot rotate credentials for a revoked bridge.');
    err.statusCode = 400;
    throw err;
  }

  const token = generateBridgeToken();
  bridge.credentialHash = hashBridgeCredential(token);
  bridge.credentialPrefix = token.slice(0, 12);
  bridge.rotatedAt = new Date();
  bridge.auditLogs.push({
    action: 'CREDENTIAL_ROTATED',
    actorUserId: adminUser?._id || null,
    note: 'Bridge registration credential rotated.',
  });
  await bridge.save();

  return {
    bridge: formatBridgeForUi(bridge),
    bridgeCredential: token,
  };
}

async function revokeBridge(id, adminUser) {
  const bridge = await BridgeRegistration.findById(id);
  if (!bridge) {
    const err = new Error('Bridge registration not found.');
    err.statusCode = 404;
    throw err;
  }
  assertTenantAdmin(adminUser, bridge.tenantId);

  bridge.status = 'REVOKED';
  bridge.revokedAt = new Date();
  bridge.revokedBy = adminUser?._id || null;
  bridge.auditLogs.push({
    action: 'BRIDGE_REVOKED',
    actorUserId: adminUser?._id || null,
    note: 'Bridge registration revoked by tenant admin.',
  });
  await bridge.save();

  return formatBridgeForUi(bridge);
}

async function reassignBridgeDevices(id, { branchId, assignedDeviceIds = [] }, adminUser) {
  const bridge = await BridgeRegistration.findById(id);
  if (!bridge) {
    const err = new Error('Bridge registration not found.');
    err.statusCode = 404;
    throw err;
  }
  assertTenantAdmin(adminUser, bridge.tenantId);

  const targetBranchId = branchId || bridge.branchId;
  const { deviceIds } = await assertBranchAndDevicesBelongToTenant({
    tenantId: bridge.tenantId,
    branchId: targetBranchId,
    assignedDeviceIds,
  });

  bridge.branchId = targetBranchId;
  bridge.assignedDeviceIds = deviceIds;
  bridge.auditLogs.push({
    action: 'DEVICES_REASSIGNED',
    actorUserId: adminUser?._id || null,
    note: `Assigned ${deviceIds.length} device(s) on branch ${targetBranchId}.`,
  });
  await bridge.save();

  const populated = await BridgeRegistration.findById(bridge._id)
    .populate('branchId', 'name code city')
    .populate('assignedDeviceIds', 'deviceName serialNumber manufacturer model status isActive')
    .lean();

  return formatBridgeForUi(populated);
}

async function generateBridgeInstallerBundle(id, adminUser, backendBaseUrl = '') {
  const bridge = await BridgeRegistration.findById(id)
    .populate('branchId', 'name code')
    .populate('assignedDeviceIds', 'serialNumber localIp deviceName')
    .lean();
  if (!bridge) {
    const err = new Error('Bridge registration not found.');
    err.statusCode = 404;
    throw err;
  }
  assertTenantAdmin(adminUser, bridge.tenantId);

  const serials = (bridge.assignedDeviceIds || [])
    .map((d) => String(d.serialNumber || '').trim().toUpperCase())
    .filter(Boolean)
    .join(',');
  const ips = (bridge.assignedDeviceIds || [])
    .map((d) => String(d.localIp || '').trim())
    .filter(Boolean)
    .join(',');

  const resolvedUrl = backendBaseUrl || bridge.backendUrl || 'https://api.manandmachine.in';
  const envContent = [
    `# Man & Machine ADMS Bridge Configuration (${bridge.bridgeName})`,
    `BRIDGE_ID=${bridge.bridgeId}`,
    `BRIDGE_HOST=0.0.0.0`,
    `BRIDGE_PORT=${bridge.bridgePort || 8081}`,
    `RENDER_BACKEND_URL=${resolvedUrl}`,
    `BRIDGE_SHARED_SECRET=<PASTE_BRIDGE_CREDENTIAL_${bridge.credentialPrefix}_OR_ROTATE>`,
    `ALLOWED_DEVICE_SERIALS=${serials}`,
    `ALLOWED_DEVICE_IPS=${ips}`,
    `SQLITE_DB_PATH=./data/bridge.sqlite`,
    `LOG_DIR=./logs`,
    `HEALTH_BIND_LOCAL_ONLY=true`,
  ].join('\n');

  return {
    bridge: formatBridgeForUi(bridge),
    envFilename: `.env.${bridge.bridgeId}`,
    envContent,
    installerSteps: [
      'Download or copy the ManAndMachine-ADMS-Bridge package to the gym reception Windows PC.',
      'Save the generated .env file into the ManAndMachine-ADMS-Bridge folder and paste your one-time bridge credential into BRIDGE_SHARED_SECRET.',
      'Right-click Install-ManAndMachineBridge.bat and choose "Run as Administrator".',
      'The installer initializes SQLite, configures Windows Firewall for LAN traffic, and registers the auto-start Windows Service.',
      'Open http://localhost:8081/bridge/health or check the Bridge Manager tab to verify BRIDGE_CONNECTED status.',
    ],
  };
}

async function resolveBridgeByCredential(token) {
  if (!token) return null;
  const hash = hashBridgeCredential(token);
  const bridge = await BridgeRegistration.findOne({
    credentialHash: hash,
    status: 'ACTIVE',
  }).lean();
  if (!bridge) return null;

  const tenant = await Tenant.findById(bridge.tenantId).select('status').lean();
  if (!tenant || tenant.status !== 'ACTIVE') return null;

  return bridge;
}

async function recordRegisteredBridgeHeartbeat(bridgeId, payload = {}) {
  if (!bridgeId || mongoose.connection.readyState !== 1) return null;
  const update = {
    lastHeartbeatAt: new Date(),
    ...(payload.softwareVersion ? { softwareVersion: String(payload.softwareVersion).trim() } : {}),
    ...(payload.hostName ? { hostName: String(payload.hostName).trim() } : {}),
    ...(payload.bridgeHost ? { localIp: String(payload.bridgeHost).trim() } : {}),
    ...(payload.backendUrl ? { backendUrl: String(payload.backendUrl).trim() } : {}),
    ...(Number.isFinite(Number(payload.bridgePort)) ? { bridgePort: Number(payload.bridgePort) } : {}),
    queuePending: Math.max(0, Number(payload.queuePending) || 0),
    queueFailed: Math.max(0, Number(payload.queueFailed) || 0),
    lastError: String(payload.lastError || '').trim(),
  };

  if (update.queuePending === 0 && !update.lastError) {
    update.lastSyncAt = new Date();
  }

  return BridgeRegistration.findByIdAndUpdate(
    bridgeId,
    { $set: update },
    { returnDocument: 'after' }
  ).lean();
}

async function getPlatformFleetOverview() {
  const [deviceAgg, bridgeAgg, tenants] = await Promise.all([
    BiometricDevice.aggregate([
      {
        $group: {
          _id: '$tenantId',
          totalDevices: { $sum: 1 },
          activeDevices: { $sum: { $cond: ['$isActive', 1, 0] } },
          onlineDevices: { $sum: { $cond: [{ $eq: ['$status', 'ONLINE'] }, 1, 0] } },
        },
      },
    ]),
    BridgeRegistration.aggregate([
      {
        $group: {
          _id: '$tenantId',
          totalBridges: { $sum: 1 },
          activeBridges: { $sum: { $cond: [{ $eq: ['$status', 'ACTIVE'] }, 1, 0] } },
        },
      },
    ]),
    Tenant.find({}).select('name slug status').lean(),
  ]);

  const tenantMap = new Map(tenants.map((t) => [String(t._id), t]));
  const bridgeMap = new Map(bridgeAgg.map((b) => [String(b._id), b]));

  const tenantSummaries = deviceAgg.map((d) => {
    const key = String(d._id || '');
    const t = tenantMap.get(key);
    const b = bridgeMap.get(key);
    return {
      tenantId: key || null,
      tenantName: t?.name || 'Legacy / Unassigned',
      tenantSlug: t?.slug || '',
      tenantStatus: t?.status || 'UNKNOWN',
      totalDevices: d.totalDevices,
      activeDevices: d.activeDevices,
      onlineDevices: d.onlineDevices,
      totalBridges: b?.totalBridges || 0,
      activeBridges: b?.activeBridges || 0,
    };
  });

  return {
    supportedModels: SUPPORTED_DEVICE_MODELS,
    tenantSummaries,
    totals: {
      tenantsWithDevices: tenantSummaries.length,
      totalDevices: tenantSummaries.reduce((sum, t) => sum + t.totalDevices, 0),
      onlineDevices: tenantSummaries.reduce((sum, t) => sum + t.onlineDevices, 0),
      activeBridges: tenantSummaries.reduce((sum, t) => sum + t.activeBridges, 0),
    },
  };
}

module.exports = {
  hashBridgeCredential,
  registerBridge,
  listBridges,
  rotateBridgeCredential,
  revokeBridge,
  reassignBridgeDevices,
  generateBridgeInstallerBundle,
  resolveBridgeByCredential,
  recordRegisteredBridgeHeartbeat,
  getPlatformFleetOverview,
};
