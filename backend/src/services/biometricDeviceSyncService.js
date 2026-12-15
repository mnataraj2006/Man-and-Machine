const mongoose = require('mongoose');
const Tenant = require('../models/Tenant');
const { getActiveTenantContext, runWithSystemTenantContext } = require('../utils/tenantContext');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
const BiometricDeviceLog = require('../models/BiometricDeviceLog');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
require('../models/Employee');
require('../models/TrainerProfile');
const {
  assertAdminBranchAccess,
  ALLOWED_REMOTE_USER_COMMAND,
  ALLOWED_DELETE_USER_COMMAND,
  buildDataUpdateUserInfoPayload,
  queueDeviceCommand,
  recoverStaleDeviceCommands,
} = require('./biometricDeviceService');
const { findSupportedModel } = require('./biometricAdapters/deviceCatalog');

const REMOTE_UNSUPPORTED_REASON =
  'Remote device-user creation is not supported/verified for this device firmware. Manual device-user creation remains required.';

const isRemoteUserSyncEnabled = () => process.env.BIOMETRIC_REMOTE_USER_SYNC !== 'false';

const deviceSupportsRemoteUserSync = (device) => {
  if (!device) return false;
  if (device.supportsRemoteEnrollment) return true;
  if (device.capabilities?.supportsRemoteUserSync) return true;
  const spec = findSupportedModel(device.manufacturer, device.model);
  return Boolean(spec?.capabilities?.supportsRemoteUserSync);
};

const extractRefId = (val) => {
  if (!val) return null;
  if (typeof val === 'object' && val._id) return val._id;
  return val;
};

const normalizeNameTokens = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

const namesRoughlyMatch = (a, b) => {
  const ta = normalizeNameTokens(a);
  const tb = normalizeNameTokens(b);
  if (ta.length === 0 || tb.length === 0) return false; // Missing device name must not count as a confirmed match
  return ta.some((t) => tb.includes(t));
};

const admsRemoteAdapter = async ({ device, biometricUserId, name, syncJob = null, adminUser = null }) => {
  const cleanPin = String(biometricUserId || '').trim();
  const spec = findSupportedModel(device?.manufacturer, device?.model);
  const allowLeadingZeros = Boolean(
    device?.capabilities?.pinConstraints?.allowLeadingZeros ||
    device?.capabilities?.allowLeadingZeros ||
    spec?.pinConstraints?.allowLeadingZeros
  );
  const allowAlphanumeric = Boolean(
    device?.capabilities?.pinConstraints?.allowAlphanumeric ||
    device?.capabilities?.allowAlphanumeric ||
    spec?.pinConstraints?.allowAlphanumeric
  );
  const built = buildDataUpdateUserInfoPayload({ pin: cleanPin, name, allowLeadingZeros, allowAlphanumeric });
  const existingActiveCmd = await BiometricDeviceCommand.findOne({
    deviceId: device._id,
    commandType: ALLOWED_REMOTE_USER_COMMAND,
    targetPin: built.cleanPin,
    commandPayload: built.payload,
    accessControlAction: { $in: ['', 'USER_SYNC'] },
    status: { $in: ['PENDING', 'SENT'] },
  }).sort({ createdAt: -1 });

  if (existingActiveCmd) {
    if (syncJob?._id && !existingActiveCmd.syncJobId) {
      await BiometricDeviceCommand.updateOne(
        { _id: existingActiveCmd._id, syncJobId: null },
        { $set: { syncJobId: syncJob._id } }
      ).catch(() => {});
    }
    return {
      ok: true,
      queued: existingActiveCmd.status === 'PENDING' || existingActiveCmd.status === 'SENT',
      acknowledged: false,
      verified: false,
      reusedCommand: true,
      commandId: existingActiveCmd.commandId,
      deviceCommandId: existingActiveCmd._id,
      responseStatus: 'COMMAND_REUSED',
    };
  }

  const cmd = await queueDeviceCommand(
    device._id,
    {
      commandType: ALLOWED_REMOTE_USER_COMMAND,
      pin: cleanPin,
      name,
      syncJobId: syncJob?._id || null,
      allowLeadingZeros,
      allowAlphanumeric,
    },
    adminUser
  );

  return {
    ok: true,
    queued: true,
    acknowledged: false,
    verified: false,
    commandId: cmd.commandId,
    deviceCommandId: cmd._id,
    responseStatus: 'COMMAND_QUEUED',
  };
};

