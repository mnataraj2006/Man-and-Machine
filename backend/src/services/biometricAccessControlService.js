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
const { resolveDeviceAccessConfig } = require('./biometricAdapters/deviceCatalog');

const ACCESS_CONFIG = Object.freeze({
  ALLOWED: { grp: 1, tz: '0000000100000000', action: 'RESTORE_ACCESS' },
  DENIED: { grp: 2, tz: '0000000000000000', action: 'REVOKE_ACCESS' },
});

const getEnrollmentDeviceState = (enrollment, deviceId) => {
  const dStr = String(deviceId || '');
  const list = Array.isArray(enrollment?.deviceAccessStates) ? enrollment.deviceAccessStates : [];
  return list.find((s) => String(s.deviceId) === dStr) || null;
};

const upsertEnrollmentDeviceState = (enrollment, deviceId, patch = {}) => {
  const dStr = String(deviceId || '');
  if (!dStr) return null;
  if (!Array.isArray(enrollment.deviceAccessStates)) {
    enrollment.deviceAccessStates = [];
  }
  let entry = enrollment.deviceAccessStates.find((s) => String(s.deviceId) === dStr);
  if (!entry) {
    enrollment.deviceAccessStates.push({
      deviceId,
      biometricUserId: enrollment.biometricUserId || '',
      ...patch,
    });
    entry = enrollment.deviceAccessStates[enrollment.deviceAccessStates.length - 1];
  } else {
    Object.assign(entry, patch);
  }
  return entry;
};

const generateAccessCommandId = () => {
  const epochSlice = Math.floor(Date.now() / 1000) % 2000000;
  const rand = Math.floor(100 + Math.random() * 900);
  return `${epochSlice}${rand}`;
};

