const mongoose = require('mongoose');
const ClientSequence = require('../models/ClientSequence');
const IdentityReservation = require('../models/IdentityReservation');
const { getActiveTenantContext } = require('../utils/tenantContext');

/**
 * Centralized, concurrency-safe Unified Member ID Service.
 *
 * Generates permanent, tenant-scoped numeric Member IDs (e.g. 1001, 1002, ...)
 * that are directly compatible with eSSL / ZKTeco ADMS biometric hardware PINs.
 *
 * Guarantees:
 * - Atomic MongoDB $inc allocation per tenant (safe across distributed instances)
 * - No recycling of previously assigned IDs
 * - Collision-free across members, trainers, employees, and biometric device mappings
 * - Strict tenant isolation (1001 in Gym A is isolated from 1001 in Gym B)
 */

const DEFAULT_MEMBER_ID_SEED = 1000; // First allocated ID is 1001
const MAX_HARDWARE_SAFE_PIN = 999999999; // 9-digit positive integer (eSSL X2008 / ZKTeco safe)
const NUMERIC_MEMBER_ID_RE = /^[1-9]\d{0,8}$/;
const CONTROL_CHAR_RE = /[\r\n\t\0]/;

const getReservedMemberIds = () => {
  const reserved = new Set(['0']);
  const testPin = String(process.env.BIOMETRIC_TEST_PIN || '9999').trim();
  if (testPin) reserved.add(testPin);
  return reserved;
};

const normalizeTenantObjectId = (tenantId) => {
  if (!tenantId) {
    const ctx = getActiveTenantContext();
    if (ctx?.tenantId) tenantId = ctx.tenantId;
  }
  if (!tenantId) return null;
  if (tenantId instanceof mongoose.Types.ObjectId) return tenantId;
  if (mongoose.Types.ObjectId.isValid(String(tenantId))) {
    return new mongoose.Types.ObjectId(String(tenantId));
  }
  return null;
};

const isValidNumericMemberId = (value) => {
  if (value === null || value === undefined) return false;
  const raw = String(value);
  if (CONTROL_CHAR_RE.test(raw)) return false;
  const clean = raw.trim();
  if (!NUMERIC_MEMBER_ID_RE.test(clean)) return false;
  const num = Number(clean);
  return Number.isSafeInteger(num) && num >= 1 && num <= MAX_HARDWARE_SAFE_PIN;
};

const isReservedMemberId = (value) => {
  const clean = String(value ?? '').trim();
  return getReservedMemberIds().has(clean);
};

/**
 * Computes the highest existing numeric ID or biometric PIN in use within a tenant
 * across ClientProfile, BiometricUserMapping, BiometricEnrollment, TrainerProfile, and Employee.
 * Used to safely initialize or advance the tenant sequence without colliding with existing records.
 */
const getMaxExistingNumericIdInTenant = async (tenantId, session = null) => {
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const scopeFilter = tenantObjId ? { tenantId: tenantObjId } : { tenantId: null };

  const ClientProfile = require('../models/ClientProfile');
  const BiometricUserMapping = require('../models/BiometricUserMapping');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const TrainerProfile = require('../models/TrainerProfile');
  const Employee = require('../models/Employee');

  const attachSession = (q) => (session ? q.session(session) : q);

  const [clients, mappings, enrollments, trainers, employees] = await Promise.all([
    attachSession(
      ClientProfile.find({ ...scopeFilter, clientId: { $regex: '^[1-9]\\d{0,8}$' } })
        .select('clientId')
        .lean()
    ),
    attachSession(
      BiometricUserMapping.find({ ...scopeFilter, biometricUserId: { $regex: '^[1-9]\\d{0,8}$' } })
        .select('biometricUserId')
        .lean()
    ),
    attachSession(
      BiometricEnrollment.find({
        ...scopeFilter,
        biometricUserId: { $regex: '^[1-9]\\d{0,8}$' },
        status: { $nin: ['REJECTED', 'REVOKED', 'FAILED'] },
      })
        .select('biometricUserId')
        .lean()
    ),
    attachSession(
      TrainerProfile.find({ ...scopeFilter, biometricUserId: { $regex: '^[1-9]\\d{0,8}$' } })
        .select('biometricUserId')
        .lean()
    ),
    attachSession(
      Employee.find({ ...scopeFilter, biometricUserId: { $regex: '^[1-9]\\d{0,8}$' } })
        .select('biometricUserId')
        .lean()
    ),
  ]);

  let maxNum = DEFAULT_MEMBER_ID_SEED;
  const reserved = getReservedMemberIds();

  const consider = (val) => {
    const clean = String(val || '').trim();
    if (!NUMERIC_MEMBER_ID_RE.test(clean)) return;
    // Do not let a high reserved test PIN (e.g. 9999) inflate the normal sequence
    if (reserved.has(clean)) return;
    const n = parseInt(clean, 10);
    if (!Number.isNaN(n) && n > maxNum && n <= MAX_HARDWARE_SAFE_PIN) {
      maxNum = n;
    }
  };

  for (const c of clients) consider(c.clientId);
  for (const m of mappings) consider(m.biometricUserId);
  for (const e of enrollments) consider(e.biometricUserId);
  for (const t of trainers) consider(t.biometricUserId);
  for (const emp of employees) consider(emp.biometricUserId);

  return maxNum;
};

