const mongoose = require('mongoose');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricConsent = require('../models/BiometricConsent');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceLog = require('../models/BiometricDeviceLog');
const BiometricPinSequence = require('../models/BiometricPinSequence');
const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
const ClientProfile = require('../models/ClientProfile');
const Membership = require('../models/Membership');
const Attendance = require('../models/Attendance');
const Notification = require('../models/Notification');
const { runWithOptionalTransaction } = require('../utils/membershipSync');
const biometricDeviceService = require('./biometricDeviceService');
const { validateMemberIdForDevice } = require('./biometricCompatibilityService');
const { findTenantIdCollisions } = require('./memberIdService');

const notifyClient = async (userId, title, message, category = 'SYSTEM') => {
  if (!userId) return;
  try {
    await Notification.create({ userId, title, message, category });
  } catch (err) {
    console.error('Notification error:', err.message);
  }
};

const hasActiveMembershipForClient = async (profile) => {
  if (!profile) return false;
  const { evaluateClientMembershipEligibility } = require('./membershipEligibilityService');
  const res = await evaluateClientMembershipEligibility(profile, { branchId: profile.branchId });
  return Boolean(res?.eligible);
};

// ==========================================
// 1. OVERVIEW & LISTING (ADMIN)
// ==========================================

const getEnrollmentOverview = async (query = {}) => {
  const branchFilter = {};
  if (query.tenantId && mongoose.Types.ObjectId.isValid(query.tenantId)) {
    branchFilter.tenantId = new mongoose.Types.ObjectId(query.tenantId);
  }
  if (query.branchId && query.branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(query.branchId)) {
    branchFilter.branchId = new mongoose.Types.ObjectId(query.branchId);
  }

  const [
    totalMembers,
    enrolledCount,
    pendingCount,
    requestsCount,
    failedCount,
    devices,
  ] = await Promise.all([
    ClientProfile.countDocuments({ ...branchFilter, isDeleted: { $ne: true } }),
    BiometricEnrollment.countDocuments({ ...branchFilter, status: 'ENROLLED' }),
    BiometricEnrollment.countDocuments({
      ...branchFilter,
      status: {
        $in: [
          'INVITED',
          'CAPTURE_IN_PROGRESS',
          'CAPTURE_SUBMITTED',
          'PENDING_REVIEW',
          'APPROVED',
          'AWAITING_PHYSICAL_ENROLLMENT',
          'REMOTE_ENROLLMENT_PENDING',
          'DEVICE_ENROLLMENT_IN_PROGRESS',
        ],
      },
    }),
    BiometricEnrollment.countDocuments({
      ...branchFilter,
      status: { $in: ['CAPTURE_SUBMITTED', 'PENDING_REVIEW'] },
    }),
    BiometricEnrollment.countDocuments({
      ...branchFilter,
      status: { $in: ['FAILED', 'REJECTED'] },
    }),
    BiometricDevice.find({ ...branchFilter, isActive: true }).lean(),
  ]);

  const activeDevicesCount = devices.filter(
    (d) => biometricDeviceService.computeEffectiveStatus(d) === 'ONLINE'
  ).length;

  const completionPercentage =
    totalMembers > 0 ? Math.min(100, Math.round((enrolledCount / totalMembers) * 100)) : 0;

  return {
    totalMembers,
    enrolledCount,
    pendingCount,
    requestsCount,
    failedCount,
    activeDevicesCount,
    totalDevicesCount: devices.length,
    completionPercentage,
  };
};

const listEnrollments = async (query = {}) => {
  const filter = {};
  if (query.tenantId && mongoose.Types.ObjectId.isValid(query.tenantId)) {
    filter.tenantId = new mongoose.Types.ObjectId(query.tenantId);
  }
  if (query.branchId && query.branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(query.branchId)) {
    filter.branchId = query.branchId;
  }
  if (query.status && query.status !== 'ALL') {
    if (query.status === 'PENDING') {
      filter.status = { $in: ['CAPTURE_SUBMITTED', 'PENDING_REVIEW', 'AWAITING_PHYSICAL_ENROLLMENT'] };
    } else {
      filter.status = query.status;
    }
  }
  if (query.from || query.to) {
    filter.createdAt = {};
    if (query.from) filter.createdAt.$gte = new Date(`${query.from.slice(0, 10)}T00:00:00+05:30`);
    if (query.to) filter.createdAt.$lte = new Date(`${query.to.slice(0, 10)}T23:59:59.999+05:30`);
  }

  const rows = await BiometricEnrollment.find(filter)
    .populate('clientProfileId', 'clientId name phone email')
    .populate('branchId', 'name city')
    .populate('assignedDeviceId', 'deviceName model serialNumber')
    .populate('deviceUserSyncJobId')
    .sort({ updatedAt: -1 })
    .lean();

  let mapped = rows;
  if (query.search && query.search.trim()) {
    const q = query.search.trim().toLowerCase();
    mapped = rows.filter(
      (r) =>
        r.clientProfileId?.name?.toLowerCase().includes(q) ||
        r.clientProfileId?.clientId?.toLowerCase().includes(q) ||
        r.clientProfileId?.phone?.toLowerCase().includes(q) ||
        String(r.biometricUserId || '').toLowerCase().includes(q)
    );
  }

  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const total = mapped.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const paged = mapped.slice((page - 1) * limit, page * limit);

  return {
    total,
    page,
    limit,
    totalPages,
    enrollments: paged,
  };
};

const getEnrollmentDetails = async (id) => {
  const enrollment = await BiometricEnrollment.findById(id)
    .populate('clientProfileId', 'clientId name phone email joiningDate')
    .populate('branchId', 'name city code')
    .populate('assignedDeviceId', 'deviceName model serialNumber localIp admsServerPort status lastSeenAt')
    .populate('deviceUserSyncJobId')
    .populate('consentId')
    .lean();

  if (!enrollment) {
    const err = new Error('Biometric enrollment record not found.');
    err.statusCode = 404;
    throw err;
  }

  const membershipQuery = enrollment.userId
    ? { $or: [{ userId: enrollment.userId }, { clientProfileId: enrollment.clientProfileId?._id }] }
    : { clientProfileId: enrollment.clientProfileId?._id };
  const latestMembership = await Membership.findOne(membershipQuery).sort({ expiryDate: -1 }).lean();

  return {
    enrollment,
    latestMembership,
  };
};

// ==========================================
// 2. METHOD A — MANUAL ENROLLMENT AT PHYSICAL DEVICE
// ==========================================

const getSeedMinForDevice = async (deviceId) => {
  const [existingMappings, existingEnrollments] = await Promise.all([
    BiometricUserMapping.find({ deviceId }).select('biometricUserId').lean(),
    BiometricEnrollment.find({
      assignedDeviceId: deviceId,
      biometricUserId: { $nin: ['', null] },
      status: { $nin: ['REJECTED', 'REVOKED', 'FAILED'] },
    })
      .select('biometricUserId')
      .lean(),
  ]);
  let maxNum = 1000;
  for (const m of [...existingMappings, ...existingEnrollments]) {
    const n = parseInt(m.biometricUserId, 10);
    if (!Number.isNaN(n) && n > maxNum) maxNum = n;
  }
  return maxNum;
};

/**
 * Multi-instance safe PIN allocation backed by MongoDB atomic $inc (BiometricPinSequence).
 * Loops past any PIN that was manually assigned out-of-band or collides with a Member ID / staff PIN in the tenant.
 */
const allocateUniqueBiometricPin = async (deviceId) => {
  const [seedMin, device] = await Promise.all([
    getSeedMinForDevice(deviceId),
    BiometricDevice.findById(deviceId).select('tenantId').lean(),
  ]);
  for (let i = 0; i < 25; i += 1) {
    const candidate = await BiometricPinSequence.allocateNextPin(deviceId, seedMin);
    const [existingMap, existingEnr, tenantConflicts] = await Promise.all([
      BiometricUserMapping.findOne({ deviceId, biometricUserId: candidate }).select('_id').lean(),
      BiometricEnrollment.findOne({
        assignedDeviceId: deviceId,
        biometricUserId: candidate,
        status: { $nin: ['REJECTED', 'REVOKED', 'FAILED'] },
      })
        .select('_id')
        .lean(),
      device?.tenantId
        ? findTenantIdCollisions({ tenantId: device.tenantId, candidateId: candidate })
        : Promise.resolve([]),
    ]);
    if (!existingMap && !existingEnr && tenantConflicts.length === 0) {
      return candidate;
    }
  }
  const err = new Error('Unable to allocate a unique Biometric User ID. Please retry.');
  err.statusCode = 409;
  throw err;
};

/**
 * Resolves the biometric PIN for a client on a target device.
 * Uses the canonical GymOS Member ID (clientProfile.clientId) whenever compatible with the device.
 * Retains existing enrollment PINs for backward compatibility, and falls back to a controlled
 * device-specific mapping only when a hardware compatibility exception or legacy mismatch requires it.
 */
const resolveUnifiedBiometricPinForClient = async ({
  clientProfile,
  device,
  requestedBioId = '',
  existingEnrollment = null,
}) => {
  const cleanRequested = String(requestedBioId || '').trim();
  const canonicalId = String(clientProfile?.clientId || '').trim();

  if (cleanRequested) {
    return {
      pin: cleanRequested,
      mappingType: canonicalId && cleanRequested === canonicalId ? 'UNIFIED' : 'MANUAL_OVERRIDE',
      isHardwareException: false,
      hardwareExceptionReason: '',
    };
  }

  if (existingEnrollment?.biometricUserId) {
    const existingPin = String(existingEnrollment.biometricUserId).trim();
    const isUnified = Boolean(canonicalId && existingPin === canonicalId);
    return {
      pin: existingPin,
      mappingType: isUnified ? 'UNIFIED' : (existingEnrollment.mappingType || 'LEGACY_MISMATCH'),
      isHardwareException: Boolean(existingEnrollment.isHardwareException),
      hardwareExceptionReason: existingEnrollment.hardwareExceptionReason || '',
    };
  }

  if (canonicalId) {
    const compat = await validateMemberIdForDevice({
      memberId: canonicalId,
      device,
      clientProfileId: clientProfile?._id || null,
      excludeEnrollmentId: existingEnrollment?._id || null,
    });
    if (compat.compatible) {
      return {
        pin: compat.pin,
        mappingType: 'UNIFIED',
        isHardwareException: false,
        hardwareExceptionReason: '',
      };
    }

    const fallbackPin = device?._id ? await allocateUniqueBiometricPin(device._id) : '';
    return {
      pin: fallbackPin,
      mappingType: compat.reasonCode === 'ALPHANUMERIC_UNSUPPORTED' ? 'LEGACY_MISMATCH' : 'HARDWARE_EXCEPTION',
      isHardwareException: true,
      hardwareExceptionReason: compat.reason || 'Hardware compatibility exception.',
    };
  }

  const fallbackPin = device?._id ? await allocateUniqueBiometricPin(device._id) : '';
  return {
    pin: fallbackPin,
    mappingType: 'LEGACY_MISMATCH',
    isHardwareException: true,
    hardwareExceptionReason: 'Member profile is missing a canonical Member ID.',
  };
};

const generateNextBiometricUserId = async (deviceId) => {
  const maxNum = await getSeedMinForDevice(deviceId);
  return String(maxNum + 1);
};

/**
 * Enforce 1:1 device PIN <-> clientProfile mapping on a device:
 * 1) One biometricUserId on a device cannot be assigned to multiple clients.
 * 2) One client cannot have multiple active/pending biometricUserIds on the same device.
 */
const assertNoBiometricIdConflict = async ({
  deviceId,
  biometricUserId,
  clientProfileId,
  excludeEnrollmentId = null,
}) => {
  const cleanBioId = String(biometricUserId || '').trim();
  if (!deviceId || !cleanBioId || !clientProfileId) return;

  const [pinMappingConflict, pinEnrollmentConflict, clientMappingConflict, clientEnrollmentConflict] =
    await Promise.all([
      BiometricUserMapping.findOne({ deviceId, biometricUserId: cleanBioId }).lean(),
      BiometricEnrollment.findOne({
        assignedDeviceId: deviceId,
        biometricUserId: cleanBioId,
        status: { $nin: ['REJECTED', 'REVOKED', 'FAILED'] },
        ...(excludeEnrollmentId ? { _id: { $ne: excludeEnrollmentId } } : {}),
      }).lean(),
      BiometricUserMapping.findOne({ deviceId, clientProfileId, status: 'ACTIVE' }).lean(),
      BiometricEnrollment.findOne({
        assignedDeviceId: deviceId,
        clientProfileId,
        status: {
          $in: [
            'APPROVED',
            'AWAITING_PHYSICAL_ENROLLMENT',
            'REMOTE_ENROLLMENT_PENDING',
            'DEVICE_ENROLLMENT_IN_PROGRESS',
            'ENROLLED',
          ],
        },
        biometricUserId: { $nin: ['', null, cleanBioId] },
        ...(excludeEnrollmentId ? { _id: { $ne: excludeEnrollmentId } } : {}),
      }).lean(),
    ]);

  if (pinMappingConflict && String(pinMappingConflict.clientProfileId) !== String(clientProfileId)) {
    const err = new Error(
      `Biometric User ID ${cleanBioId} is already assigned to another member on this device.`
    );
    err.statusCode = 409;
    throw err;
  }

  if (pinEnrollmentConflict && String(pinEnrollmentConflict.clientProfileId) !== String(clientProfileId)) {
    const err = new Error(
      `Biometric User ID ${cleanBioId} is already reserved for another member's enrollment on this device.`
    );
    err.statusCode = 409;
    throw err;
  }

  if (clientMappingConflict && clientMappingConflict.biometricUserId !== cleanBioId) {
    const err = new Error(
      `This member already has an active Biometric User ID (${clientMappingConflict.biometricUserId}) on this device.`
    );
    err.statusCode = 409;
    throw err;
  }

  if (clientEnrollmentConflict) {
    const err = new Error(
      `This member already has Biometric User ID (${clientEnrollmentConflict.biometricUserId}) assigned on this device.`
    );
    err.statusCode = 409;
    throw err;
  }
};

