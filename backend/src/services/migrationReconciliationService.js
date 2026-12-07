const crypto = require('node:crypto');
const mongoose = require('mongoose');
const ClientProfile = require('../models/ClientProfile');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const TrainerProfile = require('../models/TrainerProfile');
const Employee = require('../models/Employee');
const MigrationSession = require('../models/MigrationSession');
const MigrationStagingRecord = require('../models/MigrationStagingRecord');
const MembershipPlan = require('../models/MembershipPlan');
const {
  normalizePhone,
  normalizeIndianPhone,
  normalizeGender,
  normalizePlanName,
  normalizeCurrency,
  parseFlexibleDate,
} = require('./migrationParserService');
const { isValidNumericMemberId, isReservedMemberId } = require('./memberIdService');

/**
 * Centralized Identity Matching & Reconciliation Engine for GymOS Migration Center.
 *
 * Matching evidence hierarchy:
 * 1. Verified existing BiometricUserMapping (within tenant + device)
 * 2. Exact legacyMemberId in tenant
 * 3. Exact canonical clientId (Member ID) in tenant
 * 4. Exact biometricPin in tenant
 * 5. Unique verified phone number in tenant (ambiguous phone -> SUGGESTED_MATCH / MANUAL_REVIEW)
 * 6. Unique verified email address in tenant (ambiguous email -> SUGGESTED_MATCH / MANUAL_REVIEW)
 *
 * Never auto-merges individuals based solely on names.
 */

const computeCanonicalSourceIdentity = ({ category, normalized, occurrenceMap }) => {
  const memberKey = String(
    normalized.legacyMemberId || normalized.biometricPin || normalized.memberRef || normalized.phone || normalized.email || normalized.fullName || ''
  )
    .trim()
    .toUpperCase();

  let baseKey = '';
  let useOccurrence = false;

  if (category === 'PAYMENTS') {
    if (normalized.transactionRef) {
      baseKey = `PAY:REF:${String(normalized.transactionRef).trim().toUpperCase()}`;
    } else {
      const dt = normalized.paymentDate ? new Date(normalized.paymentDate).toISOString().slice(0, 10) : '';
      baseKey = `PAY:CANON:${memberKey}:${dt}:${Number(normalized.amount || 0).toFixed(2)}:${normalized.paymentMethod || 'CASH'}`;
      useOccurrence = true;
    }
  } else if (category === 'ATTENDANCE') {
    const dt = normalized.eventTime ? new Date(normalized.eventTime).toISOString() : '';
    baseKey = `ATT:CANON:${memberKey}:${dt}:${normalized.eventType || 'UNKNOWN'}:${normalized.deviceSerial || ''}`;
    useOccurrence = true;
  } else if (category === 'MEMBERSHIPS') {
    const sDt = normalized.startDate ? new Date(normalized.startDate).toISOString().slice(0, 10) : '';
    const eDt = normalized.expiryDate ? new Date(normalized.expiryDate).toISOString().slice(0, 10) : '';
    baseKey = `MS:CANON:${memberKey}:${String(normalized.planName || '').trim().toUpperCase()}:${sDt}:${eDt}`;
  } else if (category === 'MEMBERS') {
    baseKey = `MEM:CANON:${memberKey}`;
  } else if (category === 'BIOMETRIC_MAPPINGS') {
    baseKey = `BIO:CANON:${normalized.biometricPin || ''}:${normalized.deviceSerial || ''}`;
  } else if (category === 'TRAINERS') {
    baseKey = `TRN:CANON:${normalized.email || normalized.phone || normalized.fullName || ''}`;
  } else if (category === 'EMPLOYEES') {
    baseKey = `EMP:CANON:${normalized.legacyEmployeeId || normalized.phone || normalized.email || normalized.fullName || ''}`;
  } else {
    baseKey = `${category}:${memberKey}`;
    useOccurrence = true;
  }

  let canonical = baseKey;
  if (useOccurrence && occurrenceMap) {
    const idx = occurrenceMap.get(baseKey) || 0;
    occurrenceMap.set(baseKey, idx + 1);
    canonical = `${baseKey}#${idx}`;
  }

  const hash = crypto.createHash('sha256').update(canonical).digest('hex');
  return { sourceIdentityKey: hash, fingerprint: hash };
};

