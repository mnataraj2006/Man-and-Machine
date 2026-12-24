/**
 * Safe BiometricDeviceSyncJob Tenant Ownership Backfill Script (Dry-Run by Default)
 *
 * Usage:
 *   node src/scripts/repairBiometricSyncJobTenantIds.js --tenantId <TENANT_ID>
 *   node src/scripts/repairBiometricSyncJobTenantIds.js --tenantId <TENANT_ID> --apply --manifest out.json
 *
 * Safety Guarantees:
 * - Dry-run mode by default (ZERO mutations without --apply).
 * - Explicit authorized tenant scope required (--tenantId).
 * - Validates authoritative ownership via BiometricDevice.tenantId and BiometricEnrollment.tenantId.
 * - Rejects missing devices, conflicting tenants, or cross-tenant reassignments.
 * - Never queues new physical device commands or alters job status/command history.
 * - Idempotent: re-running skips records that already have tenantId set.
 */
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

function parseArgs(argv) {
  const args = { apply: false, tenantId: null, manifest: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--apply') args.apply = true;
    else if (a === '--tenantId' && argv[i + 1]) args.tenantId = argv[++i];
    else if (a === '--manifest' && argv[i + 1]) args.manifest = argv[++i];
  }
  return args;
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.tenantId || !mongoose.Types.ObjectId.isValid(args.tenantId)) {
    throw new Error('Explicit valid --tenantId <ObjectId> is required.');
  }
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required.');
  }

  const targetTenantId = new mongoose.Types.ObjectId(args.tenantId);
  await mongoose.connect(process.env.MONGODB_URI, {
    dbName: process.env.MONGODB_DB_NAME || 'man_and_machine',
  });
  const db = mongoose.connection.db;

  const missingJobs = await db
    .collection('biometricdevicesyncjobs')
    .find({ $or: [{ tenantId: { $exists: false } }, { tenantId: null }] })
    .toArray();

  const devIds = [...new Set(missingJobs.map((j) => j.deviceId).filter(Boolean).map(String))];
  const devs = devIds.length
    ? await db
        .collection('biometricdevices')
        .find({ _id: { $in: devIds.map((id) => new mongoose.Types.ObjectId(id)) } })
        .project({ _id: 1, tenantId: 1 })
        .toArray()
    : [];
  const devMap = Object.fromEntries(devs.map((d) => [String(d._id), d]));

  const enrIds = [...new Set(missingJobs.map((j) => j.enrollmentId).filter(Boolean).map(String))];
  const enrs = enrIds.length
    ? await db
        .collection('biometricenrollments')
        .find({ _id: { $in: enrIds.map((id) => new mongoose.Types.ObjectId(id)) } })
        .project({ _id: 1, tenantId: 1 })
        .toArray()
    : [];
  const enrMap = Object.fromEntries(enrs.map((e) => [String(e._id), e]));

  const records = missingJobs.map((j) => {
    const dev = devMap[String(j.deviceId)];
    const enr = enrMap[String(j.enrollmentId)];
    let classification = 'AMBIGUOUS_OWNERSHIP';
    if (!dev || !dev.tenantId) {
      classification = 'MISSING_DEVICE';
    } else if (String(dev.tenantId) !== String(targetTenantId)) {
      classification = 'CONFLICTING_TENANT';
    } else if (enr && enr.tenantId && String(enr.tenantId) !== String(dev.tenantId)) {
      classification = 'CONFLICTING_TENANT';
    } else {
      classification = 'SAFE_TO_BACKFILL';
    }

    return {
      syncJobId: String(j._id),
      deviceId: j.deviceId ? String(j.deviceId) : null,
      enrollmentId: j.enrollmentId ? String(j.enrollmentId) : null,
      biometricUserId: j.biometricUserId || null,
      status: j.status,
      responseStatus: j.responseStatus || null,
      derivedTenantId: dev?.tenantId ? String(dev.tenantId) : null,
      classification,
    };
  });

  const eligible = records.filter((r) => r.classification === 'SAFE_TO_BACKFILL');
  let appliedCount = 0;

  if (args.apply && eligible.length > 0) {
    for (const item of eligible) {
      const oid = new mongoose.Types.ObjectId(item.syncJobId);
      const current = await db.collection('biometricdevicesyncjobs').findOne({ _id: oid });
      if (!current || current.tenantId) continue; // Idempotent revalidation
      const dev = await db.collection('biometricdevices').findOne(
        { _id: current.deviceId },
        { projection: { tenantId: 1 } }
      );
      if (!dev || String(dev.tenantId) !== String(targetTenantId)) continue;

      await db.collection('biometricdevicesyncjobs').updateOne(
        { _id: oid, $or: [{ tenantId: { $exists: false } }, { tenantId: null }] },
        { $set: { tenantId: targetTenantId } }
      );
      appliedCount += 1;
    }
  }

  const summary = {
    mode: args.apply ? 'APPLY' : 'DRY_RUN',
    targetTenantId: args.tenantId,
    totalMissingTenantJobs: missingJobs.length,
    safeToBackfill: eligible.length,
    missingDevice: records.filter((r) => r.classification === 'MISSING_DEVICE').length,
    conflictingTenant: records.filter((r) => r.classification === 'CONFLICTING_TENANT').length,
    ambiguousOwnership: records.filter((r) => r.classification === 'AMBIGUOUS_OWNERSHIP').length,
    appliedCount,
  };

  if (args.manifest) {
    fs.writeFileSync(path.resolve(args.manifest), JSON.stringify({ summary, records }, null, 2));
  }
  console.log(JSON.stringify(summary, null, 2));
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('[repairBiometricSyncJobTenantIds] Error:', err.message);
  process.exit(1);
});
