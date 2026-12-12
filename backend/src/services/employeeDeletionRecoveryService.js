const mongoose = require('mongoose');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const MigrationStagingRecord = require('../models/MigrationStagingRecord');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const { getDeviceConnectivityInfo, deviceSupportsAlphanumericPin } = require('./biometricDeviceService');
const { findSupportedModel } = require('./biometricAdapters/deviceCatalog');

const deviceSupportsRemoteUserSync = (dev) =>
  Boolean(
    dev?.supportsRemoteEnrollment ||
      dev?.capabilities?.supportsRemoteUserSync ||
      findSupportedModel(dev?.manufacturer, dev?.model)?.capabilities?.supportsRemoteUserSync
  );

/**
 * Verifies that a PIN on a device is NOT assigned to any active member or active employee
 * before allowing deletion recovery.
 */
const verifyPinSafeToDelete = async ({ tenantId, deviceId, pin }) => {
  const cleanPin = String(pin || '').trim();
  if (!cleanPin) return { safe: false, reason: 'Missing biometric PIN.' };

  const [activeMappings, activeEnrollments, activeEmp, activeClient] = await Promise.all([
    BiometricUserMapping.find({
      deviceId,
      biometricUserId: cleanPin,
      status: 'ACTIVE',
    })
      .select('subjectType employeeId clientProfileId')
      .lean(),
    BiometricEnrollment.find({
      tenantId,
      assignedDeviceId: deviceId,
      biometricUserId: cleanPin,
      status: { $nin: ['REVOKED', 'REJECTED', 'FAILED'] },
    })
      .select('subjectType employeeId clientProfileId')
      .lean(),
    Employee.findOne({
      tenantId,
      biometricUserId: cleanPin,
      isDeleted: { $ne: true },
    })
      .select('_id fullName')
      .lean(),
    ClientProfile.findOne({
      tenantId,
      clientId: cleanPin,
      isDeleted: { $ne: true },
      status: { $ne: 'DELETED' },
    })
      .select('_id name fullName')
      .lean(),
  ]);

  if (activeEmp) {
    return { safe: false, reason: `PIN ${cleanPin} is assigned to active employee ${activeEmp.fullName}.` };
  }

  for (const m of activeMappings) {
    if (m.subjectType === 'CLIENT' && m.clientProfileId) {
      const c = await ClientProfile.findById(m.clientProfileId).select('isDeleted status name fullName').lean();
      if (c && !c.isDeleted && c.status !== 'DELETED') {
        return { safe: false, reason: `PIN ${cleanPin} is mapped to active member ${c.fullName || c.name || 'Client'}.` };
      }
    }
    if (m.subjectType === 'EMPLOYEE' && m.employeeId) {
      const e = await Employee.findById(m.employeeId).select('isDeleted fullName').lean();
      if (e && !e.isDeleted) {
        return { safe: false, reason: `PIN ${cleanPin} is mapped to active employee ${e.fullName}.` };
      }
    }
  }

  for (const enr of activeEnrollments) {
    if (enr.subjectType === 'CLIENT' && enr.clientProfileId) {
      const c = await ClientProfile.findById(enr.clientProfileId).select('isDeleted status name fullName').lean();
      if (c && !c.isDeleted && c.status !== 'DELETED') {
        return { safe: false, reason: `PIN ${cleanPin} has an active enrollment for member ${c.fullName || c.name || 'Client'}.` };
      }
    }
    if (enr.subjectType === 'EMPLOYEE' && enr.employeeId) {
      const e = await Employee.findById(enr.employeeId).select('isDeleted fullName').lean();
      if (e && !e.isDeleted) {
        return { safe: false, reason: `PIN ${cleanPin} has an active enrollment for employee ${e.fullName}.` };
      }
    }
  }

  // Also ensure clientId doesn't match an active member mapped to this device
  if (activeClient && activeMappings.some((m) => String(m.clientProfileId) === String(activeClient._id))) {
    return { safe: false, reason: `PIN ${cleanPin} belongs to active member ${activeClient.fullName || activeClient.name}.` };
  }

  return { safe: true, reason: '' };
};

/**
 * Lists all failed, expired, pending, stale-acknowledged, and orphaned employee biometric deletions.
 */
