const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const BridgeRegistration = require('../models/BridgeRegistration');
const BridgePairingCode = require('../models/BridgePairingCode');
const BiometricDevice = require('../models/BiometricDevice');
const Branch = require('../models/Branch');
const Tenant = require('../models/Tenant');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const { SUPPORTED_DEVICE_MODELS } = require('./biometricAdapters/deviceCatalog');
const entitlementService = require('./saasUsageEntitlementService');

const BRIDGE_ONLINE_THRESHOLD_MS = 180 * 1000;
const PAIRING_CODE_TTL_MS = 10 * 60 * 1000;
const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CURRENT_CONNECT_VERSION = '2.0.2';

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
    ...(payload.installerVersion ? { installerVersion: String(payload.installerVersion).trim() } : {}),
    ...(payload.installationId ? { installationId: String(payload.installationId).trim() } : {}),
    ...(payload.osInfo ? { osInfo: String(payload.osInfo).trim() } : {}),
    ...(payload.hostName ? { hostName: String(payload.hostName).trim() } : {}),
    ...(payload.bridgeHost ? { localIp: String(payload.bridgeHost).trim() } : {}),
    ...(payload.backendUrl ? { backendUrl: String(payload.backendUrl).trim() } : {}),
    ...(Number.isFinite(Number(payload.bridgePort)) ? { bridgePort: Number(payload.bridgePort) } : {}),
    ...(Array.isArray(payload.capabilities) && payload.capabilities.length > 0
      ? { capabilities: payload.capabilities.map((c) => String(c).trim()).filter(Boolean) }
      : {}),
    ...(Number.isFinite(Number(payload.todaySyncedCount))
      ? { todaySyncedCount: Math.max(0, Number(payload.todaySyncedCount)) }
      : {}),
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

function normalizePairingCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function generateRawPairingCode() {
  const bytes = crypto.randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i += 1) {
    chars += PAIRING_ALPHABET[bytes[i] % PAIRING_ALPHABET.length];
  }
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

async function createPairingCode({ branchId, label = '', replaceBridgeId = null } = {}, adminUser) {
  const tenantId = getTenantId(adminUser);
  if (!tenantId) {
    const err = new Error('Tenant context is required to generate a pairing code.');
    err.statusCode = 400;
    throw err;
  }

  let resolvedBranchId = branchId;
  let assignedDeviceIds = [];
  let resolvedReplaceBridgeId = null;

  if (replaceBridgeId) {
    if (!mongoose.Types.ObjectId.isValid(replaceBridgeId)) {
      const err = new Error('Invalid replaceBridgeId.');
      err.statusCode = 400;
      throw err;
    }
    const existingBridge = await BridgeRegistration.findById(replaceBridgeId).lean();
    if (!existingBridge) {
      const err = new Error('Bridge to replace was not found.');
      err.statusCode = 404;
      throw err;
    }
    assertTenantAdmin(adminUser, existingBridge.tenantId);
    resolvedBranchId = existingBridge.branchId;
    assignedDeviceIds = existingBridge.assignedDeviceIds || [];
    resolvedReplaceBridgeId = existingBridge._id;
  }

  await assertBranchAndDevicesBelongToTenant({
    tenantId,
    branchId: resolvedBranchId,
    assignedDeviceIds,
  });

  const formattedCode = generateRawPairingCode();
  const normalized = normalizePairingCode(formattedCode);
  const codeHash = hashBridgeCredential(normalized);
  const codeHint = `XXXX-${formattedCode.slice(-4)}`;
  const expiresAt = new Date(Date.now() + PAIRING_CODE_TTL_MS);

  const doc = await BridgePairingCode.create({
    tenantId,
    branchId: resolvedBranchId,
    codeHash,
    codeHint,
    pairingCode: formattedCode,
    status: 'PENDING',
    expiresAt,
    replaceBridgeId: resolvedReplaceBridgeId,
    assignedDeviceIds,
    label: String(label || '').trim().slice(0, 80),
    createdBy: adminUser?._id || null,
  });

  await PlatformAuditLog.create({
    actorUserId: adminUser?._id || null,
    actorRole: adminUser?.role || 'GYM_ADMIN',
    action: resolvedReplaceBridgeId ? 'BRIDGE_REPLACEMENT_CODE_CREATED' : 'BRIDGE_PAIRING_CODE_CREATED',
    targetEntity: 'BridgePairingCode',
    targetId: String(doc._id),
    tenantId,
    newState: { branchId: String(resolvedBranchId), codeHint, expiresAt },
    reason: resolvedReplaceBridgeId ? 'Computer replacement pairing code generated' : 'New bridge pairing code generated',
  }).catch(() => {});

  const populated = await BridgePairingCode.findById(doc._id)
    .populate('branchId', 'name code city')
    .lean();

  return {
    pairingCode: formattedCode,
    pairingRecord: populated,
    expiresInSeconds: Math.floor(PAIRING_CODE_TTL_MS / 1000),
  };
}