const logAccessEvent = async ({
  tenantId = null,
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
      tenantId,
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

  const isBiometricAllowed = Boolean(evalResult.eligible && evalResult.biometricEligible !== false);
  const desiredState = isBiometricAllowed ? 'ALLOWED' : 'DENIED';
  const defaultDesiredConfig = ACCESS_CONFIG[desiredState];
  const nextReason = isBiometricAllowed
    ? ''
    : evalResult.biometricDenialReason || evalResult.reason || 'MEMBERSHIP_INACTIVE';

  if (isBiometricAllowed) {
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

  const ACCESS_SYNCABLE_STATUSES = [
    'ENROLLED',
    'DEVICE_USER_READY',
    'DEVICE_USER_SYNCING',
    'AWAITING_PHYSICAL_ENROLLMENT',
    'EXISTING_ENROLLMENT_AWAITING_VERIFICATION',
    'EXISTING_ENROLLMENT_VERIFIED',
  ];

  for (const enrollment of enrollments) {
    const stateChanged =
      enrollment.accessState !== desiredState ||
      enrollment.desiredAccessState !== desiredState ||
      enrollment.desiredAccessGroup !== defaultDesiredConfig.grp ||
      enrollment.desiredTimezone !== defaultDesiredConfig.tz ||
      enrollment.accessDenialReason !== nextReason;

    const isExplicitlyRevoked =
      enrollment.consentStatus === 'WITHDRAWN' || enrollment.status === 'REVOKED';
    const isPhysicallyEnrolled =
      ['ENROLLED', 'FACE_ENROLLED'].includes(enrollment.status) ||
      enrollment.faceEnrollmentStatus === 'ENROLLED' ||
      enrollment.fingerprintEnrollmentStatus === 'ENROLLED';
    const hasBiometricAuthorization =
      !isExplicitlyRevoked &&
      (enrollment.consentStatus === 'GRANTED' || isPhysicallyEnrolled);
    const consentMissingForGrant = isBiometricAllowed && !hasBiometricAuthorization;

    if (stateChanged) {
      const reasonTag = membershipChangeReason ? ` [${membershipChangeReason}]` : '';
      enrollment.permissionVersion = (enrollment.permissionVersion || 0) + 1;
      enrollment.accessState = desiredState;
      enrollment.accessDenialReason = nextReason;
      enrollment.accessUpdatedAt = now;
      enrollment.desiredAccessState = desiredState;
      enrollment.desiredAccessGroup = defaultDesiredConfig.grp;
      enrollment.desiredTimezone = defaultDesiredConfig.tz;
      enrollment.accessStateReason = nextReason;
      enrollment.accessStateUpdatedAt = now;

      enrollment.history.push({
        action: isBiometricAllowed
          ? consentMissingForGrant
            ? 'BIOMETRIC_ACCESS_RESTORE_PENDING_AUTH'
            : 'BIOMETRIC_ACCESS_RESTORED'
          : 'BIOMETRIC_ACCESS_SUSPENDED',
        fromStatus: enrollment.status,
        toStatus: enrollment.status,
        actorUserId,
        note: isBiometricAllowed
          ? consentMissingForGrant
            ? `Membership active${reasonTag} — physical device access restore awaiting biometric authorization.`
            : `Membership active${reasonTag} — biometric facility access restore queued (existing PIN & face enrollment preserved).`
          : `Membership ineligible (${nextReason})${reasonTag} — biometric facility access denied (face template & PIN preserved).`,
        timestamp: now,
      });
    }

    // Collect all target (deviceId, pin) associations for this enrollment (primary + secondary mappings)
    const activeMappingsForClient = await BiometricUserMapping.find({
      clientProfileId: profile._id,
      subjectType: 'CLIENT',
      branchId: enrollment.branchId,
      status: 'ACTIVE',
    }).lean();

    const targetMap = new Map();
    const primaryPin = String(enrollment.biometricUserId || '').trim();
    if (enrollment.assignedDeviceId && primaryPin) {
      targetMap.set(String(enrollment.assignedDeviceId), {
        deviceId: enrollment.assignedDeviceId,
        pin: primaryPin,
        isPrimary: true,
      });
    }
    for (const m of activeMappingsForClient) {
      const dStr = String(m.deviceId || '');
      const mPin = String(m.biometricUserId || primaryPin || '').trim();
      if (!dStr || !mPin) continue;
      if (!targetMap.has(dStr)) {
        targetMap.set(dStr, {
          deviceId: m.deviceId,
          pin: mPin,
          isPrimary: String(enrollment.assignedDeviceId || '') === dStr,
        });
      }
    }

    // Early skip only when enrollment status is non-syncable, no targets exist, or explicitly revoked/withdrawn for grant.
    // Unenrolled active members missing from physical device MUST still pass through to the per-target loop for Case C provisioning.
    const skipEntireEnrollment =
      !ACCESS_SYNCABLE_STATUSES.includes(enrollment.status) ||
      (isBiometricAllowed && isExplicitlyRevoked) ||
      targetMap.size === 0;
    if (skipEntireEnrollment) {
      if (isBiometricAllowed && isExplicitlyRevoked) {
        enrollment.accessSyncStatus = 'OUT_OF_SYNC';
        enrollment.accessSyncError =
          'Biometric consent withdrawn or enrollment revoked; physical device access cannot be restored.';
      }
      await enrollment.save();
      results.push({
        enrollmentId: String(enrollment._id),
        queued: false,
        reason:
          !ACCESS_SYNCABLE_STATUSES.includes(enrollment.status)
            ? `ENROLLMENT_STATUS_${enrollment.status}`
            : isBiometricAllowed && isExplicitlyRevoked
              ? 'CONSENT_WITHDRAWN_OR_REVOKED'
              : 'NO_ASSIGNED_DEVICE_OR_PIN',
      });
      continue;
    }

    for (const target of targetMap.values()) {
      const cleanPin = target.pin;
      const isPrimaryTarget = target.isPrimary || targetMap.size === 1;

      const [device, mapping] = await Promise.all([
        BiometricDevice.findById(target.deviceId),
        BiometricUserMapping.findOne({
          deviceId: target.deviceId,
          biometricUserId: cleanPin,
        }).lean(),
      ]);

      if (!device || !device.isActive || ['DISABLED', 'REPLACED'].includes(device.status)) {
        upsertEnrollmentDeviceState(enrollment, target.deviceId, {
          biometricUserId: cleanPin,
          desiredAccessState: desiredState,
          accessSyncStatus: 'OUT_OF_SYNC',
          accessSyncError: 'Assigned device is missing, disabled, or replaced.',
        });
        if (isPrimaryTarget) {
          enrollment.accessSyncStatus = 'OUT_OF_SYNC';
          enrollment.accessSyncError = 'Assigned device is missing, disabled, or replaced.';
        }
        results.push({ enrollmentId: String(enrollment._id), deviceId: String(target.deviceId), queued: false, reason: 'DEVICE_INACTIVE_OR_REPLACED' });
        continue;
      }

      if (String(device.branchId) !== String(enrollment.branchId)) {
        upsertEnrollmentDeviceState(enrollment, device._id, {
          biometricUserId: cleanPin,
          desiredAccessState: desiredState,
          accessSyncStatus: 'FAILED',
          accessSyncError: 'Branch mismatch between enrollment and device.',
        });
        if (isPrimaryTarget) {
          enrollment.accessSyncStatus = 'FAILED';
          enrollment.accessSyncError = 'Branch mismatch between enrollment and device.';
        }
        results.push({ enrollmentId: String(enrollment._id), deviceId: String(device._id), queued: false, reason: 'BRANCH_MISMATCH' });
        continue;
      }

      if (device.communicationProtocol !== 'ADMS') {
        results.push({ enrollmentId: String(enrollment._id), deviceId: String(device._id), queued: false, reason: 'PROTOCOL_NOT_ADMS' });
        continue;
      }

      if (mapping && String(mapping.clientProfileId || '') !== String(profile._id)) {
        upsertEnrollmentDeviceState(enrollment, device._id, {
          biometricUserId: cleanPin,
          desiredAccessState: desiredState,
          accessSyncStatus: 'FAILED',
          accessSyncError: `PIN ${cleanPin} is mapped to another member.`,
        });
        if (isPrimaryTarget) {
          enrollment.accessSyncStatus = 'FAILED';
          enrollment.accessSyncError = `PIN ${cleanPin} is mapped to another member.`;
        }
        results.push({ enrollmentId: String(enrollment._id), deviceId: String(device._id), queued: false, reason: 'PIN_MAPPING_CONFLICT' });
        continue;
      }

      const deviceAccessCfg = resolveDeviceAccessConfig(device);
      const desiredConfig = isBiometricAllowed ? deviceAccessCfg.allowed : deviceAccessCfg.denied;

      if (!deviceAccessCfg.supportsAccessControl) {
        results.push({
          enrollmentId: String(enrollment._id),
          deviceId: String(device._id),
          queued: false,
          reason: 'ATTENDANCE_ONLY_DEVICE',
        });
        continue;
      }

      // Controlled hardware activation gate: do not fire ADMS commands until device opt-in is enabled
      if (!device.accessControlSyncEnabled) {
        results.push({
          enrollmentId: String(enrollment._id),
          deviceId: String(device._id),
          queued: false,
          reason: device.accessControlSyncManuallyConfigured
            ? 'DEVICE_ACCESS_CONTROL_DISABLED_BY_ADMIN'
            : 'DEVICE_ACCESS_CONTROL_SYNC_DISABLED',
        });
        continue;
      }

      const discoveredList = Array.isArray(device.discoveredUsers) ? device.discoveredUsers : [];
      const discoveredEntry = discoveredList.find(
        (u) => String(u.biometricUserId || u.pin || '').trim() === String(cleanPin).trim()
      ) || null;
      const isMissingFromDevice = !discoveredEntry;

      // Case C: Eligible member missing from physical device (and not explicitly revoked/withdrawn)
      // MUST be provisioned so their PIN & Name appear on the device for physical enrollment,
      // without fabricating biometric consent or bypassing revocation.
      const needsMissingUserProvisioning =
        isBiometricAllowed && !isExplicitlyRevoked && isMissingFromDevice;

      if (consentMissingForGrant && !needsMissingUserProvisioning) {
        upsertEnrollmentDeviceState(enrollment, device._id, {
          biometricUserId: cleanPin,
          desiredAccessState: desiredState,
          accessSyncStatus: 'OUT_OF_SYNC',
          accessSyncError: 'Biometric authorization/consent required before restoring physical device access.',
        });
        if (isPrimaryTarget) {
          enrollment.accessSyncStatus = 'OUT_OF_SYNC';
          enrollment.accessSyncError =
            'Biometric authorization/consent required before restoring physical device access.';
        }
        results.push({
          enrollmentId: String(enrollment._id),
          deviceId: String(device._id),
          queued: false,
          reason: 'CONSENT_NOT_GRANTED',
        });
        continue;
      }

      const devState = getEnrollmentDeviceState(enrollment, device._id);
      const effectiveAppliedGrp = devState ? devState.appliedAccessGroup : (isPrimaryTarget ? enrollment.appliedAccessGroup : null);
      const effectiveAppliedTz = devState ? devState.appliedTimezone : (isPrimaryTarget ? enrollment.appliedTimezone : '');
      const effectiveSyncStatus = devState ? devState.accessSyncStatus : (isPrimaryTarget ? enrollment.accessSyncStatus : 'NOT_SYNCED');

      const alreadyConfirmedOnDevice =
        !isMissingFromDevice &&
        effectiveAppliedGrp === desiredConfig.grp &&
        effectiveAppliedTz === desiredConfig.tz &&
        effectiveSyncStatus === 'CONFIRMED';

      if (alreadyConfirmedOnDevice && !forceQueue) {
        results.push({
          enrollmentId: String(enrollment._id),
          deviceId: String(device._id),
          queued: false,
          reason: 'ALREADY_CONFIRMED_ON_DEVICE',
        });
        continue;
      }

      // Validate & build strict credential-preserving command payload (preserves user + face/FP/card/passwd on device)
      const resolvedMemberName = profile.name || discoveredEntry?.name || `Member ${cleanPin}`;
      let built;
      try {
        built = buildDataUpdateUserInfoPayload({
          pin: cleanPin,
          name: resolvedMemberName,
          grp: desiredConfig.grp,
          tz: desiredConfig.tz,
          allowLeadingZeros: deviceAccessCfg.allowLeadingZeros,
          preserveCredentials: true,
        });
      } catch (buildErr) {
        upsertEnrollmentDeviceState(enrollment, device._id, {
          biometricUserId: cleanPin,
          desiredAccessState: desiredState,
          desiredAccessGroup: desiredConfig.grp,
          desiredTimezone: desiredConfig.tz,
          accessSyncStatus: 'FAILED',
          accessSyncError: buildErr.message,
        });
        if (isPrimaryTarget) {
          enrollment.accessSyncStatus = 'FAILED';
          enrollment.accessSyncError = buildErr.message;
        }
        results.push({ enrollmentId: String(enrollment._id), deviceId: String(device._id), queued: false, reason: 'INVALID_COMMAND_PAYLOAD', error: buildErr.message });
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
        const nextStatus = deviceOnline
          ? matchingActive.status === 'SENT'
            ? 'DISPATCHED'
            : 'QUEUED'
          : 'OUT_OF_SYNC';
        const nextErr = deviceOnline ? '' : 'Device is offline; command queued for next reconnect.';
        upsertEnrollmentDeviceState(enrollment, device._id, {
          biometricUserId: built.cleanPin,
          desiredAccessState: desiredState,
          desiredAccessGroup: desiredConfig.grp,
          desiredTimezone: desiredConfig.tz,
          accessSyncStatus: nextStatus,
          accessSyncError: nextErr,
          lastAccessCommandId: matchingActive.commandId,
          permissionVersion: enrollment.permissionVersion,
        });
        if (isPrimaryTarget) {
          enrollment.accessSyncStatus = nextStatus;
          enrollment.accessSyncError = nextErr;
          enrollment.lastAccessCommandId = matchingActive.commandId;
        }
        results.push({
          enrollmentId: String(enrollment._id),
          deviceId: String(device._id),
          queued: false,
          reusedCommandId: matchingActive.commandId,
          reason: 'ACTIVE_COMMAND_ALREADY_QUEUED',
        });
        continue;
      }

      const commandId = generateAccessCommandId();
      const inheritedSyncJobId = activeCommands.find((c) => c.syncJobId)?.syncJobId || null;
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
          tenantId: device.tenantId || effectiveTenantId || null,
          deviceId: device._id,
          branchId: device.branchId,
          commandId,
          commandType: 'DATA_UPDATE_USERINFO',
          commandPayload: built.payload,
          syncJobId: inheritedSyncJobId,
          targetPin: built.cleanPin,
          accessControlAction: desiredConfig.action,
          desiredAccessGroup: desiredConfig.grp,
          desiredTimezone: desiredConfig.tz,
          permissionVersion: enrollment.permissionVersion,
          status: 'PENDING',
          createdBy: actorUserId,
        });
        if (inheritedSyncJobId && cmd?._id) {
          const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
          await BiometricDeviceSyncJob.updateOne(
            { _id: inheritedSyncJobId, status: { $in: ['PENDING', 'SENT'] } },
            {
              $set: {
                commandId: cmd.commandId,
                deviceCommandId: cmd._id,
                responseStatus: 'COMMAND_SUPERSEDED_BY_ACCESS_CONTROL',
              },
            }
          ).catch(() => {});
        }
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
              deviceId: String(device._id),
              queued: false,
              reusedCommandId: winner.commandId,
              reason: 'CONCURRENT_COMMAND_DEDUPLICATED',
            });
            continue;
          }
        }
        throw createErr;
      }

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
      const nextStatus = deviceOnline ? 'QUEUED' : 'OUT_OF_SYNC';
      const nextErr = deviceOnline ? '' : 'Device is offline; command queued for next reconnect.';

      upsertEnrollmentDeviceState(enrollment, device._id, {
        biometricUserId: built.cleanPin,
        desiredAccessState: desiredState,
        desiredAccessGroup: desiredConfig.grp,
        desiredTimezone: desiredConfig.tz,
        accessSyncStatus: nextStatus,
        lastAccessCommandId: cmd.commandId,
        lastAccessCommandAt: now,
        accessSyncError: nextErr,
        permissionVersion: enrollment.permissionVersion,
      });

      if (isPrimaryTarget) {
        enrollment.desiredAccessGroup = desiredConfig.grp;
        enrollment.desiredTimezone = desiredConfig.tz;
        enrollment.accessSyncStatus = nextStatus;
        enrollment.lastAccessCommandId = cmd.commandId;
        enrollment.lastAccessCommandAt = now;
        enrollment.accessSyncError = nextErr;
        if (needsMissingUserProvisioning) {
          enrollment.deviceUserSyncStatus = 'PENDING';
        }
      }

      await logAccessEvent({
        tenantId: device.tenantId || effectiveTenantId || null,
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
        deviceId: String(device._id),
        queued: true,
        commandId: cmd.commandId,
        accessSyncStatus: nextStatus,
      });
    }

    await enrollment.save();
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
    const syncableStatuses = [
      'ENROLLED',
      'DEVICE_USER_READY',
      'EXISTING_ENROLLMENT_AWAITING_VERIFICATION',
      'EXISTING_ENROLLMENT_VERIFIED',
    ];
    const mappedClientIds = await BiometricUserMapping.distinct('clientProfileId', {
      deviceId: device._id,
      subjectType: 'CLIENT',
      status: 'ACTIVE',
      clientProfileId: { $ne: null },
    });
    const deviceScopeOr = [
      { assignedDeviceId: device._id },
      { 'deviceAccessStates.deviceId': device._id },
      ...(mappedClientIds.length > 0 ? [{ clientProfileId: { $in: mappedClientIds }, branchId: device.branchId }] : []),
    ];
    const query = forceQueue
      ? { $or: deviceScopeOr, status: { $in: syncableStatuses } }
      : {
          $or: deviceScopeOr,
          status: { $in: syncableStatuses },
          $or2: undefined,
        };
    if (!forceQueue) {
      delete query.$or2;
      query.$and = [
        { $or: deviceScopeOr },
        {
          $or: [
            { accessSyncStatus: { $in: ['NOT_SYNCED', 'OUT_OF_SYNC', 'FAILED', 'UNVERIFIED'] } },
            {
              deviceAccessStates: {
                $elemMatch: {
                  deviceId: device._id,
                  accessSyncStatus: { $in: ['NOT_SYNCED', 'OUT_OF_SYNC', 'FAILED', 'UNVERIFIED'] },
                },
              },
            },
            {
              deviceAccessStates: { $not: { $elemMatch: { deviceId: device._id } } },
            },
          ],
        },
      ];
      delete query.$or;
    }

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

  const accessConfig = resolveDeviceAccessConfig(device);
  const memberFilter = {
    $or: [{ assignedDeviceId: device._id }, { 'deviceAccessStates.deviceId': device._id }],
    status: { $in: ['ENROLLED', 'DEVICE_USER_READY', 'EXISTING_ENROLLMENT_AWAITING_VERIFICATION', 'EXISTING_ENROLLMENT_VERIFIED'] },
  };
  const [countsAgg, recentPending, enrolledMembers, lastConfirmed] = await Promise.all([
    BiometricEnrollment.aggregate([
      { $match: memberFilter },
      { $group: { _id: '$accessSyncStatus', count: { $sum: 1 } } },
    ]),
    BiometricDeviceCommand.find({
      deviceId: device._id,
      accessControlAction: { $in: ['REVOKE_ACCESS', 'RESTORE_ACCESS'] },
      status: { $in: ['PENDING', 'SENT', 'FAILED', 'EXPIRED'] },
    })
      .select('commandId targetPin accessControlAction desiredAccessGroup desiredTimezone status retryCount response error createdAt sentAt acknowledgedAt')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    BiometricEnrollment.find(memberFilter)
      .populate('clientProfileId', 'name clientId status')
      .select(
        'assignedDeviceId clientProfileId biometricUserId desiredAccessState desiredAccessGroup desiredTimezone appliedAccessGroup appliedTimezone accessSyncStatus accessStateReason accessSyncError lastAccessCommandId lastAccessCommandAt lastAccessAcknowledgedAt lastDeviceConfigReportedAt hardwarePermissionVerified deviceAccessStates'
      )
      .sort({ accessStateUpdatedAt: -1, updatedAt: -1 })
      .limit(50)
      .lean(),
    BiometricEnrollment.findOne({
      ...memberFilter,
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

  const latestCmdIds = enrolledMembers
    .map((m) => {
      const ds = (m.deviceAccessStates || []).find((s) => String(s.deviceId) === String(device._id));
      return ds?.lastAccessCommandId || m.lastAccessCommandId;
    })
    .filter(Boolean);
  const latestCmdDocs = latestCmdIds.length > 0
    ? await BiometricDeviceCommand.find({ deviceId: device._id, commandId: { $in: latestCmdIds } })
        .select('commandId status retryCount response error sentAt acknowledgedAt createdAt')
        .lean()
    : [];
  const latestCmdById = new Map(latestCmdDocs.map((c) => [c.commandId, c]));

  return {
    deviceId: String(device._id),
    serialNumber: device.serialNumber,
    accessControlSyncEnabled: Boolean(device.accessControlSyncEnabled),
    accessControlSyncManuallyConfigured: Boolean(device.accessControlSyncManuallyConfigured),
    hardwareRelayVerified: Boolean(device.hardwareRelayVerified),
    deviceConfigReadiness: {
      supportsAccessControl: accessConfig.supportsAccessControl,
      accessGroupModel: accessConfig.accessGroupModel,
      requiresManualTzSetup: accessConfig.requiresManualTzSetup,
      manualSetupSummary: accessConfig.manualSetupSummary,
      manualSteps: accessConfig.manualSteps,
      readyForEnforcement: Boolean(
        device.accessControlSyncEnabled &&
          accessConfig.supportsAccessControl &&
          device.hardwareRelayVerified
      ),
    },
    effectiveStatus: computeEffectiveStatus(device),
    lastSeenAt: device.lastSeenAt || null,
    lastSuccessfulSyncAt: lastConfirmed?.lastDeviceConfigReportedAt || null,
    outOfSyncCount: statusCounts.OUT_OF_SYNC || 0,
    failedCount: statusCounts.FAILED || 0,
    statusCounts,
    recentCommands: recentPending,
    memberStatuses: enrolledMembers.map((m) => {
      const ds = (m.deviceAccessStates || []).find((s) => String(s.deviceId) === String(device._id));
      const cmdId = ds?.lastAccessCommandId || m.lastAccessCommandId || '';
      const cmdDoc = cmdId ? latestCmdById.get(cmdId) : null;
      return {
        enrollmentId: String(m._id),
        clientName: m.clientProfileId?.name || 'Member',
        clientId: m.clientProfileId?.clientId || '',
        biometricUserId: ds?.biometricUserId || m.biometricUserId,
        desiredAccessState: ds?.desiredAccessState || m.desiredAccessState,
        desiredAccessGroup: ds?.desiredAccessGroup ?? m.desiredAccessGroup,
        desiredTimezone: ds?.desiredTimezone || m.desiredTimezone,
        appliedAccessGroup: ds ? ds.appliedAccessGroup : m.appliedAccessGroup,
        appliedTimezone: ds ? ds.appliedTimezone : m.appliedTimezone,
        accessSyncStatus: ds?.accessSyncStatus || m.accessSyncStatus,
        accessStateReason: m.accessStateReason,
        accessSyncError: ds ? ds.accessSyncError : m.accessSyncError,
        lastAccessCommandId: cmdId,
        commandStatus: cmdDoc?.status || '',
        retryCount: cmdDoc?.retryCount || 0,
        deviceResponse: cmdDoc?.response || '',
        lastAccessCommandAt: ds?.lastAccessCommandAt || m.lastAccessCommandAt,
        lastAccessAcknowledgedAt: ds?.lastAccessAcknowledgedAt || m.lastAccessAcknowledgedAt,
        lastDeviceConfigReportedAt: ds?.lastDeviceConfigReportedAt || m.lastDeviceConfigReportedAt,
        hardwarePermissionVerified: Boolean(ds ? ds.hardwarePermissionVerified : m.hardwarePermissionVerified),
      };
    }),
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
    $or: [{ assignedDeviceId: device._id }, { 'deviceAccessStates.deviceId': device._id }],
    branchId: device.branchId,
    biometricUserId: cmd.targetPin,
    status: { $in: ['ENROLLED', 'DEVICE_USER_READY', 'EXISTING_ENROLLMENT_AWAITING_VERIFICATION', 'EXISTING_ENROLLMENT_VERIFIED'] },
  });

  if (!enrollment) return null;

  const devState = getEnrollmentDeviceState(enrollment, device._id);
  const currentPermVersion = devState?.permissionVersion ?? enrollment.permissionVersion ?? 0;

  // Ignore acknowledgement if a newer permissionVersion has already been issued
  if (
    typeof cmd.permissionVersion === 'number' &&
    currentPermVersion > cmd.permissionVersion
  ) {
    return enrollment;
  }

  const isPrimary = String(enrollment.assignedDeviceId || '') === String(device._id);
  const deviceAccessCfg = resolveDeviceAccessConfig(device);

  if (isSuccess) {
    const appliedCfg =
      cmd.accessControlAction === 'REVOKE_ACCESS'
        ? deviceAccessCfg.denied
        : deviceAccessCfg.allowed;
    upsertEnrollmentDeviceState(enrollment, device._id, {
      lastAccessAcknowledgedAt: now,
      accessSyncStatus: 'ACKNOWLEDGED',
      accessSyncError: '',
      appliedAccessGroup: appliedCfg.grp,
      appliedTimezone: appliedCfg.tz,
    });
    if (isPrimary) {
      enrollment.lastAccessAcknowledgedAt = now;
      enrollment.accessSyncStatus = 'ACKNOWLEDGED';
      enrollment.accessSyncError = '';
      enrollment.appliedAccessGroup = appliedCfg.grp;
      enrollment.appliedTimezone = appliedCfg.tz;
    }
  } else {
    const errMsg = `Device returned error code ${returnCode}`;
    upsertEnrollmentDeviceState(enrollment, device._id, {
      accessSyncStatus: 'FAILED',
      accessSyncRetryCount: ((devState?.accessSyncRetryCount || 0) + 1),
      accessSyncError: errMsg,
    });
    if (isPrimary) {
      enrollment.accessSyncStatus = 'FAILED';
      enrollment.accessSyncRetryCount = (enrollment.accessSyncRetryCount || 0) + 1;
      enrollment.accessSyncError = errMsg;
    }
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
    $or: [{ assignedDeviceId: device._id }, { 'deviceAccessStates.deviceId': device._id }],
    branchId: device.branchId,
    biometricUserId: String(pin).trim(),
    status: { $in: ['ENROLLED', 'DEVICE_USER_READY', 'EXISTING_ENROLLMENT_AWAITING_VERIFICATION', 'EXISTING_ENROLLMENT_VERIFIED'] },
  });

  if (!enrollment) return null;

  const devState = getEnrollmentDeviceState(enrollment, device._id);
  const isPrimary = String(enrollment.assignedDeviceId || '') === String(device._id);
  const lastReportedAt = devState?.lastDeviceConfigReportedAt || (isPrimary ? enrollment.lastDeviceConfigReportedAt : null);

  if (
    lastReportedAt &&
    new Date(reportedAt).getTime() < new Date(lastReportedAt).getTime()
  ) {
    return enrollment;
  }

  const parsedGrp = grp !== null && grp !== undefined && grp !== '' ? Number(grp) : null;
  const cleanTz = String(tz || '').trim();

  const devPatch = { lastDeviceConfigReportedAt: reportedAt };
  if (parsedGrp !== null && !Number.isNaN(parsedGrp)) {
    devPatch.appliedAccessGroup = parsedGrp;
    if (isPrimary) enrollment.appliedAccessGroup = parsedGrp;
  }
  if (cleanTz) {
    devPatch.appliedTimezone = cleanTz;
    if (isPrimary) enrollment.appliedTimezone = cleanTz;
  }
  if (isPrimary) enrollment.lastDeviceConfigReportedAt = reportedAt;

  const desiredGrp = devState?.desiredAccessGroup ?? enrollment.desiredAccessGroup;
  const desiredTz = devState?.desiredTimezone || enrollment.desiredTimezone;
  const appliedGrp = devPatch.appliedAccessGroup ?? devState?.appliedAccessGroup ?? (isPrimary ? enrollment.appliedAccessGroup : null);
  const permVersion = devState?.permissionVersion ?? enrollment.permissionVersion;
  const cmdIssuedAt = devState?.lastAccessCommandAt || (isPrimary ? enrollment.lastAccessCommandAt : null);
  const cmdAckAt = devState?.lastAccessAcknowledgedAt || (isPrimary ? enrollment.lastAccessAcknowledgedAt : null);

  if (desiredGrp !== undefined && appliedGrp !== null) {
    const grpMatches = appliedGrp === desiredGrp;
    const tzMatches = !cleanTz || !desiredTz || cleanTz === desiredTz;

    // Do not promote to CONFIRMED if a newer command for the current permissionVersion is still unacknowledged
    const inFlightCurrent = await BiometricDeviceCommand.findOne({
      deviceId: device._id,
      targetPin: String(pin).trim(),
      accessControlAction: { $in: ['REVOKE_ACCESS', 'RESTORE_ACCESS'] },
      permissionVersion: permVersion,
      status: { $in: ['PENDING', 'SENT'] },
    })
      .select('_id status')
      .lean();

    const reportedTs = new Date(reportedAt).getTime();
    const cmdIssuedTs = cmdIssuedAt ? new Date(cmdIssuedAt).getTime() : null;
    const cmdAckTs = cmdAckAt ? new Date(cmdAckAt).getTime() : null;

    // Report is correlated with the latest command only if no command was issued,
    // or the latest command was acknowledged and this OPERLOG arrived at/after acknowledgement.
    const isCorrelatedWithLatestCommand =
      !cmdIssuedTs || (cmdAckTs !== null && reportedTs >= cmdAckTs);

    if (grpMatches && tzMatches && !inFlightCurrent && isCorrelatedWithLatestCommand) {
      devPatch.accessSyncStatus = 'CONFIRMED';
      devPatch.accessSyncError = '';
      devPatch.hardwarePermissionVerified = Boolean(device.hardwareRelayVerified);
      if (isPrimary) {
        enrollment.accessSyncStatus = 'CONFIRMED';
        enrollment.accessSyncError = '';
        enrollment.hardwarePermissionVerified = Boolean(device.hardwareRelayVerified);
      }
    } else if (!inFlightCurrent && device.accessControlSyncEnabled) {
      devPatch.accessSyncStatus = 'OUT_OF_SYNC';
      if (isPrimary) enrollment.accessSyncStatus = 'OUT_OF_SYNC';
    }
  }
  upsertEnrollmentDeviceState(enrollment, device._id, devPatch);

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

  const staffAccessCfg = resolveDeviceAccessConfig(device);
  const resolvedStaffConfig = allowed ? staffAccessCfg.allowed : staffAccessCfg.denied;

  let built;
  try {
    built = buildDataUpdateUserInfoPayload({
      pin: cleanPin,
      name: name || `${subjectType} ${cleanPin}`,
      grp: resolvedStaffConfig.grp,
      tz: resolvedStaffConfig.tz,
      allowLeadingZeros: staffAccessCfg.allowLeadingZeros,
      allowAlphanumeric: staffAccessCfg.allowAlphanumeric,
      preserveCredentials: true,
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
    tenantId: device.tenantId || null,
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
        ['ENROLLED', 'DEVICE_USER_READY', 'EXISTING_ENROLLMENT_AWAITING_VERIFICATION', 'EXISTING_ENROLLMENT_VERIFIED'].includes(e.status)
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
