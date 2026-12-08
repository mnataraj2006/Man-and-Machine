const mongoose = require('mongoose');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricDeviceLog = require('../models/BiometricDeviceLog');
const ClientProfile = require('../models/ClientProfile');
const { getActiveTenantContext, runWithSystemTenantContext } = require('../utils/tenantContext');
const {
  computeEffectiveStatus,
  buildDataUpdateUserInfoPayload,
  assertAdminBranchAccess,
} = require('./biometricDeviceService');

const ACCESS_CONFIG = Object.freeze({
  ALLOWED: { grp: 1, tz: '0000000100000000', action: 'RESTORE_ACCESS' },
  DENIED: { grp: 2, tz: '0000000000000000', action: 'REVOKE_ACCESS' },
});

const generateAccessCommandId = () => {
  const epochSlice = Math.floor(Date.now() / 1000) % 2000000;
  const rand = Math.floor(100 + Math.random() * 900);
  return `${epochSlice}${rand}`;
};

const logAccessEvent = async ({
  deviceId = null,
  branchId = null,
  status = 'INFO',
  action,
  message,
  actorUserId = null,
  metadata = null,
}) => {
  try {
    await BiometricDeviceLog.create({
      deviceId,
      branchId,
      category: 'ADMIN_ACTION',
      status,
      action,
      message,
      actorUserId,
      metadata,
    });
  } catch (err) {
    console.error('BiometricDeviceLog access event error:', err.message);
  }
};

const resolveTenantExecution = async (tenantId, reason, fn) => {
  const ctx = getActiveTenantContext();
  if (ctx && ctx.isPlatform !== true) {
    if (tenantId && String(ctx.tenantId) !== String(tenantId)) {
      const err = new Error('Forbidden: Cross-tenant biometric access operation rejected.');
      err.statusCode = 403;
      throw err;
    }
    return fn(ctx.tenantId ? new mongoose.Types.ObjectId(String(ctx.tenantId)) : null);
  }
  if (tenantId) {
    if (!mongoose.Types.ObjectId.isValid(tenantId)) {
      const err = new Error('Invalid tenantId for biometric access operation.');
      err.statusCode = 400;
      throw err;
    }
    const scopedId = new mongoose.Types.ObjectId(String(tenantId));
    return runWithSystemTenantContext(scopedId, reason, () => fn(scopedId));
  }
  return fn(null);
};

const resolveClientProfileForBiometric = async ({ tenantId = null, clientId }) => {
  if (!clientId) return null;
  if (typeof clientId === 'object' && clientId._id) {
    if (tenantId && clientId.tenantId && String(clientId.tenantId) !== String(tenantId)) {
      const err = new Error('Forbidden: Cross-tenant client profile access rejected.');
      err.statusCode = 403;
      throw err;
    }
    return clientId;
  }

  const tenantFilter = tenantId ? { tenantId } : {};
  const raw = String(clientId).trim();
  if (!raw) return null;

  if (mongoose.Types.ObjectId.isValid(raw)) {
    const byId = await ClientProfile.findOne({ ...tenantFilter, _id: raw });
    if (byId) return byId;
    const byUserId = await ClientProfile.findOne({ ...tenantFilter, userId: raw });
    if (byUserId) return byUserId;
  }

  return ClientProfile.findOne({ ...tenantFilter, clientId: raw.toUpperCase() });
};

/**
 * Core centralized access-control sync for a single client profile.
 * Evaluates authoritative membership eligibility, updates desired state on BiometricEnrollment,
 * and queues a strictly validated DATA UPDATE USERINFO (Grp/TZ) command when needed.
 */
