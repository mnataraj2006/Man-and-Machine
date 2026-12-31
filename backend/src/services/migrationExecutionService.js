const crypto = require('node:crypto');
const mongoose = require('mongoose');
const ClientProfile = require('../models/ClientProfile');
const Membership = require('../models/Membership');
const MembershipPlan = require('../models/MembershipPlan');
const Payment = require('../models/Payment');
const Attendance = require('../models/Attendance');
const Employee = require('../models/Employee');
const TrainerProfile = require('../models/TrainerProfile');
const User = require('../models/User');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const IdentityReservation = require('../models/IdentityReservation');
const OutboxEvent = require('../models/OutboxEvent');
const MigrationSession = require('../models/MigrationSession');
const MigrationStagingRecord = require('../models/MigrationStagingRecord');
const memberIdService = require('./memberIdService');
const { evaluateImportedMembershipStatus } = require('./migrationReconciliationService');
const biometricCompatibilityService = require('./biometricCompatibilityService');
const { syncEnrollmentDeviceUser, admsRemoteAdapter } = require('./biometricDeviceSyncService');
const { processOutboxBatch } = require('./outboxService');
const { runWithSystemTenantContext } = require('../utils/tenantContext');
const socketService = require('./socketService');
const dashboardCache = require('../utils/dashboardCache');

const activeOutboxDrains = new Set();

const scheduleMigrationBiometricOutboxDispatch = ({ tenantId, expectedCount = 0 }) => {
  if (!tenantId || expectedCount <= 0) return;
  const tenantKey = String(tenantId);
  try {
    const { getQueueConfig } = require('../jobs/queueRedis');
    const cfg = getQueueConfig();
    if (cfg.mode === 'bullmq' && cfg.queueRedisEnabled) {
      const { QUEUE_NAMES, submitJob } = require('../jobs/queueRegistry');
      submitJob(
        QUEUE_NAMES.OUTBOX_EVENTS,
        'process-outbox-batch',
        { schemaVersion: 1, tenantId: tenantKey, limit: Math.min(200, Math.max(20, expectedCount)) },
        { jobId: `mig-bio-dispatch-${tenantKey}-${Date.now()}` }
      ).catch(() => {});
      return;
    }
  } catch {
    // Fallback to in-process async drain below
  }

  if (activeOutboxDrains.has(tenantKey)) return;
  activeOutboxDrains.add(tenantKey);

  setImmediate(() => {
    const drain = async () => {
      const batchLimit = 50;
      const maxLoops = Math.min(40, Math.ceil(expectedCount / batchLimit) + 2);
      for (let i = 0; i < maxLoops; i += 1) {
        const res = await processOutboxBatch({
          limit: batchLimit,
          eventType: 'MIGRATION_BIOMETRIC_PROVISION',
        });
        if (!res || res.claimed === 0) break;
      }
    };
    runWithSystemTenantContext(tenantId, 'migration-biometric-outbox', drain)
      .catch((err) => {
        console.error('Migration biometric outbox dispatch error:', err?.message || err);
      })
      .finally(() => {
        activeOutboxDrains.delete(tenantKey);
      });
  });
};

const VALID_TRANSITIONS = Object.freeze({
  DRAFT: ['UPLOADING', 'DISCOVERING', 'MAPPING', 'VALIDATING', 'REVIEW_REQUIRED', 'READY', 'CANCELLED'],
  UPLOADING: ['MAPPING', 'VALIDATING', 'FAILED', 'CANCELLED'],
  DISCOVERING: ['MAPPING', 'VALIDATING', 'FAILED', 'CANCELLED'],
  MAPPING: ['VALIDATING', 'REVIEW_REQUIRED', 'READY', 'CANCELLED'],
  VALIDATING: ['REVIEW_REQUIRED', 'READY', 'FAILED', 'CANCELLED'],
  REVIEW_REQUIRED: ['READY', 'VALIDATING', 'CANCELLED'],
  READY: ['APPROVED', 'REVIEW_REQUIRED', 'MAPPING', 'CANCELLED'],
  APPROVED: ['RUNNING', 'READY', 'CANCELLED'],
  RUNNING: ['PAUSED', 'COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED'],
  PAUSED: ['RUNNING', 'CANCELLED'],
  PARTIALLY_COMPLETED: ['RUNNING', 'ROLLBACK_IN_PROGRESS', 'COMPLETED'],
  COMPLETED: ['ROLLBACK_IN_PROGRESS'],
  FAILED: ['READY', 'RUNNING', 'ROLLBACK_IN_PROGRESS', 'CANCELLED'],
  CANCELLED: ['DRAFT'],
  ROLLBACK_IN_PROGRESS: ['ROLLED_BACK', 'FAILED'],
  ROLLED_BACK: [],
});

const LEASE_DURATION_MS = 90000;

const computeApprovalConfigHash = (session) =>
  crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        config: session.config || {},
        columnMappings: session.columnMappings || {},
        destinationFingerprint: session.destinationFingerprint || '',
        previewGeneratedAt: session.previewSummary?.generatedAt || '',
      })
    )
    .digest('hex')
    .slice(0, 24);

const acquireExecutionLease = async ({ sessionId, tenantId, ownerId }) => {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + LEASE_DURATION_MS);
  const leased = await MigrationSession.findOneAndUpdate(
    {
      _id: sessionId,
      tenantId,
      status: { $in: ['APPROVED', 'PAUSED', 'PARTIALLY_COMPLETED', 'FAILED', 'RUNNING'] },
      $or: [
        { 'executionLease.ownerId': null },
        { 'executionLease.ownerId': { $exists: false } },
        { 'executionLease.expiresAt': { $lt: now } },
      ],
    },
    {
      $inc: { 'executionLease.fencingToken': 1 },
      $set: {
        'executionLease.ownerId': ownerId,
        'executionLease.acquiredAt': now,
        'executionLease.heartbeatAt': now,
        'executionLease.expiresAt': expiresAt,
      },
    },
    { returnDocument: 'after' }
  );
  return leased;
};

const releaseExecutionLease = async ({ sessionId, tenantId, ownerId, fencingToken }) => {
  return MigrationSession.updateOne(
    {
      _id: sessionId,
      tenantId,
      'executionLease.ownerId': ownerId,
      'executionLease.fencingToken': fencingToken,
    },
    {
      $set: {
        'executionLease.ownerId': null,
        'executionLease.expiresAt': null,
      },
    }
  );
};

const assertValidTransition = (fromStatus, toStatus) => {
  if (fromStatus === toStatus) return;
  const allowed = VALID_TRANSITIONS[fromStatus] || [];
  if (!allowed.includes(toStatus)) {
    const err = new Error(`Invalid migration state transition from ${fromStatus} to ${toStatus}.`);
    err.statusCode = 409;
    throw err;
  }
};

const computeDestinationFingerprint = async (tenantId) => {
  const [clientCount, membershipCount, paymentCount] = await Promise.all([
    ClientProfile.countDocuments({ tenantId }),
    Membership.countDocuments({ tenantId }),
    Payment.countDocuments({ tenantId }),
  ]);
  return crypto
    .createHash('sha256')
    .update(`${tenantId}:${clientCount}:${membershipCount}:${paymentCount}`)
    .digest('hex')
    .slice(0, 16);
};

const toNonNegNumberOrNull = (val) => {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : null;
};

const buildMigratedMembershipFinancials = (d = {}, plan = null, { defaultPaidToAmount = false } = {}) => {
  const rawAmount = toNonNegNumberOrNull(d.finalAmount ?? d.amount);
  const rawDisc = toNonNegNumberOrNull(d.discountAmount) ?? 0;
  const rawPaid = toNonNegNumberOrNull(d.paidAmount);
  const rawOut = toNonNegNumberOrNull(d.outstandingAmount);
  const explicitFree = d.isFree === true || plan?.isFree === true;

  if (explicitFree && (rawAmount === null || rawAmount === 0)) {
    return {
      isFree: true,
      feeNotRecorded: false,
      feeStatus: 'FREE',
      basePrice: 0,
      discountAmount: 0,
      finalAmount: 0,
      amount: 0,
      paidAmount: 0,
      outstandingAmount: 0,
      paymentStatus: 'FREE',
    };
  }

  if (rawAmount !== null && rawAmount > 0) {
    const finalAmt = Math.max(0, rawAmount - rawDisc);
    const feeStatus = finalAmt === 0 ? 'DISCOUNTED_ZERO' : 'RECORDED';
    const paidAmt = rawPaid !== null ? rawPaid : defaultPaidToAmount && rawOut === null ? finalAmt : 0;
    const outAmt = rawOut !== null ? rawOut : Math.max(0, finalAmt - paidAmt);
    const paymentStatus =
      feeStatus === 'DISCOUNTED_ZERO' || outAmt <= 0
        ? 'PAID'
        : paidAmt > 0
          ? 'PARTIALLY_PAID'
          : 'UNPAID';

    return {
      isFree: false,
      feeNotRecorded: false,
      feeStatus,
      basePrice: rawAmount,
      discountAmount: rawDisc,
      finalAmount: finalAmt,
      amount: finalAmt,
      paidAmount: paidAmt,
      outstandingAmount: outAmt,
      paymentStatus,
    };
  }

  return {
    isFree: false,
    feeNotRecorded: true,
    feeStatus: 'NOT_RECORDED',
    basePrice: null,
    discountAmount: 0,
    finalAmount: null,
    amount: null,
    paidAmount: rawPaid ?? 0,
    outstandingAmount: null,
    paymentStatus: 'NOT_RECORDED',
  };
};

const emitMigrationProgress = (tenantId, sessionId, payload) => {
  try {
    const io = socketService.getIO();
    if (io) {
      io.to(`tenant:${String(tenantId)}`).emit('migration:progress', {
        sessionId: String(sessionId),
        ...payload,
      });
    }
  } catch {
    // Non-fatal in standalone worker or test environment
  }
};

const classifyStagingFailure = ({ errorMessage = '', validationErrors = [], matchStatus = '', matchEvidence = [], record = null, sessionRecentErrors = [] } = {}) => {
  let reason = String(errorMessage || '').trim();
  if (!reason && Array.isArray(validationErrors) && validationErrors.length > 0) {
    reason = validationErrors.filter(Boolean).join('; ');
  }
  if (!reason && Array.isArray(matchEvidence) && matchEvidence.length > 0 && ['EXISTING_CONFLICT', 'PIN_CONFLICT', 'DEVICE_CONFLICT', 'MANUAL_REVIEW'].includes(matchStatus)) {
    reason = matchEvidence.filter(Boolean).join('; ');
  }
  if (!reason && record && Array.isArray(sessionRecentErrors) && sessionRecentErrors.length > 0) {
    const rowPrefix = `Row ${Number(record.rowIndex || 0) + 1} (`;
    const matched = sessionRecentErrors.find((e) => typeof e === 'string' && e.startsWith(rowPrefix));
    if (matched) reason = matched;
  }
  if (!reason) {
    reason = 'Original failure reason was not recorded.';
  }

  const lower = reason.toLowerCase();
  let affectedField = 'record';
  let suggestedResolution = 'Review the record details, correct invalid fields, and retry import.';
  let retryEligible = true;

  if (lower.includes('member id') || lower.includes('clientid') || lower.includes('legacymemberid')) {
    affectedField = 'legacyMemberId';
    suggestedResolution = 'Update the Member ID to a unique value or link to the existing member record.';
  } else if (lower.includes('biometric pin') || lower.includes('pin ')) {
    affectedField = 'biometricPin';
    suggestedResolution = 'Assign a unique numeric biometric PIN or resolve the PIN conflict.';
  } else if (lower.includes('phone')) {
    affectedField = 'phone';
    suggestedResolution = 'Enter a valid 10-digit phone number or link to the existing profile.';
  } else if (lower.includes('email')) {
    affectedField = 'email';
    suggestedResolution = 'Enter a valid unique email address.';
  } else if (lower.includes('date of birth') || lower.includes('dob')) {
    affectedField = 'dateOfBirth';
    suggestedResolution = 'Provide a valid date in YYYY-MM-DD or DD/MM/YYYY format.';
  } else if (lower.includes('start date') || lower.includes('startdate')) {
    affectedField = 'startDate';
    suggestedResolution = 'Provide a valid membership start date.';
  } else if (lower.includes('expiry') || lower.includes('end date')) {
    affectedField = 'expiryDate';
    suggestedResolution = 'Provide a valid membership expiry date after the start date.';
  } else if (lower.includes('date')) {
    affectedField = 'joiningDate';
    suggestedResolution = 'Provide a valid date in YYYY-MM-DD or DD/MM/YYYY format.';
  } else if (lower.includes('branch')) {
    affectedField = 'branchName';
    suggestedResolution = 'Assign a valid active branch or map the branch name.';
  } else if (lower.includes('plan')) {
    affectedField = 'planName';
    suggestedResolution = 'Map or enter a valid membership plan name.';
  } else if (lower.includes('member not found') || lower.includes('reference')) {
    affectedField = 'memberRef';
    suggestedResolution = 'Ensure the referenced member exists or update the Member Reference ID.';
  } else if (lower.includes('department')) {
    affectedField = 'department';
    suggestedResolution = 'Provide or map a valid department.';
  } else if (lower.includes('designation')) {
    affectedField = 'designation';
    suggestedResolution = 'Provide or map a valid designation.';
  } else if (lower.includes('name')) {
    affectedField = 'fullName';
    suggestedResolution = 'Provide a non-empty full name.';
  } else if (lower.includes('duplicate')) {
    affectedField = 'duplicate';
    suggestedResolution = 'Skip duplicate row or update the identifying ID/phone before retrying.';
  } else if (reason === 'Original failure reason was not recorded.') {
    suggestedResolution = 'Review the row data below, verify required fields (name, phone, ID, dates), and retry.';
  }

  return {
    failureReason: reason,
    affectedField,
    suggestedResolution,
    retryEligible,
  };
};

/**
 * Generates a complete dry-run preview without modifying live operational collections.
 */
const generateMigrationPreview = async ({ sessionId, tenantId, actorUserId = null }) => {
  const session = await MigrationSession.findOne({ _id: sessionId, tenantId });
  if (!session) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }

  const records = await MigrationStagingRecord.find({ sessionId: session._id, tenantId }).lean();

  const summary = {
    sourcePlatform: session.sourcePlatform || session.config?.sourcePlatform || 'GENERIC_SPREADSHEET',
    fileCount: (session.sources || []).length,
    byCategory: {},
    totalRecords: records.length,
    validRecords: 0,
    invalidRecords: 0,
    duplicateRecords: 0,
    newMembers: 0,
    existingMembers: 0,
    matchedBiometric: 0,
    unmatchedBiometric: 0,
    idConflicts: 0,
    biometricConflicts: 0,
    deletedMembers: 0,
    existingDeviceUsers: 0,
    recordsRequiringReview: 0,
    recordsToSkip: 0,
    membershipsToImport: 0,
    paymentsToImport: 0,
    attendanceToImport: 0,
    staffToImport: 0,
    financialTotals: {
      sourcePaymentTotal: 0,
      sourceRefundTotal: 0,
      sourceOutstandingTotal: 0,
      expectedDestinationTotal: 0,
      discrepancy: 0,
    },
    generatedAt: new Date().toISOString(),
  };

  for (const r of records) {
    const catKey = r.category || 'MEMBERS';
    summary.byCategory[catKey] = (summary.byCategory[catKey] || 0) + 1;
    if (r.validationStatus === 'INVALID') {
      summary.invalidRecords += 1;
      continue;
    }
    if (r.validationStatus === 'DUPLICATE') {
      summary.duplicateRecords += 1;
      continue;
    }
    summary.validRecords += 1;

    if (r.resolutionAction === 'SKIP') {
      summary.recordsToSkip += 1;
      if (r.category === 'MEMBERS') {
        if (r.matchStatus === 'ARCHIVED_MATCH') {
          summary.deletedMembers += 1;
        } else if (['VERIFIED_MATCH', 'SUGGESTED_MATCH'].includes(r.matchStatus) || r.matchedClientProfileId) {
          summary.existingMembers += 1;
        }
      }
      continue;
    }

    if (
      [
        'EXISTING_CONFLICT',
        'PIN_CONFLICT',
        'DEVICE_CONFLICT',
        'DEVICE_PIN_INCOMPATIBLE',
        'DEVICE_PIN_ALREADY_EXISTS',
        'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
        'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
        'STALE_DEVICE_ASSOCIATION',
        'SUGGESTED_MATCH',
        'ARCHIVED_MATCH',
        'MANUAL_REVIEW',
      ].includes(r.matchStatus) &&
      r.resolutionAction === 'PENDING'
    ) {
      summary.recordsRequiringReview += 1;
      if (
        [
          'PIN_CONFLICT',
          'DEVICE_CONFLICT',
          'DEVICE_PIN_INCOMPATIBLE',
          'DEVICE_PIN_ALREADY_EXISTS',
          'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
          'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
          'STALE_DEVICE_ASSOCIATION',
        ].includes(r.matchStatus)
      ) {
        summary.idConflicts += 1;
        summary.biometricConflicts += 1;
      } else if (['EXISTING_CONFLICT', 'MANUAL_REVIEW'].includes(r.matchStatus)) {
        summary.idConflicts += 1;
      }
    }

    if (r.category === 'MEMBERS') {
      if (r.matchStatus === 'ARCHIVED_MATCH') summary.deletedMembers += 1;
      else if (r.matchStatus === 'UNMATCHED_BIOMETRIC') {
        summary.newMembers += 1;
        summary.existingDeviceUsers += 1;
      } else if (r.matchStatus === 'NEW_MEMBER' || r.resolutionAction === 'CREATE_NEW') summary.newMembers += 1;
      else if (r.matchedClientProfileId) summary.existingMembers += 1;
      if (r.normalizedData?.biometricPin) summary.matchedBiometric += 1;
      else summary.unmatchedBiometric += 1;
      if (
        (r.normalizedData?.planName || r.normalizedData?.expiryDate) &&
        (r.normalizedData?.startDate || r.normalizedData?.joiningDate || r.normalizedData?.expiryDate)
      ) {
        summary.membershipsToImport += 1;
      }
    } else if (r.category === 'BIOMETRIC_MAPPINGS') {
      if (r.matchedClientProfileId) summary.matchedBiometric += 1;
      else summary.unmatchedBiometric += 1;
    } else if (r.category === 'MEMBERSHIPS') {
      summary.membershipsToImport += 1;
      const outAmt = Number(r.normalizedData?.outstandingAmount || 0);
      if (Number.isFinite(outAmt)) summary.financialTotals.sourceOutstandingTotal += outAmt;
    } else if (r.category === 'PAYMENTS') {
      summary.paymentsToImport += 1;
      const amt = Number(r.normalizedData?.amount || 0);
      const refAmt = Number(r.normalizedData?.refundedAmount || 0);
      const outAmt = Number(r.normalizedData?.outstandingAmount || 0);
      if (Number.isFinite(amt)) summary.financialTotals.sourcePaymentTotal += amt;
      if (Number.isFinite(refAmt)) summary.financialTotals.sourceRefundTotal += refAmt;
      if (Number.isFinite(outAmt)) summary.financialTotals.sourceOutstandingTotal += outAmt;
    } else if (r.category === 'ATTENDANCE') {
      summary.attendanceToImport += 1;
    } else if (['TRAINERS', 'EMPLOYEES'].includes(r.category)) {
      summary.staffToImport += 1;
      if (r.category === 'EMPLOYEES') {
        if (r.matchedEmployeeId) summary.existingMembers += 1;
        else summary.newMembers += 1;
        if (r.normalizedData?.biometricPin) summary.matchedBiometric += 1;
        else summary.unmatchedBiometric += 1;
      }
    }
  }

  summary.financialTotals.sourcePaymentTotal = Math.round(summary.financialTotals.sourcePaymentTotal * 100) / 100;
  summary.financialTotals.sourceRefundTotal = Math.round(summary.financialTotals.sourceRefundTotal * 100) / 100;
  summary.financialTotals.sourceOutstandingTotal = Math.round(summary.financialTotals.sourceOutstandingTotal * 100) / 100;
  summary.financialTotals.expectedDestinationTotal =
    Math.round((summary.financialTotals.sourcePaymentTotal - summary.financialTotals.sourceRefundTotal) * 100) / 100;

  const destFingerprint = await computeDestinationFingerprint(tenantId);
  const nextStatus = summary.recordsRequiringReview > 0 ? 'REVIEW_REQUIRED' : 'READY';
  assertValidTransition(session.status, nextStatus);

  session.previewSummary = summary;
  session.destinationFingerprint = destFingerprint;
  session.status = nextStatus;
  session.auditLogs.push({
    action: 'PREVIEW_GENERATED',
    actorUserId,
    timestamp: new Date(),
    details: { nextStatus, totalRecords: summary.totalRecords, conflicts: summary.recordsRequiringReview },
  });
  await session.save();

  return { session, previewSummary: summary, destinationFingerprint: destFingerprint };
};

const approveMigrationSession = async ({ sessionId, tenantId, actorUserId, note = '' }) => {
  const session = await MigrationSession.findOne({ _id: sessionId, tenantId });
  if (!session) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }

  if (session.status === 'REVIEW_REQUIRED') {
    const unresolved = await MigrationStagingRecord.countDocuments({
      sessionId: session._id,
      tenantId,
      validationStatus: 'VALID',
      matchStatus: {
        $in: [
          'EXISTING_CONFLICT',
          'PIN_CONFLICT',
          'DEVICE_CONFLICT',
          'DEVICE_PIN_INCOMPATIBLE',
          'DEVICE_PIN_ALREADY_EXISTS',
          'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
          'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
          'STALE_DEVICE_ASSOCIATION',
          'SHARED_CONTACT_MATCH',
          'PLAN_CONFLICT',
          'SUGGESTED_MATCH',
          'MANUAL_REVIEW',
        ],
      },
      resolutionAction: 'PENDING',
    });
    if (unresolved > 0) {
      const err = new Error(`Cannot approve migration: ${unresolved} records still require manual conflict resolution.`);
      err.statusCode = 409;
      throw err;
    }
    session.status = 'READY';
  }

  assertValidTransition(session.status, 'APPROVED');

  const currentFp = await computeDestinationFingerprint(tenantId);
  if (session.destinationFingerprint && session.destinationFingerprint !== currentFp) {
    const err = new Error('Destination data changed since preview generation. Please regenerate preview before approving.');
    err.statusCode = 409;
    err.code = 'REVALIDATION_REQUIRED';
    throw err;
  }

  session.status = 'APPROVED';
  session.approval = {
    approvedBy: actorUserId,
    approvedAt: new Date(),
    note: String(note || '').trim(),
    configHash: computeApprovalConfigHash(session),
    previewHash: String(session.destinationFingerprint || ''),
  };
  session.auditLogs.push({
    action: 'MIGRATION_APPROVED',
    actorUserId,
    timestamp: new Date(),
    details: { note },
  });
  await session.save();
  return session;
};

/**
 * Executes a validated & approved migration session in dependency-aware, checkpointed batches.
 */
