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
 * Computes the highest historically allocated numeric ID or biometric PIN within a tenant
 * across ClientProfile, BiometricUserMapping, BiometricEnrollment, TrainerProfile, Employee,
 * IdentityReservation (all statuses including RETIRED/RELEASED/QUARANTINED), and ClientSequence.
 * Used to safely initialize or advance the tenant sequence monotonically without reusing IDs.
 */
const getMaxExistingNumericIdInTenant = async (tenantId, session = null) => {
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const tenantStr = tenantObjId ? String(tenantObjId) : null;
  const scopeFilter = tenantObjId ? { tenantId: tenantObjId } : { tenantId: null };
  const seqId = tenantStr ? `${tenantStr}:member_numeric` : 'member_numeric';

  const ClientProfile = require('../models/ClientProfile');
  const BiometricUserMapping = require('../models/BiometricUserMapping');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const TrainerProfile = require('../models/TrainerProfile');
  const Employee = require('../models/Employee');

  const attachSession = (q) => (session ? q.session(session) : q);

  const [clients, mappings, enrollments, trainers, employees, reservations, seqDoc] = await Promise.all([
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
    attachSession(
      IdentityReservation.find({ ...scopeFilter, numericValue: { $gte: 1 } })
        .select('numericId numericValue')
        .sort({ numericValue: -1 })
        .limit(50)
        .lean()
    ),
    attachSession(ClientSequence.findById(seqId).select('sequence').lean()),
  ]);

  let maxNum = null;
  const reserved = getReservedMemberIds();

  const consider = (val) => {
    const clean = String(val || '').trim();
    if (!NUMERIC_MEMBER_ID_RE.test(clean)) return;
    // Do not let a high reserved test PIN (e.g. 9999) inflate the normal sequence
    if (reserved.has(clean)) return;
    const n = parseInt(clean, 10);
    if (!Number.isNaN(n) && n <= MAX_HARDWARE_SAFE_PIN && (maxNum === null || n > maxNum)) {
      maxNum = n;
    }
  };

  for (const c of clients) consider(c.clientId);
  for (const m of mappings) consider(m.biometricUserId);
  for (const e of enrollments) consider(e.biometricUserId);
  for (const t of trainers) consider(t.biometricUserId);
  for (const emp of employees) consider(emp.biometricUserId);
  for (const r of reservations) consider(r.numericId || r.numericValue);
  if (seqDoc && Number.isSafeInteger(seqDoc.sequence) && seqDoc.sequence > 0) {
    if (maxNum === null || seqDoc.sequence > maxNum) {
      maxNum = seqDoc.sequence;
    }
  }

  // If the tenant already has numeric IDs (e.g. 1861), continue from 1862.
  // Empty tenants default to seed 1000 so the first allocated ID is 1001.
  return maxNum !== null ? maxNum : DEFAULT_MEMBER_ID_SEED;
};

/**
 * Checks whether any biometric device DELETE_USER command for `targetPin` is still
 * pending, sent, or failed (evaluating the latest command per device so a retried
 * command that later succeeded clears an earlier failure).
 */