const syncDeviceUserAccess = async (
  profileOrId,
  {
    actorUserId = null,
    now = new Date(),
    forceQueue = false,
    eligibilityResult = null,
    branchId = null,
    tenantId = null,
    membershipChangeReason = '',
  } = {}
) => {
  const profile =
    profileOrId && typeof profileOrId === 'object' && profileOrId._id
      ? profileOrId
      : await ClientProfile.findById(profileOrId);

  if (!profile?._id) {
    return { ok: false, skipped: true, reason: 'CLIENT_NOT_FOUND', queuedCommands: [] };
  }

  const effectiveTenantId = tenantId || profile.tenantId || null;
  const effectiveBranchId = branchId || profile.branchId || null;

  let evalResult = eligibilityResult;
  if (!evalResult) {
    const { evaluateClientMembershipEligibility } = require('./membershipEligibilityService');
    evalResult = await evaluateClientMembershipEligibility(profile, {
      branchId: effectiveBranchId,
      now,
    });
  }

  const desiredState = evalResult.eligible ? 'ALLOWED' : 'DENIED';
  const desiredConfig = ACCESS_CONFIG[desiredState];
  const nextReason = evalResult.eligible ? '' : evalResult.reason || 'MEMBERSHIP_INACTIVE';

  if (evalResult.eligible) {
    await BiometricUserMapping.updateMany(
      {
        clientProfileId: profile._id,
        subjectType: 'CLIENT',
        status: 'INACTIVE',
        ...(branchId ? { branchId } : {}),
        ...(effectiveTenantId ? { tenantId: effectiveTenantId } : {}),
      },
      { $set: { status: 'ACTIVE' } }
    );
  }

  const enrollmentFilter = {
    clientProfileId: profile._id,
    ...(branchId ? { branchId } : {}),
    ...(effectiveTenantId ? { tenantId: effectiveTenantId } : {}),
  };
  const enrollments = await BiometricEnrollment.find(enrollmentFilter);
  if (!enrollments || enrollments.length === 0) {
    return {
      ok: true,
      skipped: true,
      reason: 'NO_BIOMETRIC_ENROLLMENT',
      desiredAccessState: desiredState,
      queuedCommands: [],
    };
  }

  const results = [];
  const queuedCommands = [];

  for (const enrollment of enrollments) {
    const stateChanged =
      enrollment.accessState !== desiredState ||
      enrollment.desiredAccessState !== desiredState ||
      enrollment.desiredAccessGroup !== desiredConfig.grp ||
      enrollment.desiredTimezone !== desiredConfig.tz ||
      enrollment.accessDenialReason !== nextReason;

    if (stateChanged) {
      const reasonTag = membershipChangeReason ? ` [${membershipChangeReason}]` : '';
      enrollment.permissionVersion = (enrollment.permissionVersion || 0) + 1;
      enrollment.accessState = desiredState;
      enrollment.accessDenialReason = nextReason;
      enrollment.accessUpdatedAt = now;
      enrollment.desiredAccessState = desiredState;
      enrollment.desiredAccessGroup = desiredConfig.grp;
      enrollment.desiredTimezone = desiredConfig.tz;
      enrollment.accessStateReason = nextReason;
      enrollment.accessStateUpdatedAt = now;

      enrollment.history.push({
        action: evalResult.eligible ? 'BIOMETRIC_ACCESS_RESTORED' : 'BIOMETRIC_ACCESS_SUSPENDED',
        fromStatus: enrollment.status,
        toStatus: enrollment.status,
        actorUserId,
        note: evalResult.eligible
          ? `Membership active${reasonTag} — biometric facility access restored (existing PIN & face enrollment preserved).`
          : `Membership ineligible (${nextReason})${reasonTag} — biometric facility access denied (face template & PIN preserved).`,
        timestamp: now,
      });
    }

    // Check if enrollment has a valid active biometric identity on device
    const cleanPin = String(enrollment.biometricUserId || '').trim();
    if (
      !['ENROLLED', 'DEVICE_USER_READY'].includes(enrollment.status) ||
      enrollment.consentStatus !== 'GRANTED' ||
      !cleanPin ||
      !enrollment.assignedDeviceId
    ) {
      await enrollment.save();
      results.push({
        enrollmentId: String(enrollment._id),
        queued: false,
        reason:
          !['ENROLLED', 'DEVICE_USER_READY'].includes(enrollment.status)
            ? `ENROLLMENT_STATUS_${enrollment.status}`
            : enrollment.consentStatus !== 'GRANTED'
              ? 'CONSENT_NOT_GRANTED'
              : !cleanPin
                ? 'MISSING_BIOMETRIC_PIN'
                : 'NO_ASSIGNED_DEVICE',
      });
      continue;
    }

    // Validate device, branch ownership, and mapping conflict
    const [device, mapping] = await Promise.all([
      BiometricDevice.findById(enrollment.assignedDeviceId),
      BiometricUserMapping.findOne({
        deviceId: enrollment.assignedDeviceId,
        biometricUserId: cleanPin,
      }).lean(),
    ]);

    if (!device || !device.isActive || ['DISABLED', 'REPLACED'].includes(device.status)) {
      enrollment.accessSyncStatus = 'OUT_OF_SYNC';
      enrollment.accessSyncError = 'Assigned device is missing, disabled, or replaced.';
      await enrollment.save();
      results.push({ enrollmentId: String(enrollment._id), queued: false, reason: 'DEVICE_INACTIVE_OR_REPLACED' });
      continue;
    }

    if (String(device.branchId) !== String(enrollment.branchId)) {
      enrollment.accessSyncStatus = 'FAILED';
      enrollment.accessSyncError = 'Branch mismatch between enrollment and device.';
      await enrollment.save();
      results.push({ enrollmentId: String(enrollment._id), queued: false, reason: 'BRANCH_MISMATCH' });
      continue;
    }

    if (device.communicationProtocol !== 'ADMS') {
      await enrollment.save();
      results.push({ enrollmentId: String(enrollment._id), queued: false, reason: 'PROTOCOL_NOT_ADMS' });
      continue;
    }

    if (mapping && String(mapping.clientProfileId || '') !== String(profile._id)) {
      enrollment.accessSyncStatus = 'FAILED';
      enrollment.accessSyncError = `PIN ${cleanPin} is mapped to another member.`;
      await enrollment.save();
      results.push({ enrollmentId: String(enrollment._id), queued: false, reason: 'PIN_MAPPING_CONFLICT' });
      continue;
    }

    // Controlled hardware activation gate: do not fire ADMS commands until device opt-in is enabled
    if (!device.accessControlSyncEnabled) {
      await enrollment.save();
      results.push({
        enrollmentId: String(enrollment._id),
        queued: false,
        reason: 'DEVICE_ACCESS_CONTROL_SYNC_DISABLED',
      });
      continue;
    }

    const alreadyConfirmedOnDevice =
      enrollment.appliedAccessGroup === desiredConfig.grp &&
      enrollment.appliedTimezone === desiredConfig.tz &&
      enrollment.accessSyncStatus === 'CONFIRMED';

    if (alreadyConfirmedOnDevice && !forceQueue) {
      await enrollment.save();
      results.push({
        enrollmentId: String(enrollment._id),
        queued: false,
        reason: 'ALREADY_CONFIRMED_ON_DEVICE',
      });
      continue;
    }

    // Validate & build strict command payload (preserves user + face/FP template on device)
    let built;
    try {
      built = buildDataUpdateUserInfoPayload({
        pin: cleanPin,
        name: profile.name || `Member ${cleanPin}`,
        grp: desiredConfig.grp,
        tz: desiredConfig.tz,
      });
    } catch (buildErr) {
      enrollment.accessSyncStatus = 'FAILED';
      enrollment.accessSyncError = buildErr.message;
      await enrollment.save();
      results.push({ enrollmentId: String(enrollment._id), queued: false, reason: 'INVALID_COMMAND_PAYLOAD' });
      continue;
    }

    // Check for existing active command on this device + PIN
    const activeCommands = await BiometricDeviceCommand.find({
      deviceId: device._id,
      commandType: 'DATA_UPDATE_USERINFO',
      targetPin: built.cleanPin,
      status: { $in: ['PENDING', 'SENT'] },
    }).sort({ createdAt: -1 });

    const matchingActive = activeCommands.find(
      (c) =>
        c.desiredAccessGroup === desiredConfig.grp &&
        c.desiredTimezone === desiredConfig.tz &&
        c.commandPayload === built.payload
    );

    if (matchingActive && !forceQueue) {
      const deviceOnline = computeEffectiveStatus(device, now.getTime()) === 'ONLINE';
      enrollment.accessSyncStatus = deviceOnline
        ? matchingActive.status === 'SENT'
          ? 'DISPATCHED'
          : 'QUEUED'
        : 'OUT_OF_SYNC';
      enrollment.accessSyncError = deviceOnline
        ? ''
        : enrollment.accessSyncError || 'Device is offline; command queued for next reconnect.';
      enrollment.lastAccessCommandId = matchingActive.commandId;
      await enrollment.save();
      results.push({
        enrollmentId: String(enrollment._id),
        queued: false,
        reusedCommandId: matchingActive.commandId,
        reason: 'ACTIVE_COMMAND_ALREADY_QUEUED',
      });
      continue;
    }

    const commandId = generateAccessCommandId();
    const staleIds = activeCommands.map((c) => c._id);
    if (staleIds.length > 0) {
      await BiometricDeviceCommand.updateMany(
        { _id: { $in: staleIds } },
        {
          $set: {
            status: 'SUPERSEDED',
            supersededByCommandId: commandId,
            error: `Superseded by newer ${desiredConfig.action} (v${enrollment.permissionVersion})`,
          },
        }
      );
    }

    let cmd;
    try {
      cmd = await BiometricDeviceCommand.create({
        deviceId: device._id,
        branchId: device.branchId,
        commandId,
        commandType: 'DATA_UPDATE_USERINFO',
        commandPayload: built.payload,
        targetPin: built.cleanPin,
        accessControlAction: desiredConfig.action,
        desiredAccessGroup: desiredConfig.grp,
        desiredTimezone: desiredConfig.tz,
        permissionVersion: enrollment.permissionVersion,
        status: 'PENDING',
        createdBy: actorUserId,
      });
    } catch (createErr) {
      if (createErr?.code === 11000) {
        const winner = await BiometricDeviceCommand.findOne({
          deviceId: device._id,
          commandType: 'DATA_UPDATE_USERINFO',
          targetPin: built.cleanPin,
          status: 'PENDING',
        }).sort({ createdAt: -1 });
        if (winner) {
          results.push({
            enrollmentId: String(enrollment._id),
            queued: false,
            reusedCommandId: winner.commandId,
            reason: 'CONCURRENT_COMMAND_DEDUPLICATED',
          });
          continue;
        }
      }
      throw createErr;
    }

    // Post-create concurrency guard: supersede any competing SENT or older PENDING commands for this PIN
    await BiometricDeviceCommand.updateMany(
      {
        _id: { $ne: cmd._id },
        deviceId: device._id,
        commandType: 'DATA_UPDATE_USERINFO',
        targetPin: built.cleanPin,
        status: { $in: ['PENDING', 'SENT'] },
        $or: [
          { permissionVersion: { $lte: enrollment.permissionVersion } },
          { permissionVersion: null },
        ],
      },
      {
        $set: {
          status: 'SUPERSEDED',
          supersededByCommandId: cmd.commandId,
          error: `Superseded concurrently by ${desiredConfig.action} (v${enrollment.permissionVersion})`,
        },
      }
    );

    const deviceOnline = computeEffectiveStatus(device, now.getTime()) === 'ONLINE';
    enrollment.accessSyncStatus = deviceOnline ? 'QUEUED' : 'OUT_OF_SYNC';
    enrollment.lastAccessCommandId = cmd.commandId;
    enrollment.lastAccessCommandAt = now;
    enrollment.accessSyncError = deviceOnline ? '' : 'Device is offline; command queued for next reconnect.';
    await enrollment.save();

    await logAccessEvent({
      deviceId: device._id,
      branchId: device.branchId,
      status: 'INFO',
      action: desiredConfig.action,
      message: `Queued ${desiredConfig.action} (Grp=${desiredConfig.grp}) for PIN ${built.cleanPin} on ${device.serialNumber} (CMD ${cmd.commandId}).`,
      actorUserId,
      metadata: {
        clientProfileId: String(profile._id),
        pin: built.cleanPin,
        desiredAccessState: desiredState,
        desiredAccessGroup: desiredConfig.grp,
        permissionVersion: enrollment.permissionVersion,
        commandId: cmd.commandId,
      },
    });

    queuedCommands.push({
      commandId: cmd.commandId,
      deviceId: String(device._id),
      pin: built.cleanPin,
      action: desiredConfig.action,
    });
    results.push({
      enrollmentId: String(enrollment._id),
      queued: true,
      commandId: cmd.commandId,
      accessSyncStatus: enrollment.accessSyncStatus,
    });
  }

  return {
    ok: true,
    desiredAccessState: desiredState,
    accessDenialReason: nextReason,
    queuedCommands,
    results,
  };
};