const executeMigrationSession = async ({ sessionId, tenantId, actorUserId = null, batchSize = 200, workerOwnerId = null }) => {
  const existingSession = await MigrationSession.findOne({ _id: sessionId, tenantId });
  if (!existingSession) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }

  if (!['APPROVED', 'PAUSED', 'PARTIALLY_COMPLETED', 'RUNNING'].includes(existingSession.status)) {
    const err = new Error(`Migration cannot execute from status ${existingSession.status}. Explicit approval is required.`);
    err.statusCode = 409;
    throw err;
  }

  // Verify approval binding has not been invalidated
  if (existingSession.approval?.configHash && existingSession.approval.configHash !== computeApprovalConfigHash(existingSession)) {
    const err = new Error('Migration configuration or mappings changed after approval. Revalidation and re-approval required.');
    err.statusCode = 409;
    err.code = 'APPROVAL_INVALIDATED';
    throw err;
  }

  const ownerId = workerOwnerId || `exec-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const session = await acquireExecutionLease({ sessionId, tenantId, ownerId });
  if (!session) {
    const err = new Error('Migration session is already locked by an active worker.');
    err.statusCode = 409;
    err.code = 'EXECUTION_LEASE_HELD';
    throw err;
  }
  const fencingToken = session.executionLease.fencingToken;

  const destBranchId = session.config?.destinationBranchId || session.branchId;
  if (!destBranchId) {
    await releaseExecutionLease({ sessionId, tenantId, ownerId, fencingToken });
    const err = new Error('Destination branch is required for migration execution.');
    err.statusCode = 400;
    throw err;
  }

  const totalPending = await MigrationStagingRecord.countDocuments({
    sessionId: session._id,
    tenantId,
    validationStatus: 'VALID',
    executionStatus: 'PENDING',
  });

  session.status = 'RUNNING';
  session.progress = {
    ...(session.progress || {}),
    stage: 'EXECUTING',
    total: (session.progress?.processed || 0) + totalPending,
    startedAt: session.progress?.startedAt || new Date(),
  };
  await session.save();

  const Branch = require('../models/Branch');
  const [plans, devices, branches, trainers] = await Promise.all([
    MembershipPlan.find({ tenantId }).lean(),
    BiometricDevice.find({ tenantId }).lean(),
    Branch.find({ tenantId }).select('_id name code branchCode').lean(),
    TrainerProfile.find({ tenantId }).populate('userId', 'name').select('_id userId').lean(),
  ]);
  const planByName = new Map(plans.map((p) => [String(p.name || '').trim().toLowerCase(), p]));
  const pendingPlanCreates = new Map();
  const deviceBySerial = new Map(devices.map((d) => [String(d.serialNumber || '').trim().toUpperCase(), d]));
  const defaultDevice = devices.find((d) => String(d.branchId) === String(destBranchId) && d.isActive) || devices[0] || null;
  const branchByKey = new Map();
  for (const b of branches) {
    if (b.name) branchByKey.set(String(b.name).trim().toUpperCase(), b._id);
    if (b.code) branchByKey.set(String(b.code).trim().toUpperCase(), b._id);
    if (b.branchCode) branchByKey.set(String(b.branchCode).trim().toUpperCase(), b._id);
  }
  const trainerUserByName = new Map(
    trainers
      .filter((t) => t.userId?.name)
      .map((t) => [String(t.userId.name).trim().toUpperCase(), t.userId._id])
  );

  const resolveTargetBranchId = (d) => {
    const bVal = String(d.branchName || d.externalBranchRef || '').trim().toUpperCase();
    if (!bVal) return destBranchId;
    const mapped = session.config?.branchMappings?.[bVal];
    if (mapped && mongoose.Types.ObjectId.isValid(mapped)) return new mongoose.Types.ObjectId(mapped);
    return branchByKey.get(bVal) || destBranchId;
  };

  const resolveTargetTrainerUserId = (d) => {
    const tVal = String(d.trainerName || '').trim().toUpperCase();
    if (!tVal) return null;
    const mapped = session.config?.trainerMappings?.[tVal];
    if (mapped && mongoose.Types.ObjectId.isValid(mapped)) return new mongoose.Types.ObjectId(mapped);
    return trainerUserByName.get(tVal) || null;
  };

  // Centralized exact source-identity resolver: tenant + sourcePlatform + exact MEMBER ID (preserving leading zeros).
  // Never matches by phone number, and never matches across two different non-empty sourcePlatform values.
  const sessionSourcePlatform = String(session.sourcePlatform || session.config?.sourcePlatform || '').trim().toUpperCase();
  const isPlatformCompatible = (profile) => {
    const pPlat = String(profile?.sourcePlatform || '').trim().toUpperCase();
    if (!pPlat || !sessionSourcePlatform) return true;
    return pPlat === sessionSourcePlatform;
  };
  const memberCache = new Map();
  const resolveMemberProfile = async (ref) => {
    const clean = String(ref || '').trim();
    if (!clean) return null;
    const key = clean.toUpperCase();
    if (memberCache.has(key)) return memberCache.get(key);

    const candidates = await ClientProfile.find({
      tenantId,
      $or: [
        { legacyMemberId: key },
        { clientId: clean },
      ],
    }).lean();
    const found =
      candidates.find((c) => sessionSourcePlatform && String(c.sourcePlatform || '').trim().toUpperCase() === sessionSourcePlatform) ||
      candidates.find((c) => isPlatformCompatible(c)) ||
      null;
    if (found) {
      memberCache.set(key, found);
      if (found.clientId) memberCache.set(String(found.clientId).trim().toUpperCase(), found);
      if (found.legacyMemberId) memberCache.set(String(found.legacyMemberId).trim().toUpperCase(), found);
    }
    return found;
  };

  const CATEGORY_ORDER = [
    'MEMBERSHIP_PLANS',
    'MEMBERS',
    'TRAINERS',
    'EMPLOYEES',
    'MEMBERSHIPS',
    'PAYMENTS',
    'ATTENDANCE',
    'BIOMETRIC_MAPPINGS',
  ];
  let maxNumericImported = 0;

  let totalCommittedOutboxEvents = 0;
  const affectedMembershipClientIds = new Set();

  for (const category of CATEGORY_ORDER) {
    // Pre-advance the tenant Member ID sequence past ALL imported numeric IDs in this session
    // before batch 1 runs, so auto-generated IDs (e.g., for leading-zero or ID-less rows) can
    // never collide with legitimate imported IDs sitting in later batches.
    if (category === 'MEMBERS') {
      const allMemberIdRows = await MigrationStagingRecord.find({
        sessionId: session._id,
        tenantId,
        category: { $in: ['MEMBERS', 'ACTIVE_MEMBERS', 'ALL_MEMBERS'] },
        validationStatus: 'VALID',
        executionStatus: 'PENDING',
      })
        .select('resolvedIdentifiers.gymosMemberId normalizedData.proposedGymosId normalizedData.legacyMemberId normalizedData.biometricPin')
        .lean();
      let sessionMaxNumeric = 0;
      for (const mr of allMemberIdRows) {
        const cands = [
          mr.resolvedIdentifiers?.gymosMemberId,
          mr.normalizedData?.proposedGymosId,
          mr.normalizedData?.legacyMemberId,
          mr.normalizedData?.biometricPin,
        ];
        for (const raw of cands) {
          const s = String(raw ?? '').trim();
          if (memberIdService.isValidNumericMemberId(s)) {
            const n = Number(s);
            if (n > sessionMaxNumeric) sessionMaxNumeric = n;
          }
        }
      }
      if (sessionMaxNumeric > 0) {
        await memberIdService.advanceMemberIdSequence({ tenantId, minSequence: sessionMaxNumeric }).catch(() => {});
      }
    }

    let hasMore = true;
    while (hasMore) {
      // Check for PAUSE / CANCEL between batches
      const freshSession = await MigrationSession.findById(session._id).select('status progress').lean();
      if (!freshSession || ['PAUSED', 'CANCELLED'].includes(freshSession.status)) {
        await releaseExecutionLease({ sessionId, tenantId, ownerId, fencingToken });
        return freshSession;
      }

      const categoryFilter =
        category === 'MEMBERS'
          ? { $in: ['MEMBERS', 'ACTIVE_MEMBERS', 'ALL_MEMBERS'] }
          : category;

      const batch = await MigrationStagingRecord.find({
        sessionId: session._id,
        tenantId,
        category: categoryFilter,
        validationStatus: 'VALID',
        executionStatus: 'PENDING',
      })
        .sort({ sourceId: 1, rowIndex: 1 })
        .limit(batchSize)
        .lean();

      if (batch.length === 0) {
        hasMore = false;
        break;
      }

      // Batch-preload referenced ClientProfiles for MEMBERSHIPS / PAYMENTS / ATTENDANCE to eliminate N+1 queries
      if (['MEMBERSHIPS', 'PAYMENTS', 'ATTENDANCE'].includes(category)) {
        const refsToLoad = [];
        for (const r of batch) {
          const nd = r.normalizedData || {};
          const ref = String(nd.legacyMemberId || nd.memberRef || '').trim();
          if (ref && !memberCache.has(ref.toUpperCase())) refsToLoad.push(ref);
        }
        if (refsToLoad.length > 0) {
          const uniqRefs = Array.from(new Set(refsToLoad));
          const upperRefs = uniqRefs.map((x) => x.toUpperCase());
          const foundProfiles = await ClientProfile.find({
            tenantId,
            $or: [{ clientId: { $in: uniqRefs } }, { legacyMemberId: { $in: upperRefs } }],
          }).lean();
          for (const p of foundProfiles) {
            if (p.clientId) memberCache.set(String(p.clientId).trim().toUpperCase(), p);
            if (p.legacyMemberId) memberCache.set(String(p.legacyMemberId).trim().toUpperCase(), p);
          }
        }
      }

      // Batch-preload candidate IDs/PINs for MEMBERS to eliminate 9 N+1 queries per row
      let knownOccupiedIds = null;
      let batchMaxNumeric = 0;
      const selectedIdSet = new Set((session.config?.selectedDeviceIds || []).map((id) => String(id)));
      const IdentityReservation = require('../models/IdentityReservation');
      if (category === 'MEMBERS' && batch.length > 0) {
        const candidateSet = new Set();
        for (const r of batch) {
          const nd = r.normalizedData || {};
          const rawId = String(r.resolvedIdentifiers?.gymosMemberId || nd.proposedGymosId || nd.legacyMemberId || nd.biometricPin || '').trim();
          const rawPin = String(r.resolvedIdentifiers?.biometricPin || nd.biometricPin || nd.proposedBiometricPin || '').trim();
          if (rawId) candidateSet.add(rawId);
          if (rawPin) candidateSet.add(rawPin);
        }
        const candList = Array.from(candidateSet);
        knownOccupiedIds = new Set();
        if (candList.length > 0) {
          const [cHits, mHits, eHits, tHits, empHits, resHits] = await Promise.all([
            ClientProfile.find({ tenantId, clientId: { $in: candList } }).select('clientId').lean(),
            BiometricUserMapping.find({ tenantId, biometricUserId: { $in: candList }, status: 'ACTIVE' }).select('biometricUserId').lean(),
            BiometricEnrollment.find({ tenantId, biometricUserId: { $in: candList }, status: { $nin: ['REJECTED', 'REVOKED', 'FAILED'] } }).select('biometricUserId').lean(),
            TrainerProfile.find({ tenantId, biometricUserId: { $in: candList } }).select('biometricUserId').lean(),
            Employee.find({ tenantId, biometricUserId: { $in: candList }, status: { $ne: 'DELETED' } }).select('biometricUserId').lean(),
            IdentityReservation.find({ tenantId, numericId: { $in: candList }, status: { $in: ['RESERVED', 'COMMITTED', 'QUARANTINED'] } }).select('numericId').lean(),
          ]);
          for (const h of cHits) if (h.clientId) knownOccupiedIds.add(String(h.clientId).trim());
          for (const h of mHits) if (h.biometricUserId) knownOccupiedIds.add(String(h.biometricUserId).trim());
          for (const h of eHits) if (h.biometricUserId) knownOccupiedIds.add(String(h.biometricUserId).trim());
          for (const h of tHits) if (h.biometricUserId) knownOccupiedIds.add(String(h.biometricUserId).trim());
          for (const h of empHits) if (h.biometricUserId) knownOccupiedIds.add(String(h.biometricUserId).trim());
          for (const h of resHits) if (h.numericId) knownOccupiedIds.add(String(h.numericId).trim());
        }
      }

      let batchSucceeded = 0;
      let batchFailed = 0;
      let batchSkipped = 0;
      const batchErrors = [];
      const stagingUpdates = [];

      const queueStagingUpdate = (recId, setFields) => {
        stagingUpdates.push({
          updateOne: {
            filter: { _id: recId, tenantId },
            update: { $set: setFields },
          },
        });
      };

      // Fast bulk path for PAYMENTS and ATTENDANCE
      if (category === 'PAYMENTS' && session.config?.importHistoricalFinancials !== false) {
        const candidateKeys = batch.map((r) => `mig:${r.sourceIdentityKey || r.fingerprint}`);
        const existingPays = await Payment.find({ tenantId, idempotencyKey: { $in: candidateKeys } })
          .select('idempotencyKey')
          .lean();
        const existingPaySet = new Set(existingPays.map((p) => p.idempotencyKey));
        const docsToInsert = [];
        const recByTxId = new Map();

        for (const rec of batch) {
          if (rec.resolutionAction === 'SKIP' || rec.resolutionAction === 'DEFER') {
            queueStagingUpdate(rec._id, { executionStatus: 'SKIPPED' });
            batchSkipped += 1;
            continue;
          }
          const d = rec.normalizedData || {};
          const payMemberRef = d.legacyMemberId || d.memberRef || '';
          const profile = rec.matchedClientProfileId
            ? await ClientProfile.findOne({ _id: rec.matchedClientProfileId, tenantId }).lean()
            : await resolveMemberProfile(payMemberRef);
          if (!profile) {
            const payErr = `Member not found for payment reference "${payMemberRef}".`;
            const classified = classifyStagingFailure({ errorMessage: payErr, record: rec });
            queueStagingUpdate(rec._id, {
              executionStatus: 'FAILED',
              executionError: classified.failureReason,
              affectedField: classified.affectedField,
              suggestedResolution: classified.suggestedResolution,
              retryEligible: classified.retryEligible,
            });
            batchFailed += 1;
            continue;
          }
          const canonicalKey = rec.sourceIdentityKey || rec.fingerprint;
          const idempotencyKey = `mig:${canonicalKey}`;
          if (existingPaySet.has(idempotencyKey)) {
            queueStagingUpdate(rec._id, { executionStatus: 'SKIPPED' });
            batchSkipped += 1;
            continue;
          }
          existingPaySet.add(idempotencyKey);
          const sourcePayId = String(d.sourcePaymentId || '').trim();
          const txId = sourcePayId
            ? `MIG-${sourcePayId.toUpperCase()}`
            : d.transactionRef
              ? `MIG-${String(d.transactionRef).trim().toUpperCase()}`
              : `MIG-${canonicalKey.slice(0, 24)}`;
          const docId = new mongoose.Types.ObjectId();
          docsToInsert.push({
            _id: docId,
            tenantId,
            branchId: profile.branchId || destBranchId,
            clientProfileId: profile._id,
            userId: profile.userId || null,
            transactionId: txId,
            sourcePaymentId: sourcePayId,
            sourcePlatform: String(session.sourcePlatform || session.config?.sourcePlatform || '').trim(),
            sourceOrigin: 'MIGRATED',
            migrationSessionId: session._id,
            sourcePaymentMethodLabel: String(d.sourcePaymentMethodLabel || '').trim(),
            idempotencyKey,
            description: `[Migrated] ${d.description || 'Historical payment'}`,
            amount: Number(d.amount || 0),
            refundedAmount: Number(d.refundedAmount || 0),
            paymentMethod: d.paymentMethod || 'CASH',
            status: d.status || 'PAID',
            date: d.paymentDate,
            notes: `Imported via Migration Session ${session._id}`,
          });
          recByTxId.set(String(docId), rec._id);
        }

        if (docsToInsert.length > 0) {
          const failedByIndex = new Map();
          try {
            await Payment.insertMany(docsToInsert, { ordered: false });
          } catch (insertErr) {
            const writeErrors = Array.isArray(insertErr?.writeErrors)
              ? insertErr.writeErrors
              : Array.isArray(insertErr?.result?.writeErrors)
                ? insertErr.result.writeErrors
                : null;
            if (writeErrors) {
              for (const we of writeErrors) {
                failedByIndex.set(we.index, we);
              }
            } else {
              // Whole-batch failure — mark every doc in this chunk FAILED with the real reason
              for (let idx = 0; idx < docsToInsert.length; idx += 1) {
                failedByIndex.set(idx, { code: insertErr.code, errmsg: insertErr.message });
              }
            }
          }
          for (let idx = 0; idx < docsToInsert.length; idx += 1) {
            const doc = docsToInsert[idx];
            const recId = recByTxId.get(String(doc._id));
            if (!recId) continue;
            const we = failedByIndex.get(idx);
            if (!we) {
              queueStagingUpdate(recId, {
                executionStatus: 'PROCESSED',
                createdTargetModel: 'Payment',
                createdTargetId: doc._id,
              });
              batchSucceeded += 1;
            } else if (we.code === 11000) {
              queueStagingUpdate(recId, {
                executionStatus: 'SKIPPED',
                executionError: `Duplicate payment skipped (${doc.sourcePaymentId || doc.transactionId}).`,
              });
              batchSkipped += 1;
            } else {
              queueStagingUpdate(recId, {
                executionStatus: 'FAILED',
                executionError: we.errmsg || 'Payment insert failed.',
                retryEligible: true,
              });
              batchFailed += 1;
            }
          }
        }
      } else if (category === 'ATTENDANCE' && session.config?.importHistoricalAttendance !== false) {
        const candidateRefs = batch.map((r) => `mig:${r.sourceIdentityKey || r.fingerprint}`);
        const existingAtts = await Attendance.find({ tenantId, rawEventReference: { $in: candidateRefs } })
          .select('rawEventReference')
          .lean();
        const existingAttSet = new Set(existingAtts.map((a) => a.rawEventReference));
        const docsToInsert = [];
        const recByDocId = new Map();

        for (const rec of batch) {
          if (rec.resolutionAction === 'SKIP' || rec.resolutionAction === 'DEFER') {
            queueStagingUpdate(rec._id, { executionStatus: 'SKIPPED' });
            batchSkipped += 1;
            continue;
          }
          const d = rec.normalizedData || {};
          const attMemberRef = d.legacyMemberId || d.memberRef || '';
          const profile = rec.matchedClientProfileId
            ? await ClientProfile.findOne({ _id: rec.matchedClientProfileId, tenantId }).lean()
            : await resolveMemberProfile(attMemberRef);
          if (!profile) {
            const attErr = `Member not found for attendance reference "${attMemberRef}".`;
            const classified = classifyStagingFailure({ errorMessage: attErr, record: rec });
            queueStagingUpdate(rec._id, {
              executionStatus: 'FAILED',
              executionError: classified.failureReason,
              affectedField: classified.affectedField,
              suggestedResolution: classified.suggestedResolution,
              retryEligible: classified.retryEligible,
            });
            batchFailed += 1;
            continue;
          }
          const rawRef = `mig:${rec.sourceIdentityKey || rec.fingerprint}`;
          if (existingAttSet.has(rawRef)) {
            queueStagingUpdate(rec._id, { executionStatus: 'SKIPPED' });
            batchSkipped += 1;
            continue;
          }
          existingAttSet.add(rawRef);
          const targetDevice = (d.deviceSerial && deviceBySerial.get(d.deviceSerial)) || defaultDevice;
          const docId = new mongoose.Types.ObjectId();
          docsToInsert.push({
            _id: docId,
            tenantId,
            branchId: profile.branchId || destBranchId,
            subjectType: 'CLIENT',
            clientProfileId: profile._id,
            userId: profile.userId || null,
            biometricUserId: profile.clientId || '',
            deviceId: targetDevice?._id || null,
            deviceSerialNumber: d.deviceSerial || targetDevice?.serialNumber || '',
            date: d.eventTime,
            checkInTime: d.eventTime,
            eventType: d.eventType || 'UNKNOWN',
            verificationMethod: d.verificationMethod || 'UNKNOWN',
            method: d.verificationMethod && d.verificationMethod !== 'MANUAL' ? 'BIOMETRIC' : 'MANUAL',
            source: 'ADMIN_MANUAL',
            attendanceStatus: 'SUCCESS',
            accessDecision: 'N/A',
            rawEventReference: rawRef,
          });
          recByDocId.set(String(docId), rec._id);
        }

        if (docsToInsert.length > 0) {
          const failedByIndex = new Map();
          try {
            await Attendance.insertMany(docsToInsert, { ordered: false });
          } catch (insertErr) {
            const writeErrors = Array.isArray(insertErr?.writeErrors)
              ? insertErr.writeErrors
              : Array.isArray(insertErr?.result?.writeErrors)
                ? insertErr.result.writeErrors
                : null;
            if (writeErrors) {
              for (const we of writeErrors) {
                failedByIndex.set(we.index, we);
              }
            } else {
              for (let idx = 0; idx < docsToInsert.length; idx += 1) {
                failedByIndex.set(idx, { code: insertErr.code, errmsg: insertErr.message });
              }
            }
          }
          for (let idx = 0; idx < docsToInsert.length; idx += 1) {
            const doc = docsToInsert[idx];
            const recId = recByDocId.get(String(doc._id));
            if (!recId) continue;
            const we = failedByIndex.get(idx);
            if (!we) {
              queueStagingUpdate(recId, {
                executionStatus: 'PROCESSED',
                createdTargetModel: 'Attendance',
                createdTargetId: doc._id,
              });
              batchSucceeded += 1;
            } else if (we.code === 11000) {
              queueStagingUpdate(recId, {
                executionStatus: 'SKIPPED',
                executionError: `Duplicate attendance skipped (${doc.rawEventReference}).`,
              });
              batchSkipped += 1;
            } else {
              queueStagingUpdate(recId, {
                executionStatus: 'FAILED',
                executionError: we.errmsg || 'Attendance insert failed.',
                retryEligible: true,
              });
              batchFailed += 1;
            }
          }
        }
      } else {
      const BATCH_CONCURRENCY = Math.max(1, Math.min(20, Number(process.env.MIGRATION_BATCH_CONCURRENCY) || 12));
      const runBatchWorker = async (rec) => {
        try {
          if (rec.resolutionAction === 'SKIP' || rec.resolutionAction === 'DEFER') {
            queueStagingUpdate(rec._id, { executionStatus: 'SKIPPED' });
            batchSkipped += 1;
            return;
          }

          const d = rec.normalizedData || {};

          if (category === 'MEMBERSHIP_PLANS') {
            const srcPlanId = String(d.sourcePlanId || '').trim();
            const srcPlatform = String(session.sourcePlatform || session.config?.sourcePlatform || '').trim();
            const planNameClean = String(d.planName || '').trim();
            if (!planNameClean) throw new Error('Plan name is required.');

            const existingPlan =
              (srcPlanId &&
                plans.find(
                  (p) =>
                    String(p.sourcePlanId || '').trim().toUpperCase() === srcPlanId.toUpperCase() &&
                    String(p.sourcePlatform || '').trim().toUpperCase() === srcPlatform.toUpperCase()
                )) ||
              planByName.get(planNameClean.toLowerCase()) ||
              null;

            if (existingPlan) {
              const durMismatch = d.durationDays !== null && d.durationDays !== undefined && existingPlan.durationDays !== d.durationDays;
              const priceMismatch = d.price !== null && d.price !== undefined && existingPlan.price !== d.price;
              if (durMismatch || priceMismatch) {
                throw new Error(
                  `Plan "${planNameClean}" conflicts with existing plan (${existingPlan.durationDays}d, ${existingPlan.price}). Resolve manually before importing.`
                );
              }
              queueStagingUpdate(rec._id, {
                executionStatus: 'SKIPPED',
                createdTargetModel: 'MembershipPlan',
                createdTargetId: existingPlan._id,
              });
              batchSkipped += 1;
              return;
            }

            const hasPrice = d.price !== null && d.price !== undefined && Number.isFinite(Number(d.price));
            const priceVal = hasPrice ? Math.max(0, Number(d.price)) : 0;
            const durationDays =
              d.durationDays !== null && d.durationDays !== undefined && Number(d.durationDays) > 0
                ? Math.round(Number(d.durationDays))
                : 30;
            const isDiscontinued = String(d.status || '').toUpperCase() === 'DISCONTINUED';
            const planBranchId = resolveTargetBranchId(d);
            const planDoc = await MembershipPlan.create({
              tenantId,
              name: planNameClean,
              code: srcPlanId ? srcPlanId.toUpperCase().slice(0, 32) : '',
              description: String(d.description || '').trim(),
              durationDays,
              durationMonths: Math.max(1, Math.round(durationDays / 30)),
              price: priceVal,
              isFree: hasPrice && priceVal === 0,
              pricingStatus: hasPrice ? (priceVal === 0 ? 'FREE' : 'CONFIGURED') : 'NEEDS_CONFIGURATION',
              taxRatePercent: d.taxRatePercent !== null && Number.isFinite(Number(d.taxRatePercent)) ? Number(d.taxRatePercent) : 0,
              accessType: d.accessType || 'SINGLE_BRANCH',
              branchId: d.accessType === 'ALL_BRANCHES' ? null : planBranchId,
              biometricAccessEligible: d.biometricAccessEligible !== false,
              isActive: !isDiscontinued,
              isArchived: isDiscontinued,
              archivedAt: isDiscontinued ? new Date() : null,
              sourcePlanId: srcPlanId,
              sourcePlatform: srcPlatform,
              migrationSessionId: session._id,
              createdBy: actorUserId || null,
            });
            const leanPlan = planDoc.toObject();
            plans.push(leanPlan);
            planByName.set(planNameClean.toLowerCase(), leanPlan);
            rec.createdTargetModel = 'MembershipPlan';
            rec.createdTargetId = planDoc._id;
          } else if (category === 'MEMBERS') {
            let targetProfile = null;
            let createdNewProfile = false;
            const biometricMode = session.config?.biometricMode || 'MEMBER_ONLY';
            const rawPin = String(
              rec.resolvedIdentifiers?.biometricPin || d.biometricPin || d.proposedBiometricPin || ''
            ).trim();
            const effectivePin =
              rawPin ||
              (biometricMode === 'SAME_AS_MEMBER_ID' && d.legacyMemberId && memberIdService.isValidNumericMemberId(d.legacyMemberId)
                ? String(d.legacyMemberId).trim()
                : '');

            if (
              rec.matchedClientProfileId &&
              ['LINK_EXISTING', 'CONFIRM_MATCH', 'RESTORE_ARCHIVED', 'UPDATE_EXISTING', 'MERGE_EXISTING'].includes(rec.resolutionAction)
            ) {
              targetProfile = await ClientProfile.findOne({ _id: rec.matchedClientProfileId, tenantId });
              if (!targetProfile) throw new Error('Matched ClientProfile not found.');
              if (rec.resolutionAction === 'RESTORE_ARCHIVED' && (targetProfile.isDeleted || targetProfile.status === 'INACTIVE')) {
                targetProfile.isDeleted = false;
                targetProfile.deletedAt = null;
                targetProfile.deletedBy = null;
                targetProfile.deletionReason = '';
                targetProfile.status = targetProfile.preDeletionStatus && targetProfile.preDeletionStatus !== 'INACTIVE'
                  ? targetProfile.preDeletionStatus
                  : 'ACTIVE';
                targetProfile.preDeletionStatus = '';
                await targetProfile.save();
                if (targetProfile.userId) {
                  await User.updateOne(
                    { _id: targetProfile.userId, role: 'CLIENT', tenantId },
                    { $set: { isDeleted: false, deletedAt: null, status: 'ACTIVE' } }
                  );
                }
              } else if (rec.resolutionAction === 'UPDATE_EXISTING' || rec.resolutionAction === 'MERGE_EXISTING') {
                const choices = rec.mergeChoices && typeof rec.mergeChoices === 'object' ? rec.mergeChoices : {};
                let dirty = false;
                const pickIncoming = (fieldKey) =>
                  rec.resolutionAction === 'UPDATE_EXISTING'
                    ? choices[fieldKey] === 'INCOMING' || choices[fieldKey] === true
                    : choices[fieldKey] === 'INCOMING';
                if (pickIncoming('name') && d.fullName && d.fullName !== targetProfile.name) {
                  targetProfile.name = d.fullName;
                  dirty = true;
                }
                if (pickIncoming('phone') && d.phone && d.phone !== targetProfile.phone) {
                  targetProfile.phone = d.phone;
                  dirty = true;
                }
                if (pickIncoming('email') && d.email && d.email !== targetProfile.email) {
                  targetProfile.email = d.email;
                  dirty = true;
                }
                if (!targetProfile.legacyMemberId && d.legacyMemberId) {
                  targetProfile.legacyMemberId = d.legacyMemberId;
                  dirty = true;
                }
                if (dirty) {
                  await targetProfile.save();
                }
              }
            } else {
              // Preserve original imported Member ID & biometric PIN when valid & non-colliding
              const recordBranchId = resolveTargetBranchId(d);
              const recordTrainerUserId = resolveTargetTrainerUserId(d);
              const resolvedFullName = d.fullName || [d.firstName, d.lastName].filter(Boolean).join(' ').trim();
              const extraMeta = {
                ...(d.stagedMetadata || {}),
                ...(d.externalBranchRef ? { externalBranchRef: d.externalBranchRef } : {}),
                ...(d.trainerName && !recordTrainerUserId ? { unresolvedTrainerName: d.trainerName } : {}),
              };

              const rawImportedId = String(
                rec.resolvedIdentifiers?.gymosMemberId || d.proposedGymosId || d.legacyMemberId || d.biometricPin || ''
              ).trim();
              const isImportedNumeric =
                memberIdService.isValidNumericMemberId(rawImportedId) &&
                !memberIdService.isReservedMemberId(rawImportedId);
              let preservedClientId = null;

              if (isImportedNumeric) {
                const mayCollide = !knownOccupiedIds || knownOccupiedIds.has(rawImportedId);
                let collisions = [];
                if (mayCollide) {
                  await memberIdService.reconcileStalePinOwnership({
                    tenantId,
                    candidateId: rawImportedId,
                  });
                  collisions = await memberIdService.findTenantIdCollisions({
                    tenantId,
                    candidateId: rawImportedId,
                  });
                }
                if (collisions.length > 0) {
                  const clientHit = collisions.find((c) => c.type === 'CLIENT');
                  let reconciledExisting = null;
                  if (clientHit && resolvedFullName) {
                    const candidateExisting = await ClientProfile.findOne({ _id: clientHit.id, tenantId, isDeleted: { $ne: true } });
                    if (candidateExisting) {
                      const normTokens = (s) =>
                        String(s || '')
                          .toLowerCase()
                          .replace(/[^a-z0-9\s]/g, ' ')
                          .split(/\s+/)
                          .filter((t) => t.length >= 2);
                      const impTokens = normTokens(resolvedFullName);
                      const exTokens = normTokens(candidateExisting.name);
                      const samePerson =
                        String(candidateExisting.name || '').trim().toLowerCase() === resolvedFullName.trim().toLowerCase() ||
                        (d.phone &&
                          candidateExisting.phone &&
                          String(candidateExisting.phone).replace(/\D/g, '') === String(d.phone).replace(/\D/g, '') &&
                          impTokens.length > 0 &&
                          exTokens.length > 0 &&
                          impTokens.some((t) => exTokens.includes(t)));
                      if (samePerson) {
                        reconciledExisting = candidateExisting;
                      }
                    }
                  }
                  if (reconciledExisting) {
                    if (!reconciledExisting.legacyMemberId && d.legacyMemberId) reconciledExisting.legacyMemberId = d.legacyMemberId;
                    if (!reconciledExisting.email && d.email) reconciledExisting.email = d.email;
                    if (!reconciledExisting.phone && d.phone) reconciledExisting.phone = d.phone;
                    if (effectivePin && !reconciledExisting.biometricMappingStatus) {
                      reconciledExisting.biometricMappingStatus = 'MAPPED';
                    }
                    await reconciledExisting.save();
                    targetProfile = reconciledExisting;
                    rec.matchStatus = 'VERIFIED_MATCH';
                    rec.matchedClientProfileId = reconciledExisting._id;
                    rec.resolutionAction = 'LINK_EXISTING';
                  } else {
                    throw new Error(
                      `Imported Member ID "${rawImportedId}" conflicts with existing ${collisions[0].type} (${collisions[0].label || collisions[0].id}).`
                    );
                  }
                }
                preservedClientId = rawImportedId;
              } else if (
                effectivePin &&
                memberIdService.isValidNumericMemberId(effectivePin) &&
                !memberIdService.isReservedMemberId(effectivePin)
              ) {
                const mayPinCollide = !knownOccupiedIds || knownOccupiedIds.has(effectivePin);
                if (!mayPinCollide) {
                  preservedClientId = effectivePin;
                } else {
                  await memberIdService.reconcileStalePinOwnership({
                    tenantId,
                    candidateId: effectivePin,
                  });
                  const pinCollisions = await memberIdService.findTenantIdCollisions({
                    tenantId,
                    candidateId: effectivePin,
                  });
                  if (pinCollisions.length === 0) {
                    preservedClientId = effectivePin;
                  }
                }
              }

              if (!targetProfile) {
                createdNewProfile = true;
                targetProfile = await ClientProfile.create({
                tenantId,
                branchId: recordBranchId,
                ...(preservedClientId ? { clientId: preservedClientId } : {}),
                legacyMemberId: d.legacyMemberId || preservedClientId || '',
                sourcePlatform: sessionSourcePlatform,
                memberIdSource: preservedClientId ? 'LEGACY_RETAINED' : 'UNIFIED_SEQUENCE',
                idReconciliationStatus:
                  !effectivePin || effectivePin === (preservedClientId || '')
                    ? 'UNIFIED'
                    : 'LEGACY_MISMATCH',
                name: resolvedFullName,
                phone: d.phone || '',
                alternatePhone: d.alternatePhone || '',
                email: d.email || '',
                gender: d.gender || '',
                dateOfBirth: d.dateOfBirth || null,
                joiningDate: d.joiningDate || d.startDate || new Date(),
                address: d.address || '',
                emergencyContactName: d.emergencyContactName || '',
                emergencyContact: d.emergencyContact || '',
                memberGroup: d.group || '',
                trainerId: recordTrainerUserId,
                trainingPreference: recordTrainerUserId ? 'PERSONAL_TRAINER' : 'SELF_TRAINED',
                notes: [
                  d.remark || '',
                  d.trainerName && !recordTrainerUserId ? `Trainer: ${d.trainerName}` : '',
                ]
                  .filter(Boolean)
                  .join(' | '),
                biometricMappingStatus: effectivePin || preservedClientId ? 'MAPPED' : 'PENDING_BIOMETRIC_MAPPING',
                migrationMetadata: Object.keys(extraMeta).length > 0 ? extraMeta : null,
                status: d.status || 'ACTIVE',
                registrationSource: 'ADMIN_REGISTERED',
                accountAccessStatus: 'NOT_CREATED',
              });
              }

              const maxImportedNumeric = [preservedClientId, effectivePin]
                .filter((v) => v && memberIdService.isValidNumericMemberId(v))
                .map((v) => Number(v));
              if (maxImportedNumeric.length > 0) {
                const mVal = Math.max(...maxImportedNumeric);
                if (mVal > batchMaxNumeric) batchMaxNumeric = mVal;
              }
              if (preservedClientId && knownOccupiedIds) knownOccupiedIds.add(preservedClientId);

              rec.createdTargetModel = 'ClientProfile';
              rec.createdTargetId = targetProfile._id;
            }

            // Combined membership creation when report includes plan or membership dates
            const rawStartDate = d.startDate || d.joiningDate || null;
            const rawExpiryDate = d.expiryDate || null;
            const hasMembershipPayload = Boolean(
              d.planName ||
              (rawStartDate && rawExpiryDate) ||
              (rawExpiryDate && d.membershipDuration)
            );
            if (hasMembershipPayload) {
              const effectivePlanInput = String(d.planName || 'Imported Membership').trim().replace(/\s+/g, ' ');
              const normPlanKey = effectivePlanInput.toUpperCase();
              const planCfg =
                session.config?.planMappings?.[normPlanKey] ||
                (d.planName ? session.config?.planMappings?.[d.planName] : null);
              const skipPlan = planCfg && typeof planCfg === 'object' && planCfg.action === 'SKIP';
              if (!skipPlan) {
                let resolvedPlan = null;
                if (typeof planCfg === 'string') {
                  resolvedPlan = plans.find((p) => String(p._id) === planCfg) || null;
                } else if (planCfg && typeof planCfg === 'object' && planCfg.targetPlanId) {
                  resolvedPlan = plans.find((p) => String(p._id) === String(planCfg.targetPlanId)) || null;
                }
                if (!resolvedPlan) {
                  const targetName =
                    (planCfg && typeof planCfg === 'object' && planCfg.targetPlanName) || effectivePlanInput;
                  const planKeyLower = targetName.toLowerCase();
                  resolvedPlan = planByName.get(planKeyLower) || null;
                  if (!resolvedPlan) {
                    if (pendingPlanCreates.has(planKeyLower)) {
                      resolvedPlan = await pendingPlanCreates.get(planKeyLower);
                    } else {
                      const createPromise = (async () => {
                        const existingDbPlan = await MembershipPlan.findOne({
                          tenantId,
                          name: new RegExp(`^${targetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
                        }).lean();
                        if (existingDbPlan) {
                          plans.push(existingDbPlan);
                          planByName.set(planKeyLower, existingDbPlan);
                          return existingDbPlan;
                        }
                        const { classifyPlanType } = require('../utils/planClassification');
                        const inferredDays =
                          rawStartDate && rawExpiryDate
                            ? Math.max(1, Math.round((new Date(rawExpiryDate).getTime() - new Date(rawStartDate).getTime()) / 86400000) || 30)
                            : 30;
                        const finalDurationDays = Number(planCfg?.durationDays || d.membershipDuration || inferredDays);
                        const rawCfgPrice = planCfg?.price;
                        const hasExplicitPrice =
                          rawCfgPrice !== undefined && rawCfgPrice !== null && rawCfgPrice !== '' && Number(rawCfgPrice) >= 0;
                        const numericPrice = hasExplicitPrice ? Number(rawCfgPrice) : 0;
                        const explicitFree = Boolean(planCfg?.isFree) && numericPrice === 0;
                        const pricingStatus = explicitFree
                          ? 'FREE'
                          : numericPrice > 0
                            ? 'CONFIGURED'
                            : 'NEEDS_CONFIGURATION';

                        const created = await MembershipPlan.create({
                          tenantId,
                          branchId: destBranchId,
                          name: targetName,
                          planType: classifyPlanType(finalDurationDays, planCfg?.planType),
                          durationDays: finalDurationDays,
                          price: numericPrice,
                          isFree: explicitFree,
                          pricingStatus,
                          isActive: true,
                        });
                        plans.push(created);
                        planByName.set(planKeyLower, created);
                        return created;
                      })();
                      pendingPlanCreates.set(planKeyLower, createPromise);
                      try {
                        resolvedPlan = await createPromise;
                      } finally {
                        pendingPlanCreates.delete(planKeyLower);
                      }
                    }
                  }
                }

                const fallbackDays = Number(d.membershipDuration || resolvedPlan.durationDays || 30);
                const resolvedStartDate = rawStartDate
                  ? new Date(rawStartDate)
                  : rawExpiryDate
                    ? new Date(new Date(rawExpiryDate).getTime() - fallbackDays * 86400000)
                    : null;
                const resolvedExpiryDate = rawExpiryDate
                  ? new Date(rawExpiryDate)
                  : resolvedStartDate
                    ? new Date(resolvedStartDate.getTime() + fallbackDays * 86400000)
                    : null;

                if (
                  resolvedStartDate &&
                  resolvedExpiryDate &&
                  !Number.isNaN(resolvedStartDate.getTime()) &&
                  !Number.isNaN(resolvedExpiryDate.getTime())
                ) {
                  const resolvedPlanName = resolvedPlan.name;
                  const memCanonicalKey = rec.sourceIdentityKey || rec.fingerprint;
                  const memIdempotencyKey = memCanonicalKey ? `mig-mem:${targetProfile._id}:${memCanonicalKey}` : undefined;
                  const existingMem = createdNewProfile
                    ? null
                    : await Membership.findOne({
                        tenantId,
                        clientProfileId: targetProfile._id,
                        status: { $ne: 'CANCELLED' },
                        $or: [
                          ...(memIdempotencyKey ? [{ idempotencyKey: memIdempotencyKey }] : []),
                          {
                            planName: resolvedPlanName,
                            startDate: resolvedStartDate,
                            expiryDate: resolvedExpiryDate,
                          },
                        ],
                      }).lean();

                  if (!existingMem) {
                    const isExpiredByDate = resolvedExpiryDate < new Date();
                    let memStatus = d.membershipStatus || (isExpiredByDate ? 'EXPIRED' : 'ACTIVE');
                    if (isExpiredByDate && memStatus === 'ACTIVE') {
                      memStatus = 'EXPIRED';
                    }
                    const recordTrainerUserId = targetProfile.trainerId || resolveTargetTrainerUserId(d);
                    const memDuration =
                      d.membershipDuration ||
                      Math.max(1, Math.round((resolvedExpiryDate.getTime() - resolvedStartDate.getTime()) / 86400000) || resolvedPlan.durationDays || 30);
                    const fin = buildMigratedMembershipFinancials(d, resolvedPlan, { defaultPaidToAmount: false });
                    let reservedMigMemberSlot = false;
                    if (memStatus === 'ACTIVE' && resolvedExpiryDate > new Date()) {
                      const alreadyActive = await Membership.exists({
                        tenantId,
                        clientProfileId: targetProfile._id,
                        status: 'ACTIVE',
                        expiryDate: { $gt: new Date() },
                        'reversal.isReversed': { $ne: true },
                      });
                      if (!alreadyActive) {
                        const entitlementService = require('./saasUsageEntitlementService');
                        const mmRes = await entitlementService.assertWithinPlanLimit(tenantId, 'activeMembers', { increment: true });
                        reservedMigMemberSlot = mmRes?.reservationId || true;
                      }
                    }
                    let createdMem;
                    try {
                      createdMem = await Membership.create({
                        tenantId,
                        branchId: targetProfile.branchId || destBranchId,
                        clientProfileId: targetProfile._id,
                        userId: targetProfile.userId || null,
                        planId: resolvedPlan._id,
                        planName: resolvedPlanName,
                        startDate: resolvedStartDate,
                        expiryDate: resolvedExpiryDate,
                        durationDays: memDuration,
                        status: memStatus,
                        trainerId: recordTrainerUserId || null,
                        trainingPreference: recordTrainerUserId ? 'PERSONAL_TRAINER' : 'SELF_TRAINED',
                        paymentMethod: d.paymentMethod || 'CASH',
                        ...(memIdempotencyKey ? { idempotencyKey: memIdempotencyKey } : {}),
                        ...fin,
                      });
                      if (typeof reservedMigMemberSlot === 'string') {
                        const entitlementService = require('./saasUsageEntitlementService');
                        await entitlementService.commitReservation(reservedMigMemberSlot, tenantId, 'migrationMemberMembership');
                      }
                    } catch (memErr) {
                      if (reservedMigMemberSlot) {
                        const entitlementService = require('./saasUsageEntitlementService');
                        await entitlementService.releaseReservedSlot(
                          tenantId,
                          'activeMembers',
                          1,
                          typeof reservedMigMemberSlot === 'string' ? { reservationId: reservedMigMemberSlot } : {}
                        ).catch(() => {});
                      }
                      throw memErr;
                    }
                    rec.previousSnapshot = {
                      ...(rec.previousSnapshot || {}),
                      createdMembershipId: createdMem._id,
                    };
                  }
                }
              }
            }

            // Biometric identity preservation & automatic multi-device synchronization
            const memberBranchId = String(targetProfile.branchId || destBranchId);
            const targetDevices =
              session.config?.syncBiometricsAfterMigration === false
                ? []
                : selectedIdSet.size > 0
                  ? devices.filter((dev) => selectedIdSet.has(String(dev._id)) && String(dev.branchId) === memberBranchId && dev.isActive !== false)
                  : d.deviceSerial && deviceBySerial.get(d.deviceSerial)
                    ? [deviceBySerial.get(d.deviceSerial)]
                    : [];

            for (const targetDevice of targetDevices) {
              const pinToMap = effectivePin || targetProfile.clientId;
              if (!pinToMap) continue;
              try {
                const compat = await biometricCompatibilityService.validateMemberIdForDevice({
                  memberId: pinToMap,
                  device: targetDevice,
                  clientProfileId: targetProfile._id,
                });
                if (!compat.compatible && compat.reasonCode !== 'DEVICE_PIN_COLLISION') {
                  continue;
                }

                await BiometricUserMapping.updateOne(
                  { deviceId: targetDevice._id, biometricUserId: pinToMap },
                  {
                    $setOnInsert: {
                      tenantId,
                      biometricUserId: pinToMap,
                      subjectType: 'CLIENT',
                      clientProfileId: targetProfile._id,
                      deviceId: targetDevice._id,
                      branchId: targetDevice.branchId || destBranchId,
                      status: 'ACTIVE',
                      mappingType: pinToMap === targetProfile.clientId ? 'UNIFIED' : 'LEGACY_MISMATCH',
                    },
                  },
                  { upsert: true }
                );

                const discoveredUsers = Array.isArray(targetDevice.discoveredUsers) ? targetDevice.discoveredUsers : [];
                const physicalMatch = discoveredUsers.find(
                  (u) => String(u.pin || u.biometricUserId || '').trim() === String(pinToMap).trim()
                );

                const enrollment = await BiometricEnrollment.findOneAndUpdate(
                  { clientProfileId: targetProfile._id, branchId: targetDevice.branchId || destBranchId },
                  {
                    $setOnInsert: {
                      tenantId,
                      subjectType: 'CLIENT',
                      clientProfileId: targetProfile._id,
                      branchId: targetDevice.branchId || destBranchId,
                      assignedDeviceId: targetDevice._id,
                      biometricUserId: pinToMap,
                      enrollmentOrigin: effectivePin || physicalMatch ? 'MIGRATED_EXISTING' : 'MIGRATED_NEW',
                      existingEnrollmentVerificationStatus: physicalMatch
                        ? 'VERIFIED'
                        : d.faceStatus === 'ENROLLED' || d.fingerprintStatus === 'ENROLLED'
                          ? 'AWAITING_VERIFICATION_SCAN'
                          : 'UNKNOWN',
                      status: physicalMatch
                        ? 'EXISTING_ENROLLMENT_VERIFIED'
                        : effectivePin
                          ? 'EXISTING_ENROLLMENT_AWAITING_VERIFICATION'
                          : 'AWAITING_PHYSICAL_ENROLLMENT',
                      deviceEnrollmentStatus: physicalMatch ? 'DEVICE_VERIFIED' : 'AWAITING_PHYSICAL',
                      faceEnrollmentStatus: (physicalMatch?.faceEnrolled || physicalMatch?.hasFace) ? 'ENROLLED' : 'NOT_ENROLLED',
                      fingerprintEnrollmentStatus: (physicalMatch?.fingerprintEnrolled || physicalMatch?.hasFingerprint) ? 'ENROLLED' : 'NOT_ENROLLED',
                      consentStatus: 'PENDING',
                      accessState: physicalMatch ? 'ALLOWED' : 'PENDING',
                      mappingType: pinToMap === targetProfile.clientId ? 'UNIFIED' : 'LEGACY_MISMATCH',
                    },
                  },
                  { upsert: true, returnDocument: 'after' }
                );

                // Only provision missing physical users; never overwrite existing physical device users or templates
                if (!physicalMatch) {
                  await syncEnrollmentDeviceUser({
                    enrollment,
                    device: targetDevice,
                    clientProfile: targetProfile,
                    remoteAdapter: admsRemoteAdapter,
                  }).catch(() => {});
                } else {
                  const { syncBiometricAccessForClient } = require('./membershipEligibilityService');
                  await syncBiometricAccessForClient(targetProfile, {
                    actorUserId: actorUserId || null,
                  }).catch(() => {});
                }
              } catch {
                // Non-fatal: device sync conflicts or offline states never abort member DB migration
              }
            }
          } else if (category === 'BIOMETRIC_MAPPINGS') {
            const targetDevice = (d.deviceSerial && deviceBySerial.get(d.deviceSerial)) || defaultDevice;
            let profile = rec.matchedClientProfileId
              ? await ClientProfile.findOne({ _id: rec.matchedClientProfileId, tenantId })
              : null;

            if (!profile && session.scenario === 'DEVICE_ONLY') {
              // Scenario B: create incomplete member profile for review without inventing phone/membership
              const pin = String(d.biometricPin || '').trim();
              const collisions = pin ? await memberIdService.findTenantIdCollisions({ tenantId, candidateId: pin }) : [{ type: 'INVALID' }];
              profile = await ClientProfile.create({
                tenantId,
                branchId: destBranchId,
                ...(collisions.length === 0 && memberIdService.isValidNumericMemberId(pin) ? { clientId: pin, memberIdSource: 'IMPORTED' } : {}),
                name: d.fullName || `Device User ${pin}`,
                registrationSource: 'ADMIN_REGISTERED',
                accountAccessStatus: 'NOT_CREATED',
                notes: 'Created from biometric device discovery; complete missing member details.',
              });
              rec.createdTargetModel = 'ClientProfile';
              rec.createdTargetId = profile._id;
            }

            if (profile && targetDevice && d.biometricPin) {
              await BiometricUserMapping.updateOne(
                { deviceId: targetDevice._id, biometricUserId: d.biometricPin },
                {
                  $setOnInsert: {
                    tenantId,
                    biometricUserId: d.biometricPin,
                    subjectType: 'CLIENT',
                    clientProfileId: profile._id,
                    deviceId: targetDevice._id,
                    branchId: targetDevice.branchId || destBranchId,
                    status: 'ACTIVE',
                    mappingType: d.biometricPin === profile.clientId ? 'UNIFIED' : 'LEGACY_MISMATCH',
                  },
                },
                { upsert: true }
              );
            }
          } else if (category === 'MEMBERSHIPS') {
            const memberRefStr = String(d.memberRef || d.legacyMemberId || d.biometricPin || '').trim();
            let profile = rec.matchedClientProfileId
              ? await ClientProfile.findOne({ _id: rec.matchedClientProfileId, tenantId }).lean()
              : null;

            if (!profile && memberRefStr) {
              // Priority: 1. exact legacyMemberId -> 2. exact clientId -> 3. verified BiometricUserMapping PIN
              // Never auto-link solely by phone number during membership execution!
              profile = await ClientProfile.findOne({
                tenantId,
                $or: [
                  { legacyMemberId: memberRefStr.toUpperCase() },
                  { clientId: memberRefStr },
                ],
              }).lean();
              if (!profile && d.biometricPin) {
                const bioMap = await BiometricUserMapping.findOne({
                  tenantId,
                  biometricUserId: String(d.biometricPin).trim(),
                  status: 'ACTIVE',
                  subjectType: { $in: ['CLIENT', null] },
                }).select('clientProfileId').lean();
                if (bioMap?.clientProfileId) {
                  profile = await ClientProfile.findOne({ _id: bioMap.clientProfileId, tenantId }).lean();
                }
              }
            }

            if (!profile) {
              throw new Error(`Member not found for membership reference "${memberRefStr || 'missing'}".`);
            }

            const planKey = String(d.planName || '').trim();
            const rawPlanMapping =
              session.config?.planMappings?.[planKey] ??
              session.config?.planMappings?.[planKey.toLowerCase()] ??
              null;
            let plan = null;
            if (typeof rawPlanMapping === 'string') {
              plan = plans.find((p) => String(p._id) === String(rawPlanMapping)) || null;
            } else if (rawPlanMapping && typeof rawPlanMapping === 'object') {
              if (rawPlanMapping.action === 'SKIP') {
                queueStagingUpdate(rec._id, { executionStatus: 'SKIPPED' });
                batchSkipped += 1;
                return;
              }
              if (rawPlanMapping.action === 'MAP_EXISTING' && rawPlanMapping.targetPlanId) {
                plan = plans.find((p) => String(p._id) === String(rawPlanMapping.targetPlanId)) || null;
              }
            }
            if (!plan && planKey) {
              plan = planByName.get(planKey.toLowerCase()) || null;
            }

            const evalStatus = evaluateImportedMembershipStatus({
              startDate: d.startDate,
              expiryDate: d.expiryDate,
              importedStatus: d.importedStatus || d.status || d.membershipStatus || '',
              freezeStartDate: d.freezeStartDate,
              freezeEndDate: d.freezeEndDate,
              timezone: session.config?.timezone || 'Asia/Kolkata',
            });
            const status = evalStatus.status;
            const resolvedPlanName = plan?.name || d.planName;
            const sourceMembershipId = String(d.sourceMembershipId || '').trim();
            const sourcePlatformKey = String(session.sourcePlatform || session.config?.sourcePlatform || 'GENERIC_SPREADSHEET').trim().toUpperCase();
            const memCanonicalKey = rec.sourceIdentityKey || rec.fingerprint;
            const memIdempotencyKey = sourceMembershipId
              ? `mig-mem-id:${sourcePlatformKey}:${sourceMembershipId.toUpperCase()}`
              : memCanonicalKey
                ? `mig-mem:${memCanonicalKey}`
                : undefined;

            const existingMembership = await Membership.findOne({
              tenantId,
              $or: [
                ...(memIdempotencyKey ? [{ idempotencyKey: memIdempotencyKey }] : []),
                ...(sourceMembershipId ? [{ sourceMembershipId, sourcePlatform: session.sourcePlatform || session.config?.sourcePlatform || '' }] : []),
                {
                  clientProfileId: profile._id,
                  planName: resolvedPlanName,
                  startDate: d.startDate,
                  expiryDate: d.expiryDate,
                },
              ],
            }).lean();
            if (existingMembership) {
              queueStagingUpdate(rec._id, {
                executionStatus: 'SKIPPED',
                createdTargetModel: 'Membership',
                createdTargetId: existingMembership._id,
              });
              batchSkipped += 1;
              return;
            }

            const computedDurationDays =
              d.membershipDuration ||
              (d.startDate && d.expiryDate
                ? Math.max(1, Math.round((new Date(d.expiryDate) - new Date(d.startDate)) / 86400000))
                : plan?.durationDays || 30);

            const freezeHistory =
              d.freezeStartDate || evalStatus.eligibilityStatus === 'FROZEN'
                ? [
                    {
                      action: 'FREEZE',
                      frozenAt: d.freezeStartDate || d.startDate || null,
                      resumedAt: d.freezeEndDate || null,
                      reason: d.freezeReason || 'Imported freeze status',
                    },
                  ]
                : [];

            const fin = buildMigratedMembershipFinancials(d, plan, { defaultPaidToAmount: true });
            let reservedMigMsSlot = false;
            if (status === 'ACTIVE' && d.expiryDate && new Date(d.expiryDate) > new Date()) {
              const alreadyActive = await Membership.exists({
                tenantId,
                clientProfileId: profile._id,
                status: 'ACTIVE',
                expiryDate: { $gt: new Date() },
                'reversal.isReversed': { $ne: true },
              });
              if (!alreadyActive) {
                const entitlementService = require('./saasUsageEntitlementService');
                const msRes = await entitlementService.assertWithinPlanLimit(tenantId, 'activeMembers', { increment: true });
                reservedMigMsSlot = msRes?.reservationId || true;
              }
            }
            let m;
            try {
              m = await Membership.create({
                tenantId,
                branchId: profile.branchId || destBranchId,
                clientProfileId: profile._id,
                userId: profile.userId || null,
                planId: plan?._id || null,
                planName: resolvedPlanName,
                startDate: d.startDate,
                expiryDate: d.expiryDate,
                durationDays: computedDurationDays,
                status,
                eligibilityStatus: evalStatus.eligibilityStatus,
                sourceMembershipId,
                sourceMemberId: String(d.memberRef || d.legacyMemberId || profile.legacyMemberId || profile.clientId || '').trim(),
                sourcePlatform: String(session.sourcePlatform || session.config?.sourcePlatform || '').trim(),
                migrationSessionId: session._id,
                ...(freezeHistory.length > 0 ? { freezeHistory } : {}),
                ...(memIdempotencyKey ? { idempotencyKey: memIdempotencyKey } : {}),
                ...fin,
              });
              if (typeof reservedMigMsSlot === 'string') {
                const entitlementService = require('./saasUsageEntitlementService');
                await entitlementService.commitReservation(reservedMigMsSlot, tenantId, 'migrationMembership');
              }
            } catch (mErr) {
              if (reservedMigMsSlot) {
                const entitlementService = require('./saasUsageEntitlementService');
                await entitlementService.releaseReservedSlot(
                  tenantId,
                  'activeMembers',
                  1,
                  typeof reservedMigMsSlot === 'string' ? { reservationId: reservedMigMsSlot } : {}
                ).catch(() => {});
              }
              throw mErr;
            }
            rec.createdTargetModel = 'Membership';
            rec.createdTargetId = m._id;
            affectedMembershipClientIds.add(String(profile._id));
          } else if (category === 'PAYMENTS') {
            if (session.config?.importHistoricalFinancials === false) {
              queueStagingUpdate(rec._id, { executionStatus: 'SKIPPED' });
              batchSkipped += 1;
              return;
            }
            const payMemberRef = d.legacyMemberId || d.memberRef || '';
            const profile = rec.matchedClientProfileId
              ? await ClientProfile.findOne({ _id: rec.matchedClientProfileId, tenantId }).lean()
              : await resolveMemberProfile(payMemberRef);
            if (!profile) throw new Error(`Member not found for payment reference "${payMemberRef}".`);

            const canonicalKey = rec.sourceIdentityKey || rec.fingerprint;
            const idempotencyKey = `mig:${canonicalKey}`;
            const sourcePayId = String(d.sourcePaymentId || '').trim();
            const txId = sourcePayId
              ? `MIG-${sourcePayId.toUpperCase()}`
              : d.transactionRef
                ? `MIG-${String(d.transactionRef).trim().toUpperCase()}`
                : `MIG-${canonicalKey.slice(0, 24)}`;

            const existingPay = await Payment.findOne({
              tenantId,
              $or: [
                { idempotencyKey },
                { transactionId: txId },
                ...(sourcePayId ? [{ sourcePaymentId: sourcePayId, sourcePlatform: String(session.sourcePlatform || session.config?.sourcePlatform || '').trim() }] : []),
              ],
            }).lean();
            if (existingPay) {
              queueStagingUpdate(rec._id, { executionStatus: 'SKIPPED' });
              batchSkipped += 1;
              return;
            }

            const p = await Payment.create({
              tenantId,
              branchId: profile.branchId || destBranchId,
              clientProfileId: profile._id,
              userId: profile.userId || null,
              transactionId: txId,
              sourcePaymentId: sourcePayId,
              sourcePlatform: String(session.sourcePlatform || session.config?.sourcePlatform || '').trim(),
              sourceOrigin: 'MIGRATED',
              migrationSessionId: session._id,
              sourcePaymentMethodLabel: String(d.sourcePaymentMethodLabel || '').trim(),
              idempotencyKey,
              description: `[Migrated] ${d.description || 'Historical payment'}`,
              amount: Number(d.amount || 0),
              refundedAmount: Number(d.refundedAmount || 0),
              paymentMethod: d.paymentMethod || 'CASH',
              status: d.status || 'PAID',
              date: d.paymentDate,
              notes: `Imported via Migration Session ${session._id}`,
            });
            rec.createdTargetModel = 'Payment';
            rec.createdTargetId = p._id;
          } else if (category === 'ATTENDANCE') {
            if (session.config?.importHistoricalAttendance === false) {
              queueStagingUpdate(rec._id, { executionStatus: 'SKIPPED' });
              batchSkipped += 1;
              return;
            }
            const profile = rec.matchedClientProfileId
              ? await ClientProfile.findOne({ _id: rec.matchedClientProfileId, tenantId }).lean()
              : await resolveMemberProfile(d.memberRef);
            if (!profile) throw new Error(`Member not found for attendance reference "${d.memberRef}".`);

            const targetDevice = (d.deviceSerial && deviceBySerial.get(d.deviceSerial)) || defaultDevice;
            const rawRef = `mig:${rec.sourceIdentityKey || rec.fingerprint}`;
            const existingAtt = await Attendance.findOne({
              tenantId,
              rawEventReference: rawRef,
            }).lean();
            if (existingAtt) {
              queueStagingUpdate(rec._id, { executionStatus: 'SKIPPED' });
              batchSkipped += 1;
              return;
            }
            const att = await Attendance.create({
              tenantId,
              branchId: profile.branchId || destBranchId,
              subjectType: 'CLIENT',
              clientProfileId: profile._id,
              userId: profile.userId || null,
              biometricUserId: profile.clientId || '',
              deviceId: targetDevice?._id || null,
              deviceSerialNumber: d.deviceSerial || targetDevice?.serialNumber || '',
              date: d.eventTime,
              checkInTime: d.eventTime,
              eventType: d.eventType || 'UNKNOWN',
              verificationMethod: d.verificationMethod || 'UNKNOWN',
              method: d.verificationMethod && d.verificationMethod !== 'MANUAL' ? 'BIOMETRIC' : 'MANUAL',
              source: 'ADMIN_MANUAL',
              attendanceStatus: 'SUCCESS',
              accessDecision: 'N/A',
              rawEventReference: rawRef,
            });
            rec.createdTargetModel = 'Attendance';
            rec.createdTargetId = att._id;
          } else if (category === 'EMPLOYEES') {
            const employeeService = require('./employeeService');
            const { startStaffBiometricEnrollment, allocateUniqueBiometricPin } = require('./biometricEnrollmentService');
            const BiometricConsent = require('../models/BiometricConsent');
            const BiometricDevice = require('../models/BiometricDevice');
            const BiometricEnrollment = require('../models/BiometricEnrollment');
            const BiometricUserMapping = require('../models/BiometricUserMapping');

            const INACTIVE_STATUSES = ['INACTIVE', 'RESIGNED', 'TERMINATED'];
            const empStatus = ['ACTIVE', 'INACTIVE', 'ON_LEAVE', 'RESIGNED', 'TERMINATED'].includes(d.employmentStatus)
              ? d.employmentStatus
              : 'ACTIVE';
            const empType = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY', 'INTERN', 'OTHER'].includes(d.employmentType)
              ? d.employmentType
              : 'FULL_TIME';
            const staffBioMode = ['IMPORT_ONLY', 'LINK_EXISTING', 'CREATE_NEW'].includes(session.config?.staffBiometricMode)
              ? session.config.staffBiometricMode
              : 'IMPORT_ONLY';
            const mappedDepartment =
              (d.department && session.config?.departmentMappings?.[d.department]) ||
              d.department ||
              (/trainer|coach|instructor/i.test(d.employeeRole || '') ? 'Training' : 'General');
            const mappedDesignation =
              (d.designation && session.config?.designationMappings?.[d.designation]) ||
              d.designation ||
              d.employeeRole ||
              'Staff';

            // Resolve branch: mapped branchName -> branch lookup -> session destinationBranchId -> first tenant branch
            let targetBranchId = destBranchId;
            if (d.branchName) {
              const mappedBranchId = session.config?.branchMappings?.[d.branchName];
              if (mappedBranchId && mongoose.Types.ObjectId.isValid(String(mappedBranchId))) {
                targetBranchId = mappedBranchId;
              } else {
                const matchedBr = await Branch.findOne({
                  tenantId,
                  $or: [
                    { name: new RegExp(`^${String(d.branchName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
                    { city: new RegExp(`^${String(d.branchName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
                    { code: new RegExp(`^${String(d.branchName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
                  ],
                }).select('_id').lean();
                if (matchedBr) targetBranchId = matchedBr._id;
              }
            }
            if (!targetBranchId) {
              const fallbackBr = await Branch.findOne({ tenantId, isActive: { $ne: false } }).select('_id').lean();
              if (fallbackBr) targetBranchId = fallbackBr._id;
            }
            if (!targetBranchId) {
              throw new Error('No active branch found for employee assignment.');
            }

            let emp = null;
            let empAction = 'CREATED';
            if (
              rec.matchedEmployeeId &&
              ['LINK_EXISTING', 'UPDATE_EXISTING', 'MERGE_EXISTING', 'RESTORE_ARCHIVED'].includes(rec.resolutionAction)
            ) {
              emp = await Employee.findOne({ _id: rec.matchedEmployeeId, tenantId });
              if (!emp) throw new Error('Matched Employee profile not found.');
            } else {
              // Check if employee was already persisted (e.g. previous run created Employee before biometric step failed)
              const empOr = [];
              if (rec.createdTargetModel === 'Employee' && rec.createdTargetId) {
                empOr.push({ _id: rec.createdTargetId });
              }
              if (d.legacyEmployeeId && rec.resolutionAction !== 'CREATE_NEW') {
                const legTrim = String(d.legacyEmployeeId).trim();
                empOr.push({ legacyEmployeeId: legTrim }, { employeeId: legTrim.toUpperCase() });
              }
              if (empOr.length > 0) {
                emp = await Employee.findOne({ tenantId, isDeleted: { $ne: true }, $or: empOr });
                if (emp) {
                  rec.matchedEmployeeId = emp._id;
                  empAction = 'LINKED';
                }
              }
            }

            if (emp && empAction !== 'CREATED') {
              empAction = rec.resolutionAction === 'UPDATE_EXISTING' ? 'UPDATED' : 'LINKED';
              const wasDeleted = Boolean(emp.isDeleted);
              if (wasDeleted) {
                emp.isDeleted = false;
                emp.deletedAt = null;
                emp.deletedBy = null;
                emp.deletionReason = '';
                emp.employmentStatus = d.employmentStatus
                  ? empStatus
                  : (emp.previousEmploymentStatus && !INACTIVE_STATUSES.includes(emp.previousEmploymentStatus)
                      ? emp.previousEmploymentStatus
                      : 'ACTIVE');
                emp.statusHistory.push({
                  action: 'RESTORED',
                  fromStatus: 'DELETED',
                  toStatus: emp.employmentStatus,
                  actorUserId: actorUserId || null,
                  reason: `Restored via Staff Migration (${session.name})`,
                });
              }
              if (rec.resolutionAction === 'UPDATE_EXISTING') {
                if (d.fullName) emp.fullName = d.fullName;
                if (d.phone) emp.phone = d.phone;
                if (d.email) emp.email = d.email;
                if (mappedDepartment) emp.department = mappedDepartment;
                if (mappedDesignation) emp.designation = mappedDesignation;
                if (targetBranchId && !emp.branchId) emp.branchId = targetBranchId;
                if (d.address) emp.address = d.address;
                if (d.gender) emp.gender = d.gender;
                if (d.dateOfBirth) emp.dateOfBirth = new Date(d.dateOfBirth);
                if (d.joiningDate && !emp.joiningDate) emp.joiningDate = new Date(d.joiningDate);
                if (d.legacyEmployeeId && !emp.legacyEmployeeId) emp.legacyEmployeeId = d.legacyEmployeeId;
                if (d.employmentType) emp.employmentType = empType;
                if (d.employmentStatus) emp.employmentStatus = empStatus;
                emp.exitDate = d.exitDate && INACTIVE_STATUSES.includes(empStatus) ? new Date(d.exitDate) : emp.exitDate;
                emp.updatedBy = actorUserId || null;
                await emp.save();
              } else {
                // LINK_EXISTING: safely complete missing fields without overwriting existing data
                let dirty = wasDeleted;
                if (!emp.branchId && targetBranchId) { emp.branchId = targetBranchId; dirty = true; }
                if (!emp.department && mappedDepartment) { emp.department = mappedDepartment; dirty = true; }
                if (!emp.designation && mappedDesignation) { emp.designation = mappedDesignation; dirty = true; }
                if (!emp.joiningDate && d.joiningDate) { emp.joiningDate = new Date(d.joiningDate); dirty = true; }
                if (!emp.legacyEmployeeId && d.legacyEmployeeId) { emp.legacyEmployeeId = d.legacyEmployeeId; dirty = true; }
                if (dirty) {
                  emp.updatedBy = actorUserId || null;
                  await emp.save();
                }
              }
            } else {
              const rawLegacyEmpId = String(d.legacyEmployeeId || '').trim();
              let assignedEmpId = '';
              if (rawLegacyEmpId) {
                const upperEmpId = rawLegacyEmpId.toUpperCase();
                const existingWithId = await Employee.findOne({ tenantId, employeeId: upperEmpId }).select('_id').lean();
                if (!existingWithId) {
                  assignedEmpId = upperEmpId;
                }
              }
              if (!assignedEmpId) {
                assignedEmpId = await employeeService.getNextEmployeeId({ tenantId });
              }
              let reservedEmpSlot = false;
              if (empStatus === 'ACTIVE') {
                const entitlementService = require('./saasUsageEntitlementService');
                const meRes = await entitlementService.assertWithinPlanLimit(tenantId, 'employees', { increment: true });
                reservedEmpSlot = meRes?.reservationId || true;
              }
              try {
                emp = await Employee.create({
                  tenantId,
                  branchId: targetBranchId,
                  employeeId: assignedEmpId,
                  legacyEmployeeId: rawLegacyEmpId,
                  fullName: d.fullName,
                  phone: String(d.phone || '').trim(),
                  email: d.email || '',
                  gender: d.gender || '',
                  dateOfBirth: d.dateOfBirth ? new Date(d.dateOfBirth) : null,
                  address: d.address || '',
                  department: mappedDepartment,
                  designation: mappedDesignation,
                  joiningDate: d.joiningDate ? new Date(d.joiningDate) : new Date(),
                  employmentType: empType,
                  employmentStatus: empStatus,
                  exitDate: d.exitDate && INACTIVE_STATUSES.includes(empStatus) ? new Date(d.exitDate) : null,
                  biometricConfigMode: staffBioMode === 'IMPORT_ONLY' ? 'CONFIGURE_LATER' : staffBioMode,
                  ...(staffBioMode === 'IMPORT_ONLY' && d.biometricPin
                    ? { migrationMetadata: { sourceBiometricPin: String(d.biometricPin).trim() } }
                    : {}),
                  createdBy: actorUserId || null,
                  updatedBy: actorUserId || null,
                  statusHistory: [
                    {
                      action: 'CREATED',
                      fromStatus: '',
                      toStatus: empStatus,
                      actorUserId: actorUserId || null,
                      reason: `Imported via Staff Migration (${session.name})`,
                    },
                  ],
                });
                if (typeof reservedEmpSlot === 'string') {
                  const entitlementService = require('./saasUsageEntitlementService');
                  await entitlementService.commitReservation(reservedEmpSlot, tenantId, 'migrationEmployee');
                }
              } catch (empCreateErr) {
                if (reservedEmpSlot) {
                  const entitlementService = require('./saasUsageEntitlementService');
                  await entitlementService.releaseReservedSlot(
                    tenantId,
                    'employees',
                    1,
                    typeof reservedEmpSlot === 'string' ? { reservationId: reservedEmpSlot } : {}
                  ).catch(() => {});
                }
                throw empCreateErr;
              }
            }

            if (emp) {
              rec.createdTargetModel = 'Employee';
              rec.createdTargetId = emp._id;
              rec.previousSnapshot = { ...(rec.previousSnapshot || {}), actionType: empAction };

              // Biometric assignment (isolated from employee DB persistence so biometric failures never mark DB import as FAILED)
              if (staffBioMode !== 'IMPORT_ONLY' && !INACTIVE_STATUSES.includes(emp.employmentStatus)) {
               try {
                const selectedDevs = Array.isArray(session.config?.selectedDeviceIds) && session.config.selectedDeviceIds.length > 0
                  ? await BiometricDevice.find({
                      _id: { $in: session.config.selectedDeviceIds },
                      tenantId,
                      isDeleted: { $ne: true },
                    }).lean()
                  : [];

                let targetDevs = selectedDevs.filter((dev) => String(dev.branchId) === String(emp.branchId));
                if (d.deviceSerial || d.deviceName) {
                  const rowDev = await BiometricDevice.findOne({
                    tenantId,
                    branchId: emp.branchId,
                    isDeleted: { $ne: true },
                    $or: [
                      ...(d.deviceSerial ? [{ serialNumber: d.deviceSerial }] : []),
                      ...(d.deviceName ? [{ deviceName: new RegExp(`^${String(d.deviceName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }] : []),
                    ],
                  }).lean();
                  if (rowDev) targetDevs = [rowDev];
                }
                if (targetDevs.length === 0 && selectedDevs.length > 0) {
                  targetDevs = [selectedDevs[0]];
                }

                const primaryDev = targetDevs[0] || null;
                const pin = String(
                  d.biometricPin ||
                  d.proposedBiometricPin ||
                  emp.biometricUserId ||
                  emp.migrationMetadata?.sourceBiometricPin ||
                  ''
                ).trim();

                if (primaryDev && !pin) {
                  emp.biometricEnrollmentStatus = 'FAILED';
                  emp.biometricError = 'Original employee biometric PIN is required. GymOS does not auto-assign member PINs to migrated employees.';
                  await emp.save();
                } else if (primaryDev && pin) {
                  // Record biometric consent if confirmed by admin
                  if (session.config?.staffBiometricConsentConfirmed && !emp.biometricConsentGranted) {
                    const consent = await BiometricConsent.create({
                      tenantId,
                      subjectType: 'EMPLOYEE',
                      employeeId: emp._id,
                      branchId: emp.branchId,
                      consentGiven: true,
                      consentVersion: 'v1.0',
                      purpose: 'Employee attendance verification and access control via branch biometric terminal.',
                      consentedAt: new Date(),
                      status: 'GRANTED',
                    });
                    emp.biometricConsentId = consent._id;
                    emp.biometricConsentGranted = true;
                  }

                  if (staffBioMode === 'LINK_EXISTING') {
                    for (const dev of targetDevs) {
                      const existingPinMapping = await BiometricUserMapping.findOne({
                        deviceId: dev._id,
                        biometricUserId: pin,
                        status: 'ACTIVE',
                      }).lean();
                      if (
                        existingPinMapping &&
                        !(
                          existingPinMapping.subjectType === 'EMPLOYEE' &&
                          String(existingPinMapping.employeeId) === String(emp._id)
                        )
                      ) {
                        let ownerActive = false;
                        if (existingPinMapping.subjectType === 'CLIENT' && existingPinMapping.clientProfileId) {
                          const ownerDoc = await ClientProfile.findById(existingPinMapping.clientProfileId).select('isDeleted status').lean();
                          ownerActive = Boolean(ownerDoc && !ownerDoc.isDeleted && ownerDoc.status !== 'DELETED');
                        } else if (existingPinMapping.subjectType === 'EMPLOYEE' && existingPinMapping.employeeId) {
                          const ownerDoc = await Employee.findById(existingPinMapping.employeeId).select('isDeleted').lean();
                          ownerActive = Boolean(ownerDoc && !ownerDoc.isDeleted);
                        } else {
                          ownerActive = true;
                        }
                        if (ownerActive) {
                          throw new Error(`Biometric PIN ${pin} is already mapped to another active user on ${dev.deviceName}.`);
                        }
                      }
                      await BiometricUserMapping.findOneAndUpdate(
                        { deviceId: dev._id, biometricUserId: pin },
                        {
                          $set: {
                            tenantId,
                            biometricUserId: pin,
                            subjectType: 'EMPLOYEE',
                            employeeId: emp._id,
                            clientProfileId: null,
                            trainerProfileId: null,
                            userId: null,
                            deviceId: dev._id,
                            branchId: dev.branchId,
                            status: 'ACTIVE',
                          },
                        },
                        { upsert: true, returnDocument: 'after' }
                      );

                      const discoveredUsers = Array.isArray(dev.discoveredUsers) ? dev.discoveredUsers : [];
                      const physicalMatch = discoveredUsers.find(
                        (u) => String(u.pin || u.biometricUserId || '').trim() === pin
                      );

                      const enr = await BiometricEnrollment.findOneAndUpdate(
                        { subjectType: 'EMPLOYEE', employeeId: emp._id, branchId: emp.branchId },
                        {
                          $set: {
                            tenantId,
                            subjectType: 'EMPLOYEE',
                            employeeId: emp._id,
                            branchId: emp.branchId,
                            assignedDeviceId: dev._id,
                            biometricUserId: pin,
                            enrollmentOrigin: 'MIGRATED_EXISTING',
                            enrollmentMethod: 'MANUAL_PHYSICAL',
                            adminApprovalStatus: 'APPROVED',
                            identityVerificationStatus: physicalMatch ? 'VERIFIED' : 'PENDING',
                            existingEnrollmentVerificationStatus: physicalMatch ? 'VERIFIED' : 'UNKNOWN',
                            status: physicalMatch ? 'EXISTING_ENROLLMENT_VERIFIED' : 'EXISTING_ENROLLMENT_AWAITING_VERIFICATION',
                            deviceEnrollmentStatus: physicalMatch ? 'DEVICE_VERIFIED' : 'AWAITING_PHYSICAL',
                            faceEnrollmentStatus: (physicalMatch?.faceEnrolled || physicalMatch?.hasFace) ? 'ENROLLED' : 'PENDING',
                            fingerprintEnrollmentStatus: (physicalMatch?.fingerprintEnrolled || physicalMatch?.hasFingerprint) ? 'ENROLLED' : 'PENDING',
                            lastVerifiedAt: physicalMatch ? new Date() : null,
                          },
                        },
                        { upsert: true, returnDocument: 'after' }
                      );

                      if (physicalMatch) {
                        await BiometricDeviceSyncJob.create({
                          tenantId,
                          enrollmentId: enr._id,
                          subjectType: 'EMPLOYEE',
                          employeeId: emp._id,
                          clientName: emp.fullName,
                          deviceId: dev._id,
                          branchId: dev.branchId,
                          biometricUserId: pin,
                          operation: 'VERIFY_DEVICE_USER',
                          status: 'VERIFIED',
                          attemptCount: 1,
                          lastAttemptAt: new Date(),
                          responseStatus: 'EXISTING_DEVICE_USER_MATCHED',
                          verifiedAt: new Date(),
                          alreadyPresentOnDevice: true,
                          createdBy: actorUserId || null,
                        });
                      }
                    }
                    emp.biometricUserId = pin;
                    emp.assignedDeviceId = primaryDev._id;
                    emp.assignedDeviceIds = targetDevs.map((dev) => dev._id);
                    emp.biometricConfigMode = 'LINK_EXISTING';
                    emp.biometricEnrollmentStatus = 'LINKED';
                    emp.biometricLinkedAt = emp.biometricLinkedAt || new Date();
                    await emp.save();
                  } else if (staffBioMode === 'CREATE_NEW') {
                    emp.biometricUserId = pin;
                    emp.assignedDeviceId = primaryDev._id;
                    emp.assignedDeviceIds = targetDevs.map((dev) => dev._id);
                    emp.biometricConfigMode = 'CREATE_NEW';
                    emp.biometricEnrollmentStatus = 'PENDING_VERIFICATION';
                    emp.biometricLinkedAt = emp.biometricLinkedAt || new Date();
                    await emp.save();

                    let syncErrorMsg = '';
                    for (const dev of targetDevs) {
                      try {
                        const existingPinMapping = await BiometricUserMapping.findOne({
                          deviceId: dev._id,
                          biometricUserId: pin,
                          status: 'ACTIVE',
                        }).lean();
                        if (
                          existingPinMapping &&
                          !(
                            existingPinMapping.subjectType === 'EMPLOYEE' &&
                            String(existingPinMapping.employeeId) === String(emp._id)
                          )
                        ) {
                          let ownerActive = false;
                          if (existingPinMapping.subjectType === 'CLIENT' && existingPinMapping.clientProfileId) {
                            const ownerDoc = await ClientProfile.findById(existingPinMapping.clientProfileId).select('isDeleted status').lean();
                            ownerActive = Boolean(ownerDoc && !ownerDoc.isDeleted && ownerDoc.status !== 'DELETED');
                          } else if (existingPinMapping.subjectType === 'EMPLOYEE' && existingPinMapping.employeeId) {
                            const ownerDoc = await Employee.findById(existingPinMapping.employeeId).select('isDeleted').lean();
                            ownerActive = Boolean(ownerDoc && !ownerDoc.isDeleted);
                          } else {
                            ownerActive = true;
                          }
                          if (ownerActive) {
                            throw new Error(`Biometric PIN ${pin} is already mapped to another active user on ${dev.deviceName}.`);
                          }
                        }

                        await BiometricUserMapping.findOneAndUpdate(
                          { deviceId: dev._id, biometricUserId: pin },
                          {
                            $set: {
                              tenantId,
                              biometricUserId: pin,
                              subjectType: 'EMPLOYEE',
                              employeeId: emp._id,
                              clientProfileId: null,
                              trainerProfileId: null,
                              userId: null,
                              deviceId: dev._id,
                              branchId: dev.branchId,
                              status: 'ACTIVE',
                            },
                          },
                          { upsert: true, returnDocument: 'after' }
                        );

                        let enr = await BiometricEnrollment.findOne({
                          subjectType: 'EMPLOYEE',
                          employeeId: emp._id,
                          assignedDeviceId: dev._id,
                        });
                        const wasRevokedOrStale =
                          enr &&
                          (['REVOKED', 'FAILED', 'REJECTED'].includes(enr.status) ||
                            String(enr.biometricUserId || '').trim() !== pin);
                        if (!enr) {
                          enr = await BiometricEnrollment.create({
                            tenantId,
                            subjectType: 'EMPLOYEE',
                            employeeId: emp._id,
                            branchId: emp.branchId,
                            assignedDeviceId: dev._id,
                            biometricUserId: pin,
                            enrollmentOrigin: 'MIGRATED_NEW',
                            enrollmentMethod: 'MANUAL_PHYSICAL',
                            adminApprovalStatus: 'APPROVED',
                            consentStatus: session.config?.staffBiometricConsentConfirmed ? 'GRANTED' : 'PENDING',
                            status: 'AWAITING_PHYSICAL_ENROLLMENT',
                            deviceEnrollmentStatus: 'AWAITING_PHYSICAL',
                            faceEnrollmentStatus: 'PENDING',
                          });
                        } else if (wasRevokedOrStale) {
                          enr.assignedDeviceId = dev._id;
                          enr.biometricUserId = pin;
                          enr.enrollmentOrigin = 'MIGRATED_NEW';
                          enr.adminApprovalStatus = 'APPROVED';
                          if (session.config?.staffBiometricConsentConfirmed) {
                            enr.consentStatus = 'GRANTED';
                          }
                          enr.status = 'AWAITING_PHYSICAL_ENROLLMENT';
                          enr.deviceEnrollmentStatus = 'AWAITING_PHYSICAL';
                          enr.faceEnrollmentStatus = 'PENDING';
                          enr.failureReason = '';
                          enr.deviceUserSyncError = '';
                          await enr.save();
                        }

                        const syncRes = await syncEnrollmentDeviceUser({
                          enrollment: enr,
                          device: dev,
                          subject: emp,
                          adminUser: { _id: actorUserId || emp._id, role: 'ADMIN', tenantId },
                          forceRetry: Boolean(wasRevokedOrStale),
                          remoteAdapter: admsRemoteAdapter,
                        });
                        if (syncRes?.job?.status === 'FAILED') {
                          syncErrorMsg = syncRes.job.failureReason || 'Device sync failed.';
                        }
                      } catch (syncErr) {
                        syncErrorMsg = syncErr.message || 'Biometric device sync failed.';
                      }
                    }
                    if (syncErrorMsg) {
                      emp.biometricEnrollmentStatus = 'ERROR';
                      emp.biometricError = syncErrorMsg;
                      await emp.save().catch(() => {});
                      rec.previousSnapshot = { ...(rec.previousSnapshot || {}), biometricSyncError: syncErrorMsg };
                    }
                  }
                }
               } catch (bioErr) {
                 emp.biometricEnrollmentStatus = 'ERROR';
                 emp.biometricError = bioErr.message || 'Biometric preparation failed.';
                 await emp.save().catch(() => {});
                 rec.previousSnapshot = { ...(rec.previousSnapshot || {}), biometricSyncError: emp.biometricError, biometricError: emp.biometricError };
               }
              }
            }
          } else if (category === 'TRAINERS') {
            // Do not import passwords; create PENDING_ACTIVATION user + TrainerProfile
            const existingUser = await User.findOne({ email: d.email }).lean();
            if (existingUser) throw new Error(`Trainer email "${d.email}" already exists.`);
            const entitlementService = require('./saasUsageEntitlementService');
            const mtRes = await entitlementService.assertWithinPlanLimit(tenantId, 'trainers', { increment: true });
            const mtReservationId = mtRes?.reservationId || null;
            let tp;
            try {
              const u = await User.create({
                tenantId,
                branchId: destBranchId,
                name: d.fullName,
                email: d.email,
                phone: d.phone,
                password: crypto.randomBytes(24).toString('hex'),
                role: 'TRAINER',
                status: 'PENDING_ACTIVATION',
              });
              tp = await TrainerProfile.create({
                tenantId,
                branchId: destBranchId,
                userId: u._id,
                biometricUserId: d.biometricPin || '',
                employmentStatus: d.employmentStatus || 'FULL_TIME',
              });
              if (mtReservationId) await entitlementService.commitReservation(mtReservationId, tenantId, 'migrationTrainer');
            } catch (trErr) {
              await entitlementService.releaseReservedSlot(
                tenantId,
                'trainers',
                1,
                mtReservationId ? { reservationId: mtReservationId } : {}
              ).catch(() => {});
              throw trErr;
            }
            rec.createdTargetModel = 'TrainerProfile';
            rec.createdTargetId = tp._id;
          }

          queueStagingUpdate(rec._id, {
            executionStatus: 'PROCESSED',
            ...(rec.createdTargetModel ? { createdTargetModel: rec.createdTargetModel } : {}),
            ...(rec.createdTargetId ? { createdTargetId: rec.createdTargetId } : {}),
            ...(rec.previousSnapshot ? { previousSnapshot: rec.previousSnapshot } : {}),
          });
          batchSucceeded += 1;
        } catch (rowErr) {
          const classified = classifyStagingFailure({ errorMessage: rowErr.message, record: rec });
          queueStagingUpdate(rec._id, {
            executionStatus: 'FAILED',
            executionError: classified.failureReason,
            affectedField: classified.affectedField,
            suggestedResolution: classified.suggestedResolution,
            retryEligible: classified.retryEligible,
          });
          batchFailed += 1;
          if (batchErrors.length < 10) batchErrors.push(`Row ${rec.rowIndex + 1} (${category}): ${rowErr.message}`);
        }
      };

      // Phase 2 Hybrid Execution Strategy:
      // - Fast path: bulk insertMany / bulkWrite for clean new members with pre-validated unique numeric IDs
      // - Safe path: bounded worker pool for existing matches, conflicts, skips, updates, and concurrent 11000 fallbacks
      if (category === 'MEMBERS' && batch.length > 1) {
        const fastPathEntries = [];
        const safePathRecs = [];
        const batchClaimedIds = new Set();
        const nowTs = new Date();

        for (const rec of batch) {
          const d = rec.normalizedData || {};
          const rawId = String(
            rec.resolvedIdentifiers?.gymosMemberId || d.proposedGymosId || d.legacyMemberId || d.biometricPin || ''
          ).trim();
          const isNumericValid =
            memberIdService.isValidNumericMemberId(rawId) && !memberIdService.isReservedMemberId(rawId);
          const canFastPath =
            rec.resolutionAction === 'CREATE_NEW' &&
            !rec.matchedClientProfileId &&
            isNumericValid &&
            (!knownOccupiedIds || !knownOccupiedIds.has(rawId)) &&
            !batchClaimedIds.has(rawId);

          if (!canFastPath) {
            safePathRecs.push(rec);
            continue;
          }

          // Check plan availability in memory (only fast-path if plan already exists or no membership payload)
          const rawStartDate = d.startDate || d.joiningDate || null;
          const rawExpiryDate = d.expiryDate || null;
          const hasMembershipPayload = Boolean(
            d.planName || (rawStartDate && rawExpiryDate) || (rawExpiryDate && d.membershipDuration)
          );
          let resolvedPlan = null;
          let skipPlan = false;
          if (hasMembershipPayload) {
            const effectivePlanInput = String(d.planName || 'Imported Membership').trim().replace(/\s+/g, ' ');
            const normPlanKey = effectivePlanInput.toUpperCase();
            const planCfg =
              session.config?.planMappings?.[normPlanKey] ||
              (d.planName ? session.config?.planMappings?.[d.planName] : null);
            skipPlan = Boolean(planCfg && typeof planCfg === 'object' && planCfg.action === 'SKIP');
            if (!skipPlan) {
              if (typeof planCfg === 'string') {
                resolvedPlan = plans.find((p) => String(p._id) === planCfg) || null;
              } else if (planCfg && typeof planCfg === 'object' && planCfg.targetPlanId) {
                resolvedPlan = plans.find((p) => String(p._id) === String(planCfg.targetPlanId)) || null;
              }
              if (!resolvedPlan) {
                const targetName =
                  (planCfg && typeof planCfg === 'object' && planCfg.targetPlanName) || effectivePlanInput;
                resolvedPlan = planByName.get(targetName.toLowerCase()) || null;
              }
              // Unknown plan -> safe path creates plan safely once and caches it
              if (!resolvedPlan) {
                safePathRecs.push(rec);
                continue;
              }
            }
          }

          batchClaimedIds.add(rawId);
          const profileId = new mongoose.Types.ObjectId();
          const recordBranchId = resolveTargetBranchId(d);
          const recordTrainerUserId = resolveTargetTrainerUserId(d);
          const resolvedFullName = d.fullName || [d.firstName, d.lastName].filter(Boolean).join(' ').trim();
          const biometricMode = session.config?.biometricMode || 'MEMBER_ONLY';
          const rawPin = String(rec.resolvedIdentifiers?.biometricPin || d.biometricPin || d.proposedBiometricPin || '').trim();
          const effectivePin =
            rawPin ||
            (biometricMode === 'SAME_AS_MEMBER_ID' && memberIdService.isValidNumericMemberId(rawId) ? rawId : '');
          const extraMeta = {
            ...(d.stagedMetadata || {}),
            ...(d.externalBranchRef ? { externalBranchRef: d.externalBranchRef } : {}),
            ...(d.trainerName && !recordTrainerUserId ? { unresolvedTrainerName: d.trainerName } : {}),
          };

          const clientDoc = {
            _id: profileId,
            tenantId,
            branchId: recordBranchId,
            clientId: rawId,
            legacyMemberId: d.legacyMemberId || rawId,
            memberIdSource: 'LEGACY_RETAINED',
            idReconciliationStatus: !effectivePin || effectivePin === rawId ? 'UNIFIED' : 'LEGACY_MISMATCH',
            name: resolvedFullName,
            phone: d.phone || '',
            alternatePhone: d.alternatePhone || '',
            email: d.email || '',
            gender: d.gender || '',
            dateOfBirth: d.dateOfBirth || null,
            joiningDate: d.joiningDate || d.startDate || nowTs,
            address: d.address || '',
            emergencyContactName: d.emergencyContactName || '',
            emergencyContact: d.emergencyContact || '',
            memberGroup: d.group || '',
            trainerId: recordTrainerUserId || null,
            trainingPreference: recordTrainerUserId ? 'PERSONAL_TRAINER' : 'SELF_TRAINED',
            notes: [d.remark || '', d.trainerName && !recordTrainerUserId ? `Trainer: ${d.trainerName}` : ''].filter(Boolean).join(' | '),
            biometricMappingStatus: effectivePin || rawId ? 'MAPPED' : 'PENDING_BIOMETRIC_MAPPING',
            migrationMetadata: Object.keys(extraMeta).length > 0 ? extraMeta : null,
            status: d.status || 'ACTIVE',
            registrationSource: 'ADMIN_REGISTERED',
            accountAccessStatus: 'NOT_CREATED',
            isDeleted: false,
            createdAt: nowTs,
            updatedAt: nowTs,
          };

          let membershipDoc = null;
          if (hasMembershipPayload && !skipPlan && resolvedPlan) {
            const fallbackDays = Number(d.membershipDuration || resolvedPlan.durationDays || 30);
            const resolvedStartDate = rawStartDate
              ? new Date(rawStartDate)
              : rawExpiryDate
                ? new Date(new Date(rawExpiryDate).getTime() - fallbackDays * 86400000)
                : null;
            const resolvedExpiryDate = rawExpiryDate
              ? new Date(rawExpiryDate)
              : resolvedStartDate
                ? new Date(resolvedStartDate.getTime() + fallbackDays * 86400000)
                : null;
            if (
              resolvedStartDate &&
              resolvedExpiryDate &&
              !Number.isNaN(resolvedStartDate.getTime()) &&
              !Number.isNaN(resolvedExpiryDate.getTime())
            ) {
              const isExpiredByDate = resolvedExpiryDate < nowTs;
              let memStatus = d.membershipStatus || (isExpiredByDate ? 'EXPIRED' : 'ACTIVE');
              if (isExpiredByDate && memStatus === 'ACTIVE') memStatus = 'EXPIRED';
              const memDuration =
                d.membershipDuration ||
                Math.max(1, Math.round((resolvedExpiryDate.getTime() - resolvedStartDate.getTime()) / 86400000) || resolvedPlan.durationDays || 30);
              const fin = buildMigratedMembershipFinancials(d, resolvedPlan, { defaultPaidToAmount: false });
              const memCanonicalKey = rec.sourceIdentityKey || rec.fingerprint;
              const memIdempotencyKey = memCanonicalKey ? `mig-mem:${profileId}:${memCanonicalKey}` : undefined;
              membershipDoc = {
                _id: new mongoose.Types.ObjectId(),
                tenantId,
                branchId: recordBranchId,
                clientProfileId: profileId,
                userId: null,
                planId: resolvedPlan._id,
                planName: resolvedPlan.name,
                startDate: resolvedStartDate,
                expiryDate: resolvedExpiryDate,
                durationDays: memDuration,
                status: memStatus,
                trainerId: recordTrainerUserId || null,
                trainingPreference: recordTrainerUserId ? 'PERSONAL_TRAINER' : 'SELF_TRAINED',
                paymentMethod: d.paymentMethod || 'CASH',
                ...(memIdempotencyKey ? { idempotencyKey: memIdempotencyKey } : {}),
                ...fin,
                createdAt: nowTs,
                updatedAt: nowTs,
              };
            }
          }

          fastPathEntries.push({
            rec,
            rawId,
            effectivePin,
            clientDoc,
            membershipDoc,
            recordBranchId,
          });
        }

        // Execute bulk fast-path writes inside an atomic MongoDB transaction when supported.
        // If the transaction aborts (e.g. concurrent E11000 or transient error), MongoDB rolls back
        // all partial writes and the entire slice falls back cleanly to the safe worker pool.
        if (fastPathEntries.length > 0) {
          let txSucceeded = false;
          const reservationOps = [];
          const membershipDocs = [];
          const mappingOps = [];
          const enrollmentOps = [];
          const outboxOps = [];

          for (const entry of fastPathEntries) {
            const numVal = Number(entry.rawId);
            reservationOps.push({
              updateOne: {
                filter: { tenantId, numericId: entry.rawId },
                update: {
                  $set: {
                    tenantId,
                    numericId: entry.rawId,
                    numericValue: numVal,
                    subjectType: 'CLIENT',
                    status: 'COMMITTED',
                    targetId: entry.clientDoc._id,
                    quarantineReason: '',
                    quarantinedAt: null,
                    updatedAt: nowTs,
                  },
                  $setOnInsert: { createdAt: nowTs },
                },
                upsert: true,
              },
            });
            if (entry.membershipDoc) membershipDocs.push(entry.membershipDoc);
            if (session.config?.syncBiometricsAfterMigration !== false && selectedIdSet.size > 0) {
              const pinToMap = entry.effectivePin || entry.rawId;
              const branchIdStr = String(entry.recordBranchId);
              for (const targetDevice of devices) {
                if (!selectedIdSet.has(String(targetDevice._id))) continue;
                if (String(targetDevice.branchId) !== branchIdStr || targetDevice.isActive === false) continue;
                mappingOps.push({
                  updateOne: {
                    filter: { deviceId: targetDevice._id, biometricUserId: pinToMap },
                    update: {
                      $setOnInsert: {
                        tenantId,
                        biometricUserId: pinToMap,
                        subjectType: 'CLIENT',
                        clientProfileId: entry.clientDoc._id,
                        deviceId: targetDevice._id,
                        branchId: targetDevice.branchId || destBranchId,
                        status: 'ACTIVE',
                        mappingType: pinToMap === entry.rawId ? 'UNIFIED' : 'LEGACY_MISMATCH',
                        createdAt: nowTs,
                        updatedAt: nowTs,
                      },
                    },
                    upsert: true,
                  },
                });
                enrollmentOps.push({
                  updateOne: {
                    filter: { clientProfileId: entry.clientDoc._id, branchId: targetDevice.branchId || destBranchId },
                    update: {
                      $setOnInsert: {
                        tenantId,
                        subjectType: 'CLIENT',
                        clientProfileId: entry.clientDoc._id,
                        branchId: targetDevice.branchId || destBranchId,
                        assignedDeviceId: targetDevice._id,
                        biometricUserId: pinToMap,
                        enrollmentOrigin: entry.effectivePin ? 'MIGRATED_EXISTING' : 'MIGRATED_NEW',
                        existingEnrollmentVerificationStatus: 'UNKNOWN',
                        status: entry.effectivePin ? 'EXISTING_ENROLLMENT_AWAITING_VERIFICATION' : 'AWAITING_PHYSICAL_ENROLLMENT',
                        deviceEnrollmentStatus: 'AWAITING_PHYSICAL',
                        faceEnrollmentStatus: 'NOT_ENROLLED',
                        fingerprintEnrollmentStatus: 'NOT_ENROLLED',
                        consentStatus: 'PENDING',
                        accessState: 'PENDING',
                        mappingType: pinToMap === entry.rawId ? 'UNIFIED' : 'LEGACY_MISMATCH',
                        createdAt: nowTs,
                        updatedAt: nowTs,
                      },
                    },
                    upsert: true,
                  },
                });
                const idempotencyKey = `mig-bio-prov:${String(session._id)}:${String(targetDevice._id)}:CLIENT:${String(entry.clientDoc._id)}:${pinToMap}`;
                outboxOps.push({
                  updateOne: {
                    filter: {
                      tenantId,
                      eventType: 'MIGRATION_BIOMETRIC_PROVISION',
                      idempotencyKey,
                    },
                    update: {
                      $setOnInsert: {
                        tenantId,
                        eventType: 'MIGRATION_BIOMETRIC_PROVISION',
                        entityType: 'ClientProfile',
                        entityId: entry.clientDoc._id,
                        idempotencyKey,
                        payload: {
                          sessionId: String(session._id),
                          subjectType: 'CLIENT',
                          clientProfileId: String(entry.clientDoc._id),
                          branchId: String(targetDevice.branchId || destBranchId),
                          deviceId: String(targetDevice._id),
                          biometricUserId: pinToMap,
                          actorUserId: actorUserId ? String(actorUserId) : null,
                        },
                        status: 'PENDING',
                        attemptCount: 0,
                        maxAttempts: 5,
                        nextRetryAt: nowTs,
                        leaseExpiresAt: null,
                        lockedBy: '',
                        lastError: '',
                        completedAt: null,
                        createdAt: nowTs,
                        updatedAt: nowTs,
                      },
                    },
                    upsert: true,
                  },
                });
              }
            }
          }

          const activeSlotCountNeeded = membershipDocs.filter(
            (m) => m.status === 'ACTIVE' && m.expiryDate && new Date(m.expiryDate) > nowTs
          ).length;
          const entitlementService = require('./saasUsageEntitlementService');
          let reservedFastPathSlots = 0;
          let fastPathReservationId = null;
          let quotaBlocked = false;
          if (activeSlotCountNeeded > 0) {
            try {
              const fpRes = await entitlementService.assertWithinPlanLimit(tenantId, 'activeMembers', {
                increment: true,
                amount: activeSlotCountNeeded,
              });
              reservedFastPathSlots = activeSlotCountNeeded;
              fastPathReservationId = fpRes?.reservationId || null;
            } catch (quotaErr) {
              // Fall back to safe row-by-row path so expired/historical records still import and only excess active members fail
              quotaBlocked = true;
              for (const entry of fastPathEntries) safePathRecs.push(entry.rec);
            }
          }

          let mongoSession = null;
          if (!quotaBlocked) {
            try {
              mongoSession = await mongoose.startSession();
              await mongoSession.withTransaction(async () => {
                await ClientProfile.collection.insertMany(
                  fastPathEntries.map((e) => e.clientDoc),
                  { ordered: true, session: mongoSession }
                );
                if (reservationOps.length > 0) {
                  await IdentityReservation.collection.bulkWrite(reservationOps, { ordered: true, session: mongoSession });
                }
                if (membershipDocs.length > 0) {
                  await Membership.collection.insertMany(membershipDocs, { ordered: true, session: mongoSession });
                }
                if (mappingOps.length > 0) {
                  await BiometricUserMapping.collection.bulkWrite(mappingOps, { ordered: true, session: mongoSession });
                }
                if (enrollmentOps.length > 0) {
                  await BiometricEnrollment.collection.bulkWrite(enrollmentOps, { ordered: true, session: mongoSession });
                }
                if (outboxOps.length > 0) {
                  await OutboxEvent.collection.bulkWrite(outboxOps, { ordered: true, session: mongoSession });
                }
                if (fastPathReservationId) {
                  await entitlementService.commitReservation(
                    fastPathReservationId,
                    tenantId,
                    'migrationFastPathBatch',
                    { session: mongoSession }
                  );
                }
              });
              txSucceeded = true;
            } catch (txErr) {
              if (reservedFastPathSlots > 0) {
                await entitlementService.releaseReservedSlot(
                  tenantId,
                  'activeMembers',
                  reservedFastPathSlots,
                  fastPathReservationId ? { reservationId: fastPathReservationId } : {}
                ).catch(() => {});
              }
              if (batchErrors.length < 10) {
                batchErrors.push(`Fast-path txn aborted (falling back to safe path): ${txErr?.message || 'unknown'}`);
              }
              for (const entry of fastPathEntries) safePathRecs.push(entry.rec);
            } finally {
              if (mongoSession) await mongoSession.endSession().catch(() => {});
            }
          }

          if (txSucceeded) {
            totalCommittedOutboxEvents += outboxOps.length;
            for (const entry of fastPathEntries) {
              const numVal = Number(entry.rawId);
              if (numVal > batchMaxNumeric) batchMaxNumeric = numVal;
              if (knownOccupiedIds) knownOccupiedIds.add(entry.rawId);
              queueStagingUpdate(entry.rec._id, {
                executionStatus: 'PROCESSED',
                createdTargetModel: 'ClientProfile',
                createdTargetId: entry.clientDoc._id,
                ...(entry.membershipDoc
                  ? { previousSnapshot: { ...(entry.rec.previousSnapshot || {}), createdMembershipId: entry.membershipDoc._id } }
                  : {}),
              });
              batchSucceeded += 1;
            }
          }
        }

        // Process remaining complex/conflicting/fallback rows through the safe bounded worker pool
        if (safePathRecs.length > 0) {
          let nextIdx = 0;
          const workerCount = Math.min(BATCH_CONCURRENCY, safePathRecs.length);
          await Promise.all(
            Array.from({ length: workerCount }, async () => {
              while (nextIdx < safePathRecs.length) {
                const curIdx = nextIdx;
                nextIdx += 1;
                await runBatchWorker(safePathRecs[curIdx]);
              }
            })
          );
        }
      } else {
        for (const rec of batch) {
          await runBatchWorker(rec);
        }
      }
      }

      if (batchMaxNumeric > 0) {
        await memberIdService.advanceMemberIdSequence({ tenantId, minSequence: batchMaxNumeric }).catch(() => {});
      }

      if (stagingUpdates.length > 0) {
        await MigrationStagingRecord.bulkWrite(stagingUpdates, { ordered: false });
      }

      // Persist durable checkpoint only if this worker still holds the fencing token
      const updated = await MigrationSession.findOneAndUpdate(
        {
          _id: session._id,
          tenantId,
          'executionLease.ownerId': ownerId,
          'executionLease.fencingToken': fencingToken,
        },
        {
          $inc: {
            'progress.processed': batchSucceeded + batchFailed + batchSkipped,
            'progress.succeeded': batchSucceeded,
            'progress.failed': batchFailed,
            'progress.skipped': batchSkipped,
            'progress.lastCheckpointBatch': 1,
            'totals.processedRecords': batchSucceeded + batchFailed + batchSkipped,
            'totals.successfulRecords': batchSucceeded,
            'totals.failedRecords': batchFailed,
            'totals.skippedRecords': batchSkipped,
          },
          $set: {
            'progress.stage': `IMPORTING_${category}`,
            'executionLease.heartbeatAt': new Date(),
            'executionLease.expiresAt': new Date(Date.now() + LEASE_DURATION_MS),
            ...(batchErrors.length > 0 ? { 'progress.recentErrors': batchErrors } : {}),
          },
        },
        { returnDocument: 'after' }
      ).lean();

      if (!updated) {
        const err = new Error('Execution lease lost or superseded by another worker.');
        err.statusCode = 409;
        throw err;
      }

      emitMigrationProgress(tenantId, session._id, updated.progress);
    }
  }

  // Ensure no VALID/PENDING row in an unhandled category (e.g., INVOICES/REFUNDS/FINANCIAL_COMBINED in a unified session)
  // is ever silently skipped or left unaccounted for.
  const handledCategories = [...CATEGORY_ORDER, 'ACTIVE_MEMBERS', 'ALL_MEMBERS'];
  const unhandledAgg = await MigrationStagingRecord.aggregate([
    {
      $match: {
        sessionId: session._id,
        tenantId,
        category: { $nin: handledCategories },
        validationStatus: 'VALID',
        executionStatus: 'PENDING',
      },
    },
    { $group: { _id: '$category', count: { $sum: 1 } } },
  ]);
  for (const row of unhandledAgg) {
    const cat = String(row._id || 'UNKNOWN');
    const count = Number(row.count || 0);
    if (count <= 0) continue;
    await MigrationStagingRecord.updateMany(
      {
        sessionId: session._id,
        tenantId,
        category: cat,
        validationStatus: 'VALID',
        executionStatus: 'PENDING',
      },
      {
        $set: {
          executionStatus: 'FAILED',
          executionError: `Category "${cat}" requires the dedicated Finance Migration workflow and cannot be executed in a unified Members session.`,
          retryEligible: false,
        },
      }
    );
    await MigrationSession.updateOne(
      { _id: session._id, tenantId, 'executionLease.ownerId': ownerId, 'executionLease.fencingToken': fencingToken },
      {
        $inc: {
          'progress.processed': count,
          'progress.failed': count,
          'totals.processedRecords': count,
          'totals.failedRecords': count,
        },
      }
    );
  }

  // Post-reconciliation biometric access evaluation:
  // Enqueue durable MEMBER_BIOMETRIC_ACCESS_SYNC events for every member affected by imported MEMBERSHIPS
  // (covers incremental membership imports & prevents premature VALID assignment before reconciliation completes).
  if (affectedMembershipClientIds.size > 0 && session.config?.syncBiometricsAfterMigration !== false) {
    const nowTs = new Date();
    const accessSyncOps = Array.from(affectedMembershipClientIds).map((clientIdStr) => {
      const idempotencyKey = `mig-bio-access:${String(session._id)}:${clientIdStr}`;
      return {
        updateOne: {
          filter: {
            tenantId,
            eventType: 'MEMBER_BIOMETRIC_ACCESS_SYNC',
            idempotencyKey,
          },
          update: {
            $setOnInsert: {
              tenantId,
              eventType: 'MEMBER_BIOMETRIC_ACCESS_SYNC',
              entityType: 'ClientProfile',
              entityId: new mongoose.Types.ObjectId(clientIdStr),
              idempotencyKey,
              payload: {
                sessionId: String(session._id),
                clientId: clientIdStr,
                branchId: destBranchId ? String(destBranchId) : null,
                reason: 'MIGRATION_MEMBERSHIP_RECONCILED',
                triggeredBy: actorUserId ? String(actorUserId) : null,
              },
              status: 'PENDING',
              attemptCount: 0,
              maxAttempts: 5,
              nextRetryAt: nowTs,
              leaseExpiresAt: null,
              lockedBy: '',
              lastError: '',
              completedAt: null,
              createdAt: nowTs,
              updatedAt: nowTs,
            },
          },
          upsert: true,
        },
      };
    });
    if (accessSyncOps.length > 0) {
      await OutboxEvent.collection.bulkWrite(accessSyncOps, { ordered: false }).catch(() => {});
      totalCommittedOutboxEvents += accessSyncOps.length;
    }
  }

  // Trigger durable background biometric provisioning & access sync ONCE after all DB batches finish
  // so outbox writes never compete with bulk migration inserts.
  if (totalCommittedOutboxEvents > 0) {
    scheduleMigrationBiometricOutboxDispatch({
      tenantId,
      expectedCount: totalCommittedOutboxEvents,
    });
  }

  // Post-execution database & financial reconciliation
  const [totalStagingCount, processedCount, failedCount, skippedCount, excludedCount, createdPaymentRecs] = await Promise.all([
    MigrationStagingRecord.countDocuments({ sessionId: session._id, tenantId }),
    MigrationStagingRecord.countDocuments({ sessionId: session._id, tenantId, executionStatus: 'PROCESSED' }),
    MigrationStagingRecord.countDocuments({ sessionId: session._id, tenantId, executionStatus: 'FAILED' }),
    MigrationStagingRecord.countDocuments({ sessionId: session._id, tenantId, executionStatus: 'SKIPPED' }),
    MigrationStagingRecord.countDocuments({
      sessionId: session._id,
      tenantId,
      executionStatus: 'PENDING',
      validationStatus: { $in: ['DUPLICATE', 'INVALID', 'SKIPPED'] },
    }),
    MigrationStagingRecord.find({
      sessionId: session._id,
      tenantId,
      category: 'PAYMENTS',
      executionStatus: 'PROCESSED',
      createdTargetId: { $ne: null },
    })
      .select('createdTargetId normalizedData')
      .lean(),
  ]);

  let financialDiscrepancy = 0;
  if (createdPaymentRecs.length > 0) {
    const destPayments = await Payment.find({
      tenantId,
      _id: { $in: createdPaymentRecs.map((r) => r.createdTargetId) },
    })
      .select('amount refundedAmount')
      .lean();
    const expectedSum = createdPaymentRecs.reduce((s, r) => s + Number(r.normalizedData?.amount || 0), 0);
    const actualSum = destPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
    financialDiscrepancy = Math.round((expectedSum - actualSum) * 100) / 100;
  }

  const biometricSyncSummary = await computeSessionBiometricSyncSummary({ sessionId: session._id, tenantId });
  const isEmptyExecution = processedCount === 0 && failedCount === 0 && skippedCount === 0;
  const finalStatus = isEmptyExecution
    ? 'FAILED'
    : failedCount > 0 || Math.abs(financialDiscrepancy) > 0.01
      ? processedCount > 0
        ? 'PARTIALLY_COMPLETED'
        : 'FAILED'
      : 'COMPLETED';
  const finalStage = isEmptyExecution
    ? 'EMPTY_MIGRATION'
    : biometricSyncSummary.queued > 0 || biometricSyncSummary.synchronizing > 0
      ? 'BIOMETRIC_SYNC_PENDING'
      : finalStatus;

  const finalized = await MigrationSession.findOneAndUpdate(
    { _id: session._id, tenantId },
    {
      $set: {
        status: finalStatus,
        'progress.stage': finalStage,
        'progress.total': totalStagingCount,
        'progress.processed': processedCount + failedCount + skippedCount,
        'progress.succeeded': processedCount,
        'progress.failed': failedCount,
        'progress.skipped': skippedCount,
        ...(session.previewSummary && typeof session.previewSummary === 'object'
          ? { 'previewSummary.excludedCount': excludedCount }
          : { previewSummary: { excludedCount } }),
        'progress.completedAt': new Date(),
        'executionLease.ownerId': null,
        'executionLease.expiresAt': null,
        biometricSyncSummary,
        reconciliationReport: {
          verifiedAt: new Date().toISOString(),
          processedCount,
          failedCount,
          skippedCount,
          financialDiscrepancy,
        },
      },
      $push: {
        auditLogs: {
          action: 'MIGRATION_EXECUTION_FINISHED',
          actorUserId,
          timestamp: new Date(),
          details: { finalStatus, processedCount, failedCount, skippedCount, financialDiscrepancy },
        },
      },
    },
    { returnDocument: 'after' }
  );

  emitMigrationProgress(tenantId, session._id, finalized.progress);
  dashboardCache.invalidateAdminDashboards(tenantId);
  try {
    const { recordAuditEvent } = require('./employeeAuditService');
    await recordAuditEvent({
      tenantId,
      actor: actorUserId ? { _id: actorUserId } : null,
      branchId: session.branchId || null,
      module: 'MEMBERS',
      action: finalStatus === 'FAILED' ? 'MIGRATION_FAILED' : 'MIGRATION_COMPLETED',
      targetEntity: 'MigrationSession',
      targetId: String(session._id),
      entityName: session.sourceFileName || session.migrationType || 'Migration',
      newState: {
        status: finalStatus,
        processedCount,
        failedCount,
        skippedCount,
        financialDiscrepancy,
      },
      reason: `Migration execution finished (${finalStatus})`,
    });
  } catch (_) {
    // non-blocking audit write
  }
  return finalized;
};

