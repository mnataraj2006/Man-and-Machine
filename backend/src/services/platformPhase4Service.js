const BiometricDevice = require('../models/BiometricDevice');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BridgeRegistration = require('../models/BridgeRegistration');
const MigrationSession = require('../models/MigrationSession');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const Membership = require('../models/Membership');
const Attendance = require('../models/Attendance');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const TenantExportJob = require('../models/TenantExportJob');
const CustomerOffboarding = require('../models/CustomerOffboarding');
const Tenant = require('../models/Tenant');
const { recordDurablePlatformAudit } = require('./durablePlatformAuditService');

const CONNECT_GOVERNANCE = {
  latestStableVersion: '2.1.0',
  recommendedVersion: '2.1.0',
  minimumSupportedVersion: '2.0.0',
  releaseDate: '2026-12-01',
  releaseNotes: 'Improved offline SQLite retry queue and alphanumeric PIN compatibility for eSSL X2008.',
};

const BRIDGE_HEARTBEAT_ONLINE_MS = 5 * 60 * 1000;
const DEVICE_HEARTBEAT_ONLINE_MS = 5 * 60 * 1000;
const DEVICE_HEARTBEAT_DEGRADED_MS = 30 * 60 * 1000;

function compareSemver(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
  }
  return 0;
}

function classifyDeviceConnectivity(device, now = Date.now()) {
  if (!device) return 'UNKNOWN';
  if (device.status === 'DISABLED' || device.isActive === false) return 'DISABLED';
  const lastSeen = device.lastDeviceHeartbeatAt || device.lastHeartbeatAt || device.lastSeenAt || device.lastSyncAt || null;
  if (!lastSeen) return 'NEVER_CONNECTED';
  const ageMs = Math.max(0, now - new Date(lastSeen).getTime());
  if (ageMs <= DEVICE_HEARTBEAT_ONLINE_MS) return 'ONLINE';
  if (ageMs <= DEVICE_HEARTBEAT_DEGRADED_MS) return 'DEGRADED';
  return 'OFFLINE';
}

function classifyBridgeStatus(bridge, now = Date.now()) {
  if (!bridge) return 'UNREGISTERED';
  if (bridge.status === 'REVOKED') return 'REVOKED';
  const lastSeen = bridge.lastHeartbeatAt || bridge.lastSeenAt || null;
  if (!lastSeen) return 'OFFLINE';
  const ageMs = Math.max(0, now - new Date(lastSeen).getTime());
  const conn = ageMs <= BRIDGE_HEARTBEAT_ONLINE_MS ? 'ONLINE' : 'OFFLINE';
  const ver = String(bridge.softwareVersion || '').trim();
  if (!ver) return 'VERSION_UNKNOWN';
  if (compareSemver(ver, CONNECT_GOVERNANCE.minimumSupportedVersion) < 0) return 'UNSUPPORTED_VERSION';
  if (conn === 'ONLINE' && compareSemver(ver, CONNECT_GOVERNANCE.recommendedVersion) < 0) return 'UPDATE_AVAILABLE';
  return conn;
}