const revokeDeviceUserAccess = async (profileOrId, options = {}) =>
  syncDeviceUserAccess(profileOrId, options);

const restoreDeviceUserAccess = async (profileOrId, options = {}) =>
  syncDeviceUserAccess(profileOrId, options);

/**
 * Reconcile enrolled members on a specific device against authoritative eligibility.
 * Bounded batch processing, safe for heartbeat & scheduler calls.
 */
const reconcileDeviceAccess = async (
  deviceId,
  { actorUserId = null, batchLimit = 50, now = new Date(), forceQueue = false } = {}
) => {
  const device = await BiometricDevice.findById(deviceId);
  if (!device || device.isDeleted || !device.isActive || ['DISABLED', 'REPLACED', 'DELETED'].includes(device.status)) {
    return { skipped: true, reason: 'DEVICE_INACTIVE', processed: 0, queued: 0 };
  }
  if (!device.accessControlSyncEnabled) {
    return { skipped: true, reason: 'DEVICE_ACCESS_CONTROL_SYNC_DISABLED', processed: 0, queued: 0 };
  }

  const runReconcile = async () => {
    const query = forceQueue
      ? { assignedDeviceId: device._id, status: { $in: ['ENROLLED', 'DEVICE_USER_READY'] }, consentStatus: 'GRANTED' }
      : {
          assignedDeviceId: device._id,
          status: { $in: ['ENROLLED', 'DEVICE_USER_READY'] },
          consentStatus: 'GRANTED',
          accessSyncStatus: { $in: ['NOT_SYNCED', 'OUT_OF_SYNC', 'FAILED', 'UNVERIFIED'] },
        };

    const enrollments = await BiometricEnrollment.find(query)
      .sort({ updatedAt: 1 })
      .limit(Math.min(Number(batchLimit) || 50, 200))
      .populate('clientProfileId');

    let processed = 0;
    let queued = 0;
    for (const enr of enrollments) {
      if (!enr.clientProfileId) continue;
      const res = await syncDeviceUserAccess(enr.clientProfileId, {
        actorUserId,
        now,
        forceQueue,
        branchId: device.branchId,
        tenantId: device.tenantId || null,
      });
      processed += 1;
      queued += res.queuedCommands?.length || 0;
    }

    return { skipped: false, deviceId: String(device._id), processed, queued };
  };

  if (!getActiveTenantContext() && device.tenantId) {
    return runWithSystemTenantContext(device.tenantId, 'reconcile-device-access', runReconcile);
  }
  return runReconcile();
};

