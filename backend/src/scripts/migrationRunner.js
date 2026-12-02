const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const MigrationRecord = require('../models/MigrationRecord');
const BiometricDevice = require('../models/BiometricDevice');
const Tenant = require('../models/Tenant');
const saasSubscriptionService = require('../services/saasSubscriptionService');
const entitlementService = require('../services/saasUsageEntitlementService');

const MIGRATIONS = [
  {
    id: '20261202_01_biometric_tenant_serial_index',
    description: 'Safely replace global serialNumber_1 unique index with tenant-scoped { tenantId: 1, serialNumber: 1 }',
    run: async ({ dryRun }) => {
      const col = BiometricDevice.collection;
      const indexes = await col.indexes().catch(() => []);
      const hasLegacyGlobal = indexes.some((idx) => idx.name === 'serialNumber_1' && idx.unique);

      // Check for duplicate (tenantId, serialNumber) before creating tenant-scoped unique index
      const dups = await BiometricDevice.aggregate([
        { $group: { _id: { tenantId: '$tenantId', serialNumber: '$serialNumber' }, count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
      ]);

      if (dups.length > 0) {
        throw new Error(`Duplicate (tenantId, serialNumber) found (${dups.length} group(s)). Resolve before migrating index.`);
      }

      if (!dryRun) {
        if (hasLegacyGlobal) {
          await col.dropIndex('serialNumber_1');
        }
        await col.createIndex({ tenantId: 1, serialNumber: 1 }, { unique: true, background: true });
      }

      return { hasLegacyGlobal, duplicateGroups: dups.length, dryRun };
    },
  },
  {
    id: '20261202_02_ensure_saas_default_plans',
    description: 'Idempotently seed default SaaS subscription plans if none exist',
    run: async ({ dryRun }) => {
      const SaasPlan = require('../models/SaasPlan');
      const existing = await SaasPlan.countDocuments();
      if (!dryRun && existing === 0) {
        await saasSubscriptionService.ensureDefaultPlans();
      }
      return { existingPlansBefore: existing, dryRun };
    },
  },
  {
    id: '20261202_03_reconcile_tenant_usage_counters',
    description: 'Reconcile TenantUsageCounter documents for all active tenants',
    run: async ({ dryRun }) => {
      const tenants = await Tenant.find({ status: 'ACTIVE' }).select('_id').lean();
      let reconciled = 0;
      if (!dryRun) {
        for (const t of tenants) {
          await entitlementService.reconcileTenantUsage(t._id);
          reconciled += 1;
        }
      }
      return { activeTenants: tenants.length, reconciled, dryRun };
    },
  },
];

async function runMigrations({ dryRun = false, targetId = '' } = {}) {
  const results = [];
  for (const m of MIGRATIONS) {
    if (targetId && m.id !== targetId) continue;

    const alreadyDone = await MigrationRecord.findOne({
      migrationId: m.id,
      status: 'COMPLETED',
      dryRun: false,
    }).lean();

    if (alreadyDone && !dryRun) {
      results.push({ migrationId: m.id, skipped: true, reason: 'ALREADY_COMPLETED' });
      continue;
    }

    const start = Date.now();
    try {
      const summary = await m.run({ dryRun });
      const durationMs = Date.now() - start;
      if (!dryRun) {
        await MigrationRecord.findOneAndUpdate(
          { migrationId: m.id },
          {
            $set: {
              description: m.description,
              status: 'COMPLETED',
              dryRun: false,
              executedAt: new Date(),
              durationMs,
              summary,
              errorMessage: '',
            },
          },
          { upsert: true, returnDocument: 'after' }
        );
      }
      results.push({ migrationId: m.id, status: 'COMPLETED', dryRun, durationMs, summary });
    } catch (err) {
      const durationMs = Date.now() - start;
      if (!dryRun) {
        await MigrationRecord.findOneAndUpdate(
          { migrationId: m.id },
          {
            $set: {
              description: m.description,
              status: 'FAILED',
              dryRun: false,
              executedAt: new Date(),
              durationMs,
              errorMessage: err.message,
            },
          },
          { upsert: true }
        );
      }
      results.push({ migrationId: m.id, status: 'FAILED', dryRun, error: err.message });
      throw err;
    }
  }
  return results;
}

if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run');
  const idArg = process.argv.find((a) => a.startsWith('--id='));
  const targetId = idArg ? idArg.split('=')[1] : '';

  connectDB()
    .then(() => runMigrations({ dryRun, targetId }))
    .then((res) => {
      console.log('Migration run finished:', JSON.stringify(res, null, 2));
      return mongoose.disconnect();
    })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Migration failed:', err.message);
      process.exit(1);
    });
}

module.exports = {
  MIGRATIONS,
  runMigrations,
};