/**
 * Previews rollback eligibility and detects post-migration operational dependencies.
 */
const previewMigrationRollback = async ({ sessionId, tenantId }) => {
  const session = await MigrationSession.findOne({ _id: sessionId, tenantId }).lean();
  if (!session) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }

  const createdRecords = await MigrationStagingRecord.find({
    sessionId: session._id,
    tenantId,
    executionStatus: 'PROCESSED',
    createdTargetId: { $ne: null },
  }).lean();

  const createdIdsSet = new Set(
    createdRecords.flatMap((r) =>
      [r.createdTargetId, r.previousSnapshot?.createdMembershipId].filter(Boolean).map((id) => String(id))
    )
  );
  const createdClientIds = createdRecords
    .filter((r) => r.createdTargetModel === 'ClientProfile')
    .map((r) => r.createdTargetId);

  let blockedClientCount = 0;
  if (createdClientIds.length > 0) {
    const [postAtt, postPay, postMem, postEnr] = await Promise.all([
      Attendance.find({ tenantId, clientProfileId: { $in: createdClientIds } }).select('clientProfileId').lean(),
      Payment.find({ tenantId, clientProfileId: { $in: createdClientIds } }).select('clientProfileId _id').lean(),
      Membership.find({ tenantId, clientProfileId: { $in: createdClientIds } }).select('clientProfileId _id').lean(),
      BiometricEnrollment.find({
        tenantId,
        clientProfileId: { $in: createdClientIds },
        $or: [{ consentStatus: 'GRANTED' }, { status: 'ENROLLED' }, { existingEnrollmentVerificationStatus: 'VERIFIED' }],
      })
        .select('clientProfileId')
        .lean(),
    ]);
    const blockedSet = new Set();
    for (const a of postAtt) {
      if (!createdIdsSet.has(String(a._id))) blockedSet.add(String(a.clientProfileId));
    }
    for (const p of postPay) {
      if (!createdIdsSet.has(String(p._id))) blockedSet.add(String(p.clientProfileId));
    }
    for (const m of postMem) {
      if (!createdIdsSet.has(String(m._id))) blockedSet.add(String(m.clientProfileId));
    }
    for (const e of postEnr) {
      blockedSet.add(String(e.clientProfileId));
    }
    blockedClientCount = blockedSet.size;
  }

  const countsByModel = {};
  for (const r of createdRecords) {
    countsByModel[r.createdTargetModel] = (countsByModel[r.createdTargetModel] || 0) + 1;
  }

  return {
    sessionId: String(session._id),
    eligibleForRollback: createdRecords.length,
    blockedClientsWithPostMigrationActivity: blockedClientCount,
    countsByModel,
    note: 'Pre-existing records and physical biometric device users/templates are never deleted during rollback.',
  };
};