/**
 * Reconcile all active ADMS devices with accessControlSyncEnabled=true.
 */
const reconcileAllDeviceAccess = async ({ batchLimit = 50, now = new Date() } = {}) => {
  const devices = await BiometricDevice.find({
    isActive: true,
    isDeleted: { $ne: true },
    status: { $nin: ['DISABLED', 'REPLACED', 'DELETED'] },
    communicationProtocol: 'ADMS',
    accessControlSyncEnabled: true,
  })
    .select('_id')
    .lean();

  let totalProcessed = 0;
  let totalQueued = 0;
  for (const dev of devices) {
    const r = await reconcileDeviceAccess(dev._id, { batchLimit, now });
    totalProcessed += r.processed || 0;
    totalQueued += r.queued || 0;
  }
  return { devicesChecked: devices.length, totalProcessed, totalQueued };
};

const getDeviceAccessSyncStatus = async (deviceId, adminUser = null) => {
  const device = await BiometricDevice.findById(deviceId).lean();
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  if (adminUser) assertAdminBranchAccess(adminUser, device.branchId);

  const [countsAgg, recentPending, enrolledMembers, lastConfirmed] = await Promise.all([
    BiometricEnrollment.aggregate([
      { $match: { assignedDeviceId: device._id, status: 'ENROLLED' } },
      { $group: { _id: '$accessSyncStatus', count: { $sum: 1 } } },
    ]),
    BiometricDeviceCommand.find({
      deviceId: device._id,
      accessControlAction: { $in: ['REVOKE_ACCESS', 'RESTORE_ACCESS'] },
      status: { $in: ['PENDING', 'SENT', 'FAILED', 'EXPIRED'] },
    })
      .select('commandId targetPin accessControlAction desiredAccessGroup status retryCount error createdAt')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    BiometricEnrollment.find({ assignedDeviceId: device._id, status: 'ENROLLED' })
      .populate('clientProfileId', 'name clientId status')
      .select(
        'clientProfileId biometricUserId desiredAccessState desiredAccessGroup desiredTimezone appliedAccessGroup appliedTimezone accessSyncStatus accessStateReason accessSyncError lastAccessCommandId lastAccessCommandAt lastAccessAcknowledgedAt lastDeviceConfigReportedAt hardwarePermissionVerified'
      )
      .sort({ accessStateUpdatedAt: -1, updatedAt: -1 })
      .limit(50)
      .lean(),
    BiometricEnrollment.findOne({
      assignedDeviceId: device._id,
      status: 'ENROLLED',
      accessSyncStatus: 'CONFIRMED',
      lastDeviceConfigReportedAt: { $ne: null },
    })
      .sort({ lastDeviceConfigReportedAt: -1 })
      .select('lastDeviceConfigReportedAt')
      .lean(),
  ]);

  const statusCounts = {};
  for (const row of countsAgg) {
    statusCounts[row._id || 'NOT_SYNCED'] = row.count;
  }

  return {
    deviceId: String(device._id),
    serialNumber: device.serialNumber,
    accessControlSyncEnabled: Boolean(device.accessControlSyncEnabled),
    hardwareRelayVerified: Boolean(device.hardwareRelayVerified),
    effectiveStatus: computeEffectiveStatus(device),
    lastSeenAt: device.lastSeenAt || null,
    lastSuccessfulSyncAt: lastConfirmed?.lastDeviceConfigReportedAt || null,
    outOfSyncCount: statusCounts.OUT_OF_SYNC || 0,
    failedCount: statusCounts.FAILED || 0,
    statusCounts,
    recentCommands: recentPending,
    memberStatuses: enrolledMembers.map((m) => ({
      enrollmentId: String(m._id),
      clientName: m.clientProfileId?.name || 'Member',
      clientId: m.clientProfileId?.clientId || '',
      biometricUserId: m.biometricUserId,
      desiredAccessState: m.desiredAccessState,
      desiredAccessGroup: m.desiredAccessGroup,
      desiredTimezone: m.desiredTimezone,
      appliedAccessGroup: m.appliedAccessGroup,
      appliedTimezone: m.appliedTimezone,
      accessSyncStatus: m.accessSyncStatus,
      accessStateReason: m.accessStateReason,
      accessSyncError: m.accessSyncError,
      lastAccessCommandAt: m.lastAccessCommandAt,
      lastAccessAcknowledgedAt: m.lastAccessAcknowledgedAt,
      lastDeviceConfigReportedAt: m.lastDeviceConfigReportedAt,
      hardwarePermissionVerified: Boolean(m.hardwarePermissionVerified),
    })),
  };
};