const applyMappingToRow = ({ rawRow, mapping = {}, category, dateFormat = 'AUTO' }) => {
  const out = {};
  for (const [srcCol, targetField] of Object.entries(mapping)) {
    if (!targetField || targetField === '__IGNORE__') continue;
    if (rawRow[srcCol] !== undefined) {
      out[targetField] = rawRow[srcCol];
    }
  }

  // Normalize per category
  if (out.fullName !== undefined) out.fullName = String(out.fullName || '').trim().replace(/\s+/g, ' ');
  if (out.phone !== undefined) out.phone = normalizePhone(out.phone);
  if (out.email !== undefined) out.email = String(out.email || '').trim().toLowerCase();
  if (out.biometricPin !== undefined) out.biometricPin = String(out.biometricPin || '').trim();
  if (out.legacyMemberId !== undefined) out.legacyMemberId = String(out.legacyMemberId || '').trim();
  if (out.memberRef !== undefined) out.memberRef = String(out.memberRef || '').trim();
  if (out.deviceSerial !== undefined) out.deviceSerial = String(out.deviceSerial || '').trim().toUpperCase();
  if (out.gender !== undefined) out.gender = normalizeGender(out.gender);
  if (out.planName !== undefined) out.planName = normalizePlanName(out.planName);
  if (out.group !== undefined) out.group = String(out.group || '').trim();
  if (out.trainerName !== undefined) out.trainerName = String(out.trainerName || '').trim();
  if (out.remark !== undefined) out.remark = String(out.remark || '').trim();

  if (category === 'MEMBERS') {
    if (out.dateOfBirth) out.dateOfBirth = parseFlexibleDate(out.dateOfBirth, dateFormat);
    if (out.joiningDate) out.joiningDate = parseFlexibleDate(out.joiningDate, dateFormat);
    if (out.startDate) out.startDate = parseFlexibleDate(out.startDate, dateFormat);
    if (out.expiryDate) out.expiryDate = parseFlexibleDate(out.expiryDate, dateFormat);
    if (out.status) {
      const s = String(out.status).trim().toUpperCase();
      out.status = ['ACTIVE', 'SUSPENDED', 'INACTIVE'].includes(s) ? s : 'ACTIVE';
    } else {
      out.status = 'ACTIVE';
    }
  } else if (category === 'MEMBERSHIPS') {
    out.startDate = parseFlexibleDate(out.startDate, dateFormat);
    out.expiryDate = parseFlexibleDate(out.expiryDate, dateFormat);
    out.amount = normalizeCurrency(out.amount);
    out.discountAmount = normalizeCurrency(out.discountAmount);
    out.paidAmount = normalizeCurrency(out.paidAmount);
    out.outstandingAmount = normalizeCurrency(out.outstandingAmount);
    if (out.status) {
      const s = String(out.status).trim().toUpperCase();
      out.status = ['ACTIVE', 'EXPIRED', 'PAUSED', 'FROZEN', 'CANCELLED', 'PENDING'].includes(s) ? s : 'ACTIVE';
    }
  } else if (category === 'PAYMENTS') {
    out.paymentDate = parseFlexibleDate(out.paymentDate, dateFormat);
    out.amount = normalizeCurrency(out.amount);
    out.refundedAmount = normalizeCurrency(out.refundedAmount);
    out.outstandingAmount = normalizeCurrency(out.outstandingAmount);
    out.paymentMethod = String(out.paymentMethod || 'CASH').trim().toUpperCase();
    out.transactionRef = String(out.transactionRef || '').trim();
    const s = String(out.status || 'PAID').trim().toUpperCase();
    out.status = ['PAID', 'PENDING', 'REFUNDED', 'FAILED'].includes(s) ? s : 'PAID';
  } else if (category === 'ATTENDANCE') {
    const combinedTime = out.eventDate && out.eventTime && !String(out.eventTime).includes('-') && !String(out.eventTime).includes('/')
      ? `${out.eventDate} ${out.eventTime}`
      : out.eventTime || out.eventDate;
    out.eventTime = parseFlexibleDate(combinedTime, dateFormat);
    const dir = String(out.eventType || 'UNKNOWN').trim().toUpperCase();
    out.eventType = ['CHECK_IN', 'CHECK_OUT', 'UNKNOWN'].includes(dir)
      ? dir
      : dir === 'IN'
        ? 'CHECK_IN'
        : dir === 'OUT'
          ? 'CHECK_OUT'
          : 'UNKNOWN';
    const vm = String(out.verificationMethod || 'UNKNOWN').trim().toUpperCase();
    out.verificationMethod = ['FACE', 'FINGERPRINT', 'PASSWORD', 'CARD', 'UNKNOWN', 'MANUAL'].includes(vm) ? vm : 'UNKNOWN';
  } else if (category === 'EMPLOYEES') {
    if (out.joiningDate) out.joiningDate = parseFlexibleDate(out.joiningDate, dateFormat) || new Date();
  }

  return out;
};