const executeMigrationRollback = async ({ sessionId, tenantId, actorUserId }) => {
  const session = await MigrationSession.findOne({ _id: sessionId, tenantId });
  if (!session) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }

  assertValidTransition(session.status, 'ROLLBACK_IN_PROGRESS');
  const preview = await previewMigrationRollback({ sessionId, tenantId });
  if (preview.blockedClientsWithPostMigrationActivity > 0) {
    const err = new Error(
      `Rollback blocked: ${preview.blockedClientsWithPostMigrationActivity} imported member(s) have accumulated post-migration attendance or payments.`
    );
    err.statusCode = 409;
    throw err;
  }

  session.status = 'ROLLBACK_IN_PROGRESS';
  await session.save();

  const records = await MigrationStagingRecord.find({
    sessionId: session._id,
    tenantId,
    executionStatus: 'PROCESSED',
    createdTargetId: { $ne: null },
  });

  const modelMap = {
    ClientProfile,
    Membership,
    Attendance,
    Employee,
    TrainerProfile,
    Payment,
  };

  let rolledBackCount = 0;
  for (const r of records) {
    const Model = modelMap[r.createdTargetModel];
    if (Model && r.createdTargetId) {
      await Model.deleteOne({ _id: r.createdTargetId, tenantId });
      if (r.createdTargetModel === 'ClientProfile') {
        await BiometricUserMapping.deleteMany({ clientProfileId: r.createdTargetId, tenantId });
        await BiometricEnrollment.deleteMany({ clientProfileId: r.createdTargetId, tenantId });
      }
      if (r.previousSnapshot?.createdMembershipId) {
        await Membership.deleteOne({ _id: r.previousSnapshot.createdMembershipId, tenantId });
      }
      r.executionStatus = 'ROLLED_BACK';
      await r.save();
      rolledBackCount += 1;
    }
  }

  session.status = 'ROLLED_BACK';
  session.rollback = {
    rolledBackBy: actorUserId,
    rolledBackAt: new Date(),
    summary: { rolledBackCount },
  };
  session.auditLogs.push({
    action: 'MIGRATION_ROLLED_BACK',
    actorUserId,
    timestamp: new Date(),
    details: { rolledBackCount },
  });
  await session.save();
  dashboardCache.invalidateAdminDashboards(tenantId);
  try {
    const { recordAuditEvent } = require('./employeeAuditService');
    await recordAuditEvent({
      tenantId,
      actor: actorUserId ? { _id: actorUserId } : null,
      branchId: session.branchId || null,
      module: 'MEMBERS',
      action: 'MIGRATION_ROLLED_BACK',
      targetEntity: 'MigrationSession',
      targetId: String(session._id),
      entityName: session.sourceFileName || session.migrationType || 'Migration',
      newState: { rolledBackCount },
      reason: `Migration rolled back (${rolledBackCount} records)`,
      severity: 'SENSITIVE',
    });
  } catch (_) {
    // non-blocking audit write
  }

  return { rolledBack: true, rolledBackCount, session };
};