const retryPendingAccessCommands = async (deviceId, adminUser = null) => {
  const device = await BiometricDevice.findById(deviceId);
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  if (adminUser) assertAdminBranchAccess(adminUser, device.branchId);

  return reconcileDeviceAccess(device._id, {
    actorUserId: adminUser?._id || null,
    forceQueue: false,
  });
};

/**
 * Update BiometricEnrollment sync status when device acknowledges a permission command.
 * Return=0 marks ACKNOWLEDGED (never CONFIRMED or hardwarePermissionVerified).
 */
const handleAccessPermissionAcknowledgement = async ({
  device,
  cmd,
  isSuccess,
  returnCode,
  now = new Date(),
}) => {
  if (!cmd?.targetPin || !['REVOKE_ACCESS', 'RESTORE_ACCESS'].includes(cmd.accessControlAction)) {
    return null;
  }

  const enrollment = await BiometricEnrollment.findOne({
    assignedDeviceId: device._id,
    branchId: device.branchId,
    biometricUserId: cmd.targetPin,
    status: { $in: ['ENROLLED', 'DEVICE_USER_READY'] },
  });

  if (!enrollment) return null;

  // Ignore acknowledgement if a newer permissionVersion has already been issued
  if (
    typeof cmd.permissionVersion === 'number' &&
    enrollment.permissionVersion > cmd.permissionVersion
  ) {
    return enrollment;
  }

  if (isSuccess) {
    enrollment.lastAccessAcknowledgedAt = now;
    enrollment.accessSyncStatus = 'ACKNOWLEDGED';
    enrollment.accessSyncError = '';
    if (cmd.accessControlAction === 'REVOKE_ACCESS') {
      enrollment.appliedAccessGroup = ACCESS_CONFIG.DENIED.grp;
      enrollment.appliedTimezone = ACCESS_CONFIG.DENIED.tz;
    } else if (cmd.accessControlAction === 'RESTORE_ACCESS') {
      enrollment.appliedAccessGroup = ACCESS_CONFIG.ALLOWED.grp;
      enrollment.appliedTimezone = ACCESS_CONFIG.ALLOWED.tz;
    }
  } else {
    enrollment.accessSyncStatus = 'FAILED';
    enrollment.accessSyncRetryCount = (enrollment.accessSyncRetryCount || 0) + 1;
    enrollment.accessSyncError = `Device returned error code ${returnCode}`;
    await logAccessEvent({
      deviceId: device._id,
      branchId: device.branchId,
      status: 'ERROR',
      action: 'ACCESS_SYNC_FAILED',
      message: `Access permission command ${cmd.commandId} (${cmd.accessControlAction}) failed for PIN ${cmd.targetPin} with Return=${returnCode}.`,
      metadata: {
        commandId: cmd.commandId,
        pin: cmd.targetPin,
        returnCode,
      },
    });
  }
  await enrollment.save();
  return enrollment;
};

/**
 * Update BiometricEnrollment with device-reported Grp and TZ from OPERLOG USER record.
 * Protects against out-of-order reports and keeps hardwarePermissionVerified tied to device relay verification.
 */
