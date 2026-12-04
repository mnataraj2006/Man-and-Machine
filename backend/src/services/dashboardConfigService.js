const mongoose = require('mongoose');
const DashboardConfiguration = require('../models/DashboardConfiguration');
const Branch = require('../models/Branch');
const dashboardCache = require('../utils/dashboardCache');
const { getTenantId, assertSameTenant } = require('../utils/tenantContext');

const { DEFAULT_DASHBOARD_VALUES, DEFAULT_REMINDER_LISTS } = DashboardConfiguration;

const KPI_KEYS = Object.keys(DEFAULT_DASHBOARD_VALUES);
const REMINDER_KEYS = Object.keys(DEFAULT_REMINDER_LISTS);

const REMINDER_WINDOW_FIELD = {
  membershipExpiry: 'daysBefore',
  membershipExpiry7: 'daysBefore',
  pendingBalanceReminder: 'daysBefore',
  pendingBalanceOverdue: 'daysAfter',
  storePendingBalanceUpcomingReminder: 'daysBefore',
  storePendingBalanceOverdueReminder: 'daysAfter',
  memberBirthday: 'daysBefore',
  memberAnniversary: 'daysBefore',
  memberReminder: 'daysBefore',
  generalReminder: 'daysBefore',
  leadReminder: 'daysBefore',
};

const CONFIG_CACHE_TTL_MS = 5 * 60 * 1000;

function createHttpError(message, statusCode = 400, details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (details) err.details = details;
  return err;
}

function getConfigCacheKey(scopeKey) {
  return `admin:config:${scopeKey}`;
}

function invalidateConfigCache(scopeKey) {
  dashboardCache.invalidatePrefix(`admin:config:${scopeKey}`);
  dashboardCache.invalidateAdminDashboards();
}

/**
 * Resolves and strictly enforces branch isolation for Value Configuration.
 * - Branch-level ADMIN (reqUser.branchId != null) can ONLY access their own branch.
 * - HQ ADMIN (reqUser.branchId == null) can access GLOBAL (null) or any valid branchId.
 */
async function resolveAuthorizedBranchScope(reqUser, requestedBranchId = null, { allowReadStaff = false } = {}) {
  const allowedRoles = allowReadStaff
    ? ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT']
    : ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'BRANCH_MANAGER'];
  if (!reqUser || !allowedRoles.includes(reqUser.role)) {
    throw createHttpError('Forbidden: Only authorized administrators can access Value Configuration.', 403);
  }

  const tenantIdStr = getTenantId(reqUser);
  const tenantObjectId = tenantIdStr && mongoose.Types.ObjectId.isValid(tenantIdStr)
    ? new mongoose.Types.ObjectId(tenantIdStr)
    : null;
  const scopePrefix = tenantIdStr ? `${tenantIdStr}:` : '';

  const adminBranchRaw = reqUser.branchId?._id || reqUser.branchId || null;
  const adminBranchStr = adminBranchRaw ? String(adminBranchRaw) : null;

  const hasExplicitRequest =
    requestedBranchId !== undefined &&
    requestedBranchId !== null &&
    requestedBranchId !== '' &&
    requestedBranchId !== 'ALL' &&
    requestedBranchId !== 'all';

  if (adminBranchStr) {
    if (hasExplicitRequest && String(requestedBranchId) !== adminBranchStr) {
      throw createHttpError(
        'Forbidden: Branch administrators cannot view or modify another branch configuration.',
        403
      );
    }
    return {
      tenantId: tenantObjectId,
      branchId: new mongoose.Types.ObjectId(adminBranchStr),
      scopeKey: `${scopePrefix}${adminBranchStr}`,
      isBranchRestricted: true,
    };
  }

  // HQ / multi-branch admin
  if (!hasExplicitRequest) {
    return {
      tenantId: tenantObjectId,
      branchId: null,
      scopeKey: `${scopePrefix}GLOBAL`,
      isBranchRestricted: false,
    };
  }

  if (!mongoose.Types.ObjectId.isValid(requestedBranchId)) {
    throw createHttpError('Invalid branchId parameter.', 400);
  }

  const branchDoc = await Branch.findById(requestedBranchId).select('tenantId').lean();
  if (!branchDoc) {
    throw createHttpError('Branch not found.', 404);
  }
  if (tenantIdStr) {
    assertSameTenant(tenantIdStr, branchDoc.tenantId, 'Branch');
  }

  const branchStr = String(requestedBranchId);
  return {
    tenantId: tenantObjectId,
    branchId: new mongoose.Types.ObjectId(branchStr),
    scopeKey: `${scopePrefix}${branchStr}`,
    isBranchRestricted: false,
  };
}

function isStrictIntegerInRange(val, min, max) {
  if (typeof val !== 'number' || !Number.isFinite(val) || !Number.isInteger(val)) {
    return false;
  }
  return val >= min && val <= max;
}

