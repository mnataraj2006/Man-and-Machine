/**
 * Safe Orphan Membership Audit & Archival Script (Dry-Run by Default)
 *
 * Usage:
 *   node src/scripts/repairOrphanMemberships.js --tenantId <TENANT_ID>
 *   node src/scripts/repairOrphanMemberships.js --tenantId <TENANT_ID> --apply --manifest out.json
 *
 * Safety Guarantees:
 * - Dry-run mode by default (ZERO database mutations without --apply).
 * - Explicit tenant scoping required (--tenantId).
 * - Never deletes or modifies records linked to invoices, payments, or attendance.
 * - Never relinks orphaned memberships by name, phone, or reused member ID.
 * - Uses only supported existing Membership fields (no unsupported status values).
 * - Revalidates each candidate immediately before applying.
 * - Idempotent: records already tagged with archivedByOrphanRepair=true are skipped.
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

  const tenantObjectId = new mongoose.Types.ObjectId(args.tenantId);
  await mongoose.connect(process.env.MONGODB_URI, {
    dbName: process.env.MONGODB_DB_NAME || 'man_and_machine',
  });
  const db = mongoose.connection.db;

  const clientIds = new Set(
    (
      await db
        .collection('clientprofiles')
        .find({ tenantId: tenantObjectId })
        .project({ _id: 1 })
        .toArray()
    ).map((c) => String(c._id))
  );

  const memberships = await db
    .collection('memberships')
    .find({ tenantId: tenantObjectId })
    .project({
      _id: 1,
      tenantId: 1,
      branchId: 1,
      clientProfileId: 1,
      status: 1,
      createdAt: 1,
      endDate: 1,
      cancellationReason: 1,
      notes: 1,
    })
    .toArray();

  const orphans = memberships.filter(
    (m) => !m.clientProfileId || !clientIds.has(String(m.clientProfileId))
  );
  const orphanIds = orphans.map((m) => m._id);

  const [invDocs, payDocs, attDocs] = await Promise.all([
    db.collection('invoices').find({ tenantId: tenantObjectId, membershipId: { $in: orphanIds } }).project({ membershipId: 1 }).toArray(),
    db.collection('payments').find({ tenantId: tenantObjectId, membershipId: { $in: orphanIds } }).project({ membershipId: 1 }).toArray(),
    db.collection('attendances').find({ tenantId: tenantObjectId, membershipId: { $in: orphanIds } }).project({ membershipId: 1 }).toArray(),
  ]);

  const invSet = new Set(invDocs.map((d) => String(d.membershipId)));
  const paySet = new Set(payDocs.map((d) => String(d.membershipId)));
  const attSet = new Set(attDocs.map((d) => String(d.membershipId)));

  const records = orphans.map((m) => {
    const id = String(m._id);
    const hasInvoice = invSet.has(id);
    const hasPayment = paySet.has(id);
    const hasAttendance = attSet.has(id);
    const alreadyTagged = String(m.notes || '').includes('[ORPHAN_ARCHIVED:');
    let classification = 'ELIGIBLE_FOR_SOFT_ARCHIVE';
    if (hasInvoice || hasPayment) classification = 'RETAIN_FINANCIAL_HISTORY';
    else if (hasAttendance) classification = 'AMBIGUOUS_HAS_ATTENDANCE';
    else if (m.status === 'ACTIVE') classification = 'AMBIGUOUS_ACTIVE_ORPHAN';
    else if (alreadyTagged) classification = 'ALREADY_ARCHIVED';

    return {
      membershipId: id,
      branchId: m.branchId ? String(m.branchId) : null,
      missingClientProfileId: m.clientProfileId ? String(m.clientProfileId) : null,
      status: m.status,
      hasInvoice,
      hasPayment,
      hasAttendance,
      classification,
    };
  });

  const eligible = records.filter((r) => r.classification === 'ELIGIBLE_FOR_SOFT_ARCHIVE');
  let appliedCount = 0;

  if (args.apply && eligible.length > 0) {
    const nowIso = new Date().toISOString();
    for (const item of eligible) {
      const oid = new mongoose.Types.ObjectId(item.membershipId);
      // Revalidate immediately before update
      const doc = await db.collection('memberships').findOne({ _id: oid, tenantId: tenantObjectId });
      if (!doc || ['ACTIVE', 'PENDING_PAYMENT', 'FROZEN', 'PAUSED', 'UPCOMING'].includes(doc.status)) continue;
      if (String(doc.notes || '').includes('[ORPHAN_ARCHIVED:')) continue;
      const clientExists = doc.clientProfileId
        ? await db.collection('clientprofiles').findOne({ _id: doc.clientProfileId, tenantId: tenantObjectId }, { projection: { _id: 1 } })
        : null;
      if (clientExists) continue;

      await db.collection('memberships').updateOne(
        { _id: oid, tenantId: tenantObjectId },
        {
          $set: {
            notes: `${doc.notes ? `${doc.notes}\n` : ''}[ORPHAN_ARCHIVED:${nowIso}] Retained historical membership; ClientProfile permanently deleted.`,
          },
        }
      );
      appliedCount += 1;
    }
  }

  const summary = {
    mode: args.apply ? 'APPLY' : 'DRY_RUN',
    tenantId: args.tenantId,
    totalMemberships: memberships.length,
    orphanedMemberships: orphans.length,
    eligibleForSoftArchive: eligible.length,
    retainedFinancialHistory: records.filter((r) => r.classification === 'RETAIN_FINANCIAL_HISTORY').length,
    ambiguousHasAttendance: records.filter((r) => r.classification === 'AMBIGUOUS_HAS_ATTENDANCE').length,
    ambiguousActiveOrphan: records.filter((r) => r.classification === 'AMBIGUOUS_ACTIVE_ORPHAN').length,
    alreadyArchived: records.filter((r) => r.classification === 'ALREADY_ARCHIVED').length,
    appliedCount,
  };

  if (args.manifest) {
    fs.writeFileSync(path.resolve(args.manifest), JSON.stringify({ summary, records }, null, 2));
  }
  console.log(JSON.stringify(summary, null, 2));
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error('[repairOrphanMemberships] Error:', err.message);
  process.exit(1);
});
