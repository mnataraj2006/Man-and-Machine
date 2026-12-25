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
const Membership = require('../models/Membership');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const dashboardCache = require('../utils/dashboardCache');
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

const BLOCKING_MATCH_STATUSES = [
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
  'MANUAL_REVIEW',
  'UNMATCHED_BIOMETRIC',
  'ARCHIVED_MATCH',
];

const NON_AUTO_MERGE_STATUSES = [
  'EXISTING_CONFLICT',
  'PIN_CONFLICT',
  'DEVICE_CONFLICT',
  'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
  'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
  'DEVICE_PIN_ALREADY_EXISTS',
  'SHARED_CONTACT_MATCH',
  'MANUAL_REVIEW',
];

const normalizeNameTokens = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

const areNamesLikelySamePerson = (nameA, nameB) => {
  const a = String(nameA || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const b = String(nameB || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) return true;
  const tokensA = normalizeNameTokens(nameA);
  const tokensB = new Set(normalizeNameTokens(nameB));
  if (tokensA.length === 0 || tokensB.size === 0) return false;
  const overlap = tokensA.filter((t) => tokensB.has(t)).length;
  return overlap >= Math.min(tokensA.length, tokensB.size) && overlap >= 1;
};

const MEMBER_CATEGORY_GROUP = ['MEMBERS', 'ACTIVE_MEMBERS', 'ALL_MEMBERS'];

const getLocalDateKey = (date, timeZone = 'Asia/Kolkata') => {
  if (!date) return '';
  const dt = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(dt.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(dt);
  } catch {
    return dt.toISOString().slice(0, 10);
  }
};

/**
 * Centralized timezone-aware membership eligibility determination for migration.
 * Never lets an imported ACTIVE status override expired dates, freeze, suspension, or cancellation.
 * Flags conflicts when imported status disagrees with start/expiry dates.
 */
const evaluateImportedMembershipStatus = ({
  startDate = null,
  expiryDate = null,
  importedStatus = '',
  freezeStartDate = null,
  freezeEndDate = null,
  timezone = 'Asia/Kolkata',
  now = new Date(),
} = {}) => {
  const raw = String(importedStatus || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  const todayKey = getLocalDateKey(now, timezone);
  const startKey = getLocalDateKey(startDate, timezone);
  const expiryKey = getLocalDateKey(expiryDate, timezone);
  const freezeStartKey = getLocalDateKey(freezeStartDate, timezone);
  const freezeEndKey = getLocalDateKey(freezeEndDate, timezone);

  let hasConflict = false;
  let conflictReason = '';

  const isExplicitlyCancelled = ['CANCELLED', 'CANCELED', 'TERMINATED', 'REVOKED'].includes(raw);
  const isExplicitlySuspended = ['PAUSED', 'SUSPENDED', 'HOLD', 'ON_HOLD'].includes(raw);
  const isExplicitlyFrozen = ['FROZEN', 'FREEZE'].includes(raw) || Boolean(
    freezeStartKey && (!freezeEndKey || freezeEndKey >= todayKey) && freezeStartKey <= todayKey
  );
  const isExplicitlyExpired = ['EXPIRED', 'INACTIVE', 'ENDED', 'COMPLETED'].includes(raw);
  const isExplicitlyActive = ['ACTIVE', 'RUNNING', 'VALID', 'CURRENT'].includes(raw);
  const isExplicitlyFuture = ['FUTURE', 'UPCOMING', 'SCHEDULED', 'PENDING'].includes(raw);

  if (isExplicitlyCancelled) {
    return {
      status: 'CANCELLED',
      eligibilityStatus: 'CANCELLED',
      hasConflict: false,
      conflictReason: '',
    };
  }

  if (isExplicitlyFrozen) {
    return {
      status: 'FROZEN',
      eligibilityStatus: 'FROZEN',
      hasConflict: false,
      conflictReason: '',
    };
  }

  if (isExplicitlySuspended) {
    return {
      status: 'PAUSED',
      eligibilityStatus: 'SUSPENDED',
      hasConflict: false,
      conflictReason: '',
    };
  }

  if (!expiryKey) {
    return {
      status: isExplicitlyExpired ? 'EXPIRED' : isExplicitlyFuture ? 'UPCOMING' : 'PENDING',
      eligibilityStatus: isExplicitlyExpired ? 'EXPIRED' : isExplicitlyFuture ? 'FUTURE' : 'UNKNOWN',
      hasConflict: isExplicitlyActive,
      conflictReason: isExplicitlyActive
        ? 'Imported status is ACTIVE but expiry date is missing; manual review required.'
        : '',
    };
  }

  if (expiryKey < todayKey) {
    if (isExplicitlyActive) {
      conflictReason = `Source status was ACTIVE, but expiry date (${expiryKey}) has passed (today is ${todayKey}). Evaluated as EXPIRED (INVALID access).`;
    }
    return {
      status: 'EXPIRED',
      eligibilityStatus: 'EXPIRED',
      hasConflict: false,
      conflictReason,
    };
  }

  if (startKey && startKey > todayKey) {
    if (isExplicitlyExpired) {
      hasConflict = true;
      conflictReason = `Imported status is EXPIRED but membership starts in the future (${startKey}).`;
    }
    return {
      status: 'UPCOMING',
      eligibilityStatus: 'FUTURE',
      hasConflict,
      conflictReason,
    };
  }

  // Date range spans today -> ACTIVE by date
  if (isExplicitlyExpired) {
    hasConflict = true;
    conflictReason = `Imported status is EXPIRED but membership dates (${startKey || '—'} to ${expiryKey}) are currently valid.`;
  }

  return {
    status: 'ACTIVE',
    eligibilityStatus: 'ACTIVE',
    hasConflict,
    conflictReason,
  };
};

const getLogicalCategory = (category = 'MEMBERS') => {
  const upper = String(category || 'MEMBERS').toUpperCase();
  if (MEMBER_CATEGORY_GROUP.includes(upper)) return 'MEMBERS';
  return upper;
};

const getLogicalCategoryFilter = (category = 'MEMBERS') => {
  const logical = getLogicalCategory(category);
  return logical === 'MEMBERS' ? { $in: MEMBER_CATEGORY_GROUP } : logical;
};

const computeCanonicalSourceIdentity = ({ category, normalized, occurrenceMap, sourceId = '', sourcePlatform = 'GENERIC_SPREADSHEET', rowIndex = 0 }) => {
  const effectiveCategory = getLogicalCategory(category);
  const platformKey = String(sourcePlatform || 'GENERIC_SPREADSHEET').trim().toUpperCase();
  const memberKey = String(
    normalized.legacyMemberId || normalized.biometricPin || normalized.memberRef || normalized.phone || normalized.email || normalized.fullName || ''
  )
    .trim()
    .toUpperCase();

  let baseKey = '';
  let useOccurrence = false;

  if (effectiveCategory === 'PAYMENTS') {
    const srcPayId = String(normalized.sourcePaymentId || '').trim().toUpperCase();
    if (srcPayId) {
      baseKey = `PAY:ID:${platformKey}:${srcPayId}`;
    } else if (normalized.transactionRef) {
      baseKey = `PAY:REF:${platformKey}:${String(normalized.transactionRef).trim().toUpperCase()}`;
    } else {
      const dt = normalized.paymentDate ? new Date(normalized.paymentDate).toISOString().slice(0, 10) : '';
      baseKey = `PAY:CANON:${platformKey}:${memberKey}:${dt}:${Number(normalized.amount || 0).toFixed(2)}:${normalized.paymentMethod || 'CASH'}`;
      useOccurrence = true;
    }
  } else if (effectiveCategory === 'ATTENDANCE') {
    const dt = normalized.eventTime ? new Date(normalized.eventTime).toISOString() : '';
    baseKey = `ATT:CANON:${platformKey}:${memberKey}:${dt}:${normalized.eventType || 'UNKNOWN'}:${normalized.deviceSerial || ''}`;
    useOccurrence = true;
  } else if (effectiveCategory === 'MEMBERSHIP_PLANS') {
    const srcPlanId = String(normalized.sourcePlanId || '').trim().toUpperCase();
    if (srcPlanId) {
      baseKey = `PLAN:ID:${platformKey}:${srcPlanId}`;
    } else {
      const pName = String(normalized.planName || '').trim().toUpperCase();
      const dur = normalized.durationDays ?? 'NONE';
      const pr = normalized.price ?? 'NONE';
      baseKey = `PLAN:NAME:${platformKey}:${pName}:${dur}:${pr}`;
    }
  } else if (effectiveCategory === 'MEMBERSHIPS') {
    const srcMemId = String(normalized.sourceMembershipId || '').trim().toUpperCase();
    if (srcMemId) {
      baseKey = `MS:ID:${platformKey}:${srcMemId}`;
    } else {
      const sDt = normalized.startDate ? new Date(normalized.startDate).toISOString().slice(0, 10) : '';
      const eDt = normalized.expiryDate ? new Date(normalized.expiryDate).toISOString().slice(0, 10) : '';
      baseKey = `MS:CANON:${platformKey}:${memberKey}:${String(normalized.planName || '').trim().toUpperCase()}:${sDt}:${eDt}`;
    }
  } else if (effectiveCategory === 'MEMBERS') {
    baseKey = `MEM:CANON:${platformKey}:${memberKey}`;
  } else if (effectiveCategory === 'BIOMETRIC_MAPPINGS') {
    baseKey = `BIO:CANON:${platformKey}:${normalized.biometricPin || ''}:${normalized.deviceSerial || ''}`;
  } else if (effectiveCategory === 'TRAINERS') {
    baseKey = `TRN:CANON:${platformKey}:${normalized.email || normalized.phone || normalized.fullName || ''}`;
  } else if (effectiveCategory === 'EMPLOYEES') {
    baseKey = `EMP:CANON:${platformKey}:${normalized.legacyEmployeeId || normalized.phone || normalized.email || normalized.fullName || ''}`;
  } else {
    baseKey = `${effectiveCategory}:${platformKey}:${memberKey}`;
    useOccurrence = true;
  }

  let canonical = baseKey;
  if (useOccurrence && occurrenceMap) {
    const idx = occurrenceMap.get(baseKey) || 0;
    occurrenceMap.set(baseKey, idx + 1);
    canonical = `${baseKey}#${idx}`;
  }

  const identityHash = crypto.createHash('sha256').update(canonical).digest('hex');
  // Strictly source-row identity so mapping edits, overlapping files, and retries never collide on fingerprint.
  // Logical cross-file deduplication uses sourceIdentityKey separately.
  const rowFingerprint = crypto
    .createHash('sha256')
    .update(`ROW:${sourceId}:${rowIndex}`)
    .digest('hex');
  return { sourceIdentityKey: identityHash, fingerprint: rowFingerprint };
};

const normalizeEmploymentType = (val) => {
  const clean = String(val || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!clean) return 'FULL_TIME';
  if (['FULL_TIME', 'FULLTIME', 'FT', 'PERMANENT'].includes(clean)) return 'FULL_TIME';
  if (['PART_TIME', 'PARTTIME', 'PT'].includes(clean)) return 'PART_TIME';
  if (['CONTRACT', 'CONTRACTOR', 'FREELANCE'].includes(clean)) return 'CONTRACT';
  if (['TEMPORARY', 'TEMP'].includes(clean)) return 'TEMPORARY';
  if (['INTERN', 'INTERNSHIP', 'TRAINEE'].includes(clean)) return 'INTERN';
  return 'OTHER';
};

const normalizeEmployeeStatus = (val) => {
  const clean = String(val || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!clean || ['ACTIVE', 'WORKING', 'ENABLED'].includes(clean)) return 'ACTIVE';
  if (['ON_LEAVE', 'LEAVE'].includes(clean)) return 'ON_LEAVE';
  if (['RESIGNED', 'LEFT'].includes(clean)) return 'RESIGNED';
  if (['TERMINATED', 'FIRED', 'DISMISSED'].includes(clean)) return 'TERMINATED';
  if (['INACTIVE', 'DISABLED', 'ARCHIVED'].includes(clean)) return 'INACTIVE';
  return 'ACTIVE';
};

const applyMappingToRow = ({ rawRow, mapping = {}, category, dateFormat = 'AUTO', sessionConfig = null }) => {
  const out = {};
  const stagedMetadata = {};
  for (const [srcCol, targetField] of Object.entries(mapping)) {
    if (!targetField || targetField === '__IGNORE__') continue;
    if (rawRow[srcCol] !== undefined) {
      if (targetField === '__STAGED_METADATA__') {
        if (String(rawRow[srcCol] || '').trim() !== '') {
          stagedMetadata[srcCol] = rawRow[srcCol];
        }
      } else {
        out[targetField] = rawRow[srcCol];
      }
    }
  }
  if (Object.keys(stagedMetadata).length > 0) {
    out.stagedMetadata = stagedMetadata;
  }

  // Normalize per category
  if (out.firstName !== undefined) out.firstName = String(out.firstName || '').trim().replace(/\s+/g, ' ');
  if (out.lastName !== undefined) out.lastName = String(out.lastName || '').trim().replace(/\s+/g, ' ');
  if (out.fullName !== undefined) {
    out.fullName = String(out.fullName || '').trim().replace(/\s+/g, ' ');
  } else if (out.firstName || out.lastName) {
    out.fullName = [out.firstName, out.lastName].filter(Boolean).join(' ').trim();
  }
  if (out.phone !== undefined) out.phone = normalizePhone(out.phone);
  if (out.alternatePhone !== undefined) out.alternatePhone = normalizePhone(out.alternatePhone);
  if (out.email !== undefined) out.email = String(out.email || '').trim().toLowerCase();
  if (out.biometricPin !== undefined) out.biometricPin = String(out.biometricPin || '').trim();
  if (out.legacyMemberId !== undefined) out.legacyMemberId = String(out.legacyMemberId || '').trim();
  if (out.memberRef !== undefined) out.memberRef = String(out.memberRef || '').trim();
  if (out.deviceSerial !== undefined) out.deviceSerial = String(out.deviceSerial || '').trim().toUpperCase();
  if (out.gender !== undefined) out.gender = normalizeGender(out.gender);
  if (out.planName !== undefined) out.planName = normalizePlanName(out.planName);
  if (out.group !== undefined) out.group = String(out.group || '').trim().replace(/\s+/g, ' ');
  if (out.trainerName !== undefined) out.trainerName = String(out.trainerName || '').trim().replace(/\s+/g, ' ');
  if (out.remark !== undefined) out.remark = String(out.remark || '').trim();
  if (out.emergencyContactName !== undefined) out.emergencyContactName = String(out.emergencyContactName || '').trim();
  if (out.emergencyContact !== undefined) out.emergencyContact = normalizePhone(out.emergencyContact);
  if (out.branchName !== undefined) out.branchName = String(out.branchName || '').trim();
  if (out.externalBranchRef !== undefined) out.externalBranchRef = String(out.externalBranchRef || '').trim();
  if (out.membershipDuration !== undefined) {
    const dur = Number.parseInt(String(out.membershipDuration).replace(/\D/g, ''), 10);
    out.membershipDuration = Number.isFinite(dur) && dur > 0 ? dur : null;
  }

  if (category === 'MEMBERSHIP_PLANS') {
    out.sourcePlanId = String(out.sourcePlanId || '').trim();
    out.planName = normalizePlanName(out.planName);
    out.description = String(out.description || '').trim();
    const rawUnit = String(out.durationUnit || '').trim().toUpperCase();
    out.durationUnit = ['DAY', 'DAYS', 'WEEK', 'WEEKS', 'MONTH', 'MONTHS', 'YEAR', 'YEARS'].includes(rawUnit)
      ? rawUnit.replace(/S$/, '')
      : '';
    if (out.durationDays !== undefined && out.durationDays !== '') {
      const rawDurStr = String(out.durationDays).trim().toLowerCase();
      const numMatch = rawDurStr.match(/(\d+(?:\.\d+)?)/);
      const parsedNum = numMatch ? Number(numMatch[1]) : NaN;
      if (Number.isFinite(parsedNum) && parsedNum > 0) {
        if (out.durationUnit === 'YEAR' || /year|yr/.test(rawDurStr)) out.durationDays = Math.round(parsedNum * 365);
        else if (out.durationUnit === 'MONTH' || /month|mo/.test(rawDurStr)) out.durationDays = Math.round(parsedNum * 30);
        else if (out.durationUnit === 'WEEK' || /week|wk/.test(rawDurStr)) out.durationDays = Math.round(parsedNum * 7);
        else out.durationDays = Math.round(parsedNum);
      } else {
        out.durationDays = null;
      }
    } else {
      out.durationDays = null;
    }
    const parseOptNum = (v) => {
      if (v === undefined || v === null || String(v).trim() === '') return null;
      const n = normalizeCurrency(v);
      return Number.isFinite(n) ? n : NaN;
    };
    out.price = parseOptNum(out.price);
    out.joiningFee = parseOptNum(out.joiningFee);
    out.taxRatePercent = parseOptNum(out.taxRatePercent);
    out.discountAmount = parseOptNum(out.discountAmount);
    const rawSt = String(out.status || 'ACTIVE').trim().toUpperCase();
    out.status = ['INACTIVE', 'ARCHIVED', 'DISCONTINUED', 'EXPIRED', 'DISABLED'].includes(rawSt)
      ? 'DISCONTINUED'
      : 'ACTIVE';
    const rawBio = String(out.biometricAccessEligible ?? '').trim().toUpperCase();
    out.biometricAccessEligible = ['NO', 'FALSE', '0', 'N'].includes(rawBio) ? false : true;
    const rawAccess = String(out.accessType || '').trim().toUpperCase();
    out.accessType = ['ALL_BRANCHES', 'SELECTED_BRANCHES', 'SINGLE_BRANCH'].includes(rawAccess)
      ? rawAccess
      : 'SINGLE_BRANCH';
  } else if (category === 'MEMBERS' || category === 'MEMBERSHIPS') {
    if (out.sourceMembershipId !== undefined) out.sourceMembershipId = String(out.sourceMembershipId || '').trim();
    if (out.freezeReason !== undefined) out.freezeReason = String(out.freezeReason || '').trim();
    if (out.dateOfBirth) out.dateOfBirth = parseFlexibleDate(out.dateOfBirth, dateFormat);
    if (out.joiningDate) out.joiningDate = parseFlexibleDate(out.joiningDate, dateFormat);
    if (out.startDate) out.startDate = parseFlexibleDate(out.startDate, dateFormat);
    if (out.expiryDate) out.expiryDate = parseFlexibleDate(out.expiryDate, dateFormat);
    if (out.freezeStartDate) out.freezeStartDate = parseFlexibleDate(out.freezeStartDate, dateFormat);
    if (out.freezeEndDate) out.freezeEndDate = parseFlexibleDate(out.freezeEndDate, dateFormat);
    if (out.paymentDate) out.paymentDate = parseFlexibleDate(out.paymentDate, dateFormat);
    if (out.amount !== undefined) out.amount = normalizeCurrency(out.amount);
    if (out.discountAmount !== undefined) out.discountAmount = normalizeCurrency(out.discountAmount);
    if (out.paidAmount !== undefined) out.paidAmount = normalizeCurrency(out.paidAmount);
    if (out.outstandingAmount !== undefined) out.outstandingAmount = normalizeCurrency(out.outstandingAmount);
    // Reconcile DISCOUNTED AMT semantics: when exports store the final discounted price in DISCOUNTED AMT
    // (i.e. paid + balance ≈ discountedAmount, while actual > discountedAmount), derive true discount = actual - discountedPrice.
    if (
      category === 'MEMBERSHIPS' &&
      Number.isFinite(out.amount) &&
      out.amount > 0 &&
      Number.isFinite(out.discountAmount) &&
      out.discountAmount > 0 &&
      out.discountAmount <= out.amount &&
      Number.isFinite(out.paidAmount) &&
      Number.isFinite(out.outstandingAmount) &&
      Math.abs(out.paidAmount + out.outstandingAmount - out.discountAmount) <= 1 &&
      Math.abs(out.paidAmount + out.outstandingAmount - (out.amount - out.discountAmount)) > 1
    ) {
      out.finalDiscountedPrice = out.discountAmount;
      out.discountAmount = Math.round((out.amount - out.discountAmount) * 100) / 100;
    }
    if (out.paymentMethod !== undefined) out.paymentMethod = String(out.paymentMethod || '').trim().toUpperCase();
    if (out.transactionRef !== undefined) out.transactionRef = String(out.transactionRef || '').trim();
    if (out.membershipStatus) {
      const ms = String(out.membershipStatus).trim().toUpperCase();
      out.membershipStatus = ['ACTIVE', 'EXPIRED', 'PAUSED', 'SUSPENDED', 'FROZEN', 'CANCELLED', 'PENDING', 'UPCOMING', 'FUTURE'].includes(ms) ? ms : '';
    }
    if (category === 'MEMBERSHIPS') {
      const rawSt = String(out.status || out.membershipStatus || '').trim().toUpperCase();
      out.importedStatus = rawSt;
      const evalRes = evaluateImportedMembershipStatus({
        startDate: out.startDate,
        expiryDate: out.expiryDate,
        importedStatus: rawSt,
        freezeStartDate: out.freezeStartDate,
        freezeEndDate: out.freezeEndDate,
        timezone: sessionConfig?.timezone || 'Asia/Kolkata',
      });
      out.status = evalRes.status;
      out.eligibilityStatus = evalRes.eligibilityStatus;
      out.statusConflict = evalRes.hasConflict;
      out.statusConflictReason = evalRes.conflictReason;
    } else if (out.status) {
      const s = String(out.status).trim().toUpperCase();
      out.status = ['ACTIVE', 'SUSPENDED', 'INACTIVE'].includes(s) ? s : 'ACTIVE';
    } else if (category === 'MEMBERS') {
      out.status = 'ACTIVE';
    }
  } else if (category === 'PAYMENTS') {
    out.sourcePaymentId = String(out.sourcePaymentId || '').trim();
    out.paymentDate = parseFlexibleDate(out.paymentDate, dateFormat);
    if (out.startDate) out.startDate = parseFlexibleDate(out.startDate, dateFormat);
    if (out.expiryDate) out.expiryDate = parseFlexibleDate(out.expiryDate, dateFormat);
    out.amount = normalizeCurrency(out.amount);
    out.refundedAmount = normalizeCurrency(out.refundedAmount);
    out.outstandingAmount = normalizeCurrency(out.outstandingAmount);
    const rawMethod = String(out.paymentMethod || '').trim();
    out.sourcePaymentMethodLabel = rawMethod;
    const upperMethod = rawMethod.toUpperCase();
    if (['GOOGLE PAY', 'GOOGLEPAY', 'GPAY', 'G-PAY', 'PHONEPE', 'PHONE PE', 'PAYTM', 'BHIM', 'UPI'].some((tok) => upperMethod.includes(tok))) {
      out.paymentMethod = 'UPI';
    } else if (['CREDIT CARD', 'CREDIT'].some((tok) => upperMethod.includes(tok))) {
      out.paymentMethod = 'CREDIT_CARD';
    } else if (['DEBIT CARD', 'DEBIT'].some((tok) => upperMethod.includes(tok))) {
      out.paymentMethod = 'DEBIT_CARD';
    } else if (['BANK', 'NEFT', 'RTGS', 'IMPS', 'TRANSFER'].some((tok) => upperMethod.includes(tok))) {
      out.paymentMethod = 'BANK_TRANSFER';
    } else if (upperMethod.includes('CHEQUE') || upperMethod.includes('CHECK')) {
      out.paymentMethod = 'CHEQUE';
    } else if (upperMethod.includes('CASH')) {
      out.paymentMethod = 'CASH';
    } else if (upperMethod.includes('ONLINE') || upperMethod.includes('RAZORPAY')) {
      out.paymentMethod = 'ONLINE';
    } else {
      out.paymentMethod = upperMethod || 'OTHER';
    }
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
    out.legacyEmployeeId = String(out.legacyEmployeeId || '').trim();
    out.address = String(out.address || '').trim();
    out.branchName = String(out.branchName || '').trim();
    out.deviceSerial = String(out.deviceSerial || '').trim();
    out.deviceName = String(out.deviceName || '').trim();

    const rawRole = String(out.employeeRole || '').trim();
    out.employeeRole = rawRole;

    const rawDept = String(out.department || '').trim();
    const deptMap = sessionConfig?.departmentMappings || {};
    const resolvedDept = (rawDept && deptMap[rawDept]) ? String(deptMap[rawDept]).trim() : rawDept;
    out.department =
      resolvedDept ||
      (/trainer|coach|instructor/i.test(rawRole) ? 'Training' : 'General');

    const rawDesig = String(out.designation || '').trim();
    const desigMap = sessionConfig?.designationMappings || {};
    const resolvedDesig = (rawDesig && desigMap[rawDesig]) ? String(desigMap[rawDesig]).trim() : rawDesig;
    out.designation = resolvedDesig || rawRole || 'Staff';

    if (out.salary !== undefined && out.salary !== '') {
      const parsedSalary = normalizeCurrency(out.salary);
      out.salary = Number.isFinite(parsedSalary) ? parsedSalary : null;
    }

    if (out.gender) out.gender = normalizeGender(out.gender);
    if (out.dateOfBirth) out.dateOfBirth = parseFlexibleDate(out.dateOfBirth, dateFormat);
    if (out.joiningDate) out.joiningDate = parseFlexibleDate(out.joiningDate, dateFormat) || new Date();
    if (out.exitDate) out.exitDate = parseFlexibleDate(out.exitDate, dateFormat);
    out.employmentType = normalizeEmploymentType(out.employmentType);
    out.employmentStatus = normalizeEmployeeStatus(out.employmentStatus);
    // Preserve biometricPin strictly as string with leading zeros
    if (out.biometricPin !== undefined) out.biometricPin = String(out.biometricPin || '').trim();
    // If source uses a single Employee ID as biometric PIN and no separate Biometric PIN column was mapped
    if (!out.biometricPin && out.legacyEmployeeId && sessionConfig?.useEmployeeIdAsBiometricPin !== false) {
      out.biometricPin = out.legacyEmployeeId;
    }
  }

  return out;
};

const validateNormalizedRow = ({ category, normalized, scenario = 'SOFTWARE_ONLY' }) => {
  const errors = [];
  if (category === 'MEMBERS') {
    if (!normalized.fullName) errors.push('Member name is required.');
    if (normalized.startDate && normalized.expiryDate && new Date(normalized.expiryDate) < new Date(normalized.startDate)) {
      errors.push('Membership expiry date cannot be earlier than start date.');
    }
    if (scenario === 'DEVICE_ONLY' && !normalized.biometricPin) {
      errors.push('Biometric PIN is required for biometric-only migration.');
    }
    if (
      normalized.biometricPin &&
      (!/^\d{1,9}$/.test(String(normalized.biometricPin).trim()) || Number(normalized.biometricPin) <= 0)
    ) {
      errors.push(`Biometric PIN "${normalized.biometricPin}" must be 1-9 numeric digits (greater than 0).`);
    }
    if (normalized.biometricPin && isReservedMemberId(normalized.biometricPin)) {
      errors.push(`Biometric PIN "${normalized.biometricPin}" is a reserved system PIN.`);
    }
  } else if (category === 'MEMBERSHIP_PLANS') {
    if (!normalized.planName) errors.push('Plan name is required.');
    if (normalized.durationDays !== null && (!Number.isFinite(normalized.durationDays) || normalized.durationDays <= 0)) {
      errors.push('Duration must be a positive number of days.');
    }
    if (normalized.price !== null && (Number.isNaN(normalized.price) || normalized.price < 0)) {
      errors.push('Plan price must be a non-negative number.');
    }
    if (normalized.taxRatePercent !== null && (Number.isNaN(normalized.taxRatePercent) || normalized.taxRatePercent < 0 || normalized.taxRatePercent > 100)) {
      errors.push('Tax rate must be between 0 and 100.');
    }
  } else if (category === 'MEMBERSHIPS') {
    const hasMemberIdentity = Boolean(normalized.memberRef || normalized.legacyMemberId || normalized.phone || normalized.fullName);
    if (!hasMemberIdentity) errors.push('Member reference (Member ID, Phone, or Name) is required.');
    if (!normalized.planName) errors.push('Membership plan name is required.');
    if (!normalized.startDate) errors.push('Valid start date is required.');
    if (!normalized.expiryDate) errors.push('Valid expiry date is required.');
    if (normalized.startDate && normalized.expiryDate && new Date(normalized.expiryDate) < new Date(normalized.startDate)) {
      errors.push('Membership expiry date cannot be earlier than start date.');
    }
    if (Number.isNaN(normalized.amount)) errors.push('Invalid monetary amount.');
  } else if (category === 'PAYMENTS') {
    if (!normalized.memberRef && !normalized.legacyMemberId && !normalized.phone) errors.push('Member reference is required.');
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
    if (normalized.phone) {
      const digits = String(normalized.phone).replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 15) {
        errors.push(`Invalid phone number "${normalized.phone}".`);
      }
    }
    if (normalized.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.email)) {
      errors.push(`Invalid email address "${normalized.email}".`);
    }
    if (normalized.dateOfBirth && new Date(normalized.dateOfBirth) > new Date()) {
      errors.push('Date of birth cannot be in the future.');
    }
    if (normalized.joiningDate && normalized.exitDate && new Date(normalized.exitDate) < new Date(normalized.joiningDate)) {
      errors.push('Exit date cannot be earlier than joining date.');
    }
    if (normalized.biometricPin && !/^[A-Za-z0-9_-]{1,32}$/.test(normalized.biometricPin)) {
      errors.push(`Biometric PIN "${normalized.biometricPin}" must be 1–32 characters (letters, numbers, _ or -).`);
    }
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
  sourceFileName = '',
  rowNumbers = [],
  headerRowOffset = 1,
  category,
  rows,
  mapping,
}) => {
  const tenantId = session.tenantId;
  const dateFormat = session.config?.dateFormat || 'AUTO';
  const effectiveCategory = getLogicalCategory(category);
  const resolvedSourceFileName =
    sourceFileName ||
    (Array.isArray(session.sources)
      ? (session.sources.find((s) => s.sourceId === sourceId)?.fileName || '')
      : '');
  const resolvedHeaderOffset =
    headerRowOffset ||
    (Array.isArray(session.sources)
      ? (session.sources.find((s) => s.sourceId === sourceId)?.detectedHeaderRow || 1)
      : 1);

  const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
  const BiometricDevice = require('../models/BiometricDevice');
  const { deviceSupportsAlphanumericPin } = require('./biometricDeviceService');
  const selectedDevIds = Array.isArray(session.config?.selectedDeviceIds) ? session.config.selectedDeviceIds : [];
  // Preload tenant identity indexes in memory for O(1) matching (avoids N+1 queries)
  const [existingClients, existingMappings, existingTrainers, existingEmployees, pendingDeleteCmds, selectedDeviceDocs] = await Promise.all([
    ClientProfile.find({ tenantId })
      .select('_id clientId legacyMemberId sourcePlatform name phone email branchId isDeleted status')
      .lean(),
    BiometricUserMapping.find({ tenantId, status: 'ACTIVE' })
      .select('_id biometricUserId deviceId subjectType clientProfileId employeeId')
      .lean(),
    TrainerProfile.find({ tenantId })
      .select('_id userId biometricUserId')
      .lean(),
    Employee.find({ tenantId })
      .select('_id employeeId legacyEmployeeId fullName phone email biometricUserId assignedDeviceId branchId department designation isDeleted employmentStatus')
      .lean(),
    BiometricDeviceCommand.find({
      tenantId,
      accessControlAction: 'DELETE_USER',
      status: { $in: ['PENDING', 'SENT'] },
    })
      .select('targetPin deviceId')
      .lean(),
    selectedDevIds.length > 0 && session.config?.staffBiometricMode !== 'IMPORT_ONLY'
      ? BiometricDevice.find({ _id: { $in: selectedDevIds }, tenantId, isDeleted: { $ne: true } }).lean()
      : Promise.resolve([]),
  ]);

  const pendingDeletePins = new Set(
    pendingDeleteCmds.map((c) => String(c.targetPin || '').trim()).filter(Boolean)
  );
  const discoveredDeviceUserByPin = new Map();
  for (const dev of selectedDeviceDocs) {
    for (const u of dev.discoveredUsers || []) {
      const p = String(u?.pin || '').trim();
      if (!p) continue;
      if (!discoveredDeviceUserByPin.has(p)) discoveredDeviceUserByPin.set(p, []);
      discoveredDeviceUserByPin.get(p).push({
        deviceId: String(dev._id),
        deviceName: dev.deviceName || dev.model || 'Biometric Device',
        name: String(u?.name || '').trim(),
      });
    }
  }
  const clientByIdMap = new Map(existingClients.map((c) => [String(c._id), c]));
  const employeeByIdMap = new Map(existingEmployees.map((e) => [String(e._id), e]));

  const byClientId = new Map();
  const byLegacyId = new Map();
  const byPhone = new Map();
  const byEmail = new Map();

  const sessionPlatformKey = String(session.sourcePlatform || session.config?.sourcePlatform || '').trim().toUpperCase();
  const isPlatformCompatible = (c) => {
    const cPlat = String(c?.sourcePlatform || '').trim().toUpperCase();
    if (!cPlat || !sessionPlatformKey) return true;
    return cPlat === sessionPlatformKey;
  };
  for (const c of existingClients) {
    if (!isPlatformCompatible(c)) continue;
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
    ...existingEmployees
      .filter((e) => !e.isDeleted)
      .map((e) => String(e.biometricUserId || '').trim())
      .filter(Boolean),
  ]);

  const memberPinSet = new Set([
    ...existingClients
      .filter((c) => !c.isDeleted && c.status !== 'DELETED')
      .map((c) => String(c.clientId || '').trim())
      .filter(Boolean),
    ...existingMappings
      .filter((m) => (m.subjectType || 'CLIENT') === 'CLIENT')
      .map((m) => String(m.biometricUserId || '').trim())
      .filter(Boolean),
  ]);

  const empByLegacyId = new Map();
  const empByPhone = new Map();
  const empByEmail = new Map();
  const empByPin = new Map();
  for (const e of existingEmployees) {
    if (e.legacyEmployeeId) empByLegacyId.set(String(e.legacyEmployeeId).trim().toUpperCase(), e);
    if (e.employeeId) empByLegacyId.set(String(e.employeeId).trim().toUpperCase(), e);
    if (e.phone) {
      const p = normalizeIndianPhone(e.phone);
      if (p) empByPhone.set(p, e);
    }
    if (e.email) empByEmail.set(String(e.email).trim().toLowerCase(), e);
    if (!e.isDeleted && e.biometricUserId) empByPin.set(String(e.biometricUserId).trim(), e);
  }

  // Track source-internal & cross-file duplicates within the same migration session
  const seenSourcePins = new Map();
  const seenSourceLegacyIds = new Map();
  const seenSourcePhones = new Map();
  const seenIdentityKeys = new Map();
  const occurrenceMap = new Map();

  // Preload already-staged records from OTHER files in this same session for cross-file duplicate detection
  const existingSessionRows = await MigrationStagingRecord.find({
    tenantId,
    sessionId: session._id,
    sourceId: { $ne: sourceId },
    category: getLogicalCategoryFilter(category),
  })
    .select('_id sourceId sourceFileName sourceRowNumber rowIndex sourceIdentityKey normalizedData.biometricPin normalizedData.legacyMemberId normalizedData.legacyEmployeeId normalizedData.phone normalizedData.fullName')
    .lean();

  // Also preload cross-category staged identities in the same session:
  // - staged MEMBERS for MEMBERSHIPS / PAYMENTS / ATTENDANCE matching & EMPLOYEES PIN collision checks
  // - staged EMPLOYEES for MEMBERS PIN collision checks
  const crossCategoryStagedMembers =
    effectiveCategory === 'MEMBERSHIPS' ||
    effectiveCategory === 'PAYMENTS' ||
    effectiveCategory === 'ATTENDANCE' ||
    effectiveCategory === 'EMPLOYEES'
      ? await MigrationStagingRecord.find({
          tenantId,
          sessionId: session._id,
          category: { $in: MEMBER_CATEGORY_GROUP },
          validationStatus: { $ne: 'INVALID' },
        })
          .select('sourceFileName sourceRowNumber normalizedData.legacyMemberId normalizedData.biometricPin normalizedData.fullName normalizedData.phone')
          .lean()
      : [];
  const crossCategoryStagedEmployees =
    effectiveCategory === 'MEMBERS'
      ? await MigrationStagingRecord.find({
          tenantId,
          sessionId: session._id,
          category: 'EMPLOYEES',
          validationStatus: { $ne: 'INVALID' },
        })
          .select('sourceFileName sourceRowNumber normalizedData.legacyEmployeeId normalizedData.biometricPin normalizedData.fullName')
          .lean()
      : [];

  const stagedMemberByRef = new Map();
  const stagedMemberPins = new Set();
  for (const sm of crossCategoryStagedMembers) {
    const nd = sm.normalizedData || {};
    const leg = String(nd.legacyMemberId || '').trim().toUpperCase();
    const pin = String(nd.biometricPin || '').trim();
    if (leg) stagedMemberByRef.set(leg, nd);
    if (pin) {
      stagedMemberByRef.set(pin.toUpperCase(), nd);
      stagedMemberPins.add(pin);
    }
  }
  const stagedEmployeePins = new Set(
    crossCategoryStagedEmployees
      .map((se) => String(se.normalizedData?.biometricPin || '').trim())
      .filter(Boolean)
  );

  // Batch-audit QUARANTINED biometric IDs so obsolete ones are safely retired and
  // genuinely blocked ones are surfaced during preview instead of failing at execution.
  const stillQuarantinedByPin = new Map();
  if (effectiveCategory === 'MEMBERS' || effectiveCategory === 'EMPLOYEES' || effectiveCategory === 'BIOMETRIC_MAPPINGS') {
    const IdentityReservation = mongoose.models.IdentityReservation || require('../models/IdentityReservation');
    const { getBlockingBiometricDeleteCommands, reconcileStalePinOwnership } = require('./memberIdService');
    const quarantinedDocs = await IdentityReservation.find({
      tenantId,
      status: 'QUARANTINED',
    }).select('numericId quarantineReason').lean();
    for (const qDoc of quarantinedDocs) {
      const qPin = String(qDoc.numericId || '').trim();
      if (!qPin) continue;
      const bioCheck = await getBlockingBiometricDeleteCommands({ tenantId, targetPin: qPin }).catch(() => ({ blocked: true, reason: qDoc.quarantineReason || '' }));
      if (!bioCheck.blocked) {
        // Safely retire obsolete quarantine (no live owner + no active DELETE_USER command on live device)
        await reconcileStalePinOwnership({ tenantId, candidateId: qPin }).catch(() => {});
      } else {
        stillQuarantinedByPin.set(qPin, bioCheck.reason || qDoc.quarantineReason || 'Biometric cleanup incomplete');
      }
    }
  }

  for (const er of existingSessionRows) {
    const nd = er.normalizedData || {};
    const meta = {
      recordId: er._id || null,
      sourceId: er.sourceId || '',
      fileName: er.sourceFileName || er.sourceId || 'previous file',
      rowNumber: er.sourceRowNumber || (Number(er.rowIndex || 0) + 1),
      fullName: String(nd.fullName || '').trim(),
      legId: String(nd.legacyMemberId || nd.legacyEmployeeId || '').trim(),
      pin: String(nd.biometricPin || '').trim(),
      isOtherFile: true,
    };
    if (er.sourceIdentityKey && !seenIdentityKeys.has(er.sourceIdentityKey)) {
      seenIdentityKeys.set(er.sourceIdentityKey, meta);
    }
    if (meta.pin && !seenSourcePins.has(meta.pin)) {
      seenSourcePins.set(meta.pin, meta);
    }
    if (meta.legId) {
      const legKey = effectiveCategory === 'EMPLOYEES' ? meta.legId.toUpperCase() : meta.legId;
      if (!seenSourceLegacyIds.has(legKey)) {
        seenSourceLegacyIds.set(legKey, meta);
      }
    }
    if (nd.phone) {
      const normP = normalizePhone(nd.phone);
      if (normP) {
        if (!seenSourcePhones.has(normP)) seenSourcePhones.set(normP, []);
        seenSourcePhones.get(normP).push(meta);
      }
    }
  }

  const preNormalized = rows.map((rawRow, rowIdx) => {
    const normalized = applyMappingToRow({ rawRow, mapping, category: effectiveCategory, dateFormat, sessionConfig: session.config });
    const validationErrors = validateNormalizedRow({ category: effectiveCategory, normalized, scenario: session.scenario });
    const sourceRowNumber =
      Array.isArray(rowNumbers) && Number(rowNumbers[rowIdx]) > 0
        ? Number(rowNumbers[rowIdx])
        : resolvedHeaderOffset + rowIdx + 1;
    const { sourceIdentityKey, fingerprint } = computeCanonicalSourceIdentity({
      category: effectiveCategory,
      normalized,
      occurrenceMap,
      sourceId,
      sourcePlatform: session.sourcePlatform || session.config?.sourcePlatform || 'GENERIC_SPREADSHEET',
      rowIndex: rowIdx,
    });
    return { rawRow, normalized, validationErrors, sourceIdentityKey, fingerprint, sourceRowNumber };
  });

  // Cross-session duplicate detection: only treat prior processed records as Existing Match
  // if the target profile STILL exists and is NOT deleted!
  const existingMembershipClientIds = effectiveCategory === 'MEMBERS'
    ? new Set(
        (await Membership.distinct('clientProfileId', { tenantId, status: { $ne: 'CANCELLED' } }))
          .filter(Boolean)
          .map((id) => String(id))
      )
    : new Set();

  const allKeys = preNormalized.map((x) => x.sourceIdentityKey);
  const priorProcessedDocs = allKeys.length > 0
    ? await MigrationStagingRecord.find({
        tenantId,
        sourceIdentityKey: { $in: allKeys },
        executionStatus: 'PROCESSED',
      })
        .select('sourceIdentityKey category createdTargetId createdTargetModel')
        .lean()
    : [];

  const priorLiveTargetByKey = new Map();
  const priorSoftDeletedByKey = new Map();
  const priorPermanentlyDeletedKeys = new Set();

  for (const d of priorProcessedDocs) {
    const key = d.sourceIdentityKey;
    const tid = d.createdTargetId ? String(d.createdTargetId) : null;
    if (d.category === 'EMPLOYEES' || d.createdTargetModel === 'Employee') {
      const emp = tid ? employeeByIdMap.get(tid) : null;
      if (!emp) {
        priorPermanentlyDeletedKeys.add(key);
      } else if (emp.isDeleted) {
        priorSoftDeletedByKey.set(key, emp);
      } else {
        priorLiveTargetByKey.set(key, emp);
      }
    } else if (d.category === 'MEMBERS' || d.createdTargetModel === 'ClientProfile') {
      const prof = tid ? clientByIdMap.get(tid) : null;
      if (!prof) {
        priorPermanentlyDeletedKeys.add(key);
      } else if (prof.isDeleted) {
        priorSoftDeletedByKey.set(key, prof);
      } else {
        priorLiveTargetByKey.set(key, prof);
      }
    } else {
      // Non-profile records (e.g. PAYMENTS / ATTENDANCE / MEMBERSHIPS) remain idempotent
      priorLiveTargetByKey.set(key, { _id: tid });
    }
  }

    const existingPlansForRecon =
      effectiveCategory === 'MEMBERSHIP_PLANS'
        ? await MembershipPlan.find({ tenantId })
            .select('_id name code sourcePlanId sourcePlatform durationDays price isActive isArchived')
            .lean()
        : [];
    const existingPlanBySourceId = new Map();
    const existingPlansByName = new Map();
    for (const ep of existingPlansForRecon) {
      if (ep.sourcePlanId) {
        const key = `${String(ep.sourcePlatform || '').trim().toUpperCase()}:${String(ep.sourcePlanId).trim().toUpperCase()}`;
        existingPlanBySourceId.set(key, ep);
      }
      const nKey = String(ep.name || '').trim().toLowerCase();
      if (nKey) {
        if (!existingPlansByName.has(nKey)) existingPlansByName.set(nKey, []);
        existingPlansByName.get(nKey).push(ep);
      }
    }

  const stagingDocs = [];
  const BATCH_SIZE = Number(process.env.MIGRATION_BATCH_SIZE) || 200;
  let crossFileDuplicateCount = 0;

  for (let i = 0; i < preNormalized.length; i += 1) {
    const { rawRow, normalized, validationErrors, sourceIdentityKey, fingerprint, sourceRowNumber } = preNormalized[i];

    let validationStatus = validationErrors.length > 0 ? 'INVALID' : 'VALID';
    let duplicateOfRecordId = null;
    let duplicateOfSourceId = '';
    let duplicateOfFileName = '';
    let duplicateOfRowNumber = null;

    const priorSeenMeta = seenIdentityKeys.get(sourceIdentityKey) || null;
    const isDuplicateInSession = Boolean(priorSeenMeta);
    const livePriorTarget = !isDuplicateInSession ? priorLiveTargetByKey.get(sourceIdentityKey) : null;
    const softDeletedPrior = !isDuplicateInSession && !livePriorTarget ? priorSoftDeletedByKey.get(sourceIdentityKey) : null;
    const wasPermanentlyDeleted = !isDuplicateInSession && !livePriorTarget && !softDeletedPrior && priorPermanentlyDeletedKeys.has(sourceIdentityKey);
    const isPriorImported = Boolean(livePriorTarget);

    if (isDuplicateInSession) {
      validationStatus = 'DUPLICATE';
      duplicateOfRecordId = priorSeenMeta.recordId || null;
      duplicateOfSourceId = priorSeenMeta.sourceId || '';
      duplicateOfFileName = priorSeenMeta.fileName || '';
      duplicateOfRowNumber = priorSeenMeta.rowNumber || null;
      if (priorSeenMeta.isOtherFile) {
        crossFileDuplicateCount += 1;
        validationErrors.push(
          `Duplicate record across files (already seen in "${priorSeenMeta.fileName}" at row ${priorSeenMeta.rowNumber}).`
        );
      } else {
        validationErrors.push(`Duplicate row within uploaded file (first seen at row ${priorSeenMeta.rowNumber}).`);
      }
    } else if (isPriorImported && ['PAYMENTS', 'ATTENDANCE', 'MEMBERSHIPS'].includes(effectiveCategory)) {
      validationStatus = 'DUPLICATE';
      validationErrors.push('Already imported in a previous migration session.');
    }
    if (!seenIdentityKeys.has(sourceIdentityKey)) {
      seenIdentityKeys.set(sourceIdentityKey, {
        recordId: null,
        sourceId,
        fileName: resolvedSourceFileName || sourceId,
        rowNumber: sourceRowNumber,
        fullName: String(normalized.fullName || '').trim(),
        legId: String(normalized.legacyMemberId || normalized.legacyEmployeeId || '').trim(),
        pin: String(normalized.biometricPin || '').trim(),
        isOtherFile: false,
      });
    }

    let matchStatus = 'NEW_MEMBER';
    const matchEvidence = [];
    let matchedClientProfileId = null;
    let matchedEmployeeId = null;
    let matchedBiometricPin = normalized.biometricPin || '';
    let resolutionAction = 'PENDING';

    if (isPriorImported) {
      matchStatus = 'VERIFIED_MATCH';
      resolutionAction = 'SKIP';
      if (effectiveCategory === 'MEMBERS' && livePriorTarget?._id) matchedClientProfileId = livePriorTarget._id;
      if (effectiveCategory === 'EMPLOYEES' && livePriorTarget?._id) matchedEmployeeId = livePriorTarget._id;
      matchEvidence.push('Existing Match — Current profile found in GymOS.');
    } else if (softDeletedPrior) {
      matchStatus = 'ARCHIVED_MATCH';
      matchedClientProfileId = softDeletedPrior._id;
      resolutionAction = 'PENDING';
      matchEvidence.push(`Deleted Member — Recoverable profile (${softDeletedPrior.clientId || 'ID'}) exists in Deleted Members.`);
    } else if (wasPermanentlyDeleted) {
      matchEvidence.push('New Member — Previously imported profile was permanently deleted.');
    }

    if (effectiveCategory === 'MEMBERS' || effectiveCategory === 'BIOMETRIC_MAPPINGS') {
      const pin = normalized.biometricPin || '';
      const legId = normalized.legacyMemberId || '';
      const phone = normalized.phone || '';
      const email = normalized.email || '';

      // Source & cross-file duplicate PIN / Legacy ID checks
      if (pin) {
        if (seenSourcePins.has(pin)) {
          const pinMeta = seenSourcePins.get(pin);
          validationStatus = 'DUPLICATE';
          if (!duplicateOfSourceId) {
            duplicateOfRecordId = pinMeta.recordId || null;
            duplicateOfSourceId = pinMeta.sourceId || '';
            duplicateOfFileName = pinMeta.fileName || '';
            duplicateOfRowNumber = pinMeta.rowNumber || null;
          }
          if (pinMeta.isOtherFile) {
            if (!isDuplicateInSession) crossFileDuplicateCount += 1;
            validationErrors.push(
              `Duplicate biometric PIN "${pin}" across files (first seen in "${pinMeta.fileName}" at row ${pinMeta.rowNumber}).`
            );
          } else {
            validationErrors.push(`Duplicate biometric PIN "${pin}" in source (first seen at row ${pinMeta.rowNumber}).`);
          }
        } else {
          seenSourcePins.set(pin, {
            recordId: null,
            sourceId,
            fileName: resolvedSourceFileName || sourceId,
            rowNumber: sourceRowNumber,
            fullName: String(normalized.fullName || '').trim(),
            legId,
            pin,
            isOtherFile: false,
          });
        }
      }
      if (legId) {
        if (seenSourceLegacyIds.has(legId)) {
          const legMeta = seenSourceLegacyIds.get(legId);
          validationStatus = 'DUPLICATE';
          if (!duplicateOfSourceId) {
            duplicateOfRecordId = legMeta.recordId || null;
            duplicateOfSourceId = legMeta.sourceId || '';
            duplicateOfFileName = legMeta.fileName || '';
            duplicateOfRowNumber = legMeta.rowNumber || null;
          }
          if (legMeta.isOtherFile) {
            if (!isDuplicateInSession && !seenSourcePins.get(pin)?.isOtherFile) crossFileDuplicateCount += 1;
            validationErrors.push(
              `Duplicate Legacy Member ID "${legId}" across files (first seen in "${legMeta.fileName}" at row ${legMeta.rowNumber}).`
            );
          } else {
            validationErrors.push(`Duplicate Legacy Member ID "${legId}" in source (first seen at row ${legMeta.rowNumber}).`);
          }
        } else {
          seenSourceLegacyIds.set(legId, {
            recordId: null,
            sourceId,
            fileName: resolvedSourceFileName || sourceId,
            rowNumber: sourceRowNumber,
            fullName: String(normalized.fullName || '').trim(),
            legId,
            pin,
            isOtherFile: false,
          });
        }
      }

      // Cross-file / in-session shared phone check: NEVER merge two different people solely on phone!
      const sessionPhoneMatches = phone ? (seenSourcePhones.get(phone) || []) : [];
      const conflictingPhonePeer =
        !isDuplicateInSession &&
        validationStatus === 'VALID' &&
        sessionPhoneMatches.find((peer) => {
          const diffId =
            (legId && peer.legId && legId !== peer.legId) ||
            (pin && peer.pin && pin !== peer.pin);
          const sameName = areNamesLikelySamePerson(normalized.fullName, peer.fullName);
          return diffId || !sameName;
        });
      if (phone) {
        if (!seenSourcePhones.has(phone)) seenSourcePhones.set(phone, []);
        seenSourcePhones.get(phone).push({
          recordId: null,
          sourceId,
          fileName: resolvedSourceFileName || sourceId,
          rowNumber: sourceRowNumber,
          fullName: String(normalized.fullName || '').trim(),
          legId,
          pin,
          isOtherFile: false,
        });
      }

      // Collision with staff PIN (existing OR staged in same session) or pending biometric device deletion
      if (pin && pendingDeletePins.has(pin)) {
        matchStatus = 'PIN_CONFLICT';
        resolutionAction = 'PENDING';
        matchEvidence.push(`Biometric cleanup pending on device for PIN "${pin}". Complete or acknowledge deletion before re-importing.`);
      } else if (pin && (staffPins.has(pin) || stagedEmployeePins.has(pin))) {
        matchStatus = 'PIN_CONFLICT';
        resolutionAction = 'PENDING';
        matchEvidence.push(
          stagedEmployeePins.has(pin) && !staffPins.has(pin)
            ? `Biometric Conflict — PIN "${pin}" is also assigned to an employee in this migration session.`
            : `Biometric Conflict — PIN "${pin}" is already assigned to a Trainer or Employee.`
        );
      } else {
        const pinMappings = pin ? (mappingByPin.get(pin) || []) : [];
        const livePinClientIds = Array.from(
          new Set(
            pinMappings
              .map((m) => (m.clientProfileId ? String(m.clientProfileId) : ''))
              .filter((cid) => cid && clientByIdMap.has(cid))
          )
        );
        const hasUnmappedDeviceMapping = pinMappings.length > 0 && livePinClientIds.length === 0;
        const clientByPinMapping = livePinClientIds.length === 1
          ? clientByIdMap.get(livePinClientIds[0])
          : null;
        const normLegKey = legId ? legId.toUpperCase() : '';
        // Preserve exact original identifiers (including leading zeros): never strip zeros to merge distinct IDs (e.g. 00101 vs 101).
        const clientByDirectId =
          (pin && byClientId.get(pin)) ||
          (legId && byClientId.get(legId)) ||
          null;
        const clientByLegacy =
          (normLegKey && byLegacyId.get(normLegKey)) ||
          null;
        const phoneMatches = phone ? (byPhone.get(phone) || []) : [];
        const emailMatches = email ? (byEmail.get(email) || []) : [];

        if (livePinClientIds.length > 1) {
          matchStatus = 'DEVICE_CONFLICT';
          matchEvidence.push(`PIN "${pin}" maps to multiple members across devices.`);
        } else if (clientByPinMapping) {
          matchedClientProfileId = clientByPinMapping._id;
          if (clientByPinMapping.isDeleted) {
            matchStatus = 'ARCHIVED_MATCH';
            resolutionAction = 'PENDING';
            matchEvidence.push(`Deleted Member — Recoverable member (${clientByPinMapping.clientId || 'ID'}) exists in Deleted Members via PIN ${pin}.`);
          } else {
            const existingPhone = normalizeIndianPhone(clientByPinMapping.phone);
            const phoneMismatch = phone && existingPhone && phone !== existingPhone;
            if (phoneMismatch) {
              matchStatus = 'EXISTING_CONFLICT';
              resolutionAction = 'PENDING';
              matchEvidence.push(
                `PIN ${pin} belongs to ${clientByPinMapping.name} (${existingPhone}), but imported phone is ${phone}. Manual review required.`
              );
            } else {
              matchStatus = 'VERIFIED_MATCH';
              matchEvidence.push(`Existing Match — Verified BiometricUserMapping for PIN ${pin}.`);
            }
          }
        } else if (clientByLegacy) {
          matchedClientProfileId = clientByLegacy._id;
          if (clientByLegacy.isDeleted) {
            matchStatus = 'ARCHIVED_MATCH';
            resolutionAction = 'PENDING';
            matchEvidence.push(`Deleted Member — Recoverable member exists in Deleted Members via Original ID (${legId}).`);
          } else {
            const existingPhone = normalizeIndianPhone(clientByLegacy.phone);
            const phoneMismatch = phone && existingPhone && phone !== existingPhone;
            if (phoneMismatch) {
              matchStatus = 'EXISTING_CONFLICT';
              resolutionAction = 'PENDING';
              matchEvidence.push(
                `ID ${legId} belongs to ${clientByLegacy.name} (${clientByLegacy.clientId}), but phone differs (${existingPhone} vs ${phone}).`
              );
            } else {
              matchStatus = 'VERIFIED_MATCH';
              matchEvidence.push(`Existing Match — Exact Legacy Member ID match (${legId}).`);
            }
          }
        } else if (clientByDirectId) {
          matchedClientProfileId = clientByDirectId._id;
          if (clientByDirectId.isDeleted) {
            matchStatus = 'ARCHIVED_MATCH';
            resolutionAction = 'PENDING';
            matchEvidence.push(`Deleted Member — Recoverable member (${clientByDirectId.clientId}) exists in Deleted Members.`);
          } else {
            const existingPhone = normalizeIndianPhone(clientByDirectId.phone);
            const phoneMismatch = phone && existingPhone && phone !== existingPhone;
            if (phoneMismatch) {
              matchStatus = 'EXISTING_CONFLICT';
              resolutionAction = 'PENDING';
              matchEvidence.push(
                `Member ID ${clientByDirectId.clientId} already belongs to ${clientByDirectId.name} (${existingPhone || 'no phone'}). Manual review required.`
              );
            } else {
              matchStatus = 'VERIFIED_MATCH';
              matchEvidence.push(`Existing Match — Current member profile found (${clientByDirectId.clientId}).`);
            }
          }
        } else if (phoneMatches.length === 1 && emailMatches.length <= 1 && (!emailMatches[0] || String(emailMatches[0]._id) === String(phoneMatches[0]._id))) {
          const matchedExisting = phoneMatches[0];
          matchedClientProfileId = matchedExisting._id;
          const existingIdStr = String(matchedExisting.clientId || '').trim();
          const existingLegStr = String(matchedExisting.legacyMemberId || '').trim().toUpperCase();
          const incomingIdDiffers =
            (legId && existingIdStr && legId !== existingIdStr && legId.toUpperCase() !== existingLegStr) ||
            (pin && existingIdStr && pin !== existingIdStr && pin.toUpperCase() !== existingLegStr);
          const sameName = areNamesLikelySamePerson(normalized.fullName, matchedExisting.name);

          if (matchedExisting.isDeleted) {
            matchStatus = 'ARCHIVED_MATCH';
            resolutionAction = 'PENDING';
            matchEvidence.push(`Deleted Member — Recoverable member (${matchedExisting.name}, ID ${existingIdStr || '—'}) exists in Deleted Members via phone (${phone}).`);
          } else if (incomingIdDiffers && !sameName) {
            matchStatus = 'SHARED_CONTACT_MATCH';
            resolutionAction = 'CREATE_NEW';
            matchEvidence.push(
              `Shared phone number (${phone}) with existing member ${matchedExisting.name} (GymOS ID: ${existingIdStr || '—'}), but Member ID (${legId || pin}) and name ("${normalized.fullName || 'Unknown'}") are distinct. Automatically set to create a new record.`
            );
          } else if (incomingIdDiffers && sameName) {
            matchStatus = 'MANUAL_REVIEW';
            resolutionAction = 'PENDING';
            matchEvidence.push(
              `Possible Existing Member — "${normalized.fullName}" shares phone ${phone} and similar name with ${matchedExisting.name} (GymOS ID: ${existingIdStr}), but imported ID is ${legId || pin}. Review to link, update, or import separately.`
            );
          } else {
            matchStatus = 'SUGGESTED_MATCH';
            resolutionAction = 'PENDING';
            matchEvidence.push(`Existing Match — Unique phone match (${phone}) with ${matchedExisting.name}.`);
          }
        } else if (phoneMatches.length > 1 || emailMatches.length > 1) {
          matchStatus = 'EXISTING_CONFLICT';
          matchEvidence.push('Multiple existing members share this phone or email; manual review required.');
        } else if (hasUnmappedDeviceMapping) {
          matchStatus = 'UNMATCHED_BIOMETRIC';
          resolutionAction = 'LINK_EXISTING';
          matchEvidence.push(`New Member — Existing Device User (PIN ${pin} found on biometric device, no GymOS member profile).`);
        } else if (category === 'BIOMETRIC_MAPPINGS' && !normalized.memberRef && !phone && !email) {
          matchStatus = 'UNMATCHED_BIOMETRIC';
          matchEvidence.push('Biometric device user without software member match.');
        } else if (conflictingPhonePeer) {
          const peerHasDistinctId = Boolean(
            (legId || pin) &&
            !areNamesLikelySamePerson(normalized.fullName, conflictingPhonePeer.fullName)
          );
          matchStatus = 'SHARED_CONTACT_MATCH';
          if (peerHasDistinctId) {
            resolutionAction = 'CREATE_NEW';
            matchEvidence.push(
              `Shared phone number (${phone}) with "${conflictingPhonePeer.fullName || 'Unknown'}" (${conflictingPhonePeer.fileName} row ${conflictingPhonePeer.rowNumber}), but Member ID (${legId || pin}) and name are distinct. Automatically set to create a new record.`
            );
          } else {
            resolutionAction = 'PENDING';
            matchEvidence.push(
              `Shared phone number (${phone}) and similar name with "${conflictingPhonePeer.fullName || 'Unknown'}" (${conflictingPhonePeer.fileName} row ${conflictingPhonePeer.rowNumber}, ID ${conflictingPhonePeer.legId || '—'}). Review identity ownership — never auto-skipped without a verified existing GymOS profile.`
            );
          }
        } else if (!isPriorImported && !softDeletedPrior) {
          matchStatus = 'NEW_MEMBER';
          resolutionAction = 'CREATE_NEW';
          if (matchEvidence.length === 0) {
            matchEvidence.push('New Member — No existing profile found.');
          }
        }
      }

      // Catch genuinely quarantined biometric IDs / PINs during preview (never let them fail silently at execution)
      const qCheckPin = pin && stillQuarantinedByPin.has(pin)
        ? pin
        : legId && stillQuarantinedByPin.has(legId)
          ? legId
          : '';
      if (qCheckPin && validationStatus === 'VALID' && matchStatus === 'NEW_MEMBER') {
        matchStatus = 'PIN_CONFLICT';
        resolutionAction = 'PENDING';
        matchEvidence.push(
          `QUARANTINED_BIOMETRIC_ID: ID/PIN ${qCheckPin} is quarantined pending biometric device deletion (${stillQuarantinedByPin.get(qCheckPin)}). Verify device cleanup or resolve before executing migration.`
        );
      }

      if (matchStatus === 'VERIFIED_MATCH' || matchStatus === 'SUGGESTED_MATCH') {
        const hasRowMembershipData = Boolean(
          normalized.planName || normalized.expiryDate || normalized.startDate || normalized.joiningDate
        );
        const memberMissingMembership =
          matchedClientProfileId && !existingMembershipClientIds.has(String(matchedClientProfileId));
        if (memberMissingMembership && hasRowMembershipData) {
          resolutionAction = 'LINK_EXISTING';
          matchEvidence.push('Missing membership on existing profile — will restore membership without duplicating member.');
        } else if (matchStatus === 'VERIFIED_MATCH') {
          resolutionAction = session.config?.conflictPolicy === 'SKIP' ? 'SKIP' : 'LINK_EXISTING';
        }
      }
    } else if (effectiveCategory === 'EMPLOYEES') {
      const pin = normalized.biometricPin || '';
      const legId = String(normalized.legacyEmployeeId || '').trim().toUpperCase();
      const phone = normalized.phone || '';
      const email = normalized.email || '';

      if (pin) {
        if (seenSourcePins.has(pin)) {
          validationStatus = 'DUPLICATE';
          matchStatus = 'DUPLICATE_SOURCE_PIN';
          validationErrors.push(`Duplicate biometric PIN "${pin}" in source (first seen at row ${seenSourcePins.get(pin) + 1}).`);
        } else {
          seenSourcePins.set(pin, i);
        }
      }
      if (legId) {
        if (seenSourceLegacyIds.has(legId)) {
          validationStatus = 'DUPLICATE';
          validationErrors.push(`Duplicate Source Employee ID "${legId}" in file.`);
        } else {
          seenSourceLegacyIds.set(legId, i);
        }
      }
      if (phone) {
        if (seenSourcePhones.has(phone)) {
          validationStatus = 'DUPLICATE';
          validationErrors.push(`Duplicate phone "${phone}" in file (first seen at row ${seenSourcePhones.get(phone) + 1}).`);
        } else {
          seenSourcePhones.set(phone, i);
        }
      }

      const existingByLeg = legId ? empByLegacyId.get(legId) : null;
      const existingByPh = phone ? empByPhone.get(phone) : null;
      const existingByEm = email ? empByEmail.get(email) : null;
      const matchedEmp = existingByLeg || existingByPh || existingByEm || null;

      const discoveredHits = pin ? (discoveredDeviceUserByPin.get(pin) || []) : [];
      const normNameLower = String(normalized.fullName || '').trim().toLowerCase();
      const matchedEmpNameLower = String(matchedEmp?.fullName || '').trim().toLowerCase();
      const hasDiscoveredNameMatch = discoveredHits.some((h) => {
        const dn = h.name.toLowerCase();
        return dn && (dn === normNameLower || (matchedEmpNameLower && dn === matchedEmpNameLower));
      });
      const hasDiscoveredDifferentUser = discoveredHits.length > 0 && !hasDiscoveredNameMatch && !matchedEmp;

      if (matchStatus === 'DUPLICATE_SOURCE_PIN') {
        resolutionAction = 'SKIP';
        matchEvidence.push(`Duplicate biometric PIN "${pin}" in uploaded file.`);
      } else if (pin && pendingDeletePins.has(pin)) {
        matchStatus = 'STALE_DEVICE_ASSOCIATION';
        resolutionAction = 'PENDING';
        matchEvidence.push(`Pending biometric deletion or stale device association exists for PIN "${pin}". Complete cleanup before re-importing.`);
      } else if (
        pin &&
        /[A-Za-z]/.test(pin) &&
        selectedDeviceDocs.some((dev) => !deviceSupportsAlphanumericPin(dev))
      ) {
        const incompatDev = selectedDeviceDocs.find((dev) => !deviceSupportsAlphanumericPin(dev));
        matchStatus = 'DEVICE_PIN_INCOMPATIBLE';
        resolutionAction = 'PENDING';
        matchEvidence.push(
          `Alphanumeric PIN "${pin}" is incompatible with numeric-only device "${incompatDev?.deviceName || incompatDev?.model}". Map a numeric Biometric PIN or select a compatible device.`
        );
      } else if (pin && (memberPinSet.has(pin) || stagedMemberPins.has(pin))) {
        matchStatus = 'PIN_ASSIGNED_TO_ACTIVE_MEMBER';
        resolutionAction = 'PENDING';
        matchEvidence.push(
          stagedMemberPins.has(pin) && !memberPinSet.has(pin)
            ? `Biometric PIN "${pin}" is also assigned to a member in this migration session. Member and employee PINs cannot collide.`
            : `Biometric PIN "${pin}" is already assigned to an active gym member. Member and employee PINs cannot collide.`
        );
      } else if (pin && empByPin.has(pin) && (!matchedEmp || String(empByPin.get(pin)._id) !== String(matchedEmp._id))) {
        const owner = empByPin.get(pin);
        matchStatus = 'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE';
        resolutionAction = 'PENDING';
        matchEvidence.push(`Biometric PIN "${pin}" is already assigned to active employee ${owner.fullName} (${owner.employeeId}).`);
      } else if (hasDiscoveredDifferentUser) {
        const hit = discoveredHits[0];
        matchStatus = 'DEVICE_PIN_ALREADY_EXISTS';
        resolutionAction = 'PENDING';
        matchEvidence.push(
          `PIN "${pin}" already exists on device "${hit.deviceName}"${hit.name ? ` under "${hit.name}"` : ''}. Link if it is the same person, or skip.`
        );
      } else if (hasDiscoveredNameMatch && !matchedEmp) {
        const hit = discoveredHits[0];
        matchStatus = 'EXISTING_DEVICE_USER_MATCH';
        resolutionAction = validationStatus === 'VALID' ? 'LINK_EXISTING' : 'SKIP';
        matchEvidence.push(
          `Existing device user "${hit.name || pin}" found on "${hit.deviceName}" — will link and preserve existing biometric templates.`
        );
      } else if (matchedEmp) {
        matchedEmployeeId = matchedEmp._id;
        if (matchedEmp.isDeleted) {
          matchStatus = 'ARCHIVED_MATCH';
          resolutionAction = 'PENDING';
          matchEvidence.push(`Deleted Employee — Recoverable employee ${matchedEmp.fullName} (${matchedEmp.employeeId}) exists.`);
        } else {
          matchStatus = hasDiscoveredNameMatch ? 'EXISTING_DEVICE_USER_MATCH' : 'VERIFIED_MATCH';
          const staffBioMode = session.config?.staffBiometricMode || 'IMPORT_ONLY';
          const isIncompleteEmp =
            !matchedEmp.department ||
            !matchedEmp.designation ||
            !matchedEmp.branchId ||
            (staffBioMode !== 'IMPORT_ONLY' && pin && !matchedEmp.biometricUserId);
          if (isIncompleteEmp || session.config?.conflictPolicy === 'UPDATE_EXISTING') {
            resolutionAction = 'UPDATE_EXISTING';
            matchEvidence.push(
              isIncompleteEmp
                ? `Existing employee ${matchedEmp.fullName} (${matchedEmp.employeeId}) has missing fields/biometric mapping — will repair safely.`
                : `Existing employee ${matchedEmp.fullName} (${matchedEmp.employeeId}) — will update mapped fields.`
            );
          } else {
            resolutionAction = session.config?.conflictPolicy === 'SKIP' ? 'SKIP' : 'LINK_EXISTING';
            matchEvidence.push(
              hasDiscoveredNameMatch
                ? `Matches existing employee ${matchedEmp.fullName} (${matchedEmp.employeeId}) and device user PIN "${pin}" — will link safely.`
                : `Matches existing employee ${matchedEmp.fullName} (${matchedEmp.employeeId}).`
            );
          }
        }
      } else if (!isPriorImported && !softDeletedPrior) {
        matchStatus = 'NEW_MEMBER';
        resolutionAction = validationStatus === 'VALID' ? 'CREATE_NEW' : 'SKIP';
        matchEvidence.push('New Employee — No existing profile found.');
      }
    } else {
      // MEMBERSHIPS / PAYMENTS / ATTENDANCE / TRAINERS
      if (!isPriorImported) {
        resolutionAction = validationStatus === 'VALID' ? 'CREATE_NEW' : 'SKIP';
      }
      if (effectiveCategory === 'MEMBERSHIP_PLANS') {
        const platformKey = String(session.sourcePlatform || session.config?.sourcePlatform || 'GENERIC_SPREADSHEET').trim().toUpperCase();
        const srcPlanId = String(normalized.sourcePlanId || '').trim().toUpperCase();
        const nameKey = String(normalized.planName || '').trim().toLowerCase();
        const bySrcId = srcPlanId ? existingPlanBySourceId.get(`${platformKey}:${srcPlanId}`) : null;
        const nameCandidates = nameKey ? (existingPlansByName.get(nameKey) || []) : [];

        if (bySrcId) {
          matchStatus = 'VERIFIED_MATCH';
          resolutionAction = session.config?.conflictPolicy === 'SKIP' ? 'SKIP' : 'LINK_EXISTING';
          matchEvidence.push(`Existing Plan — Matched by source Plan ID "${normalized.sourcePlanId}" (${bySrcId.name}).`);
        } else if (nameCandidates.length > 0) {
          const exactCompat = nameCandidates.find((ep) => {
            const durOk = normalized.durationDays === null || ep.durationDays === normalized.durationDays;
            const priceOk = normalized.price === null || ep.price === normalized.price;
            return durOk && priceOk;
          });
          if (exactCompat) {
            matchStatus = 'VERIFIED_MATCH';
            resolutionAction = session.config?.conflictPolicy === 'SKIP' ? 'SKIP' : 'LINK_EXISTING';
            matchEvidence.push(`Existing Plan — Compatible match "${exactCompat.name}" (${exactCompat.durationDays}d, ${exactCompat.price}).`);
          } else {
            // Same name exists with different price or duration -> NEVER silently merge!
            matchStatus = 'PLAN_CONFLICT';
            resolutionAction = 'PENDING';
            matchEvidence.push(
              `Plan Conflict — "${normalized.planName}" already exists with different duration or price. Map manually or rename before import.`
            );
          }
        } else if (!isPriorImported && validationStatus === 'VALID') {
          matchStatus = 'NEW_MEMBER';
          resolutionAction = 'CREATE_NEW';
          matchEvidence.push(
            normalized.price === null
              ? 'New Plan — Price not provided; will be flagged NEEDS_CONFIGURATION (never invented).'
              : 'New Plan — No existing matching plan found.'
          );
        }
      } else if (effectiveCategory === 'MEMBERSHIPS') {
        const ref = String(normalized.memberRef || normalized.legacyMemberId || normalized.biometricPin || '').trim();
        const refUpper = ref.toUpperCase();
        const pinRef = String(normalized.biometricPin || '').trim();

        // Priority: 1. exact legacyMemberId -> 2. exact clientId -> 3. verified biometricPin mapping -> 4. staged member in session
        // Preserve exact original identifiers (including leading zeros): never strip zeros to merge distinct IDs.
        const directByLegacy = refUpper ? (byLegacyId.get(refUpper) || null) : null;
        const directByClient = ref ? (byClientId.get(ref) || null) : null;
        const pinMappings = pinRef ? (mappingByPin.get(pinRef) || []) : [];
        const pinClientIds = Array.from(new Set(pinMappings.map((m) => (m.clientProfileId ? String(m.clientProfileId) : '')).filter((cid) => cid && clientByIdMap.has(cid))));
        const directByPin = pinClientIds.length === 1 ? clientByIdMap.get(pinClientIds[0]) : null;
        const direct = directByLegacy || directByClient || directByPin || null;

        if (direct) {
          matchStatus = 'VERIFIED_MATCH';
          matchedClientProfileId = direct._id;
          matchEvidence.push(`Matched existing member ${direct.clientId || direct.legacyMemberId || direct.name}`);
        } else if (refUpper && stagedMemberByRef.has(refUpper)) {
          const sm = stagedMemberByRef.get(refUpper);
          matchStatus = 'VERIFIED_MATCH';
          matchEvidence.push(`Matched staged member "${sm.fullName || ref}" in this migration session.`);
        } else if (normalized.phone) {
          const phoneHits = byPhone.get(normalizeIndianPhone(normalized.phone)) || [];
          if (phoneHits.length > 0) {
            // NEVER auto-link memberships solely on phone number!
            matchStatus = 'SHARED_CONTACT_MATCH';
            resolutionAction = 'PENDING';
            matchEvidence.push(
              `Secondary phone match only (${normalized.phone}) — confirm member identity manually before linking membership.`
            );
          } else {
            matchStatus = 'UNMATCHED_MEMBER';
            matchEvidence.push(`No matching member found yet for "${ref || normalized.phone}"; retained for reconciliation.`);
          }
        } else {
          matchStatus = 'UNMATCHED_MEMBER';
          matchEvidence.push(`No matching member found yet for "${ref || 'missing ref'}"; retained for reconciliation.`);
        }

        // Flag status vs date conflicts for manual review (never let ACTIVE override expired dates!)
        if (validationStatus === 'VALID' && normalized.statusConflict) {
          matchStatus = 'MANUAL_REVIEW';
          resolutionAction = 'PENDING';
          matchEvidence.push(normalized.statusConflictReason || 'Imported membership status conflicts with dates.');
        }
      } else if (['PAYMENTS', 'ATTENDANCE'].includes(effectiveCategory)) {
        // Relationship-based matching: exact MEMBER ID (legacyMemberId / memberRef, preserving leading zeros) ONLY — never auto-match by phone!
        const ref = String(normalized.legacyMemberId || normalized.memberRef || '').trim();
        const refUpper = ref.toUpperCase();
        const directByLegacy = refUpper ? (byLegacyId.get(refUpper) || null) : null;
        const directByClient = ref ? (byClientId.get(ref) || null) : null;
        const direct = directByLegacy || directByClient || null;
        const stagedMatch = !direct && refUpper ? (stagedMemberByRef.get(refUpper) || null) : null;

        if (direct) {
          matchStatus = 'VERIFIED_MATCH';
          matchedClientProfileId = direct._id;
          matchEvidence.push(`Matched existing member ${direct.legacyMemberId || direct.clientId} (${direct.name || ''}).`);
        } else if (stagedMatch) {
          matchStatus = 'VERIFIED_MATCH';
          matchEvidence.push(`Matched master member "${stagedMatch.fullName || ref}" (ID: ${ref}) staged in this migration session.`);
        } else if (!ref && normalized.phone) {
          const phoneHits = byPhone.get(normalizeIndianPhone(normalized.phone)) || [];
          if (phoneHits.length > 0) {
            matchStatus = 'SHARED_CONTACT_MATCH';
            resolutionAction = 'PENDING';
            matchEvidence.push(
              `Secondary phone match only (${normalized.phone}) — confirm member identity manually before linking ${effectiveCategory.toLowerCase()}.`
            );
          } else {
            matchStatus = 'UNMATCHED_MEMBER';
            matchEvidence.push(`No matching member found for phone "${normalized.phone}"; retained for reconciliation.`);
          }
        } else {
          matchStatus = 'UNMATCHED_MEMBER';
          matchEvidence.push(`No matching member found for MEMBER ID "${ref || 'missing'}"; retained for reconciliation (will not create a new member).`);
        }
      }
    }

    const rawOriginalId = String(normalized.legacyMemberId || normalized.biometricPin || '').trim();
    const preservedId = isValidNumericMemberId(rawOriginalId) && !isReservedMemberId(rawOriginalId)
      ? rawOriginalId
      : '';
    if (normalized) {
      normalized.proposedGymosId = preservedId || '';
      normalized.proposedBiometricPin = String(normalized.biometricPin || preservedId || '').trim();
    }

    if (validationStatus === 'DUPLICATE' && resolutionAction === 'CREATE_NEW') {
      resolutionAction = 'PENDING';
    }

    stagingDocs.push({
      tenantId,
      sessionId: session._id,
      sourceId,
      sourceFileName: resolvedSourceFileName,
      sourceRowNumber,
      category,
      rowIndex: i,
      fingerprint,
      sourceIdentityKey,
      rawRow,
      normalizedData: normalized,
      validationStatus,
      validationErrors,
      duplicateOfRecordId,
      duplicateOfSourceId,
      duplicateOfFileName,
      duplicateOfRowNumber,
      matchStatus,
      matchEvidence,
      matchedClientProfileId,
      matchedEmployeeId,
      matchedBiometricPin,
      resolutionAction,
      originalMatchStatus: matchStatus,
      originalMatchEvidence: matchEvidence,
      originalMatchedClientProfileId: matchedClientProfileId,
      originalMatchedEmployeeId: matchedEmployeeId,
      batchNumber: Math.floor(i / BATCH_SIZE) + 1,
    });
  }

  // Idempotent bulk upsert by (tenantId, sessionId, fingerprint) with safe E11000 handling on concurrent retries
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
      try {
        await MigrationStagingRecord.bulkWrite(ops, { ordered: false });
      } catch (bulkErr) {
        const writeErrors = bulkErr?.writeErrors || [];
        const nonDupErrors = writeErrors.filter((we) => we?.code !== 11000);
        if (nonDupErrors.length > 0 || (writeErrors.length === 0 && bulkErr?.code !== 11000)) {
          throw bulkErr;
        }
        // Concurrent E11000 on identical source-row fingerprint is safely idempotent; proceed.
      }
    }
  }

  return {
    stagedCount: stagingDocs.length,
    sourceFileName: resolvedSourceFileName,
    validCount: stagingDocs.filter((d) => d.validationStatus === 'VALID').length,
    invalidCount: stagingDocs.filter((d) => d.validationStatus === 'INVALID').length,
    duplicateCount: stagingDocs.filter((d) => d.validationStatus === 'DUPLICATE').length,
    crossFileDuplicateCount,
    conflictCount: stagingDocs.filter((d) =>
      [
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
      ].includes(d.matchStatus)
    ).length,
  };
};