const isOwnerRecordAlive = async ({ subjectType, clientProfileId, employeeId, targetId, session = null }) => {
  const attach = (q) => (session ? q.session(session) : q);
  if (clientProfileId) {
    return Boolean(await attach(mongoose.model('ClientProfile').exists({ _id: clientProfileId })));
  }
  if (employeeId) {
    return Boolean(await attach(mongoose.model('Employee').exists({ _id: employeeId })));
  }
  if (targetId) {
    if (subjectType === 'EMPLOYEE') {
      return Boolean(await attach(mongoose.model('Employee').exists({ _id: targetId })));
    }
    if (subjectType === 'TRAINER') {
      return Boolean(await attach(mongoose.model('TrainerProfile').exists({ _id: targetId })));
    }
    const [c, e, t] = await Promise.all([
      attach(mongoose.model('ClientProfile').exists({ _id: targetId })),
      attach(mongoose.model('Employee').exists({ _id: targetId })),
      attach(mongoose.model('TrainerProfile').exists({ _id: targetId })),
    ]);
    return Boolean(c || e || t);
  }
  return false;
};

/**
 * Safely cleans up genuinely obsolete IdentityReservation, BiometricUserMapping, and
 * BiometricEnrollment records for a candidate PIN/ID whose owner was permanently deleted
 * or whose migration reservation was released/abandoned.
 */
const reconcileStalePinOwnership = async ({ tenantId, candidateId, session = null }) => {
  const cleanId = String(candidateId ?? '').trim();
  if (!cleanId) return { releasedReservations: 0, removedOrphanMappings: 0, removedOrphanEnrollments: 0 };
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const scopeFilter = tenantObjId ? { tenantId: tenantObjId } : { tenantId: null };
  const attach = (q) => (session ? q.session(session) : q);
  const opts = session ? { session } : {};

  let releasedReservations = 0;
  let removedOrphanMappings = 0;
  let removedOrphanEnrollments = 0;

  const [reservations, mappings, enrollments] = await Promise.all([
    attach(IdentityReservation.find({ ...scopeFilter, numericId: cleanId }).lean()),
    attach(mongoose.model('BiometricUserMapping').find({ ...scopeFilter, biometricUserId: cleanId }).lean()),
    attach(mongoose.model('BiometricEnrollment').find({ ...scopeFilter, biometricUserId: cleanId }).lean()),
  ]);

  for (const resv of reservations) {
    let stale = resv.status === 'RELEASED';
    if (!stale && resv.targetId) {
      stale = !(await isOwnerRecordAlive({
        subjectType: resv.subjectType,
        targetId: resv.targetId,
        session,
      }));
    } else if (!stale && resv.sessionId && !resv.targetId) {
      const migSession = await attach(
        mongoose.model('MigrationSession').findById(resv.sessionId).select('status').lean()
      );
      if (!migSession || ['FAILED', 'CANCELLED', 'ROLLED_BACK', 'COMPLETED'].includes(migSession.status)) {
        stale = true;
      }
    }
    if (stale) {
      const del = await IdentityReservation.deleteOne({ _id: resv._id }, opts);
      releasedReservations += del.deletedCount || 0;
    }
  }

  for (const mapDoc of mappings) {
    const hasRef = Boolean(mapDoc.clientProfileId || mapDoc.employeeId);
    const alive = hasRef
      ? await isOwnerRecordAlive({
          subjectType: mapDoc.subjectType,
          clientProfileId: mapDoc.clientProfileId,
          employeeId: mapDoc.employeeId,
          session,
        })
      : false;
    if (!alive) {
      const del = await mongoose.model('BiometricUserMapping').deleteOne({ _id: mapDoc._id }, opts);
      removedOrphanMappings += del.deletedCount || 0;
    }
  }

  for (const enrDoc of enrollments) {
    const hasRef = Boolean(enrDoc.clientProfileId || enrDoc.employeeId);
    const alive = hasRef
      ? await isOwnerRecordAlive({
          subjectType: enrDoc.subjectType,
          clientProfileId: enrDoc.clientProfileId,
          employeeId: enrDoc.employeeId,
          session,
        })
      : false;
    if (!alive) {
      const del = await mongoose.model('BiometricEnrollment').deleteOne({ _id: enrDoc._id }, opts);
      removedOrphanEnrollments += del.deletedCount || 0;
    }
  }

  return { releasedReservations, removedOrphanMappings, removedOrphanEnrollments };
};

