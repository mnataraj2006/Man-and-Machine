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

const computeCanonicalSourceIdentity = ({ category, normalized, occurrenceMap, sourceId = '', rowIndex = 0 }) => {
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

  const identityHash = crypto.createHash('sha256').update(canonical).digest('hex');
  const rowFingerprint = crypto
    .createHash('sha256')
    .update(`${sourceId}:${rowIndex}:${canonical}`)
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

  if (category === 'MEMBERS' || category === 'MEMBERSHIPS') {
    if (out.dateOfBirth) out.dateOfBirth = parseFlexibleDate(out.dateOfBirth, dateFormat);
    if (out.joiningDate) out.joiningDate = parseFlexibleDate(out.joiningDate, dateFormat);
    if (out.startDate) out.startDate = parseFlexibleDate(out.startDate, dateFormat);
    if (out.expiryDate) out.expiryDate = parseFlexibleDate(out.expiryDate, dateFormat);
    if (out.paymentDate) out.paymentDate = parseFlexibleDate(out.paymentDate, dateFormat);
    if (out.amount !== undefined) out.amount = normalizeCurrency(out.amount);
    if (out.discountAmount !== undefined) out.discountAmount = normalizeCurrency(out.discountAmount);
    if (out.paidAmount !== undefined) out.paidAmount = normalizeCurrency(out.paidAmount);
    if (out.outstandingAmount !== undefined) out.outstandingAmount = normalizeCurrency(out.outstandingAmount);
    if (out.paymentMethod !== undefined) out.paymentMethod = String(out.paymentMethod || '').trim().toUpperCase();
    if (out.transactionRef !== undefined) out.transactionRef = String(out.transactionRef || '').trim();
    if (out.membershipStatus) {
      const ms = String(out.membershipStatus).trim().toUpperCase();
      out.membershipStatus = ['ACTIVE', 'EXPIRED', 'PAUSED', 'FROZEN', 'CANCELLED', 'PENDING'].includes(ms) ? ms : '';
    }
    if (out.status) {
      const s = String(out.status).trim().toUpperCase();
      out.status =
        category === 'MEMBERSHIPS'
          ? ['ACTIVE', 'EXPIRED', 'PAUSED', 'FROZEN', 'CANCELLED', 'PENDING'].includes(s)
            ? s
            : 'ACTIVE'
          : ['ACTIVE', 'SUSPENDED', 'INACTIVE'].includes(s)
            ? s
            : 'ACTIVE';
    } else if (category === 'MEMBERS') {
      out.status = 'ACTIVE';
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
  category,
  rows,
  mapping,
}) => {
  const tenantId = session.tenantId;
  const dateFormat = session.config?.dateFormat || 'AUTO';

  const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
  const BiometricDevice = require('../models/BiometricDevice');
  const { deviceSupportsAlphanumericPin } = require('./biometricDeviceService');
  const selectedDevIds = Array.isArray(session.config?.selectedDeviceIds) ? session.config.selectedDeviceIds : [];
  // Preload tenant identity indexes in memory for O(1) matching (avoids N+1 queries)
  const [existingClients, existingMappings, existingTrainers, existingEmployees, pendingDeleteCmds, selectedDeviceDocs] = await Promise.all([
    ClientProfile.find({ tenantId })
      .select('_id clientId legacyMemberId name phone email branchId isDeleted status')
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

  // Track source-internal duplicates & occurrence counts
  const seenSourcePins = new Map();
  const seenSourceLegacyIds = new Map();
  const seenSourcePhones = new Map();
  const seenIdentityKeys = new Set();
  const occurrenceMap = new Map();

  const preNormalized = rows.map((rawRow, rowIdx) => {
    const normalized = applyMappingToRow({ rawRow, mapping, category, dateFormat, sessionConfig: session.config });
    const validationErrors = validateNormalizedRow({ category, normalized, scenario: session.scenario });
    const { sourceIdentityKey, fingerprint } = computeCanonicalSourceIdentity({
      category,
      normalized,
      occurrenceMap,
      sourceId,
      rowIndex: rowIdx,
    });
    return { rawRow, normalized, validationErrors, sourceIdentityKey, fingerprint };
  });

  // Cross-session duplicate detection: only treat prior processed records as Existing Match
  // if the target profile STILL exists and is NOT deleted!
  const existingMembershipClientIds = category === 'MEMBERS'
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

  const stagingDocs = [];
  const BATCH_SIZE = 200;

  for (let i = 0; i < preNormalized.length; i += 1) {
    const { rawRow, normalized, validationErrors, sourceIdentityKey, fingerprint } = preNormalized[i];

    let validationStatus = validationErrors.length > 0 ? 'INVALID' : 'VALID';
    const isDuplicateInFile = seenIdentityKeys.has(sourceIdentityKey);
    const livePriorTarget = !isDuplicateInFile ? priorLiveTargetByKey.get(sourceIdentityKey) : null;
    const softDeletedPrior = !isDuplicateInFile && !livePriorTarget ? priorSoftDeletedByKey.get(sourceIdentityKey) : null;
    const wasPermanentlyDeleted = !isDuplicateInFile && !livePriorTarget && !softDeletedPrior && priorPermanentlyDeletedKeys.has(sourceIdentityKey);
    const isPriorImported = Boolean(livePriorTarget);

    if (isDuplicateInFile) {
      validationStatus = 'DUPLICATE';
      validationErrors.push('Duplicate row within uploaded file.');
    } else if (isPriorImported && ['PAYMENTS', 'ATTENDANCE', 'MEMBERSHIPS'].includes(category)) {
      validationStatus = 'DUPLICATE';
      validationErrors.push('Already imported in a previous migration session.');
    }
    seenIdentityKeys.add(sourceIdentityKey);

    let matchStatus = 'NEW_MEMBER';
    const matchEvidence = [];
    let matchedClientProfileId = null;
    let matchedEmployeeId = null;
    let matchedBiometricPin = normalized.biometricPin || '';
    let resolutionAction = 'PENDING';

    if (isPriorImported) {
      matchStatus = 'VERIFIED_MATCH';
      resolutionAction = 'SKIP';
      if (category === 'MEMBERS' && livePriorTarget?._id) matchedClientProfileId = livePriorTarget._id;
      if (category === 'EMPLOYEES' && livePriorTarget?._id) matchedEmployeeId = livePriorTarget._id;
      matchEvidence.push('Existing Match — Current profile found in GymOS.');
    } else if (softDeletedPrior) {
      matchStatus = 'ARCHIVED_MATCH';
      matchedClientProfileId = softDeletedPrior._id;
      resolutionAction = 'PENDING';
      matchEvidence.push(`Deleted Member — Recoverable profile (${softDeletedPrior.clientId || 'ID'}) exists in Deleted Members.`);
    } else if (wasPermanentlyDeleted) {
      matchEvidence.push('New Member — Previously imported profile was permanently deleted.');
    }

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

      // Collision with staff PIN or pending biometric device deletion
      if (pin && pendingDeletePins.has(pin)) {
        matchStatus = 'PIN_CONFLICT';
        resolutionAction = 'PENDING';
        matchEvidence.push(`Biometric cleanup pending on device for PIN "${pin}". Complete or acknowledge deletion before re-importing.`);
      } else if (pin && staffPins.has(pin)) {
        matchStatus = 'PIN_CONFLICT';
        resolutionAction = 'PENDING';
        matchEvidence.push(`Biometric Conflict — PIN "${pin}" is already assigned to a Trainer or Employee.`);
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
        const stripLeadingZeros = (v) => String(v || '').trim().replace(/^0+(?=\d)/, '');
        const clientByDirectId =
          (pin && byClientId.get(pin)) ||
          (legId && byClientId.get(legId)) ||
          (pin && /^\d+$/.test(pin) && byClientId.get(stripLeadingZeros(pin))) ||
          (legId && /^\d+$/.test(legId) && byClientId.get(stripLeadingZeros(legId))) ||
          null;
        const clientByLegacy =
          (normLegKey && byLegacyId.get(normLegKey)) ||
          (legId && /^\d+$/.test(legId) && byLegacyId.get(stripLeadingZeros(legId))) ||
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
          matchedClientProfileId = phoneMatches[0]._id;
          if (phoneMatches[0].isDeleted) {
            matchStatus = 'ARCHIVED_MATCH';
            resolutionAction = 'PENDING';
            matchEvidence.push(`Deleted Member — Recoverable member exists in Deleted Members via phone (${phone}).`);
          } else if (
            (legId && phoneMatches[0].clientId && legId !== String(phoneMatches[0].clientId).trim()) ||
            (pin && phoneMatches[0].clientId && pin !== String(phoneMatches[0].clientId).trim())
          ) {
            matchStatus = 'MANUAL_REVIEW';
            resolutionAction = 'PENDING';
            matchEvidence.push(
              `Matches ${phoneMatches[0].name} (current GymOS ID: ${phoneMatches[0].clientId}), but imported ID is ${legId || pin}. Review to restore external ID or keep current.`
            );
          } else {
            matchStatus = 'SUGGESTED_MATCH';
            matchEvidence.push(`Existing Match — Unique phone match (${phone}).`);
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
        } else if (!isPriorImported && !softDeletedPrior) {
          matchStatus = 'NEW_MEMBER';
          resolutionAction = 'CREATE_NEW';
          if (matchEvidence.length === 0) {
            matchEvidence.push('New Member — No existing profile found.');
          }
        }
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
    } else if (category === 'EMPLOYEES') {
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
      } else if (pin && memberPinSet.has(pin)) {
        matchStatus = 'PIN_ASSIGNED_TO_ACTIVE_MEMBER';
        resolutionAction = 'PENDING';
        matchEvidence.push(`Biometric PIN "${pin}" is already assigned to an active gym member. Member and employee PINs cannot collide.`);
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

    const rawOriginalId = String(normalized.legacyMemberId || normalized.biometricPin || '').trim();
    const preservedId = isValidNumericMemberId(rawOriginalId) && !isReservedMemberId(rawOriginalId)
      ? rawOriginalId
      : '';
    if (normalized) {
      normalized.proposedGymosId = preservedId || '';
      normalized.proposedBiometricPin = String(normalized.biometricPin || preservedId || '').trim();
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
      matchedEmployeeId,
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
        'MANUAL_REVIEW',
      ].includes(d.matchStatus)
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

  const allowed = ['CREATE_NEW', 'LINK_EXISTING', 'CONFIRM_MATCH', 'REJECT_MATCH', 'PRESERVE_LEGACY', 'RESTORE_ARCHIVED', 'SKIP', 'DEFER'];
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
    .select('validationStatus matchStatus resolutionAction executionStatus matchedClientProfileId')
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
    needsReview: 0,
    recordsToMigrate: 0,
    recordsToSkip: 0,
    migratedCount: 0,
    failedCount: 0,
  };

  for (const r of rows) {
    if (r.executionStatus === 'PROCESSED') summary.migratedCount += 1;
    if (r.executionStatus === 'FAILED') summary.failedCount += 1;

    // Mutually exclusive primary classification (sums exactly to totalUploaded)
    if (r.validationStatus === 'INVALID') {
      summary.invalidRecords += 1;
      continue;
    }
    if (r.validationStatus === 'DUPLICATE') {
      summary.duplicateRows += 1;
      continue;
    }

    summary.validRecords += 1;

    if (r.matchStatus === 'ARCHIVED_MATCH' && r.resolutionAction !== 'SKIP' && r.resolutionAction !== 'CREATE_NEW') {
      summary.archivedMatches += 1;
    } else if (
      [
        'EXISTING_CONFLICT',
        'PIN_CONFLICT',
        'DEVICE_CONFLICT',
        'DEVICE_PIN_INCOMPATIBLE',
        'DEVICE_PIN_ALREADY_EXISTS',
        'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
        'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
        'STALE_DEVICE_ASSOCIATION',
        'MANUAL_REVIEW',
        'UNMATCHED_BIOMETRIC',
      ].includes(r.matchStatus) &&
      r.resolutionAction === 'PENDING'
    ) {
      summary.needsReview += 1;
    } else if (r.matchStatus === 'NEW_MEMBER' || r.resolutionAction === 'CREATE_NEW') {
      summary.newMembers += 1;
    } else if (['VERIFIED_MATCH', 'SUGGESTED_MATCH'].includes(r.matchStatus) || r.matchedClientProfileId) {
      summary.existingMembers += 1;
    } else {
      summary.newMembers += 1;
    }

    if (r.resolutionAction === 'SKIP') {
      summary.recordsToSkip += 1;
    } else if (['CREATE_NEW', 'LINK_EXISTING', 'CONFIRM_MATCH', 'PRESERVE_LEGACY', 'RESTORE_ARCHIVED'].includes(r.resolutionAction)) {
      summary.recordsToMigrate += 1;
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

module.exports = {
  applyMappingToRow,
  validateNormalizedRow,
  stageAndReconcileSourceRows,
  resolveStagingConflict,
  extractUniquePlansFromStaging,
  extractOrganizationEntitiesFromStaging,
  computeSessionReconciliationSummary,
  diagnoseAndRepairStaleMemberReferences,
};