const ALLOWED_RESOLUTION_ACTIONS = [
  'CREATE_NEW',
  'LINK_EXISTING',
  'UPDATE_EXISTING',
  'MERGE_EXISTING',
  'CONFIRM_MATCH',
  'REJECT_MATCH',
  'PRESERVE_LEGACY',
  'RESTORE_ARCHIVED',
  'RESOLVE_IDENTIFIER',
  'ASSOCIATE_DEVICE_USER',
  'EDIT_RECORD',
  'SKIP',
  'DEFER',
];

const validateCandidateIdentifier = async ({
  tenantId,
  sessionId,
  excludeRecordId = null,
  excludeClientProfileId = null,
  excludeEmployeeId = null,
  candidateId = '',
  candidatePin = '',
  category = 'MEMBERS',
  selectedDeviceIds = [],
}) => {
  const issues = [];
  const BiometricDevice = require('../models/BiometricDevice');
  const { deviceSupportsAlphanumericPin } = require('./biometricDeviceService');
  const { findTenantIdCollisions, getBlockingBiometricDeleteCommands } = require('./memberIdService');

  const checkId = String(candidateId || '').trim();
  const checkPin = String(candidatePin || '').trim();

  if (category === 'MEMBERS') {
    if (checkId) {
      if (!isValidNumericMemberId(checkId)) {
        issues.push({
          field: 'gymosMemberId',
          code: 'INVALID_FORMAT',
          message: `GymOS Member ID "${checkId}" must be a positive 1–9 digit integer without leading zeros.`,
        });
      } else if (isReservedMemberId(checkId)) {
        issues.push({
          field: 'gymosMemberId',
          code: 'RESERVED_ID',
          message: `GymOS Member ID "${checkId}" is a reserved system identifier.`,
        });
      } else {
        const collisions = await findTenantIdCollisions({
          tenantId,
          candidateId: checkId,
          excludeClientProfileId: excludeClientProfileId || null,
        });
        for (const c of collisions) {
          issues.push({
            field: 'gymosMemberId',
            code: `COLLISION_${c.type}`,
            message: `Member ID "${checkId}" is already used by ${c.type.toLowerCase().replace(/_/g, ' ')}${c.label ? ` (${c.label})` : ''}.`,
          });
        }
        const batchFilter = {
          sessionId,
          tenantId,
          category: 'MEMBERS',
          resolutionAction: { $nin: ['SKIP', 'DEFER'] },
          $or: [
            { 'normalizedData.proposedGymosId': checkId },
            { 'normalizedData.legacyMemberId': checkId },
          ],
        };
        if (excludeRecordId && mongoose.Types.ObjectId.isValid(excludeRecordId)) {
          batchFilter._id = { $ne: new mongoose.Types.ObjectId(String(excludeRecordId)) };
        }
        const batchDup = await MigrationStagingRecord.findOne(batchFilter)
          .select('rowIndex normalizedData.fullName')
          .lean();
        if (batchDup) {
          issues.push({
            field: 'gymosMemberId',
            code: 'BATCH_DUPLICATE',
            message: `Member ID "${checkId}" is already used by row #${batchDup.rowIndex + 1} (${batchDup.normalizedData?.fullName || 'Unknown'}) in this migration batch.`,
          });
        }
      }
    }

    if (checkPin) {
      if (!/^\d{1,9}$/.test(checkPin) || Number(checkPin) <= 0) {
        issues.push({
          field: 'biometricPin',
          code: 'INVALID_PIN_FORMAT',
          message: `Biometric PIN "${checkPin}" must be 1–9 numeric digits (greater than 0).`,
        });
      } else if (isReservedMemberId(checkPin)) {
        issues.push({
          field: 'biometricPin',
          code: 'RESERVED_PIN',
          message: `Biometric PIN "${checkPin}" is a reserved system PIN.`,
        });
      } else {
        const [pinCollisions, bioDeleteCheck] = await Promise.all([
          findTenantIdCollisions({
            tenantId,
            candidateId: checkPin,
            excludeClientProfileId: excludeClientProfileId || null,
          }),
          getBlockingBiometricDeleteCommands({ tenantId, targetPin: checkPin }),
        ]);
        for (const c of pinCollisions) {
          issues.push({
            field: 'biometricPin',
            code: `PIN_COLLISION_${c.type}`,
            message: `Biometric PIN "${checkPin}" conflicts with existing ${c.type.toLowerCase().replace(/_/g, ' ')}${c.label ? ` (${c.label})` : ''}.`,
          });
        }
        if (bioDeleteCheck.blocked) {
          issues.push({
            field: 'biometricPin',
            code: 'PENDING_DEVICE_DELETE',
            message: bioDeleteCheck.reason || `PIN "${checkPin}" has a pending deletion on a biometric device.`,
          });
        }
        const batchPinFilter = {
          sessionId,
          tenantId,
          resolutionAction: { $nin: ['SKIP', 'DEFER'] },
          $or: [
            { 'normalizedData.biometricPin': checkPin },
            { 'normalizedData.proposedBiometricPin': checkPin },
          ],
        };
        if (excludeRecordId && mongoose.Types.ObjectId.isValid(excludeRecordId)) {
          batchPinFilter._id = { $ne: new mongoose.Types.ObjectId(String(excludeRecordId)) };
        }
        const batchPinDup = await MigrationStagingRecord.findOne(batchPinFilter)
          .select('rowIndex normalizedData.fullName')
          .lean();
        if (batchPinDup) {
          issues.push({
            field: 'biometricPin',
            code: 'BATCH_PIN_DUPLICATE',
            message: `Biometric PIN "${checkPin}" is already used by row #${batchPinDup.rowIndex + 1} (${batchPinDup.normalizedData?.fullName || 'Unknown'}) in this batch.`,
          });
        }
      }
    }
  } else if (category === 'EMPLOYEES' && checkPin) {
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(checkPin)) {
      issues.push({
        field: 'biometricPin',
        code: 'INVALID_EMP_PIN_FORMAT',
        message: `Employee PIN "${checkPin}" must be 1–32 letters, numbers, _ or -.`,
      });
    } else {
      const [memberHit, empHit, trainerHit] = await Promise.all([
        ClientProfile.findOne({ tenantId, clientId: checkPin, isDeleted: { $ne: true } })
          .select('name clientId')
          .lean(),
        Employee.findOne({
          tenantId,
          biometricUserId: checkPin,
          isDeleted: { $ne: true },
          ...(excludeEmployeeId ? { _id: { $ne: excludeEmployeeId } } : {}),
        })
          .select('fullName employeeId')
          .lean(),
        TrainerProfile.findOne({ tenantId, biometricUserId: checkPin }).select('_id').lean(),
      ]);
      if (memberHit) {
        issues.push({
          field: 'biometricPin',
          code: 'PIN_ASSIGNED_TO_MEMBER',
          message: `PIN "${checkPin}" is already assigned to active member ${memberHit.name} (${memberHit.clientId}).`,
        });
      }
      if (empHit) {
        issues.push({
          field: 'biometricPin',
          code: 'PIN_ASSIGNED_TO_EMPLOYEE',
          message: `PIN "${checkPin}" is already assigned to employee ${empHit.fullName} (${empHit.employeeId}).`,
        });
      }
      if (trainerHit) {
        issues.push({
          field: 'biometricPin',
          code: 'PIN_ASSIGNED_TO_TRAINER',
          message: `PIN "${checkPin}" is already assigned to a trainer.`,
        });
      }
      if (/[A-Za-z]/.test(checkPin) && Array.isArray(selectedDeviceIds) && selectedDeviceIds.length > 0) {
        const devices = await BiometricDevice.find({
          _id: { $in: selectedDeviceIds },
          tenantId,
          isDeleted: { $ne: true },
        })
          .select('deviceName model manufacturer supportsAlphanumericPin')
          .lean();
        for (const dev of devices) {
          if (!deviceSupportsAlphanumericPin(dev)) {
            issues.push({
              field: 'biometricPin',
              code: 'DEVICE_PIN_INCOMPATIBLE',
              message: `Alphanumeric PIN "${checkPin}" is incompatible with numeric-only device "${dev.deviceName || dev.model}".`,
            });
          }
        }
      }
    }
  }

  return {
    valid: issues.length === 0,
    issues,
  };
};

