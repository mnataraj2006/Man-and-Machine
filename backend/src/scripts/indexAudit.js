const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const normalizeKey = (keyObj = {}) => JSON.stringify(Object.entries(keyObj));

const loadAllModels = () => {
  const modelsDir = path.join(__dirname, '../models');
  const files = fs.readdirSync(modelsDir).filter((f) => f.endsWith('.js'));
  for (const file of files) {
    require(path.join(modelsDir, file));
  }
  return mongoose.models;
};

async function compareSchemaVsDbIndexes(conn = mongoose.connection) {
  loadAllModels();
  const db = conn.db;
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  const existingCollectionSet = new Set(collections.map((c) => c.name));

  const report = {
    generatedAt: new Date().toISOString(),
    databaseName: conn.name,
    modelsChecked: 0,
    missingInDb: [],
    extraInDb: [],
    uniquenessMismatches: [],
    partialFilterMismatches: [],
    summary: { missingCount: 0, extraCount: 0, uniquenessMismatchCount: 0, partialMismatchCount: 0 },
  };

  for (const [modelName, Model] of Object.entries(mongoose.models)) {
    report.modelsChecked += 1;
    const collectionName = Model.collection.collectionName;
    const declared = Model.schema.indexes().map(([keys, opts = {}]) => ({
      keys,
      keySig: normalizeKey(keys),
      unique: Boolean(opts.unique),
      sparse: Boolean(opts.sparse),
      partialFilterExpression: opts.partialFilterExpression || null,
      expireAfterSeconds: opts.expireAfterSeconds ?? null,
    }));

    let actual = [];
    if (existingCollectionSet.has(collectionName)) {
      actual = (await Model.collection.indexes().catch(() => []))
        .filter((idx) => idx.name !== '_id_')
        .map((idx) => ({
          name: idx.name,
          keys: idx.key,
          keySig: normalizeKey(idx.key),
          unique: Boolean(idx.unique),
          sparse: Boolean(idx.sparse),
          partialFilterExpression: idx.partialFilterExpression || null,
          expireAfterSeconds: idx.expireAfterSeconds ?? null,
        }));
    }

    const actualBySig = new Map();
    for (const a of actual) {
      if (!actualBySig.has(a.keySig)) actualBySig.set(a.keySig, []);
      actualBySig.get(a.keySig).push(a);
    }

    const declaredSigs = new Set(declared.map((d) => d.keySig));

    for (const d of declared) {
      const matches = actualBySig.get(d.keySig) || [];
      if (matches.length === 0) {
        report.missingInDb.push({ modelName, collectionName, keys: d.keys, unique: d.unique, partialFilterExpression: d.partialFilterExpression });
        continue;
      }
      const exactMatch = matches.find(
        (m) =>
          m.unique === d.unique &&
          JSON.stringify(m.partialFilterExpression || null) === JSON.stringify(d.partialFilterExpression || null)
      );
      if (!exactMatch) {
        const first = matches[0];
        if (first.unique !== d.unique) {
          report.uniquenessMismatches.push({
            modelName,
            collectionName,
            indexName: first.name,
            keys: d.keys,
            schemaUnique: d.unique,
            dbUnique: first.unique,
          });
        } else {
          report.partialFilterMismatches.push({
            modelName,
            collectionName,
            indexName: first.name,
            keys: d.keys,
            schemaPartial: d.partialFilterExpression,
            dbPartial: first.partialFilterExpression,
          });
        }
      }
    }

    for (const a of actual) {
      if (!declaredSigs.has(a.keySig)) {
        report.extraInDb.push({
          modelName,
          collectionName,
          indexName: a.name,
          keys: a.keys,
          unique: a.unique,
          partialFilterExpression: a.partialFilterExpression,
        });
      }
    }
  }

  report.summary = {
    missingCount: report.missingInDb.length,
    extraCount: report.extraInDb.length,
    uniquenessMismatchCount: report.uniquenessMismatches.length,
    partialMismatchCount: report.partialFilterMismatches.length,
  };
  return report;
}

if (require.main === module) {
  (async () => {
    const connectDB = require('../config/db');
    mongoose.set('autoIndex', false);
    mongoose.set('autoCreate', false);
    await connectDB();
    try {
      const result = await compareSchemaVsDbIndexes(mongoose.connection);
      console.log(JSON.stringify(result, null, 2));
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error('Index audit failed:', err.message);
    process.exit(1);
  });
}

module.exports = { compareSchemaVsDbIndexes, loadAllModels };
