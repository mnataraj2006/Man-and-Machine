/**
 * Byte-accurate, atomic tenant storage quota service (`storageMb` / `storageBytes`).
 * Tracks chargeable tenant-controlled uploads (photos, branding, attachments, documents).
 * Exports and platform backups are excluded from tenant storage quotas per interim policy.
 */
const mongoose = require('mongoose');
const TenantUsageCounter = require('../models/TenantUsageCounter');
const entitlementService = require('./saasUsageEntitlementService');

const BYTES_PER_MB = 1024 * 1024;

async function reserveTenantStorageBytes(tenantId, byteCount) {
  const bytes = Math.max(0, Math.floor(Number(byteCount) || 0));
  if (!tenantId || !mongoose.Types.ObjectId.isValid(tenantId) || bytes === 0) {
    return { allowed: true, reservedBytes: 0 };
  }

  const ent = await entitlementService.getTenantEntitlements(tenantId);
  if (!ent.isEntitled) {
    const err = new Error(`Subscription is ${ent.status}. File upload is blocked.`);
    err.statusCode = 403;
    err.code = 'SUBSCRIPTION_SUSPENDED';
    throw err;
  }

  const limitMb = Number(ent.limits?.maxStorageMb ?? -1);
  if (limitMb < 0) {
    await TenantUsageCounter.updateOne(
      { tenantId },
      [
        {
          $set: {
            storageBytes: { $add: [{ $ifNull: ['$storageBytes', 0] }, bytes] },
            reservationVersion: { $add: [{ $ifNull: ['$reservationVersion', 0] }, 1] },
            lastReservedAt: new Date(),
          },
        },
        {
          $set: {
            storageMb: { $round: [{ $divide: ['$storageBytes', BYTES_PER_MB] }, 4] },
          },
        },
      ],
      { upsert: true }
    ).catch(() => {});
    return { allowed: true, reservedBytes: bytes, limitMb: -1 };
  }

  const limitBytes = Math.floor(limitMb * BYTES_PER_MB);
  const maxAllowedBefore = limitBytes - bytes;
  if (maxAllowedBefore < 0) {
    const err = new Error(`Storage limit exceeded: file (${(bytes / BYTES_PER_MB).toFixed(2)} MB) exceeds plan storage limit (${limitMb} MB).`);
    err.statusCode = 403;
    err.code = 'PLAN_LIMIT_REACHED';
    throw err;
  }

  await entitlementService.getOrReconcileUsage(tenantId);

  const updated = await TenantUsageCounter.findOneAndUpdate(
    {
      tenantId,
      $or: [
        { storageBytes: { $lte: maxAllowedBefore } },
        { storageBytes: { $exists: false } },
      ],
    },
    {
      $inc: { storageBytes: bytes, reservationVersion: 1 },
      $set: { lastReservedAt: new Date() },
    },
    { returnDocument: 'after' }
  ).lean();

  if (!updated) {
    const current = await TenantUsageCounter.findOne({ tenantId }).select('storageBytes storageMb').lean();
    const curMb = Number(current?.storageBytes || 0) / BYTES_PER_MB;
    const err = new Error(`Storage limit reached: ${curMb.toFixed(2)} MB used of ${limitMb} MB allowed.`);
    err.statusCode = 403;
    err.code = 'PLAN_LIMIT_REACHED';
    throw err;
  }

  const nextMb = Math.round((Number(updated.storageBytes || 0) / BYTES_PER_MB) * 10000) / 10000;
  await TenantUsageCounter.updateOne({ tenantId }, { $set: { storageMb: nextMb } }).catch(() => {});
  entitlementService.invalidateEntitlementCache(tenantId);
  return { allowed: true, reservedBytes: bytes, storageBytes: updated.storageBytes, storageMb: nextMb, limitMb };
}

async function releaseTenantStorageBytes(tenantId, byteCount) {
  const bytes = Math.max(0, Math.floor(Number(byteCount) || 0));
  if (!tenantId || !mongoose.Types.ObjectId.isValid(tenantId) || bytes === 0) return;
  const current = await TenantUsageCounter.findOne({ tenantId }).select('storageBytes').lean();
  const nextBytes = Math.max(0, Number(current?.storageBytes || 0) - bytes);
  const nextMb = Math.round((nextBytes / BYTES_PER_MB) * 10000) / 10000;
  const updated = await TenantUsageCounter.findOneAndUpdate(
    { tenantId },
    {
      $set: { storageBytes: nextBytes, storageMb: nextMb },
      $inc: { reservationVersion: 1 },
    },
    { returnDocument: 'after' }
  ).lean().catch(() => null);
  entitlementService.invalidateEntitlementCache(tenantId);
  return updated;
}

module.exports = {
  BYTES_PER_MB,
  reserveTenantStorageBytes,
  releaseTenantStorageBytes,
};
