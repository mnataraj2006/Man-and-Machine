const mongoose = require('mongoose');
const ClientProfile = require('../models/ClientProfile');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const memberIdService = require('./memberIdService');

/**
 * Dry-run preview for safely restoring original external Member IDs on members
 * previously migrated under the old sequential ID assignment policy.
 */
async function previewLegacyIdRecovery({ tenantId, branchId = null }) {
  const filter = {
    tenantId,
    isDeleted: { $ne: true },
    legacyMemberId: { $exists: true, $ne: '' },
    memberIdSource: 'UNIFIED_SEQUENCE',
  };
  if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(String(branchId))) {
    filter.branchId = new mongoose.Types.ObjectId(String(branchId));
  }

  const candidates = await ClientProfile.find(filter)
    .select('_id clientId legacyMemberId name phone branchId memberIdSource idReconciliationStatus')
    .lean();

  const mismatched = candidates.filter(
    (c) => String(c.legacyMemberId || '').trim() !== String(c.clientId || '').trim()
  );

  if (mismatched.length === 0) {
    return { totalCandidates: 0, readyCount: 0, conflictCount: 0, items: [] };
  }

  const devices = await BiometricDevice.find({ tenantId, isDeleted: { $ne: true } })
    .select('_id deviceName discoveredUsers')
    .lean();

  const discoveredByPin = new Map();
  for (const dev of devices) {
    for (const u of dev.discoveredUsers || []) {
      const pin = String(u.pin || u.biometricUserId || '').trim();
      if (pin) {
        if (!discoveredByPin.has(pin)) discoveredByPin.set(pin, []);
        discoveredByPin.get(pin).push({ deviceId: String(dev._id), deviceName: dev.deviceName, name: u.name || '' });
      }
    }
  }

  const profileIds = mismatched.map((m) => m._id);
  const [enrollments, pendingCmds] = await Promise.all([
    BiometricEnrollment.find({ tenantId, clientProfileId: { $in: profileIds } })
      .select('clientProfileId biometricUserId')
      .lean(),
    BiometricDeviceCommand.find({
      tenantId,
      status: { $in: ['PENDING', 'SENT'] },
      targetPin: { $in: mismatched.map((m) => m.clientId).filter(Boolean) },
    })
      .select('targetPin commandId')
      .lean(),
  ]);

  const enrollByProfile = new Map(enrollments.map((e) => [String(e.clientProfileId), e]));
  const pendingPins = new Set(pendingCmds.map((c) => c.targetPin));

  const items = [];
  let readyCount = 0;
  let conflictCount = 0;

  for (const m of mismatched) {
    const originalId = String(m.legacyMemberId || '').trim();
    const currentId = String(m.clientId || '').trim();
    const enr = enrollByProfile.get(String(m._id));
    const currentPin = enr?.biometricUserId || currentId;

    let conflictStatus = 'READY';
    let conflictReason = '';
    let recommendedAction = 'RESTORE_ORIGINAL_ID';

    if (!memberIdService.isValidNumericMemberId(originalId) || memberIdService.isReservedMemberId(originalId)) {
      conflictStatus = 'INVALID_EXTERNAL_ID';
      conflictReason = `Original ID "${originalId}" is not a valid 1-9 digit biometric PIN.`;
      recommendedAction = 'KEEP_CURRENT_ID';
    } else if (pendingPins.has(currentId)) {
      conflictStatus = 'PENDING_COMMANDS';
      conflictReason = `Pending ADMS commands exist for current PIN ${currentId}. Wait for device sync before changing.`;
      recommendedAction = 'DEFER';
    } else {
      const collisions = await memberIdService.findTenantIdCollisions({
        tenantId,
        candidateId: originalId,
        excludeClientProfileId: m._id,
      });
      if (collisions.length > 0) {
        conflictStatus = 'PIN_COLLISION';
        conflictReason = `Original ID ${originalId} is currently assigned to ${collisions[0].type} (${collisions[0].label || collisions[0].id}).`;
        recommendedAction = 'MANUAL_REVIEW';
      }
    }

    if (conflictStatus === 'READY') readyCount += 1;
    else conflictCount += 1;

    items.push({
      profileId: String(m._id),
      name: m.name,
      phone: m.phone || '',
      currentClientId: currentId,
      originalExternalId: originalId,
      currentBiometricPin: currentPin,
      proposedBiometricPin: conflictStatus === 'READY' ? originalId : currentPin,
      physicalDeviceUsers: discoveredByPin.get(originalId) || [],
      conflictStatus,
      conflictReason,
      recommendedAction,
    });
  }

  return {
    totalCandidates: items.length,
    readyCount,
    conflictCount,
    items,
  };
}