const getBlockingBiometricDeleteCommands = async ({ tenantId, targetPin, session = null }) => {
  const cleanId = String(targetPin ?? '').trim();
  if (!cleanId) return { blocked: false, reason: '', latestByDevice: [] };
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const scopeFilter = tenantObjId ? { tenantId: tenantObjId } : { tenantId: null };
  const BiometricDeviceCommand = mongoose.models.BiometricDeviceCommand || require('../models/BiometricDeviceCommand');
  const q = BiometricDeviceCommand.find({
    ...scopeFilter,
    targetPin: cleanId,
    accessControlAction: 'DELETE_USER',
  })
    .select('deviceId status commandId error createdAt completedAt')
    .sort({ createdAt: -1 });
  if (session) q.session(session);
  const cmds = await q.lean();
  if (!cmds.length) return { blocked: false, reason: '', latestByDevice: [] };

  const seenDevices = new Set();
  const latestByDevice = [];
  for (const c of cmds) {
    const devKey = c.deviceId ? String(c.deviceId) : String(c._id);
    if (seenDevices.has(devKey)) continue;
    seenDevices.add(devKey);
    latestByDevice.push(c);
  }

  const blockingRaw = latestByDevice.filter((c) => ['PENDING', 'SENT', 'FAILED'].includes(c.status));
  if (blockingRaw.length > 0) {
    // Ignore orphaned DELETE_USER commands whose target BiometricDevice no longer exists
    const deviceIds = [...new Set(blockingRaw.map((c) => c.deviceId).filter(Boolean).map((id) => String(id)))];
    let liveDeviceIdSet = new Set();
    if (deviceIds.length > 0) {
      const BiometricDevice = mongoose.models.BiometricDevice || require('../models/BiometricDevice');
      const dq = BiometricDevice.find({
        _id: { $in: deviceIds },
        isDeleted: { $ne: true },
        status: { $nin: ['DELETED', 'REPLACED', 'DISABLED'] },
      }).select('_id');
      if (session) dq.session(session);
      const liveDevices = await dq.lean();
      liveDeviceIdSet = new Set(liveDevices.map((d) => String(d._id)));
    }
    const blocking = blockingRaw.filter((c) => !c.deviceId || liveDeviceIdSet.has(String(c.deviceId)));
    if (blocking.length > 0) {
      const hasFailed = blocking.some((c) => c.status === 'FAILED');
      return {
        blocked: true,
        reason: hasFailed
          ? 'Biometric device user deletion failed and has not been verified.'
          : 'Biometric device user deletion command is still pending acknowledgement.',
        latestByDevice,
      };
    }
  }
  return { blocked: false, reason: '', latestByDevice };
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
    // Never delete RELEASED or RETIRED historical allocation records
    if (resv.status === 'RELEASED' || resv.status === 'RETIRED') {
      continue;
    }
    // Safely retire obsolete QUARANTINED reservations when no active DELETE_USER command
    // or live profile/staff owner remains.
    if (resv.status === 'QUARANTINED') {
      const bioCheck = await getBlockingBiometricDeleteCommands({
        tenantId: tenantObjId,
        targetPin: cleanId,
        session,
      });
      if (!bioCheck.blocked) {
        const [liveClient, liveEmp, liveTrainer] = await Promise.all([
          attach(mongoose.model('ClientProfile').exists({ ...scopeFilter, $or: [{ clientId: cleanId }, { biometricUserId: cleanId }], isDeleted: { $ne: true } })),
          attach(mongoose.model('Employee').exists({ ...scopeFilter, biometricUserId: cleanId, isDeleted: { $ne: true }, status: { $ne: 'DELETED' } })),
          attach(mongoose.model('TrainerProfile').exists({ ...scopeFilter, biometricUserId: cleanId })),
        ]);
        if (!liveClient && !liveEmp && !liveTrainer) {
          const upd = await IdentityReservation.updateOne(
            { _id: resv._id, status: 'QUARANTINED' },
            { $set: { status: 'RETIRED', targetId: null, sessionId: null, quarantineReason: '', quarantinedAt: null } },
            opts
          );
          releasedReservations += upd.modifiedCount || 0;
        }
      }
      continue;
    }
    let stale = false;
    if (resv.targetId) {
      stale = !(await isOwnerRecordAlive({
        subjectType: resv.subjectType,
        targetId: resv.targetId,
        session,
      }));
    } else if (resv.sessionId && !resv.targetId) {
      const migSession = await attach(
        mongoose.model('MigrationSession').findById(resv.sessionId).select('status').lean()
      );
      if (!migSession || ['FAILED', 'CANCELLED', 'ROLLED_BACK', 'COMPLETED'].includes(migSession.status)) {
        stale = true;
      }
    }
    if (stale) {
      const upd = await IdentityReservation.updateOne(
        { _id: resv._id },
        { $set: { status: 'RETIRED', targetId: null, sessionId: null } },
        opts
      );
      releasedReservations += upd.modifiedCount || 0;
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
        status: { $in: ['RESERVED', 'COMMITTED', 'QUARANTINED'] },
      })
        .select('_id subjectType status targetId sessionId quarantineReason')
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
    if (reservationHit.status === 'QUARANTINED') {
      conflicts.push({
        type: 'QUARANTINED_BIOMETRIC_ID',
        id: reservationHit._id,
        reason: reservationHit.quarantineReason || 'Biometric cleanup incomplete',
      });
    } else {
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
    const parsedNum = parseInt(cleanId, 10);
    const nextStatus = targetId ? 'COMMITTED' : 'RESERVED';
    // Atomically reclaim an existing RETIRED/RELEASED reservation doc for verified
    // original-ID re-import, or insert a new reservation. Never overwrites RESERVED,
    // COMMITTED, or QUARANTINED reservations.
    const existingResvQuery = IdentityReservation.findOne({ tenantId: tenantObjId, numericId: cleanId }).select('_id status');
    if (session) existingResvQuery.session(session);
    const existingResv = await existingResvQuery.lean();
    if (existingResv) {
      if (existingResv.status === 'RETIRED' || existingResv.status === 'RELEASED') {
        const updated = await IdentityReservation.findOneAndUpdate(
          { _id: existingResv._id, status: { $in: ['RETIRED', 'RELEASED'] } },
          {
            $set: {
              numericValue: parsedNum,
              subjectType,
              status: nextStatus,
              sessionId: sessionId || null,
              targetId: targetId || null,
              quarantineReason: '',
              quarantinedAt: null,
            },
          },
          { returnDocument: 'after', ...(session ? { session } : {}) }
        );
        if (updated) return { reserved: true, numericId: cleanId, reclaimed: true };
      }
      return { reserved: false, reasonCode: 'ID_RESERVATION_CONFLICT' };
    }
    const doc = {
      tenantId: tenantObjId,
      numericId: cleanId,
      numericValue: parsedNum,
      subjectType,
      status: nextStatus,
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
  const parsedNum = isValidNumericMemberId(cleanId) ? parseInt(cleanId, 10) : null;
  const opts = session ? { session } : {};
  return IdentityReservation.updateOne(
    { tenantId: tenantObjId, numericId: cleanId },
    {
      $set: {
        status: 'COMMITTED',
        quarantineReason: '',
        quarantinedAt: null,
        ...(parsedNum !== null ? { numericValue: parsedNum } : {}),
        ...(targetId ? { targetId } : {}),
      },
    },
    opts
  );
};

const releaseIdentityReservation = async ({
  tenantId = null,
  numericId,
  sessionId = null,
  targetId = null,
  session = null,
}) => {
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const cleanId = String(numericId ?? '').trim();
  if (!cleanId) return null;
  const filter = { tenantId: tenantObjId, numericId: cleanId };
  if (sessionId) filter.sessionId = sessionId;
  if (targetId) {
    filter.$or = [{ targetId }, { targetId: null }];
    filter.status = { $in: ['RESERVED', 'COMMITTED'] };
  } else {
    filter.status = 'RESERVED';
  }
  const opts = session ? { session } : {};

  // Never mark allocated IDs as RELEASED for reuse. Permanently retire them so
  // failed registrations or rollbacks never cause previously allocated IDs to be recycled.
  if (isValidNumericMemberId(cleanId)) {
    const parsedNum = parseInt(cleanId, 10);
    return IdentityReservation.updateOne(
      filter,
      {
        $set: {
          status: 'RETIRED',
          numericValue: parsedNum,
          targetId: null,
          sessionId: null,
          quarantineReason: '',
          quarantinedAt: null,
        },
      },
      opts
    );
  }
  return null;
};

/**
 * Safely quarantines a numeric ID when biometric cleanup is incomplete (offline device,
 * failed delete command, or unverified hardware deletion). Quarantined IDs are never
 * reassigned to another member until cleanup is verified.
 */
const quarantineMemberId = async ({ tenantId = null, numericId, reason = '', session = null }) => {
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const cleanId = String(numericId ?? '').trim();
  if (!isValidNumericMemberId(cleanId)) return { quarantined: false };
  const parsedNum = parseInt(cleanId, 10);
  const opts = { upsert: true, returnDocument: 'after', ...(session ? { session } : {}) };
  await IdentityReservation.findOneAndUpdate(
    { tenantId: tenantObjId, numericId: cleanId },
    {
      $set: {
        tenantId: tenantObjId,
        numericId: cleanId,
        numericValue: parsedNum,
        subjectType: 'CLIENT',
        status: 'QUARANTINED',
        targetId: null,
        sessionId: null,
        quarantineReason: String(reason || 'Biometric cleanup incomplete').trim(),
        quarantinedAt: new Date(),
      },
    },
    opts
  );
  return { quarantined: true, numericId: cleanId };
};

/**
 * Permanently retires a deleted member's numeric ID so it is NEVER reused.
 * - If biometric DELETE_USER command is pending, sent, or failed on any device
 *   and `quarantineOnBlocked` is true, marks the ID QUARANTINED until cleanup succeeds.
 * - Otherwise marks the ID RETIRED so the historical allocation record is preserved
 *   and the monotonic sequence never reuses it.
 */
const releaseMemberIdForReuse = async ({ tenantId = null, numericId, quarantineOnBlocked = true, session = null }) => {
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const cleanId = String(numericId ?? '').trim();
  if (!isValidNumericMemberId(cleanId) || isReservedMemberId(cleanId)) {
    return { released: false, retired: false, quarantined: false, reasonCode: 'INVALID_OR_RESERVED_ID' };
  }

  const bioCheck = await getBlockingBiometricDeleteCommands({ tenantId: tenantObjId, targetPin: cleanId, session });
  if (bioCheck.blocked) {
    if (quarantineOnBlocked) {
      await quarantineMemberId({ tenantId: tenantObjId, numericId: cleanId, reason: bioCheck.reason, session });
    }
    return { released: false, retired: false, quarantined: quarantineOnBlocked, reasonCode: 'BIOMETRIC_CLEANUP_PENDING', reason: bioCheck.reason };
  }

  const conflicts = await findTenantIdCollisions({ tenantId: tenantObjId, candidateId: cleanId, session });
  const liveConflicts = conflicts.filter((c) => !String(c.type || '').startsWith('RESERVATION_') && c.type !== 'QUARANTINED_BIOMETRIC_ID');
  if (liveConflicts.length > 0) {
    return { released: false, retired: false, quarantined: false, reasonCode: 'STILL_IN_USE', conflicts: liveConflicts };
  }

  const parsedNum = parseInt(cleanId, 10);
  const opts = { upsert: true, returnDocument: 'after', ...(session ? { session } : {}) };
  await IdentityReservation.findOneAndUpdate(
    { tenantId: tenantObjId, numericId: cleanId },
    {
      $set: {
        tenantId: tenantObjId,
        numericId: cleanId,
        numericValue: parsedNum,
        subjectType: 'CLIENT',
        status: 'RETIRED',
        targetId: null,
        sessionId: null,
        quarantineReason: '',
        quarantinedAt: null,
      },
    },
    opts
  );
  return { released: false, retired: true, quarantined: false, reasonCode: 'RETIRED_PERMANENTLY', numericId: cleanId };
};

/**
 * Called after a biometric device acknowledges a DELETE_USER command.
 * If the PIN was quarantined after permanent deletion and no blocking DELETE_USER
 * commands or live owners remain, transitions it to RETIRED (never reused).
 */
const releaseQuarantinedIdIfClean = async ({ tenantId = null, numericId, session = null }) => {
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const cleanId = String(numericId ?? '').trim();
  if (!isValidNumericMemberId(cleanId)) return { released: false, retired: false };
  const q = IdentityReservation.findOne({
    tenantId: tenantObjId,
    numericId: cleanId,
    status: 'QUARANTINED',
  }).select('_id');
  if (session) q.session(session);
  const quarantinedDoc = await q.lean();
  if (!quarantinedDoc) return { released: false, retired: false };

  return releaseMemberIdForReuse({
    tenantId: tenantObjId,
    numericId: cleanId,
    quarantineOnBlocked: false,
    session,
  });
};

/**
 * Atomically allocates the next strictly monotonic sequential numeric Member ID for a tenant.
 *
 * Business guarantees:
 * - NEVER fills gaps or reuses deleted, failed, retired, or released IDs.
 * - Uses an atomic MongoDB ClientSequence $inc counter per tenant.
 * - Safely initializes/advances the counter from the highest historically allocated ID
 *   across profiles, staff, biometric records, historical reservations, and existing sequence.
 * - Safe for simultaneous registrations, bulk imports, restarts, and multi-instance deployments.
 */
const allocateNextMemberId = async ({ tenantId = null, session = null } = {}) => {
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const tenantStr = tenantObjId ? String(tenantObjId) : null;
  const seqId = tenantStr ? `${tenantStr}:member_numeric` : 'member_numeric';
  const incOpts = { returnDocument: 'after', ...(session ? { session } : {}) };

  // Fast path: atomically increment existing counter in a single MongoDB round trip
  let firstCandidate = null;
  const fastDoc = await ClientSequence.findOneAndUpdate(
    { _id: seqId },
    { $inc: { sequence: 1 } },
    incOpts
  );

  if (fastDoc) {
    firstCandidate = String(fastDoc.sequence);
  } else {
    // First-time tenant initialization: seed from highest historically allocated ID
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
    const candidate =
      attempt === 0 && firstCandidate !== null
        ? firstCandidate
        : String(
            (
              await ClientSequence.findOneAndUpdate(
                { _id: seqId },
                { $inc: { sequence: 1 } },
                incOpts
              )
            ).sequence
          );

    if (isReservedMemberId(candidate)) {
      continue;
    }

    // Run biometric delete check and collision check in parallel (single wave)
    const [bioCheck, conflicts] = await Promise.all([
      getBlockingBiometricDeleteCommands({ tenantId: tenantObjId, targetPin: candidate, session }),
      findTenantIdCollisions({ tenantId: tenantObjId, candidateId: candidate, session }),
    ]);

    if (bioCheck.blocked) {
      await quarantineMemberId({ tenantId: tenantObjId, numericId: candidate, reason: bioCheck.reason, session });
      continue;
    }

    if (conflicts.length === 0) {
      // Directly claim via unique index { tenantId: 1, numericId: 1 } (avoids duplicate collision checks)
      try {
        const parsedNum = parseInt(candidate, 10);
        const doc = {
          tenantId: tenantObjId,
          numericId: candidate,
          numericValue: parsedNum,
          subjectType: 'CLIENT',
          status: 'RESERVED',
          sessionId: null,
          targetId: null,
        };
        if (session) {
          await IdentityReservation.create([doc], { session });
        } else {
          await IdentityReservation.create(doc);
        }
        return candidate;
      } catch (err) {
        if (err?.code === 11000) {
          continue;
        }
        throw err;
      }
    } else {
      // Only run stale PIN ownership cleanup on the rare collision path (zero fast-path overhead)
      await reconcileStalePinOwnership({ tenantId: tenantObjId, candidateId: candidate, session }).catch(() => {});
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
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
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

/**
 * Safe, idempotent monotonic reconciliation for a tenant's Member ID sequence and IdentityReservation records.
 * - Never renumbers existing members, fills historical gaps, or deletes historical records.
 * - Never decreases ClientSequence.sequence.
 * - Transitions stale RESERVED or legacy RELEASED reservations whose owners no longer exist to RETIRED
 *   (or QUARANTINED if biometric DELETE_USER cleanup is still pending/failed).
 * - Advances ClientSequence monotonically to accommodate the highest historically allocated numeric ID.
 */
const reconcileTenantIdPool = async ({ tenantId, dryRun = false, session = null } = {}) => {
  const tenantObjId = normalizeTenantObjectId(tenantId);
  const tenantStr = tenantObjId ? String(tenantObjId) : null;
  const scopeFilter = tenantObjId ? { tenantId: tenantObjId } : { tenantId: null };
  const seqId = tenantStr ? `${tenantStr}:member_numeric` : 'member_numeric';
  const attach = (q) => (session ? q.session(session) : q);
  const opts = session ? { session } : {};

  const ClientProfile = require('../models/ClientProfile');
  const BiometricUserMapping = require('../models/BiometricUserMapping');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
  const TrainerProfile = require('../models/TrainerProfile');
  const Employee = require('../models/Employee');

  const [clients, mappings, enrollments, trainers, employees, reservations, deleteCmds, seqDoc] = await Promise.all([
    attach(ClientProfile.find({ ...scopeFilter, clientId: { $regex: '^[1-9]\\d{0,8}$' } }).select('_id clientId isDeleted').lean()),
    attach(BiometricUserMapping.find({ ...scopeFilter, biometricUserId: { $regex: '^[1-9]\\d{0,8}$' }, status: 'ACTIVE' }).select('_id biometricUserId clientProfileId employeeId subjectType').lean()),
    attach(BiometricEnrollment.find({ ...scopeFilter, biometricUserId: { $regex: '^[1-9]\\d{0,8}$' }, status: { $nin: ['REJECTED', 'REVOKED', 'FAILED'] } }).select('_id biometricUserId clientProfileId employeeId subjectType').lean()),
    attach(TrainerProfile.find({ ...scopeFilter, biometricUserId: { $regex: '^[1-9]\\d{0,8}$' } }).select('_id biometricUserId').lean()),
    attach(Employee.find({ ...scopeFilter, biometricUserId: { $regex: '^[1-9]\\d{0,8}$' }, status: { $ne: 'DELETED' } }).select('_id biometricUserId').lean()),
    attach(IdentityReservation.find(scopeFilter).lean()),
    attach(BiometricDeviceCommand.find({ ...scopeFilter, accessControlAction: 'DELETE_USER', targetPin: { $regex: '^[1-9]\\d{0,8}$' } }).select('deviceId targetPin status createdAt').sort({ createdAt: -1 }).lean()),
    attach(ClientSequence.findById(seqId).lean()),
  ]);

  const reserved = getReservedMemberIds();
  const occupiedNums = new Set();
  const historicalNums = new Set();
  const aliveClientIds = new Set(clients.map((c) => String(c._id)));
  const aliveTrainerIds = new Set(trainers.map((t) => String(t._id)));
  const aliveEmployeeIds = new Set(employees.map((e) => String(e._id)));

  const markOccupied = (val) => {
    const clean = String(val || '').trim();
    if (!NUMERIC_MEMBER_ID_RE.test(clean) || reserved.has(clean)) return;
    const n = parseInt(clean, 10);
    if (Number.isSafeInteger(n) && n >= 1 && n <= MAX_HARDWARE_SAFE_PIN) {
      occupiedNums.add(n);
      historicalNums.add(n);
    }
  };

  for (const c of clients) markOccupied(c.clientId);
  for (const t of trainers) markOccupied(t.biometricUserId);
  for (const e of employees) markOccupied(e.biometricUserId);
  for (const m of mappings) {
    const alive =
      (m.clientProfileId && aliveClientIds.has(String(m.clientProfileId))) ||
      (m.employeeId && aliveEmployeeIds.has(String(m.employeeId)));
    if (alive) markOccupied(m.biometricUserId);
  }
  for (const enr of enrollments) {
    const alive =
      (enr.clientProfileId && aliveClientIds.has(String(enr.clientProfileId))) ||
      (enr.employeeId && aliveEmployeeIds.has(String(enr.employeeId)));
    if (alive) markOccupied(enr.biometricUserId);
  }

  // Evaluate latest DELETE_USER command per (deviceId, targetPin)
  const latestDeleteByDevPin = new Map();
  for (const cmd of deleteCmds) {
    const key = `${cmd.deviceId ? String(cmd.deviceId) : 'none'}:${String(cmd.targetPin).trim()}`;
    if (!latestDeleteByDevPin.has(key)) latestDeleteByDevPin.set(key, cmd);
  }
  const blockedBioPins = new Set();
  for (const cmd of latestDeleteByDevPin.values()) {
    if (['PENDING', 'SENT', 'FAILED'].includes(cmd.status)) {
      const n = parseInt(String(cmd.targetPin).trim(), 10);
      if (Number.isSafeInteger(n) && n >= 1 && !reserved.has(String(n))) blockedBioPins.add(n);
    }
  }

  let staleReservationsRetired = 0;
  let quarantinedCount = 0;

  for (const resv of reservations) {
    const clean = String(resv.numericId || '').trim();
    const num = NUMERIC_MEMBER_ID_RE.test(clean) && !reserved.has(clean) ? parseInt(clean, 10) : null;
    if (num !== null) {
      historicalNums.add(num);
    }

    if (resv.status === 'QUARANTINED') {
      if (num !== null && !blockedBioPins.has(num) && !occupiedNums.has(num)) {
        if (!dryRun) {
          await IdentityReservation.updateOne(
            { _id: resv._id },
            { $set: { status: 'RETIRED', numericValue: num, quarantineReason: '', quarantinedAt: null } },
            opts
          );
        }
        staleReservationsRetired += 1;
      } else if (num !== null) {
        quarantinedCount += 1;
      }
      continue;
    }

    if (resv.status === 'RETIRED') {
      continue;
    }

    if (resv.status === 'RELEASED') {
      if (num !== null && occupiedNums.has(num)) {
        if (!dryRun) {
          await IdentityReservation.updateOne({ _id: resv._id }, { $set: { status: 'COMMITTED', numericValue: num } }, opts);
        }
      } else if (num !== null && blockedBioPins.has(num)) {
        if (!dryRun) {
          await IdentityReservation.updateOne(
            { _id: resv._id },
            { $set: { status: 'QUARANTINED', numericValue: num, quarantineReason: 'Pending/failed biometric deletion', quarantinedAt: new Date() } },
            opts
          );
        }
        quarantinedCount += 1;
      } else if (num !== null) {
        if (!dryRun) {
          await IdentityReservation.updateOne(
            { _id: resv._id },
            { $set: { status: 'RETIRED', numericValue: num, targetId: null, sessionId: null, quarantineReason: '', quarantinedAt: null } },
            opts
          );
        }
        staleReservationsRetired += 1;
      }
      continue;
    }

    // RESERVED or COMMITTED
    let alive = false;
    if (resv.targetId) {
      const tStr = String(resv.targetId);
      alive = aliveClientIds.has(tStr) || aliveTrainerIds.has(tStr) || aliveEmployeeIds.has(tStr);
    } else if (resv.sessionId) {
      const migSession = await attach(mongoose.model('MigrationSession').findById(resv.sessionId).select('status').lean());
      alive = Boolean(migSession && !['FAILED', 'CANCELLED', 'ROLLED_BACK', 'COMPLETED'].includes(migSession.status));
    }

    if (!alive && num !== null && !occupiedNums.has(num)) {
      if (blockedBioPins.has(num)) {
        if (!dryRun) {
          await IdentityReservation.updateOne(
            { _id: resv._id },
            { $set: { status: 'QUARANTINED', numericValue: num, targetId: null, sessionId: null, quarantineReason: 'Pending/failed biometric deletion', quarantinedAt: new Date() } },
            opts
          );
        }
        quarantinedCount += 1;
      } else {
        if (!dryRun) {
          await IdentityReservation.updateOne(
            { _id: resv._id },
            { $set: { status: 'RETIRED', numericValue: num, targetId: null, sessionId: null, quarantineReason: '', quarantinedAt: null } },
            opts
          );
        }
        staleReservationsRetired += 1;
      }
    }
  }

  // Quarantine any blocked biometric PINs not occupied by live members/staff
  for (const n of blockedBioPins) {
    historicalNums.add(n);
    if (!occupiedNums.has(n)) {
      const existingQuarantine = reservations.some((r) => String(r.numericId) === String(n) && r.status === 'QUARANTINED');
      if (!existingQuarantine) {
        if (!dryRun) {
          await quarantineMemberId({ tenantId: tenantObjId, numericId: String(n), reason: 'Pending/failed biometric deletion', session });
        }
        quarantinedCount += 1;
      }
    }
  }

  // Strictly monotonic ceiling: never decrease ClientSequence.sequence
  const maxHistoricalNum = historicalNums.size > 0 ? Math.max(...historicalNums) : null;
  const currentSeq = seqDoc?.sequence ?? null;
  const targetSeq = Math.max(
    currentSeq ?? 0,
    maxHistoricalNum !== null ? maxHistoricalNum : DEFAULT_MEMBER_ID_SEED
  );

  let sequenceUpdated = false;
  if (currentSeq === null || targetSeq > currentSeq) {
    sequenceUpdated = true;
    if (!dryRun) {
      await ClientSequence.ensureSequenceFloor({
        seqId,
        tenantId: tenantObjId,
        sequenceKey: 'member_numeric',
        minSequence: targetSeq,
        session,
      });
    }
  }

  return {
    tenantId: tenantStr,
    dryRun,
    previousSequence: currentSeq,
    reconciledSequence: targetSeq,
    sequenceUpdated,
    staleReservationsReleased: staleReservationsRetired,
    staleReservationsRetired,
    quarantinedCount,
    newlyReleasedGapsCount: 0,
    availableReleasedIds: [],
    nextAllocatedId: String(targetSeq + 1),
  };
};

module.exports = {
  DEFAULT_MEMBER_ID_START: DEFAULT_MEMBER_ID_SEED + 1,
  DEFAULT_MEMBER_ID_SEED,
  MAX_HARDWARE_SAFE_PIN,
  NUMERIC_MEMBER_ID_RE,
  isValidNumericMemberId,
  isReservedMemberId,
  getMaxExistingNumericIdInTenant,
  getBlockingBiometricDeleteCommands,
  findTenantIdCollisions,
  reconcileStalePinOwnership,
  allocateNextMemberId,
  reserveSpecificMemberId,
  commitIdentityReservation,
  releaseIdentityReservation,
  releaseMemberIdForReuse,
  quarantineMemberId,
  releaseQuarantinedIdIfClean,
  reconcileTenantIdPool,
  validateImportedMemberId,
  advanceMemberIdSequence,
};
