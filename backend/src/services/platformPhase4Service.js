const mongoose = require('mongoose');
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

// Authoritative published GymOS Connect release metadata (mirrors bridgeService.js)
const CONNECT_GOVERNANCE = {
  latestStableVersion: '2.0.9',
  recommendedVersion: '2.0.9',
  minimumSupportedVersion: '2.0.0',
  installerDownloadUrl:
    'https://github.com/mnataraj2006/Man-and-Machine/releases/download/gymos-connect-v2.0.9/GymOS-Connect-Setup.exe',
  checksumSha256: null, // Not invented when unavailable
  releaseDate: null,
};

const PENDING_ENROLLMENT_STATUSES = [
  'PENDING_REVIEW',
  'DEVICE_USER_SYNCING',
  'FACE_ENROLLMENT_PENDING',
  'REMOTE_ENROLLMENT_PENDING',
  'AWAITING_PHYSICAL_ENROLLMENT',
  'EXISTING_ENROLLMENT_AWAITING_VERIFICATION',
  'DEVICE_ENROLLMENT_IN_PROGRESS',
];

const BRIDGE_HEARTBEAT_ONLINE_MS = 5 * 60 * 1000;
const DEVICE_DEFAULT_HEARTBEAT_ONLINE_MS = 5 * 60 * 1000;
const DEVICE_DEFAULT_HEARTBEAT_DEGRADED_MS = 30 * 60 * 1000;