function validateAndNormalizePayload(payload, baseConfig = null) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw createHttpError('Configuration payload must be a JSON object.', 400);
  }

  const errors = [];
  const currentValues = baseConfig?.dashboardValues || DEFAULT_DASHBOARD_VALUES;
  const currentReminders = baseConfig?.reminderLists || DEFAULT_REMINDER_LISTS;

  const nextDashboardValues = {};
  for (const key of KPI_KEYS) {
    nextDashboardValues[key] = Boolean(currentValues[key] ?? DEFAULT_DASHBOARD_VALUES[key]);
  }

  if (payload.dashboardValues !== undefined) {
    if (
      !payload.dashboardValues ||
      typeof payload.dashboardValues !== 'object' ||
      Array.isArray(payload.dashboardValues)
    ) {
      errors.push('dashboardValues must be an object.');
    } else {
      for (const [key, val] of Object.entries(payload.dashboardValues)) {
        if (!KPI_KEYS.includes(key)) {
          errors.push(`Unknown dashboard value key: "${key}".`);
          continue;
        }
        if (typeof val !== 'boolean') {
          errors.push(`dashboardValues.${key} must be a boolean.`);
          continue;
        }
        nextDashboardValues[key] = val;
      }
    }
  }

  const nextReminderLists = {};
  for (const key of REMINDER_KEYS) {
    const windowField = REMINDER_WINDOW_FIELD[key];
    const baseItem = currentReminders[key] || DEFAULT_REMINDER_LISTS[key];
    nextReminderLists[key] = {
      enabled: Boolean(baseItem?.enabled ?? DEFAULT_REMINDER_LISTS[key].enabled),
      limit: Number(baseItem?.limit ?? DEFAULT_REMINDER_LISTS[key].limit),
      [windowField]: Number(baseItem?.[windowField] ?? DEFAULT_REMINDER_LISTS[key][windowField]),
    };
  }

  if (payload.reminderLists !== undefined) {
    if (
      !payload.reminderLists ||
      typeof payload.reminderLists !== 'object' ||
      Array.isArray(payload.reminderLists)
    ) {
      errors.push('reminderLists must be an object.');
    } else {
      for (const [key, item] of Object.entries(payload.reminderLists)) {
        if (!REMINDER_KEYS.includes(key)) {
          errors.push(`Unknown reminder list key: "${key}".`);
          continue;
        }
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          errors.push(`reminderLists.${key} must be an object.`);
          continue;
        }

        const windowField = REMINDER_WINDOW_FIELD[key];

        if (item.enabled !== undefined) {
          if (typeof item.enabled !== 'boolean') {
            errors.push(`reminderLists.${key}.enabled must be a boolean.`);
          } else {
            nextReminderLists[key].enabled = item.enabled;
          }
        }

        if (item.limit !== undefined) {
          if (!isStrictIntegerInRange(item.limit, 1, 100)) {
            errors.push(`reminderLists.${key}.limit must be an integer between 1 and 100.`);
          } else {
            nextReminderLists[key].limit = item.limit;
          }
        }

        if (item[windowField] !== undefined) {
          if (!isStrictIntegerInRange(item[windowField], 0, 365)) {
            errors.push(`reminderLists.${key}.${windowField} must be an integer between 0 and 365.`);
          } else {
            nextReminderLists[key][windowField] = item[windowField];
          }
        }
      }
    }
  }

  if (errors.length > 0) {
    throw createHttpError(errors[0], 400, errors);
  }

  const changedKeys = [];
  for (const key of KPI_KEYS) {
    if (Boolean(currentValues[key]) !== Boolean(nextDashboardValues[key])) {
      changedKeys.push(`dashboardValues.${key}`);
    }
  }
  for (const key of REMINDER_KEYS) {
    const windowField = REMINDER_WINDOW_FIELD[key];
    const prev = currentReminders[key] || DEFAULT_REMINDER_LISTS[key];
    const next = nextReminderLists[key];
    if (
      Boolean(prev.enabled) !== Boolean(next.enabled) ||
      Number(prev.limit) !== Number(next.limit) ||
      Number(prev[windowField]) !== Number(next[windowField])
    ) {
      changedKeys.push(`reminderLists.${key}`);
    }
  }

  return {
    dashboardValues: nextDashboardValues,
    reminderLists: nextReminderLists,
    changedKeys,
  };
}

function serializeConfig(doc) {
  const dashboardValues = {};
  for (const key of KPI_KEYS) {
    dashboardValues[key] = Boolean(doc?.dashboardValues?.[key] ?? DEFAULT_DASHBOARD_VALUES[key]);
  }

  const reminderLists = {};
  for (const key of REMINDER_KEYS) {
    const windowField = REMINDER_WINDOW_FIELD[key];
    const src = doc?.reminderLists?.[key] || DEFAULT_REMINDER_LISTS[key];
    reminderLists[key] = {
      enabled: Boolean(src.enabled ?? DEFAULT_REMINDER_LISTS[key].enabled),
      [windowField]: Number(src[windowField] ?? DEFAULT_REMINDER_LISTS[key][windowField]),
      limit: Number(src.limit ?? DEFAULT_REMINDER_LISTS[key].limit),
    };
  }

  return {
    _id: doc?._id || null,
    branchId: doc?.branchId || null,
    scopeKey: doc?.scopeKey || 'GLOBAL',
    dashboardValues,
    reminderLists,
    updatedBy: doc?.updatedBy || null,
    createdAt: doc?.createdAt || null,
    updatedAt: doc?.updatedAt || null,
  };
}