const computeSessionBiometricSyncSummary = async ({ sessionId, tenantId }) => {
  const [clientRecs, employeeRecs] = await Promise.all([
    MigrationStagingRecord.find({
      sessionId,
      tenantId,
      executionStatus: 'PROCESSED',
      createdTargetModel: 'ClientProfile',
      createdTargetId: { $ne: null },
    })
      .select('createdTargetId')
      .lean(),
    MigrationStagingRecord.find({
      sessionId,
      tenantId,
      executionStatus: 'PROCESSED',
      createdTargetModel: 'Employee',
      createdTargetId: { $ne: null },
    })
      .select('createdTargetId')
      .lean(),
  ]);

  const clientIds = clientRecs.map((r) => r.createdTargetId);
  const employeeIds = employeeRecs.map((r) => r.createdTargetId);
  if (clientIds.length === 0 && employeeIds.length === 0) {
    return {
      totalAssociations: 0,
      queued: 0,
      processing: 0,
      synchronizing: 0,
      acknowledged: 0,
      failed: 0,
      existingRetained: 0,
      physicalEnrollmentRequired: 0,
      unknownEnrollmentStatus: 0,
      identityReconciliationRequired: 0,
      status: 'NOT_STARTED',
    };
  }

  const orTargetFilter = [
    ...(clientIds.length > 0 ? [{ clientProfileId: { $in: clientIds } }] : []),
    ...(employeeIds.length > 0 ? [{ employeeId: { $in: employeeIds } }] : []),
  ];

  const [mappingDocs, rawSyncJobs, enrollments, outboxCounts] = await Promise.all([
    BiometricUserMapping.find({ tenantId, status: 'ACTIVE', $or: orTargetFilter })
      .select('deviceId biometricUserId subjectType clientProfileId employeeId')
      .lean(),
    BiometricDeviceSyncJob.find({ tenantId, $or: orTargetFilter })
      .select('deviceId biometricUserId status responseStatus attemptCount createdAt updatedAt')
      .sort({ updatedAt: -1, createdAt: -1 })
      .lean(),
    BiometricEnrollment.find({ tenantId, $or: orTargetFilter })
      .select('status enrollmentOrigin existingEnrollmentVerificationStatus faceEnrollmentStatus fingerprintEnrollmentStatus')
      .lean(),
    OutboxEvent.aggregate([
      {
        $match: {
          tenantId: new mongoose.Types.ObjectId(tenantId),
          eventType: 'MIGRATION_BIOMETRIC_PROVISION',
          'payload.sessionId': String(sessionId),
        },
      },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]).catch(() => []),
  ]);

  const outboxByStatus = {};
  for (const row of outboxCounts || []) {
    outboxByStatus[row._id] = row.count;
  }
  const outboxPending = outboxByStatus.PENDING || 0;
  const outboxProcessing = outboxByStatus.PROCESSING || 0;
  const outboxCompleted = outboxByStatus.COMPLETED || 0;
  const outboxDeadLetter = outboxByStatus.DEAD_LETTER || 0;

  // Deduplicate jobs per (deviceId, biometricUserId) so retries/historical commands never inflate counts
  const syncJobsByAssoc = new Map();
  for (const j of rawSyncJobs) {
    const key = `${String(j.deviceId || '')}:${String(j.biometricUserId || '').trim()}`;
    if (!syncJobsByAssoc.has(key)) {
      syncJobsByAssoc.set(key, j);
    }
  }
  const syncJobs = Array.from(syncJobsByAssoc.values());

  const mappings = mappingDocs.length;
  const missingJobAssociations = [];
  for (const m of mappingDocs) {
    const key = `${String(m.deviceId || '')}:${String(m.biometricUserId || '').trim()}`;
    if (!syncJobsByAssoc.has(key)) {
      missingJobAssociations.push({
        deviceId: m.deviceId,
        biometricUserId: m.biometricUserId,
        subjectType: m.subjectType || 'CLIENT',
        clientProfileId: m.clientProfileId || null,
        employeeId: m.employeeId || null,
      });
    }
  }
  const queued = syncJobs.filter((j) => j.status === 'PENDING' && Number(j.attemptCount || 0) === 0).length;
  const retrying = syncJobs.filter((j) => j.status === 'PENDING' && Number(j.attemptCount || 0) > 0).length;
  const processing = syncJobs.filter((j) => j.status === 'SENT').length;
  const acknowledgedOnly = syncJobs.filter((j) => j.status === 'ACKNOWLEDGED').length;
  const verified = syncJobs.filter((j) => j.status === 'VERIFIED').length;
  const acknowledged = acknowledgedOnly + verified;
  const failed = syncJobs.filter((j) => j.status === 'FAILED').length;
  const blocked = syncJobs.filter((j) =>
    ['IDENTITY_UNVERIFIED', 'IDENTITY_CONFLICT', 'PIN_MAPPING_CONFLICT'].includes(j.responseStatus)
  ).length;
  // Individual subject-device association reconciliation (replaces aggregate count subtraction)
  const unprocessed = missingJobAssociations.length;
  const isEnrolledPhysical = (e) =>
    e.faceEnrollmentStatus === 'ENROLLED' || e.fingerprintEnrollmentStatus === 'ENROLLED';
  const existingRetained = enrollments.filter(
    (e) =>
      e.enrollmentOrigin === 'MIGRATED_EXISTING' ||
      e.status === 'EXISTING_ENROLLMENT_VERIFIED' ||
      e.status === 'DEVICE_USER_READY' ||
      isEnrolledPhysical(e)
  ).length;
  const unknownEnrollmentStatus = enrollments.filter(
    (e) =>
      !isEnrolledPhysical(e) &&
      (e.status === 'EXISTING_ENROLLMENT_AWAITING_VERIFICATION' ||
        ['UNKNOWN', 'AWAITING_VERIFICATION_SCAN'].includes(e.existingEnrollmentVerificationStatus))
  ).length;
  const physicalEnrollmentRequired = enrollments.filter(
    (e) =>
      !isEnrolledPhysical(e) &&
      e.enrollmentOrigin !== 'MIGRATED_EXISTING' &&
      e.status !== 'EXISTING_ENROLLMENT_AWAITING_VERIFICATION' &&
      !['UNKNOWN', 'AWAITING_VERIFICATION_SCAN'].includes(e.existingEnrollmentVerificationStatus) &&
      ['AWAITING_PHYSICAL_ENROLLMENT', 'DEVICE_USER_READY'].includes(e.status)
  ).length;
  const identityReconciliationRequired = syncJobs.filter((j) =>
    ['IDENTITY_UNVERIFIED', 'IDENTITY_CONFLICT'].includes(j.responseStatus)
  ).length;

  let status = 'NOT_STARTED';
  if (mappings === 0 && syncJobs.length === 0 && outboxPending === 0 && outboxProcessing === 0) {
    status = 'NOT_STARTED';
  } else if ((failed > 0 || outboxDeadLetter > 0) && queued === 0 && processing === 0 && outboxPending === 0 && outboxProcessing === 0) {
    status = acknowledged > 0 || existingRetained > 0 ? 'PARTIAL_FAILURE' : 'FAILED';
  } else if (queued > 0 || processing > 0 || outboxPending > 0 || outboxProcessing > 0) {
    status = 'PENDING_SYNC';
  } else if (unprocessed > 0 || (acknowledged === 0 && existingRetained === 0 && mappings > 0)) {
    status = 'SYNC_INCOMPLETE';
  } else {
    status = 'COMPLETED';
  }

  return {
    totalAssociations: mappings,
    queued,
    retrying,
    processing,
    synchronizing: processing,
    acknowledged,
    acknowledgedOnly,
    verified,
    failed,
    blocked,
    unprocessed,
    missingJobAssociations: missingJobAssociations.slice(0, 25),
    outboxPending,
    outboxProcessing,
    outboxCompleted,
    outboxDeadLetter,
    existingRetained,
    physicalEnrollmentRequired,
    unknownEnrollmentStatus,
    identityReconciliationRequired,
    status,
  };
};