const completeManualEnrollment = async (
  { enrollmentId = null, clientProfileId, deviceId, biometricUserId, captureType = 'FACE' },
  adminUser
) => {
  if (!clientProfileId || !mongoose.Types.ObjectId.isValid(clientProfileId)) {
    const err = new Error('A valid ClientProfile ID is required for biometric enrollment.');
    err.statusCode = 400;
    throw err;
  }

  const [profile, device] = await Promise.all([
    ClientProfile.findById(clientProfileId),
    BiometricDevice.findById(deviceId),
  ]);

  if (!profile) {
    const err = new Error('ClientProfile not found for the selected member. Ensure the client has a valid profile before biometric enrollment.');
    err.statusCode = 404;
    throw err;
  }
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }

  biometricDeviceService.assertAdminBranchAccess(adminUser, device.branchId);
  biometricDeviceService.assertAdminBranchAccess(adminUser, profile.branchId);

  if (String(profile.branchId) !== String(device.branchId)) {
    const err = new Error('Branch mismatch: client belongs to a different branch than the selected biometric device.');
    err.statusCode = 409;
    throw err;
  }

  let preloadedEnrollment = enrollmentId
    ? await BiometricEnrollment.findById(enrollmentId)
    : await BiometricEnrollment.findOne({ clientProfileId: profile._id, branchId: device.branchId });

  if (preloadedEnrollment) {
    biometricDeviceService.assertAdminBranchAccess(adminUser, preloadedEnrollment.branchId);
    if (String(preloadedEnrollment.branchId) !== String(device.branchId)) {
      const err = new Error('Enrollment record belongs to a different branch than the selected device.');
      err.statusCode = 409;
      throw err;
    }
    if (preloadedEnrollment.status === 'REVOKED') {
      const err = new Error('Cannot complete enrollment for a REVOKED record without fresh client consent.');
      err.statusCode = 409;
      throw err;
    }
  }

  const pinResolution = await resolveUnifiedBiometricPinForClient({
    clientProfile: profile,
    device,
    requestedBioId: biometricUserId,
    existingEnrollment: preloadedEnrollment,
  });
  const finalBioId = pinResolution.pin;

  await assertNoBiometricIdConflict({
    deviceId: device._id,
    biometricUserId: finalBioId,
    clientProfileId: profile._id,
    excludeEnrollmentId: preloadedEnrollment?._id || enrollmentId || null,
  });

  // Never trust frontend verifiedByDevice boolean: verify against independent device evidence only
  const discoveredUser = (device.discoveredUsers || []).find(
    (u) => String(u.biometricUserId || '').trim() === finalBioId
  );
  const normalizeTokens = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2);
  const discoveredNameConflict = (() => {
    if (!discoveredUser || !discoveredUser.name || !profile.name) return false;
    const a = normalizeTokens(discoveredUser.name);
    const b = normalizeTokens(profile.name);
    return a.length > 0 && b.length > 0 && !a.some((t) => b.includes(t));
  })();

  const isDbConnected = mongoose.connection.readyState === 1;
  const [verifiedSyncJob, reliablePunch] = isDbConnected
    ? await Promise.all([
        BiometricDeviceSyncJob.findOne({
          deviceId: device._id,
          clientProfileId: profile._id,
          biometricUserId: finalBioId,
          status: 'VERIFIED',
        })
          .select('_id verifiedAt')
          .lean(),
        Attendance.findOne({
          deviceId: device._id,
          biometricUserId: finalBioId,
          source: 'BIOMETRIC_ADMS',
          verificationMethod: captureType === 'FINGERPRINT' ? 'FINGERPRINT' : { $in: ['FACE', 'FINGERPRINT'] },
        })
          .select('_id verificationMethod checkInTime')
          .lean(),
      ])
    : [null, null];

  const hasIndependentDevicePinProof = Boolean(
    (discoveredUser && !discoveredNameConflict) || verifiedSyncJob
  );
  const hasReliableBiometricTemplateProof = Boolean(
    hasIndependentDevicePinProof &&
      reliablePunch &&
      ((captureType === 'FACE' && reliablePunch.verificationMethod === 'FACE') ||
        (captureType === 'FINGERPRINT' && reliablePunch.verificationMethod === 'FINGERPRINT') ||
        (captureType === 'BOTH' && ['FACE', 'FINGERPRINT'].includes(reliablePunch.verificationMethod)))
  );

  const prevMappingSnapshot = await BiometricUserMapping.findOne({
    deviceId: device._id,
    biometricUserId: finalBioId,
  }).lean();

  const enrollment = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const savedMapping = await BiometricUserMapping.findOneAndUpdate(
      { deviceId: device._id, biometricUserId: finalBioId },
      {
        biometricUserId: finalBioId,
        clientProfileId: profile._id,
        userId: profile.userId || null,
        deviceId: device._id,
        branchId: device.branchId,
        status: 'ACTIVE',
      },
      { upsert: true, new: true, ...opts }
    );

    try {
      let targetEnrollment = preloadedEnrollment
        ? await BiometricEnrollment.findById(preloadedEnrollment._id, null, opts)
        : null;
      const prevStatus = targetEnrollment?.status || 'NOT_STARTED';
      if (!targetEnrollment) {
        targetEnrollment = new BiometricEnrollment({
          clientProfileId: profile._id,
          userId: profile.userId || null,
          branchId: device.branchId,
          enrollmentMethod: 'MANUAL_PHYSICAL',
          enrollmentRequestedAt: new Date(),
        });
      }

      const now = new Date();
      targetEnrollment.assignedDeviceId = device._id;
      targetEnrollment.branchId = device.branchId;
      targetEnrollment.biometricUserId = finalBioId;
      targetEnrollment.adminApprovalStatus = 'APPROVED';
      targetEnrollment.deviceEnrollmentStatus = hasIndependentDevicePinProof
        ? 'DEVICE_VERIFIED'
        : 'ADMIN_CONFIRMED';

      if (hasReliableBiometricTemplateProof) {
        targetEnrollment.status = 'ENROLLED';
        if (captureType === 'FINGERPRINT' || captureType === 'BOTH') {
          targetEnrollment.fingerprintEnrollmentStatus = 'ENROLLED';
        }
        if (captureType === 'FACE' || captureType === 'BOTH') {
          targetEnrollment.faceEnrollmentStatus = 'ENROLLED';
        }
        targetEnrollment.enrolledAt = targetEnrollment.enrolledAt || now;
        targetEnrollment.enrolledBy = adminUser?._id || null;
      } else {
        targetEnrollment.status = hasIndependentDevicePinProof
          ? 'DEVICE_USER_READY'
          : 'AWAITING_PHYSICAL_ENROLLMENT';
        if (captureType === 'FACE' || captureType === 'BOTH') {
          targetEnrollment.faceEnrollmentStatus = 'PENDING';
        }
        if (captureType === 'FINGERPRINT' || captureType === 'BOTH') {
          targetEnrollment.fingerprintEnrollmentStatus = 'PENDING';
        }
      }

      if (hasIndependentDevicePinProof) {
        targetEnrollment.lastVerifiedAt = verifiedSyncJob?.verifiedAt || now;
      }
      targetEnrollment.failureReason = '';
      targetEnrollment.history.push({
        action: hasReliableBiometricTemplateProof
          ? 'DEVICE_VERIFIED_ENROLLMENT'
          : hasIndependentDevicePinProof
            ? 'DEVICE_USER_VERIFIED_AWAITING_FACE'
            : 'ADMIN_CONFIRMED_MANUAL_ENROLLMENT',
        fromStatus: prevStatus,
        toStatus: targetEnrollment.status,
        actorUserId: adminUser?._id || null,
        note: hasReliableBiometricTemplateProof
          ? `Verified Biometric ID ${finalBioId} on ${device.deviceName} with ${reliablePunch.verificationMethod} evidence.`
          : hasIndependentDevicePinProof
            ? `Confirmed PIN ${finalBioId} exists on ${device.deviceName}. Awaiting physical ${captureType} enrollment.`
            : `Admin mapped Biometric ID ${finalBioId} on ${device.deviceName}. Device verification and physical ${captureType} enrollment pending.`,
      });

      await targetEnrollment.save(opts);
      return targetEnrollment;
    } catch (enrErr) {
      // Compensating rollback when running without MongoDB replica-set transactions
      if (!session) {
        if (prevMappingSnapshot) {
          await BiometricUserMapping.updateOne(
            { _id: prevMappingSnapshot._id },
            {
              $set: {
                clientProfileId: prevMappingSnapshot.clientProfileId,
                userId: prevMappingSnapshot.userId,
                status: prevMappingSnapshot.status,
              },
            }
          ).catch(() => {});
        } else {
          await BiometricUserMapping.deleteOne({ _id: savedMapping._id }).catch(() => {});
        }
      }
      throw enrErr;
    }
  });

  await BiometricDeviceLog.create({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'ADMIN_ACTION',
    status: 'SUCCESS',
    action: 'MANUAL_ENROLLMENT',
    message: `Enrolled ${profile.name} (${profile.clientId || profile._id}) with Biometric ID ${finalBioId} (${enrollment.deviceEnrollmentStatus})`,
    actorUserId: adminUser?._id || null,
  });

  await notifyClient(
    profile.userId,
    'Biometric Registration Complete',
    `Your biometric access is now active on ${device.deviceName}.`,
    'ATTENDANCE'
  );

  return enrollment;
};

// ==========================================
// 3. METHOD B — REMOTE ENROLLMENT (HONEST FIRMWARE CHECK)
// ==========================================

const initiateRemoteEnrollment = async ({ enrollmentId, clientProfileId, deviceId }, adminUser) => {
  const device = await BiometricDevice.findById(deviceId);
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  biometricDeviceService.assertAdminBranchAccess(adminUser, device.branchId);

  const effective = biometricDeviceService.computeEffectiveStatus(device);
  if (effective !== 'ONLINE') {
    const err = new Error('Device is offline or not connected via ADMS. Cannot initiate remote enrollment.');
    err.statusCode = 400;
    throw err;
  }

  if (device.userCount >= device.userCapacity) {
    const err = new Error('Device user capacity is full.');
    err.statusCode = 400;
    throw err;
  }

  // Honest firmware check: eSSL X2008 ADMS push does not support remote unattended face enrollment unless verified
  if (!device.supportsRemoteEnrollment) {
    await BiometricDeviceLog.create({
      deviceId: device._id,
      branchId: device.branchId,
      category: 'ADMIN_ACTION',
      status: 'WARNING',
      action: 'REMOTE_ENROLLMENT_UNSUPPORTED',
      message: `Remote enrollment attempted on ${device.model} (${device.firmwareVersion || 'ADMS'}) — unsupported by current firmware; manual enrollment required.`,
      actorUserId: adminUser?._id || null,
    });

    const err = new Error(
      'Remote enrollment is not supported by the current device firmware. Please use manual enrollment.'
    );
    err.statusCode = 400;
    throw err;
  }

  // Future verified remote-enrollment hardware path
  const profile = await ClientProfile.findById(clientProfileId);
  if (!profile) {
    const err = new Error('Member profile not found.');
    err.statusCode = 404;
    throw err;
  }

  const pinResolution = await resolveUnifiedBiometricPinForClient({
    clientProfile: profile,
    device,
  });
  const bioId = pinResolution.pin;
  let enrollment = enrollmentId ? await BiometricEnrollment.findById(enrollmentId) : null;
  if (!enrollment) {
    enrollment = new BiometricEnrollment({
      clientProfileId: profile._id,
      userId: profile.userId || null,
      branchId: device.branchId,
      enrollmentMethod: 'REMOTE_ADMIN',
    });
  }
  enrollment.assignedDeviceId = device._id;
  enrollment.biometricUserId = bioId;
  enrollment.status = 'REMOTE_ENROLLMENT_PENDING';
  enrollment.history.push({
    action: 'REMOTE_ENROLLMENT_INITIATED',
    fromStatus: enrollment.status,
    toStatus: 'REMOTE_ENROLLMENT_PENDING',
    actorUserId: adminUser?._id || null,
    note: `Waiting for physical capture on ${device.deviceName} for Biometric ID ${bioId}`,
  });
  await enrollment.save();

  return enrollment;
};

const initiatePhysicalEnrollment = async (
  { clientProfileId, deviceId, biometricUserId = '' },
  adminUser
) => {
  if (!clientProfileId || !mongoose.Types.ObjectId.isValid(clientProfileId)) {
    const err = new Error('A valid ClientProfile ID is required.');
    err.statusCode = 400;
    throw err;
  }
  if (!deviceId || !mongoose.Types.ObjectId.isValid(deviceId)) {
    const err = new Error('A valid Biometric Device ID is required.');
    err.statusCode = 400;
    throw err;
  }

  const [profile, device] = await Promise.all([
    ClientProfile.findById(clientProfileId),
    BiometricDevice.findById(deviceId),
  ]);

  if (!profile) {
    const err = new Error('ClientProfile not found for the selected member.');
    err.statusCode = 404;
    throw err;
  }
  if (!device || !device.isActive || device.status === 'DISABLED') {
    const err = new Error('Selected biometric device is not found or is disabled.');
    err.statusCode = 400;
    throw err;
  }

  biometricDeviceService.assertAdminBranchAccess(adminUser, device.branchId);
  biometricDeviceService.assertAdminBranchAccess(adminUser, profile.branchId);

  if (String(profile.branchId) !== String(device.branchId)) {
    const err = new Error('Branch mismatch: client belongs to a different branch than the selected biometric device.');
    err.statusCode = 409;
    throw err;
  }

  let enrollment = await BiometricEnrollment.findOne({
    clientProfileId: profile._id,
    branchId: device.branchId,
  });
  if (enrollment && enrollment.status === 'ENROLLED') {
    const err = new Error('Biometric enrollment is already completed for this member in this branch.');
    err.statusCode = 409;
    throw err;
  }
  if (enrollment && enrollment.status === 'REVOKED') {
    const err = new Error('Cannot initiate physical enrollment for a REVOKED record without fresh client consent.');
    err.statusCode = 409;
    throw err;
  }

  const requestedBioId = String(biometricUserId || '').trim();
  const prevStatus = enrollment?.status || 'NOT_STARTED';
  const pinResolution = await resolveUnifiedBiometricPinForClient({
    clientProfile: profile,
    device,
    requestedBioId,
    existingEnrollment: enrollment,
  });
  const candidateBioId = pinResolution.pin;

  await assertNoBiometricIdConflict({
    deviceId: device._id,
    biometricUserId: candidateBioId,
    clientProfileId: profile._id,
    excludeEnrollmentId: enrollment?._id || null,
  });

  if (!enrollment) {
    enrollment = new BiometricEnrollment({
      clientProfileId: profile._id,
      userId: profile.userId || null,
      branchId: device.branchId,
      enrollmentMethod: 'MANUAL_PHYSICAL',
      enrollmentRequestedAt: new Date(),
    });
  }

  enrollment.assignedDeviceId = device._id;
  enrollment.branchId = device.branchId;
  enrollment.biometricUserId = candidateBioId;
  enrollment.mappingType = pinResolution.mappingType;
  enrollment.isHardwareException = pinResolution.isHardwareException;
  enrollment.hardwareExceptionReason = pinResolution.hardwareExceptionReason;
  enrollment.status = 'AWAITING_PHYSICAL_ENROLLMENT';
  enrollment.adminApprovalStatus = 'APPROVED';
  enrollment.identityVerificationStatus = 'VERIFIED';
  enrollment.deviceEnrollmentStatus = 'AWAITING_PHYSICAL';
  enrollment.approvedAt = new Date();
  enrollment.approvedBy = adminUser?._id || null;
  enrollment.failureReason = '';
  enrollment.history.push({
    action: 'ADMIN_INITIATED_PHYSICAL_ENROLLMENT',
    fromStatus: prevStatus,
    toStatus: 'AWAITING_PHYSICAL_ENROLLMENT',
    actorUserId: adminUser?._id || null,
    note: `Physical enrollment queued on ${device.deviceName} with Biometric ID ${candidateBioId}. Capture face on terminal to complete.`,
  });

  await enrollment.save();

  await BiometricDeviceLog.create({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'ADMIN_ACTION',
    status: 'INFO',
    action: 'PHYSICAL_ENROLLMENT_REQUESTED',
    message: `Queued physical enrollment for ${profile.name} (${profile.clientId || profile._id}) as Biometric ID ${candidateBioId}`,
    actorUserId: adminUser?._id || null,
  });

  return enrollment;
};