const listFailedEmployeeDeletions = async ({ tenantId, branchId = null } = {}) => {
  const devFilter = { tenantId, isDeleted: { $ne: true } };
  if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(String(branchId))) {
    devFilter.branchId = new mongoose.Types.ObjectId(String(branchId));
  }

  const devices = await BiometricDevice.find(devFilter).lean();
  const deviceById = new Map(devices.map((d) => [String(d._id), d]));
  const deviceIds = devices.map((d) => d._id);

  const [deleteCmds, allEmployees, activeMappings, auditDeletions, stagedStaff] = await Promise.all([
    BiometricDeviceCommand.find({
      tenantId,
      deviceId: { $in: deviceIds },
      $or: [{ commandType: 'DATA_DELETE_USERINFO' }, { accessControlAction: 'DELETE_USER' }],
      status: { $in: ['FAILED', 'EXPIRED', 'PENDING', 'SENT', 'ACKNOWLEDGED'] },
    })
      .sort({ createdAt: -1 })
      .limit(250)
      .lean(),
    Employee.find({ tenantId })
      .select('_id employeeId fullName biometricUserId isDeleted deletedAt')
      .lean(),
    BiometricUserMapping.find({ tenantId, deviceId: { $in: deviceIds }, status: 'ACTIVE' })
      .select('deviceId biometricUserId subjectType')
      .lean(),
    PlatformAuditLog.find({
      tenantId,
      action: { $in: ['EMPLOYEE_PIN_RECOVERY', 'EMPLOYEE_DELETED', 'EMPLOYEE_PERMANENTLY_DELETED'] },
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
    MigrationStagingRecord.find({
      tenantId,
      category: 'EMPLOYEES',
      executionStatus: 'PROCESSED',
    })
      .select('createdTargetId normalizedData')
      .lean(),
  ]);

  const empById = new Map(allEmployees.map((e) => [String(e._id), e]));
  const empByPin = new Map();
  for (const e of allEmployees) {
    if (e.biometricUserId) empByPin.set(String(e.biometricUserId).trim(), e);
  }
  const stagedByPin = new Map();
  for (const s of stagedStaff) {
    const p = String(s.normalizedData?.biometricPin || s.normalizedData?.proposedBiometricPin || '').trim();
    if (p) stagedByPin.set(p, s);
  }

  const items = [];
  const seenDevicePins = new Set();

  for (const cmd of deleteCmds) {
    const dev = deviceById.get(String(cmd.deviceId));
    if (!dev) continue;
    const pin = String(cmd.targetPin || '').trim();
    if (!pin) continue;

    const discoveredSet = new Set(
      (dev.discoveredUsers || []).map((u) => String(u.pin || u.biometricUserId || '').trim())
    );
    const stillOnDevice = discoveredSet.has(pin);

    // Only include ACKNOWLEDGED commands if the user was subsequently detected still present on the device
    if (cmd.status === 'ACKNOWLEDGED' && !stillOnDevice) {
      continue;
    }

    const emp =
      (cmd.employeeId && empById.get(String(cmd.employeeId))) ||
      empByPin.get(pin) ||
      null;

    // Skip client deletions unless metadata/subjectType indicates employee
    if (cmd.subjectType === 'CLIENT') continue;
    if (!cmd.subjectType && !emp && !cmd.metadata?.employeeName && !stagedByPin.has(pin)) continue;

    const safety = await verifyPinSafeToDelete({ tenantId, deviceId: dev._id, pin });
    const conn = getDeviceConnectivityInfo(dev);

    let derivedStatus = cmd.status;
    if (cmd.status === 'ACKNOWLEDGED' && stillOnDevice) derivedStatus = 'STILL_PRESENT_AFTER_ACK';
    else if (cmd.status === 'PENDING') derivedStatus = conn.isOnline ? 'PENDING_DELETION' : 'DEVICE_OFFLINE';
    else if (cmd.status === 'SENT') derivedStatus = 'DELETION_IN_PROGRESS';

    const employeeName =
      cmd.metadata?.employeeName ||
      emp?.fullName ||
      stagedByPin.get(pin)?.normalizedData?.fullName ||
      'Permanently Deleted Employee';

    seenDevicePins.add(`${dev._id}:${pin}`);
    items.push({
      id: String(cmd._id),
      commandId: cmd.commandId,
      source: 'COMMAND',
      employeeId: emp ? String(emp._id) : cmd.employeeId ? String(cmd.employeeId) : null,
      employeeDeletedPermanently: !emp,
      employeeName,
      actualPin: pin,
      deviceId: String(dev._id),
      deviceName: dev.deviceName,
      deviceSerial: dev.serialNumber,
      deviceStatus: conn.connectivityState,
      deletionDate: cmd.metadata?.deletionDate || emp?.deletedAt || cmd.createdAt,
      failureReason:
        cmd.status === 'ACKNOWLEDGED' && stillOnDevice
          ? 'Device acknowledged deletion previously, but user PIN still appears in device discovery.'
          : cmd.error || (cmd.status === 'EXPIRED' ? 'Deletion command expired while device was offline.' : ''),
      retryCount: cmd.retryCount || 0,
      maxRetries: cmd.maxRetries || 3,
      status: derivedStatus,
      isSafeToDelete: safety.safe,
      safetyReason: safety.reason,
      eligibleForRetry:
        safety.safe &&
        ['FAILED', 'EXPIRED', 'STILL_PRESENT_AFTER_ACK', 'DEVICE_OFFLINE'].includes(derivedStatus),
    });
  }

  // Detect orphaned biometric users in device.discoveredUsers belonging to deleted/recovered employees
  const activeKeySet = new Set(activeMappings.map((m) => `${m.deviceId}:${String(m.biometricUserId || '').trim()}`));
  for (const dev of devices) {
    const conn = getDeviceConnectivityInfo(dev);
    for (const u of dev.discoveredUsers || []) {
      const pin = String(u.pin || u.biometricUserId || '').trim();
      if (!pin) continue;
      const key = `${dev._id}:${pin}`;
      if (seenDevicePins.has(key) || activeKeySet.has(key)) continue;

      const deletedEmp = allEmployees.find((e) => e.isDeleted && String(e.biometricUserId || '').trim() === pin);
      const recoveredAudit = auditDeletions.find((a) => String(a.previousState?.biometricUserId || '').trim() === pin);
      if (!deletedEmp && !recoveredAudit) continue;

      const safety = await verifyPinSafeToDelete({ tenantId, deviceId: dev._id, pin });
      if (!safety.safe) continue;

      items.push({
        id: `orphan:${dev._id}:${pin}`,
        commandId: null,
        source: 'ORPHANED_DISCOVERY',
        employeeId: deletedEmp ? String(deletedEmp._id) : null,
        employeeDeletedPermanently: !deletedEmp,
        employeeName: deletedEmp?.fullName || u.name || 'Deleted / Recovered Employee',
        actualPin: pin,
        deviceId: String(dev._id),
        deviceName: dev.deviceName,
        deviceSerial: dev.serialNumber,
        deviceStatus: conn.connectivityState,
        deletionDate: deletedEmp?.deletedAt || recoveredAudit?.createdAt || null,
        failureReason: 'Orphaned device user detected on terminal after employee deletion or PIN recovery.',
        retryCount: 0,
        maxRetries: 3,
        status: 'ORPHANED_DEVICE_USER',
        isSafeToDelete: true,
        safetyReason: '',
        eligibleForRetry: true,
      });
    }
  }

  return {
    total: items.length,
    eligibleCount: items.filter((i) => i.eligibleForRetry).length,
    items,
  };
};

/**
 * Retries failed/expired/stale-acknowledged/orphaned employee biometric deletion commands safely.
 */
const retryEmployeeDeletionCommands = async ({
  tenantId,
  commandIds = [],
  orphanedItems = [],
  retryAllEligible = false,
  adminUser = null,
} = {}) => {
  const list = await listFailedEmployeeDeletions({ tenantId });
  const idSet = new Set((commandIds || []).map((id) => String(id)));
  const orphanSet = new Set((orphanedItems || []).map((o) => `${o.deviceId}:${o.actualPin}`));

  const targets = list.items.filter((item) => {
    if (!item.isSafeToDelete) return false;
    if (retryAllEligible) return item.eligibleForRetry;
    if (item.source === 'COMMAND') return idSet.has(item.id);
    return idSet.has(item.id) || orphanSet.has(`${item.deviceId}:${item.actualPin}`);
  });

  let queued = 0;
  let skipped = 0;
  const results = [];

  for (const item of targets) {
    const dev = await BiometricDevice.findOne({ _id: item.deviceId, tenantId, isDeleted: { $ne: true } }).lean();
    if (!dev || dev.communicationProtocol !== 'ADMS' || !deviceSupportsRemoteUserSync(dev)) {
      skipped += 1;
      results.push({ id: item.id, pin: item.actualPin, status: 'UNSUPPORTED_HARDWARE' });
      continue;
    }
    if (/[A-Za-z]/.test(item.actualPin) && !deviceSupportsAlphanumericPin(dev)) {
      skipped += 1;
      results.push({ id: item.id, pin: item.actualPin, status: 'DEVICE_PIN_INCOMPATIBLE' });
      continue;
    }

    // Cancel any stale provisioning commands for this PIN so deleted employee cannot be recreated
    await Promise.all([
      item.employeeId
        ? BiometricDeviceSyncJob.updateMany(
            { employeeId: item.employeeId, status: { $in: ['PENDING', 'SENT', 'QUEUED'] } },
            { $set: { status: 'CANCELLED', failureReason: 'Cancelled during deletion recovery.' } }
          )
        : Promise.resolve(),
      BiometricDeviceCommand.updateMany(
        {
          deviceId: dev._id,
          targetPin: item.actualPin,
          accessControlAction: { $ne: 'DELETE_USER' },
          status: { $in: ['PENDING', 'SENT'] },
        },
        { $set: { status: 'CANCELLED', error: 'Cancelled during employee deletion recovery.' } }
      ),
    ]);

    // Check if an active PENDING/SENT deletion command already exists
    const existingPendingDel = await BiometricDeviceCommand.findOne({
      deviceId: dev._id,
      commandType: 'DATA_DELETE_USERINFO',
      targetPin: item.actualPin,
      status: { $in: ['PENDING', 'SENT'] },
    }).lean();
    if (existingPendingDel && item.status !== 'STILL_PRESENT_AFTER_ACK') {
      skipped += 1;
      results.push({ id: item.id, pin: item.actualPin, status: 'ALREADY_QUEUED', commandId: existingPendingDel.commandId });
      continue;
    }

    if (item.source === 'COMMAND' && mongoose.Types.ObjectId.isValid(item.id)) {
      await BiometricDeviceCommand.updateOne(
        { _id: item.id },
        {
          $set: {
            status: 'SUPERSEDED',
            error: 'Superseded by administrator deletion recovery retry.',
          },
        }
      );
    }

    const commandId = `DELREC-${item.actualPin}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    await BiometricDeviceCommand.create({
      tenantId,
      deviceId: dev._id,
      branchId: dev.branchId,
      commandId,
      commandType: 'DATA_DELETE_USERINFO',
      commandPayload: `DATA DELETE USERINFO PIN=${item.actualPin}`,
      targetPin: item.actualPin,
      accessControlAction: 'DELETE_USER',
      subjectType: 'EMPLOYEE',
      employeeId: item.employeeId || null,
      retryCount: (item.retryCount || 0) + 1,
      metadata: {
        employeeName: item.employeeName,
        deletionDate: item.deletionDate,
        recoveredFromCommandId: item.commandId || null,
      },
      status: 'PENDING',
      createdBy: adminUser?._id || null,
    });

    queued += 1;
    results.push({
      id: item.id,
      pin: item.actualPin,
      deviceName: dev.deviceName,
      commandId,
      status: 'PENDING_DELETION',
    });
  }

  return { queued, skipped, results };
};

/**
 * Automatically re-queues eligible EXPIRED/FAILED deletion commands when an offline device reconnects.
 */
const requeueOfflineDeviceDeletions = async (deviceId) => {
  const dev = await BiometricDevice.findById(deviceId).lean();
  if (!dev || dev.isDeleted || dev.communicationProtocol !== 'ADMS' || !deviceSupportsRemoteUserSync(dev)) {
    return { requeued: 0 };
  }

  const staleDeletions = await BiometricDeviceCommand.find({
    deviceId: dev._id,
    commandType: 'DATA_DELETE_USERINFO',
    status: { $in: ['EXPIRED', 'FAILED'] },
    $expr: { $lt: ['$retryCount', '$maxRetries'] },
  }).lean();

  let requeued = 0;
  for (const cmd of staleDeletions) {
    const pin = String(cmd.targetPin || '').trim();
    if (!pin) continue;
    const safety = await verifyPinSafeToDelete({ tenantId: dev.tenantId, deviceId: dev._id, pin });
    if (!safety.safe) continue;

    const alreadyQueued = await BiometricDeviceCommand.findOne({
      deviceId: dev._id,
      commandType: 'DATA_DELETE_USERINFO',
      targetPin: pin,
      status: { $in: ['PENDING', 'SENT'] },
    }).lean();
    if (alreadyQueued) continue;

    await BiometricDeviceCommand.updateOne(
      { _id: cmd._id },
      { $set: { status: 'SUPERSEDED', error: 'Re-queued on device reconnect.' } }
    );

    const newCmdId = `DELR-${pin}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    await BiometricDeviceCommand.create({
      tenantId: dev.tenantId,
      deviceId: dev._id,
      branchId: dev.branchId,
      commandId: newCmdId,
      commandType: 'DATA_DELETE_USERINFO',
      commandPayload: `DATA DELETE USERINFO PIN=${pin}`,
      targetPin: pin,
      accessControlAction: 'DELETE_USER',
      subjectType: cmd.subjectType || 'EMPLOYEE',
      employeeId: cmd.employeeId || null,
      retryCount: (cmd.retryCount || 0) + 1,
      maxRetries: cmd.maxRetries || 3,
      metadata: cmd.metadata || null,
      status: 'PENDING',
    });
    requeued += 1;
  }

  return { requeued };
};

module.exports = {
  verifyPinSafeToDelete,
  listFailedEmployeeDeletions,
  retryEmployeeDeletionCommands,
  requeueOfflineDeviceDeletions,
};
