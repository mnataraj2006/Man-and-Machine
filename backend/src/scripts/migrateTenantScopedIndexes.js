/**
 * Safe, Versioned, Idempotent MongoDB Migration — Tenant-Scoped Unique Indexes
 * Migration ID: 20261231_tenant_scoped_unique_indexes_v1
 *
 * Covers:
 *  - WhatsAppMessage      (eventKey_1 -> tenantId_1_eventKey_1)
 *  - EmailLog             (eventKey_1 -> tenantId_1_eventKey_1)
 *  - SmsLog               (eventKey_1 -> tenantId_1_eventKey_1)
 *  - AttendanceNotification (rawEventReference_1 -> tenantId_1_rawEventReference_1)
 *  - AccessControlEvent   (commandId_1_eventStage_1 -> tenantId_1_commandId_1_eventStage_1)
 *  - SaasCouponRedemption (couponId_1_idempotencyKey_1 -> couponId_1_tenantId_1_idempotencyKey_1)
 *  - DashboardConfiguration (inspect-only audit for scopeKey format)
 *
 * Usage:
 *   node src/scripts/migrateTenantScopedIndexes.js --dry-run
 *   node src/scripts/migrateTenantScopedIndexes.js --execute
 */
const path = require('path');
if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config({ path: path.join(__dirname, '../../.env') });
}
const mongoose = require('mongoose');
const MigrationRecord = require('../models/MigrationRecord');

const MIGRATION_ID = '20261231_tenant_scoped_unique_indexes_v1';

const INDEX_SPECS = [
  {
    collection: 'whatsappmessages',
    label: 'WhatsAppMessage',
    legacyIndexNames: ['eventKey_1'],
    newIndexName: 'tenantId_1_eventKey_1',
    key: { tenantId: 1, eventKey: 1 },
    options: { unique: true, partialFilterExpression: { eventKey: { $type: 'string' } } },
    dupKeyFields: ['tenantId', 'eventKey'],
    dupMatch: { eventKey: { $type: 'string' } },
    secondaryLegacyNames: ['providerMessageId_1'],
    secondaryNew: { name: 'tenantId_1_providerMessageId_1', key: { tenantId: 1, providerMessageId: 1 }, options: { sparse: true } },
  },
  {
    collection: 'emaillogs',
    label: 'EmailLog',
    legacyIndexNames: ['eventKey_1'],
    newIndexName: 'tenantId_1_eventKey_1',
    key: { tenantId: 1, eventKey: 1 },
    options: { unique: true, partialFilterExpression: { eventKey: { $type: 'string' } } },
    dupKeyFields: ['tenantId', 'eventKey'],
    dupMatch: { eventKey: { $type: 'string' } },
  },
  {
    collection: 'smslogs',
    label: 'SmsLog',
    legacyIndexNames: ['eventKey_1'],
    newIndexName: 'tenantId_1_eventKey_1',
    key: { tenantId: 1, eventKey: 1 },
    options: { unique: true, partialFilterExpression: { eventKey: { $type: 'string' } } },
    dupKeyFields: ['tenantId', 'eventKey'],
    dupMatch: { eventKey: { $type: 'string' } },
  },
  {
    collection: 'attendancenotifications',
    label: 'AttendanceNotification',
    legacyIndexNames: ['rawEventReference_1'],
    newIndexName: 'tenantId_1_rawEventReference_1',
    key: { tenantId: 1, rawEventReference: 1 },
    options: { unique: true, partialFilterExpression: { rawEventReference: { $type: 'string' } } },
    dupKeyFields: ['tenantId', 'rawEventReference'],
    dupMatch: { rawEventReference: { $type: 'string' } },
  },
  {
    collection: 'accesscontrolevents',
    label: 'AccessControlEvent',
    legacyIndexNames: ['commandId_1_eventStage_1'],
    newIndexName: 'tenantId_1_commandId_1_eventStage_1',
    key: { tenantId: 1, commandId: 1, eventStage: 1 },
    options: { unique: true, partialFilterExpression: { commandId: { $type: 'string' } } },
    dupKeyFields: ['tenantId', 'commandId', 'eventStage'],
    dupMatch: { commandId: { $type: 'string' } },
  },
  {
    collection: 'saascouponredemptions',
    label: 'SaasCouponRedemption',
    legacyIndexNames: ['couponId_1_idempotencyKey_1'],
    newIndexName: 'couponId_1_tenantId_1_idempotencyKey_1',
    key: { couponId: 1, tenantId: 1, idempotencyKey: 1 },
    options: { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } } },
    dupKeyFields: ['couponId', 'tenantId', 'idempotencyKey'],
    dupMatch: { idempotencyKey: { $type: 'string', $gt: '' } },
  },
];