const handleOperLogUserConfig = async ({
  device,
  pin,
  grp = null,
  tz = '',
  reportedAt = new Date(),
}) => {
  if (!device?._id || !pin) return null;

  const enrollment = await BiometricEnrollment.findOne({
    assignedDeviceId: device._id,
    branchId: device.branchId,
    biometricUserId: String(pin).trim(),
    status: 'ENROLLED',
  });

  if (!enrollment) return null;

  if (
    enrollment.lastDeviceConfigReportedAt &&
    new Date(reportedAt).getTime() < new Date(enrollment.lastDeviceConfigReportedAt).getTime()
  ) {
    return enrollment;
  }

  const parsedGrp = grp !== null && grp !== undefined && grp !== '' ? Number(grp) : null;
  const cleanTz = String(tz || '').trim();

  if (parsedGrp !== null && !Number.isNaN(parsedGrp)) {
    enrollment.appliedAccessGroup = parsedGrp;
  }
  if (cleanTz) {
    enrollment.appliedTimezone = cleanTz;
  }
  enrollment.lastDeviceConfigReportedAt = reportedAt;

  if (enrollment.desiredAccessGroup !== undefined && enrollment.appliedAccessGroup !== null) {
    const grpMatches = enrollment.appliedAccessGroup === enrollment.desiredAccessGroup;
    const tzMatches = !cleanTz || !enrollment.desiredTimezone || cleanTz === enrollment.desiredTimezone;

    // Do not promote to CONFIRMED if a newer command for the current permissionVersion is still unacknowledged
    const inFlightCurrent = await BiometricDeviceCommand.findOne({
      deviceId: device._id,
      targetPin: String(pin).trim(),
      accessControlAction: { $in: ['REVOKE_ACCESS', 'RESTORE_ACCESS'] },
      permissionVersion: enrollment.permissionVersion,
      status: { $in: ['PENDING', 'SENT'] },
    })
      .select('_id status')
      .lean();

    const reportedTs = new Date(reportedAt).getTime();
    const cmdIssuedTs = enrollment.lastAccessCommandAt
      ? new Date(enrollment.lastAccessCommandAt).getTime()
      : null;
    const cmdAckTs = enrollment.lastAccessAcknowledgedAt
      ? new Date(enrollment.lastAccessAcknowledgedAt).getTime()
      : null;

    // Report is correlated with the latest command only if no command was issued,
    // or the latest command was acknowledged and this OPERLOG arrived at/after acknowledgement.
    const isCorrelatedWithLatestCommand =
      !cmdIssuedTs || (cmdAckTs !== null && reportedTs >= cmdAckTs);

    if (grpMatches && tzMatches && !inFlightCurrent && isCorrelatedWithLatestCommand) {
      enrollment.accessSyncStatus = 'CONFIRMED';
      enrollment.accessSyncError = '';
      enrollment.hardwarePermissionVerified = Boolean(device.hardwareRelayVerified);
    } else if (!inFlightCurrent && device.accessControlSyncEnabled) {
      enrollment.accessSyncStatus = 'OUT_OF_SYNC';
    }
  }

  await enrollment.save();
  return enrollment;
};

/**
 * Sync device access-control permissions (Grp=1/TZ=1 vs Grp=2/TZ=0) for an Employee or Trainer.
 * Preserves the user and face/fingerprint template on the X2008 while blocking/restoring verification.
 */
const syncStaffDeviceAccess = async ({
  subjectType,
  subjectId = null,
  userId = null,
  name = '',
  biometricUserId = '',
  assignedDeviceId = null,
  branchId = null,
  allowed,
  actorUserId = null,
  reason = '',
  now = new Date(),
}) => {
  const desiredState = allowed ? 'ALLOWED' : 'DENIED';
  const desiredConfig = ACCESS_CONFIG[desiredState];
  const nextReason = allowed ? '' : reason || 'STAFF_INACTIVE';

  const orFilters = [];
  if (subjectType === 'EMPLOYEE' && subjectId) orFilters.push({ employeeId: subjectId });
  if (subjectType === 'TRAINER') {
    if (subjectId) orFilters.push({ trainerProfileId: subjectId });
    if (userId) orFilters.push({ userId });
  }

  const enrollment =
    orFilters.length > 0
      ? await BiometricEnrollment.findOne({ $or: orFilters }).sort({ updatedAt: -1 })
      : null;

  const cleanPin = String(enrollment?.biometricUserId || biometricUserId || '').trim();
  const deviceId = enrollment?.assignedDeviceId || assignedDeviceId;
  const targetBranchId = enrollment?.branchId || branchId;

  if (enrollment) {
    enrollment.permissionVersion = (enrollment.permissionVersion || 0) + 1;
    enrollment.accessState = desiredState;
    enrollment.accessDenialReason = nextReason;
    enrollment.accessUpdatedAt = now;
    enrollment.desiredAccessState = desiredState;
    enrollment.desiredAccessGroup = desiredConfig.grp;
    enrollment.desiredTimezone = desiredConfig.tz;
    enrollment.accessStateReason = nextReason;
    enrollment.accessStateUpdatedAt = now;
    enrollment.history.push({
      action: allowed ? 'BIOMETRIC_ACCESS_RESTORED' : 'BIOMETRIC_ACCESS_SUSPENDED',
      fromStatus: enrollment.status,
      toStatus: enrollment.status,
      actorUserId,
      note: allowed
        ? `${subjectType} reactivated — biometric access restored (Grp=${desiredConfig.grp}).`
        : `${subjectType} deactivated (${nextReason}) — biometric access revoked (Grp=${desiredConfig.grp}, template preserved).`,
      timestamp: now,
    });
  }

  if (!cleanPin || !deviceId) {
    if (enrollment) await enrollment.save();
    return { ok: true, skipped: true, reason: 'NO_DEVICE_OR_PIN' };
  }

  const device = await BiometricDevice.findById(deviceId);
  if (!device || !device.isActive || ['DISABLED', 'REPLACED'].includes(device.status)) {
    if (enrollment) {
      enrollment.accessSyncStatus = 'OUT_OF_SYNC';
      await enrollment.save();
    }
    return { ok: true, skipped: true, reason: 'DEVICE_INACTIVE' };
  }

  if (device.communicationProtocol !== 'ADMS' || !device.accessControlSyncEnabled) {
    if (enrollment) await enrollment.save();
    return { ok: true, skipped: true, reason: 'DEVICE_ACCESS_CONTROL_SYNC_DISABLED' };
  }

  let built;
  try {
    built = buildDataUpdateUserInfoPayload({
      pin: cleanPin,
      name: name || `${subjectType} ${cleanPin}`,
      grp: desiredConfig.grp,
      tz: desiredConfig.tz,
    });
  } catch (buildErr) {
    if (enrollment) {
      enrollment.accessSyncStatus = 'FAILED';
      enrollment.accessSyncError = buildErr.message;
      await enrollment.save();
    }
    return { ok: false, skipped: true, reason: 'INVALID_COMMAND_PAYLOAD' };
  }

  const commandId = generateAccessCommandId();
  await BiometricDeviceCommand.updateMany(
    {
      deviceId: device._id,
      commandType: 'DATA_UPDATE_USERINFO',
      targetPin: built.cleanPin,
      status: { $in: ['PENDING', 'SENT'] },
    },
    {
      $set: {
        status: 'SUPERSEDED',
        supersededByCommandId: commandId,
        error: `Superseded by ${desiredConfig.action}`,
      },
    }
  );

  const cmd = await BiometricDeviceCommand.create({
    deviceId: device._id,
    branchId: targetBranchId || device.branchId,
    commandId,
    commandType: 'DATA_UPDATE_USERINFO',
    commandPayload: built.payload,
    targetPin: built.cleanPin,
    accessControlAction: desiredConfig.action,
    desiredAccessGroup: desiredConfig.grp,
    desiredTimezone: desiredConfig.tz,
    permissionVersion: enrollment?.permissionVersion || 1,
    status: 'PENDING',
    createdBy: actorUserId,
  });

  if (enrollment) {
    enrollment.accessSyncStatus = computeEffectiveStatus(device, now.getTime()) === 'ONLINE' ? 'QUEUED' : 'OUT_OF_SYNC';
    enrollment.lastAccessCommandId = cmd.commandId;
    enrollment.lastAccessSyncedAt = now;
    enrollment.accessSyncError = '';
    await enrollment.save();
  }

  return { ok: true, queued: true, commandId: cmd.commandId };
};