/**
 * Checks whether a candidate numeric Member ID is already used by any member,
 * trainer, employee, or biometric mapping within the tenant.
 */
const findTenantIdCollisions = async ({ tenantId, candidateId, excludeClientProfileId = null, session = null }) => {
  const cleanId = String(candidateId ?? '').trim();
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const scopeFilter = tenantObjId ? { tenantId: tenantObjId } : { tenantId: null };

  const ClientProfile = require('../models/ClientProfile');
  const BiometricUserMapping = require('../models/BiometricUserMapping');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const TrainerProfile = require('../models/TrainerProfile');
  const Employee = require('../models/Employee');

  const attachSession = (q) => (session ? q.session(session) : q);

  const clientFilter = { ...scopeFilter, clientId: cleanId };
  if (excludeClientProfileId) {
    clientFilter._id = { $ne: excludeClientProfileId };
  }

  const enrollmentFilter = {
    ...scopeFilter,
    biometricUserId: cleanId,
    status: { $nin: ['REJECTED', 'REVOKED', 'FAILED'] },
  };
  if (excludeClientProfileId) {
    enrollmentFilter.clientProfileId = { $ne: excludeClientProfileId };
  }

  const mappingFilter = { ...scopeFilter, biometricUserId: cleanId, status: 'ACTIVE' };
  if (excludeClientProfileId) {
    mappingFilter.clientProfileId = { $ne: excludeClientProfileId };
  }

  const [clientHit, mappingHit, enrollmentHit, trainerHit, employeeHit, reservationHit] = await Promise.all([
    attachSession(ClientProfile.findOne(clientFilter).select('_id clientId name isDeleted').lean()),
    attachSession(
      BiometricUserMapping.findOne(mappingFilter)
        .select('_id subjectType deviceId biometricUserId clientProfileId employeeId')
        .lean()
    ),
    attachSession(
      BiometricEnrollment.findOne(enrollmentFilter)
        .select('_id subjectType assignedDeviceId biometricUserId clientProfileId employeeId')
        .lean()
    ),
    attachSession(TrainerProfile.findOne({ ...scopeFilter, biometricUserId: cleanId }).select('_id userId biometricUserId').lean()),
    attachSession(
      Employee.findOne({ ...scopeFilter, biometricUserId: cleanId, status: { $ne: 'DELETED' } })
        .select('_id employeeId fullName name biometricUserId isDeleted')
        .lean()
    ),
    attachSession(
      IdentityReservation.findOne({
        ...scopeFilter,
        numericId: cleanId,
        status: { $in: ['RESERVED', 'COMMITTED'] },
      })
        .select('_id subjectType status targetId sessionId')
        .lean()
    ),
  ]);

  const conflicts = [];
  if (clientHit) {
    conflicts.push({
      type: clientHit.isDeleted ? 'DELETED_CLIENT' : 'CLIENT',
      id: clientHit._id,
      label: clientHit.name || clientHit.clientId,
      isDeleted: Boolean(clientHit.isDeleted),
    });
  }
  if (mappingHit) {
    const mapAlive = await isOwnerRecordAlive({
      subjectType: mappingHit.subjectType,
      clientProfileId: mappingHit.clientProfileId,
      employeeId: mappingHit.employeeId,
      session,
    });
    if (mapAlive) {
      conflicts.push({ type: `BIOMETRIC_MAPPING_${mappingHit.subjectType}`, id: mappingHit._id, deviceId: mappingHit.deviceId });
    }
  }
  if (enrollmentHit) {
    const enrAlive = await isOwnerRecordAlive({
      subjectType: enrollmentHit.subjectType,
      clientProfileId: enrollmentHit.clientProfileId,
      employeeId: enrollmentHit.employeeId,
      session,
    });
    if (enrAlive) {
      conflicts.push({ type: `BIOMETRIC_ENROLLMENT_${enrollmentHit.subjectType}`, id: enrollmentHit._id, deviceId: enrollmentHit.assignedDeviceId });
    }
  }
  if (trainerHit) conflicts.push({ type: 'TRAINER', id: trainerHit._id });
  if (employeeHit) {
    conflicts.push({
      type: employeeHit.isDeleted ? 'DELETED_EMPLOYEE' : 'EMPLOYEE',
      id: employeeHit._id,
      label: employeeHit.fullName || employeeHit.name || employeeHit.employeeId,
      isDeleted: Boolean(employeeHit.isDeleted),
    });
  }
  if (reservationHit && !excludeClientProfileId) {
    let resvAlive = true;
    if (reservationHit.targetId) {
      resvAlive = await isOwnerRecordAlive({
        subjectType: reservationHit.subjectType,
        targetId: reservationHit.targetId,
        session,
      });
    } else if (reservationHit.sessionId) {
      const migSession = await attachSession(
        mongoose.model('MigrationSession').findById(reservationHit.sessionId).select('status').lean()
      );
      resvAlive = Boolean(migSession && !['FAILED', 'CANCELLED', 'ROLLED_BACK', 'COMPLETED'].includes(migSession.status));
    }
    if (resvAlive) {
      conflicts.push({ type: `RESERVATION_${reservationHit.subjectType}`, id: reservationHit._id });
    }
  }

  return conflicts;
};