const activeBiometricRetrySessions = new Set();

const retrySessionBiometricSync = async ({ sessionId, tenantId, actorUserId = null }) => {
  const lockKey = `${String(tenantId)}:${String(sessionId)}`;
  if (activeBiometricRetrySessions.has(lockKey)) {
    const summary = await computeSessionBiometricSyncSummary({ sessionId, tenantId });
    return {
      alreadyInProgress: true,
      eligibleCount: summary.failed,
      acceptedCount: 0,
      rejectedCount: 0,
      retriedCount: 0,
      queued: summary.queued,
      processing: summary.processing,
      acknowledged: summary.acknowledged,
      failed: summary.failed,
      deviceStatuses: [],
      failureReasons: [],
      message: 'Synchronization retry is already in progress for this session.',
      biometricSyncSummary: summary,
    };
  }

  activeBiometricRetrySessions.add(lockKey);
  try {
    const sessionDoc = await MigrationSession.findOne({ _id: sessionId, tenantId })
      .select('config')
      .lean();
    const BridgeRegistration = require('../models/BridgeRegistration');
    const [clientRecs, employeeRecs] = await Promise.all([
      MigrationStagingRecord.find({
        sessionId,
        tenantId,
        executionStatus: 'PROCESSED',
        createdTargetModel: 'ClientProfile',
        createdTargetId: { $ne: null },
      })
        .select('createdTargetId normalizedData')
        .lean(),
      MigrationStagingRecord.find({
        sessionId,
        tenantId,
        executionStatus: 'PROCESSED',
        createdTargetModel: 'Employee',
        createdTargetId: { $ne: null },
      })
        .select('createdTargetId normalizedData')
        .lean(),
    ]);
    const clientIds = clientRecs.map((r) => r.createdTargetId);
    const employeeIds = employeeRecs.map((r) => r.createdTargetId);
    const orTargetFilter = [
      ...(clientIds.length > 0 ? [{ clientProfileId: { $in: clientIds } }] : []),
      ...(employeeIds.length > 0 ? [{ employeeId: { $in: employeeIds } }] : []),
    ];

    // Repair any BiometricDeviceSyncJob records for these targets that were saved with tenantId: null
    if (orTargetFilter.length > 0 && tenantId) {
      await BiometricDeviceSyncJob.updateMany(
        { tenantId: null, $or: orTargetFilter },
        { $set: { tenantId } }
      ).catch(() => {});
    }

    // Repair missing BiometricEnrollment / BiometricDeviceSyncJob records for PROCESSED records
    // (including associations where BiometricUserMapping exists without a corresponding sync job).
    const activeMappingsForTargets = orTargetFilter.length > 0
      ? await BiometricUserMapping.find({ tenantId, status: 'ACTIVE', $or: orTargetFilter })
          .select('deviceId clientProfileId employeeId biometricUserId')
          .lean()
      : [];
    const selectedDevIds = Array.from(
      new Set([
        ...(Array.isArray(sessionDoc?.config?.selectedDeviceIds)
          ? sessionDoc.config.selectedDeviceIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).map(String)
          : []),
        ...activeMappingsForTargets.map((m) => String(m.deviceId)).filter(Boolean),
      ])
    );
    if (selectedDevIds.length > 0 && (clientRecs.length > 0 || employeeRecs.length > 0)) {
      const targetDevices = await BiometricDevice.find({
        _id: { $in: selectedDevIds },
        tenantId,
        isActive: { $ne: false },
      }).lean();
      if (targetDevices.length > 0) {
        const devByBranch = new Map();
        for (const td of targetDevices) {
          const bKey = String(td.branchId || '');
          if (!devByBranch.has(bKey)) devByBranch.set(bKey, []);
          devByBranch.get(bKey).push(td);
        }
        const clientProfilesMap = clientIds.length > 0
          ? new Map(
              (await ClientProfile.find({ _id: { $in: clientIds }, tenantId })
                .select('_id name clientId branchId')
                .lean()).map((c) => [String(c._id), c])
            )
          : new Map();

        for (const crec of clientRecs) {
          const cp = clientProfilesMap.get(String(crec.createdTargetId));
          if (!cp) continue;
          const branchDevs = devByBranch.get(String(cp.branchId || '')) || targetDevices;
          const pinToMap = String(crec.normalizedData?.biometricPin || cp.clientId || '').trim();
          if (!pinToMap) continue;
          for (const td of branchDevs) {
            const discovered = Array.isArray(td.discoveredUsers) ? td.discoveredUsers : [];
            const phys = discovered.find(
              (u) => String(u.pin || u.biometricUserId || '').trim() === pinToMap
            );
            await BiometricUserMapping.updateOne(
              { deviceId: td._id, biometricUserId: pinToMap },
              {
                $setOnInsert: {
                  tenantId,
                  biometricUserId: pinToMap,
                  subjectType: 'CLIENT',
                  clientProfileId: cp._id,
                  deviceId: td._id,
                  branchId: td.branchId || cp.branchId,
                  status: 'ACTIVE',
                  mappingType: pinToMap === cp.clientId ? 'UNIFIED' : 'LEGACY_MISMATCH',
                },
              },
              { upsert: true }
            ).catch(() => {});

            const enr = await BiometricEnrollment.findOneAndUpdate(
              { clientProfileId: cp._id, branchId: td.branchId || cp.branchId },
              {
                $setOnInsert: {
                  tenantId,
                  subjectType: 'CLIENT',
                  clientProfileId: cp._id,
                  branchId: td.branchId || cp.branchId,
                  assignedDeviceId: td._id,
                  biometricUserId: pinToMap,
                  enrollmentOrigin: crec.normalizedData?.biometricPin || phys ? 'MIGRATED_EXISTING' : 'MIGRATED_NEW',
                  existingEnrollmentVerificationStatus: phys ? 'VERIFIED' : 'UNKNOWN',
                  status: phys
                    ? 'EXISTING_ENROLLMENT_VERIFIED'
                    : crec.normalizedData?.biometricPin
                      ? 'EXISTING_ENROLLMENT_AWAITING_VERIFICATION'
                      : 'AWAITING_PHYSICAL_ENROLLMENT',
                  deviceEnrollmentStatus: phys ? 'DEVICE_VERIFIED' : 'AWAITING_PHYSICAL',
                  faceEnrollmentStatus: (phys?.faceEnrolled || phys?.hasFace) ? 'ENROLLED' : 'NOT_ENROLLED',
                  fingerprintEnrollmentStatus: (phys?.fingerprintEnrolled || phys?.hasFingerprint) ? 'ENROLLED' : 'NOT_ENROLLED',
                  consentStatus: 'PENDING',
                  accessState: phys ? 'ALLOWED' : 'PENDING',
                  mappingType: pinToMap === cp.clientId ? 'UNIFIED' : 'LEGACY_MISMATCH',
                },
              },
              { upsert: true, returnDocument: 'after' }
            ).catch(() => null);

            if (!enr) continue;
            if (!phys) {
              const existingJob = await BiometricDeviceSyncJob.findOne({
                deviceId: td._id,
                biometricUserId: pinToMap,
                clientProfileId: cp._id,
              }).lean();
              if (!existingJob) {
                await BiometricDeviceSyncJob.create({
                  tenantId,
                  enrollmentId: enr._id,
                  subjectType: 'CLIENT',
                  clientProfileId: cp._id,
                  clientName: cp.name,
                  deviceId: td._id,
                  branchId: td.branchId || cp.branchId,
                  biometricUserId: pinToMap,
                  operation: 'CREATE_DEVICE_USER',
                  status: 'FAILED',
                  failureReason: 'Queued for migration synchronization retry.',
                  createdBy: actorUserId || null,
                }).catch(() => {});
              } else if (!existingJob.enrollmentId) {
                await BiometricDeviceSyncJob.updateOne(
                  { _id: existingJob._id },
                  { $set: { enrollmentId: enr._id } }
                ).catch(() => {});
              }
            }
          }
        }

        // Also repair missing BiometricUserMapping / BiometricEnrollment / BiometricDeviceSyncJob for PROCESSED employees
        if (employeeIds.length > 0 && sessionDoc?.config?.staffBiometricMode !== 'IMPORT_ONLY') {
          const { allocateUniqueBiometricPin } = require('./biometricEnrollmentService');
          const empDocs = await Employee.find({ _id: { $in: employeeIds }, tenantId, isDeleted: { $ne: true } });
          const empById = new Map(empDocs.map((e) => [String(e._id), e]));
          for (const erec of employeeRecs) {
            const emp = empById.get(String(erec.createdTargetId));
            if (!emp || ['RESIGNED', 'TERMINATED', 'INACTIVE', 'DELETED'].includes(emp.employmentStatus)) continue;
            const branchDevs = devByBranch.get(String(emp.branchId || '')) || targetDevices;
            const primaryDev = branchDevs[0];
            if (!primaryDev) continue;
            const empPin = String(
              emp.biometricUserId ||
              erec.normalizedData?.biometricPin ||
              erec.normalizedData?.proposedBiometricPin ||
              emp.migrationMetadata?.sourceBiometricPin ||
              ''
            ).trim();
            if (!empPin) continue;
            if (!emp.biometricUserId) {
              emp.biometricUserId = empPin;
              emp.assignedDeviceId = emp.assignedDeviceId || primaryDev._id;
              emp.assignedDeviceIds = branchDevs.map((d) => d._id);
              emp.biometricConfigMode = sessionDoc?.config?.staffBiometricMode || 'CREATE_NEW';
              emp.biometricEnrollmentStatus = 'PENDING_VERIFICATION';
              emp.biometricError = '';
              await emp.save().catch(() => {});
            }
            for (const td of branchDevs) {
              const discovered = Array.isArray(td.discoveredUsers) ? td.discoveredUsers : [];
              const phys = discovered.find((u) => String(u.pin || u.biometricUserId || '').trim() === empPin);
              await BiometricUserMapping.updateOne(
                { deviceId: td._id, biometricUserId: empPin },
                {
                  $setOnInsert: {
                    tenantId,
                    biometricUserId: empPin,
                    subjectType: 'EMPLOYEE',
                    employeeId: emp._id,
                    clientProfileId: null,
                    deviceId: td._id,
                    branchId: td.branchId || emp.branchId,
                    status: 'ACTIVE',
                  },
                },
                { upsert: true }
              ).catch(() => {});
              const enr = await BiometricEnrollment.findOneAndUpdate(
                { subjectType: 'EMPLOYEE', employeeId: emp._id, branchId: emp.branchId },
                {
                  $setOnInsert: {
                    tenantId,
                    subjectType: 'EMPLOYEE',
                    employeeId: emp._id,
                    branchId: emp.branchId,
                    assignedDeviceId: td._id,
                    biometricUserId: empPin,
                    enrollmentOrigin: phys ? 'MIGRATED_EXISTING' : 'MIGRATED_NEW',
                    enrollmentMethod: 'MANUAL_PHYSICAL',
                    adminApprovalStatus: 'APPROVED',
                    status: phys ? 'EXISTING_ENROLLMENT_VERIFIED' : 'AWAITING_PHYSICAL_ENROLLMENT',
                    deviceEnrollmentStatus: phys ? 'DEVICE_VERIFIED' : 'AWAITING_PHYSICAL',
                    faceEnrollmentStatus: (phys?.faceEnrolled || phys?.hasFace) ? 'ENROLLED' : 'PENDING',
                  },
                },
                { upsert: true, returnDocument: 'after' }
              ).catch(() => null);
              if (enr && !phys) {
                const existingJob = await BiometricDeviceSyncJob.findOne({
                  deviceId: td._id,
                  biometricUserId: empPin,
                  employeeId: emp._id,
                }).lean();
                if (!existingJob) {
                  await BiometricDeviceSyncJob.create({
                    tenantId,
                    enrollmentId: enr._id,
                    subjectType: 'EMPLOYEE',
                    employeeId: emp._id,
                    clientName: emp.fullName,
                    deviceId: td._id,
                    branchId: td.branchId || emp.branchId,
                    biometricUserId: empPin,
                    operation: 'CREATE_DEVICE_USER',
                    status: 'FAILED',
                    failureReason: 'Queued for staff migration synchronization retry.',
                    createdBy: actorUserId || null,
                  }).catch(() => {});
                }
              }
            }
          }
        }
      }
    }

    const failedJobs = orTargetFilter.length > 0
      ? await BiometricDeviceSyncJob.find({
          tenantId,
          status: 'FAILED',
          $or: orTargetFilter,
        }).lean()
      : [];

    if (failedJobs.length === 0) {
      const biometricSyncSummary = await computeSessionBiometricSyncSummary({ sessionId, tenantId });
      await MigrationSession.updateOne({ _id: sessionId, tenantId }, { $set: { biometricSyncSummary } });
      return {
        eligibleCount: 0,
        acceptedCount: 0,
        rejectedCount: 0,
        retriedCount: 0,
        queued: biometricSyncSummary.queued,
        processing: biometricSyncSummary.processing,
        acknowledged: biometricSyncSummary.acknowledged,
        failed: biometricSyncSummary.failed,
        deviceStatuses: [],
        failureReasons: [],
        message: 'No eligible failed synchronization records found.',
        biometricSyncSummary,
      };
    }

    const deviceIds = Array.from(new Set(failedJobs.map((j) => String(j.deviceId)).filter(Boolean)));
    const [devices, bridges] = await Promise.all([
      BiometricDevice.find({ _id: { $in: deviceIds }, tenantId }).lean(),
      BridgeRegistration.find({ tenantId, status: { $ne: 'REVOKED' } })
        .select('branchId bridgeName status lastHeartbeatAt')
        .lean(),
    ]);

    const deviceMap = new Map(devices.map((d) => [String(d._id), d]));
    const bridgeByBranch = new Map();
    for (const br of bridges) {
      if (br.branchId) bridgeByBranch.set(String(br.branchId), br);
    }

    const { getDeviceConnectivityInfo } = require('./biometricDeviceService');
    const deviceStatuses = [];
    const deviceAvailability = new Map();
    for (const dev of devices) {
      const bridge = bridgeByBranch.get(String(dev.branchId)) || null;
      const conn = getDeviceConnectivityInfo(dev, bridge);
      const devOnline = conn.isOnline;
      const bridgeOnline = conn.bridgeOnline;
      const isDisabled = conn.connectivityState === 'DISABLED';
      let availError = '';
      if (isDisabled) {
        availError = `Device ${dev.deviceName} is disabled or replaced.`;
      } else if (!devOnline && !bridgeOnline && bridges.length > 0) {
        availError = `Device ${dev.deviceName} is offline. Check GymOS Connect.`;
      }
      deviceAvailability.set(String(dev._id), { dev, devOnline, bridgeOnline, availError });
      deviceStatuses.push({
        deviceId: String(dev._id),
        deviceName: dev.deviceName,
        serialNumber: dev.serialNumber,
        connectionStatus: conn.effectiveStatus,
        connectivityState: conn.connectivityState,
        lastHeartbeatAt: conn.lastHeartbeatAt,
        gymosConnectOnline: bridgeOnline,
        available: !availError,
        error: availError,
      });
    }

    let acceptedCount = 0;
    let rejectedCount = 0;
    const failureReasonCounts = new Map();
    const recordFailure = (reason) => {
      const msg = String(reason || 'Synchronization retry failed.').trim();
      failureReasonCounts.set(msg, (failureReasonCounts.get(msg) || 0) + 1);
    };

    const actorObj = actorUserId ? { _id: actorUserId, tenantId } : null;

    for (const job of failedJobs) {
      const devInfo = deviceAvailability.get(String(job.deviceId));
      if (!devInfo || devInfo.availError) {
        rejectedCount += 1;
        recordFailure(devInfo?.availError || 'Target biometric device not found.');
        continue;
      }

      const [enrollment, device, clientProfile, employee] = await Promise.all([
        BiometricEnrollment.findById(job.enrollmentId),
        BiometricDevice.findById(job.deviceId),
        job.clientProfileId ? ClientProfile.findById(job.clientProfileId).lean() : null,
        job.employeeId ? Employee.findById(job.employeeId).lean() : null,
      ]);

      if (!enrollment || !device || (!clientProfile && !employee)) {
        rejectedCount += 1;
        recordFailure('Enrollment, device, or target profile record could not be found.');
        continue;
      }

      // Prevent duplicate active jobs for same enrollment+device+PIN
      const activeExisting = await BiometricDeviceSyncJob.findOne({
        enrollmentId: enrollment._id,
        deviceId: device._id,
        biometricUserId: enrollment.biometricUserId,
        status: { $in: ['PENDING', 'SENT', 'ACKNOWLEDGED', 'VERIFIED'] },
      }).lean();
      if (activeExisting) {
        acceptedCount += 1;
        continue;
      }

      try {
        const res = await syncEnrollmentDeviceUser({
          enrollment,
          device,
          clientProfile,
          subject: employee,
          adminUser: actorObj,
          forceRetry: true,
          remoteAdapter: admsRemoteAdapter,
        });
        if (res?.job?.status === 'FAILED') {
          rejectedCount += 1;
          recordFailure(res.job.failureReason || 'Device sync failed.');
        } else {
          acceptedCount += 1;
        }
      } catch (err) {
        rejectedCount += 1;
        recordFailure(err.message);
      }
    }

    const biometricSyncSummary = await computeSessionBiometricSyncSummary({ sessionId, tenantId });
    await MigrationSession.updateOne(
      { _id: sessionId, tenantId },
      {
        $set: { biometricSyncSummary },
        $push: {
          auditLogs: {
            action: 'BIOMETRIC_SYNC_RETRY',
            actorUserId,
            timestamp: new Date(),
            details: {
              eligibleCount: failedJobs.length,
              acceptedCount,
              rejectedCount,
            },
          },
        },
      }
    );

    const failureReasons = Array.from(failureReasonCounts.entries()).map(([reason, count]) => ({ reason, count }));
    let message = '';
    if (acceptedCount === 0 && rejectedCount > 0) {
      const topReason = failureReasons[0]?.reason || 'Synchronization retry failed.';
      message = topReason;
    } else if (acceptedCount > 0 && rejectedCount === 0) {
      message = `${acceptedCount} synchronization job${acceptedCount === 1 ? '' : 's'} queued successfully.`;
    } else {
      message = `Retry queued ${acceptedCount} of ${failedJobs.length} jobs; ${rejectedCount} failed.`;
    }

    return {
      eligibleCount: failedJobs.length,
      acceptedCount,
      rejectedCount,
      retriedCount: acceptedCount,
      queued: biometricSyncSummary.queued,
      processing: biometricSyncSummary.processing,
      acknowledged: biometricSyncSummary.acknowledged,
      failed: biometricSyncSummary.failed,
      deviceStatuses,
      failureReasons,
      message,
      biometricSyncSummary,
    };
  } finally {
    activeBiometricRetrySessions.delete(lockKey);
  }
};