/**
 * Recalculates membership-based biometric access eligibility for a member when a membership
 * is assigned, renewed, extended, expires, freezes, resumes, or is cancelled.
 * Preserves unified member IDs, device mappings, and physical biometric templates.
 */
const syncMemberBiometricAccessOnMembershipChange = async ({
  tenantId = null,
  clientId,
  branchId = null,
  reason = '',
  triggeredBy = null,
  now = new Date(),
} = {}) =>
  resolveTenantExecution(tenantId, 'biometric-membership-sync', async (scopedTenantId) => {
    const profile = await resolveClientProfileForBiometric({
      tenantId: scopedTenantId,
      clientId,
    });

    if (!profile?._id) {
      return { ok: false, skipped: true, reason: 'CLIENT_NOT_FOUND', queuedCommands: [] };
    }

    const effectiveBranchId = branchId || profile.branchId || null;
    const { evaluateClientMembershipEligibility } = require('./membershipEligibilityService');
    const evalResult = await evaluateClientMembershipEligibility(profile, {
      branchId: effectiveBranchId,
      now,
    });

    const syncRes = await syncDeviceUserAccess(profile, {
      actorUserId: triggeredBy || null,
      now,
      eligibilityResult: evalResult,
      branchId: branchId || null,
      tenantId: scopedTenantId || profile.tenantId || null,
      membershipChangeReason: reason,
    });

    return {
      ...syncRes,
      eligibility: evalResult,
    };
  });

/**
 * Returns a structured summary of a member's biometric access eligibility and device sync state,
 * clearly distinguishing membership eligibility from synchronization pending / command sent / device acknowledged.
 */