async function getOrCreateConfiguration({ reqUser, requestedBranchId = null }) {
  const { tenantId, branchId, scopeKey, isBranchRestricted } = await resolveAuthorizedBranchScope(
    reqUser,
    requestedBranchId,
    { allowReadStaff: true }
  );

  const cacheKey = getConfigCacheKey(scopeKey);
  const cached = dashboardCache.getCached(cacheKey);
  if (cached) {
    return { config: cached, isBranchRestricted };
  }

  let doc = await DashboardConfiguration.findOne({ scopeKey }).lean();
  if (!doc) {
    doc = await DashboardConfiguration.findOneAndUpdate(
      { scopeKey },
      {
        $setOnInsert: {
          tenantId,
          branchId,
          scopeKey,
          dashboardValues: { ...DEFAULT_DASHBOARD_VALUES },
          reminderLists: JSON.parse(JSON.stringify(DEFAULT_REMINDER_LISTS)),
          updatedBy: reqUser._id || null,
          auditHistory: [
            {
              updatedBy: reqUser._id || null,
              action: 'CREATED_DEFAULT',
              changedKeys: [],
              timestamp: new Date(),
            },
          ],
        },
      },
      { returnDocument: 'after', upsert: true, lean: true }
    );
  }

  const serialized = serializeConfig(doc);
  dashboardCache.setCached(cacheKey, serialized, CONFIG_CACHE_TTL_MS);
  return { config: serialized, isBranchRestricted };
}

async function updateConfiguration({ reqUser, requestedBranchId = null, payload }) {
  const { tenantId, branchId, scopeKey, isBranchRestricted } = await resolveAuthorizedBranchScope(
    reqUser,
    requestedBranchId
  );

  const existing = await DashboardConfiguration.findOne({ scopeKey }).lean();
  const { dashboardValues, reminderLists, changedKeys } = validateAndNormalizePayload(
    payload,
    existing
  );

  const auditEntry = {
    updatedBy: reqUser._id || null,
    action: 'UPDATED',
    changedKeys,
    timestamp: new Date(),
  };

  const doc = await DashboardConfiguration.findOneAndUpdate(
    { scopeKey },
    {
      $set: {
        tenantId,
        branchId,
        scopeKey,
        dashboardValues,
        reminderLists,
        updatedBy: reqUser._id || null,
      },
      $push: {
        auditHistory: {
          $each: [auditEntry],
          $slice: -20,
        },
      },
    },
    { returnDocument: 'after', upsert: true, runValidators: true, lean: true }
  );

  const serialized = serializeConfig(doc);
  invalidateConfigCache(scopeKey);
  dashboardCache.setCached(getConfigCacheKey(scopeKey), serialized, CONFIG_CACHE_TTL_MS);

  return { config: serialized, changedKeys, isBranchRestricted };
}

async function resetConfiguration({ reqUser, requestedBranchId = null }) {
  const { tenantId, branchId, scopeKey, isBranchRestricted } = await resolveAuthorizedBranchScope(
    reqUser,
    requestedBranchId
  );

  const auditEntry = {
    updatedBy: reqUser._id || null,
    action: 'RESET_TO_DEFAULT',
    changedKeys: ['*'],
    timestamp: new Date(),
  };

  const doc = await DashboardConfiguration.findOneAndUpdate(
    { scopeKey },
    {
      $set: {
        tenantId,
        branchId,
        scopeKey,
        dashboardValues: { ...DEFAULT_DASHBOARD_VALUES },
        reminderLists: JSON.parse(JSON.stringify(DEFAULT_REMINDER_LISTS)),
        updatedBy: reqUser._id || null,
      },
      $push: {
        auditHistory: {
          $each: [auditEntry],
          $slice: -20,
        },
      },
    },
    { returnDocument: 'after', upsert: true, runValidators: true, lean: true }
  );

  const serialized = serializeConfig(doc);
  invalidateConfigCache(scopeKey);
  dashboardCache.setCached(getConfigCacheKey(scopeKey), serialized, CONFIG_CACHE_TTL_MS);

  return { config: serialized, isBranchRestricted };
}

module.exports = {
  KPI_KEYS,
  REMINDER_KEYS,
  REMINDER_WINDOW_FIELD,
  DEFAULT_DASHBOARD_VALUES,
  DEFAULT_REMINDER_LISTS,
  resolveAuthorizedBranchScope,
  validateAndNormalizePayload,
  getOrCreateConfiguration,
  updateConfiguration,
  resetConfiguration,
};
