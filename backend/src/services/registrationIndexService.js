const Branch = require('../models/Branch');
const FinanceConfig = require('../models/FinanceConfig');
const SmsSettings = require('../models/SmsSettings');
const TenantUsageCounter = require('../models/TenantUsageCounter');

const sameKey = (a = {}, b = {}) =>
  JSON.stringify(Object.entries(a)) === JSON.stringify(Object.entries(b));

async function safeDropLegacyUniqueIndex(col, indexName) {
  const indexes = await col.indexes().catch(() => []);
  const target = indexes.find((idx) => idx.name === indexName && idx.unique);
  if (!target) return false;
  await col.dropIndex(indexName);
  return true;
}

async function ensureRegistrationMultiTenantIndexes({ logger = console } = {}) {
  const actions = [];

  // 1. Branches: ensure tenant-scoped branchCode unique & non-unique city index, then drop legacy global/city unique indexes
  try {
    const branchCol = Branch.collection;
    const branchIndexes = await branchCol.indexes().catch(() => []);
    const hasBranchCodeIdx = branchIndexes.some(
      (i) => i.unique && sameKey(i.key, { tenantId: 1, branchCode: 1 })
    );
    if (!hasBranchCodeIdx) {
      await branchCol.createIndex(
        { tenantId: 1, branchCode: 1 },
        {
          unique: true,
          partialFilterExpression: { branchCode: { $type: 'string', $gt: '' } },
          background: true,
        }
      );
      actions.push('branches:created_tenantId_branchCode_unique');
    }

    for (const legacyName of ['city_1', 'tenantId_1_city_1', 'code_1', 'name_1']) {
      if (await safeDropLegacyUniqueIndex(branchCol, legacyName)) {
        actions.push(`branches:dropped_${legacyName}`);
      }
    }

    const updatedBranchIndexes = await branchCol.indexes().catch(() => []);
    const hasTenantCityIdx = updatedBranchIndexes.some(
      (i) => !i.unique && sameKey(i.key, { tenantId: 1, city: 1 })
    );
    if (!hasTenantCityIdx) {
      await branchCol.createIndex({ tenantId: 1, city: 1 }, { background: true });
      actions.push('branches:created_tenantId_city');
    }
  } catch (err) {
    logger.warn?.(`⚠️ [IndexReconcile] Branch index check warning: ${err.message}`);
  }

  // 2. FinanceConfig: ensure { tenantId: 1, key: 1 } unique, then drop legacy global key_1 unique
  try {
    const fcCol = FinanceConfig.collection;
    const fcIndexes = await fcCol.indexes().catch(() => []);
    const hasCompound = fcIndexes.some(
      (i) => i.unique && sameKey(i.key, { tenantId: 1, key: 1 })
    );
    if (!hasCompound) {
      await fcCol.createIndex({ tenantId: 1, key: 1 }, { unique: true, background: true });
      actions.push('financeconfigs:created_tenantId_key_unique');
    }
    if (await safeDropLegacyUniqueIndex(fcCol, 'key_1')) {
      actions.push('financeconfigs:dropped_key_1');
    }
  } catch (err) {
    logger.warn?.(`⚠️ [IndexReconcile] FinanceConfig index check warning: ${err.message}`);
  }

  // 3. SmsSettings: ensure { tenantId: 1, scopeKey: 1 } unique, then drop legacy global scopeKey_1 unique
  try {
    const smsCol = SmsSettings.collection;
    const smsIndexes = await smsCol.indexes().catch(() => []);
    const hasCompound = smsIndexes.some(
      (i) => i.unique && sameKey(i.key, { tenantId: 1, scopeKey: 1 })
    );
    if (!hasCompound) {
      await smsCol.createIndex({ tenantId: 1, scopeKey: 1 }, { unique: true, background: true });
      actions.push('smssettings:created_tenantId_scopeKey_unique');
    }
    if (await safeDropLegacyUniqueIndex(smsCol, 'scopeKey_1')) {
      actions.push('smssettings:dropped_scopeKey_1');
    }
  } catch (err) {
    logger.warn?.(`⚠️ [IndexReconcile] SmsSettings index check warning: ${err.message}`);
  }

  // 4. TenantUsageCounter: ensure { tenantId: 1 } unique
  try {
    const usageCol = TenantUsageCounter.collection;
    const usageIndexes = await usageCol.indexes().catch(() => []);
    const hasTenantIdx = usageIndexes.some((i) => i.unique && sameKey(i.key, { tenantId: 1 }));
    if (!hasTenantIdx) {
      await usageCol.createIndex({ tenantId: 1 }, { unique: true, background: true });
      actions.push('tenantusagecounters:created_tenantId_unique');
    }
  } catch (err) {
    logger.warn?.(`⚠️ [IndexReconcile] TenantUsageCounter index check warning: ${err.message}`);
  }

  if (actions.length > 0) {
    logger.info?.(`🔧 [IndexReconcile] Applied registration index updates: ${actions.join(', ')}`);
  }

  return { actions };
}

if (require.main === module) {
  require('dotenv').config();
  const mongoose = require('mongoose');
  const connectDB = require('../config/db');
  connectDB()
    .then(() => ensureRegistrationMultiTenantIndexes())
    .then((res) => {
      console.log(JSON.stringify({ success: true, ...res }, null, 2));
      return mongoose.disconnect();
    })
    .catch((err) => {
      console.error('Failed to reconcile registration indexes:', err.message);
      process.exit(1);
    });
}

module.exports = {
  ensureRegistrationMultiTenantIndexes,
};