const syncEnrollmentDeviceUser = async ({
  enrollment,
  device,
  clientProfile = null,
  subject = null,
  adminUser = null,
  forceRetry = false,
  remoteAdapter = null,
}) => {
  const subjectType = enrollment?.subjectType || 'CLIENT';
  const subjectField =
    subjectType === 'EMPLOYEE'
      ? 'employeeId'
      : subjectType === 'TRAINER'
        ? 'trainerProfileId'
        : 'clientProfileId';
  const resolvedSubjectId =
    extractRefId(subject?._id) || extractRefId(enrollment?.[subjectField]) || extractRefId(clientProfile?._id) || null;
  const resolvedSubjectName =
    subject?.name || subject?.fullName || clientProfile?.name || clientProfile?.fullName || '';

  if (!enrollment || !device || !resolvedSubjectId) {
    const err = new Error('Enrollment, device, and subject profile are required for device user sync.');
    err.statusCode = 400;
    throw err;
  }

  const cleanBioId = String(enrollment.biometricUserId || '').trim();
  if (!cleanBioId) {
    const err = new Error('Biometric User ID must be assigned before syncing to device.');
    err.statusCode = 400;
    throw err;
  }

  if (String(device.branchId) !== String(enrollment.branchId)) {
    const err = new Error('Branch mismatch: device belongs to a different branch than the enrollment.');
    err.statusCode = 409;
    throw err;
  }

  // 1. Verify no active mapping conflict on this device
  const existingMapping = await BiometricUserMapping.findOne({
    deviceId: device._id,
    biometricUserId: cleanBioId,
    status: 'ACTIVE',
  }).lean();

  const existingSubjectId = existingMapping ? extractRefId(existingMapping[subjectField]) : null;
  const isSameSubject =
    existingMapping &&
    (existingMapping.subjectType || 'CLIENT') === subjectType &&
    existingSubjectId &&
    String(existingSubjectId) === String(resolvedSubjectId);

  if (existingMapping && !isSameSubject) {
    // Check if the existing mapping is orphaned (referenced profile no longer exists)
    let ownerStillExists = true;
    const ownerId =
      extractRefId(existingMapping.clientProfileId) ||
      extractRefId(existingMapping.employeeId) ||
      extractRefId(existingMapping.trainerProfileId);
    if (!ownerId) {
      ownerStillExists = false;
    } else if ((existingMapping.subjectType || 'CLIENT') === 'CLIENT') {
      const ClientProfile = mongoose.model('ClientProfile');
      const ownerDoc = await ClientProfile.findById(ownerId).select('_id status isDeleted').lean();
      ownerStillExists = Boolean(ownerDoc && !ownerDoc.isDeleted && ownerDoc.status !== 'DELETED');
    } else if (existingMapping.subjectType === 'EMPLOYEE') {
      const Employee = mongoose.model('Employee');
      const ownerDoc = await Employee.findById(ownerId).select('_id isDeleted').lean();
      ownerStillExists = Boolean(ownerDoc && !ownerDoc.isDeleted);
    }

    if (!ownerStillExists) {
      await BiometricUserMapping.updateOne(
        { _id: existingMapping._id },
        {
          $set: {
            subjectType,
            clientProfileId: subjectType === 'CLIENT' ? resolvedSubjectId : null,
            employeeId: subjectType === 'EMPLOYEE' ? resolvedSubjectId : null,
            trainerProfileId: subjectType === 'TRAINER' ? resolvedSubjectId : null,
            userId: subject?.userId || clientProfile?.userId || null,
            status: 'ACTIVE',
          },
        }
      );
    } else {
      const err = new Error(
        `Biometric ID ${cleanBioId} is already mapped to another user on ${device.deviceName}.`
      );
      err.statusCode = 409;
      throw err;
    }
  }

  // 2. Idempotency: reuse existing active/verified sync job unless forceRetry is requested
  // or a deletion/revocation occurred after the job was created.
  if (!forceRetry && enrollment.status !== 'REVOKED') {
    const existingJob = await BiometricDeviceSyncJob.findOne({
      enrollmentId: enrollment._id,
      deviceId: device._id,
      biometricUserId: cleanBioId,
      status: { $in: ['PENDING', 'SENT', 'ACKNOWLEDGED', 'VERIFIED'] },
    }).sort({ createdAt: -1 });

    if (existingJob) {
      const deletedAfterJob = await BiometricDeviceCommand.findOne({
        deviceId: device._id,
        targetPin: cleanBioId,
        commandType: ALLOWED_DELETE_USER_COMMAND,
        status: { $in: ['PENDING', 'SENT', 'ACKNOWLEDGED', 'COMPLETED'] },
        createdAt: { $gte: existingJob.createdAt },
      })
        .select('_id')
        .lean();
      if (!deletedAfterJob) {
        return { job: existingJob, enrollment, idempotentReused: true };
      }
    }
  }

  const now = new Date();
  const discovered = (device.discoveredUsers || []).find(
    (u) => String(u.pin || u.biometricUserId || '').trim() === cleanBioId
  );

  const jobSubjectFields = {
    subjectType,
    clientProfileId: subjectType === 'CLIENT' ? resolvedSubjectId : null,
    employeeId: subjectType === 'EMPLOYEE' ? resolvedSubjectId : null,
    trainerProfileId: subjectType === 'TRAINER' ? resolvedSubjectId : null,
    clientName: resolvedSubjectName,
  };

  // 3. If user already exists on the device, verify identity instead of creating a duplicate
  if (discovered) {
    const alreadyMappedToThisSubject = isSameSubject;
    const hasDeviceName = Boolean(discovered.name && String(discovered.name).trim());

    if (!alreadyMappedToThisSubject && !hasDeviceName) {
      const unverifiedReason = `Device user PIN ${cleanBioId} exists on ${device.deviceName} without a user name. Admin verification is required before marking DEVICE_USER_READY.`;
      const pendingJob = await BiometricDeviceSyncJob.create({
        tenantId: device.tenantId || enrollment.tenantId || null,
        enrollmentId: enrollment._id,
        ...jobSubjectFields,
        deviceId: device._id,
        branchId: device.branchId,
        biometricUserId: cleanBioId,
        operation: 'VERIFY_DEVICE_USER',
        status: 'PENDING',
        attemptCount: 1,
        lastAttemptAt: now,
        responseStatus: 'IDENTITY_UNVERIFIED',
        failureReason: unverifiedReason,
        alreadyPresentOnDevice: true,
        createdBy: adminUser?._id || null,
      });

      const prevStatus = enrollment.status;
      enrollment.deviceUserSyncJobId = pendingJob._id;
      enrollment.deviceUserSyncStatus = 'PENDING';
      enrollment.deviceUserSyncError = unverifiedReason;
      if (!['ENROLLED', 'REVOKED'].includes(enrollment.status)) {
        enrollment.status = 'AWAITING_PHYSICAL_ENROLLMENT';
        enrollment.faceEnrollmentStatus = 'PENDING';
      }
      enrollment.history.push({
        action: 'DEVICE_USER_IDENTITY_UNVERIFIED',
        fromStatus: prevStatus,
        toStatus: enrollment.status,
        actorUserId: adminUser?._id || null,
        note: unverifiedReason,
      });
      await enrollment.save();

      return { job: pendingJob, enrollment, idempotentReused: false };
    }

    if (!alreadyMappedToThisSubject && hasDeviceName && !namesRoughlyMatch(discovered.name, resolvedSubjectName)) {
      const conflictReason = `Existing device user "${discovered.name}" for PIN ${cleanBioId} on ${device.deviceName} does not match ${resolvedSubjectName}.`;
      const prevStatus = enrollment.status;
      const failedJob = await BiometricDeviceSyncJob.create({
        tenantId: device.tenantId || enrollment.tenantId || null,
        enrollmentId: enrollment._id,
        ...jobSubjectFields,
        deviceId: device._id,
        branchId: device.branchId,
        biometricUserId: cleanBioId,
        operation: 'VERIFY_DEVICE_USER',
        status: 'FAILED',
        attemptCount: 1,
        lastAttemptAt: now,
        responseStatus: 'IDENTITY_CONFLICT',
        failureReason: conflictReason,
        createdBy: adminUser?._id || null,
      });

      enrollment.deviceUserSyncJobId = failedJob._id;
      enrollment.deviceUserSyncStatus = 'FAILED';
      enrollment.deviceUserSyncError = conflictReason;
      enrollment.status = 'FAILED';
      enrollment.failureReason = conflictReason;
      enrollment.history.push({
        action: 'DEVICE_USER_SYNC_CONFLICT',
        fromStatus: prevStatus,
        toStatus: 'FAILED',
        actorUserId: adminUser?._id || null,
        note: conflictReason,
      });
      await enrollment.save();

      const err = new Error(conflictReason);
      err.statusCode = 409;
      throw err;
    }

    const verifiedJob = await BiometricDeviceSyncJob.create({
      tenantId: device.tenantId || enrollment.tenantId || null,
      enrollmentId: enrollment._id,
      ...jobSubjectFields,
      deviceId: device._id,
      branchId: device.branchId,
      biometricUserId: cleanBioId,
      operation: 'VERIFY_DEVICE_USER',
      status: 'VERIFIED',
      attemptCount: 1,
      lastAttemptAt: now,
      responseStatus: 'EXISTING_DEVICE_USER_MATCHED',
      verifiedAt: now,
      alreadyPresentOnDevice: true,
      createdBy: adminUser?._id || null,
    });

    const prevStatus = enrollment.status;
    enrollment.deviceUserSyncJobId = verifiedJob._id;
    enrollment.deviceUserSyncStatus = 'VERIFIED';
    enrollment.deviceUserSyncError = '';
    if (enrollment.status !== 'ENROLLED') {
      enrollment.status = 'DEVICE_USER_READY';
      enrollment.faceEnrollmentStatus = 'PENDING';
    }
    enrollment.history.push({
      action: 'DEVICE_USER_VERIFIED',
      fromStatus: prevStatus,
      toStatus: enrollment.status,
      actorUserId: adminUser?._id || null,
      note: `Biometric ID ${cleanBioId} verified on ${device.deviceName}. Subject may now enroll face physically.`,
    });
    await enrollment.save();

    await BiometricDeviceLog.create({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'USER_SYNC',
      status: 'SUCCESS',
      action: 'DEVICE_USER_VERIFIED',
      message: `Verified existing Biometric ID ${cleanBioId} for ${resolvedSubjectName} on ${device.deviceName}.`,
      actorUserId: adminUser?._id || null,
    });

    return { job: verifiedJob, enrollment, idempotentReused: false };
  }

  // 4. Create or retry CREATE_DEVICE_USER job
  let job = await BiometricDeviceSyncJob.findOne({
    enrollmentId: enrollment._id,
    deviceId: device._id,
    biometricUserId: cleanBioId,
    operation: 'CREATE_DEVICE_USER',
  }).sort({ createdAt: -1 });

  if (!job) {
    job = new BiometricDeviceSyncJob({
      tenantId: device.tenantId || enrollment.tenantId || null,
      enrollmentId: enrollment._id,
      ...jobSubjectFields,
      deviceId: device._id,
      branchId: device.branchId,
      biometricUserId: cleanBioId,
      operation: 'CREATE_DEVICE_USER',
      status: 'PENDING',
      createdBy: adminUser?._id || null,
    });
  }

  job.attemptCount += 1;
  job.lastAttemptAt = now;

  const effectiveAdapter = typeof remoteAdapter === 'function' ? remoteAdapter : admsRemoteAdapter;

  // Honest firmware & feature-flag guard: never fake device user creation
  if (!isRemoteUserSyncEnabled() || !deviceSupportsRemoteUserSync(device)) {
    job.status = 'FAILED';
    job.responseStatus = !isRemoteUserSyncEnabled() ? 'FEATURE_DISABLED' : 'FIRMWARE_UNSUPPORTED';
    job.failureReason = REMOTE_UNSUPPORTED_REASON;
    await job.save();

    const prevStatus = enrollment.status;
    enrollment.deviceUserSyncJobId = job._id;
    enrollment.deviceUserSyncStatus = 'FAILED';
    enrollment.deviceUserSyncError = REMOTE_UNSUPPORTED_REASON;
    if (!['ENROLLED', 'REVOKED'].includes(enrollment.status)) {
      enrollment.status = 'FAILED';
      enrollment.failureReason = REMOTE_UNSUPPORTED_REASON;
      enrollment.faceEnrollmentStatus = 'PENDING';
    }
    enrollment.history.push({
      action: 'DEVICE_USER_SYNC_UNSUPPORTED',
      fromStatus: prevStatus,
      toStatus: enrollment.status,
      actorUserId: adminUser?._id || null,
      note: REMOTE_UNSUPPORTED_REASON,
    });
    await enrollment.save();

    await BiometricDeviceLog.create({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'USER_SYNC',
      status: 'WARNING',
      action: 'DEVICE_USER_SYNC_UNSUPPORTED',
      message: `PIN ${cleanBioId} (${resolvedSubjectName}): ${REMOTE_UNSUPPORTED_REASON}`,
      actorUserId: adminUser?._id || null,
    });

    return { job, enrollment, idempotentReused: false };
  }

  // Verified remote sync execution path (only when feature flag + firmware support are active)
  job.status = 'PENDING';
  job.failureReason = '';
  await job.save();

  try {
    const adapterRes = await effectiveAdapter({
      device,
      biometricUserId: cleanBioId,
      name: resolvedSubjectName,
      privilege: '0',
      syncJob: job,
      adminUser,
    });

    if (!adapterRes || !adapterRes.ok) {
      throw new Error(adapterRes?.error || 'Device rejected remote user creation.');
    }

    const isVerifiedOnDevice = Boolean(adapterRes.verified);
    const isQueuedForPoll = Boolean(adapterRes.queued) && !adapterRes.acknowledged && !isVerifiedOnDevice;

    job.status = isVerifiedOnDevice ? 'VERIFIED' : isQueuedForPoll ? 'PENDING' : 'ACKNOWLEDGED';
    job.responseStatus = adapterRes.responseStatus || 'OK';
    job.failureReason = '';
    if (adapterRes.commandId) job.commandId = String(adapterRes.commandId);
    if (adapterRes.deviceCommandId) job.deviceCommandId = adapterRes.deviceCommandId;
    if (job.status === 'ACKNOWLEDGED') job.acknowledgedAt = new Date();
    if (isVerifiedOnDevice) job.verifiedAt = new Date();
    await job.save();

    const prevStatus = enrollment.status;
    enrollment.deviceUserSyncJobId = job._id;
    enrollment.deviceUserSyncStatus = job.status;
    enrollment.deviceUserSyncError = '';
    enrollment.failureReason = '';
    if (enrollment.faceEnrollmentStatus !== 'ENROLLED') {
      enrollment.faceEnrollmentStatus = 'PENDING'; // Never falsely mark face enrolled after user creation
    }

    if (isVerifiedOnDevice) {
      enrollment.status = 'DEVICE_USER_READY';
      enrollment.history.push({
        action: 'DEVICE_USER_SYNCED',
        fromStatus: prevStatus,
        toStatus: 'DEVICE_USER_READY',
        actorUserId: adminUser?._id || null,
        note: `Device user ${cleanBioId} verified on ${device.deviceName}. Awaiting physical face enrollment.`,
      });
    } else if (isQueuedForPoll) {
      enrollment.status = 'DEVICE_USER_SYNCING';
      enrollment.history.push({
        action: 'DEVICE_USER_SYNC_QUEUED',
        fromStatus: prevStatus,
        toStatus: 'DEVICE_USER_SYNCING',
        actorUserId: adminUser?._id || null,
        note: `Queued DATA UPDATE USERINFO for PIN ${cleanBioId} on ${device.deviceName} (CMD ${job.commandId || 'pending'}).`,
      });
    } else {
      enrollment.status = 'AWAITING_PHYSICAL_ENROLLMENT';
      enrollment.history.push({
        action: 'DEVICE_USER_SYNC_ACKNOWLEDGED',
        fromStatus: prevStatus,
        toStatus: 'AWAITING_PHYSICAL_ENROLLMENT',
        actorUserId: adminUser?._id || null,
        note: `Device user ${cleanBioId} command acknowledged by ${device.deviceName}. Awaiting OPERLOG confirmation before marking READY.`,
      });
    }
    await enrollment.save();

    await BiometricDeviceLog.create({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'USER_SYNC',
      status: 'SUCCESS',
      action: isQueuedForPoll ? 'DEVICE_USER_SYNC_QUEUED' : 'DEVICE_USER_SYNCED',
      message: `Device user ${cleanBioId} sync ${job.status} on ${device.deviceName}.`,
      actorUserId: adminUser?._id || null,
    });

    return { job, enrollment, idempotentReused: false };
  } catch (syncErr) {
    job.status = 'FAILED';
    job.responseStatus = 'ERROR';
    job.failureReason = syncErr.message || 'Remote device user sync failed.';
    const maxAttempts = job.maxAttempts || 5;
    if (job.attemptCount < maxAttempts) {
      const backoffMs = Math.min(30 * 60 * 1000, 30 * 1000 * Math.pow(2, Math.max(0, job.attemptCount - 1)));
      job.nextRetryAt = new Date(Date.now() + backoffMs);
    } else {
      job.nextRetryAt = null;
    }
    await job.save();

    const prevStatus = enrollment.status;
    enrollment.deviceUserSyncJobId = job._id;
    enrollment.deviceUserSyncStatus = 'FAILED';
    enrollment.deviceUserSyncError = job.failureReason;
    // Keep manual physical enrollment fallback available on failed remote dispatch
    if (!['ENROLLED', 'REVOKED', 'REJECTED'].includes(enrollment.status)) {
      enrollment.status = 'AWAITING_PHYSICAL_ENROLLMENT';
      if (enrollment.faceEnrollmentStatus !== 'ENROLLED') {
        enrollment.faceEnrollmentStatus = 'PENDING';
      }
    }
    enrollment.failureReason = job.failureReason;
    enrollment.history.push({
      action: 'DEVICE_USER_SYNC_FAILED',
      fromStatus: prevStatus,
      toStatus: enrollment.status,
      actorUserId: adminUser?._id || null,
      note: job.failureReason,
    });
    await enrollment.save();

    return { job, enrollment, idempotentReused: false };
  }
};

