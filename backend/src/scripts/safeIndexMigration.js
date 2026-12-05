/**
 * Safe, idempotent, non-destructive MongoDB index migration script.
 * Default mode is DRY RUN (--apply required to create additive indexes).
 * Never drops undeclared indexes automatically.
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

function normalizeKey(keyObj) {
  return JSON.stringify(Object.entries(keyObj || {}));
}

async function inspectAndMigrateIndexes({ apply = false } = {}) {
  const modelsDir = path.join(__dirname, '../models');
  for (const f of fs.readdirSync(modelsDir).filter((x) => x.endsWith('.js'))) {
    require(path.join(modelsDir, f));
  }

  const db = mongoose.connection.db;
  const existingCols = new Set((await db.listCollections().toArray()).map((c) => c.name));
  const report = [];

  for (const modelName of mongoose.modelNames()) {
    const model = mongoose.model(modelName);
    const colName = model.collection.name;
    const schemaIndexes = model.schema.indexes(); // [[spec, options], ...]
    const liveIndexes = existingCols.has(colName)
      ? await db.collection(colName).indexes().catch(() => [])
      : [];

    const liveByKey = new Map(liveIndexes.map((idx) => [normalizeKey(idx.key), idx]));
    const missing = [];
    const conflicts = [];
    const created = [];

    for (const [spec, opts] of schemaIndexes) {
      const keyStr = normalizeKey(spec);
      const existing = liveByKey.get(keyStr);
      if (!existing) {
        missing.push({ spec, options: opts || {} });
        if (apply) {
          await db.collection(colName).createIndex(spec, { ...(opts || {}), background: true });
          created.push({ spec, options: opts || {} });
        }
      } else {
        const wantUnique = Boolean(opts?.unique);
        const hasUnique = Boolean(existing.unique);
        if (wantUnique !== hasUnique) {
          conflicts.push({
            key: spec,
            expectedUnique: wantUnique,
            actualUnique: hasUnique,
            liveName: existing.name,
          });
        }
      }
    }

    report.push({
      modelName,
      collection: colName,
      schemaIndexCount: schemaIndexes.length,
      liveIndexCount: liveIndexes.length,
      missingCount: missing.length,
      createdCount: created.length,
      conflictCount: conflicts.length,
      missing,
      conflicts,
    });
  }

  return {
    mode: apply ? 'APPLY' : 'DRY_RUN',
    totalModels: report.length,
    totalSchemaIndexes: report.reduce((s, r) => s + r.schemaIndexCount, 0),
    totalLiveIndexes: report.reduce((s, r) => s + r.liveIndexCount, 0),
    totalMissing: report.reduce((s, r) => s + r.missingCount, 0),
    totalCreated: report.reduce((s, r) => s + r.createdCount, 0),
    totalConflicts: report.reduce((s, r) => s + r.conflictCount, 0),
    models: report,
  };
}

if (require.main === module) {
  const apply = process.argv.includes('--apply');
  const connectDB = require('../config/db');
  connectDB()
    .then(() => inspectAndMigrateIndexes({ apply }))
    .then((summary) => {
      console.log(JSON.stringify({
        mode: summary.mode,
        totalModels: summary.totalModels,
        totalSchemaIndexes: summary.totalSchemaIndexes,
        totalLiveIndexes: summary.totalLiveIndexes,
        totalMissing: summary.totalMissing,
        totalCreated: summary.totalCreated,
        totalConflicts: summary.totalConflicts,
      }, null, 2));
      return mongoose.disconnect();
    })
    .catch((err) => {
      console.error('Index migration failed:', err.message);
      process.exit(1);
    });
}

module.exports = { inspectAndMigrateIndexes };
