const os = require('os');
const crypto = require('crypto');
const Membership = require('../models/Membership');
const Payment = require('../models/Payment');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const SchedulerLock = require('../models/SchedulerLock');
const Branch = require('../models/Branch');
const { syncClientProfileMembership } = require('../utils/membershipSync');
const { evaluateMembershipValidity, resolveTimezone } = require('./membershipValidityService');
const { runWithSystemTenantContext } = require('../utils/tenantContext');

const INSTANCE_ID = `${os.hostname()}-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
const EXPIRY_LOCK_KEY = 'MEMBERSHIP_EXPIRY_SWEEP';
let expiryTimer = null;
let isRunningSweep = false;

/**
 * Authoritative centralized membership eligibility check for a client profile.
 * Never assumes a payment record alone means active; verifies status, dates (IST),
 * branch scope, and account/payment state.
 */
const evaluateClientMembershipEligibility = async (profile, { branchId = null, now = new Date() } = {}) => {
  if (!profile) {
    return {
      eligible: false,
      accessDecision: 'DENIED',
      reason: 'CLIENT_NOT_FOUND',
      membershipStatus: 'NOT_FOUND',
      attendanceStatus: 'UNMAPPED_USER',
      activeMembership: null,
      latestMembership: null,
    };
  }

  if (branchId && profile.branchId && String(profile.branchId) !== String(branchId)) {
    return {
      eligible: false,
      accessDecision: 'DENIED',
      reason: 'BRANCH_MISMATCH',
      membershipStatus: 'NO_MEMBERSHIP',
      attendanceStatus: 'FLAGGED_NO_MEMBERSHIP',
      activeMembership: null,
      latestMembership: null,
    };
  }

  if (profile.status === 'SUSPENDED' || profile.status === 'INACTIVE') {
    return {
      eligible: false,
      accessDecision: 'DENIED',
      reason: 'MEMBERSHIP_SUSPENDED',
      membershipStatus: 'SUSPENDED',
      attendanceStatus: 'FLAGGED_SUSPENDED',
      activeMembership: null,
      latestMembership: null,
    };
  }

  if (profile.userId) {
    const user = await User.findById(profile.userId).select('status').lean();
    if (user && (user.status === 'SUSPENDED' || user.status === 'INACTIVE')) {
      return {
        eligible: false,
        accessDecision: 'DENIED',
        reason: 'MEMBERSHIP_SUSPENDED',
        membershipStatus: 'SUSPENDED',
        attendanceStatus: 'FLAGGED_SUSPENDED',
        activeMembership: null,
        latestMembership: null,
      };
    }
  }

  const identityQuery = profile.userId
    ? { $or: [{ userId: profile.userId }, { clientProfileId: profile._id }] }
    : { clientProfileId: profile._id };

  const memberships = await Membership.find(identityQuery).sort({ expiryDate: -1, createdAt: -1 }).lean();
  if (!memberships || memberships.length === 0) {
    return {
      eligible: false,
      accessDecision: 'DENIED',
      reason: 'NO_MEMBERSHIP',
      membershipStatus: 'NO_MEMBERSHIP',
      attendanceStatus: 'FLAGGED_NO_MEMBERSHIP',
      activeMembership: null,
      latestMembership: null,
    };
  }

  let tz = 'Asia/Kolkata';
  const targetBranchId = branchId || profile.branchId;
  if (targetBranchId) {
    const branchDoc = await Branch.findById(targetBranchId).select('timezone').lean();
    tz = resolveTimezone(branchDoc);
  }

  // Batch-load plans for candidate memberships to check biometricAccessEligible
  const MembershipPlan = require('../models/MembershipPlan');
  const planIds = [...new Set(memberships.map((m) => m.planId).filter(Boolean).map(String))];
  const planDocs = planIds.length > 0
    ? await MembershipPlan.find({ _id: { $in: planIds } }).select('biometricAccessEligible').lean()
    : [];
  const planBioMap = new Map(planDocs.map((p) => [String(p._id), p.biometricAccessEligible !== false]));

  // Find an active, within-period membership whose linked payment (if any) is not failed/refunded
  let firstIneligiblePlanMatch = null;
  for (const m of memberships) {
    const validity = evaluateMembershipValidity(m, { timezone: tz, now });
    if (!validity.isValidToday) continue;

    if (m.paymentId) {
      const payment = await Payment.findById(m.paymentId).select('status').lean();
      if (payment && ['FAILED', 'REFUNDED', 'CANCELLED'].includes(payment.status)) {
        continue;
      }
    }

    const planBiometricOk = m.planId && planBioMap.has(String(m.planId)) ? planBioMap.get(String(m.planId)) : true;
    if (!planBiometricOk) {
      if (!firstIneligiblePlanMatch) firstIneligiblePlanMatch = { m, validity };
      continue;
    }

    return {
      eligible: true,
      biometricEligible: true,
      biometricDenialReason: '',
      accessDecision: 'ALLOWED',
      reason: 'ACTIVE',
      membershipStatus: 'ACTIVE',
      effectiveStatus: validity.effectiveStatus,
      validity,
      attendanceStatus: 'SUCCESS',
      activeMembership: m,
      latestMembership: memberships[0],
    };
  }

  if (firstIneligiblePlanMatch) {
    return {
      eligible: true,
      biometricEligible: false,
      biometricDenialReason: 'PLAN_BIOMETRIC_INELIGIBLE',
      accessDecision: 'DENIED',
      reason: 'PLAN_BIOMETRIC_INELIGIBLE',
      membershipStatus: 'ACTIVE',
      effectiveStatus: firstIneligiblePlanMatch.validity.effectiveStatus,
      validity: firstIneligiblePlanMatch.validity,
      attendanceStatus: 'SUCCESS',
      activeMembership: firstIneligiblePlanMatch.m,
      latestMembership: memberships[0],
    };
  }

  const latest = memberships[0];
  const latestValidity = evaluateMembershipValidity(latest, { timezone: tz, now });

  if (latest.status === 'PENDING_PAYMENT' || latest.status === 'PENDING') {
    return {
      eligible: false,
      accessDecision: 'DENIED',
      reason: 'PAYMENT_PENDING',
      membershipStatus: 'NO_MEMBERSHIP',
      attendanceStatus: 'FLAGGED_NO_MEMBERSHIP',
      activeMembership: null,
      latestMembership: latest,
    };
  }

  if (latestValidity.effectiveStatus === 'EXPIRED') {
    return {
      eligible: false,
      accessDecision: 'DENIED',
      reason: 'MEMBERSHIP_EXPIRED',
      membershipStatus: 'EXPIRED',
      attendanceStatus: 'FLAGGED_EXPIRED',
      activeMembership: null,
      latestMembership: latest,
    };
  }

  if (latestValidity.effectiveStatus === 'FROZEN') {
    return {
      eligible: false,
      accessDecision: 'DENIED',
      reason: 'MEMBERSHIP_SUSPENDED',
      membershipStatus: 'FROZEN',
      attendanceStatus: 'FLAGGED_FROZEN',
      activeMembership: null,
      latestMembership: latest,
    };
  }

  if (latestValidity.effectiveStatus === 'CANCELLED') {
    return {
      eligible: false,
      accessDecision: 'DENIED',
      reason: 'MEMBERSHIP_CANCELLED',
      membershipStatus: 'CANCELLED',
      attendanceStatus: 'FLAGGED_CANCELLED',
      activeMembership: null,
      latestMembership: latest,
    };
  }

  return {
    eligible: false,
    accessDecision: 'DENIED',
    reason: 'NO_MEMBERSHIP',
    membershipStatus: 'NO_MEMBERSHIP',
    attendanceStatus: 'FLAGGED_NO_MEMBERSHIP',
    activeMembership: null,
    latestMembership: latest,
  };
};

/**
 * Combines membership eligibility with biometric enrollment & consent validity.
 */
const evaluateFacilityAccessEligibility = async (profile, { branchId = null, now = new Date() } = {}) => {
  const membershipEval = await evaluateClientMembershipEligibility(profile, { branchId, now });
  if (!profile) return membershipEval;

  const targetBranchId = branchId || profile.branchId;
  const enrollment = await BiometricEnrollment.findOne({
    clientProfileId: profile._id,
    ...(targetBranchId ? { branchId: targetBranchId } : {}),
  }).lean();

  if (!enrollment || enrollment.consentStatus === 'WITHDRAWN' || enrollment.status === 'REVOKED') {
    return {
      ...membershipEval,
      eligible: false,
      accessDecision: 'DENIED',
      reason: !enrollment ? 'BIOMETRIC_NOT_ENROLLED' : 'CONSENT_REQUIRED',
      enrollment: enrollment || null,
    };
  }

  return {
    ...membershipEval,
    enrollment,
  };
};

/**
 * Synchronize BiometricEnrollment accessState without deleting face templates or device PINs.
 * Idempotent: only appends history when accessState or accessDenialReason changes.
 */
const syncBiometricAccessForClient = async (profile, { actorUserId = null, now = new Date() } = {}) => {
  if (!profile?._id) return null;

  const evalResult = await evaluateClientMembershipEligibility(profile, {
    branchId: profile.branchId,
    now,
  });

  // If membership is now active and enrollment/mapping exists, ensure mapping remains ACTIVE
  if (evalResult.eligible && evalResult.biometricEligible !== false) {
    const enrollments = await BiometricEnrollment.find({ clientProfileId: profile._id }).lean();
    await BiometricUserMapping.updateMany(
      { clientProfileId: profile._id, subjectType: 'CLIENT', status: 'INACTIVE' },
      { $set: { status: 'ACTIVE' } }
    );

    for (const enrollment of enrollments) {
      if (
        enrollment.status === 'ENROLLED' &&
        enrollment.consentStatus === 'GRANTED' &&
        enrollment.assignedDeviceId &&
        enrollment.biometricUserId
      ) {
        const cleanPin = String(enrollment.biometricUserId).trim();
        const existingPin = await BiometricUserMapping.findOne({
          deviceId: enrollment.assignedDeviceId,
          biometricUserId: cleanPin,
        }).lean();

        if (!existingPin) {
          await BiometricUserMapping.create({
            deviceId: enrollment.assignedDeviceId,
            branchId: enrollment.branchId,
            subjectType: 'CLIENT',
            clientProfileId: profile._id,
            userId: profile.userId || null,
            biometricUserId: cleanPin,
            source: 'AUTO_ENROLLMENT',
            status: 'ACTIVE',
          }).catch(() => {});
        }
      }
    }
  }

  const { syncDeviceUserAccess } = require('./biometricAccessControlService');
  const syncRes = await syncDeviceUserAccess(profile, {
    actorUserId,
    now,
    eligibilityResult: evalResult,
  });

  return {
    accessState: syncRes.desiredAccessState || ((evalResult.eligible && evalResult.biometricEligible !== false) ? 'ALLOWED' : 'DENIED'),
    accessDenialReason:
      syncRes.accessDenialReason ??
      (evalResult.eligible && evalResult.biometricEligible !== false
        ? ''
        : evalResult.biometricDenialReason || evalResult.reason),
    eligibility: evalResult,
    updatedEnrollments: syncRes.results?.length || 0,
    queuedCommands: syncRes.queuedCommands || [],
  };
};

/**
 * Scheduled/on-demand membership expiry sweep.
 * Marks past-due ACTIVE memberships as EXPIRED, syncs ClientProfile, and updates BiometricEnrollment.accessState
 * without deleting device users or face templates.
 */
const runMembershipExpirySweep = async ({ now = new Date() } = {}) => {
  if (isRunningSweep) return { skipped: true, reason: 'IN_PROCESS_LOCK' };
  isRunningSweep = true;

  let lockAcquired = false;
  let fencingToken = null;
  const summary = { expiredCount: 0, clientsSynced: 0, errors: [] };

  try {
    const lock = await SchedulerLock.acquireLock(EXPIRY_LOCK_KEY, INSTANCE_ID, 60000);
    if (!lock) {
      return { skipped: true, reason: 'DISTRIBUTED_LOCK_HELD' };
    }
    lockAcquired = true;
    fencingToken = lock.fencingToken;

    const candidateDocs = await Membership.find({
      status: 'ACTIVE',
      expiryDate: { $lt: now },
    }).lean();

    const branchIds = [...new Set(candidateDocs.map((d) => String(d.branchId || '')).filter(Boolean))];
    const branches = branchIds.length
      ? await Branch.find({ _id: { $in: branchIds } }).select('timezone').lean()
      : [];
    const branchTzMap = new Map(branches.map((b) => [String(b._id), resolveTimezone(b)]));

    const expiredDocs = candidateDocs.filter((m) => {
      const tz = branchTzMap.get(String(m.branchId || '')) || 'Asia/Kolkata';
      return evaluateMembershipValidity(m, { timezone: tz, now }).effectiveStatus === 'EXPIRED';
    });

    if (expiredDocs.length > 0) {
      const ids = expiredDocs.map((d) => d._id);
      const upd = await Membership.updateMany(
        { _id: { $in: ids }, status: 'ACTIVE' },
        { $set: { status: 'EXPIRED' } }
      );
      summary.expiredCount = upd.modifiedCount || 0;

      const seenProfiles = new Set();
      for (const m of expiredDocs) {
        const key = String(m.clientProfileId || m.userId || '');
        if (!key || seenProfiles.has(key)) continue;
        seenProfiles.add(key);

        try {
          const runSync = async () => {
            const synced = await syncClientProfileMembership({
              userId: m.userId,
              clientProfileId: m.clientProfileId,
            });
            if (synced?.profile) {
              await syncBiometricAccessForClient(synced.profile, { now });
              summary.clientsSynced += 1;
            }
          };
          if (m.tenantId) {
            await runWithSystemTenantContext(m.tenantId, 'membership-expiry-sweep', runSync);
          } else {
            await runSync();
          }
        } catch (err) {
          summary.errors.push(err.message);
        }
      }
    }

    // Future-dated membership activation sweep: restore DENIED enrollments whose membership startDate has arrived
    try {
      const deniedEnrollments = await BiometricEnrollment.find({
        subjectType: 'CLIENT',
        status: { $in: ['ENROLLED', 'DEVICE_USER_READY'] },
        accessState: 'DENIED',
      })
        .select('clientProfileId branchId tenantId')
        .limit(200)
        .lean();

      const seenDeniedProfiles = new Set();
      for (const den of deniedEnrollments) {
        if (!den.clientProfileId) continue;
        const pKey = String(den.clientProfileId);
        if (seenDeniedProfiles.has(pKey)) continue;
        seenDeniedProfiles.add(pKey);

        const runActivation = async () => {
          const prof = await ClientProfile.findById(den.clientProfileId).lean();
          if (!prof) return;
          const elig = await evaluateClientMembershipEligibility(prof, {
            branchId: den.branchId || prof.branchId,
            now,
          });
          if (elig.eligible && elig.biometricEligible !== false) {
            await syncClientProfileMembership({
              userId: prof.userId,
              clientProfileId: prof._id,
            }).catch(() => {});
            await syncBiometricAccessForClient(prof, { now });
            summary.activatedFutureCount = (summary.activatedFutureCount || 0) + 1;
          }
        };

        if (den.tenantId) {
          await runWithSystemTenantContext(den.tenantId, 'membership-future-activation', runActivation);
        } else {
          await runActivation();
        }
      }
    } catch (actErr) {
      summary.errors.push(`Future activation: ${actErr.message}`);
    }

    try {
      const { reconcileAllDeviceAccess } = require('./biometricAccessControlService');
      const rec = await reconcileAllDeviceAccess({ batchLimit: 50, now });
      summary.reconciledDevices = rec.devicesChecked || 0;
      summary.reconciledQueued = rec.totalQueued || 0;
    } catch (recErr) {
      summary.errors.push(`Access reconcile: ${recErr.message}`);
    }

    return summary;
  } finally {
    isRunningSweep = false;
    if (lockAcquired) {
      await SchedulerLock.releaseLock(EXPIRY_LOCK_KEY, INSTANCE_ID, fencingToken, {
        lastError: summary.errors.join('; '),
      }).catch(() => {});
    }
  }
};

const startMembershipExpiryScheduler = () => {
  if (expiryTimer) return expiryTimer;
  const intervalMs = 5 * 60 * 1000;
  expiryTimer = setInterval(() => {
    const { trackSchedulerRun } = require('./schedulerHeartbeatService');
    trackSchedulerRun('membershipExpiryScheduler', () => runMembershipExpirySweep()).catch((err) => {
      console.error('Membership expiry sweep error:', err.message);
    });
  }, intervalMs);
  if (typeof expiryTimer.unref === 'function') expiryTimer.unref();

  // Run an initial sweep shortly after startup
  const bootTimer = setTimeout(() => {
    const { trackSchedulerRun } = require('./schedulerHeartbeatService');
    trackSchedulerRun('membershipExpiryScheduler', () => runMembershipExpirySweep()).catch(() => {});
  }, 10000);
  if (typeof bootTimer.unref === 'function') bootTimer.unref();

  return expiryTimer;
};

const stopMembershipExpiryScheduler = () => {
  if (expiryTimer) {
    clearInterval(expiryTimer);
    expiryTimer = null;
  }
};

module.exports = {
  evaluateClientMembershipEligibility,
  evaluateFacilityAccessEligibility,
  syncBiometricAccessForClient,
  runMembershipExpirySweep,
  startMembershipExpiryScheduler,
  stopMembershipExpiryScheduler,
};