const getMemberBiometricAccessSummary = async ({
  tenantId = null,
  clientId,
  branchId = null,
  now = new Date(),
} = {}) =>
  resolveTenantExecution(tenantId, 'biometric-access-summary', async (scopedTenantId) => {
    const profile = await resolveClientProfileForBiometric({
      tenantId: scopedTenantId,
      clientId,
    });

    if (!profile?._id) {
      return {
        eligibility: 'NOT_ENROLLED',
        syncStatus: 'NOT_MAPPED',
        pendingCommandsCount: 0,
        failedCommandsCount: 0,
        mappedDevicesCount: 0,
        lastSyncedAt: null,
        label: 'Member not found',
      };
    }

    const targetBranchId = branchId || profile.branchId || null;
    const baseFilter = {
      clientProfileId: profile._id,
      ...(targetBranchId ? { branchId: targetBranchId } : {}),
      ...(scopedTenantId ? { tenantId: scopedTenantId } : {}),
    };

    const [enrollments, mappings] = await Promise.all([
      BiometricEnrollment.find(baseFilter).lean(),
      BiometricUserMapping.find({
        ...baseFilter,
        subjectType: 'CLIENT',
        status: 'ACTIVE',
      }).lean(),
    ]);

    const usableEnrollments = enrollments.filter(
      (e) =>
        ['ENROLLED', 'DEVICE_USER_READY'].includes(e.status) &&
        e.consentStatus !== 'WITHDRAWN'
    );

    const isEnrolled = usableEnrollments.length > 0 || mappings.length > 0;
    if (!isEnrolled) {
      return {
        eligibility: 'NOT_ENROLLED',
        syncStatus: 'NOT_MAPPED',
        pendingCommandsCount: 0,
        failedCommandsCount: 0,
        mappedDevicesCount: 0,
        lastSyncedAt: null,
        label: 'Not enrolled on biometric device',
      };
    }

    const { evaluateClientMembershipEligibility } = require('./membershipEligibilityService');
    const evalResult = await evaluateClientMembershipEligibility(profile, {
      branchId: targetBranchId,
      now,
    });

    let eligibility = 'RESTRICTED';
    if (evalResult.eligible) {
      eligibility = 'ELIGIBLE';
    } else if (
      evalResult.membershipStatus === 'FROZEN' ||
      evalResult.latestMembership?.status === 'FROZEN' ||
      evalResult.latestMembership?.status === 'PAUSED'
    ) {
      eligibility = 'FROZEN';
    }

    const mappedDeviceIds = new Set();
    const pairKeySet = new Set();
    const pinDevicePairs = [];
    const addPair = (deviceId, pin) => {
      if (!deviceId) return;
      const dStr = String(deviceId);
      mappedDeviceIds.add(dStr);
      const cleanPin = String(pin || '').trim();
      if (!cleanPin) return;
      const key = `${dStr}:${cleanPin}`;
      if (!pairKeySet.has(key)) {
        pairKeySet.add(key);
        pinDevicePairs.push({ deviceId, targetPin: cleanPin });
      }
    };

    for (const enr of usableEnrollments) {
      addPair(enr.assignedDeviceId, enr.biometricUserId);
    }
    for (const map of mappings) {
      addPair(map.deviceId, map.biometricUserId);
    }

    const mappedDevicesCount = mappedDeviceIds.size;

    let lastSyncedAt = null;
    for (const enr of usableEnrollments) {
      const candidates = [
        enr.lastDeviceConfigReportedAt,
        enr.lastAccessAcknowledgedAt,
      ].filter(Boolean);
      for (const ts of candidates) {
        const d = new Date(ts);
        if (!Number.isNaN(d.getTime()) && (!lastSyncedAt || d > lastSyncedAt)) {
          lastSyncedAt = d;
        }
      }
    }

    let pendingCommandsCount = 0;
    let sentCommandsCount = 0;
    let failedCommandsCount = 0;

    if (pinDevicePairs.length > 0) {
      const cmdFilter = {
        ...(scopedTenantId ? { tenantId: scopedTenantId } : {}),
        ...(targetBranchId ? { branchId: targetBranchId } : {}),
        commandType: 'DATA_UPDATE_USERINFO',
        $or: pinDevicePairs,
      };
      const cmds = await BiometricDeviceCommand.find(cmdFilter)
        .select('status createdAt')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();

      for (const cmd of cmds) {
        if (cmd.status === 'PENDING') {
          pendingCommandsCount += 1;
        } else if (cmd.status === 'SENT') {
          pendingCommandsCount += 1;
          sentCommandsCount += 1;
        } else if (
          (cmd.status === 'FAILED' || cmd.status === 'EXPIRED') &&
          (!lastSyncedAt || new Date(cmd.createdAt) > lastSyncedAt)
        ) {
          failedCommandsCount += 1;
        }
      }
    }

    const hasFailedEnrollment = usableEnrollments.some((e) => e.accessSyncStatus === 'FAILED');
    const hasDispatchedEnrollment = usableEnrollments.some((e) => e.accessSyncStatus === 'DISPATCHED');
    const hasOutOfSyncEnrollment = usableEnrollments.some((e) => e.accessSyncStatus === 'OUT_OF_SYNC');
    const hasPendingEnrollment = usableEnrollments.some((e) =>
      ['QUEUED', 'DISPATCHED', 'OUT_OF_SYNC', 'NOT_SYNCED', 'UNVERIFIED'].includes(e.accessSyncStatus)
    );
    const hasConfirmedEnrollment = usableEnrollments.some((e) => e.accessSyncStatus === 'CONFIRMED');
    const hasAcknowledgedEnrollment = usableEnrollments.some((e) => e.accessSyncStatus === 'ACKNOWLEDGED');

    let syncStatus = 'NOT_MAPPED';
    if (mappedDevicesCount === 0) {
      syncStatus = 'NOT_MAPPED';
    } else if (failedCommandsCount > 0 || hasFailedEnrollment) {
      syncStatus = 'FAILED';
    } else if (pendingCommandsCount > 0 || hasPendingEnrollment) {
      syncStatus = 'PENDING';
    } else if (hasConfirmedEnrollment || hasAcknowledgedEnrollment) {
      syncStatus = 'SYNCED';
    } else {
      syncStatus = 'PENDING';
    }

    const prefix =
      eligibility === 'ELIGIBLE'
        ? 'Eligible'
        : eligibility === 'FROZEN'
          ? 'Frozen'
          : 'Restricted';

    let syncDetail = 'No device mapped';
    if (syncStatus === 'FAILED') {
      syncDetail = 'Device sync failed';
    } else if (syncStatus === 'PENDING') {
      if (sentCommandsCount > 0 || hasDispatchedEnrollment) {
        syncDetail = 'Command sent to device (awaiting acknowledgement)';
      } else if (hasOutOfSyncEnrollment) {
        syncDetail = 'Device offline — synchronization pending';
      } else {
        syncDetail = 'Synchronization pending (command queued)';
      }
    } else if (syncStatus === 'SYNCED') {
      syncDetail =
        hasConfirmedEnrollment && !hasAcknowledgedEnrollment
          ? 'Device confirmed'
          : 'Device acknowledged';
    }

    return {
      eligibility,
      syncStatus,
      pendingCommandsCount,
      failedCommandsCount,
      mappedDevicesCount,
      lastSyncedAt,
      label: `${prefix} — ${syncDetail}`,
    };
  });

module.exports = {
  ACCESS_CONFIG,
  syncDeviceUserAccess,
  syncMemberBiometricAccessOnMembershipChange,
  getMemberBiometricAccessSummary,
  syncStaffDeviceAccess,
  revokeDeviceUserAccess,
  restoreDeviceUserAccess,
  reconcileDeviceAccess,
  reconcileAllDeviceAccess,
  getDeviceAccessSyncStatus,
  retryPendingAccessCommands,
  handleAccessPermissionAcknowledgement,
  handleOperLogUserConfig,
};