/**
 * Atomically claims a specific numeric ID in MongoDB IdentityReservation.
 * Guarantees database-level uniqueness across concurrent registrations, migrations, and staff allocations.
 */
const reserveSpecificMemberId = async ({
  tenantId = null,
  numericId,
  subjectType = 'CLIENT',
  sessionId = null,
  targetId = null,
  session = null,
}) => {
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const cleanId = String(numericId ?? '').trim();
  if (!isValidNumericMemberId(cleanId) || isReservedMemberId(cleanId)) {
    return { reserved: false, reasonCode: 'INVALID_OR_RESERVED_ID' };
  }

  // Clean up any stale/released/orphaned reservations or mappings before checking live collisions
  await reconcileStalePinOwnership({ tenantId: tenantObjId, candidateId: cleanId, session });

  // First check legacy/unreserved records
  const conflicts = await findTenantIdCollisions({ tenantId: tenantObjId, candidateId: cleanId, session });
  if (conflicts.length > 0) {
    return { reserved: false, reasonCode: 'ID_COLLISION', conflicts };
  }

  try {
    const doc = {
      tenantId: tenantObjId,
      numericId: cleanId,
      subjectType,
      status: targetId ? 'COMMITTED' : 'RESERVED',
      sessionId: sessionId || null,
      targetId: targetId || null,
    };
    if (session) {
      await IdentityReservation.create([doc], { session });
    } else {
      await IdentityReservation.create(doc);
    }
    return { reserved: true, numericId: cleanId };
  } catch (err) {
    if (err?.code === 11000) {
      return { reserved: false, reasonCode: 'ID_RESERVATION_CONFLICT' };
    }
    throw err;
  }
};

const commitIdentityReservation = async ({ tenantId = null, numericId, targetId = null, session = null }) => {
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const cleanId = String(numericId ?? '').trim();
  if (!cleanId) return null;
  const opts = session ? { session } : {};
  return IdentityReservation.updateOne(
    { tenantId: tenantObjId, numericId: cleanId },
    { $set: { status: 'COMMITTED', ...(targetId ? { targetId } : {}) } },
    opts
  );
};

const releaseIdentityReservation = async ({ tenantId = null, numericId, sessionId = null, session = null }) => {
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const cleanId = String(numericId ?? '').trim();
  if (!cleanId) return null;
  const filter = { tenantId: tenantObjId, numericId: cleanId, status: 'RESERVED' };
  if (sessionId) filter.sessionId = sessionId;
  const opts = session ? { session } : {};
  return IdentityReservation.deleteOne(filter, opts);
};

/**
 * Atomically allocates the next unique, hardware-compatible numeric Member ID for a tenant.
 * Safe for 100+ concurrent registrations and multi-instance distributed deployments.
 */