const getStagingConflictDetail = async ({ sessionId, recordId, tenantId }) => {
  const Branch = require('../models/Branch');
  const BiometricDevice = require('../models/BiometricDevice');

  const [session, record] = await Promise.all([
    MigrationSession.findOne({ _id: sessionId, tenantId }).select('name migrationType config sources').lean(),
    MigrationStagingRecord.findOne({ _id: recordId, sessionId, tenantId })
      .populate('resolvedBy', 'name email')
      .lean(),
  ]);
  if (!session || !record) {
    const err = new Error('Staging record not found.');
    err.statusCode = 404;
    throw err;
  }

  const d = record.normalizedData || {};
  const isEmployee = record.category === 'EMPLOYEES';

  let existingRecord = null;
  let assignedDevices = [];
  let priorMigrationHistory = [];
  let membershipStatus = '';

  const targetClientId = record.matchedClientProfileId || record.originalMatchedClientProfileId || null;
  const targetEmpId = record.matchedEmployeeId || record.originalMatchedEmployeeId || null;

  if (!isEmployee && targetClientId) {
    const profile = await ClientProfile.findOne({ _id: targetClientId, tenantId })
      .populate('branchId', 'name city code')
      .lean();
    if (profile) {
      const [mappings, memberships, prevMigrations] = await Promise.all([
        BiometricUserMapping.find({ tenantId, clientProfileId: profile._id, status: 'ACTIVE' })
          .populate('deviceId', 'deviceName serialNumber model')
          .lean(),
        Membership.find({ tenantId, clientProfileId: profile._id })
          .sort({ endDate: -1, createdAt: -1 })
          .limit(3)
          .populate('planId', 'name')
          .lean(),
        MigrationStagingRecord.find({
          tenantId,
          createdTargetId: profile._id,
          createdTargetModel: 'ClientProfile',
          executionStatus: 'PROCESSED',
        })
          .sort({ updatedAt: -1 })
          .limit(5)
          .populate('sessionId', 'name createdAt')
          .lean(),
      ]);

      assignedDevices = mappings.map((m) => ({
        deviceId: m.deviceId?._id ? String(m.deviceId._id) : '',
        deviceName: m.deviceId?.deviceName || 'Biometric Device',
        serialNumber: m.deviceId?.serialNumber || '',
        biometricPin: m.biometricUserId || '',
      }));

      const latestMembership = memberships[0] || null;
      membershipStatus = latestMembership
        ? `${latestMembership.status}${latestMembership.planId?.name ? ` · ${latestMembership.planId.name}` : ''}`
        : profile.isDeleted
          ? 'DELETED'
          : profile.status || 'NO_MEMBERSHIP';

      priorMigrationHistory = prevMigrations.map((pm) => ({
        sessionId: pm.sessionId?._id ? String(pm.sessionId._id) : '',
        sessionName: pm.sessionId?.name || 'Previous Migration',
        importedAt: pm.sessionId?.createdAt || pm.updatedAt,
      }));

      existingRecord = {
        _id: String(profile._id),
        recordType: 'MEMBER',
        name: profile.name || profile.fullName || '',
        gymosId: profile.clientId || '',
        legacyId: profile.legacyMemberId || '',
        biometricPin: assignedDevices[0]?.biometricPin || profile.biometricUserId || profile.clientId || '',
        phone: profile.phone || '',
        email: profile.email || '',
        branchName: profile.branchId?.name || '',
        branchId: profile.branchId?._id ? String(profile.branchId._id) : '',
        status: profile.isDeleted ? 'DELETED' : (profile.status || 'ACTIVE'),
        isDeleted: Boolean(profile.isDeleted),
        deletedAt: profile.deletedAt || null,
        membershipStatus,
        planName: latestMembership?.planId?.name || '',
        startDate: latestMembership?.startDate || null,
        expiryDate: latestMembership?.endDate || latestMembership?.expiryDate || null,
        assignedDevices,
        createdAt: profile.createdAt || null,
        priorMigrationHistory,
      };
    }
  } else if (isEmployee && targetEmpId) {
    const emp = await Employee.findOne({ _id: targetEmpId, tenantId })
      .populate('branchId', 'name city code')
      .lean();
    if (emp) {
      const mappings = await BiometricUserMapping.find({ tenantId, employeeId: emp._id, status: 'ACTIVE' })
        .populate('deviceId', 'deviceName serialNumber model')
        .lean();
      assignedDevices = mappings.map((m) => ({
        deviceId: m.deviceId?._id ? String(m.deviceId._id) : '',
        deviceName: m.deviceId?.deviceName || 'Biometric Device',
        serialNumber: m.deviceId?.serialNumber || '',
        biometricPin: m.biometricUserId || '',
      }));
      existingRecord = {
        _id: String(emp._id),
        recordType: 'EMPLOYEE',
        name: emp.fullName || '',
        gymosId: emp.employeeId || '',
        legacyId: emp.legacyEmployeeId || '',
        biometricPin: emp.biometricUserId || assignedDevices[0]?.biometricPin || '',
        phone: emp.phone || '',
        email: emp.email || '',
        branchName: emp.branchId?.name || '',
        branchId: emp.branchId?._id ? String(emp.branchId._id) : '',
        department: emp.department || '',
        designation: emp.designation || '',
        status: emp.isDeleted ? 'DELETED' : (emp.employmentStatus || 'ACTIVE'),
        isDeleted: Boolean(emp.isDeleted),
        deletedAt: emp.deletedAt || null,
        membershipStatus: emp.employmentStatus || 'ACTIVE',
        assignedDevices,
        createdAt: emp.createdAt || null,
        priorMigrationHistory: [],
      };
    }
  }

  // Discovered device users for the incoming biometric PIN
  const pinToCheck = String(d.biometricPin || d.proposedBiometricPin || '').trim();
  const selectedDevIds = Array.isArray(session.config?.selectedDeviceIds) ? session.config.selectedDeviceIds : [];
  let deviceUserMatches = [];
  if (pinToCheck && selectedDevIds.length > 0) {
    const devs = await BiometricDevice.find({ _id: { $in: selectedDevIds }, tenantId, isDeleted: { $ne: true } })
      .select('deviceName serialNumber model discoveredUsers')
      .lean();
    for (const dev of devs) {
      for (const u of dev.discoveredUsers || []) {
        if (String(u?.pin || '').trim() === pinToCheck) {
          deviceUserMatches.push({
            deviceId: String(dev._id),
            deviceName: dev.deviceName || dev.model || 'Biometric Device',
            serialNumber: dev.serialNumber || '',
            pin: String(u.pin).trim(),
            name: String(u.name || '').trim(),
          });
        }
      }
    }
  }

  const destBranch = session.config?.destinationBranchId
    ? await Branch.findOne({ _id: session.config.destinationBranchId, tenantId }).select('name').lean()
    : null;

  const incomingRecord = {
    rowNumber: Number(record.rowIndex || 0) + 1,
    name: d.fullName || [d.firstName, d.lastName].filter(Boolean).join(' ').trim() || '',
    originalId: d.legacyMemberId || d.legacyEmployeeId || d.memberRef || '',
    proposedGymosId: record.resolvedIdentifiers?.gymosMemberId || d.proposedGymosId || '',
    biometricPin: record.resolvedIdentifiers?.biometricPin || d.biometricPin || d.proposedBiometricPin || '',
    phone: d.phone || '',
    email: d.email || '',
    branchName: d.branchName || destBranch?.name || '',
    planName: d.planName || '',
    department: d.department || '',
    designation: d.designation || '',
    startDate: d.startDate || null,
    expiryDate: d.expiryDate || null,
    status: d.status || d.employmentStatus || 'ACTIVE',
  };

  // Compute field comparison for side-by-side display
  const normCmp = (v) => String(v ?? '').trim().toLowerCase();
  const fieldComparisons = [];
  const compareDefs = isEmployee
    ? [
        { key: 'name', label: 'Employee Name', inVal: incomingRecord.name, exVal: existingRecord?.name },
        { key: 'originalId', label: 'Employee ID / Source ID', inVal: incomingRecord.originalId, exVal: existingRecord?.legacyId || existingRecord?.gymosId },
        { key: 'biometricPin', label: 'Biometric PIN', inVal: incomingRecord.biometricPin, exVal: existingRecord?.biometricPin },
        { key: 'phone', label: 'Phone Number', inVal: incomingRecord.phone, exVal: existingRecord?.phone },
        { key: 'email', label: 'Email Address', inVal: incomingRecord.email, exVal: existingRecord?.email },
        { key: 'department', label: 'Department', inVal: incomingRecord.department, exVal: existingRecord?.department },
        { key: 'designation', label: 'Designation', inVal: incomingRecord.designation, exVal: existingRecord?.designation },
        { key: 'branchName', label: 'Branch', inVal: incomingRecord.branchName, exVal: existingRecord?.branchName },
      ]
    : [
        { key: 'name', label: 'Member Name', inVal: incomingRecord.name, exVal: existingRecord?.name },
        { key: 'originalId', label: 'Member ID (Source vs GymOS)', inVal: incomingRecord.originalId, exVal: existingRecord?.gymosId },
        { key: 'biometricPin', label: 'Biometric PIN', inVal: incomingRecord.biometricPin, exVal: existingRecord?.biometricPin },
        { key: 'phone', label: 'Phone Number', inVal: incomingRecord.phone, exVal: existingRecord?.phone },
        { key: 'email', label: 'Email Address', inVal: incomingRecord.email, exVal: existingRecord?.email },
        { key: 'branchName', label: 'Branch', inVal: incomingRecord.branchName, exVal: existingRecord?.branchName },
        { key: 'planName', label: 'Membership Plan', inVal: incomingRecord.planName, exVal: existingRecord?.planName },
      ];

  for (const c of compareDefs) {
    let state = 'INFO';
    if (existingRecord) {
      if (c.inVal && c.exVal) {
        state = normCmp(c.inVal) === normCmp(c.exVal) ? 'MATCH' : 'CONFLICT';
      } else if (c.inVal && !c.exVal) {
        state = 'INCOMING_ONLY';
      } else if (!c.inVal && c.exVal) {
        state = 'EXISTING_ONLY';
      }
    }
    fieldComparisons.push({
      key: c.key,
      label: c.label,
      incoming: c.inVal || '',
      existing: c.exVal || '',
      state,
    });
  }

  // Determine applicable resolution options intelligently
  const ms = record.originalMatchStatus || record.matchStatus;
  const applicableOptions = [];
  if (ms === 'ARCHIVED_MATCH') {
    applicableOptions.push('RESTORE_ARCHIVED', 'CREATE_NEW', 'SKIP');
  } else if (['UNMATCHED_BIOMETRIC', 'DEVICE_PIN_ALREADY_EXISTS', 'EXISTING_DEVICE_USER_MATCH'].includes(ms)) {
    applicableOptions.push('ASSOCIATE_DEVICE_USER', 'RESOLVE_IDENTIFIER', 'CREATE_NEW', 'SKIP');
  } else if (
    ['PIN_CONFLICT', 'DEVICE_CONFLICT', 'DEVICE_PIN_INCOMPATIBLE', 'PIN_ASSIGNED_TO_ACTIVE_MEMBER', 'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE', 'STALE_DEVICE_ASSOCIATION'].includes(ms)
  ) {
    applicableOptions.push('RESOLVE_IDENTIFIER', 'EDIT_RECORD', 'SKIP');
    if (existingRecord && !existingRecord.isDeleted) applicableOptions.push('LINK_EXISTING');
  } else if (record.validationStatus === 'INVALID') {
    applicableOptions.push('EDIT_RECORD', 'RESOLVE_IDENTIFIER', 'SKIP');
  } else if (record.validationStatus === 'DUPLICATE') {
    applicableOptions.push('SKIP', 'CREATE_NEW', 'EDIT_RECORD');
  } else if (existingRecord && ['SHARED_CONTACT_MATCH', 'EXISTING_CONFLICT', 'MANUAL_REVIEW', 'SUGGESTED_MATCH', 'VERIFIED_MATCH'].includes(ms)) {
    applicableOptions.push('CREATE_NEW', 'MERGE_EXISTING', 'UPDATE_EXISTING', 'LINK_EXISTING', 'EDIT_RECORD', 'RESOLVE_IDENTIFIER', 'SKIP');
  } else {
    applicableOptions.push('CREATE_NEW', 'EDIT_RECORD', 'RESOLVE_IDENTIFIER', 'SKIP');
  }

  // Adjacent conflict IDs for Previous / Next navigation
  const conflictFilter = {
    sessionId,
    tenantId,
    category: record.category,
    resolutionAction: 'PENDING',
    $or: [
      { validationStatus: { $in: ['INVALID', 'DUPLICATE'] } },
      { matchStatus: { $in: [...BLOCKING_MATCH_STATUSES, 'SUGGESTED_MATCH'] } },
    ],
  };
  const [prevConflict, nextConflict, remainingConflicts] = await Promise.all([
    MigrationStagingRecord.findOne({ ...conflictFilter, rowIndex: { $lt: record.rowIndex } })
      .sort({ rowIndex: -1 })
      .select('_id rowIndex')
      .lean(),
    MigrationStagingRecord.findOne({ ...conflictFilter, rowIndex: { $gt: record.rowIndex } })
      .sort({ rowIndex: 1 })
      .select('_id rowIndex')
      .lean(),
    MigrationStagingRecord.countDocuments(conflictFilter),
  ]);

  return {
    record: {
      ...record,
      _id: String(record._id),
      rowNumber: Number(record.rowIndex || 0) + 1,
    },
    incomingRecord,
    existingRecord,
    deviceUserMatches,
    fieldComparisons,
    applicableOptions: Array.from(new Set(applicableOptions)),
    navigation: {
      prevId: prevConflict ? String(prevConflict._id) : null,
      nextId: nextConflict ? String(nextConflict._id) : null,
      remainingConflicts,
    },
  };
};