// ============================================================================
// 4A — CENTRALIZED BIOMETRIC FLEET OVERVIEW
// ============================================================================
async function getFleetOverview() {
  const now = Date.now();
  const [devices, bridges, pendingCmds, failedCmds, pendingEnrollments] = await Promise.all([
    BiometricDevice.find({ status: { $nin: ['DELETED', 'ARCHIVED'] }, isDeleted: { $ne: true } })
      .populate('tenantId', 'name slug')
      .populate('branchId', 'name code')
      .select('deviceName serialNumber manufacturer model communicationProtocol connectionType tenantId branchId bridgeId status isActive lastDeviceHeartbeatAt lastSeenAt lastSyncAt firmwareVersion createdAt')
      .lean(),
    BridgeRegistration.find({}).select('tenantId branchId bridgeId bridgeName softwareVersion status lastHeartbeatAt lastSeenAt').lean(),
    BiometricDeviceCommand.countDocuments({ status: { $in: ['PENDING', 'QUEUED'] } }),
    BiometricDeviceCommand.countDocuments({ status: 'FAILED' }),
    BiometricEnrollment.countDocuments({ status: { $in: ['PENDING', 'QUEUED', 'SYNC_PENDING'] } }).catch(() => 0),
  ]);

  const counts = {
    totalDevices: devices.length,
    online: 0,
    offline: 0,
    degraded: 0,
    disabled: 0,
    neverConnected: 0,
    unknown: 0,
    totalBridges: bridges.length,
    onlineBridges: 0,
    outdatedBridges: 0,
    revokedBridges: 0,
    pendingCommands: pendingCmds,
    failedCommands: failedCmds,
    pendingEnrollments,
  };

  for (const d of devices) {
    const state = classifyDeviceConnectivity(d, now);
    if (state === 'ONLINE') counts.online += 1;
    else if (state === 'OFFLINE') counts.offline += 1;
    else if (state === 'DEGRADED') counts.degraded += 1;
    else if (state === 'DISABLED') counts.disabled += 1;
    else if (state === 'NEVER_CONNECTED') counts.neverConnected += 1;
    else counts.unknown += 1;
  }

  for (const b of bridges) {
    const st = classifyBridgeStatus(b, now);
    if (st === 'REVOKED') counts.revokedBridges += 1;
    else if (st === 'ONLINE') counts.onlineBridges += 1;
    else if (st === 'UPDATE_AVAILABLE' || st === 'UNSUPPORTED_VERSION') {
      counts.outdatedBridges += 1;
      const lastSeen = b.lastHeartbeatAt || b.lastSeenAt;
      if (lastSeen && now - new Date(lastSeen).getTime() <= BRIDGE_HEARTBEAT_ONLINE_MS) {
        counts.onlineBridges += 1;
      }
    }
  }

  return {
    checkedAt: new Date(now).toISOString(),
    physicalHardwareAcceptance: 'PHYSICAL_ACCEPTANCE_REQUIRED',
    counts,
    connectGovernance: CONNECT_GOVERNANCE,
  };
}

// ============================================================================
// 4B — GYM OS CONNECT FLEET & BRIDGE ASSOCIATION GOVERNANCE (PO-50)
// ============================================================================
async function getConnectFleetOverview() {
  const now = Date.now();
  const [bridges, devices] = await Promise.all([
    BridgeRegistration.find({})
      .populate('tenantId', 'name slug')
      .populate('branchId', 'name code')
      .select('-credentialHash')
      .sort({ updatedAt: -1 })
      .limit(200)
      .lean(),
    BiometricDevice.find({ status: { $nin: ['DELETED', 'ARCHIVED'] }, isDeleted: { $ne: true } })
      .select('tenantId branchId bridgeId deviceName serialNumber status')
      .lean(),
  ]);

  const bridgeMap = new Map(bridges.map((b) => [String(b._id), b]));
  const devicesByBridge = new Map();
  const associationIssues = [];

  for (const d of devices) {
    if (!d.bridgeId) continue;
    const bid = String(d.bridgeId);
    if (!devicesByBridge.has(bid)) devicesByBridge.set(bid, []);
    devicesByBridge.get(bid).push(d);

    const b = bridgeMap.get(bid);
    if (!b) {
      associationIssues.push({
        type: 'NONEXISTENT_BRIDGE',
        severity: 'HIGH',
        deviceId: String(d._id),
        deviceName: d.deviceName,
        tenantId: d.tenantId ? String(d.tenantId) : null,
        detail: 'Device references a bridge registration that does not exist.',
      });
    } else if (b.status === 'REVOKED') {
      associationIssues.push({
        type: 'REVOKED_BRIDGE',
        severity: 'HIGH',
        deviceId: String(d._id),
        deviceName: d.deviceName,
        bridgeId: b.bridgeId,
        tenantId: d.tenantId ? String(d.tenantId) : null,
        detail: 'Device is assigned to a revoked GymOS Connect bridge.',
      });
    } else if (String(b.tenantId?._id || b.tenantId) !== String(d.tenantId)) {
      associationIssues.push({
        type: 'CROSS_TENANT_BRIDGE',
        severity: 'CRITICAL',
        deviceId: String(d._id),
        deviceName: d.deviceName,
        bridgeId: b.bridgeId,
        tenantId: d.tenantId ? String(d.tenantId) : null,
        detail: 'Device is associated with a bridge belonging to another tenant.',
      });
    }
  }

  const versionDistribution = {};
  const installations = bridges.map((b) => {
    const ver = b.softwareVersion || 'UNKNOWN';
    versionDistribution[ver] = (versionDistribution[ver] || 0) + 1;
    return {
      _id: b._id,
      bridgeId: b.bridgeId,
      bridgeName: b.bridgeName,
      tenantName: b.tenantId?.name || 'Gym',
      tenantId: b.tenantId?._id || b.tenantId,
      branchName: b.branchId?.name || 'Branch',
      softwareVersion: b.softwareVersion || '',
      osInfo: b.osInfo || '',
      status: b.status,
      compatibilityStatus: classifyBridgeStatus(b, now),
      assignedDeviceCount: (devicesByBridge.get(String(b._id)) || []).length,
      lastHeartbeatAt: b.lastHeartbeatAt || b.lastSeenAt || null,
      capabilities: b.capabilities || [],
    };
  });

  return {
    checkedAt: new Date(now).toISOString(),
    governance: CONNECT_GOVERNANCE,
    versionDistribution,
    installations,
    associationIssues,
  };
}