const getSessionBiometricSyncDetails = async ({
  sessionId,
  tenantId,
  search = '',
  status = 'ALL',
  page = 1,
  limit = 25,
}) => {
  const [clientRecs, employeeRecs] = await Promise.all([
    MigrationStagingRecord.find({
      sessionId,
      tenantId,
      executionStatus: 'PROCESSED',
      createdTargetModel: 'ClientProfile',
      createdTargetId: { $ne: null },
    })
      .select('createdTargetId')
      .lean(),
    MigrationStagingRecord.find({
      sessionId,
      tenantId,
      executionStatus: 'PROCESSED',
      createdTargetModel: 'Employee',
      createdTargetId: { $ne: null },
    })
      .select('createdTargetId')
      .lean(),
  ]);
  const clientIds = clientRecs.map((r) => r.createdTargetId);
  const employeeIds = employeeRecs.map((r) => r.createdTargetId);
  if (clientIds.length === 0 && employeeIds.length === 0) {
    return { records: [], total: 0, page: 1, totalPages: 1 };
  }

  const orTargetFilter = [
    ...(clientIds.length > 0 ? [{ clientProfileId: { $in: clientIds } }] : []),
    ...(employeeIds.length > 0 ? [{ employeeId: { $in: employeeIds } }] : []),
  ];

  const filter = { tenantId, $or: orTargetFilter };
  if (status && status !== 'ALL') {
    if (status === 'SYNCHRONIZED') filter.status = { $in: ['ACKNOWLEDGED', 'VERIFIED'] };
    else if (status === 'QUEUED') filter.status = 'PENDING';
    else if (status === 'PROCESSING') filter.status = 'SENT';
    else filter.status = status;
  }
  if (search && String(search).trim()) {
    const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$and = [{ $or: orTargetFilter }, { $or: [{ clientName: rx }, { biometricUserId: rx }, { failureReason: rx }] }];
    delete filter.$or;
  }

  const pageSize = Math.min(200, Math.max(1, Number(limit) || 25));
  const skip = (Math.max(1, Number(page) || 1) - 1) * pageSize;

  const [jobs, total] = await Promise.all([
    BiometricDeviceSyncJob.find(filter)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .populate('deviceId', 'deviceName serialNumber status')
      .populate('enrollmentId', 'status enrollmentOrigin existingEnrollmentVerificationStatus faceEnrollmentStatus fingerprintEnrollmentStatus')
      .populate('deviceCommandId', 'commandId commandType status sentAt acknowledgedAt completedAt retryCount response error createdAt')
      .lean(),
    BiometricDeviceSyncJob.countDocuments(filter),
  ]);

  const records = jobs.map((j) => ({
    _id: String(j._id),
    subjectType: j.subjectType || 'CLIENT',
    name: j.clientName || 'Unknown',
    biometricUserId: j.biometricUserId,
    deviceName: j.deviceId?.deviceName || 'Unknown device',
    deviceSerial: j.deviceId?.serialNumber || '',
    deviceStatus: j.deviceId?.status || 'UNKNOWN',
    operation: j.operation,
    syncStatus: j.status,
    responseStatus: j.responseStatus || '',
    failureReason: j.failureReason || j.deviceCommandId?.error || '',
    attemptCount: j.attemptCount || 0,
    alreadyPresentOnDevice: Boolean(j.alreadyPresentOnDevice),
    enrollmentStatus: j.enrollmentId?.status || 'UNKNOWN',
    enrollmentOrigin: j.enrollmentId?.enrollmentOrigin || '',
    commandId: j.commandId || j.deviceCommandId?.commandId || '',
    commandType: j.deviceCommandId?.commandType || '',
    commandStatus: j.deviceCommandId?.status || '',
    queuedAt: j.deviceCommandId?.createdAt || j.createdAt || null,
    sentAt: j.deviceCommandId?.sentAt || j.lastAttemptAt || null,
    acknowledgedAt: j.deviceCommandId?.acknowledgedAt || j.acknowledgedAt || null,
    retryCount: j.deviceCommandId?.retryCount ?? Math.max(0, (j.attemptCount || 1) - 1),
    deviceResponse: j.deviceCommandId?.response || '',
    updatedAt: j.updatedAt,
  }));

  return {
    records,
    total,
    page: Math.max(1, Number(page) || 1),
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
};

const retryFailedMigrationRecords = async ({
  sessionId,
  tenantId,
  recordIds = [],
  retryAllEligible = false,
  actorUserId = null,
}) => {
  const session = await MigrationSession.findOne({ _id: sessionId, tenantId });
  if (!session) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }
  if (session.status === 'RUNNING') {
    const err = new Error('Migration execution is currently running.');
    err.statusCode = 409;
    throw err;
  }

  if (session.category === 'EMPLOYEES') {
    const stalePhoneRecords = await MigrationStagingRecord.find({
      sessionId: session._id,
      tenantId,
      category: 'EMPLOYEES',
      executionStatus: { $in: ['FAILED', 'PENDING'] },
      validationStatus: 'INVALID',
      ...(Array.isArray(recordIds) && recordIds.length > 0 && !retryAllEligible
        ? { _id: { $in: recordIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) } }
        : {}),
    });
    for (const srec of stalePhoneRecords) {
      const filteredErrs = (srec.validationErrors || []).filter(
        (e) => !/employee phone is required|phone number is required/i.test(String(e || ''))
      );
      if (filteredErrs.length !== (srec.validationErrors || []).length) {
        srec.validationErrors = filteredErrs;
        srec.validationStatus = filteredErrs.length === 0 ? 'VALID' : 'INVALID';
        await srec.save();
      }
    }
  }

  const filter = {
    sessionId: session._id,
    tenantId,
    executionStatus: { $in: ['FAILED', 'PENDING'] },
    validationStatus: 'VALID',
  };
  if (!retryAllEligible && Array.isArray(recordIds) && recordIds.length > 0) {
    filter._id = { $in: recordIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) };
  } else if (!retryAllEligible) {
    return {
      retriedCount: 0,
      succeededCount: 0,
      failedCount: 0,
      message: 'No failed records selected for retry.',
      session,
    };
  }

  const targetRecords = await MigrationStagingRecord.find(filter)
    .select('_id category normalizedData matchStatus executionError')
    .lean();
  if (targetRecords.length === 0) {
    return {
      retriedCount: 0,
      succeededCount: 0,
      failedCount: 0,
      reconciledQuarantines: 0,
      blockedByReason: {},
      message: 'No eligible failed records found to retry. Resolve validation or device blockers first.',
      session,
    };
  }

  // 0. Check if any failed dependent record points to a parent MEMBERS row that was
  //    previously SKIPPED solely due to SHARED_CONTACT_MATCH with NO existing ClientProfile.
  //    Safely recover those missing parents first (preserving exact original ID & PIN).
  const dependentMissingRefs = new Set();
  for (const trec of targetRecords) {
    const cat = String(trec.category || '').toUpperCase();
    if (!['MEMBERSHIPS', 'PAYMENTS', 'ATTENDANCE', 'BIOMETRIC_MAPPINGS'].includes(cat)) continue;
    if (/member not found|waiting for parent/i.test(String(trec.executionError || ''))) {
      const ref = String(trec.normalizedData?.memberRef || trec.normalizedData?.legacyMemberId || '').trim();
      if (ref) dependentMissingRefs.add(ref);
    }
  }
  if (dependentMissingRefs.size > 0) {
    const refArr = Array.from(dependentMissingRefs);
    const existingProfiles = await ClientProfile.find({
      tenantId,
      $or: [
        { legacyMemberId: { $in: refArr } },
        { clientId: { $in: refArr } },
        { biometricUserId: { $in: refArr } },
      ],
    })
      .select('legacyMemberId clientId biometricUserId')
      .lean();
    const existingRefSet = new Set();
    for (const ep of existingProfiles) {
      if (ep.legacyMemberId) existingRefSet.add(String(ep.legacyMemberId).trim().toUpperCase());
      if (ep.clientId) existingRefSet.add(String(ep.clientId).trim().toUpperCase());
      if (ep.biometricUserId) existingRefSet.add(String(ep.biometricUserId).trim().toUpperCase());
    }
    const stillMissingRefs = refArr.filter((r) => !existingRefSet.has(r.toUpperCase()));
    if (stillMissingRefs.length > 0) {
      const skippedParents = await MigrationStagingRecord.find({
        sessionId: session._id,
        tenantId,
        category: { $in: ['MEMBERS', 'ACTIVE_MEMBERS', 'ALL_MEMBERS'] },
        validationStatus: 'VALID',
        matchStatus: 'SHARED_CONTACT_MATCH',
        matchedClientProfileId: null,
        $or: [
          { 'normalizedData.legacyMemberId': { $in: stillMissingRefs } },
          { 'normalizedData.biometricPin': { $in: stillMissingRefs } },
        ],
      })
        .select('_id category normalizedData matchStatus executionError')
        .lean();
      if (skippedParents.length > 0) {
        const spIds = skippedParents.map((p) => p._id);
        await MigrationStagingRecord.updateMany(
          { _id: { $in: spIds }, tenantId, executionStatus: { $ne: 'PROCESSED' } },
          {
            $set: {
              resolutionAction: 'CREATE_NEW',
              executionStatus: 'PENDING',
              executionError: '',
              retryEligible: true,
              resolutionNote: 'Recovered automatically: shared phone number with no existing verified ClientProfile.',
            },
          }
        );
        const existingIdSet = new Set(targetRecords.map((r) => String(r._id)));
        for (const sp of skippedParents) {
          if (!existingIdSet.has(String(sp._id))) {
            targetRecords.push(sp);
          }
        }
      }
    }
  }

  // 1. Safely reconcile any stale/obsolete PIN or ID reservations across all candidate IDs
  const reconciledCandidates = new Set();
  let reconciledQuarantines = 0;
  for (const trec of targetRecords) {
    const d = trec.normalizedData || {};
    const candidates = [
      String(d.legacyMemberId || '').trim(),
      String(d.memberRef || '').trim(),
      String(d.legacyEmployeeId || '').trim(),
      String(d.biometricPin || '').trim(),
    ].filter(Boolean);
    for (const cand of candidates) {
      if (reconciledCandidates.has(cand)) continue;
      reconciledCandidates.add(cand);
      const recRes = await memberIdService.reconcileStalePinOwnership({ tenantId, candidateId: cand });
      reconciledQuarantines += Number(recRes?.releasedReservations || 0);
    }
  }

  // 2. Split records into Parent phase (plans, members, employees) vs Dependent phase (memberships, payments, attendance, biometric mappings)
  const PARENT_CATS = new Set(['MEMBERSHIP_PLANS', 'MEMBERS', 'ACTIVE_MEMBERS', 'ALL_MEMBERS', 'EMPLOYEES', 'TRAINERS']);
  const parentRecords = targetRecords.filter((r) => PARENT_CATS.has(String(r.category || '').toUpperCase()));
  const dependentRecords = targetRecords.filter((r) => !PARENT_CATS.has(String(r.category || '').toUpperCase()));

  if (!['APPROVED', 'PAUSED', 'PARTIALLY_COMPLETED', 'FAILED'].includes(session.status)) {
    session.status = 'PARTIALLY_COMPLETED';
    await session.save();
  }

  let updatedSession = session;

  // Phase 1: Recover parent records FIRST so dependent records have real DB targets
  if (parentRecords.length > 0) {
    await MigrationStagingRecord.updateMany(
      { _id: { $in: parentRecords.map((r) => r._id) }, tenantId, executionStatus: { $ne: 'PROCESSED' } },
      {
        $set: {
          executionStatus: 'PENDING',
          executionError: '',
          affectedField: '',
          suggestedResolution: '',
          retryEligible: true,
        },
      }
    );
    updatedSession = await executeMigrationSession({
      sessionId: session._id,
      tenantId,
      actorUserId,
      batchSize: 200,
    });
  }

  // Phase 2: Match dependent records against LIVE ClientProfiles in MongoDB by exact MEMBER ID (preserving leading zeros)
  let waitingForParentCount = 0;
  const runnableDependentIds = [];
  if (dependentRecords.length > 0) {
    const depRefs = new Set();
    for (const dr of dependentRecords) {
      const ref = String(dr.normalizedData?.legacyMemberId || dr.normalizedData?.memberRef || '').trim();
      if (ref) depRefs.add(ref);
    }
    const refArr = Array.from(depRefs);
    const liveProfiles = refArr.length > 0
      ? await ClientProfile.find({
          tenantId,
          $or: [
            { legacyMemberId: { $in: refArr } },
            { clientId: { $in: refArr } },
            { biometricUserId: { $in: refArr } },
          ],
        }).select('_id legacyMemberId clientId biometricUserId').lean()
      : [];
    const liveRefSet = new Set();
    for (const lp of liveProfiles) {
      if (lp.legacyMemberId) liveRefSet.add(String(lp.legacyMemberId).trim().toUpperCase());
      if (lp.clientId) liveRefSet.add(String(lp.clientId).trim().toUpperCase());
      if (lp.biometricUserId) liveRefSet.add(String(lp.biometricUserId).trim().toUpperCase());
    }

    const waitingUpdates = [];
    for (const dr of dependentRecords) {
      const ref = String(dr.normalizedData?.legacyMemberId || dr.normalizedData?.memberRef || '').trim();
      const parentExists = Boolean(dr.matchedClientProfileId || (ref && liveRefSet.has(ref.toUpperCase())));
      if (parentExists) {
        runnableDependentIds.push(dr._id);
      } else {
        waitingForParentCount += 1;
        waitingUpdates.push({
          updateOne: {
            filter: { _id: dr._id, tenantId, executionStatus: { $ne: 'PROCESSED' } },
            update: {
              $set: {
                executionStatus: 'FAILED',
                executionError: `Waiting for parent member recovery (MEMBER ID: ${ref || 'missing'}).`,
                affectedField: 'memberRef',
                suggestedResolution: `Recover parent member ${ref || ''} first, then re-run Recover Failed Migration.`,
                retryEligible: false,
              },
            },
          },
        });
      }
    }

    if (waitingUpdates.length > 0) {
      await MigrationStagingRecord.bulkWrite(waitingUpdates);
    }

    if (runnableDependentIds.length > 0) {
      await MigrationStagingRecord.updateMany(
        { _id: { $in: runnableDependentIds }, tenantId, executionStatus: { $ne: 'PROCESSED' } },
        {
          $set: {
            executionStatus: 'PENDING',
            executionError: '',
            affectedField: '',
            suggestedResolution: '',
            retryEligible: true,
          },
        }
      );
      updatedSession = await executeMigrationSession({
        sessionId: session._id,
        tenantId,
        actorUserId,
        batchSize: 200,
      });
    }
  }

  // Phase 3: Gather exact remaining blockers (including real device-command details for quarantined IDs)
  const retriedIds = targetRecords.map((r) => r._id);
  const [succeededAfter, stillFailedRecords] = await Promise.all([
    MigrationStagingRecord.countDocuments({ _id: { $in: retriedIds }, tenantId, executionStatus: 'PROCESSED' }),
    MigrationStagingRecord.find({ _id: { $in: retriedIds }, tenantId, executionStatus: 'FAILED' })
      .select('_id category executionError normalizedData.legacyMemberId normalizedData.memberRef normalizedData.biometricPin normalizedData.fullName')
      .lean(),
  ]);
  const failedAfter = stillFailedRecords.length;

  const blockedByReason = {};
  const nonRetryableIds = [];
  const quarantinedPinsToInspect = new Set();
  for (const fr of stillFailedRecords) {
    const errText = String(fr.executionError || 'Unknown error');
    const memberId = String(fr.normalizedData?.legacyMemberId || fr.normalizedData?.memberRef || 'UNKNOWN').trim();
    let bucket = 'OTHER';
    if (/QUARANTINED_BIOMETRIC_ID/i.test(errText)) {
      bucket = 'QUARANTINED_BIOMETRIC_ID';
      nonRetryableIds.push(fr._id);
      if (memberId && memberId !== 'UNKNOWN') quarantinedPinsToInspect.add(memberId);
      const bPin = String(fr.normalizedData?.biometricPin || '').trim();
      if (bPin) quarantinedPinsToInspect.add(bPin);
    } else if (/Waiting for parent member recovery|member not found/i.test(errText)) {
      bucket = 'WAITING_FOR_PARENT';
      nonRetryableIds.push(fr._id);
    } else if (/ID_RESERVATION_CONFLICT|ID_COLLISION|PIN/i.test(errText)) {
      bucket = 'IDENTITY_OR_PIN_CONFLICT';
    }
    if (!blockedByReason[bucket]) {
      blockedByReason[bucket] = { count: 0, memberIds: new Set(), sampleError: errText };
    }
    blockedByReason[bucket].count += 1;
    blockedByReason[bucket].memberIds.add(memberId);
  }

  // Attach real reservation & device-command blocker details for quarantined IDs
  let quarantineBlockers = [];
  if (quarantinedPinsToInspect.size > 0) {
    const qPins = Array.from(quarantinedPinsToInspect);
    const [resvDocs, cmdDocs] = await Promise.all([
      IdentityReservation.find({ tenantId, numericId: { $in: qPins }, status: 'QUARANTINED' })
        .select('numericId quarantineReason quarantinedAt')
        .lean(),
      BiometricDeviceCommand.find({
        tenantId,
        targetPin: { $in: qPins },
        accessControlAction: 'DELETE_USER',
        status: { $in: ['PENDING', 'SENT', 'FAILED'] },
      })
        .select('targetPin deviceId status error createdAt')
        .sort({ createdAt: -1 })
        .lean(),
    ]);
    const cmdsByPin = new Map();
    for (const c of cmdDocs) {
      const p = String(c.targetPin || '').trim();
      if (!cmdsByPin.has(p)) cmdsByPin.set(p, []);
      cmdsByPin.get(p).push({ deviceId: c.deviceId ? String(c.deviceId) : '', status: c.status, error: c.error || '' });
    }
    quarantineBlockers = resvDocs.map((r) => ({
      numericId: r.numericId,
      quarantineReason: r.quarantineReason || '',
      pendingDeleteCommands: cmdsByPin.get(String(r.numericId)) || [],
    }));
  }

  if (nonRetryableIds.length > 0) {
    await MigrationStagingRecord.updateMany(
      { _id: { $in: nonRetryableIds }, tenantId },
      { $set: { retryEligible: false } }
    );
  }

  const blockedSummary = {};
  for (const [k, v] of Object.entries(blockedByReason)) {
    blockedSummary[k] = {
      count: v.count,
      memberIds: [...v.memberIds].slice(0, 40),
      sampleError: v.sampleError,
    };
  }

  const reasonText = Object.entries(blockedSummary)
    .map(([k, v]) => `${k}: ${v.count}`)
    .join(', ');

  return {
    retriedCount: targetRecords.length,
    succeededCount: succeededAfter,
    failedCount: failedAfter,
    reconciledQuarantines,
    waitingForParentCount,
    blockedByReason: blockedSummary,
    quarantineBlockers,
    message:
      failedAfter === 0 && succeededAfter > 0
        ? `Recovered ${succeededAfter} record${succeededAfter === 1 ? '' : 's'}: all succeeded.`
        : succeededAfter === 0 && failedAfter > 0
          ? `Recovery checked ${targetRecords.length} record(s): 0 recovered, ${failedAfter} still blocked${reasonText ? ` (${reasonText})` : ''}.`
          : `Recovered ${succeededAfter} of ${targetRecords.length} record(s); ${failedAfter} still blocked${reasonText ? ` (${reasonText})` : ''}.`,
    session: updatedSession,
  };
};