const resolveStagingConflict = async ({
  sessionId,
  recordId,
  tenantId,
  action,
  targetClientProfileId = null,
  targetEmployeeId = null,
  correctedData = null,
  mergeChoices = null,
  resolvedIdentifiers = null,
  resolutionNote = '',
  deviceConfirmed = false,
  actorUserId,
}) => {
  const [session, record] = await Promise.all([
    MigrationSession.findOne({ _id: sessionId, tenantId }).select('config scenario').lean(),
    MigrationStagingRecord.findOne({ _id: recordId, sessionId, tenantId }),
  ]);
  if (!record) {
    const err = new Error('Staging record not found.');
    err.statusCode = 404;
    throw err;
  }

  if (!ALLOWED_RESOLUTION_ACTIONS.includes(action)) {
    const err = new Error(`Invalid resolution action: ${action}`);
    err.statusCode = 400;
    throw err;
  }

  // Snapshot original conflict metadata on first resolution so Undo can restore faithfully
  if (!record.originalMatchStatus) {
    record.originalMatchStatus = record.matchStatus;
    record.originalMatchEvidence = Array.isArray(record.matchEvidence) ? [...record.matchEvidence] : [];
    record.originalMatchedClientProfileId = record.matchedClientProfileId || null;
    record.originalMatchedEmployeeId = record.matchedEmployeeId || null;
  }

  if (targetClientProfileId && mongoose.Types.ObjectId.isValid(targetClientProfileId)) {
    const target = await ClientProfile.findOne({ _id: targetClientProfileId, tenantId }).select('_id isDeleted').lean();
    if (!target) {
      const err = new Error('Target member profile not found in this tenant.');
      err.statusCode = 404;
      throw err;
    }
    record.matchedClientProfileId = target._id;
  }

  if (targetEmployeeId && mongoose.Types.ObjectId.isValid(targetEmployeeId)) {
    const targetEmp = await Employee.findOne({ _id: targetEmployeeId, tenantId }).select('_id isDeleted').lean();
    if (!targetEmp) {
      const err = new Error('Target employee profile not found in this tenant.');
      err.statusCode = 404;
      throw err;
    }
    record.matchedEmployeeId = targetEmp._id;
  }

  if (correctedData && typeof correctedData === 'object') {
    const nextNorm = { ...(record.normalizedData || {}), ...correctedData };
    if (nextNorm.phone !== undefined) nextNorm.phone = normalizePhone(nextNorm.phone);
    if (nextNorm.email !== undefined) nextNorm.email = String(nextNorm.email || '').trim().toLowerCase();
    if (nextNorm.biometricPin !== undefined) nextNorm.biometricPin = String(nextNorm.biometricPin || '').trim();
    if (nextNorm.legacyMemberId !== undefined) nextNorm.legacyMemberId = String(nextNorm.legacyMemberId || '').trim();
    if (nextNorm.startDate) nextNorm.startDate = parseFlexibleDate(nextNorm.startDate, session?.config?.dateFormat || 'AUTO') || nextNorm.startDate;
    if (nextNorm.expiryDate) nextNorm.expiryDate = parseFlexibleDate(nextNorm.expiryDate, session?.config?.dateFormat || 'AUTO') || nextNorm.expiryDate;
    record.correctedFields = correctedData;
    record.normalizedData = nextNorm;
    record.markModified('normalizedData');
    const errs = validateNormalizedRow({ category: record.category, normalized: record.normalizedData, scenario: session?.scenario });
    record.validationErrors = errs;
    record.validationStatus = errs.length === 0 ? 'VALID' : 'INVALID';
  }

  if (action === 'RESOLVE_IDENTIFIER') {
    const candidateId = String(resolvedIdentifiers?.gymosMemberId ?? record.normalizedData?.proposedGymosId ?? '').trim();
    const candidatePin = String(resolvedIdentifiers?.biometricPin ?? record.normalizedData?.biometricPin ?? '').trim();
    if (!candidateId && !candidatePin) {
      const err = new Error('Please provide a valid GymOS Member ID or Biometric PIN.');
      err.statusCode = 400;
      throw err;
    }
    const check = await validateCandidateIdentifier({
      tenantId,
      sessionId,
      excludeRecordId: record._id,
      excludeClientProfileId: record.matchedClientProfileId,
      excludeEmployeeId: record.matchedEmployeeId,
      candidateId: record.category === 'MEMBERS' ? candidateId : '',
      candidatePin,
      category: record.category,
      selectedDeviceIds: session?.config?.selectedDeviceIds || [],
    });
    if (!check.valid) {
      const err = new Error(check.issues.map((i) => i.message).join(' '));
      err.statusCode = 409;
      err.validationIssues = check.issues;
      throw err;
    }
    const nextNorm = { ...(record.normalizedData || {}) };
    if (record.category === 'MEMBERS' && candidateId) {
      nextNorm.proposedGymosId = candidateId;
    }
    if (candidatePin) {
      nextNorm.biometricPin = candidatePin;
      nextNorm.proposedBiometricPin = candidatePin;
      record.matchedBiometricPin = candidatePin;
    }
    record.normalizedData = nextNorm;
    record.markModified('normalizedData');
    record.resolvedIdentifiers = {
      ...(resolvedIdentifiers || {}),
      gymosMemberId: candidateId,
      biometricPin: candidatePin,
    };
    record.validationStatus = 'VALID';
    record.validationErrors = [];
    record.matchedClientProfileId = null;
    record.matchStatus = 'NEW_MEMBER';
    record.resolutionAction = 'CREATE_NEW';
    record.resolutionValidationStatus = 'VALID';
    record.resolutionValidationMessage = 'Custom identifier validated successfully.';
  } else if (action === 'EDIT_RECORD') {
    if (record.validationStatus === 'INVALID') {
      const err = new Error(record.validationErrors.join(' ') || 'Record still has validation errors.');
      err.statusCode = 400;
      throw err;
    }
    record.resolutionAction = record.matchedClientProfileId ? 'LINK_EXISTING' : 'CREATE_NEW';
    record.resolutionValidationStatus = 'VALID';
    record.resolutionValidationMessage = 'Incoming record edited and revalidated.';
  } else if (action === 'ASSOCIATE_DEVICE_USER') {
    if (!deviceConfirmed) {
      const err = new Error('Please confirm that the existing biometric device user belongs to this person.');
      err.statusCode = 400;
      throw err;
    }
    record.resolvedIdentifiers = {
      ...(record.resolvedIdentifiers || {}),
      deviceConfirmed: true,
      biometricPin: String(record.normalizedData?.biometricPin || record.normalizedData?.proposedBiometricPin || '').trim(),
    };
    record.resolutionAction = 'ASSOCIATE_DEVICE_USER';
    record.matchStatus = 'EXISTING_DEVICE_USER_MATCH';
    record.resolutionValidationStatus = 'VALID';
    record.resolutionValidationMessage = 'Device user ownership confirmed. Existing biometric templates will be preserved.';
  } else if (action === 'CREATE_NEW' || action === 'REJECT_MATCH') {
    // Validate incoming numeric ID / PIN is safe when creating a new member
    const d = record.normalizedData || {};
    const targetNewId = String(resolvedIdentifiers?.gymosMemberId || d.proposedGymosId || d.legacyMemberId || '').trim();
    const targetNewPin = String(resolvedIdentifiers?.biometricPin || d.biometricPin || d.proposedBiometricPin || '').trim();
    if (record.category === 'MEMBERS' && (targetNewId || targetNewPin)) {
      const check = await validateCandidateIdentifier({
        tenantId,
        sessionId,
        excludeRecordId: record._id,
        candidateId: isValidNumericMemberId(targetNewId) ? targetNewId : '',
        candidatePin: targetNewPin && isValidNumericMemberId(targetNewPin) ? targetNewPin : '',
        category: record.category,
        selectedDeviceIds: session?.config?.selectedDeviceIds || [],
      });
      if (!check.valid) {
        const err = new Error(check.issues.map((i) => i.message).join(' '));
        err.statusCode = 409;
        err.validationIssues = check.issues;
        throw err;
      }
    }
    record.matchedClientProfileId = null;
    record.matchedEmployeeId = null;
    record.matchStatus = 'NEW_MEMBER';
    record.resolutionAction = 'CREATE_NEW';
    if (record.validationStatus === 'DUPLICATE') {
      record.validationStatus = 'VALID';
      record.validationErrors = [];
    }
    record.resolutionValidationStatus = 'VALID';
    record.resolutionValidationMessage = 'Will import as a separate new record.';
  } else if (action === 'MERGE_EXISTING') {
    if (!record.matchedClientProfileId && !record.matchedEmployeeId) {
      const err = new Error('Select an existing record to merge with.');
      err.statusCode = 400;
      throw err;
    }
    record.mergeChoices = mergeChoices || {};
    record.resolutionAction = 'MERGE_EXISTING';
    record.matchStatus = 'VERIFIED_MATCH';
    record.resolutionValidationStatus = 'VALID';
    record.resolutionValidationMessage = 'Will merge selected fields into existing record.';
  } else if (action === 'UPDATE_EXISTING') {
    if (!record.matchedClientProfileId && !record.matchedEmployeeId) {
      const err = new Error('Select an existing record to update.');
      err.statusCode = 400;
      throw err;
    }
    record.mergeChoices = mergeChoices || {};
    record.resolutionAction = 'UPDATE_EXISTING';
    record.matchStatus = 'VERIFIED_MATCH';
    record.resolutionValidationStatus = 'VALID';
    record.resolutionValidationMessage = 'Will update selected fields on existing record.';
  } else if (action === 'RESTORE_ARCHIVED') {
    if (!record.matchedClientProfileId && !record.matchedEmployeeId) {
      const err = new Error('No deleted member/employee profile selected to restore.');
      err.statusCode = 400;
      throw err;
    }
    record.resolutionAction = 'RESTORE_ARCHIVED';
    record.resolutionValidationStatus = 'VALID';
    record.resolutionValidationMessage = 'Deleted record will be restored with history preserved.';
  } else if (action === 'SKIP' || action === 'DEFER') {
    record.resolutionAction = action;
    record.resolutionValidationStatus = 'VALID';
    record.resolutionValidationMessage = resolutionNote || 'Excluded by administrator.';
  } else {
    record.resolutionAction = action;
    if (action === 'CONFIRM_MATCH' || action === 'LINK_EXISTING') {
      record.matchStatus = 'VERIFIED_MATCH';
    }
    record.resolutionValidationStatus = 'VALID';
  }

  record.resolutionNote = String(resolutionNote || '').trim();
  record.resolvedBy = actorUserId || null;
  record.resolvedAt = new Date();
  record.resolvedAgainstVersion = new Date();
  record.resolutionHistory = [
    ...(Array.isArray(record.resolutionHistory) ? record.resolutionHistory.slice(-19) : []),
    {
      action: record.resolutionAction,
      actorUserId: actorUserId || null,
      timestamp: record.resolvedAt,
      note: record.resolutionNote,
    },
  ];
  await record.save();

  await MigrationSession.updateOne(
    { _id: sessionId, tenantId },
    {
      $push: {
        auditLogs: {
          action: 'CONFLICT_RESOLVED',
          actorUserId: actorUserId || null,
          timestamp: new Date(),
          details: {
            recordId: String(record._id),
            rowNumber: record.rowIndex + 1,
            originalMatchStatus: record.originalMatchStatus,
            resolutionAction: record.resolutionAction,
            note: record.resolutionNote,
          },
        },
      },
    }
  );

  return record;
};