async function listPairingCodes(tenantId, branchId = null) {
  const now = new Date();
  await BridgePairingCode.updateMany(
    { tenantId, status: 'PENDING', expiresAt: { $lte: now } },
    { $set: { status: 'EXPIRED', pairingCode: '' } }
  );

  const filter = { tenantId, status: { $in: ['PENDING', 'CONSUMED'] } };
  if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)) {
    filter.branchId = branchId;
  }

  return BridgePairingCode.find(filter)
    .populate('branchId', 'name code city')
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();
}

async function cancelPairingCode(id, adminUser) {
  const doc = await BridgePairingCode.findById(id);
  if (!doc) {
    const err = new Error('Pairing code not found.');
    err.statusCode = 404;
    throw err;
  }
  assertTenantAdmin(adminUser, doc.tenantId);

  if (doc.status !== 'PENDING') {
    const err = new Error(`Cannot cancel pairing code with status ${doc.status}.`);
    err.statusCode = 400;
    throw err;
  }

  doc.status = 'CANCELLED';
  doc.pairingCode = '';
  doc.cancelledBy = adminUser?._id || null;
  doc.cancelledAt = new Date();
  await doc.save();

  await PlatformAuditLog.create({
    actorUserId: adminUser?._id || null,
    actorRole: adminUser?.role || 'GYM_ADMIN',
    action: 'BRIDGE_PAIRING_CODE_CANCELLED',
    targetEntity: 'BridgePairingCode',
    targetId: String(doc._id),
    tenantId: doc.tenantId,
    reason: 'Pairing code cancelled by gym administrator',
  }).catch(() => {});

  return doc.toObject();
}

