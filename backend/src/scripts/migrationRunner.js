const path = require('path');
const os = require('os');
const crypto = require('crypto');
if (process.env.NODE_ENV !== 'test') require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const MigrationRecord = require('../models/MigrationRecord');
const SchedulerLock = require('../models/SchedulerLock');
const BiometricDevice = require('../models/BiometricDevice');
const Branch = require('../models/Branch');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const ClientSequence = require('../models/ClientSequence');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const Tenant = require('../models/Tenant');
const saasSubscriptionService = require('../services/saasSubscriptionService');
const entitlementService = require('../services/saasUsageEntitlementService');
const WebsiteContent = require('../models/WebsiteContent');

const MIGRATION_LOCK_KEY = 'DATABASE_MIGRATION_RUNNER';
const MIGRATION_INSTANCE_ID = `${os.hostname()}-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;

const MIGRATIONS = [
  {
    id: '20261204_01_tenant_website_content_index',
    description: 'Replace WebsiteContent global key uniqueness with tenant-qualified key uniqueness after reporting ownership conflicts',
    run: async ({ dryRun }) => {
      const col = WebsiteContent.collection;
      const docs = await col.find({}).toArray();
      const unresolved = docs.filter((d) => !d.tenantId).map((d) => ({ id: String(d._id), key: d.key || 'main' }));
      const duplicateGroups = await col.aggregate([
        { $match: { tenantId: { $type: 'objectId' } } },
        { $group: { _id: { tenantId: '$tenantId', key: '$key' }, count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
      ]).toArray();
      if (duplicateGroups.length) {
        throw new Error(`Duplicate tenant website content keys found (${duplicateGroups.length} groups). Resolve before index migration.`);
      }
      const indexes = await col.indexes().catch(() => []);
      const globalUnique = indexes.find((i) => i.name === 'key_1' && i.unique);
      if (unresolved.length) {
        return { documentsInspected: docs.length, unresolved, duplicateGroups, droppedGlobalIndex: false, tenantIndexEnsured: false, dryRun, mutated: false, blocked: 'EXPLICIT_TENANT_MAPPING_REQUIRED' };
      }
      if (!dryRun) {
        if (globalUnique) await col.dropIndex('key_1');
        await col.createIndex({ tenantId: 1, key: 1 }, { unique: true, partialFilterExpression: { tenantId: { $type: 'objectId' } }, background: true });
      }
      return { documentsInspected: docs.length, unresolved, duplicateGroups, droppedGlobalIndex: Boolean(globalUnique && !dryRun), tenantIndexEnsured: !dryRun, dryRun, mutated: !dryRun };
    },
  },
  {
    id: '20261204_02_unowned_branch_review',
    description: 'Report unowned legacy branches and dependency counts without assigning or mutating ownership',
    run: async ({ dryRun }) => {
      const docs = await Branch.collection.find({ $or: [{ tenantId: null }, { tenantId: { $exists: false } }] }).toArray();
      const dependencies = [];
      for (const b of docs) {
        const item = { branchId: String(b._id), name: b.name, city: b.city, dependents: {} };
        for (const [modelName, field] of [
          ['User', 'branchId'], ['ClientProfile', 'branchId'], ['Membership', 'branchId'],
          ['MembershipPlan', 'branchId'], ['Payment', 'branchId'], ['Invoice', 'branchId'],
          ['Attendance', 'branchId'], ['Employee', 'branchId'], ['TrainerProfile', 'branchId'],
          ['BiometricDevice', 'branchId'], ['BiometricUserMapping', 'branchId'], ['BiometricEnrollment', 'branchId'],
        ]) {
          try {
            const Model = mongoose.models[modelName] || require(`../models/${modelName}`);
            item.dependents[modelName] = await Model.countDocuments({ [field]: b._id });
          } catch { item.dependents[modelName] = null; }
        }
        dependencies.push(item);
      }
      return { unownedBranches: dependencies, dryRun, mutated: false, note: 'No ownership is inferred. Use migrateLegacyBranchOwnership.js with explicit reviewed mappings.' };
    },
  },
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
  {
    id: '20261203_01_branch_code_backfill_and_city_index',
    description: 'Backfill branchCode, enforce tenant-scoped branchCode uniqueness, and drop legacy city unique index',
    run: async ({ dryRun }) => {
      const col = Branch.collection;
      const branches = await col.find({}).toArray();
      const usedByTenant = new Map();
      let backfilled = 0;

      for (const b of branches) {
        const tKey = String(b.tenantId || 'global');
        if (!usedByTenant.has(tKey)) usedByTenant.set(tKey, new Set());
        const existingCode = String(b.branchCode || b.code || '').trim().toUpperCase();
        if (existingCode) usedByTenant.get(tKey).add(existingCode);
      }

      for (const b of branches) {
        const tKey = String(b.tenantId || 'global');
        const set = usedByTenant.get(tKey);
        let targetCode = String(b.branchCode || b.code || '').trim().toUpperCase();
        if (!targetCode) {
          let seq = 1;
          do {
            targetCode = `BR${String(seq).padStart(2, '0')}`;
            seq += 1;
          } while (set.has(targetCode));
          set.add(targetCode);
        }
        if (b.branchCode !== targetCode || (!b.code && targetCode)) {
          backfilled += 1;
          if (!dryRun) {
            await col.updateOne(
              { _id: b._id },
              { $set: { branchCode: targetCode, ...(b.code ? {} : { code: targetCode }) } }
            );
          }
        }
      }

      const indexes = await col.indexes().catch(() => []);
      const hasLegacyCity = indexes.some((i) => i.name === 'city_1' && i.unique);
      const hasLegacyTenantCity = indexes.some((i) => i.name === 'tenantId_1_city_1' && i.unique);

      if (!dryRun) {
        await col.createIndex(
          { tenantId: 1, branchCode: 1 },
          { unique: true, partialFilterExpression: { branchCode: { $type: 'string', $gt: '' } }, background: true }
        );
        if (hasLegacyCity) await col.dropIndex('city_1');
        if (hasLegacyTenantCity) await col.dropIndex('tenantId_1_city_1');
        await col.createIndex({ tenantId: 1, city: 1 }, { background: true });
      }

      return { branchesInspected: branches.length, backfilled, hasLegacyCity, hasLegacyTenantCity, dryRun };
    },
  },
  {
    id: '20261203_02_tenant_scoped_client_sequence',
    description: 'Initialize tenant-scoped ClientSequence counters from highest historical MM###### and EMP### IDs without resetting',
    run: async ({ dryRun }) => {
      const clients = await ClientProfile.collection.find({}, { projection: { tenantId: 1, clientId: 1 } }).toArray();
      const employees = await Employee.collection.find({}, { projection: { tenantId: 1, employeeId: 1 } }).toArray();
      const maxClientByTenant = new Map();
      const maxEmpByTenant = new Map();
      const malformed = [];

      for (const c of clients) {
        if (!c.tenantId || !c.clientId) continue;
        const m = String(c.clientId).match(/^MM(\d+)$/i);
        if (!m) {
          malformed.push({ model: 'ClientProfile', id: String(c._id), value: c.clientId });
          continue;
        }
        const tKey = String(c.tenantId);
        const num = Number(m[1]);
        maxClientByTenant.set(tKey, Math.max(maxClientByTenant.get(tKey) || 0, num));
      }

      for (const e of employees) {
        if (!e.tenantId || !e.employeeId) continue;
        const m = String(e.employeeId).match(/^EMP(\d+)$/i);
        if (!m) {
          malformed.push({ model: 'Employee', id: String(e._id), value: e.employeeId });
          continue;
        }
        const tKey = String(e.tenantId);
        const num = Number(m[1]);
        maxEmpByTenant.set(tKey, Math.max(maxEmpByTenant.get(tKey) || 0, num));
      }

      let initialized = 0;
      if (!dryRun) {
        for (const [tKey, maxVal] of maxClientByTenant.entries()) {
          await ClientSequence.collection.updateOne(
            { _id: `${tKey}:client` },
            {
              $max: { sequence: maxVal },
              $setOnInsert: { tenantId: new mongoose.Types.ObjectId(tKey), sequenceKey: 'client' },
            },
            { upsert: true }
          );
          initialized += 1;
        }
        for (const [tKey, maxVal] of maxEmpByTenant.entries()) {
          await ClientSequence.collection.updateOne(
            { _id: `${tKey}:employee` },
            {
              $max: { sequence: maxVal },
              $setOnInsert: { tenantId: new mongoose.Types.ObjectId(tKey), sequenceKey: 'employee' },
            },
            { upsert: true }
          );
          initialized += 1;
        }
      }

      return {
        tenantsWithClients: maxClientByTenant.size,
        tenantsWithEmployees: maxEmpByTenant.size,
        initialized,
        malformedCount: malformed.length,
        dryRun,
      };
    },
  },
  {
    id: '20261203_03_replace_legacy_global_unique_indexes',
    description: 'Verify tenant-scoped compound unique indexes and drop safe legacy global unique indexes (retaining admsbridgestates.bridgeId_1)',
    run: async ({ dryRun }) => {
      const targets = [
        { model: 'ClientProfile', legacyIndex: 'clientId_1', replacement: { tenantId: 1, clientId: 1 } },
        { model: 'Employee', legacyIndex: 'employeeId_1', replacement: { tenantId: 1, employeeId: 1 } },
        { model: 'Invoice', legacyIndex: 'invoiceNumber_1', replacement: { tenantId: 1, invoiceNumber: 1 } },
        { model: 'Payment', legacyIndex: 'receiptNumber_1', replacement: { tenantId: 1, receiptNumber: 1 } },
        { model: 'Expense', legacyIndex: 'expenseNumber_1', replacement: { tenantId: 1, expenseNumber: 1 } },
        { model: 'Exercise', legacyIndex: 'name_1', replacement: { tenantId: 1, name: 1 } },
        { model: 'FinanceConfig', legacyIndex: 'key_1', replacement: { tenantId: 1, key: 1 } },
        { model: 'FinanceCounter', legacyIndex: 'key_1', replacement: { tenantId: 1, key: 1 } },
        { model: 'SmsSettings', legacyIndex: 'scopeKey_1', replacement: { tenantId: 1, scopeKey: 1 } },
        { model: 'WhatsAppAutomation', legacyIndex: 'key_1', replacement: { tenantId: 1, key: 1 } },
        { model: 'WhatsAppTemplate', legacyIndex: 'name_1_language_1', replacement: { tenantId: 1, name: 1, language: 1 } },
      ];

      const inspected = [];
      for (const t of targets) {
        const Model = mongoose.models[t.model] || require(`../models/${t.model}`);
        const col = Model.collection;
        const indexes = await col.indexes().catch(() => []);
        const hasLegacy = indexes.some((i) => i.name === t.legacyIndex && i.unique);
        const hasReplacement = indexes.some(
          (i) => i.unique && JSON.stringify(Object.entries(i.key)) === JSON.stringify(Object.entries(t.replacement))
        );
        if (!dryRun && hasLegacy && hasReplacement) {
          await col.dropIndex(t.legacyIndex);
        }
        inspected.push({ model: t.model, hasLegacy, hasReplacement, dropped: !dryRun && hasLegacy && hasReplacement });
      }
      return { inspected, retainedGlobal: ['admsbridgestates.bridgeId_1'], dryRun };
    },
  },
  {
    id: '20261203_04_biometric_enrollment_partial_unique',
    description: 'Enforce partial unique indexes on BiometricEnrollment after verifying zero duplicates',
    run: async ({ dryRun }) => {
      const col = BiometricEnrollment.collection;
      const dupClients = await col
        .aggregate([
          { $match: { clientProfileId: { $type: 'objectId' } } },
          { $group: { _id: { clientProfileId: '$clientProfileId', branchId: '$branchId' }, count: { $sum: 1 } } },
          { $match: { count: { $gt: 1 } } },
        ])
        .toArray();
      if (dupClients.length > 0) {
        throw new Error(`Duplicate BiometricEnrollment (clientProfileId, branchId) found (${dupClients.length}). Manual resolution required.`);
      }

      const indexes = await col.indexes().catch(() => []);
      const nonUniqueLegacy = indexes.find((i) => i.name === 'clientProfileId_1_branchId_1' && !i.unique);
      if (!dryRun) {
        if (nonUniqueLegacy) await col.dropIndex('clientProfileId_1_branchId_1');
        await col.createIndex(
          { clientProfileId: 1, branchId: 1 },
          { unique: true, partialFilterExpression: { clientProfileId: { $type: 'objectId' } }, background: true }
        );
        await col.createIndex(
          { employeeId: 1, branchId: 1 },
          { unique: true, partialFilterExpression: { employeeId: { $type: 'objectId' } }, background: true }
        );
        await col.createIndex(
          { trainerProfileId: 1, branchId: 1 },
          { unique: true, partialFilterExpression: { trainerProfileId: { $type: 'objectId' } }, background: true }
        );
      }
      return { duplicateGroups: dupClients.length, hadNonUniqueLegacy: Boolean(nonUniqueLegacy), dryRun };
    },
  },
  {
    id: '20261203_05_billing_environment_backfill',
    description: 'Backfill missing environment field on SaaS billing collections without classifying unknown historical records as LIVE',
    run: async ({ dryRun }) => {
      const SaasPayment = require('../models/SaasPayment');
      const SaasInvoice = require('../models/SaasInvoice');
      const SaasWebhookEvent = require('../models/SaasWebhookEvent');
      const PendingGymRegistration = require('../models/PendingGymRegistration');
      const models = [
        { name: 'SaasPayment', col: SaasPayment.collection },
        { name: 'SaasInvoice', col: SaasInvoice.collection },
        { name: 'SaasWebhookEvent', col: SaasWebhookEvent.collection },
        { name: 'PendingGymRegistration', col: PendingGymRegistration.collection },
      ];
      const summary = {};
      for (const m of models) {
        const missing = await m.col.countDocuments({ environment: { $exists: false } });
        if (!dryRun && missing > 0) {
          await m.col.updateMany({ environment: { $exists: false } }, { $set: { environment: 'UNKNOWN' } });
        }
        summary[m.name] = { missingEnvironment: missing, backfilledTo: dryRun ? 'DRY_RUN' : 'UNKNOWN' };
      }
      return { summary, dryRun };
    },
  },
  {
    id: '20261203_06_phase3_1_financial_indexes',
    description: 'Create Phase 3.1 idempotency, outbox, refund, and payment idempotency indexes',
    run: async ({ dryRun }) => {
      const Payment = require('../models/Payment');
      const IdempotencyRecord = require('../models/IdempotencyRecord');
      const OutboxEvent = require('../models/OutboxEvent');
      const RefundRecord = require('../models/RefundRecord');

      if (!dryRun) {
        await Payment.collection.createIndex(
          { tenantId: 1, idempotencyKey: 1 },
          { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } }, background: true }
        );
        await IdempotencyRecord.collection.createIndex(
          { tenantId: 1, operationType: 1, idempotencyKey: 1 },
          { unique: true, background: true }
        );
        await OutboxEvent.collection.createIndex(
          { tenantId: 1, eventType: 1, idempotencyKey: 1 },
          { unique: true, background: true }
        );
        await OutboxEvent.collection.createIndex({ status: 1, nextRetryAt: 1 }, { background: true });
        await RefundRecord.collection.createIndex({ tenantId: 1, refundNumber: 1 }, { unique: true, background: true });
        await RefundRecord.collection.createIndex(
          { tenantId: 1, idempotencyKey: 1 },
          { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } }, background: true }
        );
      }
      return { indexesRegistered: 6, dryRun };
    },
  },
  {
    id: '20261203_07_phase4_identity_rbac_indexes',
    description: 'Create Phase 4 CustomRole and StaffInvitation indexes',
    run: async ({ dryRun }) => {
      const CustomRole = require('../models/CustomRole');
      const StaffInvitation = require('../models/StaffInvitation');
      if (!dryRun) {
        await CustomRole.collection.createIndex({ tenantId: 1, name: 1 }, { unique: true, background: true });
        await StaffInvitation.collection.createIndex({ tokenHash: 1 }, { unique: true, background: true });
        await StaffInvitation.collection.createIndex({ tenantId: 1, email: 1, status: 1 }, { background: true });
      }
      return { indexesRegistered: 3, dryRun };
    },
  },
  {
    id: '20261203_08_phase8_biometric_multi_device_index',
    description: 'Replace unique branchId_1_devicePurpose_1 index with non-unique index to support multiple entrance/exit devices per branch',
    run: async ({ dryRun }) => {
      const col = BiometricDevice.collection;
      const indexes = await col.indexes().catch(() => []);
      const legacyUnique = indexes.find((i) => i.name === 'branchId_1_devicePurpose_1' && i.unique);
      if (!dryRun) {
        if (legacyUnique) await col.dropIndex('branchId_1_devicePurpose_1');
        await col.createIndex({ branchId: 1, devicePurpose: 1 }, { background: true });
      }
      return { hadLegacyUnique: Boolean(legacyUnique), dryRun };
    },
  },
];

async function runMigrations({ dryRun = false, targetId = '' } = {}) {
  const lock = await SchedulerLock.acquireLock(MIGRATION_LOCK_KEY, MIGRATION_INSTANCE_ID, 300000);
  if (!lock) {
    throw new Error('Another migration process currently holds DATABASE_MIGRATION_RUNNER lock.');
  }
  const results = [];
  try {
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
        if (!dryRun && summary?.blocked) {
          results.push({ migrationId: m.id, status: 'BLOCKED', dryRun, summary });
          continue;
        }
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
  } finally {
    await SchedulerLock.releaseLock(MIGRATION_LOCK_KEY, MIGRATION_INSTANCE_ID, lock.fencingToken).catch(() => {});
  }
}

if (require.main === module) {
  const applyMode = process.argv.includes('--apply');
  const dryRun = !applyMode || process.argv.includes('--dry-run');
  const mongoUri = process.env.MONGODB_URI || '';
  const mongoHost = (() => { try { return new URL(mongoUri).hostname; } catch { return ''; } })();
  const isLocalMongo = ['127.0.0.1', 'localhost'].includes(mongoHost);
  if (!mongoUri || !process.env.MONGODB_DB_NAME) {
    console.error('Refusing migration without explicit MONGODB_URI and MONGODB_DB_NAME.');
    process.exit(1);
  }
  if (!dryRun && (process.env.NODE_ENV === 'production' || !isLocalMongo) && !process.argv.includes('--confirm-production')) {
    console.error('Refusing remote/production migration without explicit --apply --confirm-production flags.');
    process.exit(1);
  }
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