const validateNormalizedRow = ({ category, normalized }) => {
  const errors = [];
  if (category === 'MEMBERS') {
    if (!normalized.fullName) errors.push('Member name is required.');
    if (normalized.startDate && normalized.expiryDate && new Date(normalized.expiryDate) < new Date(normalized.startDate)) {
      errors.push('Membership expiry date cannot be earlier than start date.');
    }
    if (normalized.biometricPin && !isValidNumericMemberId(normalized.biometricPin)) {
      errors.push(`Biometric PIN "${normalized.biometricPin}" must be a positive 1-9 digit integer without leading zeros.`);
    }
    if (normalized.biometricPin && isReservedMemberId(normalized.biometricPin)) {
      errors.push(`Biometric PIN "${normalized.biometricPin}" is a reserved system PIN.`);
    }
  } else if (category === 'MEMBERSHIPS') {
    if (!normalized.memberRef) errors.push('Member reference is required.');
    if (!normalized.planName) errors.push('Membership plan name is required.');
    if (!normalized.startDate) errors.push('Valid start date is required.');
    if (!normalized.expiryDate) errors.push('Valid expiry date is required.');
    if (Number.isNaN(normalized.amount)) errors.push('Invalid monetary amount.');
  } else if (category === 'PAYMENTS') {
    if (!normalized.memberRef) errors.push('Member reference is required.');
    if (Number.isNaN(normalized.amount) || normalized.amount < 0) errors.push('Valid non-negative payment amount is required.');
    if (!normalized.paymentDate) errors.push('Valid payment date is required.');
  } else if (category === 'ATTENDANCE') {
    if (!normalized.memberRef) errors.push('Member reference is required.');
    if (!normalized.eventTime) errors.push('Valid attendance timestamp is required.');
  } else if (category === 'TRAINERS') {
    if (!normalized.fullName) errors.push('Trainer name is required.');
    if (!normalized.phone) errors.push('Trainer phone is required.');
    if (!normalized.email) errors.push('Trainer email is required.');
  } else if (category === 'EMPLOYEES') {
    if (!normalized.fullName) errors.push('Employee name is required.');
    if (!normalized.phone) errors.push('Employee phone is required.');
    if (!normalized.department) errors.push('Department is required.');
    if (!normalized.designation) errors.push('Designation is required.');
  } else if (category === 'BIOMETRIC_MAPPINGS') {
    if (!normalized.biometricPin) errors.push('Biometric PIN is required.');
  }
  return errors;
};

/**
 * Stages parsed rows into MigrationStagingRecord and runs batch identity matching & conflict detection
 * without N+1 queries.
 */