async function runTenantScopedIndexMigration({ execute = false, db = mongoose.connection.db } = {}) {
  const report = {
    migrationId: MIGRATION_ID,
    mode: execute ? 'EXECUTE' : 'DRY_RUN',
    startedAt: new Date().toISOString(),
    collections: [],
    dashboardConfigAudit: null,
    ambiguousRecords: [],
    errors: [],
    ok: true,
  };

  if (!db) {
    throw new Error('Active MongoDB connection is required.');
  }

  const existingCols = new Set((await db.listCollections().toArray()).map((c) => c.name));

  for (const spec of INDEX_SPECS) {
    const colReport = {
      collection: spec.collection,
      label: spec.label,
      exists: existingCols.has(spec.collection),
      missingTenantCount: 0,
      duplicateGroupsCount: 0,
      existingIndexes: [],
      actions: [],
    };
    if (!colReport.exists) {
      colReport.actions.push('SKIP_COLLECTION_NOT_FOUND');
      report.collections.push(colReport);
      continue;
    }

    const col = db.collection(spec.collection);
    const indexes = await col.indexes();
    colReport.existingIndexes = indexes.map((i) => i.name);

    colReport.missingTenantCount = await col.countDocuments({
      $or: [{ tenantId: null }, { tenantId: { $exists: false } }],
    });
    if (colReport.missingTenantCount > 0) {
      report.ambiguousRecords.push({
        collection: spec.collection,
        missingTenantCount: colReport.missingTenantCount,
        note: 'Manual review required: tenant ownership is never inferred from ambiguous identifiers.',
      });
    }

    const groupId = {};
    for (const f of spec.dupKeyFields) groupId[f] = `$${f}`;
    const dups = await col
      .aggregate([
        { $match: spec.dupMatch },
        { $group: { _id: groupId, count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
        { $limit: 20 },
      ])
      .toArray();
    colReport.duplicateGroupsCount = dups.length;
    if (dups.length > 0) {
      report.ok = false;
      report.errors.push(`${spec.collection}: ${dups.length} duplicate group(s) block unique index ${spec.newIndexName}`);
      colReport.actions.push('BLOCKED_BY_DUPLICATES');
      report.collections.push(colReport);
      continue;
    }

    const hasNew = colReport.existingIndexes.includes(spec.newIndexName);
    if (!hasNew) {
      if (execute) {
        await col.createIndex(spec.key, { name: spec.newIndexName, ...spec.options });
        colReport.actions.push(`CREATED_${spec.newIndexName}`);
      } else {
        colReport.actions.push(`WOULD_CREATE_${spec.newIndexName}`);
      }
    } else {
      colReport.actions.push(`ALREADY_HAS_${spec.newIndexName}`);
    }

    // Only drop legacy indexes AFTER replacement unique index exists
    for (const legName of spec.legacyIndexNames) {
      if (colReport.existingIndexes.includes(legName)) {
        if (execute) {
          await col.dropIndex(legName);
          colReport.actions.push(`DROPPED_${legName}`);
        } else {
          colReport.actions.push(`WOULD_DROP_${legName}`);
        }
      }
    }

    if (spec.secondaryNew) {
      const hasSec = colReport.existingIndexes.includes(spec.secondaryNew.name);
      if (!hasSec) {
        if (execute) {
          await col.createIndex(spec.secondaryNew.key, { name: spec.secondaryNew.name, ...spec.secondaryNew.options });
          colReport.actions.push(`CREATED_${spec.secondaryNew.name}`);
        } else {
          colReport.actions.push(`WOULD_CREATE_${spec.secondaryNew.name}`);
        }
      }
    }

    report.collections.push(colReport);
  }

  // Audit DashboardConfiguration scopeKey format (inspect-only; never mutates data)
  if (existingCols.has('dashboardconfigurations')) {
    const dcCol = db.collection('dashboardconfigurations');
    const [total, bareGlobal, missingTenant] = await Promise.all([
      dcCol.countDocuments({}),
      dcCol.countDocuments({ scopeKey: 'GLOBAL' }),
      dcCol.countDocuments({ $or: [{ tenantId: null }, { tenantId: { $exists: false } }] }),
    ]);
    report.dashboardConfigAudit = { total, bareGlobal, missingTenant };
  }

  if (execute && report.ok && mongoose.connection.readyState === 1) {
    await MigrationRecord.findOneAndUpdate(
      { migrationId: MIGRATION_ID },
      {
        $set: {
          migrationId: MIGRATION_ID,
          description: 'Replace global unique indexes with tenant-scoped compound unique indexes',
          status: 'APPLIED',
          appliedAt: new Date(),
          summary: report,
        },
      },
      { upsert: true }
    ).catch(() => {});
  }

  report.completedAt = new Date().toISOString();
  return report;
}

if (require.main === module) {
  const execute = process.argv.includes('--execute');
  (async () => {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      console.error('MONGODB_URI is required.');
      process.exit(1);
    }
    await mongoose.connect(uri);
    try {
      const res = await runTenantScopedIndexMigration({ execute });
      console.log(JSON.stringify(res, null, 2));
      process.exitCode = res.ok ? 0 : 1;
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error('Migration failed:', err.message);
    process.exit(1);
  });
}

module.exports = { MIGRATION_ID, INDEX_SPECS, runTenantScopedIndexMigration };