function parseSemver(ver) {
  const s = String(ver || '').trim().replace(/^v/i, '');
  if (!/^\d+\.\d+\.\d+/.test(s)) return null;
  const parts = s.split('.').slice(0, 3).map((n) => parseInt(n, 10));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return parts;
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

function classifyDeviceConnectivity(device, now = Date.now()) {
  if (!device) return 'UNKNOWN';
  if (device.status === 'DISABLED' || device.isActive === false) return 'DISABLED';
  const lastSeen = device.lastDeviceHeartbeatAt || device.lastSeenAt || null;
  if (!lastSeen) return 'NEVER_CONNECTED';
  const ts = new Date(lastSeen).getTime();
  if (!Number.isFinite(ts)) return 'UNKNOWN';
  const onlineMs =
    Number(device.heartbeatTimeoutSeconds) > 0
      ? Number(device.heartbeatTimeoutSeconds) * 1000
      : DEVICE_DEFAULT_HEARTBEAT_ONLINE_MS;
  const degradedMs = Math.max(onlineMs * 3, DEVICE_DEFAULT_HEARTBEAT_DEGRADED_MS);
  const ageMs = Math.max(0, now - ts);
  if (ageMs <= onlineMs) return 'ONLINE';
  if (ageMs <= degradedMs) return 'DEGRADED';
  return 'OFFLINE';
}

function classifyBridgeConnectivity(bridge, now = Date.now()) {
  if (!bridge) return 'UNREGISTERED';
  if (bridge.status === 'REVOKED') return 'REVOKED';
  const lastSeen = bridge.lastHeartbeatAt || bridge.lastSeenAt || null;
  if (!lastSeen) return 'OFFLINE';
  const ts = new Date(lastSeen).getTime();
  if (!Number.isFinite(ts)) return 'UNKNOWN';
  return Math.max(0, now - ts) <= BRIDGE_HEARTBEAT_ONLINE_MS ? 'ONLINE' : 'OFFLINE';
}

function classifyBridgeVersionCompatibility(bridge) {
  if (!bridge) return 'VERSION_UNKNOWN';
  if (bridge.status === 'REVOKED') return 'REVOKED';
  const ver = String(bridge.softwareVersion || '').trim();
  if (!ver || !parseSemver(ver)) return 'VERSION_UNKNOWN';
  const cmpMin = compareSemver(ver, CONNECT_GOVERNANCE.minimumSupportedVersion);
  if (cmpMin !== null && cmpMin < 0) return 'UNSUPPORTED_VERSION';
  const cmpRec = compareSemver(ver, CONNECT_GOVERNANCE.recommendedVersion);
  if (cmpRec !== null && cmpRec < 0) return 'UPDATE_AVAILABLE';
  return 'CURRENT';
}

// ============================================================================
// 4A — CENTRALIZED BIOMETRIC FLEET OVERVIEW
// ============================================================================
async function getFleetOverview() {
  const now = Date.now();
  const [devices, bridges, pendingCmds, failedCmds, pendingEnrollments] = await Promise.all([
    BiometricDevice.find({
      status: { $nin: ['DELETED', 'ARCHIVED', 'REPLACED'] },
      isDeleted: { $ne: true },
    })
      .select('status isActive lastDeviceHeartbeatAt lastSeenAt heartbeatTimeoutSeconds')
      .lean(),
    BridgeRegistration.find({})
      .select('softwareVersion status lastHeartbeatAt lastSeenAt')
      .lean(),
    BiometricDeviceCommand.countDocuments({ status: { $in: ['PENDING', 'QUEUED', 'SENT'] } }),
    BiometricDeviceCommand.countDocuments({ status: 'FAILED' }),
    BiometricEnrollment.countDocuments({ status: { $in: PENDING_ENROLLMENT_STATUSES } }),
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
    const conn = classifyBridgeConnectivity(b, now);
    const compat = classifyBridgeVersionCompatibility(b);
    if (b.status === 'REVOKED') {
      counts.revokedBridges += 1;
      continue;
    }
    if (conn === 'ONLINE') counts.onlineBridges += 1;
    if (compat === 'UPDATE_AVAILABLE' || compat === 'UNSUPPORTED_VERSION') {
      counts.outdatedBridges += 1;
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
// 4B — GYM OS CONNECT FLEET & COMPLETE BRIDGE ASSOCIATION AUDIT (PO-50)
// ============================================================================
async function getConnectFleetOverview({ page = 1, limit = 50 } = {}) {
  const now = Date.now();
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const safePage = Math.max(1, Number(page) || 1);

  // Separate paginated bridge display from complete authoritative association auditing
  const [totalBridges, pageBridges, allDevices] = await Promise.all([
    BridgeRegistration.countDocuments({}),
    BridgeRegistration.find({})
      .populate('tenantId', 'name slug')
      .populate('branchId', 'name code')
      .select('-credentialHash')
      .sort({ updatedAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    BiometricDevice.find({
      status: { $nin: ['DELETED', 'ARCHIVED', 'REPLACED'] },
      isDeleted: { $ne: true },
    })
      .select('tenantId branchId bridgeId deviceName serialNumber status')
      .lean(),
  ]);

  // Load ALL referenced bridge registrations by ID so >200 bridges never trigger false NONEXISTENT_BRIDGE
  const referencedBridgeIds = [...new Set(allDevices.map((d) => (d.bridgeId ? String(d.bridgeId) : null)).filter(Boolean))];
  const referencedBridges = referencedBridgeIds.length
    ? await BridgeRegistration.find({ _id: { $in: referencedBridgeIds } })
        .select('_id bridgeId tenantId branchId status')
        .lean()
    : [];
  const bridgeAuditMap = new Map(referencedBridges.map((b) => [String(b._id), b]));

  const deviceCountsByBridge = new Map();
  const associationIssues = [];

  for (const d of allDevices) {
    if (!d.bridgeId) continue;
    const bid = String(d.bridgeId);
    deviceCountsByBridge.set(bid, (deviceCountsByBridge.get(bid) || 0) + 1);

    const b = bridgeAuditMap.get(bid);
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
    } else if (String(b.tenantId) !== String(d.tenantId)) {
      associationIssues.push({
        type: 'CROSS_TENANT_BRIDGE',
        severity: 'CRITICAL',
        deviceId: String(d._id),
        deviceName: d.deviceName,
        bridgeId: b.bridgeId,
        tenantId: d.tenantId ? String(d.tenantId) : null,
        detail: 'Device is associated with a bridge belonging to another tenant.',
      });
    } else if (b.branchId && d.branchId && String(b.branchId) !== String(d.branchId)) {
      associationIssues.push({
        type: 'INVALID_BRANCH_ASSOCIATION',
        severity: 'MEDIUM',
        deviceId: String(d._id),
        deviceName: d.deviceName,
        bridgeId: b.bridgeId,
        tenantId: d.tenantId ? String(d.tenantId) : null,
        detail: 'Device branch does not match assigned bridge branch.',
      });
    }
  }

  const versionAgg = await BridgeRegistration.aggregate([
    { $group: { _id: { $ifNull: ['$softwareVersion', 'UNKNOWN'] }, count: { $sum: 1 } } },
  ]);
  const versionDistribution = Object.fromEntries(versionAgg.map((r) => [r._id || 'UNKNOWN', r.count]));

  const installations = pageBridges.map((b) => ({
    _id: b._id,
    bridgeId: b.bridgeId,
    bridgeName: b.bridgeName,
    tenantName: b.tenantId?.name || 'Gym',
    tenantId: b.tenantId?._id || b.tenantId,
    branchName: b.branchId?.name || 'Branch',
    softwareVersion: b.softwareVersion || '',
    osInfo: b.osInfo || '',
    status: b.status,
    connectivityStatus: classifyBridgeConnectivity(b, now),
    compatibilityStatus: classifyBridgeVersionCompatibility(b),
    assignedDeviceCount: deviceCountsByBridge.get(String(b._id)) || 0,
    lastHeartbeatAt: b.lastHeartbeatAt || b.lastSeenAt || null,
    capabilities: b.capabilities || [],
  }));

  return {
    checkedAt: new Date(now).toISOString(),
    governance: CONNECT_GOVERNANCE,
    totalBridges,
    page: safePage,
    limit: safeLimit,
    totalPages: Math.max(1, Math.ceil(totalBridges / safeLimit)),
    versionDistribution,
    installations,
    associationIssues,
  };
}

// ============================================================================
// 4C — ENROLLMENT RECONCILIATION (AGGREGATED, DEVICE-ASSIGNED, NO TEMPLATES)
// ============================================================================
async function getEnrollmentReconciliation({ tenantId = null, page = 1, limit = 50 } = {}) {
  const match = {};
  if (tenantId) {
    if (!mongoose.Types.ObjectId.isValid(tenantId)) {
      const err = new Error('Invalid tenantId filter.');
      err.statusCode = 400;
      throw err;
    }
    match.tenantId = new mongoose.Types.ObjectId(String(tenantId));
  }
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const safePage = Math.max(1, Number(page) || 1);

  const [totalEnrollmentsScanned, unverifiedExistingCount, pendingProvisioningCount, failedProvisioningCount, pinDupAgg] =
    await Promise.all([
      BiometricEnrollment.countDocuments(match),
      BiometricEnrollment.countDocuments({
        ...match,
        existingEnrollmentVerificationStatus: { $in: ['DETECTED_UNVERIFIED', 'AWAITING_VERIFICATION_SCAN'] },
      }),
      BiometricEnrollment.countDocuments({ ...match, status: { $in: PENDING_ENROLLMENT_STATUSES } }),
      BiometricEnrollment.countDocuments({ ...match, status: { $in: ['FAILED', 'VERIFICATION_FAILED'] } }),
      // Only check assigned device-level enrollments (never flag unassigned rows as device conflicts)
      BiometricEnrollment.aggregate([
        {
          $match: {
            ...match,
            assignedDeviceId: { $ne: null },
            biometricUserId: { $exists: true, $nin: ['', null] },
          },
        },
        {
          $group: {
            _id: { tenantId: '$tenantId', deviceId: '$assignedDeviceId', pin: '$biometricUserId' },
            count: { $sum: 1 },
          },
        },
        { $match: { count: { $gt: 1 } } },
        { $sort: { count: -1 } },
      ]),
    ]);

  const pinConflictCount = pinDupAgg.length;
  const pagedConflicts = pinDupAgg.slice((safePage - 1) * safeLimit, safePage * safeLimit).map((row) => ({
    tenantId: String(row._id.tenantId),
    deviceId: String(row._id.deviceId),
    biometricUserId: row._id.pin,
    duplicateCount: row.count,
    type: 'PIN_CONFLICT',
    severity: 'HIGH',
    note: 'Duplicate biometric PIN on same tenant and assigned device. Original PIN preserved for manual review.',
  }));

  return {
    checkedAt: new Date().toISOString(),
    readOnly: true,
    rawTemplatesExposed: false,
    totalEnrollmentsScanned,
    unverifiedExistingCount,
    pendingProvisioningCount,
    failedProvisioningCount,
    pinConflictCount,
    page: safePage,
    limit: safeLimit,
    discrepancies: pagedConflicts,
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
// 4E — DEVICE INCIDENTS SUMMARY & VALIDATED ACKNOWLEDGMENT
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
      recommendedAction: `Notify gym administrator to upgrade to recommended v${CONNECT_GOVERNANCE.recommendedVersion}.`,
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
  const validIds = new Set([
    'inc-devices-offline',
    'inc-bridge-associations',
    'inc-outdated-bridges',
    'inc-failed-commands',
  ]);
  if (!validIds.has(String(incidentId))) {
    const err = new Error(`Unknown device incident ID: ${incidentId}`);
    err.statusCode = 404;
    throw err;
  }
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
  return { incidentId, acknowledged: true, resolved: false };
}

module.exports = {
  CONNECT_GOVERNANCE,
  PENDING_ENROLLMENT_STATUSES,
  compareSemver,
  classifyDeviceConnectivity,
  classifyBridgeConnectivity,
  classifyBridgeVersionCompatibility,
  getFleetOverview,
  getConnectFleetOverview,
  getEnrollmentReconciliation,
  listPlatformMigrations,
  getTenantStorageAndLifecycleSummary,
  getDeviceIncidentsSummary,
  acknowledgeDeviceIncident,
};