const allocateNextMemberId = async ({ tenantId = null, session = null } = {}) => {
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const tenantStr = tenantObjId ? String(tenantObjId) : null;
  const seqId = tenantStr ? `${tenantStr}:member_numeric` : 'member_numeric';

  // Fast path: check if the sequence already exists to avoid scanning collections on every registration
  const seqQuery = ClientSequence.findById(seqId).select('sequence');
  if (session) seqQuery.session(session);
  const existingSeq = await seqQuery.lean();

  if (!existingSeq) {
    const seedMin = await getMaxExistingNumericIdInTenant(tenantObjId, session);
    await ClientSequence.ensureSequenceFloor({
      seqId,
      tenantId: tenantObjId,
      sequenceKey: 'member_numeric',
      minSequence: seedMin,
      session,
    });
  }

  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = await ClientSequence.getNextMemberNumericId({
      session,
      tenantId: tenantObjId,
      seedMin: DEFAULT_MEMBER_ID_SEED,
    });

    if (isReservedMemberId(candidate)) {
      continue;
    }

    const conflicts = await findTenantIdCollisions({
      tenantId: tenantObjId,
      candidateId: candidate,
      session,
    });

    if (conflicts.length === 0) {
      const claim = await reserveSpecificMemberId({
        tenantId: tenantObjId,
        numericId: candidate,
        subjectType: 'CLIENT',
        session,
      });
      if (claim.reserved) {
        return candidate;
      }
    }
  }

  const err = new Error('Unable to allocate a unique Member ID after maximum retries. Please retry.');
  err.statusCode = 409;
  throw err;
};

/**
 * Validates an externally imported numeric Member ID against tenant and hardware rules
 * before allowing an authorized import operation.
 */
const validateImportedMemberId = async ({ tenantId, candidateId, session = null }) => {
  const clean = String(candidateId ?? '').trim();
  if (!isValidNumericMemberId(clean)) {
    return {
      valid: false,
      reasonCode: 'INVALID_FORMAT',
      reason: 'Imported Member ID must be a positive 1-9 digit integer without leading zeros.',
      conflicts: [],
    };
  }
  if (isReservedMemberId(clean)) {
    return {
      valid: false,
      reasonCode: 'RESERVED_ID',
      reason: `Member ID "${clean}" is reserved and cannot be assigned.`,
      conflicts: [],
    };
  }
  const conflicts = await findTenantIdCollisions({ tenantId, candidateId: clean, session });
  if (conflicts.length > 0) {
    return {
      valid: false,
      reasonCode: 'ID_COLLISION',
      reason: `Member ID "${clean}" conflicts with an existing ${conflicts[0].type} record in this gym.`,
      conflicts,
    };
  }
  return { valid: true, normalizedId: clean, reasonCode: null, reason: null, conflicts: [] };
};

/**
 * Advances the tenant's Member ID sequence after an authorized import or reconciliation
 * so future registrations never collide with imported/reconciled IDs.
 */
const advanceMemberIdSequence = async ({ tenantId, minSequence, session = null }) => {
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const tenantStr = tenantObjId ? String(tenantObjId) : null;
  const seqId = tenantStr ? `${tenantStr}:member_numeric` : 'member_numeric';
  const parsed = Number(minSequence);
  if (!Number.isSafeInteger(parsed) || parsed < DEFAULT_MEMBER_ID_SEED) {
    return null;
  }
  const safeMin = Math.min(parsed, MAX_HARDWARE_SAFE_PIN - 1);
  return ClientSequence.ensureSequenceFloor({
    seqId,
    tenantId: tenantObjId,
    sequenceKey: 'member_numeric',
    minSequence: safeMin,
    session,
  });
};

module.exports = {
  DEFAULT_MEMBER_ID_START: DEFAULT_MEMBER_ID_SEED + 1,
  DEFAULT_MEMBER_ID_SEED,
  MAX_HARDWARE_SAFE_PIN,
  NUMERIC_MEMBER_ID_RE,
  isValidNumericMemberId,
  isReservedMemberId,
  getMaxExistingNumericIdInTenant,
  findTenantIdCollisions,
  reconcileStalePinOwnership,
  allocateNextMemberId,
  reserveSpecificMemberId,
  commitIdentityReservation,
  releaseIdentityReservation,
  validateImportedMemberId,
  advanceMemberIdSequence,
};