/**
 * Applies administrator-confirmed restoration of original external Member IDs
 * for previously migrated members, preserving all relationships & audit logs.
 */
async function applyLegacyIdRecovery({ tenantId, adminUser, profileIds = [] }) {
  const validIds = (Array.isArray(profileIds) ? profileIds : [])
    .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    .map((id) => new mongoose.Types.ObjectId(String(id)));

  if (validIds.length === 0) {
    const err = new Error('Select at least one member to reconcile.');
    err.statusCode = 400;
    throw err;
  }

  const preview = await previewLegacyIdRecovery({ tenantId });
  const readyById = new Map(
    preview.items.filter((i) => i.conflictStatus === 'READY').map((i) => [i.profileId, i])
  );

  let updatedCount = 0;
  let skippedCount = 0;
  let maxRestoredNumericId = 0;
  const results = [];

  for (const oid of validIds) {
    const item = readyById.get(String(oid));
    if (!item) {
      skippedCount += 1;
      results.push({ profileId: String(oid), status: 'SKIPPED', reason: 'Not eligible or has conflicts.' });
      continue;
    }

    await ClientProfile.updateOne(
      { _id: oid, tenantId },
      {
        $set: {
          clientId: item.originalExternalId,
          memberIdSource: 'RECONCILED_FROM_PIN',
          idReconciliationStatus: 'UNIFIED',
        },
      },
      { allowIdReconciliation: true, overwriteImmutable: true }
    );

    await Promise.all([
      BiometricEnrollment.updateMany(
        { tenantId, clientProfileId: oid },
        { $set: { biometricUserId: item.originalExternalId, mappingType: 'UNIFIED' } }
      ),
      BiometricUserMapping.updateMany(
        { tenantId, clientProfileId: oid },
        { $set: { biometricUserId: item.originalExternalId, mappingType: 'UNIFIED' } }
      ),
      memberIdService.commitIdentityReservation({
        tenantId,
        numericId: item.originalExternalId,
        targetId: oid,
      }),
    ]);

    const numVal = Number(item.originalExternalId);
    if (Number.isFinite(numVal) && numVal > maxRestoredNumericId) {
      maxRestoredNumericId = numVal;
    }

    await PlatformAuditLog.create({
      actorUserId: adminUser?._id || null,
      actorRole: adminUser?.role || 'ADMIN',
      action: 'MIGRATION_LEGACY_ID_RECOVERY',
      targetEntity: 'ClientProfile',
      targetId: String(oid),
      tenantId,
      previousState: { clientId: item.currentClientId, biometricPin: item.currentBiometricPin },
      newState: { clientId: item.originalExternalId, biometricPin: item.originalExternalId },
      reason: 'Restored original external member ID after policy update',
    });

    updatedCount += 1;
    results.push({
      profileId: String(oid),
      name: item.name,
      previousClientId: item.currentClientId,
      restoredClientId: item.originalExternalId,
      status: 'RESTORED',
    });
  }

  if (maxRestoredNumericId > 0) {
    await memberIdService.advanceMemberIdSequence({ tenantId, minSequence: maxRestoredNumericId }).catch(() => {});
  }

  return { updatedCount, skippedCount, results };
}

module.exports = {
  previewLegacyIdRecovery,
  applyLegacyIdRecovery,
};