// ==========================================
// 4. ADMIN APPROVAL / REJECTION FOR MOBILE REQUESTS
// ==========================================

const confirmPhysicalFaceEnrollment = async (enrollmentId, adminUser, { note = '' } = {}) => {
  if (!adminUser || !['ADMIN', 'GYM_OWNER', 'GYM_ADMIN'].includes(String(adminUser.role || '').toUpperCase())) {
    const err = new Error('Only an authorized administrator can confirm physical face enrollment.');
    err.statusCode = 403;
    throw err;
  }
  if (!enrollmentId || !mongoose.Types.ObjectId.isValid(enrollmentId)) {
    const err = new Error('Valid biometric enrollment ID is required.');
    err.statusCode = 400;
    throw err;
  }

  const enrollment = await BiometricEnrollment.findById(enrollmentId).populate('clientProfileId', 'name clientId userId branchId registrationSource');
  if (!enrollment) {
    const err = new Error('Biometric enrollment record not found.');
    err.statusCode = 404;
    throw err;
  }

  biometricDeviceService.assertAdminBranchAccess(adminUser, enrollment.branchId);

  if (enrollment.clientProfileId?.registrationSource === 'SELF_REGISTERED') {
    const err = new Error(
      'Manual physical face confirmation is only for walk-in registrations. Web-registered clients complete physical face enrollment directly at the branch device.'
    );
    err.statusCode = 403;
    throw err;
  }

  if (enrollment.status === 'REVOKED' || enrollment.consentStatus === 'WITHDRAWN') {
    const err = new Error('Cannot confirm face enrollment for a REVOKED record without fresh client consent.');
    err.statusCode = 409;
    throw err;
  }
  if (enrollment.status === 'REJECTED') {
    const err = new Error('Cannot confirm face enrollment for a REJECTED record.');
    err.statusCode = 409;
    throw err;
  }
  if (!enrollment.assignedDeviceId || !enrollment.biometricUserId) {
    const err = new Error('Biometric device and PIN must be assigned before confirming physical face enrollment.');
    err.statusCode = 400;
    throw err;
  }

  // Idempotent: repeated confirmation on an already face-enrolled record does not duplicate history
  if (enrollment.status === 'ENROLLED' && enrollment.faceEnrollmentStatus === 'ENROLLED') {
    return { enrollment, idempotentReused: true };
  }

  const device = await BiometricDevice.findById(enrollment.assignedDeviceId);
  if (!device) {
    const err = new Error('Assigned biometric device not found.');
    err.statusCode = 404;
    throw err;
  }

  const clientProfileId = enrollment.clientProfileId?._id || enrollment.clientProfileId;
  const cleanBioId = String(enrollment.biometricUserId).trim();

  await assertNoBiometricIdConflict({
    deviceId: device._id,
    biometricUserId: cleanBioId,
    clientProfileId,
    excludeEnrollmentId: enrollment._id,
  });

  const now = new Date();
  const prevStatus = enrollment.status;
  const hasDeviceUserProof =
    enrollment.deviceUserSyncStatus === 'VERIFIED' ||
    (device.discoveredUsers || []).some((u) => String(u.biometricUserId || '').trim() === cleanBioId);

  const savedEnrollment = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    await BiometricUserMapping.findOneAndUpdate(
      { deviceId: device._id, biometricUserId: cleanBioId },
      {
        biometricUserId: cleanBioId,
        clientProfileId,
        userId: enrollment.userId || enrollment.clientProfileId?.userId || null,
        deviceId: device._id,
        branchId: enrollment.branchId,
        status: 'ACTIVE',
      },
      { upsert: true, new: true, ...opts }
    );

    const target = await BiometricEnrollment.findById(enrollment._id, null, opts);
    target.status = 'ENROLLED';
    target.adminApprovalStatus = 'APPROVED';
    target.faceEnrollmentStatus = 'ENROLLED';
    target.deviceEnrollmentStatus = hasDeviceUserProof ? 'DEVICE_VERIFIED' : 'ADMIN_CONFIRMED';
    target.enrolledAt = target.enrolledAt || now;
    target.enrolledBy = adminUser._id || null;
    target.lastVerifiedAt = target.lastVerifiedAt || now;
    target.failureReason = '';
    target.history.push({
      action: 'ADMIN_CONFIRMED_PHYSICAL_FACE_ENROLLMENT',
      fromStatus: prevStatus,
      toStatus: 'ENROLLED',
      actorUserId: adminUser._id || null,
      timestamp: now,
      note:
        String(note || '').trim() ||
        `Admin physically inspected ${device.deviceName} (${device.serialNumber}) and confirmed face enrollment for PIN ${cleanBioId}.`,
    });
    await target.save(opts);
    return target;
  });

  await BiometricDeviceLog.create({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'ADMIN_ACTION',
    status: 'SUCCESS',
    action: 'ADMIN_CONFIRMED_FACE_ENROLLMENT',
    message: `Admin confirmed physical face enrollment for ${enrollment.clientProfileId?.name || clientProfileId} (PIN ${cleanBioId}) on ${device.deviceName}.`,
    actorUserId: adminUser._id || null,
  });

  return { enrollment: savedEnrollment, idempotentReused: false };
};

/**
 * Shared automated biometric enrollment initiator for both Web and Walk-in clients.
 * Validates active membership, explicit biometric consent, branch device selection,
 * unique PIN allocation, idempotent enrollment creation/reuse, and ADMS user sync.
 * Never marks faceEnrollmentStatus=ENROLLED or bypasses physical face confirmation.
 */
const autoInitiateBiometricEnrollment = async ({
  clientProfileId = null,
  userId = null,
  branchId = null,
  deviceId = null,
  biometricUserId = '',
  consentAgreed = false,
  ipAddress = '',
  source = 'AUTO',
  actorUser = null,
} = {}) => {
  let profile = null;
  if (clientProfileId && mongoose.Types.ObjectId.isValid(clientProfileId)) {
    profile = await ClientProfile.findById(clientProfileId);
  } else if (userId && mongoose.Types.ObjectId.isValid(userId)) {
    profile = await ClientProfile.findOne({ userId });
  }
  if (!profile) {
    return { initiated: false, reason: 'CLIENT_PROFILE_NOT_FOUND', enrollment: null };
  }

  const targetBranchId =
    branchId && mongoose.Types.ObjectId.isValid(branchId) ? branchId : profile.branchId;
  if (!targetBranchId) {
    return { initiated: false, reason: 'BRANCH_REQUIRED', enrollment: null };
  }

  if (actorUser) {
    biometricDeviceService.assertAdminBranchAccess(actorUser, targetBranchId);
    biometricDeviceService.assertAdminBranchAccess(actorUser, profile.branchId);
  }

  if (String(profile.branchId) !== String(targetBranchId)) {
    const err = new Error('Branch mismatch: client belongs to a different branch than the enrollment target.');
    err.statusCode = 409;
    throw err;
  }

  let explicitDevice = null;
  if (deviceId && mongoose.Types.ObjectId.isValid(deviceId)) {
    explicitDevice = await BiometricDevice.findById(deviceId);
    if (!explicitDevice || !explicitDevice.isActive || explicitDevice.status === 'DISABLED') {
      const err = new Error('Selected biometric device is not found or is disabled.');
      err.statusCode = 400;
      throw err;
    }
    if (String(explicitDevice.branchId) !== String(targetBranchId)) {
      const err = new Error('Branch mismatch: selected device belongs to a different branch.');
      err.statusCode = 409;
      throw err;
    }
  }

  if (!(await hasActiveMembershipForClient(profile))) {
    return { initiated: false, reason: 'INACTIVE_MEMBERSHIP', enrollment: null };
  }

  let enrollment = await BiometricEnrollment.findOne({
    clientProfileId: profile._id,
    branchId: targetBranchId,
  });

  if (enrollment && enrollment.status === 'ENROLLED') {
    const { syncBiometricAccessForClient } = require('./membershipEligibilityService');
    await syncBiometricAccessForClient(profile, { actorUserId: actorUser?._id || null });
    const refreshed = await BiometricEnrollment.findById(enrollment._id);
    return { initiated: false, idempotentReused: true, reason: 'ALREADY_ENROLLED', enrollment: refreshed || enrollment };
  }
  if (enrollment && enrollment.status === 'DEVICE_USER_READY') {
    const { syncBiometricAccessForClient } = require('./membershipEligibilityService');
    await syncBiometricAccessForClient(profile, { actorUserId: actorUser?._id || null });
    const refreshed = await BiometricEnrollment.findById(enrollment._id);
    return { initiated: false, idempotentReused: true, reason: 'ALREADY_DEVICE_READY', enrollment: refreshed || enrollment };
  }

  const existingConsent = await BiometricConsent.findOne({
    clientProfileId: profile._id,
    branchId: targetBranchId,
    status: 'GRANTED',
  }).sort({ consentedAt: -1 });

  let consent = existingConsent;
  const hasGrantedConsent =
    Boolean(consent) ||
    (enrollment && enrollment.consentStatus === 'GRANTED' && enrollment.status !== 'REVOKED');

  if (!hasGrantedConsent) {
    if (!consentAgreed) {
      return { initiated: false, reason: 'CONSENT_REQUIRED', enrollment: enrollment || null };
    }
    consent = await BiometricConsent.create({
      clientProfileId: profile._id,
      userId: profile.userId || userId || null,
      branchId: targetBranchId,
      consentGiven: true,
      consentVersion: 'v1.0',
      ipAddress: String(ipAddress || ''),
      status: 'GRANTED',
      consentedAt: new Date(),
    });
  }

  let device = explicitDevice;
  if (!device) {
    const branchDevices = await BiometricDevice.find({
      branchId: targetBranchId,
      isActive: true,
      status: { $ne: 'DISABLED' },
    }).sort({ supportsRemoteEnrollment: -1, status: -1, createdAt: 1 });
    device =
      branchDevices.find((d) => d.supportsRemoteEnrollment && d.status === 'ONLINE') ||
      branchDevices.find((d) => d.supportsRemoteEnrollment) ||
      branchDevices[0] ||
      null;
  }

  if (!device) {
    return { initiated: false, reason: 'NO_ACTIVE_DEVICE', enrollment: enrollment || null };
  }

  const requestedPin = String(biometricUserId || '').trim();
  const prevStatus = enrollment?.status || 'NOT_STARTED';
  const pinResolution = await resolveUnifiedBiometricPinForClient({
    clientProfile: profile,
    device,
    requestedBioId: requestedPin,
    existingEnrollment: enrollment,
  });
  const candidateBioId = pinResolution.pin;

  await assertNoBiometricIdConflict({
    deviceId: device._id,
    biometricUserId: candidateBioId,
    clientProfileId: profile._id,
    excludeEnrollmentId: enrollment?._id || null,
  });

  const now = new Date();
  if (!enrollment) {
    enrollment = new BiometricEnrollment({
      clientProfileId: profile._id,
      userId: profile.userId || userId || null,
      branchId: targetBranchId,
      enrollmentMethod: source === 'WEB' ? 'CLIENT_MOBILE' : 'REMOTE_ADMIN',
      enrollmentRequestedAt: now,
    });
  }

  enrollment.assignedDeviceId = device._id;
  enrollment.branchId = targetBranchId;
  enrollment.biometricUserId = candidateBioId;
  enrollment.mappingType = pinResolution.mappingType;
  enrollment.isHardwareException = pinResolution.isHardwareException;
  enrollment.hardwareExceptionReason = pinResolution.hardwareExceptionReason;
  if (consent) enrollment.consentId = consent._id;
  enrollment.consentStatus = 'GRANTED';
  enrollment.adminApprovalStatus = 'APPROVED';
  enrollment.identityVerificationStatus = 'VERIFIED';
  enrollment.approvedAt = enrollment.approvedAt || now;
  enrollment.approvedBy = enrollment.approvedBy || actorUser?._id || null;
  enrollment.deviceEnrollmentStatus =
    enrollment.deviceEnrollmentStatus === 'DEVICE_VERIFIED' ? 'DEVICE_VERIFIED' : 'AWAITING_PHYSICAL';
  if (enrollment.faceEnrollmentStatus !== 'ENROLLED') {
    enrollment.faceEnrollmentStatus = 'PENDING';
  }
  enrollment.status = 'DEVICE_USER_SYNCING';
  enrollment.failureReason = '';
  enrollment.history.push({
    action: 'AUTO_BIOMETRIC_ENROLLMENT_INITIATED',
    fromStatus: prevStatus,
    toStatus: 'DEVICE_USER_SYNCING',
    actorUserId: actorUser?._id || userId || null,
    timestamp: now,
    note: `Automatically initiated biometric setup (${source}) with PIN ${candidateBioId} on ${device.deviceName}.`,
  });
  await enrollment.save();

  // Persist BiometricUserMapping immediately so attendance resolves to this client
  // even while physical faceEnrollmentStatus is still PENDING.
  await BiometricUserMapping.findOneAndUpdate(
    { deviceId: device._id, biometricUserId: candidateBioId },
    {
      biometricUserId: candidateBioId,
      subjectType: 'CLIENT',
      clientProfileId: profile._id,
      userId: profile.userId || userId || null,
      deviceId: device._id,
      branchId: targetBranchId,
      status: 'ACTIVE',
      mappingType: pinResolution.mappingType,
    },
    { upsert: true, new: true }
  );

  // Also ensure paired active devices in the same branch (e.g. CHECK_OUT alongside CHECK_IN)
  // receive the same unified Member ID mapping when compatible.
  const siblingDevices = await BiometricDevice.find({
    branchId: targetBranchId,
    _id: { $ne: device._id },
    isActive: true,
    status: { $ne: 'DISABLED' },
  }).lean();

  const biometricDeviceSyncService = require('./biometricDeviceSyncService');
  for (const siblingDev of siblingDevices) {
    const siblingCompat = await validateMemberIdForDevice({
      memberId: candidateBioId,
      device: siblingDev,
      clientProfileId: profile._id,
      excludeEnrollmentId: enrollment._id,
    });
    if (siblingCompat.compatible) {
      await BiometricUserMapping.findOneAndUpdate(
        { deviceId: siblingDev._id, biometricUserId: siblingCompat.pin },
        {
          biometricUserId: siblingCompat.pin,
          subjectType: 'CLIENT',
          clientProfileId: profile._id,
          userId: profile.userId || userId || null,
          deviceId: siblingDev._id,
          branchId: targetBranchId,
          status: 'ACTIVE',
          mappingType: pinResolution.mappingType,
        },
        { upsert: true, new: true }
      );
      if (process.env.BIOMETRIC_REMOTE_USER_SYNC !== 'false') {
        try {
          await biometricDeviceSyncService.syncEnrollmentDeviceUser({
            enrollment,
            device: siblingDev,
            clientProfile: profile,
            adminUser: actorUser || null,
          });
        } catch (syncErr) {
          console.error(`Sibling device user sync error (${siblingDev.serialNumber}):`, syncErr.message);
        }
      }
    }
  }

  const syncRes = await biometricDeviceSyncService.syncEnrollmentDeviceUser({
    enrollment,
    device,
    clientProfile: profile,
    adminUser: actorUser || null,
  });

  return {
    initiated: true,
    idempotentReused: Boolean(syncRes?.idempotentReused),
    enrollment: syncRes?.enrollment || enrollment,
    syncJob: syncRes?.job || null,
    device,
  };
};

