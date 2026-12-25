const mongoose = require('mongoose');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const Membership = require('../models/Membership');
const MigrationStagingRecord = require('../models/MigrationStagingRecord');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const biometricDeviceService = require('./biometricDeviceService');
const { getDeviceDiscoveryCapabilityMatrix, requestReadOnlyDeviceUserDiscovery } = require('./migrationDeviceDiscoveryService');
const { findSupportedModel } = require('./biometricAdapters/deviceCatalog');

const deviceSupportsRemoteUserSync = (dev) =>
  Boolean(
    dev?.supportsRemoteEnrollment ||
      dev?.capabilities?.supportsRemoteUserSync ||
      findSupportedModel(dev?.manufacturer, dev?.model)?.capabilities?.supportsRemoteUserSync
  );

/**
 * Triggers a fresh read-only user inventory retrieval from the physical biometric device.
 */
const fetchFreshDeviceUsers = async ({ deviceId, tenantId, adminUser }) => {
  return requestReadOnlyDeviceUserDiscovery({ deviceId, tenantId, adminUser });
};

/**
 * Reconciles physical device user inventory against GymOS active/deleted members,
 * active/deleted employees, enrollments, mappings, historical migrations, and commands.
 */
const getReconciledDeviceUsers = async ({
  deviceId,
  tenantId,
  search = '',
  status = 'ALL',
  page = 1,
  limit = 25,
}) => {
  const device = await BiometricDevice.findOne({ _id: deviceId, tenantId, isDeleted: { $ne: true } }).lean();
  if (!device) {
    const err = new Error('Biometric device not found in this tenant.');
    err.statusCode = 404;
    throw err;
  }

  const [
    clients,
    employees,
    mappings,
    enrollments,
    historicalProvisionCmds,
    deleteCmds,
    pendingQueryCmd,
    stagedEmployees,
    auditLogs,
    activeMemberships,
  ] = await Promise.all([
    ClientProfile.find({ tenantId })
      .select('_id name fullName clientId legacyMemberId phone isDeleted status')
      .lean(),
    Employee.find({ tenantId })
      .select('_id fullName employeeId legacyEmployeeId biometricUserId isDeleted deletedAt')
      .lean(),
    BiometricUserMapping.find({ tenantId, deviceId: device._id })
      .select('biometricUserId subjectType clientProfileId employeeId status updatedAt')
      .lean(),
    BiometricEnrollment.find({ tenantId, assignedDeviceId: device._id })
      .select('biometricUserId subjectType clientProfileId employeeId status')
      .lean(),
    BiometricDeviceCommand.find({
      tenantId,
      deviceId: device._id,
      commandType: 'DATA_UPDATE_USERINFO',
    })
      .select('targetPin commandPayload status createdAt')
      .sort({ createdAt: -1 })
      .limit(500)
      .lean(),
    BiometricDeviceCommand.find({
      tenantId,
      deviceId: device._id,
      commandType: 'DATA_DELETE_USERINFO',
    })
      .select('commandId targetPin status error retryCount createdAt acknowledgedAt')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean(),
    BiometricDeviceCommand.findOne({
      deviceId: device._id,
      commandType: 'DATA_QUERY_USERINFO',
      status: { $in: ['PENDING', 'SENT'] },
    })
      .sort({ createdAt: -1 })
      .lean(),
    MigrationStagingRecord.find({
      tenantId,
      category: 'EMPLOYEES',
      executionStatus: 'PROCESSED',
    })
      .select('createdTargetId normalizedData createdAt')
      .lean(),
    PlatformAuditLog.find({
      tenantId,
      action: { $in: ['EMPLOYEE_DELETED', 'EMPLOYEE_PERMANENTLY_DELETED', 'EMPLOYEE_PIN_RECOVERY'] },
    })
      .select('action targetId previousState createdAt')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean(),
    Membership.find({
      tenantId,
      status: 'ACTIVE',
      expiryDate: { $gte: new Date() },
      $or: [{ startDate: null }, { startDate: { $exists: false } }, { startDate: { $lte: new Date() } }],
    })
      .select('clientProfileId status startDate expiryDate')
      .lean(),
  ]);

  const activeMemberIds = new Set(activeMemberships.map((m) => String(m.clientProfileId)).filter(Boolean));
  const validGroupId = Number(device?.accessGroupConfig?.validGroupId ?? 1);
  const invalidGroupId = Number(device?.accessGroupConfig?.invalidGroupId ?? 2);
  const namesShareToken = (a, b) => {
    const norm = (s) =>
      String(s || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2);
    const ta = norm(a);
    const tb = norm(b);
    if (ta.length === 0 || tb.length === 0) return true;
    const ca = ta.join('');
    const cb = tb.join('');
    if (ca.includes(cb) || cb.includes(ca)) return true;
    const setB = new Set(tb);
    return ta.some((t) => setB.has(t));
  };

  const clientById = new Map(clients.map((c) => [String(c._id), c]));
  const clientByClientId = new Map();
  for (const c of clients) {
    if (c.clientId) clientByClientId.set(String(c.clientId).trim(), c);
  }

  const empById = new Map(employees.map((e) => [String(e._id), e]));
  const empByPin = new Map();
  for (const e of employees) {
    if (e.biometricUserId) {
      const k = String(e.biometricUserId).trim();
      if (!empByPin.has(k)) empByPin.set(k, []);
      empByPin.get(k).push(e);
    }
  }

  const mappingByPin = new Map();
  for (const m of mappings) {
    const k = String(m.biometricUserId || '').trim();
    if (!k) continue;
    if (!mappingByPin.has(k)) mappingByPin.set(k, []);
    mappingByPin.get(k).push(m);
  }

  const enrollmentByPin = new Map();
  for (const enr of enrollments) {
    const k = String(enr.biometricUserId || '').trim();
    if (!k) continue;
    if (!enrollmentByPin.has(k)) enrollmentByPin.set(k, []);
    enrollmentByPin.get(k).push(enr);
  }

  const latestDeleteByPin = new Map();
  for (const dc of deleteCmds) {
    const k = String(dc.targetPin || '').trim();
    if (k && !latestDeleteByPin.has(k)) latestDeleteByPin.set(k, dc);
  }

  const provisionByPin = new Map();
  for (const pc of historicalProvisionCmds) {
    const k = String(pc.targetPin || '').trim();
    if (k && !provisionByPin.has(k)) {
      const nameMatch = String(pc.commandPayload || '').match(/\tName=([^\t]+)/);
      provisionByPin.set(k, {
        name: nameMatch ? nameMatch[1].trim() : '',
        createdAt: pc.createdAt,
      });
    }
  }

  const stagedByPin = new Map();
  for (const s of stagedEmployees) {
    const p = String(s.normalizedData?.biometricPin || s.normalizedData?.proposedBiometricPin || '').trim();
    if (p) stagedByPin.set(p, s);
  }

  const auditByPin = new Map();
  for (const a of auditLogs) {
    const p = String(a.previousState?.biometricUserId || '').trim();
    if (p && !auditByPin.has(p)) auditByPin.set(p, a);
  }

  const counts = {
    TOTAL: 0,
    LINKED_MEMBER: 0,
    LINKED_EMPLOYEE: 0,
    DELETED_ACCOUNT: 0,
    UNLINKED_DEVICE_USER: 0,
    PIN_CONFLICT: 0,
    PROTECTED_ADMIN: 0,
  };

  const reconciled = [];
  const discoveredList = Array.isArray(device.discoveredUsers) ? device.discoveredUsers : [];
  const discoveredPinSet = new Set();

  for (const u of discoveredList) {
    const pin = String(u.biometricUserId || '').trim();
    if (!pin) continue;
    discoveredPinSet.add(pin);

    const privilege = String(u.privilege || '0').trim();
    const isProtectedAdmin = Number(privilege) > 0;

    const pinMappings = mappingByPin.get(pin) || [];
    const pinEnrollments = enrollmentByPin.get(pin) || [];
    const activeOwners = [];
    const deletedOwners = [];

    for (const m of pinMappings) {
      if (m.subjectType === 'CLIENT' && m.clientProfileId) {
        const c = clientById.get(String(m.clientProfileId));
        if (c) {
          if (c.isDeleted || c.status === 'DELETED') deletedOwners.push({ type: 'MEMBER', name: c.fullName || c.name, id: String(c._id) });
          else if (m.status === 'ACTIVE') activeOwners.push({ type: 'MEMBER', name: c.fullName || c.name, id: String(c._id) });
        }
      } else if (m.subjectType === 'EMPLOYEE' && m.employeeId) {
        const e = empById.get(String(m.employeeId));
        if (e) {
          if (e.isDeleted) deletedOwners.push({ type: 'EMPLOYEE', name: e.fullName, id: String(e._id) });
          else if (m.status === 'ACTIVE') activeOwners.push({ type: 'EMPLOYEE', name: e.fullName, id: String(e._id) });
        } else {
          // Mapping points to a permanently deleted employee!
          deletedOwners.push({ type: 'EMPLOYEE_PERMANENTLY_DELETED', name: u.name || 'Permanently Deleted Employee', id: String(m.employeeId) });
        }
      }
    }

    for (const enr of pinEnrollments) {
      if (enr.subjectType === 'CLIENT' && enr.clientProfileId) {
        const c = clientById.get(String(enr.clientProfileId));
        if (c && !c.isDeleted && c.status !== 'DELETED' && !['REVOKED', 'REJECTED'].includes(enr.status)) {
          if (!activeOwners.some((o) => o.id === String(c._id))) {
            activeOwners.push({ type: 'MEMBER', name: c.fullName || c.name, id: String(c._id) });
          }
        }
      } else if (enr.subjectType === 'EMPLOYEE' && enr.employeeId) {
        const e = empById.get(String(enr.employeeId));
        if (e && !e.isDeleted && !['REVOKED', 'REJECTED'].includes(enr.status)) {
          if (!activeOwners.some((o) => o.id === String(e._id))) {
            activeOwners.push({ type: 'EMPLOYEE', name: e.fullName, id: String(e._id) });
          }
        } else if (!e) {
          deletedOwners.push({ type: 'EMPLOYEE_PERMANENTLY_DELETED', name: u.name || 'Permanently Deleted Employee', id: String(enr.employeeId) });
        }
      }
    }

    for (const e of empByPin.get(pin) || []) {
      if (!e.isDeleted && !activeOwners.some((o) => o.id === String(e._id))) {
        activeOwners.push({ type: 'EMPLOYEE', name: e.fullName, id: String(e._id) });
      } else if (e.isDeleted && !deletedOwners.some((o) => o.id === String(e._id))) {
        deletedOwners.push({ type: 'EMPLOYEE', name: e.fullName, id: String(e._id) });
      }
    }

    const clientDirect = clientByClientId.get(pin);
    if (clientDirect && !clientDirect.isDeleted && clientDirect.status !== 'DELETED') {
      if (!activeOwners.some((o) => o.id === String(clientDirect._id))) {
        activeOwners.push({ type: 'MEMBER', name: clientDirect.fullName || clientDirect.name, id: String(clientDirect._id) });
      }
    } else if (clientDirect && (clientDirect.isDeleted || clientDirect.status === 'DELETED')) {
      deletedOwners.push({ type: 'MEMBER', name: clientDirect.fullName || clientDirect.name, id: String(clientDirect._id) });
    }

    // Check historical evidence of permanently deleted employees (before commit 1530aac)
    const auditHit = auditByPin.get(pin);
    const provHit = provisionByPin.get(pin);
    const stagedHit = stagedByPin.get(pin);
    const stagedMissingEmp = stagedHit && stagedHit.createdTargetId && !empById.has(String(stagedHit.createdTargetId));

    let classification = 'UNLINKED_DEVICE_USER';
    let historicalEvidence = '';
    if (isProtectedAdmin) {
      classification = 'PROTECTED_ADMIN';
    } else if (activeOwners.length > 1) {
      classification = 'PIN_CONFLICT';
    } else if (activeOwners.length === 1) {
      classification = activeOwners[0].type === 'MEMBER' ? 'LINKED_MEMBER' : 'LINKED_EMPLOYEE';
    } else if (deletedOwners.length > 0 || auditHit || stagedMissingEmp || provHit) {
      classification = 'DELETED_ACCOUNT';
      if (deletedOwners.length > 0) {
        historicalEvidence = `Matched deleted account: ${deletedOwners[0].name}`;
      } else if (auditHit) {
        historicalEvidence = `Audit log: ${auditHit.action} (${auditHit.previousState?.fullName || pin})`;
      } else if (stagedMissingEmp) {
        historicalEvidence = `Migrated employee "${stagedHit.normalizedData?.fullName || pin}" was permanently deleted.`;
      } else if (provHit) {
        historicalEvidence = `Historical provisioning command for "${provHit.name || pin}" (account no longer exists).`;
      }
    }

    counts.TOTAL += 1;
    counts[classification] += 1;

    const latestDel = latestDeleteByPin.get(pin) || null;
    const canSelectForDeletion =
      !isProtectedAdmin &&
      classification !== 'PIN_CONFLICT' &&
      classification !== 'LINKED_MEMBER' &&
      classification !== 'LINKED_EMPLOYEE';

    const linkedEntity = activeOwners[0] || deletedOwners[0] || null;
    const devDisplayName = String(u.name || provHit?.name || deletedOwners[0]?.name || '').trim() || 'Unnamed Device User';
    const identityDiscrepancy = Boolean(
      activeOwners.length === 1 &&
      u.name &&
      activeOwners[0].name &&
      !namesShareToken(u.name, activeOwners[0].name)
    );
    const deviceAccessGroup =
      u.accessGroup !== null && u.accessGroup !== undefined && Number.isFinite(Number(u.accessGroup))
        ? Number(u.accessGroup)
        : null;
    let expectedAccessGroup = null;
    if (activeOwners.length === 1) {
      if (activeOwners[0].type === 'EMPLOYEE') {
        const empObj = empById.get(String(activeOwners[0].id)) || null;
        const empStatus = String(empObj?.employmentStatus || 'ACTIVE').toUpperCase();
        const empBio = String(empObj?.biometricAccessStatus || '').toUpperCase();
        const empEligible =
          ['ACTIVE', 'ON_PROBATION', 'ACTIVE_NOTICE'].includes(empStatus) &&
          !['DENIED', 'REVOKED', 'BLOCKED', 'SUSPENDED', 'DISABLED'].includes(empBio);
        expectedAccessGroup = empEligible ? validGroupId : invalidGroupId;
      } else if (activeOwners[0].type === 'MEMBER') {
        const memObj = clientById.get(String(activeOwners[0].id)) || null;
        const memDisabled = memObj?.biometricAccessDisabled === true;
        expectedAccessGroup = !memDisabled && activeMemberIds.has(String(activeOwners[0].id)) ? validGroupId : invalidGroupId;
      }
    } else if (classification === 'DELETED_ACCOUNT') {
      expectedAccessGroup = invalidGroupId;
    }
    const accessMismatch = Boolean(
      deviceAccessGroup !== null &&
      expectedAccessGroup !== null &&
      deviceAccessGroup !== expectedAccessGroup
    );
    const labelGroup = (g) => (g === validGroupId ? 'VALID' : g === invalidGroupId ? 'INVALID' : g !== null ? String(g) : 'Unknown');

    reconciled.push({
      pin,
      name: devDisplayName,
      privilege,
      deviceAccessGroup,
      expectedAccessGroup,
      accessGroupLabel: labelGroup(deviceAccessGroup),
      expectedAccessLabel: labelGroup(expectedAccessGroup),
      accessMismatch,
      identityDiscrepancy,
      faceStatus: u.faceEnrolled === true ? 'ENROLLED' : u.faceEnrolled === false ? 'NOT_ENROLLED' : 'UNKNOWN',
      fingerprintStatus: u.fingerprintEnrolled === true ? 'ENROLLED' : u.fingerprintEnrolled === false ? 'NOT_ENROLLED' : 'UNKNOWN',
      seenAt: u.seenAt || null,
      classification: identityDiscrepancy ? 'IDENTITY_CONFLICT' : classification,
      linkedEntity,
      historicalEvidence,
      canSelectForDeletion,
      requiresExplicitOverride: classification === 'UNLINKED_DEVICE_USER',
      safetyWarning:
        classification === 'PROTECTED_ADMIN'
          ? 'Device administrator accounts cannot be deleted from GymOS.'
          : classification === 'UNLINKED_DEVICE_USER'
            ? 'Not linked to any GymOS record — may be a user registered directly on the terminal.'
            : ['LINKED_MEMBER', 'LINKED_EMPLOYEE', 'PIN_CONFLICT'].includes(classification)
              ? 'Protected: assigned to active GymOS member or employee.'
              : '',
      deletionCommand: latestDel
        ? {
            commandId: latestDel.commandId,
            status: latestDel.status,
            error: latestDel.error || '',
            retryCount: latestDel.retryCount || 0,
            createdAt: latestDel.createdAt,
            acknowledgedAt: latestDel.acknowledgedAt || null,
          }
        : null,
    });
  }

  // Also detect historical orphaned PINs (from pre-1530aac provisioning/migration) not yet in discoveredUsers
  const historicalOrphanCandidates = [];
  for (const [pin, prov] of provisionByPin.entries()) {
    if (discoveredPinSet.has(pin)) continue;
    const hasActiveEmp = (empByPin.get(pin) || []).some((e) => !e.isDeleted);
    const hasActiveClient = clientByClientId.get(pin) && !clientByClientId.get(pin).isDeleted;
    if (hasActiveEmp || hasActiveClient) continue;
    historicalOrphanCandidates.push({
      pin,
      name: prov.name || 'Historical Provisioned User',
      source: 'HISTORICAL_PROVISIONING_COMMAND',
      provisionedAt: prov.createdAt,
    });
  }

  const q = String(search || '').trim().toLowerCase();
  const filtered = reconciled.filter((r) => {
    if (status && status !== 'ALL' && r.classification !== status) return false;
    if (q) {
      return r.pin.toLowerCase().includes(q) || r.name.toLowerCase().includes(q);
    }
    return true;
  });

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 25));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limitNum));
  const pagedUsers = filtered.slice((pageNum - 1) * limitNum, pageNum * limitNum);

  return {
    device: {
      ...getDeviceDiscoveryCapabilityMatrix(device),
      connectivity: biometricDeviceService.getDeviceConnectivityInfo(device),
      lastInventoryFetchedAt: device.lastInventoryFetchedAt || null,
      pendingQuery: Boolean(pendingQueryCmd),
      pendingQueryCommandId: pendingQueryCmd?.commandId || null,
    },
    counts,
    total,
    page: pageNum,
    totalPages,
    users: pagedUsers,
    historicalOrphanCandidates,
  };
};