async function redeemPairingCode({
  pairingCode,
  hostName = '',
  osInfo = '',
  installationId = '',
  softwareVersion = CURRENT_CONNECT_VERSION,
  installerVersion = CURRENT_CONNECT_VERSION,
  localIp = '',
  bridgePort = 8081,
  computerName = '',
} = {}) {
  const normalized = normalizePairingCode(pairingCode);
  if (!normalized || normalized.length < 8) {
    const err = new Error('Invalid pairing code format. Expected an 8-character code.');
    err.statusCode = 400;
    throw err;
  }

  const codeHash = hashBridgeCredential(normalized);
  const now = new Date();

  // Atomic single-use consumption prevents concurrent redemption of the same code
  const pairing = await BridgePairingCode.findOneAndUpdate(
    {
      codeHash,
      status: 'PENDING',
      expiresAt: { $gt: now },
      $expr: { $lt: ['$attempts', '$maxAttempts'] },
    },
    {
      $set: { status: 'CONSUMED', usedAt: now, pairingCode: '' },
      $inc: { attempts: 1 },
    },
    { returnDocument: 'before' }
  ).lean();

  if (!pairing) {
    const err = new Error('Invalid, expired, or already used pairing code.');
    err.statusCode = 401;
    throw err;
  }

  const [tenant, branch, entitlements] = await Promise.all([
    Tenant.findById(pairing.tenantId).select('name slug status').lean(),
    Branch.findById(pairing.branchId).select('name code city isActive tenantId').lean(),
    entitlementService.getTenantEntitlements(pairing.tenantId),
  ]);

  if (!tenant || tenant.status !== 'ACTIVE') {
    const err = new Error('Gym account is not active.');
    err.statusCode = 403;
    throw err;
  }
  if (!branch || !branch.isActive || String(branch.tenantId) !== String(tenant._id)) {
    const err = new Error('Target branch is unavailable.');
    err.statusCode = 403;
    throw err;
  }
  if (!entitlements.isEntitled || !entitlements.features.includes('BIOMETRIC_INTEGRATION')) {
    const err = new Error('Gym subscription does not include Biometric Integration.');
    err.statusCode = 403;
    throw err;
  }

  const token = generateBridgeToken();
  const credentialHash = hashBridgeCredential(token);
  const credentialPrefix = token.slice(0, 12);
  const bridgeId = `brg_${crypto.randomBytes(6).toString('hex')}`;
  const displayName =
    String(computerName || pairing.label || hostName || '').trim() ||
    `${branch.name} Reception PC`;

  const bridge = await BridgeRegistration.create({
    tenantId: tenant._id,
    branchId: branch._id,
    bridgeId,
    bridgeName: displayName.slice(0, 80),
    credentialHash,
    credentialPrefix,
    assignedDeviceIds: pairing.assignedDeviceIds || [],
    status: 'ACTIVE',
    softwareVersion: String(softwareVersion || CURRENT_CONNECT_VERSION).trim(),
    installerVersion: String(installerVersion || CURRENT_CONNECT_VERSION).trim(),
    installationId: String(installationId || '').trim(),
    osInfo: String(osInfo || '').trim(),
    hostName: String(hostName || '').trim(),
    localIp: String(localIp || '').trim(),
    bridgePort: Number(bridgePort) || 8081,
    pairingMethod: pairing.replaceBridgeId ? 'REPLACEMENT' : 'PAIRING_CODE',
    replacesBridgeId: pairing.replaceBridgeId || null,
    installedAt: now,
    lastHeartbeatAt: now,
    createdBy: pairing.createdBy || null,
    auditLogs: [
      {
        action: pairing.replaceBridgeId ? 'BRIDGE_PAIRED_REPLACEMENT' : 'BRIDGE_PAIRED',
        actorUserId: pairing.createdBy || null,
        note: `GymOS Connect paired on "${displayName}" (${osInfo || 'Windows'}).`,
      },
    ],
  });

  await BridgePairingCode.updateOne(
    { _id: pairing._id },
    { $set: { consumedByBridgeId: bridge._id } }
  );

  const assignedDevices = await BiometricDevice.find({
    tenantId: tenant._id,
    branchId: branch._id,
    isActive: true,
  })
    .select('_id deviceName serialNumber manufacturer model devicePurpose localIp status lastHeartbeatAt')
    .lean();

  await PlatformAuditLog.create({
    actorUserId: pairing.createdBy || null,
    actorRole: 'BRIDGE_PAIRING',
    action: 'BRIDGE_PAIRED',
    targetEntity: 'BridgeRegistration',
    targetId: String(bridge._id),
    tenantId: tenant._id,
    newState: {
      bridgeId,
      branchId: String(branch._id),
      pairingMethod: bridge.pairingMethod,
      replacesBridgeId: pairing.replaceBridgeId ? String(pairing.replaceBridgeId) : null,
    },
    reason: 'GymOS Connect desktop bridge paired via single-use pairing code',
  }).catch(() => {});

  return {
    bridge: formatBridgeForUi(bridge),
    bridgeId,
    bridgeCredential: token,
    tenant: {
      id: String(tenant._id),
      name: tenant.name,
      slug: tenant.slug,
    },
    branch: {
      id: String(branch._id),
      name: branch.name,
      code: branch.code || '',
      city: branch.city || '',
    },
    replacesBridgeId: pairing.replaceBridgeId ? String(pairing.replaceBridgeId) : null,
    assignedDevices,
    supportedCapabilities: bridge.capabilities,
  };
}

async function completeBridgeReplacement(newBridge, { revokeOldBridge = true } = {}) {
  if (!newBridge?.replacesBridgeId) {
    return { migrated: false, message: 'No replacement source bridge linked to this installation.' };
  }

  const oldBridge = await BridgeRegistration.findById(newBridge.replacesBridgeId);
  if (!oldBridge || String(oldBridge.tenantId) !== String(newBridge.tenantId)) {
    const err = new Error('Source bridge for replacement was not found.');
    err.statusCode = 404;
    throw err;
  }

  const mergedDeviceIds = Array.from(
    new Set([
      ...(newBridge.assignedDeviceIds || []).map(String),
      ...(oldBridge.assignedDeviceIds || []).map(String),
    ])
  );

  await BridgeRegistration.updateOne(
    { _id: newBridge._id },
    {
      $set: { assignedDeviceIds: mergedDeviceIds },
      $push: {
        auditLogs: {
          action: 'REPLACEMENT_MIGRATION_COMPLETED',
          note: `Inherited ${mergedDeviceIds.length} device(s) from bridge ${oldBridge.bridgeId}.`,
        },
      },
    }
  );

  if (revokeOldBridge && oldBridge.status !== 'REVOKED') {
    oldBridge.status = 'REVOKED';
    oldBridge.revokedAt = new Date();
    oldBridge.replacedByBridgeId = newBridge._id;
    oldBridge.auditLogs.push({
      action: 'BRIDGE_REVOKED_BY_REPLACEMENT',
      note: `Replaced by new bridge ${newBridge.bridgeId}.`,
    });
    await oldBridge.save();
  }

  await PlatformAuditLog.create({
    actorRole: 'BRIDGE_REPLACEMENT',
    action: 'BRIDGE_REPLACED',
    targetEntity: 'BridgeRegistration',
    targetId: String(newBridge._id),
    tenantId: newBridge.tenantId,
    previousState: { oldBridgeId: oldBridge.bridgeId },
    newState: { newBridgeId: newBridge.bridgeId, revokedOld: Boolean(revokeOldBridge) },
    reason: 'Completed guided computer replacement for GymOS Connect',
  }).catch(() => {});

  return {
    migrated: true,
    oldBridgeId: oldBridge.bridgeId,
    oldBridgeRevoked: Boolean(revokeOldBridge),
    assignedDeviceCount: mergedDeviceIds.length,
  };
}