const approveEnrollment = async (enrollmentId, adminUser, { deviceId = null, biometricUserId = '' } = {}) => {
  const enrollment = await BiometricEnrollment.findById(enrollmentId).populate('clientProfileId');
  if (!enrollment) {
    const err = new Error('Enrollment request not found.');
    err.statusCode = 404;
    throw err;
  }

  biometricDeviceService.assertAdminBranchAccess(adminUser, enrollment.branchId);

  if (enrollment.status === 'ENROLLED') {
    const err = new Error('Biometric enrollment is already completed and cannot be re-approved.');
    err.statusCode = 409;
    throw err;
  }
  if (enrollment.status === 'REVOKED' || enrollment.consentStatus === 'WITHDRAWN') {
    const err = new Error('Cannot approve a REVOKED enrollment. Client must grant fresh biometric consent first.');
    err.statusCode = 409;
    throw err;
  }
  if (enrollment.status === 'REJECTED') {
    const err = new Error('Cannot approve a REJECTED enrollment directly. Client must resubmit capture.');
    err.statusCode = 409;
    throw err;
  }

  const prevStatus = enrollment.status;
  let targetDeviceId = enrollment.assignedDeviceId;
  if (deviceId && mongoose.Types.ObjectId.isValid(deviceId)) {
    const dev = await BiometricDevice.findById(deviceId).select('_id branchId').lean();
    if (!dev) {
      const err = new Error('Selected biometric device not found.');
      err.statusCode = 404;
      throw err;
    }
    biometricDeviceService.assertAdminBranchAccess(adminUser, dev.branchId);
    if (String(dev.branchId) !== String(enrollment.branchId)) {
      const err = new Error('Branch mismatch: selected device belongs to a different branch than the enrollment.');
      err.statusCode = 409;
      throw err;
    }
    targetDeviceId = dev._id;
  } else if (!targetDeviceId) {
    const branchDevice = await BiometricDevice.findOne({ branchId: enrollment.branchId, isActive: true });
    if (branchDevice) targetDeviceId = branchDevice._id;
  }

  const clientProfileId = enrollment.clientProfileId?._id || enrollment.clientProfileId;
  const requestedBioId = String(biometricUserId || '').trim();
  const targetDeviceObj = targetDeviceId ? await BiometricDevice.findById(targetDeviceId).lean() : null;
  const pinResolution = await resolveUnifiedBiometricPinForClient({
    clientProfile: enrollment.clientProfileId,
    device: targetDeviceObj,
    requestedBioId,
    existingEnrollment: enrollment,
  });
  const candidateBioId = pinResolution.pin;

  if (targetDeviceId && candidateBioId) {
    await assertNoBiometricIdConflict({
      deviceId: targetDeviceId,
      biometricUserId: candidateBioId,
      clientProfileId,
      excludeEnrollmentId: enrollment._id,
    });
  }

  const nextStatus = ['DEVICE_USER_READY', 'DEVICE_USER_SYNCING'].includes(prevStatus)
    ? prevStatus
    : 'AWAITING_PHYSICAL_ENROLLMENT';

  const now = new Date();
  const historyEntry = {
    action: 'ADMIN_APPROVED',
    fromStatus: prevStatus,
    toStatus: nextStatus,
    actorUserId: adminUser?._id || null,
    note: `Approved pre-enrollment. Biometric ID ${candidateBioId || 'pending'} ready for physical device capture.`,
    timestamp: now,
  };

  const updated = await BiometricEnrollment.findOneAndUpdate(
    { _id: enrollment._id, status: { $nin: ['ENROLLED', 'REVOKED', 'REJECTED'] } },
    {
      $set: {
        assignedDeviceId: targetDeviceId || null,
        biometricUserId: candidateBioId,
        status: nextStatus,
        adminApprovalStatus: 'APPROVED',
        identityVerificationStatus: 'VERIFIED',
        deviceEnrollmentStatus: 'AWAITING_PHYSICAL',
        approvedAt: enrollment.approvedAt || now,
        approvedBy: enrollment.approvedBy || adminUser?._id || null,
      },
      $push: { history: historyEntry },
    },
    { new: true }
  );

  if (!updated) {
    const err = new Error('Biometric enrollment state changed concurrently and cannot be approved.');
    err.statusCode = 409;
    throw err;
  }

  // Controlled device-user sync job (respects BIOMETRIC_REMOTE_USER_SYNC flag & firmware check)
  if (targetDeviceId && candidateBioId && mongoose.connection.readyState === 1) {
    const deviceDoc = await BiometricDevice.findById(targetDeviceId);
    if (deviceDoc) {
      const biometricDeviceSyncService = require('./biometricDeviceSyncService');
      await biometricDeviceSyncService.syncEnrollmentDeviceUser({
        enrollment: updated,
        device: deviceDoc,
        clientProfile: enrollment.clientProfileId,
        adminUser,
      });
    }
  }

  await notifyClient(
    updated.userId,
    'Biometric Enrollment Approved',
    'Your mobile pre-enrollment was approved. Please complete your face scan at the gym biometric terminal on your next visit.',
    'ATTENDANCE'
  );

  return updated;
};

const rejectEnrollment = async (enrollmentId, adminUser, { reason = 'Image quality or identity verification did not pass.' } = {}) => {
  const enrollment = await BiometricEnrollment.findById(enrollmentId);
  if (!enrollment) {
    const err = new Error('Enrollment request not found.');
    err.statusCode = 404;
    throw err;
  }

  biometricDeviceService.assertAdminBranchAccess(adminUser, enrollment.branchId);

  if (enrollment.status === 'ENROLLED') {
    const err = new Error('Biometric enrollment is already completed and cannot be rejected.');
    err.statusCode = 409;
    throw err;
  }
  if (enrollment.status === 'REVOKED') {
    const err = new Error('Biometric enrollment is REVOKED and cannot be rejected.');
    err.statusCode = 409;
    throw err;
  }

  const prevStatus = enrollment.status;
  enrollment.status = 'REJECTED';
  enrollment.adminApprovalStatus = 'REJECTED';
  enrollment.identityVerificationStatus = 'REJECTED';
  enrollment.mobileCaptureStatus = 'RESUBMIT_REQUIRED';
  enrollment.failureReason = reason;
  enrollment.history.push({
    action: 'ADMIN_REJECTED',
    fromStatus: prevStatus,
    toStatus: 'REJECTED',
    actorUserId: adminUser?._id || null,
    note: reason,
  });

  await enrollment.save();

  await notifyClient(
    enrollment.userId,
    'Biometric Pre-Enrollment Needs Retake',
    `Your biometric capture was not approved: ${reason}. Please retake in good lighting.`,
    'ATTENDANCE'
  );

  return enrollment;
};

// ==========================================
// 5. METHOD C — CLIENT SELF-ENROLLMENT
// ==========================================

const getClientBiometricStatus = async (userId, requestedBranchId = null) => {
  const profile = await ClientProfile.findOne({ userId }).populate('branchId', 'name city');
  if (!profile) {
    const err = new Error('Client profile not found.');
    err.statusCode = 404;
    throw err;
  }

  const targetBranchId =
    requestedBranchId && mongoose.Types.ObjectId.isValid(requestedBranchId)
      ? requestedBranchId
      : (profile.branchId?._id || profile.branchId);

  const isEligible = await hasActiveMembershipForClient(profile);
  const [enrollment, branchEnrollments, consent, lastBiometricAttendance, branchDevice] = await Promise.all([
    BiometricEnrollment.findOne({ clientProfileId: profile._id, branchId: targetBranchId })
      .populate('assignedDeviceId', 'deviceName model serialNumber status lastSeenAt')
      .populate('branchId', 'name city')
      .populate('deviceUserSyncJobId', 'status verifiedAt acknowledgedAt responseStatus')
      .lean(),
    BiometricEnrollment.find({ clientProfileId: profile._id })
      .populate('branchId', 'name city')
      .populate('assignedDeviceId', 'deviceName model')
      .lean(),
    BiometricConsent.findOne({ clientProfileId: profile._id, status: 'GRANTED' })
      .sort({ consentedAt: -1 })
      .lean(),
    Attendance.findOne({
      $or: [{ userId }, { clientProfileId: profile._id }],
      source: 'BIOMETRIC_ADMS',
    })
      .sort({ checkInTime: -1 })
      .lean(),
    BiometricDevice.findOne({ branchId: targetBranchId, isActive: true })
      .select('deviceName model')
      .lean(),
  ]);

  return {
    eligible: isEligible,
    reason: isEligible ? '' : 'ACTIVE_MEMBERSHIP_REQUIRED',
    clientId: profile.clientId || '',
    branch: profile.branchId,
    assignedDevice: enrollment?.assignedDeviceId || branchDevice || null,
    consent: consent ? { status: consent.status, consentedAt: consent.consentedAt } : null,
    branchEnrollments,
    enrollment: enrollment || {
      status: isEligible ? 'INVITED' : 'NOT_STARTED',
      faceEnrollmentStatus: 'NOT_ENROLLED',
      fingerprintEnrollmentStatus: 'NOT_ENROLLED',
      mobileCaptureStatus: 'NOT_STARTED',
      identityVerificationStatus: 'NOT_VERIFIED',
      deviceEnrollmentStatus: 'NOT_STARTED',
      consentStatus: consent ? 'GRANTED' : 'PENDING',
    },
    lastSuccessfulCheckIn: lastBiometricAttendance?.checkInTime || null,
  };
};

const recordClientConsent = async (userId, { agreed, ipAddress = '', branchId = null }) => {
  if (!agreed) {
    const err = new Error('Explicit biometric consent is required to proceed.');
    err.statusCode = 400;
    throw err;
  }

  const profile = await ClientProfile.findOne({ userId });
  if (!profile) {
    const err = new Error('Client profile not found.');
    err.statusCode = 404;
    throw err;
  }

  if (!(await hasActiveMembershipForClient(profile))) {
    const err = new Error('An active membership is required before biometric registration.');
    err.statusCode = 403;
    throw err;
  }

  const targetBranchId =
    branchId && mongoose.Types.ObjectId.isValid(branchId) ? branchId : profile.branchId;

  let enrollment = await BiometricEnrollment.findOne({
    clientProfileId: profile._id,
    branchId: targetBranchId,
  });
  if (enrollment && enrollment.consentStatus === 'GRANTED') {
    const err = new Error('Biometric consent has already been granted for this branch.');
    err.statusCode = 409;
    throw err;
  }

  const consent = await BiometricConsent.create({
    clientProfileId: profile._id,
    userId,
    branchId: targetBranchId,
    consentGiven: true,
    consentVersion: 'v1.0',
    ipAddress,
    status: 'GRANTED',
    consentedAt: new Date(),
  });

  const prevStatus = enrollment?.status || 'NOT_STARTED';
  if (!enrollment) {
    enrollment = new BiometricEnrollment({
      clientProfileId: profile._id,
      userId,
      branchId: targetBranchId,
      enrollmentMethod: 'CLIENT_MOBILE',
      status: 'CAPTURE_IN_PROGRESS',
    });
  }
  enrollment.consentId = consent._id;
  enrollment.consentStatus = 'GRANTED';
  if (['NOT_STARTED', 'INVITED', 'REJECTED', 'REVOKED', 'FAILED'].includes(enrollment.status)) {
    enrollment.status = 'CAPTURE_IN_PROGRESS';
    if (prevStatus === 'REVOKED') {
      // Require fresh capture, admin approval, and physical enrollment; never auto-reactivate old mappings
      enrollment.mobileCaptureStatus = 'NOT_STARTED';
      enrollment.identityVerificationStatus = 'NOT_VERIFIED';
      enrollment.adminApprovalStatus = 'PENDING';
      enrollment.deviceEnrollmentStatus = 'NOT_STARTED';
      enrollment.faceEnrollmentStatus = 'NOT_ENROLLED';
      enrollment.biometricUserId = '';
      enrollment.failureReason = '';
    }
  }
  enrollment.history.push({
    action: prevStatus === 'REVOKED' ? 'CONSENT_RENEWED' : 'CONSENT_GRANTED',
    fromStatus: prevStatus,
    toStatus: enrollment.status,
    actorUserId: userId,
    note:
      prevStatus === 'REVOKED'
        ? 'Member granted fresh Biometric Data Consent v1.0 after previous withdrawal.'
        : 'Member accepted Biometric Data Consent v1.0',
  });
  await enrollment.save();

  if (mongoose.connection.readyState === 1) {
    try {
      const autoRes = await autoInitiateBiometricEnrollment({
        clientProfileId: profile._id,
        userId,
        branchId: targetBranchId,
        consentAgreed: true,
        ipAddress,
        source: 'WEB',
      });
      if (autoRes?.enrollment) {
        enrollment = autoRes.enrollment;
      }
    } catch (_autoErr) {
      // Non-blocking: consent is already recorded
    }
  }

  return { consent, enrollment };
};