const retryDeviceUserSync = async (enrollmentId, adminUser = null, { remoteAdapter = null } = {}) => {
  if (!mongoose.Types.ObjectId.isValid(enrollmentId)) {
    const err = new Error('Invalid enrollment ID.');
    err.statusCode = 400;
    throw err;
  }

  const enrollment = await BiometricEnrollment.findById(enrollmentId)
    .populate('clientProfileId')
    .populate('employeeId')
    .populate({ path: 'trainerProfileId', populate: { path: 'userId', select: 'name fullName' } });
  if (!enrollment) {
    const err = new Error('Enrollment not found.');
    err.statusCode = 404;
    throw err;
  }

  assertAdminBranchAccess(adminUser, enrollment.branchId);

  if (enrollment.status === 'ENROLLED') {
    const err = new Error('Enrollment is already completed.');
    err.statusCode = 409;
    throw err;
  }
  if (enrollment.status === 'REVOKED' || enrollment.consentStatus === 'WITHDRAWN') {
    const err = new Error('Cannot sync a REVOKED enrollment.');
    err.statusCode = 409;
    throw err;
  }
  if (!enrollment.assignedDeviceId) {
    const err = new Error('No biometric device is assigned to this enrollment.');
    err.statusCode = 400;
    throw err;
  }

  const device = await BiometricDevice.findById(enrollment.assignedDeviceId);
  if (!device) {
    const err = new Error('Assigned biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  assertAdminBranchAccess(adminUser, device.branchId);

  const resolvedSubject =
    enrollment.employeeId ||
    (enrollment.trainerProfileId
      ? { _id: enrollment.trainerProfileId._id, name: enrollment.trainerProfileId.userId?.name || enrollment.trainerProfileId.name || '' }
      : null);

  return syncEnrollmentDeviceUser({
    enrollment,
    device,
    clientProfile: enrollment.clientProfileId,
    subject: resolvedSubject,
    adminUser,
    forceRetry: true,
    remoteAdapter,
  });
};

const computeBackoffDelayMs = (attemptCount) =>
  Math.min(30 * 60 * 1000, 30 * 1000 * Math.pow(2, Math.max(0, Number(attemptCount || 1) - 1)));

/**
 * Bounded exponential backoff retry processor for transient FAILED sync jobs.
 * Never retries FEATURE_DISABLED, FIRMWARE_UNSUPPORTED, or IDENTITY_CONFLICT jobs.
 */
const processRetryableSyncJobs = async ({ limit = 10, remoteAdapter = null } = {}) => {
  if (!isRemoteUserSyncEnabled()) return { processed: 0, retried: 0, skipped: 0 };

  if (!getActiveTenantContext()) {
    const activeTenants = await Tenant.find({ status: 'ACTIVE' }).select('_id').lean();
    const totals = { processed: 0, retried: 0, skipped: 0 };
    for (const tenant of activeTenants) {
      const res = await runWithSystemTenantContext(tenant._id, 'biometric-retry-sync', () =>
        processRetryableSyncJobs({ limit, remoteAdapter })
      );
      totals.processed += res.processed;
      totals.retried += res.retried;
      totals.skipped += res.skipped;
    }
    return totals;
  }

  const now = new Date();
  if (typeof recoverStaleDeviceCommands === 'function') {
    await recoverStaleDeviceCommands(null, now).catch(() => {});
  }
  const candidates = await BiometricDeviceSyncJob.find({
    status: 'FAILED',
    operation: 'CREATE_DEVICE_USER',
    responseStatus: { $nin: ['FEATURE_DISABLED', 'FIRMWARE_UNSUPPORTED', 'IDENTITY_CONFLICT'] },
    $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: now } }],
  })
    .sort({ nextRetryAt: 1, updatedAt: 1 })
    .limit(limit);

  let retried = 0;
  let skipped = 0;

  for (const job of candidates) {
    const maxAttempts = job.maxAttempts || 5;
    if (job.attemptCount >= maxAttempts) {
      if (job.nextRetryAt !== null) {
        job.nextRetryAt = null;
        await job.save();
      }
      skipped += 1;
      continue;
    }

    const [enrollment, device] = await Promise.all([
      BiometricEnrollment.findById(job.enrollmentId)
        .populate('clientProfileId')
        .populate('employeeId')
        .populate({ path: 'trainerProfileId', populate: { path: 'userId', select: 'name fullName' } }),
      BiometricDevice.findById(job.deviceId),
    ]);

    if (
      !enrollment ||
      !device ||
      !device.isActive ||
      device.status === 'DISABLED' ||
      !deviceSupportsRemoteUserSync(device) ||
      ['ENROLLED', 'REVOKED', 'REJECTED'].includes(enrollment.status) ||
      enrollment.consentStatus === 'WITHDRAWN'
    ) {
      skipped += 1;
      continue;
    }

    const resolvedSubject =
      enrollment.employeeId ||
      (enrollment.trainerProfileId
        ? { _id: enrollment.trainerProfileId._id, name: enrollment.trainerProfileId.userId?.name || enrollment.trainerProfileId.name || '' }
        : job.clientName
          ? { _id: job.employeeId || job.trainerProfileId || job.clientProfileId, name: job.clientName }
          : null);

    await syncEnrollmentDeviceUser({
      enrollment,
      device,
      clientProfile: enrollment.clientProfileId,
      subject: resolvedSubject,
      forceRetry: true,
      remoteAdapter,
    });
    retried += 1;
  }

  return { processed: candidates.length, retried, skipped };
};

let biometricRetryTimer = null;
const startBiometricRetryScheduler = () => {
  if (process.env.NODE_ENV === 'test' || biometricRetryTimer) return;
  biometricRetryTimer = setInterval(() => {
    if (mongoose.connection.readyState !== 1) return;
    const { trackSchedulerRun } = require('./schedulerHeartbeatService');
    trackSchedulerRun('biometricRetryScheduler', () => processRetryableSyncJobs({ limit: 5 })).catch((err) => {
      console.error('Biometric retry scheduler error:', err.message);
    });
  }, 60 * 1000);
  if (typeof biometricRetryTimer.unref === 'function') {
    biometricRetryTimer.unref();
  }
};

const stopBiometricRetryScheduler = () => {
  if (biometricRetryTimer) {
    clearInterval(biometricRetryTimer);
    biometricRetryTimer = null;
  }
};

module.exports = {
  REMOTE_UNSUPPORTED_REASON,
  isRemoteUserSyncEnabled,
  computeBackoffDelayMs,
  admsRemoteAdapter,
  syncEnrollmentDeviceUser,
  retryDeviceUserSync,
  processRetryableSyncJobs,
  startBiometricRetryScheduler,
  stopBiometricRetryScheduler,
};