const stageAndReconcileSourceRows = async ({
  session,
  sourceId,
  category,
  rows,
  mapping,
}) => {
  const tenantId = session.tenantId;
  const dateFormat = session.config?.dateFormat || 'AUTO';

  // Preload tenant identity indexes in memory for O(1) matching (avoids N+1 queries)
  const [existingClients, existingMappings, existingTrainers, existingEmployees] = await Promise.all([
    ClientProfile.find({ tenantId })
      .select('_id clientId legacyMemberId name phone email branchId')
      .lean(),
    BiometricUserMapping.find({ tenantId, status: 'ACTIVE' })
      .select('_id biometricUserId deviceId subjectType clientProfileId')
      .lean(),
    TrainerProfile.find({ tenantId })
      .select('_id userId biometricUserId')
      .lean(),
    Employee.find({ tenantId })
      .select('_id employeeId fullName biometricUserId')
      .lean(),
  ]);

  const byClientId = new Map();
  const byLegacyId = new Map();
  const byPhone = new Map();
  const byEmail = new Map();

  for (const c of existingClients) {
    if (c.clientId) byClientId.set(String(c.clientId).trim(), c);
    if (c.legacyMemberId) byLegacyId.set(String(c.legacyMemberId).trim().toUpperCase(), c);
    if (c.phone) {
      const p = normalizeIndianPhone(c.phone);
      if (p) {
        if (!byPhone.has(p)) byPhone.set(p, []);
        byPhone.get(p).push(c);
      }
    }
    if (c.email) {
      const em = String(c.email).trim().toLowerCase();
      if (em) {
        if (!byEmail.has(em)) byEmail.set(em, []);
        byEmail.get(em).push(c);
      }
    }
  }

  const mappingByPin = new Map();
  for (const m of existingMappings) {
    const pin = String(m.biometricUserId || '').trim();
    if (!pin) continue;
    if (!mappingByPin.has(pin)) mappingByPin.set(pin, []);
    mappingByPin.get(pin).push(m);
  }

  const staffPins = new Set([
    ...existingTrainers.map((t) => String(t.biometricUserId || '').trim()).filter(Boolean),
    ...existingEmployees.map((e) => String(e.biometricUserId || '').trim()).filter(Boolean),
  ]);

  // Track source-internal duplicates & occurrence counts
  const seenSourcePins = new Map();
  const seenSourceLegacyIds = new Map();
  const seenFingerprints = new Set();
  const occurrenceMap = new Map();

  const preNormalized = rows.map((rawRow) => {
    const normalized = applyMappingToRow({ rawRow, mapping, category, dateFormat });
    const validationErrors = validateNormalizedRow({ category, normalized });
    const { sourceIdentityKey, fingerprint } = computeCanonicalSourceIdentity({
      category,
      normalized,
      occurrenceMap,
    });
    return { rawRow, normalized, validationErrors, sourceIdentityKey, fingerprint };
  });

  // Cross-session duplicate detection: single bulk indexed lookup for prior processed records
  const allKeys = preNormalized.map((x) => x.sourceIdentityKey);
  const priorProcessedDocs = allKeys.length > 0
    ? await MigrationStagingRecord.find({
        tenantId,
        sourceIdentityKey: { $in: allKeys },
        executionStatus: 'PROCESSED',
      })
        .select('sourceIdentityKey')
        .lean()
    : [];
  const priorProcessedSet = new Set(priorProcessedDocs.map((d) => d.sourceIdentityKey));

  const stagingDocs = [];
  const BATCH_SIZE = 200;

  for (let i = 0; i < preNormalized.length; i += 1) {
    const { rawRow, normalized, validationErrors, sourceIdentityKey, fingerprint } = preNormalized[i];

    let validationStatus = validationErrors.length > 0 ? 'INVALID' : 'VALID';
    if (seenFingerprints.has(fingerprint)) {
      validationStatus = 'DUPLICATE';
      validationErrors.push('Duplicate record within uploaded source.');
    } else if (priorProcessedSet.has(sourceIdentityKey)) {
      validationStatus = 'DUPLICATE';
      validationErrors.push('Record was already imported in a previous migration session.');
    }
    seenFingerprints.add(fingerprint);

    let matchStatus = 'NEW_MEMBER';
    const matchEvidence = [];
    let matchedClientProfileId = null;
    let matchedBiometricPin = normalized.biometricPin || '';
    let resolutionAction = 'PENDING';

    if (category === 'MEMBERS' || category === 'BIOMETRIC_MAPPINGS') {
      const pin = normalized.biometricPin || '';
      const legId = normalized.legacyMemberId || '';
      const phone = normalized.phone || '';
      const email = normalized.email || '';

      // Source duplicate PIN / Legacy ID checks
      if (pin) {
        if (seenSourcePins.has(pin)) {
          validationStatus = 'DUPLICATE';
          validationErrors.push(`Duplicate biometric PIN "${pin}" in source (first seen at row ${seenSourcePins.get(pin) + 1}).`);
        } else {
          seenSourcePins.set(pin, i);
        }
      }
      if (legId) {
        if (seenSourceLegacyIds.has(legId)) {
          validationStatus = 'DUPLICATE';
          validationErrors.push(`Duplicate Legacy Member ID "${legId}" in source.`);
        } else {
          seenSourceLegacyIds.set(legId, i);
        }
      }

      // Collision with staff PIN
      if (pin && staffPins.has(pin)) {
        matchStatus = 'PIN_CONFLICT';
        matchEvidence.push(`PIN "${pin}" is already assigned to a Trainer or Employee.`);
      } else {
        const pinMappings = pin ? (mappingByPin.get(pin) || []) : [];
        const pinClientIds = Array.from(new Set(pinMappings.map((m) => String(m.clientProfileId || '')).filter(Boolean)));
        const clientByPinMapping = pinClientIds.length === 1
          ? existingClients.find((c) => String(c._id) === pinClientIds[0])
          : null;
        const clientByDirectId = pin ? byClientId.get(pin) : null;
        const clientByLegacy = legId ? byLegacyId.get(legId) : null;
        const phoneMatches = phone ? (byPhone.get(phone) || []) : [];
        const emailMatches = email ? (byEmail.get(email) || []) : [];

        if (pinClientIds.length > 1) {
          matchStatus = 'DEVICE_CONFLICT';
          matchEvidence.push(`PIN "${pin}" maps to multiple members across devices.`);
        } else if (clientByPinMapping) {
          matchStatus = 'VERIFIED_MATCH';
          matchedClientProfileId = clientByPinMapping._id;
          matchEvidence.push(`Verified BiometricUserMapping for PIN ${pin}`);
        } else if (clientByLegacy) {
          matchStatus = 'VERIFIED_MATCH';
          matchedClientProfileId = clientByLegacy._id;
          matchEvidence.push(`Exact Legacy Member ID match (${legId})`);
        } else if (clientByDirectId) {
          matchStatus = 'VERIFIED_MATCH';
          matchedClientProfileId = clientByDirectId._id;
          matchEvidence.push(`Exact Member ID match (${pin})`);
        } else if (phoneMatches.length === 1 && emailMatches.length <= 1 && (!emailMatches[0] || String(emailMatches[0]._id) === String(phoneMatches[0]._id))) {
          matchStatus = 'SUGGESTED_MATCH';
          matchedClientProfileId = phoneMatches[0]._id;
          matchEvidence.push(`Unique phone match (${phone})`);
        } else if (phoneMatches.length > 1 || emailMatches.length > 1) {
          matchStatus = 'EXISTING_CONFLICT';
          matchEvidence.push('Multiple existing members share this phone or email; manual review required.');
        } else if (category === 'BIOMETRIC_MAPPINGS' && !normalized.memberRef && !phone && !email) {
          matchStatus = 'UNMATCHED_BIOMETRIC';
          matchEvidence.push('Biometric device user without software member match.');
        } else {
          matchStatus = 'NEW_MEMBER';
          resolutionAction = 'CREATE_NEW';
        }
      }

      if (matchStatus === 'VERIFIED_MATCH') {
        resolutionAction = session.config?.conflictPolicy === 'SKIP' ? 'SKIP' : 'LINK_EXISTING';
      }
    } else {
      // MEMBERSHIPS / PAYMENTS / ATTENDANCE / TRAINERS / EMPLOYEES
      resolutionAction = validationStatus === 'VALID' ? 'CREATE_NEW' : 'SKIP';
      if (['MEMBERSHIPS', 'PAYMENTS', 'ATTENDANCE'].includes(category) && normalized.memberRef) {
        const ref = normalized.memberRef;
        const refPhone = normalizeIndianPhone(ref);
        const direct = byClientId.get(ref) || byLegacyId.get(ref.toUpperCase()) || ((byPhone.get(refPhone) || []).length === 1 ? byPhone.get(refPhone)[0] : null);
        if (direct) {
          matchStatus = 'VERIFIED_MATCH';
          matchedClientProfileId = direct._id;
          matchEvidence.push(`Matched existing member ${direct.clientId}`);
        } else {
          matchStatus = 'UNMATCHED_MEMBER';
          matchEvidence.push(`Will resolve against newly staged/imported members on execution (${ref}).`);
        }
      }
    }

    stagingDocs.push({
      tenantId,
      sessionId: session._id,
      sourceId,
      category,
      rowIndex: i,
      fingerprint,
      sourceIdentityKey,
      rawRow,
      normalizedData: normalized,
      validationStatus,
      validationErrors,
      matchStatus,
      matchEvidence,
      matchedClientProfileId,
      matchedBiometricPin,
      resolutionAction,
      batchNumber: Math.floor(i / BATCH_SIZE) + 1,
    });
  }

  // Idempotent bulk upsert by (tenantId, sessionId, fingerprint)
  if (stagingDocs.length > 0) {
    const CHUNK = 1000;
    for (let start = 0; start < stagingDocs.length; start += CHUNK) {
      const slice = stagingDocs.slice(start, start + CHUNK);
      const ops = slice.map((doc) => ({
        updateOne: {
          filter: { tenantId: doc.tenantId, sessionId: doc.sessionId, fingerprint: doc.fingerprint },
          update: { $setOnInsert: doc },
          upsert: true,
        },
      }));
      await MigrationStagingRecord.bulkWrite(ops, { ordered: false });
    }
  }

  return {
    stagedCount: stagingDocs.length,
    validCount: stagingDocs.filter((d) => d.validationStatus === 'VALID').length,
    invalidCount: stagingDocs.filter((d) => d.validationStatus === 'INVALID').length,
    duplicateCount: stagingDocs.filter((d) => d.validationStatus === 'DUPLICATE').length,
    conflictCount: stagingDocs.filter((d) =>
      ['EXISTING_CONFLICT', 'PIN_CONFLICT', 'DEVICE_CONFLICT', 'SUGGESTED_MATCH', 'MANUAL_REVIEW'].includes(d.matchStatus)
    ).length,
  };
};

