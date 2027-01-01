const biometricDeviceService = require('../services/biometricDeviceService');
const biometricEnrollmentService = require('../services/biometricEnrollmentService');
const biometricSetupService = require('../services/biometricSetupService');
const dashboardCache = require('../utils/dashboardCache');
const { recordAuditEvent } = require('../services/employeeAuditService');

const getScopedQuery = (req) => {
  const adminBranch = req.user?.branchId?._id || req.user?.branchId;
  const scoped = { ...req.query };
  if (req.tenantId) scoped.tenantId = String(req.tenantId);
  if (adminBranch) scoped.branchId = String(adminBranch);
  return scoped;
};

const getDevices = async (req, res, next) => {
  try {
    const data = await biometricDeviceService.getDevicesOverview(getScopedQuery(req));
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const registerDevice = async (req, res, next) => {
  try {
    biometricDeviceService.assertAdminBranchAccess(req.user, req.body?.branchId);
    const device = await biometricDeviceService.registerDevice(req.body, req.user);
    dashboardCache.invalidateAdminDashboards(device?.tenantId || req.tenantId);
    try {
      await recordAuditEvent({
        req,
        action: 'BIOMETRIC_DEVICE_REGISTERED',
        module: 'BIOMETRIC_ATTENDANCE',
        targetEntity: 'BiometricDevice',
        targetId: device._id,
        branchId: device.branchId?._id || device.branchId,
        targetName: device.deviceName,
        newValues: {
          deviceName: device.deviceName,
          serialNumber: device.serialNumber,
          manufacturer: device.manufacturer,
          model: device.model,
          connectionType: device.connectionType,
          devicePurpose: device.devicePurpose,
        },
        reason: 'Biometric device registered',
      });
    } catch (_) {
      // non-blocking audit write
    }
    res.status(201).json({
      success: true,
      message: `${device.deviceName} registered successfully.`,
      device,
    });
  } catch (err) {
    next(err);
  }
};

const getDeviceDetails = async (req, res, next) => {
  try {
    const data = await biometricDeviceService.getDeviceDetails(req.params.id);
    if (req.tenantId && String(data.device?.tenantId || '') !== String(req.tenantId)) {
      return res.status(403).json({ success: false, message: 'Forbidden: device belongs to a different gym tenant.' });
    }
    biometricDeviceService.assertAdminBranchAccess(req.user, data.device?.branchId?._id || data.device?.branchId);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const updateDevice = async (req, res, next) => {
  try {
    const result = await biometricDeviceService.updateDevice(req.params.id, req.body, req.user);
    const isReplaced = Boolean(result?.replaced);
    const device = result?.device || result;
    dashboardCache.invalidateAdminDashboards(device?.tenantId || req.tenantId);
    if (!isReplaced) {
      try {
        await recordAuditEvent({
          req,
          action: 'BIOMETRIC_DEVICE_UPDATED',
          module: 'BIOMETRIC_ATTENDANCE',
          targetEntity: 'BiometricDevice',
          targetId: device._id,
          branchId: device.branchId?._id || device.branchId,
          targetName: device.deviceName,
          newValues: {
            deviceName: device.deviceName,
            localIp: device.localIp,
            tcpPort: device.tcpPort,
            connectionType: device.connectionType,
            devicePurpose: device.devicePurpose,
            accessControlSyncEnabled: device.accessControlSyncEnabled,
          },
          reason: 'Biometric device configuration updated',
        });
      } catch (_) {
        // non-blocking audit write
      }
    }
    res.status(200).json({
      success: true,
      message: isReplaced
        ? 'Physical device replaced successfully. Old device marked REPLACED and new device activated.'
        : 'Biometric device updated successfully.',
      device,
      replaced: isReplaced,
      previousDevice: result?.previousDevice || null,
      migrationSummary: result?.migrationSummary || null,
    });
  } catch (err) {
    next(err);
  }
};

const toggleDevice = async (req, res, next) => {
  try {
    const { isActive } = req.body;
    const device = await biometricDeviceService.toggleDeviceStatus(req.params.id, isActive, req.user);
    dashboardCache.invalidateAdminDashboards(device?.tenantId || req.tenantId);
    try {
      await recordAuditEvent({
        req,
        action: device.isActive ? 'BIOMETRIC_DEVICE_ACTIVATED' : 'BIOMETRIC_DEVICE_DEACTIVATED',
        module: 'BIOMETRIC_ATTENDANCE',
        targetEntity: 'BiometricDevice',
        targetId: device._id,
        branchId: device.branchId?._id || device.branchId,
        targetName: device.deviceName,
        newValues: { isActive: device.isActive, status: device.status },
        reason: `Biometric device ${device.isActive ? 'enabled' : 'disabled'}`,
      });
    } catch (_) {
      // non-blocking audit write
    }
    res.status(200).json({
      success: true,
      message: `Device ${device.isActive ? 'enabled' : 'disabled'} successfully.`,
      device,
    });
  } catch (err) {
    next(err);
  }
};

const getDeviceDeletePreview = async (req, res, next) => {
  try {
    const preview = await biometricDeviceService.getDeviceDeletePreview(req.params.id, req.user);
    res.status(200).json({ success: true, preview });
  } catch (err) {
    next(err);
  }
};

const deleteDevice = async (req, res, next) => {
  try {
    const reason = req.body?.reason || '';
    const result = await biometricDeviceService.deleteDevice(req.params.id, req.user, {
      reason,
      req,
    });
    dashboardCache.invalidateAdminDashboards(result?.device?.tenantId || req.tenantId);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const getDeviceReplacePreview = async (req, res, next) => {
  try {
    const preview = await biometricDeviceService.getDeviceReplacePreview(req.params.id, req.user);
    res.status(200).json({ success: true, preview });
  } catch (err) {
    next(err);
  }
};

const replaceDevice = async (req, res, next) => {
  try {
    const result = await biometricDeviceService.replaceDevice(req.params.id, req.body || {}, req.user, req);
    dashboardCache.invalidateAdminDashboards(result?.device?.tenantId || req.tenantId);
    res.status(200).json({
      success: true,
      message: `Device replaced with ${result.device.serialNumber} (${result.migrationSummary.migratedCount} mappings migrated).`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const getDeviceMappings = async (req, res, next) => {
  try {
    const data = await biometricDeviceService.getDeviceMappingsPaginated(req.params.id, req.query, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const reconcileDeviceMappings = async (req, res, next) => {
  try {
    const result = await biometricDeviceService.reconcileDeviceMappings(req.params.id, req.user);
    res.status(200).json({
      success: true,
      message: `Reconciled ${result.reconciledCount} mapping(s)${result.conflictCount ? ` with ${result.conflictCount} conflict(s)` : ''}.`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const getDeviceLogs = async (req, res, next) => {
  try {
    const data = await biometricDeviceService.getDeviceLogsPaginated(req.params.id, req.query, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const testConnection = async (req, res, next) => {
  try {
    const result = await biometricDeviceService.testDeviceConnection(req.params.id, req.user);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const syncDevice = async (req, res, next) => {
  try {
    const result = await biometricDeviceService.syncDevice(req.params.id, req.user);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const mapUser = async (req, res, next) => {
  try {
    const mapping = await biometricDeviceService.mapBiometricUser(req.body, req.user);
    res.status(201).json({
      success: true,
      message: 'Biometric user mapped successfully.',
      mapping,
    });
  } catch (err) {
    next(err);
  }
};

const unmapUser = async (req, res, next) => {
  try {
    await biometricDeviceService.unmapBiometricUser(req.params.id, req.user);
    res.status(200).json({
      success: true,
      message: 'Biometric user mapping removed.',
    });
  } catch (err) {
    next(err);
  }
};

const getAttendance = async (req, res, next) => {
  try {
    const data = await biometricDeviceService.getBiometricAttendance(getScopedQuery(req));
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getEnrollmentOverview = async (req, res, next) => {
  try {
    const data = await biometricEnrollmentService.getEnrollmentOverview(getScopedQuery(req));
    res.status(200).json({ success: true, overview: data });
  } catch (err) {
    next(err);
  }
};

const listEnrollments = async (req, res, next) => {
  try {
    const data = await biometricEnrollmentService.listEnrollments(getScopedQuery(req));
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getEnrollmentDetails = async (req, res, next) => {
  try {
    const data = await biometricEnrollmentService.getEnrollmentDetails(req.params.id);
    if (req.tenantId && String(data.enrollment?.tenantId || '') !== String(req.tenantId)) {
      return res.status(403).json({ success: false, message: 'Forbidden: enrollment belongs to a different gym tenant.' });
    }
    biometricDeviceService.assertAdminBranchAccess(req.user, data.enrollment?.branchId?._id || data.enrollment?.branchId);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const completeManualEnrollment = async (req, res, next) => {
  try {
    const enrollment = await biometricEnrollmentService.completeManualEnrollment(
      { ...req.body, enrollmentId: req.params.id || req.body.enrollmentId },
      req.user
    );
    res.status(200).json({
      success: true,
      message: 'Biometric enrollment confirmed and mapped.',
      enrollment,
    });
  } catch (err) {
    next(err);
  }
};

const initiatePhysicalEnrollment = async (req, res, next) => {
  try {
    const enrollment = await biometricEnrollmentService.initiatePhysicalEnrollment(req.body, req.user);
    res.status(200).json({
      success: true,
      message: 'Physical biometric enrollment request queued. Capture face on the X2008 terminal to complete.',
      enrollment,
    });
  } catch (err) {
    next(err);
  }
};

const initiateRemoteEnrollment = async (req, res, next) => {
  try {
    const enrollment = await biometricEnrollmentService.initiateRemoteEnrollment(
      { ...req.body, enrollmentId: req.params.id || req.body.enrollmentId },
      req.user
    );
    res.status(200).json({
      success: true,
      message: 'Remote enrollment initiated. Waiting for device capture.',
      enrollment,
    });
  } catch (err) {
    next(err);
  }
};

const approveEnrollment = async (req, res, next) => {
  try {
    const enrollment = await biometricEnrollmentService.approveEnrollment(
      req.params.id,
      req.user,
      req.body
    );
    res.status(200).json({
      success: true,
      message: 'Enrollment approved and queued for physical device capture.',
      enrollment,
    });
  } catch (err) {
    next(err);
  }
};

const rejectEnrollment = async (req, res, next) => {
  try {
    const enrollment = await biometricEnrollmentService.rejectEnrollment(
      req.params.id,
      req.user,
      req.body
    );
    res.status(200).json({
      success: true,
      message: 'Enrollment request rejected.',
      enrollment,
    });
  } catch (err) {
    next(err);
  }
};

const analyzeMigration = async (req, res, next) => {
  try {
    const summary = await biometricEnrollmentService.analyzeMigration(req.body, req.user);
    res.status(200).json({ success: true, ...summary });
  } catch (err) {
    next(err);
  }
};

const getMigrationPreview = async (req, res, next) => {
  try {
    const data = await biometricEnrollmentService.getMigrationPreview(req.query, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const bulkMapMigration = async (req, res, next) => {
  try {
    const data = await biometricEnrollmentService.bulkMapDiscoveredUsers(req.body, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getDeviceCommands = async (req, res, next) => {
  try {
    const data = await biometricDeviceService.getDeviceCommands(req.params.id, req.query, req.user);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const reconcileDeviceQueue = async (req, res, next) => {
  try {
    const result = await biometricDeviceService.reconcileDeviceCommandQueue(req.params.id, req.user);
    res.status(200).json({
      success: true,
      message: `Reconciled queue: ${result.purgedStaleDiscoveries || 0} stale discovery purged, ${result.repairedMappingsQueued || 0} missing user(s) queued, ${result.supersededDuplicates} duplicate(s) superseded, ${result.cancelledObsolete} obsolete cancelled. ${result.remainingPending} pending.`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const queueDeviceCommand = async (req, res, next) => {
  try {
    const command = await biometricDeviceService.queueDeviceCommand(req.params.id, req.body, req.user);
    res.status(201).json({
      success: true,
      message: `Read-only command ${command.commandType} queued for device.`,
      command,
    });
  } catch (err) {
    next(err);
  }
};

const cancelDeviceCommand = async (req, res, next) => {
  try {
    const command = await biometricDeviceService.cancelDeviceCommand(req.params.commandId, req.user);
    res.status(200).json({ success: true, message: 'Device command cancelled.', command });
  } catch (err) {
    next(err);
  }
};

const getClientBiometricLogs = async (req, res, next) => {
  try {
    const logs = await biometricEnrollmentService.getClientBiometricLogs(req.params.clientId, getScopedQuery(req));
    res.status(200).json({ success: true, ...logs });
  } catch (err) {
    next(err);
  }
};

const confirmPhysicalFaceEnrollment = async (req, res, next) => {
  try {
    const result = await biometricEnrollmentService.confirmPhysicalFaceEnrollment(
      req.params.id,
      req.user,
      req.body || {}
    );
    res.status(200).json({
      success: true,
      message: result.idempotentReused
        ? 'Physical face enrollment was already confirmed.'
        : 'Physical face enrollment confirmed. Biometric access is now active.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const retryEnrollmentSync = async (req, res, next) => {
  try {
    const biometricDeviceSyncService = require('../services/biometricDeviceSyncService');
    const result = await biometricDeviceSyncService.retryDeviceUserSync(req.params.id, req.user);
    res.status(200).json({
      success: true,
      message: result.job?.status === 'VERIFIED' || result.job?.status === 'ACKNOWLEDGED'
        ? 'Device user sync verified.'
        : (result.job?.failureReason || 'Device user sync retry completed.'),
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const getDeviceAccessSyncStatus = async (req, res, next) => {
  try {
    const biometricAccessControlService = require('../services/biometricAccessControlService');
    const status = await biometricAccessControlService.getDeviceAccessSyncStatus(req.params.id, req.user);
    res.status(200).json({ success: true, ...status });
  } catch (err) {
    next(err);
  }
};

const reconcileDeviceAccess = async (req, res, next) => {
  try {
    const biometricAccessControlService = require('../services/biometricAccessControlService');
    const result = await biometricAccessControlService.retryPendingAccessCommands(req.params.id, req.user);
    res.status(200).json({
      success: true,
      message: `Access reconciliation completed: ${result.processed || 0} checked, ${result.queued || 0} command(s) queued.`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const verifyHardwareRelay = async (req, res, next) => {
  try {
    const BiometricDevice = require('../models/BiometricDevice');
    const BiometricDeviceLog = require('../models/BiometricDeviceLog');
    const device = await BiometricDevice.findById(req.params.id);
    if (!device) {
      return res.status(404).json({ success: false, message: 'Biometric device not found.' });
    }
    biometricDeviceService.assertAdminBranchAccess(req.user, device.branchId);
    const verified = Boolean(req.body?.verified);
    const notes = String(req.body?.notes || req.body?.evidence || '').trim();
    const testPin = String(req.body?.testPin || '9999').trim();

    if (verified && !notes) {
      return res.status(400).json({
        success: false,
        message: 'Verification notes/evidence are required when marking physical relay behavior as verified.',
      });
    }

    const now = new Date();
    device.hardwareRelayVerified = verified;
    device.hardwareRelayVerifiedAt = verified ? now : null;
    device.hardwareRelayVerifiedBy = verified ? req.user?._id || null : null;
    device.hardwareRelayVerificationNotes = verified ? notes.slice(0, 500) : '';
    device.hardwareRelayTestPin = verified ? testPin.slice(0, 32) : '';
    await device.save();

    await BiometricDeviceLog.create({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'ADMIN_ACTION',
      status: verified ? 'SUCCESS' : 'INFO',
      action: 'HARDWARE_RELAY_VERIFICATION',
      message: `Admin marked hardware relay verification as ${verified ? 'VERIFIED' : 'UNVERIFIED'} for ${device.serialNumber}.`,
      actorUserId: req.user?._id || null,
      metadata: {
        verified,
        testPin: device.hardwareRelayTestPin,
        notes: device.hardwareRelayVerificationNotes,
        verifiedAt: device.hardwareRelayVerifiedAt,
      },
    });

    res.status(200).json({
      success: true,
      message: verified
        ? 'Hardware relay behaviour marked as physically verified.'
        : 'Hardware relay verification cleared.',
      device,
    });
  } catch (err) {
    next(err);
  }
};

const startStaffEnrollment = async (req, res, next) => {
  try {
    if (!req.user || !['ADMIN', 'GYM_OWNER', 'GYM_ADMIN'].includes(String(req.user.role || '').toUpperCase())) {
      return res.status(403).json({ success: false, message: 'Admin access required.' });
    }
    const { subjectType, subjectId, deviceId, biometricUserId, reEnroll } = req.body || {};
    const result = await biometricEnrollmentService.startStaffBiometricEnrollment(
      { subjectType, subjectId, deviceId, biometricUserId, reEnroll: Boolean(reEnroll) },
      req.user
    );
    res.status(result.initiated ? 201 : 200).json({
      success: true,
      message: result.idempotentReused
        ? result.reason === 'ALREADY_ENROLLED'
          ? 'Subject is already biometrically enrolled.'
          : 'Biometric enrollment is already in progress.'
        : 'Biometric enrollment initiated. Complete physical enrollment at the X2008 terminal.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const cancelStaffEnrollment = async (req, res, next) => {
  try {
    if (!req.user || !['ADMIN', 'GYM_OWNER', 'GYM_ADMIN'].includes(String(req.user.role || '').toUpperCase())) {
      return res.status(403).json({ success: false, message: 'Admin access required.' });
    }
    const { enrollmentId, subjectType, subjectId } = req.body || {};
    const result = await biometricEnrollmentService.cancelStaffBiometricEnrollment(
      { enrollmentId, subjectType, subjectId },
      req.user
    );
    res.status(200).json({
      success: true,
      message: result.restoredPrevious
        ? 'Re-enrollment cancelled. Previous verified biometric enrollment restored.'
        : 'Biometric enrollment cancelled.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const getStaffBiometricStatus = async (req, res, next) => {
  try {
    const data = await biometricEnrollmentService.getStaffBiometricStatus(
      { subjectType: req.params.subjectType, subjectId: req.params.subjectId },
      req.user
    );
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getSupportedModels = async (req, res, next) => {
  try {
    const { getOrSetDomain } = require('../services/cacheRegistry');
    const data = await getOrSetDomain(
      'BIOMETRIC_CATALOG',
      { tenantId: 'GLOBAL', branchScope: 'ALL', params: { type: 'supported-models' } },
      () => Promise.resolve(biometricDeviceService.getSupportedDeviceCatalog())
    );
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getSetupGuide = async (req, res, next) => {
  try {
    const guide = biometricDeviceService.getDeviceSetupGuide(req.query || {});
    res.status(200).json({ success: true, guide });
  } catch (err) {
    next(err);
  }
};

const saveOnboardingStep = async (req, res, next) => {
  try {
    const device = await biometricDeviceService.saveDeviceOnboardingStep(req.params.id, req.body || {}, req.user);
    res.status(200).json({ success: true, device });
  } catch (err) {
    next(err);
  }
};

const activateDevice = async (req, res, next) => {
  try {
    const device = await biometricDeviceService.activateDevice(req.params.id, req.user);
    res.status(200).json({
      success: true,
      message: `${device.deviceName} activated successfully.`,
      device,
    });
  } catch (err) {
    next(err);
  }
};

const getDeviceHealth = async (req, res, next) => {
  try {
    const health = await biometricDeviceService.getDeviceHealthAndDiagnostics(req.params.id, req.user);
    res.status(200).json({ success: true, health });
  } catch (err) {
    next(err);
  }
};

const getSetupContext = async (req, res, next) => {
  try {
    const data = await biometricSetupService.getSetupContext({
      tenantId: req.tenantId,
      actorUser: req.user,
      requestedBranchId: req.query.branchId || null,
    });
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const listPendingDevices = async (req, res, next) => {
  try {
    if (req.query.branchId) {
      biometricDeviceService.assertAdminBranchAccess(req.user, req.query.branchId);
    }
    const pendingDevices = await biometricSetupService.listPendingDevices({
      tenantId: req.tenantId,
      branchId: req.query.branchId || null,
      bridgeId: req.query.bridgeId || null,
    });
    res.status(200).json({ success: true, pendingDevices });
  } catch (err) {
    next(err);
  }
};

const dismissPendingDevice = async (req, res, next) => {
  try {
    const doc = await biometricSetupService.dismissPendingDevice({
      tenantId: req.tenantId,
      pendingId: req.params.id,
    });
    res.status(200).json({ success: true, pendingDevice: doc });
  } catch (err) {
    next(err);
  }
};

const registerDeviceAssisted = async (req, res, next) => {
  try {
    if (req.body?.branchId) {
      biometricDeviceService.assertAdminBranchAccess(req.user, req.body.branchId);
    }
    const device = await biometricSetupService.registerDeviceAssisted({
      payload: req.body,
      adminUser: req.user,
      tenantId: req.tenantId,
    });
    res.status(201).json({
      success: true,
      message: `${device.deviceName} registered successfully.`,
      device,
    });
  } catch (err) {
    next(err);
  }
};

const verifyDeviceSetup = async (req, res, next) => {
  try {
    const verification = await biometricSetupService.verifyDeviceSetup({
      deviceId: req.params.id,
      tenantId: req.tenantId,
      actorUser: req.user,
    });
    res.status(200).json({ success: true, ...verification });
  } catch (err) {
    next(err);
  }
};

const verifyEnrollmentStatus = async (req, res, next) => {
  try {
    const result = await biometricDeviceService.verifyAndReconcileEnrollment(req.body || {}, req.user);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const bulkVerifyEnrollmentStatus = async (req, res, next) => {
  try {
    const result = await biometricDeviceService.bulkVerifyEnrollments(req.body || {}, req.user);
    res.status(200).json({
      success: true,
      message: `Checked ${result.total} user(s): ${result.verifiedCount} verified, ${result.queuedCount} device query queued.`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const listFailedEmployeeDeletionsHandler = async (req, res, next) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const { listFailedEmployeeDeletions } = require('../services/employeeDeletionRecoveryService');
    const result = await listFailedEmployeeDeletions({
      tenantId,
      branchId: req.query.branchId || null,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const retryFailedEmployeeDeletionsHandler = async (req, res, next) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const { retryEmployeeDeletionCommands } = require('../services/employeeDeletionRecoveryService');
    const result = await retryEmployeeDeletionCommands({
      tenantId,
      commandIds: Array.isArray(req.body?.commandIds) ? req.body.commandIds : [],
      orphanedItems: Array.isArray(req.body?.orphanedItems) ? req.body.orphanedItems : [],
      retryAllEligible: Boolean(req.body?.retryAllEligible),
      adminUser: req.user,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const getReconciledDeviceUsersHandler = async (req, res, next) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const { getReconciledDeviceUsers } = require('../services/deviceUserInventoryService');
    const result = await getReconciledDeviceUsers({
      deviceId: req.params.id,
      tenantId,
      search: req.query.search || '',
      status: req.query.status || 'ALL',
      page: req.query.page || 1,
      limit: req.query.limit || 25,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const fetchFreshDeviceUsersHandler = async (req, res, next) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const { fetchFreshDeviceUsers } = require('../services/deviceUserInventoryService');
    const result = await fetchFreshDeviceUsers({
      deviceId: req.params.id,
      tenantId,
      adminUser: req.user,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const deletePhysicalDeviceUsersHandler = async (req, res, next) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const { deletePhysicalDeviceUsers } = require('../services/deviceUserInventoryService');
    const result = await deletePhysicalDeviceUsers({
      deviceId: req.params.id,
      tenantId,
      pins: Array.isArray(req.body?.pins) ? req.body.pins : [],
      allowUnlinked: Boolean(req.body?.allowUnlinked),
      confirmed: Boolean(req.body?.confirmed),
      adminUser: req.user,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const commandCenterService = require('../services/biometricCommandCenterService');

const getCommandCenterOverviewHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.getCommandCenterOverview({
      tenantId,
      branchId: req.query.branchId || null,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const listCommandCenterCommandsHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.listCommands({
      tenantId,
      branchId: req.query.branchId || null,
      deviceId: req.query.deviceId || null,
      status: req.query.status || 'ALL',
      commandType: req.query.commandType || 'ALL',
      source: req.query.source || 'ALL',
      queueScope: req.query.queueScope || 'ALL',
      search: req.query.search || '',
      page: req.query.page || 1,
      limit: req.query.limit || 25,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const getCommandCenterDetailHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.getCommandDetail({
      tenantId,
      id: req.params.id,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const listCommandCenterQuarantineHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.listQuarantinedIdentities({ tenantId });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const reconcileCommandCenterQueueHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.reconcileQueueSafely({
      tenantId,
      branchId: req.body?.branchId || null,
      deviceId: req.body?.deviceId || null,
      actorUserId: req.user?._id || null,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const retryCommandCenterCommandsHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.retryFailedCommands({
      tenantId,
      branchId: req.body?.branchId || null,
      deviceId: req.body?.deviceId || null,
      commandIds: req.body?.commandIds || [],
      actorUserId: req.user?._id || null,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const cancelCommandCenterCommandsHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.cancelPendingCommands({
      tenantId,
      branchId: req.body?.branchId || null,
      commandIds: req.body?.commandIds || [],
      actorUserId: req.user?._id || null,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const reconcileCommandCenterQuarantineHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.reconcileQuarantinedIds({
      tenantId,
      numericIds: req.body?.numericIds || [],
      actorUserId: req.user?._id || null,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const setCommandCenterQueuePausedHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.setDeviceQueuePaused({
      tenantId,
      deviceId: req.params.id,
      paused: Boolean(req.body?.paused),
      actorUserId: req.user?._id || null,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const previewCommandCenterOptimizationHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.previewQueueOptimization({
      tenantId,
      branchId: req.query.branchId || null,
      deviceId: req.query.deviceId || null,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const executeCommandCenterDeviceUsersActionHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.executeDeviceUsersAction({
      tenantId,
      deviceId: req.params.id,
      action: req.body?.action,
      pins: req.body?.pins || [],
      actorUserId: req.user?._id || null,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const previewCommandCenterFullSyncHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const branchId = req.query?.branchId || null;
    const retentionDays = req.query?.retentionDays || 90;
    const data = await commandCenterService.previewFullSync({
      tenantId,
      deviceId: req.params.id,
      branchId,
      retentionDays,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const applyCommandCenterFullSyncHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const branchId = req.body?.branchId || null;
    const mode = req.body?.mode || 'PILOT';
    const pilotLimit = req.body?.pilotLimit || 10;
    const pilotPins = Array.isArray(req.body?.pilotPins) ? req.body.pilotPins : [];
    const retentionDays = req.body?.retentionDays || 90;
    const data = await commandCenterService.applyFullSync({
      tenantId,
      deviceId: req.params.id,
      branchId,
      mode,
      pilotLimit,
      pilotPins,
      retentionDays,
      actorUserId: req.user?._id || null,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const resolveCommandCenterIdentityConflictHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.resolveIdentityConflict({
      tenantId,
      deviceId: req.params.id,
      pin: req.body?.pin,
      confirmClearCredentials: Boolean(req.body?.confirmClearCredentials),
      actorUserId: req.user?._id || null,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message, code: err.code });
  }
};

const previewInventoryQuarantineHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.previewInventoryBasedQuarantineReconciliation({
      tenantId,
      numericIds: [],
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const applyInventoryQuarantineHandler = async (req, res) => {
  try {
    const tenantId = req.user?.tenantId?._id || req.user?.tenantId || null;
    const data = await commandCenterService.applyInventoryBasedQuarantineReconciliation({
      tenantId,
      numericIds: req.body?.numericIds || [],
      actorUserId: req.user?._id || null,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

module.exports = {
  getSetupContext,
  listPendingDevices,
  dismissPendingDevice,
  registerDeviceAssisted,
  verifyDeviceSetup,
  getSupportedModels,
  getSetupGuide,
  saveOnboardingStep,
  activateDevice,
  getDeviceHealth,
  getDevices,
  registerDevice,
  getDeviceDetails,
  updateDevice,
  getDeviceDeletePreview,
  deleteDevice,
  getDeviceReplacePreview,
  replaceDevice,
  getDeviceMappings,
  reconcileDeviceMappings,
  getDeviceLogs,
  toggleDevice,
  testConnection,
  syncDevice,
  mapUser,
  unmapUser,
  getAttendance,
  getEnrollmentOverview,
  listEnrollments,
  getEnrollmentDetails,
  getClientBiometricLogs,
  completeManualEnrollment,
  confirmPhysicalFaceEnrollment,
  initiatePhysicalEnrollment,
  initiateRemoteEnrollment,
  approveEnrollment,
  rejectEnrollment,
  analyzeMigration,
  getMigrationPreview,
  bulkMapMigration,
  getDeviceCommands,
  reconcileDeviceQueue,
  queueDeviceCommand,
  cancelDeviceCommand,
  retryEnrollmentSync,
  startStaffEnrollment,
  cancelStaffEnrollment,
  getStaffBiometricStatus,
  getDeviceAccessSyncStatus,
  reconcileDeviceAccess,
  verifyHardwareRelay,
  verifyEnrollmentStatus,
  bulkVerifyEnrollmentStatus,
  listFailedEmployeeDeletionsHandler,
  retryFailedEmployeeDeletionsHandler,
  getReconciledDeviceUsersHandler,
  fetchFreshDeviceUsersHandler,
  deletePhysicalDeviceUsersHandler,
  getCommandCenterOverviewHandler,
  listCommandCenterCommandsHandler,
  getCommandCenterDetailHandler,
  listCommandCenterQuarantineHandler,
  reconcileCommandCenterQueueHandler,
  retryCommandCenterCommandsHandler,
  cancelCommandCenterCommandsHandler,
  reconcileCommandCenterQuarantineHandler,
  setCommandCenterQueuePausedHandler,
  previewCommandCenterOptimizationHandler,
  executeCommandCenterDeviceUsersActionHandler,
  previewCommandCenterFullSyncHandler,
  applyCommandCenterFullSyncHandler,
  resolveCommandCenterIdentityConflictHandler,
  previewInventoryQuarantineHandler,
  applyInventoryQuarantineHandler,
};