// ============================================================================
// 4C — ENROLLMENT RECONCILIATION (PRIVACY-PRESERVING, NO TEMPLATE EXPOSURE)
// ============================================================================
async function getEnrollmentReconciliation({ tenantId = null } = {}) {
  const filter = tenantId ? { tenantId } : {};
  const enrollments = await BiometricEnrollment.find(filter)
    .select('tenantId branchId assignedDeviceId subjectType biometricUserId enrollmentOrigin existingEnrollmentVerificationStatus status updatedAt')
    .limit(500)
    .lean();

  const seenPins = new Map();
  const duplicates = [];
  const unverifiedCount = enrollments.filter(
    (e) => e.existingEnrollmentVerificationStatus === 'DETECTED_UNVERIFIED' || e.existingEnrollmentVerificationStatus === 'AWAITING_VERIFICATION_SCAN'
  ).length;

  for (const e of enrollments) {
    const pin = String(e.biometricUserId || '').trim();
    if (!pin) continue;
    const key = `${String(e.tenantId)}:${String(e.assignedDeviceId || 'NO_DEV')}:${pin}`;
    if (seenPins.has(key)) {
      duplicates.push({
        tenantId: String(e.tenantId),
        deviceId: e.assignedDeviceId ? String(e.assignedDeviceId) : null,
        biometricUserId: pin,
        type: 'PIN_CONFLICT',
        severity: 'HIGH',
        note: 'Duplicate biometric PIN detected on same tenant/device. Original PIN preserved for manual review.',
      });
    } else {
      seenPins.set(key, String(e._id));
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    readOnly: true,
    rawTemplatesExposed: false,
    totalEnrollmentsScanned: enrollments.length,
    unverifiedExistingCount: unverifiedCount,
    pinConflictCount: duplicates.length,
    discrepancies: duplicates,
  };
}

// ============================================================================
// 4D — CENTRALIZED MIGRATION GOVERNANCE & TENANT DATA/STORAGE (PO-14)
// ============================================================================
async function listPlatformMigrations({ tenantId = null, status = null, page = 1, limit = 25 } = {}) {
  const filter = {};
  if (tenantId) filter.tenantId = tenantId;
  if (status) filter.status = status;
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 25));
  const safePage = Math.max(1, Number(page) || 1);

  const [total, items] = await Promise.all([
    MigrationSession.countDocuments(filter),
    MigrationSession.find(filter)
      .populate('tenantId', 'name slug')
      .populate('branchId', 'name code')
      .select('name migrationType scenario status tenantId branchId createdAt updatedAt summary metrics sources.category sources.rowCount')
      .sort({ updatedAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  return {
    total,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    items,
  };
}

async function getTenantStorageAndLifecycleSummary(tenantId) {
  const tenant = await Tenant.findById(tenantId).select('name slug status').lean();
  if (!tenant) {
    const err = new Error('Gym tenant not found.');
    err.statusCode = 404;
    throw err;
  }

  const [
    members,
    employees,
    memberships,
    attendance,
    payments,
    invoices,
    enrollments,
    commands,
    migrations,
    exportsCount,
    activeOffboarding,
  ] = await Promise.all([
    ClientProfile.countDocuments({ tenantId }),
    Employee.countDocuments({ tenantId }),
    Membership.countDocuments({ tenantId }),
    Attendance.countDocuments({ tenantId }),
    Payment.countDocuments({ tenantId }),
    Invoice.countDocuments({ tenantId }),
    BiometricEnrollment.countDocuments({ tenantId }),
    BiometricDeviceCommand.countDocuments({ tenantId }),
    MigrationSession.countDocuments({ tenantId }),
    TenantExportJob.countDocuments({ tenantId }),
    CustomerOffboarding.findOne({ tenantId, stage: { $nin: ['COMPLETED', 'CANCELLED', 'RESTORED'] } })
      .select('stage retentionHold retentionExpiresAt')
      .lean(),
  ]);

  const totalRecords =
    members + employees + memberships + attendance + payments + invoices + enrollments + commands + migrations + exportsCount;

  return {
    tenant,
    checkedAt: new Date().toISOString(),
    measurementMethod: 'COUNT_BASED_SHARED_CLUSTER',
    exactDiskBytesAvailable: false,
    note: 'Exact per-tenant MongoDB disk bytes cannot be isolated on a shared cluster; counts are exact indexed document counts.',
    counts: {
      members,
      employees,
      memberships,
      attendance,
      payments,
      invoices,
      enrollments,
      commands,
      migrations,
      exports: exportsCount,
      totalRecords,
    },
    retention: {
      retentionHoldActive: Boolean(activeOffboarding?.retentionHold),
      offboardingStage: activeOffboarding?.stage || null,
      retentionExpiresAt: activeOffboarding?.retentionExpiresAt || null,
      protectedCategories: ['invoices', 'payments', 'attendance'],
    },
  };
}

// ============================================================================
// 4E — DEVICE INCIDENTS SUMMARY & AUDIT HELPER
// ============================================================================
async function getDeviceIncidentsSummary() {
  const [fleet, connect] = await Promise.all([getFleetOverview(), getConnectFleetOverview()]);
  const incidents = [];

  if (fleet.counts.offline > 0) {
    incidents.push({
      id: 'inc-devices-offline',
      severity: 'HIGH',
      category: 'DEVICE_OFFLINE',
      title: `${fleet.counts.offline} biometric device(s) offline`,
      recommendedAction: 'Check GymOS Connect bridge connectivity and local power/network.',
    });
  }
  if (connect.associationIssues.length > 0) {
    incidents.push({
      id: 'inc-bridge-associations',
      severity: 'CRITICAL',
      category: 'INVALID_BRIDGE_ASSOCIATION',
      title: `${connect.associationIssues.length} invalid or cross-tenant bridge association(s)`,
      recommendedAction: 'Review bridge association governance before issuing commands.',
    });
  }
  if (fleet.counts.outdatedBridges > 0) {
    incidents.push({
      id: 'inc-outdated-bridges',
      severity: 'MEDIUM',
      category: 'OUTDATED_BRIDGE_VERSION',
      title: `${fleet.counts.outdatedBridges} GymOS Connect installation(s) outdated`,
      recommendedAction: 'Notify gym administrator to upgrade to recommended version.',
    });
  }
  if (fleet.counts.failedCommands > 0) {
    incidents.push({
      id: 'inc-failed-commands',
      severity: 'MEDIUM',
      category: 'FAILED_DEVICE_COMMANDS',
      title: `${fleet.counts.failedCommands} failed biometric command(s)`,
      recommendedAction: 'Inspect command eligibility before safe retry.',
    });
  }

  return {
    checkedAt: new Date().toISOString(),
    incidentCount: incidents.length,
    incidents,
  };
}

async function acknowledgeDeviceIncident({ incidentId, reason = '', actorUser, req = null }) {
  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'DEVICE_FLEET',
    action: 'DEVICE_INCIDENT_ACKNOWLEDGED',
    targetEntity: 'DeviceIncident',
    targetId: String(incidentId),
    reason,
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });
  return { incidentId, acknowledged: true };
}

module.exports = {
  CONNECT_GOVERNANCE,
  compareSemver,
  classifyDeviceConnectivity,
  classifyBridgeStatus,
  getFleetOverview,
  getConnectFleetOverview,
  getEnrollmentReconciliation,
  listPlatformMigrations,
  getTenantStorageAndLifecycleSummary,
  getDeviceIncidentsSummary,
  acknowledgeDeviceIncident,
};