const withdrawClientConsent = async (userId, { branchId = null } = {}) => {
  const profile = await ClientProfile.findOne({ userId });
  if (!profile) {
    const err = new Error('Client profile not found.');
    err.statusCode = 404;
    throw err;
  }

  const scopeFilter = { clientProfileId: profile._id };
  if (branchId && mongoose.Types.ObjectId.isValid(branchId)) {
    scopeFilter.branchId = branchId;
  }

  await BiometricConsent.updateMany(
    { ...scopeFilter, status: 'GRANTED' },
    { status: 'WITHDRAWN', withdrawnAt: new Date() }
  );

  await BiometricUserMapping.updateMany(
    { ...scopeFilter, status: 'ACTIVE' },
    { status: 'INACTIVE' }
  );

  const enrollments = await BiometricEnrollment.find({
    ...scopeFilter,
    status: { $ne: 'REVOKED' },
  });

  for (const enrollment of enrollments) {
    const prev = enrollment.status;
    enrollment.status = 'REVOKED';
    enrollment.consentStatus = 'WITHDRAWN';
    enrollment.history.push({
      action: 'CONSENT_WITHDRAWN',
      fromStatus: prev,
      toStatus: 'REVOKED',
      actorUserId: userId,
      note: 'Member withdrew biometric consent. Alternative check-in remains available.',
    });
    await enrollment.save();
  }

  return { withdrawn: true, revokedCount: enrollments.length };
};

const submitMobileCapture = async (
  userId,
  { brightnessScore = 0, sharpnessScore = 0, livenessPassed = false, frameCount = 0, branchId = null, agreed = false, ipAddress = '' }
) => {
  const profile = await ClientProfile.findOne({ userId });
  if (!profile) {
    const err = new Error('Client profile not found.');
    err.statusCode = 404;
    throw err;
  }

  if (!(await hasActiveMembershipForClient(profile))) {
    const err = new Error('Active membership is required for biometric self-enrollment.');
    err.statusCode = 403;
    throw err;
  }

  const targetBranchId =
    branchId && mongoose.Types.ObjectId.isValid(branchId) ? branchId : profile.branchId;

  let consent = await BiometricConsent.findOne({ clientProfileId: profile._id, status: 'GRANTED' });
  if (!consent) {
    if (!agreed) {
      const err = new Error('Biometric enrollment authorization is required when submitting your request.');
      err.statusCode = 400;
      throw err;
    }
    consent = await BiometricConsent.create({
      clientProfileId: profile._id,
      userId,
      branchId: targetBranchId,
      consentGiven: true,
      consentVersion: 'v1.0',
      ipAddress,
      status: 'GRANTED',
      consentedAt: new Date(),
    });
  }

  const branchDevice = await BiometricDevice.findOne({ branchId: targetBranchId, isActive: true });

  let enrollment = await BiometricEnrollment.findOne({
    clientProfileId: profile._id,
    branchId: targetBranchId,
  });
  if (enrollment && enrollment.status === 'ENROLLED') {
    const err = new Error('Biometric enrollment is already completed for this branch.');
    err.statusCode = 409;
    throw err;
  }
  const prevStatus = enrollment?.status || 'NOT_STARTED';
  if (!enrollment) {
    enrollment = new BiometricEnrollment({
      clientProfileId: profile._id,
      userId,
      branchId: targetBranchId,
    });
  }

  enrollment.enrollmentMethod = 'CLIENT_MOBILE';
  enrollment.assignedDeviceId = enrollment.assignedDeviceId || branchDevice?._id || null;
  enrollment.consentId = consent._id;
  enrollment.consentStatus = 'GRANTED';
  enrollment.status = 'PENDING_REVIEW';
  enrollment.mobileCaptureStatus = livenessPassed ? 'CAPTURED' : 'NOT_STARTED';
  enrollment.identityVerificationStatus = 'PENDING_REVIEW';
  enrollment.adminApprovalStatus = 'PENDING';
  enrollment.deviceEnrollmentStatus = 'NOT_STARTED';
  enrollment.faceEnrollmentStatus = 'PENDING';
  enrollment.enrollmentRequestedAt = new Date();
  enrollment.failureReason = '';
  enrollment.captureQuality = {
    brightnessScore: Number(brightnessScore) || 0,
    sharpnessScore: Number(sharpnessScore) || 0,
    livenessPassed: Boolean(livenessPassed),
    frameCount: Number(frameCount) || 0,
    capturedAt: new Date(),
  };
  enrollment.history.push({
    action: 'ENROLLMENT_REQUEST_SUBMITTED',
    fromStatus: prevStatus,
    toStatus: 'PENDING_REVIEW',
    actorUserId: userId,
    note: 'Biometric enrollment request submitted with member authorization. Awaiting Admin approval and physical X2008 terminal face enrollment.',
  });

  await enrollment.save();

  if (mongoose.connection.readyState === 1) {
    try {
      const autoRes = await autoInitiateBiometricEnrollment({
        clientProfileId: profile._id,
        userId,
        branchId: targetBranchId,
        consentAgreed: true,
        ipAddress,
        source: 'WEB',
      });
      if (autoRes?.enrollment) {
        enrollment = autoRes.enrollment;
      }
    } catch (_autoErr) {
      // Non-blocking: request is saved
    }
  }

  await notifyClient(
    userId,
    'Biometric Setup Initiated',
    'Your biometric PIN is being prepared on your branch terminal. Once ready, please complete your face scan at the terminal.',
    'ATTENDANCE'
  );

  return enrollment;
};

// ==========================================
// 6. EXISTING BIOMETRIC USERS MIGRATION
// ==========================================

const analyzeMigration = async ({ deviceId, biometricUserIds = [] }, adminUser = null) => {
  const device = await BiometricDevice.findById(deviceId);
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  biometricDeviceService.assertAdminBranchAccess(adminUser, device.branchId);

  const rawSourceIds =
    biometricUserIds && biometricUserIds.length > 0
      ? biometricUserIds
      : (device.discoveredUsers || []).map((u) => u.biometricUserId);

  const cleanIds = rawSourceIds.map((x) => String(x).trim()).filter(Boolean);
  const seen = new Set();
  const duplicateIds = [];
  const invalidIds = [];
  const uniqueIds = [];
  for (const id of cleanIds) {
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) {
      invalidIds.push(id);
      continue;
    }
    if (seen.has(id)) duplicateIds.push(id);
    else {
      seen.add(id);
      uniqueIds.push(id);
    }
  }

  const existingMappings = await BiometricUserMapping.find({ deviceId: device._id })
    .populate('clientProfileId', 'clientId name phone')
    .lean();
  const mapByBioId = new Map(existingMappings.map((m) => [m.biometricUserId, m]));

  const mapped = [];
  const unmapped = [];
  for (const bioId of uniqueIds) {
    if (mapByBioId.has(bioId)) mapped.push(mapByBioId.get(bioId));
    else unmapped.push(bioId);
  }

  return {
    totalDeviceUsers: uniqueIds.length,
    successfullyMapped: mapped.length,
    unmappedCount: unmapped.length,
    duplicateIds,
    invalidIds,
    mapped,
    unmapped,
  };
};

const normalizeNameForMatch = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const normalizeDigits = (s) => String(s || '').replace(/\D/g, '').slice(-10);

const getMigrationPreview = async ({ deviceId, filter = 'ALL', search = '' }, adminUser = null) => {
  if (!deviceId || !mongoose.Types.ObjectId.isValid(deviceId)) {
    const err = new Error('A valid Biometric Device ID is required.');
    err.statusCode = 400;
    throw err;
  }

  const device = await BiometricDevice.findById(deviceId).populate('branchId', 'name city code').lean();
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }

  if (adminUser?.branchId && String(adminUser.branchId._id || adminUser.branchId) !== String(device.branchId?._id || device.branchId)) {
    const err = new Error('Access denied for device outside your assigned branch.');
    err.statusCode = 403;
    throw err;
  }

  const branchId = device.branchId?._id || device.branchId;
  const [existingMappings, branchEnrollments, branchClients, activeMemberships] = await Promise.all([
    BiometricUserMapping.find({ deviceId: device._id })
      .populate('clientProfileId', 'clientId name phone email branchId')
      .lean(),
    BiometricEnrollment.find({ branchId, assignedDeviceId: device._id }).lean(),
    ClientProfile.find({ branchId }).select('clientId name phone email branchId userId').lean(),
    Membership.find({ branchId, status: 'ACTIVE' }).select('clientProfileId userId planName status expiryDate').lean(),
  ]);

  const mapByBioId = new Map(existingMappings.map((m) => [m.biometricUserId, m]));
  const mapByClientId = new Map();
  for (const m of existingMappings) {
    if (m.status === 'ACTIVE' && m.clientProfileId?._id) {
      mapByClientId.set(String(m.clientProfileId._id), m);
    }
  }
  const enrByBioId = new Map();
  for (const e of branchEnrollments) {
    if (e.biometricUserId && !['REJECTED', 'REVOKED', 'FAILED'].includes(e.status)) {
      enrByBioId.set(e.biometricUserId, e);
    }
  }

  const activeMemByProfile = new Map();
  for (const mem of activeMemberships) {
    if (mem.clientProfileId) activeMemByProfile.set(String(mem.clientProfileId), mem);
    if (mem.userId) activeMemByProfile.set(String(mem.userId), mem);
  }

  // Count duplicate normalized names across discovered users
  const nameCounts = new Map();
  for (const u of device.discoveredUsers || []) {
    const norm = normalizeNameForMatch(u.name);
    if (norm) nameCounts.set(norm, (nameCounts.get(norm) || 0) + 1);
  }

  const rows = (device.discoveredUsers || []).map((u) => {
    const bioId = u.biometricUserId;
    const mapping = mapByBioId.get(bioId) || null;
    const enrollment = enrByBioId.get(bioId) || null;
    const normDevName = normalizeNameForMatch(u.name);
    const devDigits = normalizeDigits(u.name);
    const isPotentialDuplicate = Boolean(normDevName && (nameCounts.get(normDevName) || 0) > 1);

    let hasConflict = false;
    let conflictReason = '';
    if (mapping && mapping.status === 'INACTIVE') {
      hasConflict = true;
      conflictReason = 'Existing mapping is INACTIVE.';
    } else if (mapping && enrollment && String(mapping.clientProfileId?._id || mapping.clientProfileId) !== String(enrollment.clientProfileId)) {
      hasConflict = true;
      conflictReason = 'Mapping and Enrollment point to different clients.';
    } else if (!mapping && enrollment) {
      hasConflict = true;
      conflictReason = `PIN ${bioId} is already reserved by pending enrollment.`;
    }

    // Matching engine (never auto-maps; produces suggestions for admin confirmation)
    let confidence = 'NONE';
    let suggestedClient = null;
    let candidates = [];

    if (!mapping) {
      const highMatches = [];
      const possibleMatches = [];

      for (const c of branchClients) {
        const cId = String(c.clientId || '').trim().toUpperCase();
        const bioUpper = String(bioId).trim().toUpperCase();
        const cPhone = normalizeDigits(c.phone);
        const cNormName = normalizeNameForMatch(c.name);
        const hasMem = Boolean(activeMemByProfile.get(String(c._id)) || (c.userId && activeMemByProfile.get(String(c.userId))));
        const item = {
          clientProfileId: c._id,
          clientId: c.clientId || '',
          name: c.name,
          phone: c.phone || '',
          hasActiveMembership: hasMem,
          alreadyMappedPin: mapByClientId.get(String(c._id))?.biometricUserId || null,
        };

        if ((cId && cId === bioUpper) || (devDigits && devDigits.length >= 8 && cPhone && devDigits === cPhone)) {
          highMatches.push(item);
        } else if (normDevName && cNormName) {
          if (normDevName === cNormName) {
            highMatches.push(item);
          } else if (cNormName.includes(normDevName) || normDevName.includes(cNormName)) {
            possibleMatches.push(item);
          }
        }
      }

      if (highMatches.length === 1) {
        confidence = 'HIGH';
        suggestedClient = highMatches[0];
        candidates = highMatches;
      } else if (highMatches.length > 1) {
        confidence = 'POSSIBLE';
        candidates = highMatches;
      } else if (possibleMatches.length > 0) {
        confidence = 'POSSIBLE';
        if (possibleMatches.length === 1) suggestedClient = possibleMatches[0];
        candidates = possibleMatches;
      }
    }

    return {
      biometricUserId: bioId,
      deviceUserName: u.name || '',
      privilege: u.privilege || '0',
      firstSeenAt: u.firstSeenAt || u.seenAt || null,
      lastSeenAt: u.seenAt || null,
      deviceId: device._id,
      deviceName: device.deviceName,
      branchId,
      branchName: device.branchId?.city || device.branchId?.name || '—',
      mappingStatus: mapping ? (mapping.status === 'ACTIVE' ? 'MAPPED' : 'INACTIVE_MAPPING') : 'UNMAPPED',
      mappedClient: mapping?.clientProfileId
        ? {
            clientProfileId: mapping.clientProfileId._id,
            clientId: mapping.clientProfileId.clientId || '',
            name: mapping.clientProfileId.name,
            phone: mapping.clientProfileId.phone || '',
          }
        : null,
      enrollmentSynced: Boolean(enrollment && enrollment.status === 'ENROLLED'),
      confidence,
      suggestedClient,
      candidates,
      isPotentialDuplicate,
      hasConflict,
      conflictReason,
    };
  });

  const summary = {
    totalDiscovered: rows.length,
    mappedCount: rows.filter((r) => r.mappingStatus === 'MAPPED').length,
    unmappedCount: rows.filter((r) => r.mappingStatus === 'UNMAPPED').length,
    potentialDuplicatesCount: rows.filter((r) => r.isPotentialDuplicate).length,
    conflictsCount: rows.filter((r) => r.hasConflict).length,
    deviceReportedUserCount: device.userCount || 0,
    deviceReportedFaceCount: device.faceCount || 0,
    deviceReportedFingerprintCount: device.fingerprintCount || 0,
  };

  let filtered = rows;
  if (filter === 'MAPPED') filtered = rows.filter((r) => r.mappingStatus === 'MAPPED');
  else if (filter === 'UNMAPPED') filtered = rows.filter((r) => r.mappingStatus === 'UNMAPPED');
  else if (filter === 'DUPLICATES') filtered = rows.filter((r) => r.isPotentialDuplicate);
  else if (filter === 'CONFLICTS') filtered = rows.filter((r) => r.hasConflict);

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    filtered = filtered.filter(
      (r) =>
        String(r.biometricUserId).toLowerCase().includes(q) ||
        r.deviceUserName.toLowerCase().includes(q) ||
        r.mappedClient?.name?.toLowerCase().includes(q) ||
        r.mappedClient?.clientId?.toLowerCase().includes(q) ||
        r.suggestedClient?.name?.toLowerCase().includes(q)
    );
  }

  return {
    device: {
      _id: device._id,
      deviceName: device.deviceName,
      model: device.model,
      serialNumber: device.serialNumber,
      branchId,
      branchName: device.branchId?.city || device.branchId?.name || '—',
    },
    summary,
    users: filtered,
  };
};

