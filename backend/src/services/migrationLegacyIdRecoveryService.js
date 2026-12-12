const mongoose = require('mongoose');
const ClientProfile = require('../models/ClientProfile');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const memberIdService = require('./memberIdService');

/**
 * Dry-run preview for safely restoring original external Member IDs on members
 * previously migrated under the old sequential ID assignment policy.
 */
async function previewLegacyIdRecovery({ tenantId, branchId = null }) {
  const filter = {
    tenantId,
    isDeleted: { $ne: true },
    legacyMemberId: { $exists: true, $ne: '' },
    memberIdSource: 'UNIFIED_SEQUENCE',
  };
  if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(String(branchId))) {
    filter.branchId = new mongoose.Types.ObjectId(String(branchId));
  }

  const candidates = await ClientProfile.find(filter)
    .select('_id clientId legacyMemberId name phone branchId memberIdSource idReconciliationStatus')
    .lean();

  const mismatched = candidates.filter(
    (c) => String(c.legacyMemberId || '').trim() !== String(c.clientId || '').trim()
  );

  if (mismatched.length === 0) {
    return { totalCandidates: 0, readyCount: 0, conflictCount: 0, items: [] };
  }

  const devices = await BiometricDevice.find({ tenantId, isDeleted: { $ne: true } })
    .select('_id deviceName discoveredUsers')
    .lean();

  const discoveredByPin = new Map();
  for (const dev of devices) {
    for (const u of dev.discoveredUsers || []) {
      const pin = String(u.pin || u.biometricUserId || '').trim();
      if (pin) {
        if (!discoveredByPin.has(pin)) discoveredByPin.set(pin, []);
        discoveredByPin.get(pin).push({ deviceId: String(dev._id), deviceName: dev.deviceName, name: u.name || '' });
      }
    }
  }

  const profileIds = mismatched.map((m) => m._id);
  const [enrollments, pendingCmds] = await Promise.all([
    BiometricEnrollment.find({ tenantId, clientProfileId: { $in: profileIds } })
      .select('clientProfileId biometricUserId')
      .lean(),
    BiometricDeviceCommand.find({
      tenantId,
      status: { $in: ['PENDING', 'SENT'] },
      targetPin: { $in: mismatched.map((m) => m.clientId).filter(Boolean) },
    })
      .select('targetPin commandId')
      .lean(),
  ]);

  const enrollByProfile = new Map(enrollments.map((e) => [String(e.clientProfileId), e]));
  const pendingPins = new Set(pendingCmds.map((c) => c.targetPin));

  const items = [];
  let readyCount = 0;
  let conflictCount = 0;

  for (const m of mismatched) {
    const originalId = String(m.legacyMemberId || '').trim();
    const currentId = String(m.clientId || '').trim();
    const enr = enrollByProfile.get(String(m._id));
    const currentPin = enr?.biometricUserId || currentId;

    let conflictStatus = 'READY';
    let conflictReason = '';
    let recommendedAction = 'RESTORE_ORIGINAL_ID';

    if (!memberIdService.isValidNumericMemberId(originalId) || memberIdService.isReservedMemberId(originalId)) {
      conflictStatus = 'INVALID_EXTERNAL_ID';
      conflictReason = `Original ID "${originalId}" is not a valid 1-9 digit biometric PIN.`;
      recommendedAction = 'KEEP_CURRENT_ID';
    } else if (pendingPins.has(currentId)) {
      conflictStatus = 'PENDING_COMMANDS';
      conflictReason = `Pending ADMS commands exist for current PIN ${currentId}. Wait for device sync before changing.`;
      recommendedAction = 'DEFER';
    } else {
      const collisions = await memberIdService.findTenantIdCollisions({
        tenantId,
        candidateId: originalId,
        excludeClientProfileId: m._id,
      });
      if (collisions.length > 0) {
        conflictStatus = 'PIN_COLLISION';
        conflictReason = `Original ID ${originalId} is currently assigned to ${collisions[0].type} (${collisions[0].label || collisions[0].id}).`;
        recommendedAction = 'MANUAL_REVIEW';
      }
    }

    if (conflictStatus === 'READY') readyCount += 1;
    else conflictCount += 1;

    items.push({
      profileId: String(m._id),
      name: m.name,
      phone: m.phone || '',
      currentClientId: currentId,
      originalExternalId: originalId,
      currentBiometricPin: currentPin,
      proposedBiometricPin: conflictStatus === 'READY' ? originalId : currentPin,
      physicalDeviceUsers: discoveredByPin.get(originalId) || [],
      conflictStatus,
      conflictReason,
      recommendedAction,
    });
  }

  return {
    totalCandidates: items.length,
    readyCount,
    conflictCount,
    items,
  };
}