const undoStagingResolution = async ({ sessionId, recordId, tenantId, actorUserId }) => {
  const record = await MigrationStagingRecord.findOne({ _id: recordId, sessionId, tenantId });
  if (!record) {
    const err = new Error('Staging record not found.');
    err.statusCode = 404;
    throw err;
  }
  if (record.executionStatus === 'PROCESSED') {
    const err = new Error('Cannot undo resolution for an already imported record.');
    err.statusCode = 409;
    throw err;
  }
  if (record.originalMatchStatus) {
    record.matchStatus = record.originalMatchStatus;
    record.matchEvidence = Array.isArray(record.originalMatchEvidence) ? record.originalMatchEvidence : [];
    record.matchedClientProfileId = record.originalMatchedClientProfileId || null;
    record.matchedEmployeeId = record.originalMatchedEmployeeId || null;
  }
  record.resolutionAction = 'PENDING';
  record.resolutionNote = '';
  record.mergeChoices = null;
  record.resolvedIdentifiers = null;
  record.resolutionValidationStatus = 'NONE';
  record.resolutionValidationMessage = '';
  record.resolvedBy = null;
  record.resolvedAt = null;
  record.resolutionHistory = [
    ...(Array.isArray(record.resolutionHistory) ? record.resolutionHistory.slice(-19) : []),
    {
      action: 'UNDO',
      actorUserId: actorUserId || null,
      timestamp: new Date(),
    },
  ];
  await record.save();

  await MigrationSession.updateOne(
    { _id: sessionId, tenantId },
    {
      $push: {
        auditLogs: {
          action: 'CONFLICT_RESOLUTION_UNDONE',
          actorUserId: actorUserId || null,
          timestamp: new Date(),
          details: { recordId: String(record._id), rowNumber: record.rowIndex + 1 },
        },
      },
    }
  );

  return record;
};

