const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const ClientProfile = require('../models/ClientProfile');
const ClientSequence = require('../models/ClientSequence');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const TrainerProfile = require('../models/TrainerProfile');
const Employee = require('../models/Employee');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const {
  isValidNumericMemberId,
  isReservedMemberId,
  advanceMemberIdSequence,
  getMaxExistingNumericIdInTenant,
  reconcileTenantIdPool,
} = require('./memberIdService');

/**
 * Idempotent Unified Member ID & Biometric User ID Reconciliation Service.
 *
 * Safely reconciles existing tenants where ClientProfile.clientId (e.g. MM000001)
 * differs from BiometricEnrollment / BiometricUserMapping biometricUserId (e.g. 3021).
 *
 * Safety Guarantees:
 * - Dry-run mode by default (apply: false)
 * - Never deletes biometric users, templates, mappings, or attendance records
 * - Never modifies physical biometric device PINs (promotes existing unambiguous PIN -> canonical clientId,
 *   retaining the previous clientId in legacyMemberId)
 * - Detects duplicate PINs, conflicting mappings, and orphaned mappings
 * - Writes full JSON backup before apply and supports full rollback
 */

const normalizeId = (v) => (v ? String(v) : '');

const buildTenantScope = (tenantId) =>
  tenantId ? { tenantId: new mongoose.Types.ObjectId(String(tenantId)) } : {};