/**
 * Applies administrator-confirmed restoration of original external Member IDs
 * for previously migrated members, preserving all relationships & audit logs.
 */
async function applyLegacyIdRecovery({ tenantId, adminUser, profileIds = [] }) {
  const validIds = (Array.isArray(profileIds) ? profileIds : [])
    .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    .map((id) => new mongoose.Types.ObjectId(String(id)));

  if (validIds.length === 0) {
    const err = new Error('Select at least one member to reconcile.');
    err.statusCode = 400;
    throw err;
  }

  const preview = await previewLegacyIdRecovery({ tenantId });
  const readyById = new Map(
    preview.items.filter((i) => i.conflictStatus === 'READY').map((i) => [i.profileId, i])
  );

  let updatedCount = 0;
  let skippedCount = 0;
  let maxRestoredNumericId = 0;
  const results = [];

  for (const oid of validIds) {
    const item = readyById.get(String(oid));
    if (!item) {
      skippedCount += 1;
      results.push({ profileId: String(oid), status: 'SKIPPED', reason: 'Not eligible or has conflicts.' });
      continue;
    }

    await ClientProfile.updateOne(
      { _id: oid, tenantId },
      {
        $set: {
          clientId: item.originalExternalId,
          memberIdSource: 'RECONCILED_FROM_PIN',
          idReconciliationStatus: 'UNIFIED',
        },
      },
      { allowIdReconciliation: true, overwriteImmutable: true }
    );

    await Promise.all([
      BiometricEnrollment.updateMany(
        { tenantId, clientProfileId: oid },
        { $set: { biometricUserId: item.originalExternalId, mappingType: 'UNIFIED' } }
      ),
      BiometricUserMapping.updateMany(
        { tenantId, clientProfileId: oid },
        { $set: { biometricUserId: item.originalExternalId, mappingType: 'UNIFIED' } }
      ),
      memberIdService.commitIdentityReservation({
        tenantId,
        numericId: item.originalExternalId,
        targetId: oid,
      }),
    ]);

    const numVal = Number(item.originalExternalId);
    if (Number.isFinite(numVal) && numVal > maxRestoredNumericId) {
      maxRestoredNumericId = numVal;
    }

    await PlatformAuditLog.create({
      actorUserId: adminUser?._id || null,
      actorRole: adminUser?.role || 'ADMIN',
      action: 'MIGRATION_LEGACY_ID_RECOVERY',
      targetEntity: 'ClientProfile',
      targetId: String(oid),
      tenantId,
      previousState: { clientId: item.currentClientId, biometricPin: item.currentBiometricPin },
      newState: { clientId: item.originalExternalId, biometricPin: item.originalExternalId },
      reason: 'Restored original external member ID after policy update',
    });

    updatedCount += 1;
    results.push({
      profileId: String(oid),
      name: item.name,
      previousClientId: item.currentClientId,
      restoredClientId: item.originalExternalId,
      status: 'RESTORED',
    });
  }

  if (maxRestoredNumericId > 0) {
    await memberIdService.advanceMemberIdSequence({ tenantId, minSequence: maxRestoredNumericId }).catch(() => {});
  }

  return { updatedCount, skippedCount, results };
}