const bulkMapDiscoveredUsers = async ({ deviceId, mappings = [], dryRun = false }, adminUser = null) => {
  if (!deviceId || !mongoose.Types.ObjectId.isValid(deviceId)) {
    const err = new Error('A valid Biometric Device ID is required.');
    err.statusCode = 400;
    throw err;
  }
  if (!Array.isArray(mappings) || mappings.length === 0) {
    const err = new Error('At least one mapping selection is required.');
    err.statusCode = 400;
    throw err;
  }

  const device = await BiometricDevice.findById(deviceId).lean();
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  if (adminUser?.branchId && String(adminUser.branchId._id || adminUser.branchId) !== String(device.branchId)) {
    const err = new Error('Access denied for device outside your assigned branch.');
    err.statusCode = 403;
    throw err;
  }

  const [beforeMappings, beforeEnrolled] = await Promise.all([
    BiometricUserMapping.countDocuments({ deviceId: device._id, status: 'ACTIVE' }),
    BiometricEnrollment.countDocuments({ branchId: device.branchId, status: 'ENROLLED' }),
  ]);

  const seenPins = new Set();
  const seenClients = new Set();
  const results = [];
  let succeededCount = 0;
  let failedCount = 0;

  for (const item of mappings) {
    const bioId = String(item.biometricUserId || '').trim();
    const clientProfileId = String(item.clientProfileId || '').trim();

    if (!bioId || !/^[A-Za-z0-9_-]{1,32}$/.test(bioId)) {
      failedCount += 1;
      results.push({ biometricUserId: bioId, clientProfileId, status: 'FAILED', error: 'Invalid biometric user ID format.' });
      continue;
    }
    if (!clientProfileId || !mongoose.Types.ObjectId.isValid(clientProfileId)) {
      failedCount += 1;
      results.push({ biometricUserId: bioId, clientProfileId, status: 'FAILED', error: 'Invalid client profile ID.' });
      continue;
    }
    if (seenPins.has(bioId)) {
      failedCount += 1;
      results.push({ biometricUserId: bioId, clientProfileId, status: 'FAILED', error: `Duplicate PIN ${bioId} in batch selection.` });
      continue;
    }
    if (seenClients.has(clientProfileId)) {
      failedCount += 1;
      results.push({ biometricUserId: bioId, clientProfileId, status: 'FAILED', error: 'Duplicate client selected in batch.' });
      continue;
    }
    seenPins.add(bioId);
    seenClients.add(clientProfileId);

    try {
      const profile = await ClientProfile.findById(clientProfileId).lean();
      if (!profile) {
        throw Object.assign(new Error('ClientProfile not found.'), { statusCode: 404 });
      }
      if (String(profile.branchId) !== String(device.branchId)) {
        throw Object.assign(new Error('Branch mismatch: client belongs to a different branch than this device.'), { statusCode: 409 });
      }

      await assertNoBiometricIdConflict({
        deviceId: device._id,
        biometricUserId: bioId,
        clientProfileId: profile._id,
      });

      if (dryRun) {
        succeededCount += 1;
        results.push({
          biometricUserId: bioId,
          clientProfileId,
          clientName: profile.name,
          clientId: profile.clientId || '',
          status: 'VALID_DRY_RUN',
        });
      } else {
        const mapping = await biometricDeviceService.mapBiometricUser(
          { deviceId: device._id, biometricUserId: bioId, clientProfileId: profile._id },
          adminUser
        );
        succeededCount += 1;
        results.push({
          biometricUserId: bioId,
          clientProfileId,
          clientName: profile.name,
          clientId: profile.clientId || '',
          status: 'MAPPED',
          mappingId: mapping._id,
        });
      }
    } catch (err) {
      failedCount += 1;
      results.push({
        biometricUserId: bioId,
        clientProfileId,
        status: 'FAILED',
        error: err.message || 'Mapping conflict',
      });
    }
  }

  const [afterMappings, afterEnrolled] = dryRun
    ? [beforeMappings + succeededCount, beforeEnrolled + succeededCount]
    : await Promise.all([
        BiometricUserMapping.countDocuments({ deviceId: device._id, status: 'ACTIVE' }),
        BiometricEnrollment.countDocuments({ branchId: device.branchId, status: 'ENROLLED' }),
      ]);

  return {
    dryRun: Boolean(dryRun),
    totalRequested: mappings.length,
    succeededCount,
    failedCount,
    beforeCounts: { activeMappings: beforeMappings, enrolledCount: beforeEnrolled },
    afterCounts: { activeMappings: afterMappings, enrolledCount: afterEnrolled },
    reconciliation: {
      discoveredUsersOnDevice: (device.discoveredUsers || []).length,
      activeMappingsAfter: afterMappings,
      enrolledRecordsAfter: afterEnrolled,
    },
    results,
  };
};

const getClientBiometricSummary = async ({
  clientProfileId,
  userId = null,
  branchId = null,
  hasActiveMembership = false,
}) => {
  if (!clientProfileId) {
    return {
      enrollmentId: null,
      mappingId: null,
      rawEnrollmentStatus: null,
      displayStatus: 'NOT_ENROLLED',
      biometricUserId: null,
      deviceId: null,
      deviceName: null,
      serialNumber: null,
      deviceStatus: null,
      branchName: null,
      enrollmentDate: null,
      lastSyncAt: null,
      lastPunchAt: null,
      lastPunchResult: null,
      gymAccessStatus: hasActiveMembership ? 'NOT_ENROLLED' : 'NO_MEMBERSHIP',
      failureReason: '',
      eligibleToEnroll: false,
      canRetrySync: false,
      canDisableAccess: false,
    };
  }

  const Attendance = require('../models/Attendance');
  const attOr = [{ clientProfileId }];
  if (userId) attOr.push({ userId });

  const [latestEnrollment, mapping, lastBioPunch, branchDevice, clientDoc] = await Promise.all([
    BiometricEnrollment.findOne({ clientProfileId })
      .select('-faceCapture -captureFrames -history')
      .sort({ updatedAt: -1, createdAt: -1 })
      .populate('assignedDeviceId', 'deviceName serialNumber status isActive lastSyncAt lastSeenAt branchId discoveredUsers')
      .populate('branchId', 'name city')
      .populate('deviceUserSyncJobId', 'status verifiedAt acknowledgedAt responseStatus failureReason biometricUserId deviceId')
      .lean(),
    BiometricUserMapping.findOne({ clientProfileId })
      .sort({ status: 1, updatedAt: -1 }) // ACTIVE sorts before INACTIVE
      .populate('deviceId', 'deviceName serialNumber status isActive lastSyncAt lastSeenAt branchId discoveredUsers')
      .populate('branchId', 'name city')
      .lean(),
    Attendance.findOne({ $or: attOr, source: 'BIOMETRIC_ADMS' })
      .sort({ checkInTime: -1, date: -1 })
      .select('date checkInTime attendanceStatus biometricUserId verificationMethod deviceId')
      .lean(),
    branchId
      ? BiometricDevice.findOne({ branchId, isActive: true })
          .select('deviceName serialNumber status isActive lastSyncAt lastSeenAt branchId discoveredUsers')
          .lean()
      : Promise.resolve(null),
    ClientProfile.findById(clientProfileId).select('registrationSource').lean(),
  ]);

  const device = mapping?.deviceId || latestEnrollment?.assignedDeviceId || branchDevice || null;
  const branchDoc = mapping?.branchId || latestEnrollment?.branchId || null;
  const rawStatus = latestEnrollment?.status || null;
  const bioPin = mapping?.biometricUserId || latestEnrollment?.biometricUserId || null;
  const syncJob = latestEnrollment?.deviceUserSyncJobId || null;

  const discoveredUser = bioPin
    ? device?.discoveredUsers?.find((u) => String(u.biometricUserId || '').trim() === String(bioPin).trim()) || null
    : null;
  const discoveredMatch = Boolean(discoveredUser);
  const verifiedJobMatch = Boolean(
    syncJob &&
      syncJob.status === 'VERIFIED' &&
      (!syncJob.biometricUserId || String(syncJob.biometricUserId) === String(bioPin)) &&
      (!syncJob.deviceId || !device?._id || String(syncJob.deviceId) === String(device._id))
  );
  const reliablePunchMatch = Boolean(
    lastBioPunch &&
      bioPin &&
      String(lastBioPunch.biometricUserId || '') === String(bioPin) &&
      ['FACE', 'FINGERPRINT'].includes(lastBioPunch.verificationMethod)
  );
  const fingerprintEnrolled = Boolean(
    latestEnrollment?.fingerprintEnrollmentStatus === 'ENROLLED' ||
      discoveredUser?.fingerprintEnrolled ||
      (reliablePunchMatch && lastBioPunch?.verificationMethod === 'FINGERPRINT')
  );
  const faceEnrolled = Boolean(
    latestEnrollment?.faceEnrollmentStatus === 'ENROLLED' ||
      discoveredUser?.faceEnrolled ||
      (reliablePunchMatch && lastBioPunch?.verificationMethod === 'FACE')
  );
  const hasIndependentPinOnly = Boolean(discoveredMatch || verifiedJobMatch);
  const hasReliableDeviceEvidence = Boolean(verifiedJobMatch || discoveredMatch || reliablePunchMatch);
  const hasAnyBiometricCredential = Boolean(
    (fingerprintEnrolled || faceEnrolled) && (hasReliableDeviceEvidence || latestEnrollment?.status === 'ENROLLED')
  );

  const PENDING_SET = new Set([
    'INVITED',
    'CAPTURE_IN_PROGRESS',
    'CAPTURE_SUBMITTED',
    'PENDING_REVIEW',
    'APPROVED',
    'REMOTE_ENROLLMENT_PENDING',
    'AWAITING_PHYSICAL_ENROLLMENT',
    'DEVICE_ENROLLMENT_IN_PROGRESS',
    'FACE_ENROLLMENT_PENDING',
  ]);

  const isRevokedOrDisabled =
    rawStatus === 'REVOKED' ||
    latestEnrollment?.consentStatus === 'WITHDRAWN' ||
    mapping?.status === 'INACTIVE' ||
    rawStatus === 'REJECTED' ||
    (device && (device.isActive === false || device.status === 'DISABLED'));

  let displayStatus = 'NOT_ENROLLED';
  if (isRevokedOrDisabled) {
    displayStatus = rawStatus === 'REVOKED' ? 'REVOKED' : 'DISABLED';
  } else if (rawStatus === 'FAILED' || (syncJob?.status === 'FAILED' && !hasAnyBiometricCredential)) {
    displayStatus = 'SYNC_FAILED';
  } else if (
    rawStatus === 'DEVICE_USER_SYNCING' ||
    (syncJob && ['PENDING', 'SENT'].includes(syncJob.status) && !hasAnyBiometricCredential)
  ) {
    displayStatus = 'DEVICE_USER_SYNCING';
  } else if (hasAnyBiometricCredential) {
    if (device?.status === 'OFFLINE') {
      displayStatus = 'DEVICE_OFFLINE';
    } else if (fingerprintEnrolled && faceEnrolled) {
      displayStatus = 'ENROLLED';
    } else if (faceEnrolled) {
      displayStatus = 'FACE_ENROLLED';
    } else if (fingerprintEnrolled) {
      displayStatus = 'FINGERPRINT_ENROLLED';
    } else {
      displayStatus = 'ENROLLED';
    }
  } else if (rawStatus === 'DEVICE_USER_READY') {
    displayStatus = 'DEVICE_USER_READY';
  } else if (rawStatus === 'ENROLLED') {
    displayStatus = hasIndependentPinOnly ? 'ENROLLMENT_UNKNOWN' : 'AWAITING_PHYSICAL_ENROLLMENT';
  } else if (rawStatus && PENDING_SET.has(rawStatus)) {
    displayStatus = rawStatus === 'AWAITING_PHYSICAL_ENROLLMENT' ? 'AWAITING_PHYSICAL_ENROLLMENT' : 'PENDING';
  } else if (mapping?.status === 'ACTIVE') {
    displayStatus = hasIndependentPinOnly ? 'ENROLLMENT_UNKNOWN' : 'AWAITING_PHYSICAL_ENROLLMENT';
  } else if (!rawStatus || rawStatus === 'NOT_STARTED') {
    displayStatus = 'NOT_ENROLLED';
  } else {
    displayStatus = 'UNKNOWN';
  }

  const hasActiveMapping = Boolean(mapping?._id && mapping.status === 'ACTIVE');
  const isPhysicallyEnrolledState = Boolean(
    hasAnyBiometricCredential || ['ENROLLED', 'FACE_ENROLLED'].includes(rawStatus)
  );
  const isMigratedConsentBlocked = Boolean(
    latestEnrollment?.enrollmentOrigin === 'MIGRATED_EXISTING' &&
      latestEnrollment?.consentStatus !== 'GRANTED' &&
      !isPhysicallyEnrolledState
  );

  let attendanceDiagnosticState = 'AWAITING_ENROLLMENT';
  if (isRevokedOrDisabled) {
    attendanceDiagnosticState = 'REVOKED';
  } else if (isPhysicallyEnrolledState && !hasActiveMapping) {
    attendanceDiagnosticState = 'UNMAPPED_BIOMETRIC_PIN';
  } else if (isMigratedConsentBlocked) {
    attendanceDiagnosticState = 'CONSENT_REQUIRED';
  } else if (!hasActiveMembership) {
    attendanceDiagnosticState = 'MEMBERSHIP_ACCESS_DENIED';
  } else if (device?.status === 'OFFLINE') {
    attendanceDiagnosticState = 'DEVICE_OFFLINE';
  } else if (isPhysicallyEnrolledState && hasActiveMapping) {
    attendanceDiagnosticState = 'READY';
  }

  let gymAccessStatus = 'NO_MEMBERSHIP';
  if (displayStatus === 'REVOKED' || displayStatus === 'DISABLED') {
    gymAccessStatus = 'DISABLED';
  } else if (!hasActiveMembership) {
    gymAccessStatus = 'NO_ACTIVE_MEMBERSHIP';
  } else if (!hasActiveMapping && isPhysicallyEnrolledState) {
    gymAccessStatus = 'UNMAPPED_BIOMETRIC_PIN';
  } else if (['ENROLLED', 'FACE_ENROLLED', 'FINGERPRINT_ENROLLED'].includes(displayStatus)) {
    gymAccessStatus = 'GRANTED';
  } else if (displayStatus === 'DEVICE_OFFLINE') {
    gymAccessStatus = 'DEVICE_OFFLINE';
  } else if (displayStatus === 'DEVICE_USER_READY') {
    gymAccessStatus = 'AWAITING_FACE_ENROLLMENT';
  } else if (['PENDING', 'DEVICE_USER_SYNCING', 'AWAITING_PHYSICAL_ENROLLMENT', 'SYNC_FAILED'].includes(displayStatus)) {
    gymAccessStatus = 'PENDING_ENROLLMENT';
  } else {
    gymAccessStatus = 'NOT_ENROLLED';
  }

  const branchHasDevice = Boolean(branchDevice || mapping?.deviceId || latestEnrollment?.assignedDeviceId);
  const perUserVerifiedAt =
    syncJob?.verifiedAt || (hasReliableDeviceEvidence ? latestEnrollment?.lastVerifiedAt : null) || null;

  const trustedRegistrationSource = clientDoc?.registrationSource || 'SELF_REGISTERED';

  return {
    enrollmentId: latestEnrollment?._id || null,
    mappingId: mapping?._id || null,
    registrationSource: trustedRegistrationSource,
    requiresAdminFaceConfirmation: trustedRegistrationSource === 'ADMIN_REGISTERED',
    rawEnrollmentStatus: rawStatus,
    displayStatus,
    biometricUserId: bioPin,
    deviceId: device?._id || null,
    deviceName: device?.deviceName || null,
    serialNumber: device?.serialNumber || null,
    deviceStatus: device?.status || null,
    branchName: branchDoc ? `${branchDoc.city || branchDoc.name}` : null,
    enrollmentDate:
      (displayStatus === 'ENROLLED' ? latestEnrollment?.enrolledAt : null) ||
      latestEnrollment?.enrollmentRequestedAt ||
      mapping?.createdAt ||
      null,
    lastSyncAt: perUserVerifiedAt,
    lastAcknowledgedAt: syncJob?.acknowledgedAt || null,
    deviceUserSyncStatus: syncJob?.status || latestEnrollment?.deviceUserSyncStatus || 'NOT_STARTED',
    deviceEnrollmentStatus: hasReliableDeviceEvidence
      ? 'DEVICE_VERIFIED'
      : latestEnrollment?.deviceEnrollmentStatus === 'DEVICE_VERIFIED'
        ? 'ADMIN_CONFIRMED'
        : latestEnrollment?.deviceEnrollmentStatus || 'NOT_STARTED',
    faceEnrollmentStatus: faceEnrolled
      ? 'ENROLLED'
      : latestEnrollment?.faceEnrollmentStatus === 'ENROLLED'
        ? 'PENDING'
        : latestEnrollment?.faceEnrollmentStatus || 'NOT_ENROLLED',
    lastPunchAt: lastBioPunch?.checkInTime || lastBioPunch?.date || null,
    lastPunchResult: lastBioPunch?.attendanceStatus || null,
    gymAccessStatus,
    consentStatus: latestEnrollment?.consentStatus || 'PENDING',
    enrollmentOrigin: latestEnrollment?.enrollmentOrigin || 'NEW_ENROLLMENT',
    hasActiveMapping,
    attendanceOperational: attendanceDiagnosticState === 'READY',
    attendanceDiagnosticState,
    failureReason: latestEnrollment?.failureReason || '',
    eligibleToEnroll: Boolean(hasActiveMembership && displayStatus === 'NOT_ENROLLED' && branchHasDevice),
    canRetrySync: Boolean(
      device?._id && ['SYNC_FAILED', 'PENDING', 'AWAITING_PHYSICAL_ENROLLMENT'].includes(displayStatus)
    ),
    canDisableAccess: Boolean(mapping?._id && mapping.status === 'ACTIVE'),
  };
};