function getReleaseMetadata() {
  const installerPath = path.resolve(__dirname, '../../../gymos-connect/dist/GymOS-Connect-Setup.exe');
  const altInstallerPath = path.resolve(__dirname, '../../../releases/GymOS-Connect-Setup.exe');
  const existingPath = fs.existsSync(installerPath)
    ? installerPath
    : fs.existsSync(altInstallerPath)
      ? altInstallerPath
      : null;

  const manualPdfPath = path.resolve(__dirname, '../../../GymOS-Connect-User-Manual.pdf');
  const quickStartPdfPath = path.resolve(__dirname, '../../../GymOS-Connect-Quick-Start.pdf');
  const defaultReleaseUrl =
    'https://github.com/mnataraj2006/Man-and-Machine/releases/download/gymos-connect-v2.0.2/GymOS-Connect-Setup.exe';
  const externalDownloadUrl =
    String(process.env.GYMOS_CONNECT_DOWNLOAD_URL || '').trim() || (!existingPath ? defaultReleaseUrl : '');

  let sizeBytes = Number(process.env.GYMOS_CONNECT_INSTALLER_SIZE_BYTES || 0) || (!existingPath ? 127407931 : 0);
  let sha256 =
    String(process.env.GYMOS_CONNECT_INSTALLER_SHA256 || '').trim() ||
    (!existingPath ? 'dae7d49e422ac1e62a9b3f5b8c606c68429357afaf6119ea0210f09b94bd030a' : null);
  if (existingPath) {
    const stat = fs.statSync(existingPath);
    sizeBytes = stat.size;
    sha256 = crypto.createHash('sha256').update(fs.readFileSync(existingPath)).digest('hex');
  }

  const signed = process.env.GYMOS_CONNECT_CODE_SIGNED === 'true';
  const installerAvailable = Boolean(existingPath || externalDownloadUrl);

  return {
    productName: 'GymOS Connect',
    version: process.env.GYMOS_CONNECT_LATEST_VERSION || CURRENT_CONNECT_VERSION,
    bridgeEngineVersion: CURRENT_CONNECT_VERSION,
    installerVersion: process.env.GYMOS_CONNECT_LATEST_VERSION || CURRENT_CONNECT_VERSION,
    releaseDate: process.env.GYMOS_CONNECT_RELEASE_DATE || '2026-12-07',
    releaseChannel: signed ? 'PRODUCTION_SIGNED' : 'INTERNAL_TESTING_UNSIGNED',
    supportedOs: 'Windows 10 / Windows 11 (64-bit x64)',
    installerFileName: 'GymOS-Connect-Setup.exe',
    installerAvailable,
    installerPath: existingPath,
    externalDownloadUrl: externalDownloadUrl || null,
    manualPdfPath: fs.existsSync(manualPdfPath) ? manualPdfPath : null,
    quickStartPdfPath: fs.existsSync(quickStartPdfPath) ? quickStartPdfPath : null,
    manualAvailable: fs.existsSync(manualPdfPath),
    quickStartAvailable: fs.existsSync(quickStartPdfPath),
    sizeBytes,
    sha256,
    signed,
    autoUpdateEnabled: signed,
    releaseNotes: [
      'Fixed Windows background service (GymOSConnectBridge) Error 1064 startup failure caused by relative WinSW executable/asar path mismatch.',
      'Installer now verifies GymOSConnectBridge reaches RUNNING state and disables legacy ManAndMachineADMSBridge port 8081 conflicts.',
      'Added persistent startup error logging and distinct UI status for Pairing, Background Service, Cloud Connectivity, and Heartbeat.',
      'Preserves existing pairing, DPAPI credentials, and SQLite offline attendance queues during upgrades.',
    ],
    prerequisites: [
      'Windows 10 or Windows 11 (64-bit)',
      'Administrator privileges during installation (for Windows Service & Firewall setup)',
      'Local LAN connection to your biometric terminal(s)',
      'Active GymOS Biometric Integration subscription',
    ],
  };
}