const analyzeTenantReconciliation = async ({ tenantId = null } = {}) => {
  const scope = buildTenantScope(tenantId);

  const [clients, enrollments, mappings, trainers, employees] = await Promise.all([
    ClientProfile.find(scope).lean(),
    BiometricEnrollment.find(scope).lean(),
    BiometricUserMapping.find(scope).lean(),
    TrainerProfile.find(scope).select('_id userId biometricUserId assignedDeviceId').lean(),
    Employee.find(scope).select('_id employeeId name biometricUserId assignedDeviceId').lean(),
  ]);

  const clientById = new Map(clients.map((c) => [normalizeId(c._id), c]));
  const trainerById = new Map(trainers.map((t) => [normalizeId(t._id), t]));
  const employeeById = new Map(employees.map((e) => [normalizeId(e._id), e]));

  // Index existing numeric clientIds, trainer PINs, and employee PINs to detect collisions
  const existingNumericClientIds = new Map();
  for (const c of clients) {
    const cid = String(c.clientId || '').trim();
    if (isValidNumericMemberId(cid)) {
      if (!existingNumericClientIds.has(cid)) existingNumericClientIds.set(cid, []);
      existingNumericClientIds.get(cid).push(normalizeId(c._id));
    }
  }

  const staffPinOwners = new Map();
  for (const t of trainers) {
    const pin = String(t.biometricUserId || '').trim();
    if (pin) {
      if (!staffPinOwners.has(pin)) staffPinOwners.set(pin, []);
      staffPinOwners.get(pin).push({ type: 'TRAINER', id: normalizeId(t._id) });
    }
  }
  for (const e of employees) {
    const pin = String(e.biometricUserId || '').trim();
    if (pin) {
      if (!staffPinOwners.has(pin)) staffPinOwners.set(pin, []);
      staffPinOwners.get(pin).push({ type: 'EMPLOYEE', id: normalizeId(e._id), employeeId: e.employeeId });
    }
  }

  // Detect duplicate biometricUserIds on the same device or across different clients in the same tenant
  const devicePinMap = new Map(); // `${deviceId}:${pin}` -> mappings[]
  const pinToClientsMap = new Map(); // pin -> Set<clientProfileId>
  const orphanedMappings = [];

  for (const m of mappings) {
    const pin = String(m.biometricUserId || '').trim();
    const devKey = `${normalizeId(m.deviceId)}:${pin}`;
    if (!devicePinMap.has(devKey)) devicePinMap.set(devKey, []);
    devicePinMap.get(devKey).push(m);

    if (m.subjectType === 'CLIENT') {
      const cId = normalizeId(m.clientProfileId);
      if (!cId || !clientById.has(cId)) {
        orphanedMappings.push({
          mappingId: normalizeId(m._id),
          deviceId: normalizeId(m.deviceId),
          biometricUserId: pin,
          subjectType: m.subjectType,
          missingRefId: cId || null,
        });
      } else if (pin) {
        if (!pinToClientsMap.has(pin)) pinToClientsMap.set(pin, new Set());
        pinToClientsMap.get(pin).add(cId);
      }
    } else if (m.subjectType === 'TRAINER') {
      const tId = normalizeId(m.trainerProfileId);
      if (!tId || !trainerById.has(tId)) {
        orphanedMappings.push({
          mappingId: normalizeId(m._id),
          deviceId: normalizeId(m.deviceId),
          biometricUserId: pin,
          subjectType: m.subjectType,
          missingRefId: tId || null,
        });
      }
    } else if (m.subjectType === 'EMPLOYEE') {
      const eId = normalizeId(m.employeeId);
      if (!eId || !employeeById.has(eId)) {
        orphanedMappings.push({
          mappingId: normalizeId(m._id),
          deviceId: normalizeId(m.deviceId),
          biometricUserId: pin,
          subjectType: m.subjectType,
          missingRefId: eId || null,
        });
      }
    }
  }

  const duplicateDevicePins = [];
  for (const [key, list] of devicePinMap.entries()) {
    if (list.length > 1) {
      duplicateDevicePins.push({
        key,
        count: list.length,
        mappingIds: list.map((x) => normalizeId(x._id)),
      });
    }
  }

  // Group enrollments & mappings per client
  const enrollmentsByClient = new Map();
  for (const enr of enrollments) {
    if (enr.subjectType !== 'CLIENT' || !enr.clientProfileId) continue;
    if (['REJECTED', 'REVOKED', 'FAILED'].includes(enr.status)) continue;
    const cId = normalizeId(enr.clientProfileId);
    if (!enrollmentsByClient.has(cId)) enrollmentsByClient.set(cId, []);
    enrollmentsByClient.get(cId).push(enr);
  }

  const mappingsByClient = new Map();
  for (const m of mappings) {
    if (m.subjectType !== 'CLIENT' || !m.clientProfileId) continue;
    if (m.status !== 'ACTIVE') continue;
    const cId = normalizeId(m.clientProfileId);
    if (!mappingsByClient.has(cId)) mappingsByClient.set(cId, []);
    mappingsByClient.get(cId).push(m);
  }

  const actions = [];
  const summary = {
    tenantId: tenantId ? String(tenantId) : 'ALL',
    totalClients: clients.length,
    alreadyUnified: 0,
    safePinPromotions: 0,
    legacyRetainedNoBiometric: 0,
    conflictsFlagged: 0,
    orphanedMappings: orphanedMappings.length,
    duplicateDevicePins: duplicateDevicePins.length,
  };

  const claimedPromotedPins = new Set();

  for (const client of clients) {
    const cId = normalizeId(client._id);
    const currentClientId = String(client.clientId || '').trim();
    const clientEnrollments = enrollmentsByClient.get(cId) || [];
    const clientMappings = mappingsByClient.get(cId) || [];

    const distinctPins = Array.from(
      new Set(
        [
          ...clientEnrollments.map((e) => String(e.biometricUserId || '').trim()),
          ...clientMappings.map((m) => String(m.biometricUserId || '').trim()),
        ].filter(Boolean)
      )
    );

    const isNumericClientId = isValidNumericMemberId(currentClientId);

    // Case 1: Already unified
    if (isNumericClientId && (distinctPins.length === 0 || (distinctPins.length === 1 && distinctPins[0] === currentClientId))) {
      summary.alreadyUnified += 1;
      continue;
    }

    // Case 2: Multiple different PINs across devices or numeric clientId != PIN
    if (distinctPins.length > 1 || (isNumericClientId && distinctPins.length === 1 && distinctPins[0] !== currentClientId)) {
      summary.conflictsFlagged += 1;
      actions.push({
        clientProfileId: cId,
        name: client.name || '',
        currentClientId,
        pins: distinctPins,
        action: 'FLAG_CONFLICT',
        reason:
          distinctPins.length > 1
            ? `Member has multiple distinct biometric PINs (${distinctPins.join(', ')}) across devices.`
            : `Numeric Member ID (${currentClientId}) differs from existing biometric PIN (${distinctPins[0]}).`,
      });
      continue;
    }

    // Case 3: Legacy non-numeric clientId with NO biometric PIN yet
    if (!isNumericClientId && distinctPins.length === 0) {
      summary.legacyRetainedNoBiometric += 1;
      actions.push({
        clientProfileId: cId,
        name: client.name || '',
        currentClientId,
        pins: [],
        action: 'RETAIN_LEGACY',
        reason: 'Legacy Member ID with no active biometric PIN; retained to preserve existing references.',
      });
      continue;
    }

    // Case 4: Legacy non-numeric clientId with exactly 1 biometric PIN -> check if safe to promote
    const candidatePin = distinctPins[0];
    const validPin = isValidNumericMemberId(candidatePin) && !isReservedMemberId(candidatePin);
    const sharedWithOtherClients = (pinToClientsMap.get(candidatePin)?.size || 0) > 1;
    const collidesWithNumericClient = (existingNumericClientIds.get(candidatePin) || []).some((id) => id !== cId);
    const collidesWithStaff = (staffPinOwners.get(candidatePin) || []).length > 0;
    const alreadyClaimedInBatch = claimedPromotedPins.has(candidatePin);

    if (!validPin || sharedWithOtherClients || collidesWithNumericClient || collidesWithStaff || alreadyClaimedInBatch) {
      summary.conflictsFlagged += 1;
      actions.push({
        clientProfileId: cId,
        name: client.name || '',
        currentClientId,
        pins: [candidatePin],
        action: 'FLAG_CONFLICT',
        reason: !validPin
          ? `Biometric PIN "${candidatePin}" is not a valid canonical numeric ID.`
          : sharedWithOtherClients
            ? `Biometric PIN "${candidatePin}" is shared across multiple members.`
            : collidesWithStaff
              ? `Biometric PIN "${candidatePin}" collides with a staff member's biometric PIN.`
              : `Biometric PIN "${candidatePin}" collides with another member's ID.`,
      });
      continue;
    }

    claimedPromotedPins.add(candidatePin);
    summary.safePinPromotions += 1;
    actions.push({
      clientProfileId: cId,
      name: client.name || '',
      currentClientId,
      targetClientId: candidatePin,
      legacyMemberId: currentClientId,
      pins: [candidatePin],
      action: 'PROMOTE_PIN_TO_MEMBER_ID',
      reason: `Safe 1:1 biometric PIN "${candidatePin}" promoted to canonical Member ID; "${currentClientId}" preserved in legacyMemberId.`,
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    summary,
    orphanedMappings,
    duplicateDevicePins,
    actions,
  };
};

const reconcileTenantIds = async ({
  tenantId = null,
  apply = false,
  backupRootDir = path.resolve(__dirname, '../../backups'),
  actorUserId = null,
} = {}) => {
  const analysis = await analyzeTenantReconciliation({ tenantId });

  if (!apply) {
    return {
      mode: 'DRY_RUN',
      applied: false,
      backupDir: null,
      ...analysis,
    };
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(backupRootDir, `unified-id-reconciliation-${timestamp}`);
  fs.mkdirSync(backupDir, { recursive: true });

  const scope = buildTenantScope(tenantId);
  const clientIdsToModify = analysis.actions
    .filter((a) => a.action === 'PROMOTE_PIN_TO_MEMBER_ID' || a.action === 'FLAG_CONFLICT' || a.action === 'RETAIN_LEGACY')
    .map((a) => new mongoose.Types.ObjectId(a.clientProfileId));

  const [clientBackup, seqBackup] = await Promise.all([
    clientIdsToModify.length > 0
      ? ClientProfile.find({ _id: { $in: clientIdsToModify } }).lean()
      : Promise.resolve([]),
    ClientSequence.find(scope).lean(),
  ]);

  fs.writeFileSync(
    path.join(backupDir, 'backup.json'),
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        tenantId: tenantId ? String(tenantId) : null,
        clientProfiles: clientBackup,
        clientSequences: seqBackup,
      },
      null,
      2
    )
  );

  let promotedCount = 0;
  let flaggedCount = 0;
  let retainedCount = 0;

  for (const act of analysis.actions) {
    if (act.action === 'PROMOTE_PIN_TO_MEMBER_ID') {
      await ClientProfile.updateOne(
        { _id: act.clientProfileId },
        {
          $set: {
            clientId: act.targetClientId,
            legacyMemberId: act.legacyMemberId,
            memberIdSource: 'RECONCILED_FROM_PIN',
            idReconciliationStatus: 'RECONCILED',
          },
        },
        { allowIdReconciliation: true, overwriteImmutable: true }
      );
      promotedCount += 1;
    } else if (act.action === 'FLAG_CONFLICT') {
      await ClientProfile.updateOne(
        { _id: act.clientProfileId },
        {
          $set: {
            idReconciliationStatus: 'CONFLICT_FLAGGED',
          },
        }
      );
      flaggedCount += 1;
    } else if (act.action === 'RETAIN_LEGACY') {
      await ClientProfile.updateOne(
        { _id: act.clientProfileId },
        {
          $set: {
            memberIdSource: 'LEGACY_RETAINED',
            idReconciliationStatus: 'LEGACY_MISMATCH',
          },
        }
      );
      retainedCount += 1;
    }
  }

  // Reconcile tenant sequence ceiling, stale reservations, and reusable ID pool
  const affectedTenantIds = tenantId
    ? [String(tenantId)]
    : Array.from(new Set(clientBackup.map((c) => normalizeId(c.tenantId)).filter(Boolean)));

  const poolReconciliations = [];
  for (const tId of affectedTenantIds) {
    const poolResult = await reconcileTenantIdPool({ tenantId: tId, dryRun: false });
    poolReconciliations.push(poolResult);
    const maxNum = await getMaxExistingNumericIdInTenant(tId);
    await advanceMemberIdSequence({ tenantId: tId, minSequence: maxNum });
  }

  try {
    await PlatformAuditLog.create({
      actorUserId: actorUserId || null,
      action: 'UNIFIED_MEMBER_ID_RECONCILIATION',
      targetType: 'TENANT',
      targetId: tenantId ? String(tenantId) : 'ALL',
      details: {
        promotedCount,
        flaggedCount,
        retainedCount,
        backupDir,
      },
    });
  } catch {
    // Non-fatal if PlatformAuditLog schema differs in isolated tests
  }

  return {
    mode: 'APPLY',
    applied: true,
    backupDir,
    appliedCounts: {
      promotedCount,
      flaggedCount,
      retainedCount,
    },
    poolReconciliations,
    ...analysis,
  };
};

const rollbackReconciliation = async ({ backupDir }) => {
  const backupPath = path.join(backupDir, 'backup.json');
  if (!fs.existsSync(backupPath)) {
    throw new Error(`Backup file not found at ${backupPath}`);
  }
  const data = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  let restoredClients = 0;

  for (const orig of data.clientProfiles || []) {
    await ClientProfile.updateOne(
      { _id: orig._id },
      {
        $set: {
          clientId: orig.clientId,
          legacyMemberId: orig.legacyMemberId || '',
          memberIdSource: orig.memberIdSource || 'UNIFIED_SEQUENCE',
          idReconciliationStatus: orig.idReconciliationStatus || 'UNIFIED',
        },
      },
      { allowIdReconciliation: true, overwriteImmutable: true }
    );
    restoredClients += 1;
  }

  let restoredSequences = 0;
  for (const seq of data.clientSequences || []) {
    await ClientSequence.updateOne(
      { _id: seq._id },
      { $set: { sequence: seq.sequence } }
    );
    restoredSequences += 1;
  }

  return {
    rolledBack: true,
    backupDir,
    restoredClients,
    restoredSequences,
  };
};

module.exports = {
  analyzeTenantReconciliation,
  reconcileTenantIds,
  rollbackReconciliation,
};