const getClientBiometricLogs = async (clientId, { branchId = null } = {}) => {
  if (!mongoose.Types.ObjectId.isValid(clientId)) {
    const err = new Error('Invalid client ID.');
    err.statusCode = 400;
    throw err;
  }

  let profile = await ClientProfile.findById(clientId).select('_id userId branchId').lean();
  if (!profile) {
    profile = await ClientProfile.findOne({ userId: clientId }).select('_id userId branchId').lean();
  }
  if (!profile) {
    const err = new Error('Client profile not found.');
    err.statusCode = 404;
    throw err;
  }

  if (branchId && branchId !== 'ALL' && String(profile.branchId) !== String(branchId)) {
    const err = new Error('Access denied for client outside the selected branch.');
    err.statusCode = 403;
    throw err;
  }

  const Attendance = require('../models/Attendance');
  const BiometricDeviceLog = require('../models/BiometricDeviceLog');

  const [enrollments, mappings, biometricAttendances] = await Promise.all([
    BiometricEnrollment.find({ clientProfileId: profile._id })
      .select('status enrollmentMethod biometricUserId failureReason history createdAt updatedAt')
      .sort({ updatedAt: -1 })
      .limit(5)
      .lean(),
    BiometricUserMapping.find({ clientProfileId: profile._id })
      .select('biometricUserId deviceId status createdAt updatedAt')
      .lean(),
    Attendance.find({
      $or: [{ clientProfileId: profile._id }, ...(profile.userId ? [{ userId: profile.userId }] : [])],
      source: 'BIOMETRIC_ADMS',
    })
      .select('date checkInTime attendanceStatus biometricUserId branchId')
      .populate('branchId', 'city name')
      .sort({ checkInTime: -1, date: -1 })
      .limit(15)
      .lean(),
  ]);

  const bioIds = [
    ...new Set([
      ...mappings.map((m) => m.biometricUserId).filter(Boolean),
      ...enrollments.map((e) => e.biometricUserId).filter(Boolean),
    ]),
  ];

  const logOr = [
    { 'metadata.clientProfileId': profile._id },
    { 'metadata.clientProfileId': String(profile._id) },
    ...(profile.userId ? [{ 'metadata.userId': profile.userId }, { 'metadata.userId': String(profile.userId) }] : []),
    ...(bioIds.length > 0 ? [{ 'metadata.biometricUserId': { $in: bioIds } }] : []),
  ];

  const deviceLogs = await BiometricDeviceLog.find({
    branchId: profile.branchId,
    $or: logOr,
  })
    .select('category status action message createdAt')
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();

  const enrollmentHistory = enrollments.flatMap((e) =>
    (e.history || []).map((h) => ({
      action: h.action,
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      note: h.note,
      timestamp: h.timestamp,
    }))
  ).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  return {
    enrollmentHistory,
    deviceLogs,
    biometricAttendances,
  };
};

// ==========================================
// 7. ADMIN-ONLY STAFF (EMPLOYEE / TRAINER) ENROLLMENT
// ==========================================

const ACTIVE_STAFF_ENROLLMENT_STATUSES = [
  'DEVICE_USER_SYNCING',
  'DEVICE_USER_READY',
  'FACE_ENROLLMENT_PENDING',
  'REMOTE_ENROLLMENT_PENDING',
  'AWAITING_PHYSICAL_ENROLLMENT',
  'DEVICE_ENROLLMENT_IN_PROGRESS',
];

const assertAdminActor = (adminUser) => {
  if (!adminUser || !['ADMIN', 'GYM_OWNER', 'GYM_ADMIN'].includes(String(adminUser.role || '').toUpperCase())) {
    const err = new Error('Only an authorized administrator can manage staff biometric enrollment.');
    err.statusCode = 403;
    throw err;
  }
};

const resolveStaffSubject = async (rawSubjectType, subjectId) => {
  const subjectType = String(rawSubjectType || '').trim().toUpperCase();
  if (!['EMPLOYEE', 'TRAINER'].includes(subjectType)) {
    const err = new Error('subjectType must be EMPLOYEE or TRAINER.');
    err.statusCode = 400;
    throw err;
  }
  if (!subjectId || !mongoose.Types.ObjectId.isValid(subjectId)) {
    const err = new Error(`A valid ${subjectType} ID is required.`);
    err.statusCode = 400;
    throw err;
  }

  if (subjectType === 'EMPLOYEE') {
    const Employee = require('../models/Employee');
    const emp = await Employee.findById(subjectId);
    if (!emp) {
      const err = new Error('Employee not found.');
      err.statusCode = 404;
      throw err;
    }
    if (emp.employmentStatus !== 'ACTIVE') {
      const err = new Error('Cannot enroll an inactive employee. Reactivate the employee first.');
      err.statusCode = 409;
      throw err;
    }
    return {
      subjectType: 'EMPLOYEE',
      subjectField: 'employeeId',
      doc: emp,
      subjectId: emp._id,
      userId: null,
      branchId: emp.branchId,
      name: emp.fullName,
      code: emp.employeeId,
    };
  }

  const TrainerProfile = require('../models/TrainerProfile');
  let trainer = await TrainerProfile.findById(subjectId).populate('userId', 'name email status role');
  if (!trainer) {
    trainer = await TrainerProfile.findOne({ userId: subjectId }).populate('userId', 'name email status role');
  }
  if (!trainer) {
    const err = new Error('Trainer profile not found.');
    err.statusCode = 404;
    throw err;
  }
  if (trainer.userId && trainer.userId.status && !['ACTIVE', 'PENDING_ACTIVATION'].includes(trainer.userId.status)) {
    const err = new Error('Cannot enroll a deactivated or suspended trainer.');
    err.statusCode = 409;
    throw err;
  }
  return {
    subjectType: 'TRAINER',
    subjectField: 'trainerProfileId',
    doc: trainer,
    subjectId: trainer._id,
    userId: trainer.userId?._id || trainer.userId || null,
    branchId: trainer.branchId,
    name: trainer.userId?.name || 'Trainer',
    code: String(trainer._id),
  };
};

const assertNoStaffBiometricIdConflict = async ({
  deviceId,
  biometricUserId,
  subjectType,
  subjectId,
  excludeEnrollmentId = null,
}) => {
  const cleanBioId = String(biometricUserId || '').trim();
  if (!deviceId || !cleanBioId || !subjectId) return;

  const subjectField = subjectType === 'EMPLOYEE' ? 'employeeId' : 'trainerProfileId';
  const Employee = require('../models/Employee');
  const TrainerProfile = require('../models/TrainerProfile');

  const [pinMapping, pinEnrollment, subjectMapping, empConflict, trainerConflict] = await Promise.all([
    BiometricUserMapping.findOne({ deviceId, biometricUserId: cleanBioId, status: 'ACTIVE' }).lean(),
    BiometricEnrollment.findOne({
      assignedDeviceId: deviceId,
      biometricUserId: cleanBioId,
      status: { $nin: ['REJECTED', 'REVOKED', 'FAILED', 'CANCELLED'] },
      ...(excludeEnrollmentId ? { _id: { $ne: excludeEnrollmentId } } : {}),
    }).lean(),
    BiometricUserMapping.findOne({
      deviceId,
      subjectType,
      [subjectField]: subjectId,
      status: 'ACTIVE',
    }).lean(),
    Employee.findOne({
      assignedDeviceId: deviceId,
      biometricUserId: cleanBioId,
      employmentStatus: 'ACTIVE',
      ...(subjectType === 'EMPLOYEE' ? { _id: { $ne: subjectId } } : {}),
    })
      .select('employeeId fullName')
      .lean(),
    TrainerProfile.findOne({
      assignedDeviceId: deviceId,
      biometricUserId: cleanBioId,
      ...(subjectType === 'TRAINER' ? { _id: { $ne: subjectId } } : {}),
    })
      .select('_id')
      .lean(),
  ]);

  if (
    pinMapping &&
    ((pinMapping.subjectType || 'CLIENT') !== subjectType ||
      String(pinMapping[subjectField] || '') !== String(subjectId))
  ) {
    const err = new Error(`Biometric User ID ${cleanBioId} is already assigned to another person on this device.`);
    err.statusCode = 409;
    throw err;
  }

  if (
    pinEnrollment &&
    ((pinEnrollment.subjectType || 'CLIENT') !== subjectType ||
      String(pinEnrollment[subjectField] || '') !== String(subjectId))
  ) {
    const err = new Error(`Biometric User ID ${cleanBioId} is already reserved by another enrollment on this device.`);
    err.statusCode = 409;
    throw err;
  }

  if (empConflict || trainerConflict) {
    const err = new Error(`Biometric User ID ${cleanBioId} is already assigned to another staff member on this device.`);
    err.statusCode = 409;
    throw err;
  }

  if (subjectMapping && subjectMapping.biometricUserId !== cleanBioId) {
    const err = new Error(
      `This ${subjectType.toLowerCase()} already has active Biometric User ID (${subjectMapping.biometricUserId}) on this device.`
    );
    err.statusCode = 409;
    throw err;
  }
};

