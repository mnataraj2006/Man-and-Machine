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
const MigrationSession = require('../models/MigrationSession');
const MigrationStagingRecord = require('../models/MigrationStagingRecord');
const memberIdService = require('./memberIdService');
const biometricCompatibilityService = require('./biometricCompatibilityService');
const socketService = require('./socketService');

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
    totalRecords: records.length,
    validRecords: 0,
    invalidRecords: 0,
    duplicateRecords: 0,
    newMembers: 0,
    existingMembers: 0,
    matchedBiometric: 0,
    unmatchedBiometric: 0,
    idConflicts: 0,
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
      continue;
    }

    if (['EXISTING_CONFLICT', 'PIN_CONFLICT', 'DEVICE_CONFLICT', 'SUGGESTED_MATCH', 'MANUAL_REVIEW'].includes(r.matchStatus) && r.resolutionAction === 'PENDING') {
      summary.recordsRequiringReview += 1;
      if (['PIN_CONFLICT', 'DEVICE_CONFLICT'].includes(r.matchStatus)) summary.idConflicts += 1;
    }

    if (r.category === 'MEMBERS') {
      if (r.matchStatus === 'NEW_MEMBER' || r.resolutionAction === 'CREATE_NEW') summary.newMembers += 1;
      else if (r.matchedClientProfileId) summary.existingMembers += 1;
      if (r.normalizedData?.biometricPin) summary.matchedBiometric += 1;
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
      matchStatus: { $in: ['EXISTING_CONFLICT', 'PIN_CONFLICT', 'DEVICE_CONFLICT', 'SUGGESTED_MATCH', 'MANUAL_REVIEW'] },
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
const executeMigrationSession = async ({ sessionId, tenantId, actorUserId = null, batchSize = 200 }) => {
  const session = await MigrationSession.findOne({ _id: sessionId, tenantId });
  if (!session) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }

  if (!['APPROVED', 'PAUSED', 'PARTIALLY_COMPLETED', 'RUNNING'].includes(session.status)) {
    const err = new Error(`Migration cannot execute from status ${session.status}. Explicit approval is required.`);
    err.statusCode = 409;
    throw err;
  }

  const destBranchId = session.config?.destinationBranchId || session.branchId;
  if (!destBranchId) {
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

  const [plans, devices] = await Promise.all([
    MembershipPlan.find({ tenantId }).lean(),
    BiometricDevice.find({ tenantId }).lean(),
  ]);
  const planByName = new Map(plans.map((p) => [String(p.name || '').trim().toLowerCase(), p]));
  const deviceBySerial = new Map(devices.map((d) => [String(d.serialNumber || '').trim().toUpperCase(), d]));
  const defaultDevice = devices.find((d) => String(d.branchId) === String(destBranchId) && d.isActive) || devices[0] || null;

  // Helper to resolve a memberRef (clientId, legacyMemberId, or phone) to ClientProfile
  const memberCache = new Map();
  const resolveMemberProfile = async (ref) => {
    const clean = String(ref || '').trim();
    if (!clean) return null;
    if (memberCache.has(clean)) return memberCache.get(clean);

    const found = await ClientProfile.findOne({
      tenantId,
      $or: [
        { clientId: clean },
        { legacyMemberId: clean.toUpperCase() },
        { phone: clean.replace(/\D/g, '').slice(-10) },
      ],
    }).lean();
    if (found) memberCache.set(clean, found);
    return found;
  };

  const CATEGORY_ORDER = ['MEMBERS', 'BIOMETRIC_MAPPINGS', 'TRAINERS', 'EMPLOYEES', 'MEMBERSHIPS', 'PAYMENTS', 'ATTENDANCE'];
  let maxNumericImported = 0;

  for (const category of CATEGORY_ORDER) {
    let hasMore = true;
    while (hasMore) {
      // Check for PAUSE / CANCEL between batches
      const freshSession = await MigrationSession.findById(session._id).select('status progress').lean();
      if (!freshSession || ['PAUSED', 'CANCELLED'].includes(freshSession.status)) {
        return freshSession;
      }

      const batch = await MigrationStagingRecord.find({
        sessionId: session._id,
        tenantId,
        category,
        validationStatus: 'VALID',
        executionStatus: 'PENDING',
      })
        .sort({ rowIndex: 1 })
        .limit(batchSize);

      if (batch.length === 0) {
        hasMore = false;
        break;
      }

      let batchSucceeded = 0;
      let batchFailed = 0;
      let batchSkipped = 0;
      const batchErrors = [];

      for (const rec of batch) {
        try {
          if (rec.resolutionAction === 'SKIP' || rec.resolutionAction === 'DEFER') {
            rec.executionStatus = 'SKIPPED';
            await rec.save();
            batchSkipped += 1;
            continue;
          }

          const d = rec.normalizedData || {};

          if (category === 'MEMBERS') {
            let targetProfile = null;
            if (rec.matchedClientProfileId && ['LINK_EXISTING', 'CONFIRM_MATCH'].includes(rec.resolutionAction)) {
              targetProfile = await ClientProfile.findOne({ _id: rec.matchedClientProfileId, tenantId });
              if (!targetProfile) throw new Error('Matched ClientProfile not found.');
            } else {
              // Determine canonical Member ID (preserve compatible biometric PIN if conflict-free)
              let desiredClientId = '';
              let memberIdSource = 'UNIFIED_SEQUENCE';
              const candidatePin = String(d.biometricPin || '').trim();
              if (candidatePin && memberIdService.isValidNumericMemberId(candidatePin) && !memberIdService.isReservedMemberId(candidatePin)) {
                const collisions = await memberIdService.findTenantIdCollisions({ tenantId, candidateId: candidatePin });
                if (collisions.length === 0) {
                  desiredClientId = candidatePin;
                  memberIdSource = 'IMPORTED';
                  const n = Number(candidatePin);
                  if (n > maxNumericImported) maxNumericImported = n;
                }
              }

              targetProfile = await ClientProfile.create({
                tenantId,
                branchId: destBranchId,
                ...(desiredClientId ? { clientId: desiredClientId } : {}),
                legacyMemberId: d.legacyMemberId || '',
                memberIdSource,
                idReconciliationStatus: desiredClientId || !candidatePin ? 'UNIFIED' : 'LEGACY_MISMATCH',
                name: d.fullName,
                phone: d.phone || '',
                email: d.email || '',
                gender: d.gender || '',
                dateOfBirth: d.dateOfBirth || null,
                joiningDate: d.joiningDate || new Date(),
                address: d.address || '',
                emergencyContact: d.emergencyContact || '',
                status: d.status || 'ACTIVE',
                registrationSource: 'ADMIN_REGISTERED',
                accountAccessStatus: 'NOT_CREATED',
              });

              rec.createdTargetModel = 'ClientProfile';
              rec.createdTargetId = targetProfile._id;
            }

            // Preserve existing biometric PIN mapping WITHOUT overwriting device or marking physically verified
            const pinToMap = String(d.biometricPin || '').trim();
            const targetDevice = (d.deviceSerial && deviceBySerial.get(d.deviceSerial)) || defaultDevice;
            if (pinToMap && targetDevice) {
              const compat = await biometricCompatibilityService.validateMemberIdForDevice({
                memberId: pinToMap,
                device: targetDevice,
                clientProfileId: targetProfile._id,
              });
              if (compat.compatible || compat.reasonCode === 'DEVICE_PIN_COLLISION') {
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

                await BiometricEnrollment.updateOne(
                  { clientProfileId: targetProfile._id, branchId: targetDevice.branchId || destBranchId },
                  {
                    $setOnInsert: {
                      tenantId,
                      subjectType: 'CLIENT',
                      clientProfileId: targetProfile._id,
                      branchId: targetDevice.branchId || destBranchId,
                      assignedDeviceId: targetDevice._id,
                      biometricUserId: pinToMap,
                      status: 'AWAITING_PHYSICAL_ENROLLMENT',
                      deviceEnrollmentStatus: 'AWAITING_PHYSICAL',
                      consentStatus: 'PENDING', // Consent must still be granted before activating access
                      accessState: 'PENDING',
                      mappingType: pinToMap === targetProfile.clientId ? 'UNIFIED' : 'LEGACY_MISMATCH',
                    },
                  },
                  { upsert: true }
                );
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
            const profile = rec.matchedClientProfileId
              ? await ClientProfile.findOne({ _id: rec.matchedClientProfileId, tenantId }).lean()
              : await resolveMemberProfile(d.memberRef);
            if (!profile) throw new Error(`Member not found for reference "${d.memberRef}".`);

            const mappedPlanId = session.config?.planMappings?.[d.planName];
            const plan = (mappedPlanId && plans.find((p) => String(p._id) === String(mappedPlanId))) ||
              planByName.get(String(d.planName || '').trim().toLowerCase()) ||
              null;

            const status = d.status || (d.expiryDate && new Date(d.expiryDate) < new Date() ? 'EXPIRED' : 'ACTIVE');
            const m = await Membership.create({
              tenantId,
              branchId: profile.branchId || destBranchId,
              clientProfileId: profile._id,
              userId: profile.userId || null,
              planId: plan?._id || null,
              planName: plan?.name || d.planName,
              startDate: d.startDate,
              expiryDate: d.expiryDate,
              status,
              basePrice: Number(d.amount || 0),
              finalAmount: Number(d.amount || 0),
              amount: Number(d.amount || 0),
              discountAmount: Number(d.discountAmount || 0),
              paidAmount: Number(d.paidAmount ?? d.amount ?? 0),
              outstandingAmount: Number(d.outstandingAmount || 0),
              paymentStatus: Number(d.outstandingAmount || 0) > 0 ? 'PARTIALLY_PAID' : 'PAID',
            });
            rec.createdTargetModel = 'Membership';
            rec.createdTargetId = m._id;
          } else if (category === 'PAYMENTS') {
            if (session.config?.importHistoricalFinancials === false) {
              rec.executionStatus = 'SKIPPED';
              await rec.save();
              batchSkipped += 1;
              continue;
            }
            const profile = rec.matchedClientProfileId
              ? await ClientProfile.findOne({ _id: rec.matchedClientProfileId, tenantId }).lean()
              : await resolveMemberProfile(d.memberRef);
            if (!profile) throw new Error(`Member not found for payment reference "${d.memberRef}".`);

            const idempotencyKey = `mig:${session._id}:${rec.fingerprint}`;
            const txId = d.transactionRef
              ? `MIG-${String(session._id).slice(-6)}-${d.transactionRef}`
              : `MIG-${String(session._id).slice(-6)}-${rec.rowIndex}`;

            const existingPay = await Payment.findOne({
              tenantId,
              $or: [{ idempotencyKey }, { transactionId: txId }],
            }).lean();
            if (existingPay) {
              rec.executionStatus = 'SKIPPED';
              await rec.save();
              batchSkipped += 1;
              continue;
            }

            const p = await Payment.create({
              tenantId,
              branchId: profile.branchId || destBranchId,
              clientProfileId: profile._id,
              userId: profile.userId || null,
              transactionId: txId,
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
              rec.executionStatus = 'SKIPPED';
              await rec.save();
              batchSkipped += 1;
              continue;
            }
            const profile = rec.matchedClientProfileId
              ? await ClientProfile.findOne({ _id: rec.matchedClientProfileId, tenantId }).lean()
              : await resolveMemberProfile(d.memberRef);
            if (!profile) throw new Error(`Member not found for attendance reference "${d.memberRef}".`);

            const targetDevice = (d.deviceSerial && deviceBySerial.get(d.deviceSerial)) || defaultDevice;
            const rawRef = `mig:${session._id}:${rec.fingerprint}`;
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
            const emp = await Employee.create({
              tenantId,
              branchId: destBranchId,
              employeeId: d.legacyEmployeeId || undefined,
              fullName: d.fullName,
              phone: d.phone,
              email: d.email || '',
              department: d.department,
              designation: d.designation,
              biometricUserId: d.biometricPin || '',
              joiningDate: d.joiningDate || new Date(),
              employmentStatus: 'ACTIVE',
            });
            rec.createdTargetModel = 'Employee';
            rec.createdTargetId = emp._id;
          } else if (category === 'TRAINERS') {
            // Do not import passwords; create PENDING_ACTIVATION user + TrainerProfile
            const existingUser = await User.findOne({ email: d.email }).lean();
            if (existingUser) throw new Error(`Trainer email "${d.email}" already exists.`);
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
            const tp = await TrainerProfile.create({
              tenantId,
              branchId: destBranchId,
              userId: u._id,
              biometricUserId: d.biometricPin || '',
              employmentStatus: d.employmentStatus || 'FULL_TIME',
            });
            rec.createdTargetModel = 'TrainerProfile';
            rec.createdTargetId = tp._id;
          }

          rec.executionStatus = 'PROCESSED';
          await rec.save();
          batchSucceeded += 1;
        } catch (rowErr) {
          rec.executionStatus = 'FAILED';
          rec.executionError = rowErr.message;
          await rec.save();
          batchFailed += 1;
          if (batchErrors.length < 10) batchErrors.push(`Row ${rec.rowIndex + 1} (${category}): ${rowErr.message}`);
        }
      }

      // Persist durable checkpoint
      const updated = await MigrationSession.findOneAndUpdate(
        { _id: session._id, tenantId },
        {
          $inc: {
            'progress.processed': batchSucceeded + batchFailed + batchSkipped,
            'progress.succeeded': batchSucceeded,
            'progress.failed': batchFailed,
            'progress.skipped': batchSkipped,
            'progress.lastCheckpointBatch': 1,
          },
          $set: {
            'progress.stage': `IMPORTING_${category}`,
            ...(batchErrors.length > 0 ? { 'progress.recentErrors': batchErrors } : {}),
          },
        },
        { returnDocument: 'after' }
      ).lean();

      emitMigrationProgress(tenantId, session._id, updated.progress);
    }
  }

  if (maxNumericImported > 0) {
    await memberIdService.advanceMemberIdSequence({ tenantId, minSequence: maxNumericImported });
  }

  // Post-execution database reconciliation
  const [processedCount, failedCount, skippedCount] = await Promise.all([
    MigrationStagingRecord.countDocuments({ sessionId: session._id, tenantId, executionStatus: 'PROCESSED' }),
    MigrationStagingRecord.countDocuments({ sessionId: session._id, tenantId, executionStatus: 'FAILED' }),
    MigrationStagingRecord.countDocuments({ sessionId: session._id, tenantId, executionStatus: 'SKIPPED' }),
  ]);

  const finalStatus = failedCount > 0 ? (processedCount > 0 ? 'PARTIALLY_COMPLETED' : 'FAILED') : 'COMPLETED';

  const finalized = await MigrationSession.findOneAndUpdate(
    { _id: session._id, tenantId },
    {
      $set: {
        status: finalStatus,
        'progress.stage': finalStatus,
        'progress.completedAt': new Date(),
        reconciliationReport: {
          verifiedAt: new Date().toISOString(),
          processedCount,
          failedCount,
          skippedCount,
        },
      },
      $push: {
        auditLogs: {
          action: 'MIGRATION_EXECUTION_FINISHED',
          actorUserId,
          timestamp: new Date(),
          details: { finalStatus, processedCount, failedCount, skippedCount },
        },
      },
    },
    { returnDocument: 'after' }
  );

  emitMigrationProgress(tenantId, session._id, finalized.progress);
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

  const createdIdsSet = new Set(createdRecords.map((r) => String(r.createdTargetId)));
  const createdClientIds = createdRecords
    .filter((r) => r.createdTargetModel === 'ClientProfile')
    .map((r) => r.createdTargetId);

  let blockedClientCount = 0;
  if (createdClientIds.length > 0) {
    const [postAtt, postPay] = await Promise.all([
      Attendance.find({ tenantId, clientProfileId: { $in: createdClientIds } }).select('clientProfileId').lean(),
      Payment.find({ tenantId, clientProfileId: { $in: createdClientIds } }).select('clientProfileId _id').lean(),
    ]);
    const blockedSet = new Set();
    for (const a of postAtt) {
      if (!createdIdsSet.has(String(a._id))) blockedSet.add(String(a.clientProfileId));
    }
    for (const p of postPay) {
      if (!createdIdsSet.has(String(p._id))) blockedSet.add(String(p.clientProfileId));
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

  return { rolledBack: true, rolledBackCount, session };
};

module.exports = {
  VALID_TRANSITIONS,
  assertValidTransition,
  generateMigrationPreview,
  approveMigrationSession,
  executeMigrationSession,
  previewMigrationRollback,
  executeMigrationRollback,
};