const bulkResolveStagingConflicts = async ({
  sessionId,
  tenantId,
  recordIds = [],
  action,
  resolutionNote = '',
  actorUserId,
}) => {
  if (!['SKIP', 'LINK_EXISTING', 'CREATE_NEW'].includes(action)) {
    const err = new Error('Bulk resolution only supports SKIP or deterministic safe actions.');
    err.statusCode = 400;
    throw err;
  }
  if (!Array.isArray(recordIds) || recordIds.length === 0) {
    const err = new Error('Select at least one record for bulk resolution.');
    err.statusCode = 400;
    throw err;
  }
  const safeIds = recordIds
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(String(id)));
  const records = await MigrationStagingRecord.find({
    _id: { $in: safeIds },
    sessionId,
    tenantId,
    executionStatus: { $ne: 'PROCESSED' },
  });

  // Never allow bulk merging or auto-resolving ambiguous identity collisions
  if (action !== 'SKIP') {
    const ambiguous = records.filter((r) => NON_AUTO_MERGE_STATUSES.includes(r.matchStatus));
    if (ambiguous.length > 0) {
      const err = new Error(
        `${ambiguous.length} selected record(s) require individual human review and cannot be bulk-${action.toLowerCase().replace('_', ' ')}.`
      );
      err.statusCode = 409;
      throw err;
    }
  }

  let updated = 0;
  const now = new Date();
  const ops = records.map((r) => {
    updated += 1;
    const origMs = r.originalMatchStatus || r.matchStatus;
    return {
      updateOne: {
        filter: { _id: r._id, tenantId, sessionId },
        update: {
          $set: {
            originalMatchStatus: origMs,
            resolutionAction: action,
            resolutionNote: String(resolutionNote || (action === 'SKIP' ? 'Bulk skipped by administrator.' : '')).trim(),
            resolutionValidationStatus: 'VALID',
            resolvedBy: actorUserId || null,
            resolvedAt: now,
            resolvedAgainstVersion: now,
          },
        },
      },
    };
  });
  if (ops.length > 0) {
    await MigrationStagingRecord.bulkWrite(ops, { ordered: false });
  }

  await MigrationSession.updateOne(
    { _id: sessionId, tenantId },
    {
      $push: {
        auditLogs: {
          action: 'BULK_CONFLICT_RESOLVED',
          actorUserId: actorUserId || null,
          timestamp: now,
          details: { action, count: updated, note: resolutionNote },
        },
      },
    }
  );

  return { updated };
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