const recoverStaffMigrationSession = async ({ sessionId, tenantId, actorUserId = null }) => {
  const session = await MigrationSession.findOne({ _id: sessionId, tenantId });
  if (!session) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }

  const records = await MigrationStagingRecord.find({
    sessionId: session._id,
    tenantId,
    category: 'EMPLOYEES',
  });

  if (records.length === 0) {
    return {
      recoveredImports: 0,
      recoveredSyncs: 0,
      message: 'No staged employee records found in this session to recover.',
      session,
    };
  }

  let revalidatedCount = 0;
  for (const rec of records) {
    if (rec.executionStatus === 'PROCESSED') continue;
    const d = { ...(rec.normalizedData || {}) };
    let changed = false;
    if (!d.department) {
      d.department = /trainer|coach|instructor/i.test(d.employeeRole || '') ? 'Training' : 'General';
      changed = true;
    }
    if (!d.designation) {
      d.designation = d.employeeRole || 'Staff';
      changed = true;
    }
    const remainingErrors = (rec.validationErrors || []).filter(
      (e) => !/department is required|designation is required|employee phone is required|phone number is required/i.test(String(e || ''))
    );
    if (changed || rec.executionStatus === 'FAILED') {
      rec.normalizedData = d;
      rec.markModified('normalizedData');
      rec.validationErrors = remainingErrors;
      rec.validationStatus = remainingErrors.length === 0 ? 'VALID' : 'INVALID';
      if (remainingErrors.length === 0 && rec.executionStatus !== 'SKIPPED') {
        rec.executionStatus = 'PENDING';
        rec.executionError = '';
        rec.affectedField = '';
        rec.suggestedResolution = '';
        revalidatedCount += 1;
      }
      await rec.save();
    }
  }

  let updatedSession = session;
  if (revalidatedCount > 0) {
    if (!['APPROVED', 'PAUSED', 'PARTIALLY_COMPLETED', 'FAILED'].includes(session.status)) {
      session.status = 'PARTIALLY_COMPLETED';
      await session.save();
    }
    updatedSession = await executeMigrationSession({
      sessionId: session._id,
      tenantId,
      actorUserId,
      batchSize: 200,
    });
  }

  // Also ensure any PROCESSED employees with selected devices & PINs have sync jobs if missing
  let recoveredSyncs = 0;
  if (
    session.config?.staffBiometricMode &&
    session.config.staffBiometricMode !== 'IMPORT_ONLY' &&
    Array.isArray(session.config?.selectedDeviceIds) &&
    session.config.selectedDeviceIds.length > 0
  ) {
    const processedRecs = await MigrationStagingRecord.find({
      sessionId: session._id,
      tenantId,
      category: 'EMPLOYEES',
      executionStatus: 'PROCESSED',
      createdTargetModel: 'Employee',
      createdTargetId: { $ne: null },
    }).lean();

    const devices = await BiometricDevice.find({
      _id: { $in: session.config.selectedDeviceIds },
      tenantId,
      isActive: { $ne: false },
    }).lean();

    for (const prec of processedRecs) {
      const emp = await Employee.findOne({ _id: prec.createdTargetId, tenantId, isDeleted: { $ne: true } });
      if (!emp || ['INACTIVE', 'RESIGNED', 'TERMINATED'].includes(emp.employmentStatus)) continue;
      const pin = String(emp.biometricUserId || prec.normalizedData?.biometricPin || '').trim();
      if (!pin) continue;

      const branchDevs = devices.filter((dv) => String(dv.branchId) === String(emp.branchId));
      const targetDevs = branchDevs.length > 0 ? branchDevs : [devices[0]].filter(Boolean);
      for (const dev of targetDevs) {
        const existingActiveJob = await BiometricDeviceSyncJob.findOne({
          tenantId,
          employeeId: emp._id,
          deviceId: dev._id,
          biometricUserId: pin,
          status: { $in: ['PENDING', 'SENT', 'ACKNOWLEDGED', 'VERIFIED'] },
        }).lean();
        if (existingActiveJob) continue;

        const existingPinMapping = await BiometricUserMapping.findOne({
          deviceId: dev._id,
          biometricUserId: pin,
          status: 'ACTIVE',
        }).lean();
        if (
          existingPinMapping &&
          !(existingPinMapping.subjectType === 'EMPLOYEE' && String(existingPinMapping.employeeId) === String(emp._id))
        ) {
          continue;
        }

        await BiometricUserMapping.findOneAndUpdate(
          { deviceId: dev._id, biometricUserId: pin },
          {
            $set: {
              tenantId,
              biometricUserId: pin,
              subjectType: 'EMPLOYEE',
              employeeId: emp._id,
              clientProfileId: null,
              trainerProfileId: null,
              deviceId: dev._id,
              branchId: dev.branchId,
              status: 'ACTIVE',
            },
          },
          { upsert: true }
        );
        let enr = await BiometricEnrollment.findOne({
          subjectType: 'EMPLOYEE',
          employeeId: emp._id,
          branchId: emp.branchId,
        });
        if (!enr) {
          enr = await BiometricEnrollment.create({
            tenantId,
            subjectType: 'EMPLOYEE',
            employeeId: emp._id,
            branchId: emp.branchId,
            assignedDeviceId: dev._id,
            biometricUserId: pin,
            enrollmentOrigin: session.config.staffBiometricMode === 'LINK_EXISTING' ? 'MIGRATED_EXISTING' : 'MIGRATED_NEW',
            status: 'AWAITING_PHYSICAL_ENROLLMENT',
          });
        } else if (['REVOKED', 'FAILED', 'REJECTED'].includes(enr.status)) {
          enr.assignedDeviceId = dev._id;
          enr.biometricUserId = pin;
          enr.status = 'AWAITING_PHYSICAL_ENROLLMENT';
          enr.failureReason = '';
          await enr.save();
        }
        await syncEnrollmentDeviceUser({
          enrollment: enr,
          device: dev,
          subject: emp,
          adminUser: { _id: actorUserId || emp._id, role: 'ADMIN', tenantId },
          forceRetry: true,
          remoteAdapter: admsRemoteAdapter,
        }).catch(() => {});
        recoveredSyncs += 1;
      }
    }
  }

  const biometricSyncSummary = await computeSessionBiometricSyncSummary({ sessionId: session._id, tenantId });
  await MigrationSession.updateOne({ _id: session._id, tenantId }, { $set: { biometricSyncSummary } });

  return {
    recoveredImports: revalidatedCount,
    recoveredSyncs,
    message: `Staff recovery complete: ${revalidatedCount} record(s) re-staged/executed, ${recoveredSyncs} biometric sync job(s) created.`,
    session: updatedSession,
    biometricSyncSummary,
  };
};

const MEMBER_CATEGORIES = ['MEMBERS', 'ACTIVE_MEMBERS', 'ALL_MEMBERS'];

const normId = (v) => String(v || '').trim().toUpperCase();
const normPhone10 = (v) => {
  const digits = String(v || '').replace(/\D+/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

/**
 * Reconciles all staged source Member IDs, Memberships, and Payments against live DB records.
 * Explicitly surfaces missing members (including skipped SHARED_CONTACT_MATCH / Keep unchanged rows
 * with no dependent membership failures).
 */
const reconcileSessionSourceToDatabase = async ({ sessionId, tenantId }) => {
  const session = await MigrationSession.findOne({ _id: sessionId, tenantId }).lean();
  if (!session) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }

  const [stagedMembers, liveProfiles, depCounts, categoryStats] = await Promise.all([
    MigrationStagingRecord.find({
      sessionId: session._id,
      tenantId,
      category: { $in: MEMBER_CATEGORIES },
    })
      .select(
        '_id sourceFileName sourceRowNumber rowIndex category normalizedData validationStatus validationErrors matchStatus matchEvidence matchedClientProfileId resolutionAction resolutionNote executionStatus executionError createdTargetId'
      )
      .lean(),
    ClientProfile.find({
      tenantId,
      isDeleted: { $ne: true },
    })
      .select('_id clientId legacyMemberId biometricUserId name phone email status biometricAccessStatus')
      .lean(),
    MigrationStagingRecord.aggregate([
      {
        $match: {
          sessionId: session._id,
          tenantId,
          category: { $in: ['MEMBERSHIPS', 'PAYMENTS'] },
        },
      },
      {
        $group: {
          _id: {
            category: '$category',
            ref: {
              $toUpper: {
                $trim: {
                  input: {
                    $ifNull: ['$normalizedData.memberRef', { $ifNull: ['$normalizedData.legacyMemberId', ''] }],
                  },
                },
              },
            },
          },
          count: { $sum: 1 },
        },
      },
    ]),
    MigrationStagingRecord.aggregate([
      {
        $match: {
          sessionId: session._id,
          tenantId,
          category: { $in: ['MEMBERSHIPS', 'PAYMENTS'] },
        },
      },
      {
        $group: {
          _id: {
            category: '$category',
            executionStatus: '$executionStatus',
            validationStatus: '$validationStatus',
          },
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const liveById = new Map();
  const liveByPhone = new Map();
  for (const p of liveProfiles) {
    const keys = [normId(p.legacyMemberId), normId(p.clientId), normId(p.biometricUserId)].filter(Boolean);
    for (const k of keys) {
      if (!liveById.has(k)) liveById.set(k, p);
    }
    const ph = normPhone10(p.phone);
    if (ph) {
      if (!liveByPhone.has(ph)) liveByPhone.set(ph, []);
      liveByPhone.get(ph).push({
        _id: String(p._id),
        clientId: p.clientId || p.legacyMemberId || '',
        name: p.name || '',
      });
    }
  }

  const depMembershipByRef = new Map();
  const depPaymentByRef = new Map();
  for (const row of depCounts) {
    const ref = row._id?.ref || '';
    if (!ref) continue;
    if (row._id.category === 'MEMBERSHIPS') depMembershipByRef.set(ref, row.count);
    if (row._id.category === 'PAYMENTS') depPaymentByRef.set(ref, row.count);
  }

  // Group staged member records by exact original Member ID
  const statusRank = (r) => {
    if (r.executionStatus === 'PROCESSED') return 4;
    if (r.validationStatus === 'VALID' && r.executionStatus === 'FAILED') return 3;
    if (r.validationStatus === 'VALID' && r.executionStatus === 'PENDING') return 2;
    if (r.validationStatus === 'VALID') return 1;
    return 0;
  };

  const uniqueByMemberId = new Map();
  let duplicateStagedMemberRows = 0;
  const skippedOrDeferredAudit = [];

  for (const r of stagedMembers) {
    const d = r.normalizedData || {};
    const origId = normId(d.legacyMemberId || d.memberRef || d.biometricPin);
    const hasLiveProfile = origId ? liveById.has(origId) : false;

    const isAuditCandidate =
      r.matchStatus === 'SHARED_CONTACT_MATCH' ||
      r.executionStatus === 'SKIPPED' ||
      ['SKIP', 'DEFER'].includes(r.resolutionAction);
    if (isAuditCandidate) {
      const ph = normPhone10(d.phone);
      skippedOrDeferredAudit.push({
        stagingRecordId: String(r._id),
        originalMemberId: String(d.legacyMemberId || d.memberRef || d.biometricPin || '').trim(),
        fullName: String(d.fullName || d.name || '').trim(),
        phone: String(d.phone || '').trim(),
        biometricPin: String(d.biometricPin || '').trim(),
        sourceFileName: r.sourceFileName || '',
        rowNumber: r.sourceRowNumber || (Number.isFinite(r.rowIndex) ? r.rowIndex + 1 : null),
        validationStatus: r.validationStatus,
        matchStatus: r.matchStatus,
        resolutionAction: r.resolutionAction,
        executionStatus: r.executionStatus,
        executionError: r.executionError || '',
        matchedClientProfileId: r.matchedClientProfileId ? String(r.matchedClientProfileId) : null,
        existsInDb: hasLiveProfile,
        sharedPhoneWith: ph ? (liveByPhone.get(ph) || []).slice(0, 5) : [],
        dependentMembershipCount: origId ? depMembershipByRef.get(origId) || 0 : 0,
        dependentPaymentCount: origId ? depPaymentByRef.get(origId) || 0 : 0,
      });
    }

    if (!origId) continue;
    const prev = uniqueByMemberId.get(origId);
    if (!prev) {
      uniqueByMemberId.set(origId, r);
    } else {
      duplicateStagedMemberRows += 1;
      if (statusRank(r) > statusRank(prev)) {
        uniqueByMemberId.set(origId, r);
      }
    }
  }

  const missingMembers = [];
  const matchedSourceIds = new Set();
  for (const [key, r] of uniqueByMemberId.entries()) {
    const d = r.normalizedData || {};
    const live = liveById.get(key);
    if (live) {
      matchedSourceIds.add(String(live._id));
      continue;
    }
    const ph = normPhone10(d.phone);
    const hardConflict = ['EXISTING_CONFLICT', 'PIN_CONFLICT', 'DEVICE_CONFLICT'].includes(r.matchStatus);
    missingMembers.push({
      stagingRecordId: String(r._id),
      originalMemberId: String(d.legacyMemberId || d.memberRef || d.biometricPin || '').trim(),
      fullName: String(d.fullName || d.name || '').trim(),
      phone: String(d.phone || '').trim(),
      email: String(d.email || '').trim(),
      biometricPin: String(d.biometricPin || '').trim(),
      sourceFileName: r.sourceFileName || '',
      rowNumber: r.sourceRowNumber || (Number.isFinite(r.rowIndex) ? r.rowIndex + 1 : null),
      validationStatus: r.validationStatus,
      validationErrors: r.validationErrors || [],
      matchStatus: r.matchStatus,
      matchEvidence: r.matchEvidence || [],
      resolutionAction: r.resolutionAction,
      resolutionNote: r.resolutionNote || '',
      executionStatus: r.executionStatus,
      executionError: r.executionError || '',
      sharedPhoneWith: ph ? (liveByPhone.get(ph) || []).slice(0, 5) : [],
      dependentMembershipCount: depMembershipByRef.get(key) || 0,
      dependentPaymentCount: depPaymentByRef.get(key) || 0,
      recoverable: r.validationStatus === 'VALID' && !hardConflict,
    });
  }

  const extraLiveProfiles = liveProfiles.filter((p) => !matchedSourceIds.has(String(p._id))).length;

  const summarizeCat = (cat) => {
    const out = { totalStaged: 0, processed: 0, skipped: 0, skippedDuplicate: 0, failed: 0, pending: 0, invalid: 0 };
    for (const row of categoryStats) {
      if (row._id?.category !== cat) continue;
      out.totalStaged += row.count;
      if (row._id.executionStatus === 'PROCESSED') out.processed += row.count;
      else if (row._id.executionStatus === 'FAILED') out.failed += row.count;
      else if (row._id.executionStatus === 'SKIPPED') {
        out.skipped += row.count;
        if (row._id.validationStatus === 'DUPLICATE') out.skippedDuplicate += row.count;
      } else if (row._id.executionStatus === 'PENDING') out.pending += row.count;
      if (row._id.validationStatus === 'INVALID') out.invalid += row.count;
    }
    return out;
  };

  const [dbMembershipCount, dbPaymentCount] = await Promise.all([
    Membership.countDocuments({ tenantId }),
    Payment.countDocuments({ tenantId }),
  ]);

  const membershipSummary = { ...summarizeCat('MEMBERSHIPS'), liveDbCount: dbMembershipCount };
  const paymentSummary = { ...summarizeCat('PAYMENTS'), liveDbCount: dbPaymentCount };

  return {
    sessionId: String(session._id),
    sessionName: session.name || '',
    generatedAt: new Date().toISOString(),
    members: {
      totalStagedRows: stagedMembers.length,
      duplicateStagedRows: duplicateStagedMemberRows,
      uniqueSourceMemberIds: uniqueByMemberId.size,
      liveDbCount: liveProfiles.length,
      matchedCount: matchedSourceIds.size,
      missingCount: missingMembers.length,
      recoverableMissingCount: missingMembers.filter((m) => m.recoverable).length,
      extraLiveProfiles,
      missingMembers,
      skippedOrDeferredAudit,
    },
    memberships: membershipSummary,
    payments: paymentSummary,
  };
};

/**
 * Recovers genuinely missing staged member records even when they have NO dependent membership failures.
 * Preserves exact original Member IDs, phone numbers, and biometric PINs.
 * Keeps biometric mutation queue paused and ensures members without active memberships receive INVALID access.
 */
const recoverMissingStagedMembers = async ({
  sessionId,
  tenantId,
  recordIds = [],
  actorUserId = null,
}) => {
  const session = await MigrationSession.findOne({ _id: sessionId, tenantId });
  if (!session) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }
  if (session.status === 'RUNNING') {
    const err = new Error('Migration execution is currently running.');
    err.statusCode = 409;
    throw err;
  }

  const before = await reconcileSessionSourceToDatabase({ sessionId: session._id, tenantId });
  const wantedIds = Array.isArray(recordIds) && recordIds.length > 0
    ? new Set(recordIds.map((id) => String(id)))
    : null;

  const targets = before.members.missingMembers.filter((m) => {
    if (!m.recoverable) return false;
    if (wantedIds && !wantedIds.has(m.stagingRecordId)) return false;
    return true;
  });

  if (targets.length === 0) {
    return {
      recoveredCount: 0,
      attemptedCount: 0,
      message: 'No recoverable missing member records found.',
      reconciliation: before,
    };
  }

  const targetIds = targets.map((t) => t.stagingRecordId);
  const targetMemberIds = targets.map((t) => t.originalMemberId).filter(Boolean);

  // Reconcile any stale PIN/ID reservations before importing
  for (const t of targets) {
    const candidates = [t.originalMemberId, t.biometricPin].filter(Boolean);
    for (const cand of candidates) {
      await memberIdService.reconcileStalePinOwnership({ tenantId, candidateId: cand }).catch(() => {});
    }
  }

  await MigrationStagingRecord.updateMany(
    {
      _id: { $in: targetIds },
      tenantId,
      sessionId: session._id,
    },
    {
      $set: {
        resolutionAction: 'CREATE_NEW',
        executionStatus: 'PENDING',
        executionError: '',
        affectedField: '',
        suggestedResolution: '',
        retryEligible: true,
        resolutionNote: 'Recovered via source-to-database reconciliation (missing live ClientProfile).',
      },
    }
  );

  if (!['APPROVED', 'PAUSED', 'PARTIALLY_COMPLETED', 'FAILED'].includes(session.status)) {
    session.status = 'PARTIALLY_COMPLETED';
    await session.save();
  }

  await executeMigrationSession({
    sessionId: session._id,
    tenantId,
    actorUserId,
  });

  // Ensure newly recovered members without active memberships are evaluated for INVALID access
  const createdProfiles = await ClientProfile.find({
    tenantId,
    isDeleted: { $ne: true },
    $or: [
      { legacyMemberId: { $in: targetMemberIds } },
      { clientId: { $in: targetMemberIds } },
    ],
  });

  const { syncBiometricAccessForClient } = require('./membershipEligibilityService');
  for (const profile of createdProfiles) {
    await syncBiometricAccessForClient(profile, { actorUserId: actorUserId || null }).catch(() => {});
  }

  const after = await reconcileSessionSourceToDatabase({ sessionId: session._id, tenantId });
  const recoveredCount = Math.max(0, before.members.missingCount - after.members.missingCount);

  return {
    attemptedCount: targets.length,
    recoveredCount,
    recoveredMemberIds: targets
      .filter((t) => !after.members.missingMembers.some((m) => m.stagingRecordId === t.stagingRecordId))
      .map((t) => t.originalMemberId),
    message:
      recoveredCount > 0
        ? `Recovered ${recoveredCount} missing member(s). ${after.members.missingCount} missing remaining.`
        : `0 of ${targets.length} missing member(s) could be recovered. Inspect remaining blockers.`,
    reconciliation: after,
  };
};

module.exports = {
  VALID_TRANSITIONS,
  assertValidTransition,
  classifyStagingFailure,
  generateMigrationPreview,
  approveMigrationSession,
  executeMigrationSession,
  previewMigrationRollback,
  executeMigrationRollback,
  computeSessionBiometricSyncSummary,
  retrySessionBiometricSync,
  getSessionBiometricSyncDetails,
  retryFailedMigrationRecords,
  recoverStaffMigrationSession,
  reconcileSessionSourceToDatabase,
  recoverMissingStagedMembers,
};