/**
 * Directly queues standalone physical device deletion commands for verified orphaned users
 * without requiring an existing Employee or Member database record.
 */
const deletePhysicalDeviceUsers = async ({
  deviceId,
  tenantId,
  pins = [],
  allowUnlinked = false,
  confirmed = false,
  adminUser = null,
}) => {
  if (!confirmed) {
    const err = new Error('Explicit administrator confirmation is required before deleting users from the physical device.');
    err.statusCode = 400;
    throw err;
  }
  const cleanPins = Array.from(new Set((pins || []).map((p) => String(p || '').trim()).filter(Boolean)));
  if (cleanPins.length === 0) {
    const err = new Error('Select at least one device user PIN to delete.');
    err.statusCode = 400;
    throw err;
  }

  const device = await BiometricDevice.findOne({ _id: deviceId, tenantId, isDeleted: { $ne: true } }).lean();
  if (!device) {
    const err = new Error('Biometric device not found in this tenant.');
    err.statusCode = 404;
    throw err;
  }
  biometricDeviceService.assertAdminBranchAccess(adminUser, device.branchId);

  if (device.communicationProtocol !== 'ADMS' || !deviceSupportsRemoteUserSync(device)) {
    const err = new Error(
      `${device.deviceName} does not support remote ADMS user deletion. Please delete the user(s) manually on the terminal menu.`
    );
    err.statusCode = 400;
    throw err;
  }

  const reconciled = await getReconciledDeviceUsers({
    deviceId: device._id,
    tenantId,
    limit: 5000,
  });
  const userByPin = new Map(reconciled.users.map((u) => [u.pin, u]));
  const conn = biometricDeviceService.getDeviceConnectivityInfo(device);

  let queued = 0;
  let blocked = 0;
  const results = [];

  for (const pin of cleanPins) {
    const info = userByPin.get(pin);

    // Safety checks against active members, active employees, conflicts, and device admins
    if (info?.classification === 'PROTECTED_ADMIN') {
      blocked += 1;
      results.push({ pin, status: 'BLOCKED_ADMIN', reason: 'Protected device administrator cannot be deleted.' });
      continue;
    }
    if (info && ['LINKED_MEMBER', 'LINKED_EMPLOYEE', 'PIN_CONFLICT'].includes(info.classification)) {
      blocked += 1;
      results.push({ pin, status: 'BLOCKED_ACTIVE_USER', reason: `PIN ${pin} belongs to an active GymOS account (${info.linkedEntity?.name || info.classification}).` });
      continue;
    }
    if (info?.classification === 'UNLINKED_DEVICE_USER' && !allowUnlinked) {
      blocked += 1;
      results.push({ pin, status: 'BLOCKED_UNLINKED', reason: 'Unlinked device user requires explicit override confirmation.' });
      continue;
    }

    // Double-check DB directly in case PIN was just assigned since last inventory
    const [activeClient, activeEmp, activeMap] = await Promise.all([
      ClientProfile.findOne({ tenantId, clientId: pin, isDeleted: { $ne: true }, status: { $ne: 'DELETED' } }).select('_id name fullName').lean(),
      Employee.findOne({ tenantId, biometricUserId: pin, isDeleted: { $ne: true } }).select('_id fullName').lean(),
      BiometricUserMapping.findOne({ deviceId: device._id, biometricUserId: pin, status: 'ACTIVE' }).select('_id subjectType').lean(),
    ]);
    if (activeClient || activeEmp || activeMap) {
      blocked += 1;
      results.push({
        pin,
        status: 'BLOCKED_ACTIVE_USER',
        reason: `PIN ${pin} is currently assigned to an active GymOS user.`,
      });
      continue;
    }

    if (/[A-Za-z]/.test(pin) && !biometricDeviceService.deviceSupportsAlphanumericPin(device)) {
      blocked += 1;
      results.push({
        pin,
        status: 'DEVICE_PIN_INCOMPATIBLE',
        reason: `Device ${device.deviceName} does not support alphanumeric PIN "${pin}".`,
      });
      continue;
    }

    // Cancel any stale provisioning commands so the removed user can never be recreated
    await Promise.all([
      BiometricDeviceCommand.updateMany(
        {
          deviceId: device._id,
          targetPin: pin,
          accessControlAction: { $ne: 'DELETE_USER' },
          status: { $in: ['PENDING', 'SENT'] },
        },
        { $set: { status: 'CANCELLED', error: 'Cancelled by direct physical device user deletion.' } }
      ),
      BiometricDeviceSyncJob.updateMany(
        {
          deviceId: device._id,
          biometricUserId: pin,
          status: { $in: ['PENDING', 'SENT', 'QUEUED'] },
        },
        { $set: { status: 'CANCELLED', failureReason: 'Cancelled by direct physical device user deletion.' } }
      ),
    ]);

    const existingPendingDel = await BiometricDeviceCommand.findOne({
      deviceId: device._id,
      commandType: 'DATA_DELETE_USERINFO',
      targetPin: pin,
      status: { $in: ['PENDING', 'SENT'] },
    }).lean();

    if (existingPendingDel) {
      results.push({
        pin,
        status: conn.isOnline ? 'ALREADY_QUEUED' : 'DEVICE_OFFLINE',
        commandId: existingPendingDel.commandId,
      });
      continue;
    }

    const commandId = `DELD-${pin}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    await BiometricDeviceCommand.create({
      tenantId,
      deviceId: device._id,
      branchId: device.branchId,
      commandId,
      commandType: 'DATA_DELETE_USERINFO',
      commandPayload: `DATA DELETE USERINFO PIN=${pin}`,
      targetPin: pin,
      accessControlAction: 'DELETE_USER',
      subjectType: 'EMPLOYEE',
      metadata: {
        standaloneDirectDeletion: true,
        employeeName: info?.name || 'Orphaned Device User',
        classification: info?.classification || 'DELETED_ACCOUNT',
        deletionDate: new Date(),
      },
      status: 'PENDING',
      createdBy: adminUser?._id || null,
    });
    queued += 1;
    results.push({
      pin,
      name: info?.name || '',
      commandId,
      status: conn.isOnline ? 'PENDING_DELETION' : 'DEVICE_OFFLINE',
    });
  }

  return {
    queued,
    blocked,
    deviceOnline: conn.isOnline,
    results,
    message:
      queued > 0
        ? `Queued physical deletion for ${queued} user(s)${conn.isOnline ? '' : ' (device offline — will deliver on reconnect)'}.`
        : 'No deletion commands were queued.',
  };
};

module.exports = {
  fetchFreshDeviceUsers,
  getReconciledDeviceUsers,
  deletePhysicalDeviceUsers,
};