const startStaffBiometricEnrollment = async (
  { subjectType, subjectId, deviceId = null, biometricUserId = '', reEnroll = false } = {},
  adminUser
) => {
  assertAdminActor(adminUser);
  const subject = await resolveStaffSubject(subjectType, subjectId);
  biometricDeviceService.assertAdminBranchAccess(adminUser, subject.branchId);

  let device = null;
  if (deviceId && mongoose.Types.ObjectId.isValid(deviceId)) {
    device = await BiometricDevice.findById(deviceId);
    if (!device || !device.isActive || device.status === 'DISABLED') {
      const err = new Error('Selected biometric device is not found or is disabled.');
      err.statusCode = 400;
      throw err;
    }
    if (String(device.branchId) !== String(subject.branchId)) {
      const err = new Error(`Branch mismatch: ${subject.subjectType.toLowerCase()} belongs to a different branch than the selected device.`);
      err.statusCode = 409;
      throw err;
    }
  } else {
    const branchDevices = await BiometricDevice.find({
      branchId: subject.branchId,
      isActive: true,
      status: { $ne: 'DISABLED' },
    }).sort({ supportsRemoteEnrollment: -1, status: -1, createdAt: 1 });
    device =
      branchDevices.find((d) => d.supportsRemoteEnrollment && d.status === 'ONLINE') ||
      branchDevices.find((d) => d.supportsRemoteEnrollment) ||
      branchDevices[0] ||
      null;
  }

  if (!device) {
    const err = new Error('No active biometric device is configured for this branch.');
    err.statusCode = 400;
    throw err;
  }

  let enrollment = await BiometricEnrollment.findOne({
    [subject.subjectField]: subject.subjectId,
    branchId: subject.branchId,
  });

  // Prevent duplicate active enrollment sessions
  if (enrollment && ACTIVE_STAFF_ENROLLMENT_STATUSES.includes(enrollment.status)) {
    return {
      initiated: false,
      idempotentReused: true,
      reason: 'ENROLLMENT_ALREADY_ACTIVE',
      enrollment,
      device,
    };
  }

  if (enrollment && enrollment.status === 'ENROLLED' && !reEnroll) {
    return {
      initiated: false,
      idempotentReused: true,
      reason: 'ALREADY_ENROLLED',
      enrollment,
      device,
    };
  }

  const isReEnrollment = Boolean(reEnroll && enrollment && enrollment.status === 'ENROLLED');
  const requestedPin = String(biometricUserId || '').trim();
  const prevStatus = enrollment?.status || 'NOT_STARTED';
  const candidateBioId =
    requestedPin ||
    enrollment?.biometricUserId ||
    subject.doc.biometricUserId ||
    (await allocateUniqueBiometricPin(device._id));

  await assertNoStaffBiometricIdConflict({
    deviceId: device._id,
    biometricUserId: candidateBioId,
    subjectType: subject.subjectType,
    subjectId: subject.subjectId,
    excludeEnrollmentId: enrollment?._id || null,
  });

  const now = new Date();
  if (!enrollment) {
    enrollment = new BiometricEnrollment({
      tenantId: subject.doc.tenantId || adminUser?.tenantId || null,
      subjectType: subject.subjectType,
      [subject.subjectField]: subject.subjectId,
      userId: subject.userId,
      branchId: subject.branchId,
      enrollmentMethod: 'MANUAL_PHYSICAL',
      enrollmentRequestedAt: now,
    });
  }

  enrollment.subjectType = subject.subjectType;
  enrollment[subject.subjectField] = subject.subjectId;
  enrollment.userId = subject.userId;
  enrollment.assignedDeviceId = device._id;
  enrollment.branchId = subject.branchId;
  enrollment.biometricUserId = candidateBioId;
  enrollment.adminApprovalStatus = 'APPROVED';
  enrollment.identityVerificationStatus = 'VERIFIED';
  enrollment.approvedAt = enrollment.approvedAt || now;
  enrollment.approvedBy = adminUser._id;
  enrollment.deviceEnrollmentStatus = 'AWAITING_PHYSICAL';
  if (!isReEnrollment) {
    enrollment.faceEnrollmentStatus = 'PENDING';
  }
  enrollment.status = 'DEVICE_USER_SYNCING';
  enrollment.failureReason = '';
  enrollment.history.push({
    action: isReEnrollment ? 'BIOMETRIC_REENROLLMENT_STARTED' : 'BIOMETRIC_ENROLLMENT_STARTED',
    fromStatus: prevStatus,
    toStatus: 'DEVICE_USER_SYNCING',
    actorUserId: adminUser._id,
    timestamp: now,
    note: `Admin started ${isReEnrollment ? 're-enrollment' : 'enrollment'} for ${subject.subjectType} ${subject.name} with PIN ${candidateBioId} on ${device.deviceName}.`,
  });
  await enrollment.save();

  // Keep/create active BiometricUserMapping so ADMS punches & OPERLOG resolve cleanly
  // (For re-enrollment, existing mapping & previous verified timestamps remain intact until verified)
  await BiometricUserMapping.findOneAndUpdate(
    { deviceId: device._id, biometricUserId: candidateBioId },
    {
      tenantId: subject.doc.tenantId || adminUser?.tenantId || null,
      biometricUserId: candidateBioId,
      subjectType: subject.subjectType,
      clientProfileId: null,
      employeeId: subject.subjectType === 'EMPLOYEE' ? subject.subjectId : null,
      trainerProfileId: subject.subjectType === 'TRAINER' ? subject.subjectId : null,
      userId: subject.userId,
      deviceId: device._id,
      branchId: subject.branchId,
      status: 'ACTIVE',
    },
    { upsert: true, new: true }
  );

  subject.doc.biometricUserId = candidateBioId;
  subject.doc.assignedDeviceId = device._id;
  subject.doc.biometricEnrollmentStatus = 'PENDING_VERIFICATION';
  subject.doc.biometricError = '';
  subject.doc.biometricLinkedAt = subject.doc.biometricLinkedAt || now;
  await subject.doc.save();

  await BiometricDeviceLog.create({
    deviceId: device._id,
    branchId: device.branchId,
    category: 'ADMIN_ACTION',
    status: 'INFO',
    action: isReEnrollment ? 'BIOMETRIC_REENROLLMENT_STARTED' : 'BIOMETRIC_ENROLLMENT_STARTED',
    message: `Admin started ${subject.subjectType} biometric ${isReEnrollment ? 're-enrollment' : 'enrollment'} for ${subject.name} (PIN ${candidateBioId}) on ${device.deviceName}.`,
    actorUserId: adminUser._id,
  });

  const biometricDeviceSyncService = require('./biometricDeviceSyncService');
  const syncRes = await biometricDeviceSyncService.syncEnrollmentDeviceUser({
    enrollment,
    device,
    subject: { _id: subject.subjectId, name: subject.name },
    adminUser,
    forceRetry: isReEnrollment,
  });

  return {
    initiated: true,
    idempotentReused: Boolean(syncRes?.idempotentReused),
    enrollment: syncRes?.enrollment || enrollment,
    syncJob: syncRes?.job || null,
    device,
  };
};

const cancelStaffBiometricEnrollment = async ({ enrollmentId = null, subjectType = null, subjectId = null } = {}, adminUser) => {
  assertAdminActor(adminUser);

  let enrollment = null;
  let subject = null;
  if (enrollmentId && mongoose.Types.ObjectId.isValid(enrollmentId)) {
    enrollment = await BiometricEnrollment.findById(enrollmentId);
  } else if (subjectType && subjectId) {
    subject = await resolveStaffSubject(subjectType, subjectId);
    enrollment = await BiometricEnrollment.findOne({
      [subject.subjectField]: subject.subjectId,
      branchId: subject.branchId,
    });
  }

  if (!enrollment) {
    const err = new Error('Biometric enrollment session not found.');
    err.statusCode = 404;
    throw err;
  }

  if (!['EMPLOYEE', 'TRAINER'].includes(enrollment.subjectType)) {
    const err = new Error('Only Employee or Trainer enrollments can be cancelled via this endpoint.');
    err.statusCode = 400;
    throw err;
  }

  biometricDeviceService.assertAdminBranchAccess(adminUser, enrollment.branchId);

  if (!subject) {
    const targetId = enrollment.subjectType === 'EMPLOYEE' ? enrollment.employeeId : enrollment.trainerProfileId;
    subject = await resolveStaffSubject(enrollment.subjectType, targetId);
  }

  if (!ACTIVE_STAFF_ENROLLMENT_STATUSES.includes(enrollment.status)) {
    const err = new Error('No active biometric enrollment session to cancel.');
    err.statusCode = 409;
    throw err;
  }

  const prevStatus = enrollment.status;
  const now = new Date();
  const hadPriorVerified = Boolean(subject.doc.biometricVerifiedAt || enrollment.enrolledAt);

  enrollment.status = hadPriorVerified ? 'ENROLLED' : 'CANCELLED';
  enrollment.failureReason = '';
  enrollment.history.push({
    action: 'BIOMETRIC_ENROLLMENT_CANCELLED',
    fromStatus: prevStatus,
    toStatus: enrollment.status,
    actorUserId: adminUser._id,
    timestamp: now,
    note: hadPriorVerified
      ? `Admin cancelled re-enrollment; restored previous verified enrollment for ${subject.name}.`
      : `Admin cancelled pending biometric enrollment for ${subject.name}.`,
  });
  await enrollment.save();

  if (hadPriorVerified) {
    subject.doc.biometricEnrollmentStatus = 'VERIFIED';
  } else {
    const prevPin = enrollment.biometricUserId || subject.doc.biometricUserId || '';
    const prevDeviceId = enrollment.assignedDeviceId || subject.doc.assignedDeviceId || null;
    subject.doc.biometricEnrollmentStatus = 'NOT_LINKED';
    subject.doc.biometricUserId = '';
    subject.doc.assignedDeviceId = null;
    await BiometricUserMapping.updateMany(
      { [subject.subjectField]: subject.subjectId, status: 'ACTIVE' },
      { $set: { status: 'INACTIVE' } }
    );
    if (prevPin && prevDeviceId) {
      const { syncStaffDeviceAccess } = require('./biometricAccessControlService');
      await syncStaffDeviceAccess({
        subjectType: subject.subjectType,
        subjectId: subject.subjectId,
        userId: subject.userId,
        name: subject.name,
        biometricUserId: prevPin,
        assignedDeviceId: prevDeviceId,
        branchId: enrollment.branchId,
        allowed: false,
        actorUserId: adminUser._id,
        reason: 'BIOMETRIC_CANCELLED',
        now,
      }).catch(() => {});
    }
  }
  await subject.doc.save();

  if (enrollment.assignedDeviceId) {
    await BiometricDeviceLog.create({
      deviceId: enrollment.assignedDeviceId,
      branchId: enrollment.branchId,
      category: 'ADMIN_ACTION',
      status: 'INFO',
      action: 'BIOMETRIC_ENROLLMENT_CANCELLED',
      message: `Admin cancelled ${subject.subjectType} biometric enrollment for ${subject.name}.`,
      actorUserId: adminUser._id,
    });
  }

  return { enrollment, restoredPrevious: hadPriorVerified };
};

const getStaffBiometricStatus = async ({ subjectType, subjectId }, actorUser = null) => {
  const subject = await resolveStaffSubject(subjectType, subjectId);
  if (actorUser && String(actorUser.role || '').toUpperCase() === 'ADMIN') {
    biometricDeviceService.assertAdminBranchAccess(actorUser, subject.branchId);
  }

  const enrollment = await BiometricEnrollment.findOne({
    [subject.subjectField]: subject.subjectId,
    branchId: subject.branchId,
  })
    .populate('assignedDeviceId', 'deviceName model serialNumber status lastSeenAt')
    .lean();

  return {
    subjectType: subject.subjectType,
    subjectId: subject.subjectId,
    subjectName: subject.name,
    biometricUserId: enrollment?.biometricUserId || subject.doc.biometricUserId || '',
    subjectStatus: subject.doc.biometricEnrollmentStatus || 'NOT_LINKED',
    enrolledAt: enrollment?.enrolledAt || subject.doc.biometricVerifiedAt || null,
    failureReason: enrollment?.failureReason || subject.doc.biometricError || '',
    enrollment: enrollment || null,
  };
};

const getStaffBiometricDossierLogs = async ({ subjectType, subjectId, userId = null }) => {
  const orFilters = [];
  if (subjectType === 'EMPLOYEE' && subjectId && mongoose.Types.ObjectId.isValid(subjectId)) {
    orFilters.push({ employeeId: subjectId });
  } else if (subjectType === 'TRAINER') {
    if (subjectId && mongoose.Types.ObjectId.isValid(subjectId)) {
      orFilters.push({ trainerProfileId: subjectId });
    }
    if (userId && mongoose.Types.ObjectId.isValid(userId)) {
      orFilters.push({ userId });
    }
  }
  if (orFilters.length === 0) return { enrollment: null, biometricLogs: [] };

  const enrollment = await BiometricEnrollment.findOne({ $or: orFilters })
    .sort({ updatedAt: -1 })
    .populate('assignedDeviceId', 'deviceName model serialNumber status lastSeenAt')
    .populate('history.actorUserId', 'name email')
    .lean();

  const biometricLogs = (enrollment?.history || [])
    .slice()
    .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0))
    .slice(0, 30)
    .map((h) => ({
      action: h.action,
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      note: h.note || '',
      actorName: h.actorUserId?.name || 'System',
      timestamp: h.timestamp,
    }));

  return { enrollment: enrollment || null, biometricLogs };
};

module.exports = {
  getEnrollmentOverview,
  listEnrollments,
  getEnrollmentDetails,
  getClientBiometricSummary,
  getClientBiometricLogs,
  generateNextBiometricUserId,
  allocateUniqueBiometricPin,
  assertNoBiometricIdConflict,
  completeManualEnrollment,
  confirmPhysicalFaceEnrollment,
  autoInitiateBiometricEnrollment,
  initiatePhysicalEnrollment,
  initiateRemoteEnrollment,
  approveEnrollment,
  rejectEnrollment,
  getClientBiometricStatus,
  recordClientConsent,
  withdrawClientConsent,
  submitMobileCapture,
  analyzeMigration,
  getMigrationPreview,
  bulkMapDiscoveredUsers,
  startStaffBiometricEnrollment,
  cancelStaffBiometricEnrollment,
  getStaffBiometricStatus,
  getStaffBiometricDossierLogs,
};