async function previewEmployeePinRecovery({ tenantId, branchId = null }) {
  const Employee = require('../models/Employee');
  const MigrationStagingRecord = require('../models/MigrationStagingRecord');
  const empFilter = { tenantId, isDeleted: { $ne: true } };
  if (branchId && mongoose.Types.ObjectId.isValid(String(branchId))) {
    empFilter.branchId = new mongoose.Types.ObjectId(String(branchId));
  }

  const [employees, stagingRecs, mappings, enrollments] = await Promise.all([
    Employee.find(empFilter)
      .select('_id employeeId legacyEmployeeId fullName branchId biometricUserId assignedDeviceId assignedDeviceIds migrationMetadata')
      .lean(),
    MigrationStagingRecord.find({
      tenantId,
      category: 'EMPLOYEES',
      executionStatus: 'PROCESSED',
      createdTargetModel: 'Employee',
    })
      .select('createdTargetId normalizedData rawRow')
      .lean(),
    BiometricUserMapping.find({ tenantId, status: 'ACTIVE' })
      .select('deviceId biometricUserId subjectType employeeId clientProfileId')
      .lean(),
    BiometricEnrollment.find({ tenantId, status: { $nin: ['REVOKED', 'REJECTED', 'FAILED'] } })
      .select('assignedDeviceId biometricUserId subjectType employeeId clientProfileId')
      .lean(),
  ]);

  const stagingByEmpId = new Map();
  for (const r of stagingRecs) {
    if (r.createdTargetId) stagingByEmpId.set(String(r.createdTargetId), r);
  }

  const items = [];
  for (const emp of employees) {
    const stg = stagingByEmpId.get(String(emp._id));
    const recoveredPin = String(
      stg?.normalizedData?.biometricPin ||
      stg?.normalizedData?.proposedBiometricPin ||
      emp.migrationMetadata?.sourceBiometricPin ||
      ''
    ).trim();
    const currentPin = String(emp.biometricUserId || '').trim();

    if (!recoveredPin || currentPin === recoveredPin) continue;

    // Check conflicts across active mappings & enrollments
    const devIds = new Set([
      ...(emp.assignedDeviceId ? [String(emp.assignedDeviceId)] : []),
      ...((emp.assignedDeviceIds || []).map((id) => String(id))),
    ]);
    const conflicts = [];
    for (const m of mappings) {
      if (String(m.biometricUserId || '').trim() === recoveredPin) {
        const sameEmp = m.subjectType === 'EMPLOYEE' && String(m.employeeId) === String(emp._id);
        if (!sameEmp && (devIds.size === 0 || devIds.has(String(m.deviceId)))) {
          conflicts.push(`PIN ${recoveredPin} is already mapped to another user on device ${m.deviceId}.`);
        }
      }
    }
    for (const e of enrollments) {
      if (String(e.biometricUserId || '').trim() === recoveredPin) {
        const sameEmp = e.subjectType === 'EMPLOYEE' && String(e.employeeId) === String(emp._id);
        if (!sameEmp && (devIds.size === 0 || devIds.has(String(e.assignedDeviceId)))) {
          conflicts.push(`PIN ${recoveredPin} has an active enrollment for another user.`);
        }
      }
    }

    items.push({
      employeeDbId: String(emp._id),
      employeeId: emp.employeeId,
      name: emp.fullName,
      currentPin,
      recoveredOriginalPin: recoveredPin,
      assignedDeviceIds: Array.from(devIds),
      conflictStatus: conflicts.length > 0 ? 'CONFLICT' : 'READY',
      conflictReason: conflicts[0] || '',
    });
  }

  return {
    totalCandidates: items.length,
    readyCount: items.filter((i) => i.conflictStatus === 'READY').length,
    conflictCount: items.filter((i) => i.conflictStatus === 'CONFLICT').length,
    items,
  };
}

