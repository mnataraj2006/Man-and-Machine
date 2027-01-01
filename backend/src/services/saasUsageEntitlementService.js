const mongoose = require('mongoose');
const SaasSubscription = require('../models/SaasSubscription');
const SaasPlan = require('../models/SaasPlan');
const SaasFeature = require('../models/SaasFeature');
const Tenant = require('../models/Tenant');
const { runWithOptionalTransaction } = require('../utils/membershipSync');
const TenantUsageCounter = require('../models/TenantUsageCounter');
const QuotaReservation = require('../models/QuotaReservation');
const ClientProfile = require('../models/ClientProfile');
const Membership = require('../models/Membership');
const Branch = require('../models/Branch');
const Employee = require('../models/Employee');
const User = require('../models/User');
const BiometricDevice = require('../models/BiometricDevice');
const AccessController = require('../models/AccessController');
const PlatformSettings = require('../models/PlatformSettings');

const FEATURE_CATALOG = [
  {
    key: 'GYM_ADMINISTRATION',
    displayName: 'Gym Administration',
    description: 'Core gym admin portal, operational dashboard, and tenant configuration.',
    category: 'Gym Administration',
    configType: 'BOOLEAN',
    dependsOn: [],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: true,
    sortOrder: 1,
  },
  {
    key: 'CLIENT_MANAGEMENT',
    displayName: 'Member Management & CRM',
    description: 'Staff-managed member directory, walk-in registration, and client profiles.',
    category: 'Member & Membership Management',
    configType: 'QUOTA',
    dependsOn: ['GYM_ADMINISTRATION'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: true,
    sortOrder: 2,
  },
  {
    key: 'MEMBERSHIP_MANAGEMENT',
    displayName: 'Membership Plans & Renewals',
    description: 'Gym-level membership plans, assignments, renewals, freezes, and eligibility.',
    category: 'Member & Membership Management',
    configType: 'BOOLEAN',
    dependsOn: ['CLIENT_MANAGEMENT'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: true,
    sortOrder: 3,
  },
  {
    key: 'ATTENDANCE_TRACKING',
    displayName: 'Attendance Tracking',
    description: 'Daily member & staff check-ins, attendance logs, and presence analytics.',
    category: 'Biometrics & Attendance',
    configType: 'BOOLEAN',
    dependsOn: ['CLIENT_MANAGEMENT'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 4,
  },
  {
    key: 'BIOMETRIC_INTEGRATION',
    displayName: 'Biometric ADMS & Access Control',
    description: 'eSSL/ZKTeco ADMS device sync, enrollment, and door relay access gating.',
    category: 'Biometrics & Attendance',
    configType: 'QUOTA',
    dependsOn: ['ATTENDANCE_TRACKING'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 5,
  },
  {
    key: 'MIGRATION_CENTER',
    displayName: 'Migration Center & Bulk Import',
    description: 'Guided gym migration from Excel/CSV exports and existing biometric devices with identity preservation.',
    category: 'Core Operations',
    configType: 'BOOLEAN',
    dependsOn: ['CLIENT_MANAGEMENT'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 5,
  },
  {
    key: 'FINANCIAL_ANALYTICS',
    displayName: 'Finance, Invoices & Expenses',
    description: 'Member GST invoicing, payments, instant cash collection, and expense ledger.',
    category: 'Finance & Billing',
    configType: 'BOOLEAN',
    dependsOn: ['MEMBERSHIP_MANAGEMENT'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 6,
  },
  {
    key: 'EMPLOYEE_MANAGEMENT',
    displayName: 'Employee & Staff Directory',
    description: 'Manage non-trainer gym staff, invitations, and role permissions.',
    category: 'Staff & Trainer Management',
    configType: 'QUOTA',
    dependsOn: ['GYM_ADMINISTRATION'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 7,
  },
  {
    key: 'TRAINER_MANAGEMENT',
    displayName: 'Trainer & Coaching Operations',
    description: 'Trainer profiles, client assignments, appointments, and session tracking.',
    category: 'Staff & Trainer Management',
    configType: 'QUOTA',
    dependsOn: ['GYM_ADMINISTRATION'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 8,
  },
  {
    key: 'CLIENT_LOGIN',
    displayName: 'Member Login & Credentials',
    description: 'Allow members to receive login accounts, activate credentials, and sign in.',
    category: 'Member & Membership Management',
    configType: 'BOOLEAN',
    dependsOn: ['CLIENT_MANAGEMENT'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 9,
  },
  {
    key: 'CLIENT_PORTAL',
    displayName: 'Member Web Portal',
    description: 'Member-facing dashboard for attendance, memberships, workouts, and payments.',
    category: 'Member & Membership Management',
    configType: 'BOOLEAN',
    dependsOn: ['CLIENT_LOGIN'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 10,
  },
  {
    key: 'CLIENT_SELF_REGISTRATION',
    displayName: 'Member Public Self-Registration',
    description: 'Allow new members to discover and join this gym via public GymOS signup.',
    category: 'Member & Membership Management',
    configType: 'BOOLEAN',
    dependsOn: ['CLIENT_LOGIN', 'CLIENT_PORTAL'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 11,
  },
  {
    key: 'WORKOUT_MANAGEMENT',
    displayName: 'Workout Plans & Sessions',
    description: 'Exercise library, structured workout programs, and session logging.',
    category: 'Staff & Trainer Management',
    configType: 'BOOLEAN',
    dependsOn: ['TRAINER_MANAGEMENT'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 12,
  },
  {
    key: 'DIET_MANAGEMENT',
    displayName: 'Diet & Nutrition Plans',
    description: 'Nutrition plans and meal tracking (not yet implemented in application code).',
    category: 'Member & Membership Management',
    configType: 'BOOLEAN',
    dependsOn: ['CLIENT_MANAGEMENT'],
    conflictsWith: [],
    supportedByCode: false,
    isActive: false,
    isSystemCore: false,
    sortOrder: 13,
  },
  {
    key: 'FITNESS_PROGRESS',
    displayName: 'Fitness Progress Tracking',
    description: 'Body measurements, weight, and strength progression history.',
    category: 'Member & Membership Management',
    configType: 'BOOLEAN',
    dependsOn: ['CLIENT_MANAGEMENT'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 14,
  },
  {
    key: 'SMS_NOTIFICATIONS',
    displayName: 'SMS Notifications & Alerts',
    description: 'Transactional SMS alerts, templates, and scheduled reminders.',
    category: 'Communication',
    configType: 'QUOTA',
    dependsOn: ['GYM_ADMINISTRATION'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 15,
  },
  {
    key: 'WHATSAPP_NOTIFICATIONS',
    displayName: 'WhatsApp Business Alerts',
    description: 'Automated WhatsApp renewal, payment, and attendance notifications.',
    category: 'Communication',
    configType: 'QUOTA',
    dependsOn: ['GYM_ADMINISTRATION'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 16,
  },
  {
    key: 'EMAIL_NOTIFICATIONS',
    displayName: 'Email Notifications',
    description: 'Transactional email notifications, invitations, and password resets.',
    category: 'Communication',
    configType: 'QUOTA',
    dependsOn: ['GYM_ADMINISTRATION'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 17,
  },
  {
    key: 'ADVANCED_REPORTS',
    displayName: 'Advanced Analytics & Reports',
    description: 'Cross-branch member, attendance, trainer, and revenue reports.',
    category: 'Reports & Analytics',
    configType: 'BOOLEAN',
    dependsOn: ['GYM_ADMINISTRATION'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 18,
  },
  {
    key: 'MULTI_BRANCH',
    displayName: 'Multi-Branch Management',
    description: 'Operate multiple gym branches and cross-branch reporting under one tenant.',
    category: 'Gym Administration',
    configType: 'QUOTA',
    dependsOn: ['GYM_ADMINISTRATION'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 19,
  },
  {
    key: 'API_ACCESS',
    displayName: 'Platform API & Hardware Integrations',
    description: 'ADMS bridge keys, external access controllers, and integration endpoints.',
    category: 'Biometrics & Attendance',
    configType: 'QUOTA',
    dependsOn: ['GYM_ADMINISTRATION'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 20,
  },
  {
    key: 'DATA_EXPORTS',
    displayName: 'CSV, Excel & PDF Exports',
    description: 'Export member, attendance, and financial reports to CSV, Excel, or PDF.',
    category: 'Reports & Analytics',
    configType: 'BOOLEAN',
    dependsOn: ['GYM_ADMINISTRATION'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 21,
  },
  {
    key: 'CUSTOM_BRANDING',
    displayName: 'White-Label Gym Branding',
    description: 'Custom logo, favicon, theme colors, and branded invoices/receipts.',
    category: 'Gym Administration',
    configType: 'CONFIG',
    dependsOn: ['GYM_ADMINISTRATION'],
    conflictsWith: [],
    supportedByCode: true,
    isActive: true,
    isSystemCore: false,
    sortOrder: 22,
  },
];

const ALL_SAAS_FEATURES = FEATURE_CATALOG.filter((f) => f.supportedByCode).map((f) => f.key);
const ENTITLED_STATUSES = new Set(['TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD']);

const RESOURCE_LIMIT_MAP = {
  branches: { counterField: 'branches', limitField: 'maxBranches', label: 'branches', monthly: false },
  activeMembers: { counterField: 'activeMembers', limitField: 'maxActiveMembers', altLimitField: 'maxActiveClients', label: 'active clients', monthly: false },
  activeClients: { counterField: 'activeMembers', limitField: 'maxActiveClients', altLimitField: 'maxActiveMembers', label: 'active clients', monthly: false },
  trainers: { counterField: 'trainers', limitField: 'maxTrainers', label: 'trainers', monthly: false },
  employees: { counterField: 'employees', limitField: 'maxEmployees', label: 'employees', monthly: false },
  admins: { counterField: 'admins', limitField: 'maxAdmins', label: 'administrators', monthly: false },
  biometricDevices: { counterField: 'biometricDevices', limitField: 'maxBiometricDevices', label: 'biometric devices', monthly: false },
  integrations: { counterField: 'integrations', limitField: 'maxIntegrations', label: 'integrations', monthly: false },
  storageMb: { counterField: 'storageMb', limitField: 'maxStorageMb', label: 'storage (MB)', monthly: false },
  sms: { counterField: 'smsSentThisMonth', limitField: 'maxSmsPerMonth', label: 'monthly SMS messages', monthly: true },
  whatsapp: { counterField: 'whatsappSentThisMonth', limitField: 'maxWhatsappPerMonth', label: 'monthly WhatsApp messages', monthly: true },
  email: { counterField: 'emailsSentThisMonth', limitField: 'maxEmailsPerMonth', label: 'monthly emails', monthly: true },
};

const ENTITLEMENT_CACHE = new Map();
const ENTITLEMENT_CACHE_TTL_MS = 15 * 1000;
const ENTITLEMENT_CACHE_MAX_SIZE = 2000;
let registrySyncedAt = 0;

function setEntitlementCacheEntry(key, value) {
  if (ENTITLEMENT_CACHE.size >= ENTITLEMENT_CACHE_MAX_SIZE) {
    const oldestKey = ENTITLEMENT_CACHE.keys().next().value;
    if (oldestKey !== undefined) ENTITLEMENT_CACHE.delete(oldestKey);
  }
  ENTITLEMENT_CACHE.set(key, { cachedAt: Date.now(), value });
}

function invalidateLocalEntitlementCache(tenantId = null) {
  if (!tenantId) {
    ENTITLEMENT_CACHE.clear();
    return;
  }
  ENTITLEMENT_CACHE.delete(String(tenantId));
}

try {
  const { registerEntitlementInvalidationListener } = require('./platformConfigCache');
  registerEntitlementInvalidationListener((tid) => invalidateLocalEntitlementCache(tid));
} catch (_) {}

function invalidateEntitlementCache(tenantId = null) {
  invalidateLocalEntitlementCache(tenantId);
  try {
    const { publishInvalidation } = require('./platformConfigCache');
    publishInvalidation({ type: 'ENTITLEMENTS', tenantId: tenantId ? String(tenantId) : null }).catch(() => {});
  } catch (_) {}
}

function resolveActiveOverrides(tenantOverrides = {}, now = new Date()) {
  const granted = new Set();
  const restricted = new Set();
  const metadataByKey = new Map();

  const entries = Array.isArray(tenantOverrides?.featureOverrides) ? tenantOverrides.featureOverrides : [];
  const trackedKeys = new Set();

  for (const entry of entries) {
    const key = String(entry?.featureKey || '').toUpperCase().trim();
    if (!key) continue;
    trackedKeys.add(key);
    const startsAt = entry.startsAt ? new Date(entry.startsAt) : null;
    const expiresAt = entry.expiresAt ? new Date(entry.expiresAt) : null;
    const isScheduled = startsAt && startsAt.getTime() > now.getTime();
    const isExpired = expiresAt && expiresAt.getTime() <= now.getTime();
    const status = isExpired ? 'EXPIRED' : isScheduled ? 'SCHEDULED' : 'ACTIVE';

    metadataByKey.set(key, {
      featureKey: key,
      mode: entry.mode,
      reason: entry.reason || '',
      startsAt: entry.startsAt || null,
      expiresAt: entry.expiresAt || null,
      status,
      updatedAt: entry.updatedAt || entry.createdAt || null,
    });

    if (status === 'ACTIVE') {
      if (entry.mode === 'GRANT') granted.add(key);
      if (entry.mode === 'RESTRICT') restricted.add(key);
    }
  }

  // Backward-compatible support for legacy array-only overrides not yet in featureOverrides
  const legacyEnabled = Array.isArray(tenantOverrides?.enabledFeatures) ? tenantOverrides.enabledFeatures : [];
  for (const rawKey of legacyEnabled) {
    const key = String(rawKey || '').toUpperCase().trim();
    if (key && !trackedKeys.has(key)) {
      granted.add(key);
      metadataByKey.set(key, {
        featureKey: key,
        mode: 'GRANT',
        reason: 'Legacy override',
        startsAt: null,
        expiresAt: null,
        status: 'ACTIVE',
        updatedAt: null,
      });
    }
  }
  const legacyDisabled = Array.isArray(tenantOverrides?.disabledFeatures) ? tenantOverrides.disabledFeatures : [];
  for (const rawKey of legacyDisabled) {
    const key = String(rawKey || '').toUpperCase().trim();
    if (key && !trackedKeys.has(key)) {
      restricted.add(key);
      metadataByKey.set(key, {
        featureKey: key,
        mode: 'RESTRICT',
        reason: 'Legacy restriction',
        startsAt: null,
        expiresAt: null,
        status: 'ACTIVE',
        updatedAt: null,
      });
    }
  }

  return { granted, restricted, metadataByKey };
}

function getCurrentUsageMonth() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

async function ensureFeatureRegistrySynced({ force = false } = {}) {
  if (!force && registrySyncedAt && Date.now() - registrySyncedAt < 60 * 1000) {
    return;
  }
  const ops = FEATURE_CATALOG.map((item) => ({
    updateOne: {
      filter: { key: item.key },
      update: {
        $setOnInsert: {
          key: item.key,
          displayName: item.displayName,
          description: item.description,
          configType: item.configType,
          isActive: item.isActive,
        },
        $set: {
          category: item.category,
          dependsOn: item.dependsOn || [],
          conflictsWith: item.conflictsWith || [],
          supportedByCode: Boolean(item.supportedByCode),
          isSystemCore: Boolean(item.isSystemCore),
          sortOrder: item.sortOrder || 0,
        },
      },
      upsert: true,
    },
  }));
  await SaasFeature.bulkWrite(ops, { ordered: false }).catch(() => {});
  registrySyncedAt = Date.now();
}

async function getFeatureRegistryList() {
  await ensureFeatureRegistrySynced();
  const docs = await SaasFeature.find({}).sort({ sortOrder: 1, key: 1 }).lean();
  if (docs.length > 0) return docs;
  return FEATURE_CATALOG;
}

function validateFeatureCombination(featureKeys = [], registryList = FEATURE_CATALOG) {
  const normalized = Array.from(
    new Set(
      (Array.isArray(featureKeys) ? featureKeys : [])
        .map((k) => String(k || '').trim().toUpperCase())
        .filter(Boolean)
    )
  );
  const byKey = new Map((registryList || FEATURE_CATALOG).map((f) => [f.key, f]));
  const selectedSet = new Set(normalized);
  const errors = [];
  const unknownFeatures = [];
  const unsupportedFeatures = [];
  const missingDependencies = [];
  const conflicts = [];

  for (const key of normalized) {
    const def = byKey.get(key);
    if (!def) {
      unknownFeatures.push(key);
      errors.push(`Unknown feature key: ${key}`);
      continue;
    }
    if (def.supportedByCode === false) {
      unsupportedFeatures.push(key);
      errors.push(`${def.displayName || key} is not implemented in application code and cannot be enabled.`);
    }
    for (const dep of def.dependsOn || []) {
      if (!selectedSet.has(dep)) {
        const depDef = byKey.get(dep);
        missingDependencies.push({ feature: key, requires: dep, requiresName: depDef?.displayName || dep });
        errors.push(`${def.displayName || key} requires ${depDef?.displayName || dep} (${dep}).`);
      }
    }
    for (const conflict of def.conflictsWith || []) {
      if (selectedSet.has(conflict)) {
        const cDef = byKey.get(conflict);
        conflicts.push({ feature: key, conflictsWith: conflict });
        errors.push(`${def.displayName || key} conflicts with ${cDef?.displayName || conflict}.`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    normalizedFeatures: normalized,
    errors,
    unknownFeatures,
    unsupportedFeatures,
    missingDependencies,
    conflicts,
  };
}

function getIstEndOfDay(date = new Date()) {
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  ist.setUTCHours(23, 59, 59, 999);
  return new Date(ist.getTime() - IST_OFFSET_MS);
}

async function countActiveMembersForTenant(tenantId, now = new Date()) {
  if (!tenantId || !mongoose.Types.ObjectId.isValid(tenantId)) return 0;
  const tId = new mongoose.Types.ObjectId(tenantId);
  const endOfToday = getIstEndOfDay(now);
  const agg = await Membership.aggregate([
    {
      $match: {
        tenantId: tId,
        status: 'ACTIVE',
        expiryDate: { $gt: now },
        'reversal.isReversed': { $ne: true },
        $and: [
          {
            $or: [
              { startDate: null },
              { startDate: { $exists: false } },
              { startDate: { $lte: endOfToday } },
            ],
          },
          {
            $or: [
              { clientProfileId: { $ne: null } },
              { userId: { $ne: null } },
            ],
          },
        ],
      },
    },
    {
      $lookup: {
        from: 'clientprofiles',
        let: { cid: '$clientProfileId', uid: '$userId' },
        pipeline: [
          {
            $match: {
              tenantId: tId,
              isDeleted: { $ne: true },
              status: { $ne: 'DELETED' },
              $expr: {
                $cond: [
                  { $ne: ['$$cid', null] },
                  { $eq: ['$_id', '$$cid'] },
                  { $and: [{ $ne: ['$$uid', null] }, { $eq: ['$userId', '$$uid'] }] },
                ],
              },
            },
          },
          { $project: { _id: 1 } },
        ],
        as: 'profile',
      },
    },
    {
      $match: {
        $or: [
          { 'profile.0': { $exists: true } },
          { clientProfileId: null, userId: { $ne: null } },
        ],
      },
    },
    {
      $group: {
        _id: {
          $ifNull: [
            { $arrayElemAt: ['$profile._id', 0] },
            { $ifNull: ['$clientProfileId', '$userId'] },
          ],
        },
      },
    },
    { $count: 'total' },
  ]);
  return Number(agg[0]?.total || 0);
}

// Per-tenant monotonic epoch & coalescing guard so reconcileTenantUsage() NEVER overwrites concurrent atomic reservations
const RESERVATION_EPOCH = new Map(); // tenantId -> number
const RECONCILE_INFLIGHT = new Map(); // tenantId -> Promise
const ACTIVE_RESERVATIONS = new Map(); // tenantId -> Map<counterField, { count, expiresAt }>

function bumpReservationEpoch(tenantId) {
  const tid = String(tenantId);
  RESERVATION_EPOCH.set(tid, (RESERVATION_EPOCH.get(tid) || 0) + 1);
}

function trackSlotReservation(tenantId, counterField, amount = 1, ttlMs = 15000) {
  const tid = String(tenantId);
  bumpReservationEpoch(tid);
  let fieldMap = ACTIVE_RESERVATIONS.get(tid);
  if (!fieldMap) {
    fieldMap = new Map();
    ACTIVE_RESERVATIONS.set(tid, fieldMap);
  }
  const now = Date.now();
  const prev = fieldMap.get(counterField);
  const activeCount = prev && prev.expiresAt > now ? prev.count : 0;
  fieldMap.set(counterField, { count: activeCount + amount, expiresAt: now + ttlMs });
}

function untrackSlotReservation(tenantId, counterField, amount = 1) {
  const tid = String(tenantId);
  bumpReservationEpoch(tid);
  const fieldMap = ACTIVE_RESERVATIONS.get(tid);
  if (!fieldMap) return;
  const prev = fieldMap.get(counterField);
  if (!prev) return;
  const next = Math.max(0, prev.count - amount);
  if (next === 0 || prev.expiresAt <= Date.now()) fieldMap.delete(counterField);
  else fieldMap.set(counterField, { count: next, expiresAt: prev.expiresAt });
  if (fieldMap.size === 0) ACTIVE_RESERVATIONS.delete(tid);
}

function getInFlightReservationCount(tenantId, counterField) {
  const fieldMap = ACTIVE_RESERVATIONS.get(String(tenantId));
  if (!fieldMap) return 0;
  const entry = fieldMap.get(counterField);
  if (!entry || entry.expiresAt <= Date.now()) {
    fieldMap.delete(counterField);
    return 0;
  }
  return entry.count;
}

async function getActiveReservationTotals(tId, currentMonth) {
  const rows = await QuotaReservation.aggregate([
    { $match: { tenantId: tId, status: 'ACTIVE' } },
    {
      $group: {
        _id: { counterField: '$counterField', usageMonth: '$usageMonth' },
        total: { $sum: '$amount' },
      },
    },
  ]);
  const totals = new Map();
  for (const row of rows) {
    const field = row._id?.counterField;
    const uMonth = row._id?.usageMonth || '';
    if (!field) continue;
    // Monthly counters only include reservations for the current billing month
    if (field.endsWith('ThisMonth') && uMonth && uMonth !== currentMonth) continue;
    totals.set(field, (totals.get(field) || 0) + Number(row.total || 0));
  }
  return totals;
}

async function reconcileTenantUsage(tenantId) {
  if (!tenantId || !mongoose.Types.ObjectId.isValid(tenantId)) return null;
  const tidKey = String(tenantId);
  if (RECONCILE_INFLIGHT.has(tidKey)) {
    return RECONCILE_INFLIGHT.get(tidKey);
  }

  const promise = (async () => {
    const tId = new mongoose.Types.ObjectId(tenantId);
    const currentMonth = getCurrentUsageMonth();
    const startEpoch = RESERVATION_EPOCH.get(tidKey) || 0;
    const existing = await TenantUsageCounter.findOne({ tenantId: tId }).lean();
    const startDbVersion = Number(existing?.reservationVersion || 0);

    const [activeMembers, branches, trainers, employees, admins, biometricDevices, accessControllers, activeResTotals] =
      await Promise.all([
        countActiveMembersForTenant(tId),
        Branch.countDocuments({ tenantId: tId, isActive: true }),
        User.countDocuments({ tenantId: tId, role: 'TRAINER', status: { $in: ['ACTIVE', 'PENDING_ACTIVATION', 'PENDING'] } }),
        Employee.countDocuments({ tenantId: tId, employmentStatus: 'ACTIVE' }),
        User.countDocuments({
          tenantId: tId,
          role: { $in: ['ADMIN', 'GYM_OWNER', 'GYM_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST'] },
          status: { $in: ['ACTIVE', 'PENDING_ACTIVATION', 'PENDING'] },
        }),
        BiometricDevice.countDocuments({ tenantId: tId, isActive: true, isDeleted: { $ne: true }, status: { $nin: ['REPLACED', 'DELETED'] } }),
        AccessController.countDocuments({ tenantId: tId, isEnabled: true }).catch(() => Number(existing?.integrations || 0)),
        getActiveReservationTotals(tId, currentMonth),
      ]);

    const resFor = (field) => Number(activeResTotals.get(field) || 0);
    const withReserved = (field, committed) => committed + resFor(field);

    const sameMonth = existing && existing.usageMonth === currentMonth;
    const epochChanged = (RESERVATION_EPOCH.get(tidKey) || 0) !== startEpoch;

    const effActiveMembers = withReserved('activeMembers', activeMembers);
    const effBranches = withReserved('branches', branches);
    const effTrainers = withReserved('trainers', trainers);
    const effEmployees = withReserved('employees', employees);
    const effAdmins = withReserved('admins', admins);
    const effDevices = withReserved('biometricDevices', biometricDevices);
    const effIntegrations = withReserved('integrations', biometricDevices + accessControllers);

    const applyMaxOnly = () => {
      const setFields = {
        usageMonth: currentMonth,
        lastReconciledAt: new Date(),
      };
      // Always honor monthly communication rollover even on non-destructive $max path
      if (!sameMonth) {
        setFields.smsSentThisMonth = resFor('smsSentThisMonth');
        setFields.whatsappSentThisMonth = resFor('whatsappSentThisMonth');
        setFields.emailsSentThisMonth = resFor('emailsSentThisMonth');
      }
      return TenantUsageCounter.findOneAndUpdate(
        { tenantId: tId },
        {
          $max: {
            activeMembers: effActiveMembers,
            branches: effBranches,
            trainers: effTrainers,
            employees: effEmployees,
            admins: effAdmins,
            biometricDevices: effDevices,
            integrations: effIntegrations,
          },
          $set: setFields,
        },
        { upsert: true, returnDocument: 'after' }
      ).lean();
    };

    // If a concurrent atomic reservation ran in this process during reconciliation, apply non-destructive $max only.
    // Note: cross-process durable ACTIVE reservations are ALWAYS accounted for via activeResTotals regardless of age!
    if (epochChanged && existing) {
      return applyMaxOnly();
    }

    const safeCount = (field, computedWithReserved) => {
      const inflight = getInFlightReservationCount(tId, field);
      if (inflight > 0 && existing) {
        return Math.max(computedWithReserved, Number(existing[field] || 0));
      }
      return computedWithReserved;
    };

    // Distributed optimistic concurrency guard: only $set if no OTHER process bumped reservationVersion in MongoDB
    const versionFilter = existing
      ? startDbVersion === 0
        ? { tenantId: tId, $or: [{ reservationVersion: 0 }, { reservationVersion: { $exists: false } }] }
        : { tenantId: tId, reservationVersion: startDbVersion }
      : { tenantId: tId };

    if (existing) {
      const updated = await TenantUsageCounter.findOneAndUpdate(
        versionFilter,
        {
          $set: {
            activeMembers: safeCount('activeMembers', effActiveMembers),
            branches: safeCount('branches', effBranches),
            trainers: safeCount('trainers', effTrainers),
            employees: safeCount('employees', effEmployees),
            admins: safeCount('admins', effAdmins),
            biometricDevices: safeCount('biometricDevices', effDevices),
            integrations: safeCount('integrations', effIntegrations),
            usageMonth: currentMonth,
            smsSentThisMonth: sameMonth ? Number(existing.smsSentThisMonth || 0) : resFor('smsSentThisMonth'),
            whatsappSentThisMonth: sameMonth ? Number(existing.whatsappSentThisMonth || 0) : resFor('whatsappSentThisMonth'),
            emailsSentThisMonth: sameMonth ? Number(existing.emailsSentThisMonth || 0) : resFor('emailsSentThisMonth'),
            lastReconciledAt: new Date(),
          },
        },
        { returnDocument: 'after' }
      ).lean();
      if (updated) return updated;
      // Another process reserved/released a slot concurrently -> apply non-destructive $max only
      return applyMaxOnly();
    }

    return TenantUsageCounter.findOneAndUpdate(
      { tenantId: tId },
      {
        $setOnInsert: {
          activeMembers: safeCount('activeMembers', activeMembers),
          branches: safeCount('branches', branches),
          trainers: safeCount('trainers', trainers),
          employees: safeCount('employees', employees),
          admins: safeCount('admins', admins),
          biometricDevices: safeCount('biometricDevices', biometricDevices),
          integrations: safeCount('integrations', biometricDevices + accessControllers),
          usageMonth: currentMonth,
          smsSentThisMonth: 0,
          whatsappSentThisMonth: 0,
          emailsSentThisMonth: 0,
          reservationVersion: 0,
          lastReconciledAt: new Date(),
        },
      },
      { upsert: true, returnDocument: 'after' }
    ).lean();
  })().finally(() => {
    if (RECONCILE_INFLIGHT.get(tidKey) === promise) {
      RECONCILE_INFLIGHT.delete(tidKey);
    }
  });

  RECONCILE_INFLIGHT.set(tidKey, promise);
  return promise;
}

async function getOrReconcileUsage(tenantId) {
  if (!tenantId) return null;
  const existing = await TenantUsageCounter.findOne({ tenantId }).lean();
  const staleMs = 2 * 60 * 1000;
  const currentMonth = getCurrentUsageMonth();
  if (
    existing &&
    existing.usageMonth === currentMonth &&
    existing.lastReconciledAt &&
    Date.now() - new Date(existing.lastReconciledAt).getTime() < staleMs
  ) {
    return existing;
  }
  return reconcileTenantUsage(tenantId);
}

function normalizeLimits(rawLimits = {}) {
  const activeClients = Number(rawLimits.maxActiveClients ?? rawLimits.maxActiveMembers ?? 250);
  return {
    maxBranches: Number(rawLimits.maxBranches ?? 1),
    maxActiveMembers: activeClients,
    maxActiveClients: activeClients,
    maxTrainers: Number(rawLimits.maxTrainers ?? 5),
    maxEmployees: Number(rawLimits.maxEmployees ?? 10),
    maxAdmins: Number(rawLimits.maxAdmins ?? 3),
    maxBiometricDevices: Number(rawLimits.maxBiometricDevices ?? 2),
    maxSmsPerMonth: Number(rawLimits.maxSmsPerMonth ?? -1),
    maxWhatsappPerMonth: Number(rawLimits.maxWhatsappPerMonth ?? -1),
    maxEmailsPerMonth: Number(rawLimits.maxEmailsPerMonth ?? -1),
    maxStorageMb: Number(rawLimits.maxStorageMb ?? 1024),
    maxIntegrations: Number(rawLimits.maxIntegrations ?? 2),
  };
}

async function getTenantEntitlements(tenantId, { bypassCache = false } = {}) {
  const zeroLimits = {
    maxBranches: 0,
    maxActiveMembers: 0,
    maxActiveClients: 0,
    maxTrainers: 0,
    maxEmployees: 0,
    maxAdmins: 0,
    maxBiometricDevices: 0,
    maxSmsPerMonth: 0,
    maxWhatsappPerMonth: 0,
    maxEmailsPerMonth: 0,
    maxStorageMb: 0,
    maxIntegrations: 0,
  };
  const zeroUsage = {
    activeMembers: 0,
    branches: 0,
    trainers: 0,
    employees: 0,
    admins: 0,
    biometricDevices: 0,
    integrations: 0,
    storageMb: 0,
    smsSentThisMonth: 0,
    whatsappSentThisMonth: 0,
    emailsSentThisMonth: 0,
  };

  if (!tenantId || !mongoose.Types.ObjectId.isValid(tenantId)) {
    return {
      hasSubscription: false,
      isLegacyUnassigned: false,
      isEntitled: false,
      status: 'MISSING_TENANT',
      plan: null,
      features: [],
      limits: zeroLimits,
      usage: zeroUsage,
      warnings: [{ resource: 'subscription', level: 'BLOCKED', message: 'Valid tenant context is required for feature entitlements.' }],
    };
  }

  const cacheKey = String(tenantId);
  const cached = !bypassCache ? ENTITLEMENT_CACHE.get(cacheKey) : null;
  if (cached && Date.now() - cached.cachedAt < ENTITLEMENT_CACHE_TTL_MS) {
    return cached.value;
  }

  const [sub, tenant, usage, platformSettings, registryList] = await Promise.all([
    SaasSubscription.findOne({ tenantId })
      .sort({ createdAt: -1 })
      .populate('planId')
      .lean(),
    Tenant.findById(tenantId).select('status subscriptionRef memberRegistrationSettings').lean(),
    getOrReconcileUsage(tenantId),
    PlatformSettings.findOne({ key: 'PLATFORM_SETTINGS' }).select('featureFlags.disabledPlatformFeatures').lean(),
    getFeatureRegistryList(),
  ]);

  const registryMap = new Map(registryList.map((f) => [f.key, f]));
  const globalDisabledSet = new Set(
    Array.isArray(platformSettings?.featureFlags?.disabledPlatformFeatures)
      ? platformSettings.featureFlags.disabledPlatformFeatures
      : []
  );
  for (const f of registryList) {
    if (f.isActive === false || f.supportedByCode === false) {
      globalDisabledSet.add(f.key);
    }
  }

  if (!sub) {
    const isExplicitLegacyApproved =
      Boolean(tenant) &&
      tenant.status === 'ACTIVE' &&
      tenant.subscriptionRef?.status === 'LEGACY_APPROVED';

    if (isExplicitLegacyApproved) {
      const result = {
        hasSubscription: false,
        isLegacyUnassigned: true,
        isEntitled: true,
        status: 'LEGACY_APPROVED',
        legacyNote: tenant.subscriptionRef?.externalId || 'Explicitly approved legacy tenant pending plan assignment',
        plan: null,
        features: ALL_SAAS_FEATURES.filter((f) => !globalDisabledSet.has(f)),
        limits: {
          maxBranches: -1,
          maxActiveMembers: -1,
          maxActiveClients: -1,
          maxTrainers: -1,
          maxEmployees: -1,
          maxAdmins: -1,
          maxBiometricDevices: -1,
          maxSmsPerMonth: -1,
          maxWhatsappPerMonth: -1,
          maxEmailsPerMonth: -1,
          maxStorageMb: -1,
          maxIntegrations: -1,
        },
        usage: usage || zeroUsage,
        memberRegistrationSettings: tenant?.memberRegistrationSettings || { allowPublicSelfRegistration: true },
        warnings: [],
      };
      setEntitlementCacheEntry(cacheKey, result);
      return result;
    }

    const result = {
      hasSubscription: false,
      isLegacyUnassigned: false,
      isEntitled: false,
      status: !tenant ? 'MISSING_TENANT' : tenant.status === 'SUSPENDED' ? 'SUSPENDED' : 'NO_SUBSCRIPTION',
      plan: null,
      features: [],
      limits: zeroLimits,
      usage: usage || zeroUsage,
      memberRegistrationSettings: tenant?.memberRegistrationSettings || { allowPublicSelfRegistration: false },
      warnings: [{ resource: 'subscription', level: 'BLOCKED', message: 'Active SaaS subscription required.' }],
    };
    setEntitlementCacheEntry(cacheKey, result);
    return result;
  }

  const now = new Date();
  const plan = sub.planId || {};
  let effectiveStatus = sub.status;
  // Real-time expiration guard: never remain entitled past trialEndDate / gracePeriodEnd / cancelAtPeriodEnd even if scheduler is delayed
  if (effectiveStatus === 'TRIALING' && sub.trialEndDate && new Date(sub.trialEndDate).getTime() <= now.getTime()) {
    effectiveStatus = 'EXPIRED';
  } else if (
    (effectiveStatus === 'GRACE_PERIOD' || effectiveStatus === 'PAST_DUE') &&
    sub.gracePeriodEnd &&
    new Date(sub.gracePeriodEnd).getTime() <= now.getTime()
  ) {
    effectiveStatus = 'SUSPENDED';
  } else if (
    effectiveStatus === 'ACTIVE' &&
    sub.cancelAtPeriodEnd &&
    sub.currentPeriodEnd &&
    new Date(sub.currentPeriodEnd).getTime() <= now.getTime()
  ) {
    effectiveStatus = 'CANCELLED';
  }
  const isEntitled = ENTITLED_STATUSES.has(effectiveStatus) && tenant?.status !== 'SUSPENDED';

  // Respect subscriber grandfathering / snapshot unless plan policy is APPLY_IMMEDIATELY
  const useSnapshot =
    sub.planSnapshot &&
    Array.isArray(sub.planSnapshot.enabledFeatures) &&
    sub.planSnapshot.enabledFeatures.length > 0 &&
    plan.subscriberPolicy !== 'APPLY_IMMEDIATELY';

  const baseEnabled = useSnapshot ? sub.planSnapshot.enabledFeatures : (plan.enabledFeatures || []);
  const baseDisabled = new Set(plan.disabledFeatures || []);
  const { granted: overrideEnabledSet, restricted: overrideDisabled } = resolveActiveOverrides(sub.tenantOverrides, new Date());

  const combinedFeatureSet = new Set([...baseEnabled, ...overrideEnabledSet]);
  const preliminarySet = new Set();
  if (isEntitled) {
    for (const key of combinedFeatureSet) {
      if (globalDisabledSet.has(key)) continue;
      const reg = registryMap.get(key);
      if (reg && (reg.isActive === false || reg.supportedByCode === false)) continue;
      // Protected core capabilities cannot be stripped via gym-level RESTRICT override
      if (overrideDisabled.has(key) && !reg?.isSystemCore) continue;
      if (baseDisabled.has(key) && !overrideEnabledSet.has(key)) continue;
      preliminarySet.add(key);
    }
    // Enforce dependency cascade when a parent dependency is explicitly restricted via override
    let changed = true;
    while (changed) {
      changed = false;
      for (const key of Array.from(preliminarySet)) {
        const reg = registryMap.get(key);
        const deps = Array.isArray(reg?.dependsOn) ? reg.dependsOn : [];
        if (deps.some((dep) => !preliminarySet.has(dep) && overrideDisabled.has(dep))) {
          preliminarySet.delete(key);
          changed = true;
        }
      }
    }
  }
  const features = Array.from(preliminarySet);

  const baseLimits = normalizeLimits(useSnapshot && sub.planSnapshot?.limits ? sub.planSnapshot.limits : plan.limits);
  const overrideLimits = sub.tenantOverrides?.customLimits && typeof sub.tenantOverrides.customLimits === 'object'
    ? sub.tenantOverrides.customLimits
    : {};
  const limits = normalizeLimits({ ...baseLimits, ...overrideLimits });

  const warnings = [];
  if (usage) {
    const seenFields = new Set();
    for (const [key, meta] of Object.entries(RESOURCE_LIMIT_MAP)) {
      if (seenFields.has(meta.counterField)) continue;
      seenFields.add(meta.counterField);
      const limit = Number(limits[meta.limitField] ?? (meta.altLimitField ? limits[meta.altLimitField] : -1) ?? -1);
      const current = Number(usage[meta.counterField] ?? 0);
      if (limit >= 0) {
        if (current > limit) {
          warnings.push({
            resource: key,
            level: 'EXCEEDS_LIMIT',
            current,
            limit,
            message: `Current usage (${current}) exceeds plan limit (${limit} ${meta.label}). Existing records are preserved, but new additions are blocked until usage drops or you upgrade.`,
          });
        } else if (limit > 0 && current >= limit) {
          warnings.push({
            resource: key,
            level: 'LIMIT_REACHED',
            current,
            limit,
            message: `You have reached your plan limit of ${limit} ${meta.label}. Upgrade your SaaS plan to add more.`,
          });
        } else if (limit > 0 && Math.round((current / limit) * 100) >= 80) {
          const pct = Math.round((current / limit) * 100);
          warnings.push({
            resource: key,
            level: 'APPROACHING_LIMIT',
            current,
            limit,
            message: `You are using ${current} of ${limit} ${meta.label} (${pct}%). Consider upgrading soon.`,
          });
        }
      }
    }
  }

  const result = {
    hasSubscription: true,
    isLegacyUnassigned: false,
    isEntitled,
    status: effectiveStatus,
    planVersion: sub.planVersion || sub.planSnapshot?.planVersion || plan.version || 1,
    subscription: sub,
    plan,
    features,
    limits,
    usage: usage || zeroUsage,
    memberRegistrationSettings: tenant?.memberRegistrationSettings || { allowPublicSelfRegistration: true },
    warnings,
  };
  setEntitlementCacheEntry(cacheKey, result);
  return result;
}

async function assertFeatureEntitled(tenantId, featureCode) {
  if (featureCode) {
    const registryList = await getFeatureRegistryList();
    const def = registryList.find((f) => f.key === featureCode);
    if (!def || def.supportedByCode === false) {
      const err = new Error(`Feature capability "${featureCode}" is not available.`);
      err.statusCode = 403;
      err.code = 'UNKNOWN_FEATURE';
      throw err;
    }
  }
  const ent = await getTenantEntitlements(tenantId);
  if (!ent.isEntitled) {
    const err = new Error(
      `Subscription is ${ent.status}. Please renew or settle outstanding SaaS billing to access this feature.`
    );
    err.statusCode = 403;
    err.code = 'SUBSCRIPTION_SUSPENDED';
    throw err;
  }
  if (featureCode && !ent.features.includes(featureCode)) {
    const err = new Error(
      `Your current plan (${ent.plan?.name || 'Current Plan'}) does not include ${featureCode}. Upgrade your SaaS subscription to unlock it.`
    );
    err.statusCode = 403;
    err.code = 'FEATURE_NOT_ENTITLED';
    throw err;
  }
  return ent;
}

async function assertWithinPlanLimit(tenantId, resourceKey, options = {}) {
  const { increment = false, amount = 1 } = options;
  const meta = RESOURCE_LIMIT_MAP[resourceKey];
  if (!meta) {
    const err = new Error(`Unknown resource limit key: ${resourceKey}`);
    err.statusCode = 400;
    throw err;
  }

  const ent = await getTenantEntitlements(tenantId);
  if (!ent.isEntitled) {
    const err = new Error(
      `Subscription is ${ent.status}. Please renew your SaaS subscription before creating ${meta.label}.`
    );
    err.statusCode = 403;
    err.code = 'SUBSCRIPTION_SUSPENDED';
    throw err;
  }

  const limit = Number(
    ent.limits?.[meta.limitField] ?? (meta.altLimitField ? ent.limits?.[meta.altLimitField] : -1) ?? -1
  );
  if (limit < 0) {
    if (increment && meta.monthly) {
      const currentMonth = getCurrentUsageMonth();
      const updatedMonthly = await TenantUsageCounter.findOneAndUpdate(
        { tenantId, usageMonth: currentMonth },
        { $inc: { [meta.counterField]: amount } },
        { returnDocument: 'after' }
      ).lean().catch(() => null);
      if (!updatedMonthly) {
        await TenantUsageCounter.updateOne(
          { tenantId },
          {
            $set: {
              usageMonth: currentMonth,
              smsSentThisMonth: meta.counterField === 'smsSentThisMonth' ? amount : 0,
              whatsappSentThisMonth: meta.counterField === 'whatsappSentThisMonth' ? amount : 0,
              emailsSentThisMonth: meta.counterField === 'emailsSentThisMonth' ? amount : 0,
            },
          },
          { upsert: true }
        ).catch(() => {});
      }
    }
    return { allowed: true, limit: -1, current: Number(ent.usage?.[meta.counterField] || 0) };
  }

  await getOrReconcileUsage(tenantId);

  if (increment) {
    const currentMonth = getCurrentUsageMonth();
    const filter = meta.monthly
      ? { tenantId, usageMonth: currentMonth, [meta.counterField]: { $lte: Math.max(-1, limit - amount) } }
      : { tenantId, [meta.counterField]: { $lte: Math.max(-1, limit - amount) } };

    const defaultTtlMs = 5 * 60 * 1000; // 5-minute default lease so no reservation is ever orphaned with expiresAt: null
    const effectiveTtlMs = options.ttlMs === 0 ? 0 : Number(options.ttlMs || defaultTtlMs);

    let updated = null;
    let reservationId = null;
    await runWithOptionalTransaction(async (session) => {
      const opt = session ? { session, returnDocument: 'after' } : { returnDocument: 'after' };
      updated = await TenantUsageCounter.findOneAndUpdate(
        filter,
        { $inc: { [meta.counterField]: amount, reservationVersion: 1 }, $set: { lastReservedAt: new Date() } },
        opt
      ).lean();

      if (!updated) {
        const latestUsage = await TenantUsageCounter.findOne({ tenantId }, null, session ? { session } : {})
          .select(meta.counterField)
          .lean();
        const latestCurrent = Number(latestUsage?.[meta.counterField] ?? ent.usage?.[meta.counterField] ?? 0);
        const err = new Error(
          `Plan limit reached: your current plan allows up to ${limit} ${meta.label} (current usage: ${latestCurrent}/${limit}). Upgrade your subscription in Settings → Subscription & Billing.`
        );
        err.statusCode = 403;
        err.code = 'PLAN_LIMIT_REACHED';
        throw err;
      }

      if (options.durable !== false) {
        const payload = {
          tenantId,
          resourceKey,
          counterField: meta.counterField,
          amount,
          status: 'ACTIVE',
          ownerId: String(options.ownerId || `pid:${process.pid}`),
          usageMonth: meta.monthly ? currentMonth : '',
          ...(options.idempotencyKey ? { idempotencyKey: String(options.idempotencyKey) } : {}),
          expiresAt: effectiveTtlMs > 0 ? new Date(Date.now() + effectiveTtlMs) : null,
          lastHeartbeatAt: new Date(),
        };
        try {
          const [resDoc] = session
            ? await QuotaReservation.create([payload], { session })
            : [await QuotaReservation.create(payload)];
          reservationId = String(resDoc._id);
        } catch (resErr) {
          // On standalone MongoDB (no tx), compensate counter increment immediately so no leak occurs
          if (!session) {
            await TenantUsageCounter.updateOne(
              { tenantId, [meta.counterField]: { $gte: amount } },
              { $inc: { [meta.counterField]: -amount, reservationVersion: 1 } }
            ).catch(() => {});
          }
          throw resErr;
        }
      }
    });

    trackSlotReservation(tenantId, meta.counterField, amount);
    invalidateEntitlementCache(tenantId);
    return { allowed: true, limit, current: updated[meta.counterField], reservationId };
  }

  const current = Number(ent.usage?.[meta.counterField] || 0);
  if (current + amount > limit) {
    const err = new Error(
      `Plan limit reached: your current plan allows up to ${limit} ${meta.label} (current usage: ${current}/${limit}). Upgrade your subscription in Settings → Subscription & Billing.`
    );
    err.statusCode = 403;
    err.code = 'PLAN_LIMIT_REACHED';
    throw err;
  }

  return { allowed: true, limit, current };
}

async function commitReservation(reservationId, tenantId = null, contextLabel = '', options = {}) {
  if (!reservationId || !mongoose.Types.ObjectId.isValid(reservationId)) {
    return { committed: false, reason: 'INVALID_ID' };
  }
  const filter = { _id: new mongoose.Types.ObjectId(reservationId), status: 'ACTIVE' };
  if (tenantId) filter.tenantId = new mongoose.Types.ObjectId(tenantId);
  const queryOpts = options && options.session
    ? { session: options.session, returnDocument: 'after' }
    : { returnDocument: 'after' };

  const attemptCommit = () =>
    QuotaReservation.findOneAndUpdate(
      filter,
      { $set: { status: 'COMMITTED', committedAt: new Date() } },
      queryOpts
    ).lean();

  let committed;
  try {
    committed = await attemptCommit();
  } catch (firstErr) {
    // One immediate retry on transient MongoDB error before surfacing structured warning
    try {
      committed = await attemptCommit();
    } catch (retryErr) {
      console.warn(
        `[QuotaReservation] COMMIT_FAILED reservationId=${reservationId} tenantId=${tenantId || ''} ctx=${contextLabel}: ${retryErr?.message || firstErr?.message}`
      );
      throw retryErr;
    }
  }

  if (committed) {
    untrackSlotReservation(committed.tenantId, committed.counterField, committed.amount);
    return { committed: true, reservation: committed };
  }

  const existing = await QuotaReservation.findById(reservationId).lean();
  if (!existing) {
    return { committed: false, reason: 'NOT_FOUND' };
  }
  if (existing.status === 'COMMITTED') {
    return { committed: true, duplicate: true, reservation: existing };
  }
  const err = new Error(`Cannot commit quota reservation in status ${existing.status}.`);
  err.statusCode = 409;
  err.code = existing.status === 'EXPIRED' ? 'RESERVATION_EXPIRED' : 'RESERVATION_NOT_ACTIVE';
  throw err;
}

async function releaseReservedSlot(tenantId, resourceKey, amount = 1, options = {}) {
  const meta = RESOURCE_LIMIT_MAP[resourceKey];
  if (!meta || !tenantId) return { released: false };

  let releaseAmount = amount;
  let releaseUsageMonth = '';
  if (options && options.reservationId && mongoose.Types.ObjectId.isValid(options.reservationId)) {
    const transitioned = await QuotaReservation.findOneAndUpdate(
      { _id: new mongoose.Types.ObjectId(options.reservationId), tenantId, status: 'ACTIVE' },
      { $set: { status: 'RELEASED', releasedAt: new Date() } },
      { returnDocument: 'after' }
    ).lean();
    if (!transitioned) {
      // Duplicate release or already expired/committed: safe no-op, NEVER decrement legitimate usage
      return { released: false, duplicate: true };
    }
    releaseAmount = Number(transitioned.amount || amount);
    releaseUsageMonth = String(transitioned.usageMonth || '');
  }

  untrackSlotReservation(tenantId, meta.counterField, releaseAmount);
  const isMonthly = Boolean(meta.monthly);
  const decFilter = isMonthly && releaseUsageMonth
    ? { tenantId, usageMonth: releaseUsageMonth, [meta.counterField]: { $gte: releaseAmount } }
    : { tenantId, [meta.counterField]: { $gte: releaseAmount } };
  await TenantUsageCounter.updateOne(
    decFilter,
    { $inc: { [meta.counterField]: -releaseAmount, reservationVersion: 1 } }
  ).catch(() => {});
  invalidateEntitlementCache(tenantId);
  return { released: true, amount: releaseAmount };
}

async function recoverAbandonedReservations({ tenantId = null, now = new Date() } = {}) {
  const { runWithPlatformContext } = require('../utils/tenantContext');
  const query = {
    status: 'ACTIVE',
    expiresAt: { $ne: null, $lte: now },
  };
  if (tenantId) query.tenantId = new mongoose.Types.ObjectId(tenantId);

  const candidates = await (tenantId
    ? QuotaReservation.find(query).select('_id tenantId counterField amount').lean()
    : runWithPlatformContext({ role: 'PLATFORM_OWNER', _id: null }, () =>
        QuotaReservation.find(query).select('_id tenantId counterField amount').lean()
      ));

  let recovered = 0;
  for (const cand of candidates) {
    const expired = await (tenantId
      ? QuotaReservation.findOneAndUpdate(
          { _id: cand._id, status: 'ACTIVE' },
          { $set: { status: 'EXPIRED', expiredAt: now } },
          { returnDocument: 'after' }
        ).lean()
      : runWithPlatformContext({ role: 'PLATFORM_OWNER', _id: null }, () =>
          QuotaReservation.findOneAndUpdate(
            { _id: cand._id, status: 'ACTIVE' },
            { $set: { status: 'EXPIRED', expiredAt: now } },
            { returnDocument: 'after' }
          ).lean()
        ));
    if (!expired) continue;
    untrackSlotReservation(expired.tenantId, expired.counterField, expired.amount);
    // Monthly quota recovery guard: never decrement a subsequent billing month's usage
    const isMonthlyField = String(expired.counterField || '').endsWith('ThisMonth');
    const counterDecFilter = isMonthlyField && expired.usageMonth
      ? { tenantId: expired.tenantId, usageMonth: expired.usageMonth, [expired.counterField]: { $gte: expired.amount } }
      : { tenantId: expired.tenantId, [expired.counterField]: { $gte: expired.amount } };
    await (tenantId
      ? TenantUsageCounter.updateOne(
          counterDecFilter,
          { $inc: { [expired.counterField]: -expired.amount, reservationVersion: 1 } }
        ).catch(() => {})
      : runWithPlatformContext({ role: 'PLATFORM_OWNER', _id: null }, () =>
          TenantUsageCounter.updateOne(
            counterDecFilter,
            { $inc: { [expired.counterField]: -expired.amount, reservationVersion: 1 } }
          ).catch(() => {})
        ));
    invalidateEntitlementCache(expired.tenantId);
    recovered += 1;
  }
  return { recovered };
}

function requireFeature(featureCode) {
  return async (req, res, next) => {
    try {
      const { isPlatformRole } = require('../utils/platformPermissions');
      if (isPlatformRole(req.user?.role)) {
        return next();
      }
      const tenantId = req.tenantId || req.user?.tenantId?._id || req.user?.tenantId || null;
      await assertFeatureEntitled(tenantId, featureCode);
      return next();
    } catch (err) {
      return res.status(err.statusCode || 403).json({
        success: false,
        code: err.code || 'FEATURE_NOT_ENTITLED',
        feature: featureCode,
        message: err.message || 'This feature is not included in your current subscription plan.',
      });
    }
  };
}

async function withQuotaReservation(tenantId, resourceKey, options = {}, workFn) {
  const reservation = await assertWithinPlanLimit(tenantId, resourceKey, { ...options, increment: true });
  try {
    const result = await workFn(reservation);
    if (reservation?.reservationId) {
      await commitReservation(reservation.reservationId, tenantId);
    }
    return result;
  } catch (err) {
    if (reservation?.reservationId) {
      await releaseReservedSlot(tenantId, resourceKey, Number(options.amount || 1), {
        reservationId: reservation.reservationId,
      }).catch(() => {});
    }
    throw err;
  }
}

module.exports = {
  ALL_SAAS_FEATURES,
  FEATURE_CATALOG,
  ENTITLED_STATUSES,
  RESOURCE_LIMIT_MAP,
  invalidateEntitlementCache,
  resolveActiveOverrides,
  ensureFeatureRegistrySynced,
  getFeatureRegistryList,
  validateFeatureCombination,
  countActiveMembersForTenant,
  reconcileTenantUsage,
  getOrReconcileUsage,
  normalizeLimits,
  getTenantEntitlements,
  assertFeatureEntitled,
  assertWithinPlanLimit,
  commitReservation,
  releaseReservedSlot,
  recoverAbandonedReservations,
  withQuotaReservation,
  requireFeature,
};