const extractOrganizationEntitiesFromStaging = async ({ sessionId, tenantId }) => {
  const Branch = require('../models/Branch');
  const [records, trainers, branches] = await Promise.all([
    MigrationStagingRecord.find({
      sessionId,
      tenantId,
      category: { $in: ['MEMBERS', 'MEMBERSHIPS'] },
    })
      .select('normalizedData.trainerName normalizedData.group normalizedData.branchName normalizedData.externalBranchRef')
      .lean(),
    TrainerProfile.find({ tenantId })
      .populate('userId', 'name email')
      .select('_id userId branchId')
      .lean(),
    Branch.find({ tenantId }).select('_id name code branchCode').lean(),
  ]);

  const trainerByName = new Map(
    trainers
      .filter((t) => t.userId?.name)
      .map((t) => [String(t.userId.name).trim().toUpperCase(), { trainerProfileId: String(t._id), userId: String(t.userId._id), name: t.userId.name }])
  );
  const branchByKey = new Map();
  for (const b of branches) {
    if (b.name) branchByKey.set(String(b.name).trim().toUpperCase(), b);
    if (b.code) branchByKey.set(String(b.code).trim().toUpperCase(), b);
    if (b.branchCode) branchByKey.set(String(b.branchCode).trim().toUpperCase(), b);
  }

  const trainerCounts = new Map();
  const groupCounts = new Map();
  const branchCounts = new Map();

  for (const r of records) {
    const d = r.normalizedData || {};
    if (d.trainerName) {
      const k = String(d.trainerName).trim().toUpperCase();
      if (!trainerCounts.has(k)) {
        const matched = trainerByName.get(k) || null;
        trainerCounts.set(k, {
          importedKey: k,
          trainerName: d.trainerName,
          recordCount: 0,
          matchedTrainerUserId: matched?.userId || null,
          matchedTrainerName: matched?.name || null,
          status: matched ? 'MATCHED' : 'UNRESOLVED',
        });
      }
      trainerCounts.get(k).recordCount += 1;
    }
    if (d.group) {
      const k = String(d.group).trim().toUpperCase();
      if (!groupCounts.has(k)) {
        groupCounts.set(k, { importedKey: k, groupName: d.group, recordCount: 0 });
      }
      groupCounts.get(k).recordCount += 1;
    }
    const bVal = d.branchName || d.externalBranchRef;
    if (bVal) {
      const k = String(bVal).trim().toUpperCase();
      if (!branchCounts.has(k)) {
        const matched = branchByKey.get(k) || null;
        branchCounts.set(k, {
          importedKey: k,
          branchRef: bVal,
          recordCount: 0,
          matchedBranchId: matched ? String(matched._id) : null,
          matchedBranchName: matched?.name || null,
          status: matched ? 'MATCHED' : 'UNRESOLVED',
        });
      }
      branchCounts.get(k).recordCount += 1;
    }
  }

  return {
    trainers: Array.from(trainerCounts.values()).sort((a, b) => b.recordCount - a.recordCount),
    groups: Array.from(groupCounts.values()).sort((a, b) => b.recordCount - a.recordCount),
    branches: Array.from(branchCounts.values()).sort((a, b) => b.recordCount - a.recordCount),
    existingTrainers: trainers
      .filter((t) => t.userId?.name)
      .map((t) => ({ userId: String(t.userId._id), name: t.userId.name })),
    existingBranches: branches.map((b) => ({ _id: String(b._id), name: b.name, code: b.branchCode || b.code || '' })),
  };
};