async function applyEmployeePinRecovery({ tenantId, employeeIds = [], adminUser = null }) {
  const Employee = require('../models/Employee');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
  const { deviceSupportsAlphanumericPin } = require('./biometricDeviceService');
  const { syncEnrollmentDeviceUser } = require('./biometricDeviceSyncService');
  const { findSupportedModel } = require('./biometricAdapters/deviceCatalog');
  const deviceSupportsRemoteUserSync = (dev) =>
    Boolean(
      dev?.supportsRemoteEnrollment ||
        dev?.capabilities?.supportsRemoteUserSync ||
        findSupportedModel(dev?.manufacturer, dev?.model)?.capabilities?.supportsRemoteUserSync
    );

  const preview = await previewEmployeePinRecovery({ tenantId });
  const targetSet = new Set((employeeIds || []).map((id) => String(id)));
  const selected = preview.items.filter((i) => i.conflictStatus === 'READY' && (targetSet.size === 0 || targetSet.has(i.employeeDbId)));

  let updatedCount = 0;
  const results = [];

  for (const item of selected) {
    const emp = await Employee.findOne({ _id: item.employeeDbId, tenantId });
    if (!emp) continue;

    const oldPin = item.currentPin;
    const newPin = item.recoveredOriginalPin;
    const devIds = item.assignedDeviceIds || [];
    const devices = devIds.length > 0
      ? await BiometricDevice.find({ _id: { $in: devIds }, tenantId, isDeleted: { $ne: true } })
      : [];

    // 1. Queue deletion for the incorrect auto-assigned numeric PIN on devices
    if (oldPin && oldPin !== newPin) {
      for (const dev of devices) {
        if (dev.communicationProtocol === 'ADMS' && deviceSupportsRemoteUserSync(dev)) {
          await BiometricDeviceCommand.create({
            tenantId,
            deviceId: dev._id,
            branchId: dev.branchId,
            commandId: `RECDEL-${oldPin}-${Date.now().toString(36)}`,
            commandType: 'DATA_DELETE_USERINFO',
            commandPayload: `DATA DELETE USERINFO PIN=${oldPin}`,
            targetPin: oldPin,
            accessControlAction: 'DELETE_USER',
            status: 'PENDING',
            createdBy: adminUser?._id || null,
          });
        }
      }
    }

    // 2. Restore original PIN on Employee, BiometricEnrollment, and BiometricUserMapping (preserving Attendance/payroll links)
    emp.biometricUserId = newPin;
    emp.biometricEnrollmentStatus = 'PENDING_VERIFICATION';
    emp.biometricError = '';
    await emp.save();

    await Promise.all([
      BiometricEnrollment.updateMany(
        { tenantId, employeeId: emp._id },
        { $set: { biometricUserId: newPin, deviceUserSyncStatus: 'PENDING' } }
      ),
      BiometricUserMapping.updateMany(
        { tenantId, employeeId: emp._id },
        { $set: { biometricUserId: newPin } }
      ),
    ]);

    // 3. Re-sync restored PIN to compatible devices (or report DEVICE_PIN_INCOMPATIBLE)
    const deviceStatuses = [];
    for (const dev of devices) {
      if (/[A-Za-z]/.test(newPin) && !deviceSupportsAlphanumericPin(dev)) {
        deviceStatuses.push({ deviceId: String(dev._id), status: 'DEVICE_PIN_INCOMPATIBLE' });
        continue;
      }
      const enr = await BiometricEnrollment.findOne({ tenantId, employeeId: emp._id, assignedDeviceId: dev._id });
      if (enr) {
        await syncEnrollmentDeviceUser({
          enrollment: enr,
          device: dev,
          subject: emp,
          adminUser,
          forceRetry: true,
        }).catch(() => {});
        deviceStatuses.push({ deviceId: String(dev._id), status: 'QUEUED' });
      }
    }

    await PlatformAuditLog.create({
      actorUserId: adminUser?._id || null,
      actorRole: adminUser?.role || 'ADMIN',
      action: 'EMPLOYEE_PIN_RECOVERY',
      targetEntity: 'Employee',
      targetId: String(emp._id),
      tenantId,
      previousState: { biometricUserId: oldPin },
      newState: { biometricUserId: newPin },
      reason: 'Recovered original employee biometric PIN from migration metadata/staging.',
    });

    updatedCount += 1;
    results.push({
      employeeDbId: String(emp._id),
      name: emp.fullName,
      previousPin: oldPin,
      restoredPin: newPin,
      deviceStatuses,
      status: 'RESTORED',
    });
  }

  return { updatedCount, results };
}

module.exports = {
  previewLegacyIdRecovery,
  applyLegacyIdRecovery,
  previewEmployeePinRecovery,
  applyEmployeePinRecovery,
};