const resolveStagingConflict = async ({ sessionId, recordId, tenantId, action, targetClientProfileId = null, correctedData = null, actorUserId }) => {
  const record = await MigrationStagingRecord.findOne({ _id: recordId, sessionId, tenantId });
  if (!record) {
    const err = new Error('Staging record not found.');
    err.statusCode = 404;
    throw err;
  }

  const allowed = ['CREATE_NEW', 'LINK_EXISTING', 'CONFIRM_MATCH', 'REJECT_MATCH', 'PRESERVE_LEGACY', 'SKIP', 'DEFER'];
  if (!allowed.includes(action)) {
    const err = new Error(`Invalid resolution action: ${action}`);
    err.statusCode = 400;
    throw err;
  }

  if (targetClientProfileId && mongoose.Types.ObjectId.isValid(targetClientProfileId)) {
    const target = await ClientProfile.findOne({ _id: targetClientProfileId, tenantId }).select('_id').lean();
    if (!target) {
      const err = new Error('Target member profile not found in this tenant.');
      err.statusCode = 404;
      throw err;
    }
    record.matchedClientProfileId = target._id;
  }

  if (correctedData && typeof correctedData === 'object') {
    record.normalizedData = { ...(record.normalizedData || {}), ...correctedData };
    const errs = validateNormalizedRow({ category: record.category, normalized: record.normalizedData });
    record.validationErrors = errs;
    record.validationStatus = errs.length === 0 ? 'VALID' : 'INVALID';
  }

  if (action === 'REJECT_MATCH') {
    record.matchedClientProfileId = null;
    record.matchStatus = 'NEW_MEMBER';
    record.resolutionAction = 'CREATE_NEW';
  } else {
    record.resolutionAction = action;
    if (action === 'CONFIRM_MATCH' || action === 'LINK_EXISTING') {
      record.matchStatus = 'VERIFIED_MATCH';
    }
  }

  record.resolvedBy = actorUserId || null;
  record.resolvedAt = new Date();
  await record.save();

  await MigrationSession.updateOne(
    { _id: sessionId, tenantId },
    {
      $push: {
        auditLogs: {
          action: 'CONFLICT_RESOLVED',
          actorUserId: actorUserId || null,
          timestamp: new Date(),
          details: { recordId: String(record._id), resolutionAction: record.resolutionAction },
        },
      },
    }
  );

  return record;
};