const computeSessionReconciliationSummary = async (sessionId, tenantId) => {
  const sid = mongoose.Types.ObjectId.isValid(String(sessionId))
    ? new mongoose.Types.ObjectId(String(sessionId))
    : sessionId;
  const tid = mongoose.Types.ObjectId.isValid(String(tenantId))
    ? new mongoose.Types.ObjectId(String(tenantId))
    : tenantId;

  const rows = await MigrationStagingRecord.find({ sessionId: sid, tenantId: tid })
    .select('category validationStatus matchStatus originalMatchStatus resolutionAction resolvedAt executionStatus matchedClientProfileId normalizedData.eligibilityStatus normalizedData.statusConflict')
    .lean();

  const summary = {
    totalUploaded: rows.length,
    totalProcessed: rows.length,
    validRecords: 0,
    invalidRecords: 0,
    duplicateRows: 0,
    newMembers: 0,
    existingMembers: 0,
    archivedMatches: 0,
    sharedContactMatches: 0,
    needsReview: 0,
    resolvedConflicts: 0,
    readyToImport: 0,
    blockedRecords: 0,
    recordsToMigrate: 0,
    recordsToSkip: 0,
    autoExcluded: 0,
    manuallySkipped: 0,
    migratedCount: 0,
    failedCount: 0,
    byCategory: {},
    decisionCounts: {
      createNew: 0,
      updateExisting: 0,
      keepExisting: 0,
      skipDuplicate: 0,
      requiresReview: 0,
      invalidBlocked: 0,
    },
    membershipEligibility: {
      active: 0,
      expired: 0,
      future: 0,
      frozen: 0,
      suspended: 0,
      cancelled: 0,
      unresolved: 0,
      dateConflicts: 0,
      unmatchedMembers: 0,
    },
  };

  for (const r of rows) {
    // Explicit 6-state decision tally matching the Migration Center UX
    if (r.validationStatus === 'INVALID') {
      summary.decisionCounts.invalidBlocked += 1;
    } else if (r.validationStatus === 'DUPLICATE' || (r.resolutionAction === 'SKIP' && r.validationStatus === 'DUPLICATE')) {
      summary.decisionCounts.skipDuplicate += 1;
    } else if (r.resolutionAction === 'SKIP' || r.resolutionAction === 'DEFER') {
      summary.decisionCounts.keepExisting += 1;
    } else if (
      r.resolutionAction === 'PENDING' &&
      (BLOCKING_MATCH_STATUSES.includes(r.matchStatus) || r.matchStatus === 'SUGGESTED_MATCH')
    ) {
      summary.decisionCounts.requiresReview += 1;
    } else if (
      ['UPDATE_EXISTING', 'MERGE_EXISTING', 'LINK_EXISTING', 'CONFIRM_MATCH', 'RESTORE_ARCHIVED', 'ASSOCIATE_DEVICE_USER'].includes(r.resolutionAction) ||
      (r.matchedClientProfileId && r.resolutionAction !== 'CREATE_NEW')
    ) {
      summary.decisionCounts.updateExisting += 1;
    } else {
      summary.decisionCounts.createNew += 1;
    }

    const catKey = getLogicalCategory(r.category || 'MEMBERS');
    summary.byCategory[catKey] = (summary.byCategory[catKey] || 0) + 1;
    if (r.category === 'MEMBERSHIPS') {
      const es = String(r.normalizedData?.eligibilityStatus || '').toUpperCase();
      if (es === 'ACTIVE') summary.membershipEligibility.active += 1;
      else if (es === 'EXPIRED') summary.membershipEligibility.expired += 1;
      else if (es === 'FUTURE') summary.membershipEligibility.future += 1;
      else if (es === 'FROZEN') summary.membershipEligibility.frozen += 1;
      else if (es === 'SUSPENDED') summary.membershipEligibility.suspended += 1;
      else if (es === 'CANCELLED') summary.membershipEligibility.cancelled += 1;
      else summary.membershipEligibility.unresolved += 1;
      if (r.normalizedData?.statusConflict) summary.membershipEligibility.dateConflicts += 1;
      if (r.matchStatus === 'UNMATCHED_MEMBER') summary.membershipEligibility.unmatchedMembers += 1;
    }
    if (r.executionStatus === 'PROCESSED') summary.migratedCount += 1;
    if (r.executionStatus === 'FAILED') summary.failedCount += 1;

    if (r.resolutionAction === 'SKIP' || r.resolutionAction === 'DEFER') {
      summary.recordsToSkip += 1;
      if (r.resolvedAt) {
        summary.manuallySkipped += 1;
      } else {
        summary.autoExcluded += 1;
      }
    }

    const wasConflict = Boolean(
      (r.originalMatchStatus && BLOCKING_MATCH_STATUSES.includes(r.originalMatchStatus)) ||
      (r.resolvedAt && r.resolutionAction && r.resolutionAction !== 'PENDING')
    );

    if (r.validationStatus === 'INVALID') {
      summary.invalidRecords += 1;
      // Only count as resolved if an admin deliberately reviewed it (resolvedAt set) — NEVER auto-count INVALID as resolved!
      if (r.resolvedAt && (r.resolutionAction === 'SKIP' || r.resolutionAction === 'DEFER')) {
        summary.resolvedConflicts += 1;
      } else {
        summary.blockedRecords += 1;
        summary.needsReview += 1;
      }
      continue;
    }
    if (r.validationStatus === 'DUPLICATE') {
      summary.duplicateRows += 1;
      if (r.resolvedAt && (r.resolutionAction === 'SKIP' || r.resolutionAction === 'DEFER')) {
        summary.resolvedConflicts += 1;
      } else if (r.resolutionAction === 'PENDING') {
        summary.needsReview += 1;
      } else if (r.resolvedAt) {
        summary.resolvedConflicts += 1;
      }
      continue;
    }

    summary.validRecords += 1;

    if (r.matchStatus === 'SHARED_CONTACT_MATCH' && r.resolutionAction === 'PENDING') {
      summary.sharedContactMatches += 1;
    }

    if (r.matchStatus === 'ARCHIVED_MATCH' && r.resolutionAction === 'PENDING') {
      summary.archivedMatches += 1;
      summary.needsReview += 1;
      summary.blockedRecords += 1;
    } else if (
      BLOCKING_MATCH_STATUSES.includes(r.matchStatus) &&
      r.resolutionAction === 'PENDING'
    ) {
      summary.needsReview += 1;
      summary.blockedRecords += 1;
    } else if (r.matchStatus === 'SUGGESTED_MATCH' && r.resolutionAction === 'PENDING') {
      summary.needsReview += 1;
      summary.existingMembers += 1;
    } else {
      if (wasConflict && r.resolutionAction !== 'PENDING') {
        summary.resolvedConflicts += 1;
      }
      if (r.matchStatus === 'NEW_MEMBER' || r.resolutionAction === 'CREATE_NEW') {
        summary.newMembers += 1;
      } else if (['VERIFIED_MATCH', 'SUGGESTED_MATCH'].includes(r.matchStatus) || r.matchedClientProfileId) {
        summary.existingMembers += 1;
      } else {
        summary.newMembers += 1;
      }
    }

    if (
      r.resolutionAction !== 'SKIP' &&
      r.resolutionAction !== 'DEFER' &&
      r.resolutionAction !== 'PENDING' &&
      [
        'CREATE_NEW',
        'LINK_EXISTING',
        'UPDATE_EXISTING',
        'MERGE_EXISTING',
        'CONFIRM_MATCH',
        'PRESERVE_LEGACY',
        'RESTORE_ARCHIVED',
        'RESOLVE_IDENTIFIER',
        'ASSOCIATE_DEVICE_USER',
        'EDIT_RECORD',
      ].includes(r.resolutionAction)
    ) {
      summary.recordsToMigrate += 1;
      summary.readyToImport += 1;
    }
  }

  return summary;
};

const diagnoseAndRepairStaleMemberReferences = async ({ tenantId, dryRun = true }) => {
  if (!tenantId) {
    throw new Error('tenantId is required for stale reference reconciliation.');
  }

  const [existingClientIds, existingEmployeeIds] = await Promise.all([
    ClientProfile.find({ tenantId }).distinct('_id'),
    Employee.find({ tenantId }).distinct('_id'),
  ]);
  const clientIdSet = new Set(existingClientIds.map((id) => String(id)));
  const employeeIdSet = new Set(existingEmployeeIds.map((id) => String(id)));

  const [clientMappings, clientEnrollments, activeMemberships, processedStagingRecs, pendingDeleteCommands] =
    await Promise.all([
      BiometricUserMapping.find({ tenantId, subjectType: 'CLIENT' })
        .select('_id clientProfileId biometricUserId deviceId')
        .lean(),
      BiometricEnrollment.find({ tenantId, subjectType: 'CLIENT' })
        .select('_id clientProfileId biometricUserId assignedDeviceId status')
        .lean(),
      Membership.find({ tenantId, status: { $in: ['ACTIVE', 'PAUSED'] } })
        .select('_id clientProfileId status')
        .lean(),
      MigrationStagingRecord.find({
        tenantId,
        executionStatus: 'PROCESSED',
        createdTargetModel: { $in: ['ClientProfile', 'Employee'] },
        createdTargetId: { $ne: null },
      })
        .select('_id createdTargetModel createdTargetId')
        .lean(),
      BiometricDeviceCommand.find({
        tenantId,
        accessControlAction: 'DELETE_USER',
        status: { $in: ['PENDING', 'SENT'] },
      })
        .select('_id targetPin deviceId status')
        .lean(),
    ]);

  const orphanedClientMappings = clientMappings.filter(
    (m) => m.clientProfileId && !clientIdSet.has(String(m.clientProfileId))
  );
  const orphanedEnrollments = clientEnrollments.filter(
    (e) => e.clientProfileId && !clientIdSet.has(String(e.clientProfileId))
  );
  const orphanedActiveMemberships = activeMemberships.filter(
    (ms) => ms.clientProfileId && !clientIdSet.has(String(ms.clientProfileId))
  );
  const staleMigrationTargetRefs = processedStagingRecs.filter((r) => {
    const id = String(r.createdTargetId);
    if (r.createdTargetModel === 'ClientProfile') return !clientIdSet.has(id);
    if (r.createdTargetModel === 'Employee') return !employeeIdSet.has(id);
    return false;
  });

  const summary = {
    dryRun: Boolean(dryRun),
    tenantId: String(tenantId),
    detected: {
      orphanedBiometricMappings: orphanedClientMappings.length,
      orphanedBiometricEnrollments: orphanedEnrollments.length,
      orphanedActiveMemberships: orphanedActiveMemberships.length,
      staleMigrationTargetRefs: staleMigrationTargetRefs.length,
      unresolvedBiometricCleanupCommands: pendingDeleteCommands.length,
    },
    repaired: {
      removedBiometricMappings: 0,
      removedBiometricEnrollments: 0,
      cancelledOrphanedMemberships: 0,
      cacheInvalidated: false,
    },
    preservedHistoricalCollections: [
      'Payment',
      'Invoice',
      'Attendance',
      'MigrationSession',
      'MigrationStagingRecord',
      'PlatformAuditLog',
      'Employee',
    ],
  };

  if (!dryRun) {
    const pendingPinDeviceKeys = new Set(
      pendingDeleteCommands.map((c) => `${String(c.deviceId)}::${String(c.targetPin || '').trim()}`)
    );

    if (orphanedClientMappings.length > 0) {
      const mappingIds = orphanedClientMappings.map((m) => m._id);
      const delMapRes = await BiometricUserMapping.deleteMany({ _id: { $in: mappingIds }, tenantId });
      summary.repaired.removedBiometricMappings = delMapRes.deletedCount || 0;
    }

    if (orphanedEnrollments.length > 0) {
      const safeEnrollmentIds = orphanedEnrollments
        .filter((e) => !pendingPinDeviceKeys.has(`${String(e.assignedDeviceId)}::${String(e.biometricUserId || '').trim()}`))
        .map((e) => e._id);
      if (safeEnrollmentIds.length > 0) {
        const delEnrRes = await BiometricEnrollment.deleteMany({ _id: { $in: safeEnrollmentIds }, tenantId });
        summary.repaired.removedBiometricEnrollments = delEnrRes.deletedCount || 0;
      }
    }

    if (orphanedActiveMemberships.length > 0) {
      const membershipIds = orphanedActiveMemberships.map((ms) => ms._id);
      const updRes = await Membership.updateMany(
        { _id: { $in: membershipIds }, tenantId },
        { $set: { status: 'CANCELLED', notes: 'Auto-cancelled by stale reference reconciliation (missing member profile).' } }
      );
      summary.repaired.cancelledOrphanedMemberships = updRes.modifiedCount || 0;
    }

    dashboardCache.invalidateAdminDashboards(tenantId);
    summary.repaired.cacheInvalidated = true;
  }

  return summary;
};

const recalculateSessionTotals = async (sessionOrId, tenantId) => {
  const session =
    typeof sessionOrId === 'object' && sessionOrId !== null && typeof sessionOrId.save === 'function'
      ? sessionOrId
      : await MigrationSession.findOne({ _id: sessionOrId, tenantId });
  if (!session) return null;

  const perSourceRows = await MigrationStagingRecord.aggregate([
    { $match: { sessionId: session._id, tenantId: session.tenantId } },
    {
      $group: {
        _id: '$sourceId',
        total: { $sum: 1 },
        valid: { $sum: { $cond: [{ $eq: ['$validationStatus', 'VALID'] }, 1, 0] } },
        invalid: { $sum: { $cond: [{ $eq: ['$validationStatus', 'INVALID'] }, 1, 0] } },
        duplicate: { $sum: { $cond: [{ $eq: ['$validationStatus', 'DUPLICATE'] }, 1, 0] } },
        conflict: {
          $sum: {
            $cond: [
              {
                $in: [
                  '$matchStatus',
                  [
                    'EXISTING_CONFLICT',
                    'PIN_CONFLICT',
                    'DEVICE_CONFLICT',
                    'DEVICE_PIN_INCOMPATIBLE',
                    'DEVICE_PIN_ALREADY_EXISTS',
                    'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
                    'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
                    'STALE_DEVICE_ASSOCIATION',
                    'SHARED_CONTACT_MATCH',
                    'SUGGESTED_MATCH',
                    'MANUAL_REVIEW',
                  ],
                ],
              },
              1,
              0,
            ],
          },
        },
        processed: {
          $sum: {
            $cond: [{ $in: ['$executionStatus', ['PROCESSED', 'FAILED', 'SKIPPED']] }, 1, 0],
          },
        },
        succeeded: { $sum: { $cond: [{ $eq: ['$executionStatus', 'PROCESSED'] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $eq: ['$executionStatus', 'FAILED'] }, 1, 0] } },
        skipped: { $sum: { $cond: [{ $eq: ['$executionStatus', 'SKIPPED'] }, 1, 0] } },
      },
    },
  ]);

  const statsBySource = new Map(perSourceRows.map((r) => [String(r._id || ''), r]));
  let totalRecords = 0;
  let validRecords = 0;
  let invalidRecords = 0;
  let duplicateRecords = 0;
  let processedRecords = 0;
  let successfulRecords = 0;
  let failedRecords = 0;
  let skippedRecords = 0;
  let duplicateFileCount = 0;

  for (const r of perSourceRows) {
    totalRecords += r.total || 0;
    validRecords += r.valid || 0;
    invalidRecords += r.invalid || 0;
    duplicateRecords += r.duplicate || 0;
    processedRecords += r.processed || 0;
    successfulRecords += r.succeeded || 0;
    failedRecords += r.failed || 0;
    skippedRecords += r.skipped || 0;
  }

  for (const src of session.sources || []) {
    const s = statsBySource.get(String(src.sourceId || ''));
    if (s) {
      src.rowCount = s.total;
      src.validCount = s.valid;
      src.invalidCount = s.invalid;
      src.duplicateCount = s.duplicate;
      src.conflictCount = s.conflict;
    }
    if (src.validationStatus === 'DUPLICATE') duplicateFileCount += 1;
  }

  session.totals = {
    fileCount: (session.sources || []).length,
    duplicateFileCount,
    totalRecords,
    validRecords,
    invalidRecords,
    duplicateRecords,
    processedRecords,
    successfulRecords,
    failedRecords,
    skippedRecords,
  };
  await session.save();
  return session.totals;
};

module.exports = {
  MEMBER_CATEGORY_GROUP,
  getLogicalCategory,
  evaluateImportedMembershipStatus,
  BLOCKING_MATCH_STATUSES,
  NON_AUTO_MERGE_STATUSES,
  areNamesLikelySamePerson,
  applyMappingToRow,
  validateNormalizedRow,
  validateCandidateIdentifier,
  stageAndReconcileSourceRows,
  recalculateSessionTotals,
  getStagingConflictDetail,
  resolveStagingConflict,
  undoStagingResolution,
  bulkResolveStagingConflicts,
  extractUniquePlansFromStaging,
  extractOrganizationEntitiesFromStaging,
  computeSessionReconciliationSummary,
  diagnoseAndRepairStaleMemberReferences,
};