async function getPlatformFleetOverview(filters = {}) {
  const nowMs = Date.now();
  const PendingBiometricDevice = require('../models/PendingBiometricDevice');
  const [deviceAgg, allBridges, tenants, pendingSetups] = await Promise.all([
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
    BridgeRegistration.find({})
      .populate('tenantId', 'name slug status')
      .populate('branchId', 'name code city')
      .populate('assignedDeviceIds', 'deviceName serialNumber manufacturer model devicePurpose status firmwareVersion isVerified hardwareRelayVerified lastSeenAt')
      .sort({ createdAt: -1 })
      .lean(),
    Tenant.find({}).select('name slug status').lean(),
    PendingBiometricDevice.find({ status: 'PENDING_APPROVAL', expiresAt: { $gt: new Date() } })
      .populate('tenantId', 'name slug')
      .populate('branchId', 'name city')
      .populate('bridgeId', 'bridgeName hostName')
      .select('tenantId branchId bridgeId serialNumber manufacturer model firmwareVersion localIp lastSeenAt observationCount')
      .sort({ lastSeenAt: -1 })
      .limit(50)
      .lean(),
  ]);

  const tenantMap = new Map(tenants.map((t) => [String(t._id), t]));
  const bridgeAggByTenant = new Map();
  const formattedBridges = allBridges.map((b) => {
    const formatted = formatBridgeForUi(b, nowMs);
    const tid = String(b.tenantId?._id || b.tenantId || '');
    if (tid) {
      const prev = bridgeAggByTenant.get(tid) || { totalBridges: 0, activeBridges: 0 };
      prev.totalBridges += 1;
      if (b.status === 'ACTIVE') prev.activeBridges += 1;
      bridgeAggByTenant.set(tid, prev);
    }
    return {
      ...formatted,
      isOutdated: Boolean(formatted.softwareVersion && formatted.softwareVersion !== CURRENT_CONNECT_VERSION),
    };
  });

  const filteredBridges = formattedBridges.filter((b) => {
    if (filters.tenantId && String(b.tenantId?._id || b.tenantId || '') !== String(filters.tenantId)) return false;
    if (filters.branchId && String(b.branchId?._id || b.branchId || '') !== String(filters.branchId)) return false;
    if (filters.status) {
      const s = String(filters.status).toUpperCase();
      if (s === 'ONLINE' && !b.connected) return false;
      if (s === 'OFFLINE' && (b.connected || b.status === 'REVOKED')) return false;
      if (s === 'REVOKED' && b.status !== 'REVOKED') return false;
    }
    if (filters.version && String(b.softwareVersion || '') !== String(filters.version)) return false;
    if (filters.search) {
      const q = String(filters.search).toLowerCase();
      const hay = `${b.bridgeName} ${b.bridgeId} ${b.hostName} ${b.tenantId?.name || ''} ${b.branchId?.name || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const tenantSummaries = deviceAgg.map((d) => {
    const key = String(d._id || '');
    const t = tenantMap.get(key);
    const b = bridgeAggByTenant.get(key);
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
    bridges: filteredBridges,
    pendingSetups,
    bridgeTotals: {
      totalBridges: formattedBridges.length,
      onlineBridges: formattedBridges.filter((b) => b.connected).length,
      offlineBridges: formattedBridges.filter((b) => b.status === 'ACTIVE' && !b.connected).length,
      revokedBridges: formattedBridges.filter((b) => b.status === 'REVOKED').length,
      outdatedBridges: formattedBridges.filter((b) => b.isOutdated && b.status === 'ACTIVE').length,
      totalPendingEvents: formattedBridges.reduce((s, b) => s + (b.queuePending || 0), 0),
      totalFailedEvents: formattedBridges.reduce((s, b) => s + (b.queueFailed || 0), 0),
      pendingDeviceSetups: pendingSetups.length,
    },
    totals: {
      tenantsWithDevices: tenantSummaries.length,
      totalDevices: tenantSummaries.reduce((sum, t) => sum + t.totalDevices, 0),
      onlineDevices: tenantSummaries.reduce((sum, t) => sum + t.onlineDevices, 0),
      activeBridges: formattedBridges.filter((b) => b.status === 'ACTIVE').length,
      pendingDeviceSetups: pendingSetups.length,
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
  createPairingCode,
  listPairingCodes,
  cancelPairingCode,
  redeemPairingCode,
  completeBridgeReplacement,
  getReleaseMetadata,
  normalizePairingCode,
};