const extractUniquePlansFromStaging = async ({ sessionId, tenantId }) => {
  const [records, existingPlans] = await Promise.all([
    MigrationStagingRecord.find({
      sessionId,
      tenantId,
      category: { $in: ['MEMBERS', 'MEMBERSHIPS'] },
      'normalizedData.planName': { $exists: true, $ne: '' },
    })
      .select('normalizedData.planName normalizedData.startDate normalizedData.expiryDate')
      .lean(),
    MembershipPlan.find({ tenantId })
      .select('_id name price durationDays isActive')
      .lean(),
  ]);

  const existingByNorm = new Map(
    existingPlans.map((p) => [normalizePlanName(p.name).toUpperCase(), p])
  );

  const planMap = new Map();
  for (const r of records) {
    const cleanName = normalizePlanName(r.normalizedData?.planName);
    if (!cleanName) continue;
    const key = cleanName.toUpperCase();
    if (!planMap.has(key)) {
      const matched = existingByNorm.get(key) || null;
      let inferredDurationDays = null;
      if (r.normalizedData?.startDate && r.normalizedData?.expiryDate) {
        const diff = Math.round(
          (new Date(r.normalizedData.expiryDate).getTime() - new Date(r.normalizedData.startDate).getTime()) / 86400000
        );
        if (diff > 0 && diff <= 3660) inferredDurationDays = diff;
      }
      planMap.set(key, {
        importedKey: key,
        planName: cleanName,
        recordCount: 0,
        matchedPlanId: matched ? String(matched._id) : null,
        matchedPlanName: matched ? matched.name : null,
        inferredDurationDays,
        suggestedAction: matched ? 'MAP_EXISTING' : 'CREATE_NEW',
      });
    }
    planMap.get(key).recordCount += 1;
  }

  return {
    extractedPlans: Array.from(planMap.values()).sort((a, b) => b.recordCount - a.recordCount),
    existingPlans: existingPlans.map((p) => ({
      _id: String(p._id),
      name: p.name,
      price: p.price,
      durationDays: p.durationDays,
      isActive: p.isActive,
    })),
  };
};

module.exports = {
  applyMappingToRow,
  validateNormalizedRow,
  stageAndReconcileSourceRows,
  resolveStagingConflict,
  extractUniquePlansFromStaging,
};
