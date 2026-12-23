#!/usr/bin/env node
/**
 * Idempotent, dry-run-by-default migration script to safely inspect and drop legacy
 * globally unique indexes (`clientId_1` on `clientprofiles`, `employeeId_1` on `employees`)
 * once their tenant-scoped compound unique replacements are verified in place.
 *
 * Usage:
 *   node src/scripts/dropLegacyGlobalIdIndexes.js            # DRY-RUN (read-only, default)
 *   node src/scripts/dropLegacyGlobalIdIndexes.js --execute  # EXECUTE (requires explicit flag)
 *
 * IMPORTANT:
 * - Never run --execute against production without explicit approval and a verified backup.
 * - Rollback note: recreating global unique indexes may fail once two independent tenants
 *   use overlapping numeric member IDs or employee IDs.
 */
require('dotenv').config();
const mongoose = require('mongoose');

const TARGETS = [
  {
    collection: 'clientprofiles',
    legacyIndex: 'clientId_1',
    requiredCompoundIndex: 'tenantId_1_clientId_1',
    idField: 'clientId',
  },
  {
    collection: 'employees',
    legacyIndex: 'employeeId_1',
    requiredCompoundIndex: 'tenantId_1_employeeId_1',
    idField: 'employeeId',
  },
];

async function run() {
  const execute = process.argv.includes('--execute');
  const mode = execute ? 'EXECUTE' : 'DRY-RUN';
  console.log(`[dropLegacyGlobalIdIndexes] Mode: ${mode}`);

  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGO_URI / MONGODB_URI is not configured.');
  }

  await mongoose.connect(uri);
  const db = mongoose.connection.db;

  try {
    for (const target of TARGETS) {
      const col = db.collection(target.collection);
      const indexes = await col.indexes();
      const legacy = indexes.find((i) => i.name === target.legacyIndex);
      const compound = indexes.find((i) => i.name === target.requiredCompoundIndex);

      console.log(`\n=== Collection: ${target.collection} ===`);
      console.log(`- Legacy index "${target.legacyIndex}":`, legacy ? JSON.stringify({ key: legacy.key, unique: Boolean(legacy.unique) }) : 'NOT FOUND (already clean)');
      console.log(`- Compound index "${target.requiredCompoundIndex}":`, compound ? JSON.stringify({ key: compound.key, unique: Boolean(compound.unique) }) : 'MISSING!');

      const missingTenantCount = await col.countDocuments({
        $or: [{ tenantId: null }, { tenantId: { $exists: false } }],
      });
      console.log(`- Documents missing tenantId: ${missingTenantCount}`);

      const intraTenantDups = await col
        .aggregate([
          { $match: { [target.idField]: { $nin: [null, ''] } } },
          { $group: { _id: { tenantId: '$tenantId', id: `$${target.idField}` }, count: { $sum: 1 } } },
          { $match: { count: { $gt: 1 } } },
          { $limit: 5 },
        ])
        .toArray();
      console.log(`- Intra-tenant duplicate ${target.idField} groups: ${intraTenantDups.length}`);

      const safeToDrop =
        Boolean(legacy) &&
        Boolean(compound && compound.unique) &&
        missingTenantCount === 0 &&
        intraTenantDups.length === 0;

      if (!legacy) {
        console.log(`- Action: NONE (legacy index already absent)`);
      } else if (!safeToDrop) {
        console.log(`- Action: BLOCKED (safety precondition failed; resolve missing tenantId, duplicates, or missing compound index first)`);
      } else if (!execute) {
        console.log(`- Action: [DRY-RUN] Safe to drop "${target.legacyIndex}". Re-run with --execute after explicit approval.`);
      } else {
        await col.dropIndex(target.legacyIndex);
        console.log(`- Action: DROPPED "${target.legacyIndex}" successfully.`);
        const postIndexes = await col.indexes();
        const stillThere = postIndexes.some((i) => i.name === target.legacyIndex);
        const compoundOk = postIndexes.some((i) => i.name === target.requiredCompoundIndex && i.unique);
        console.log(`- Post-check: legacyPresent=${stillThere}, compoundUniqueOk=${compoundOk}`);
      }
    }
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('[dropLegacyGlobalIdIndexes] ERROR:', err.message);
  process.exit(1);
});
