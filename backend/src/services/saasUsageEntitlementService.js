const mongoose = require('mongoose');
const SaasSubscription = require('../models/SaasSubscription');
const SaasPlan = require('../models/SaasPlan');
const Tenant = require('../models/Tenant');
const TenantUsageCounter = require('../models/TenantUsageCounter');
const ClientProfile = require('../models/ClientProfile');
const Branch = require('../models/Branch');
const Employee = require('../models/Employee');
const BiometricDevice = require('../models/BiometricDevice');
const PlatformSettings = require('../models/PlatformSettings');

const ALL_SAAS_FEATURES = [
  'MULTI_BRANCH',
  'BIOMETRIC_INTEGRATION',
  'ADVANCED_REPORTS',
  'FINANCIAL_ANALYTICS',
  'WHATSAPP_NOTIFICATIONS',
  'EMAIL_NOTIFICATIONS',
  'EMPLOYEE_MANAGEMENT',
  'TRAINER_MANAGEMENT',
  'DATA_EXPORTS',
  'CUSTOM_BRANDING',
  'API_ACCESS',
];

const FEATURE_CATALOG = [
  { key: 'MULTI_BRANCH', displayName: 'Multi-Branch Management', description: 'Operate multiple gym branches under one tenant.', category: 'Organization', entitlementType: 'BOOLEAN', isActive: true },
  { key: 'BIOMETRIC_INTEGRATION', displayName: 'Biometric ADMS & Access Control', description: 'eSSL/ZKTeco ADMS device sync, enrollment, and door relay gating.', category: 'Hardware', entitlementType: 'BOOLEAN', isActive: true },
  { key: 'ADVANCED_REPORTS', displayName: 'Advanced Analytics & Reports', description: 'Cross-branch member, attendance, trainer, and revenue reports.', category: 'Analytics', entitlementType: 'BOOLEAN', isActive: true },
  { key: 'FINANCIAL_ANALYTICS', displayName: 'Finance, Invoices & Expenses', description: 'GST invoicing, cash approvals, collections, and expense tracking.', category: 'Finance', entitlementType: 'BOOLEAN', isActive: true },
  { key: 'WHATSAPP_NOTIFICATIONS', displayName: 'WhatsApp Business Alerts', description: 'Automated WhatsApp renewal, payment, and attendance alerts.', category: 'Communications', entitlementType: 'BOOLEAN', isActive: true },
  { key: 'EMAIL_NOTIFICATIONS', displayName: 'Email Notifications', description: 'Transactional email notifications and invitations.', category: 'Communications', entitlementType: 'BOOLEAN', isActive: true },
  { key: 'EMPLOYEE_MANAGEMENT', displayName: 'Employee & Staff Directory', description: 'Manage non-trainer gym staff, roles, and attendance.', category: 'Operations', entitlementType: 'BOOLEAN', isActive: true },
  { key: 'TRAINER_MANAGEMENT', displayName: 'Trainer & Workout Coaching', description: 'Trainer assignments, schedules, sessions, and workout plans.', category: 'Operations', entitlementType: 'BOOLEAN', isActive: true },
  { key: 'DATA_EXPORTS', displayName: 'CSV, Excel & PDF Exports', description: 'Export member, attendance, and financial reports.', category: 'Analytics', entitlementType: 'BOOLEAN', isActive: true },
  { key: 'CUSTOM_BRANDING', displayName: 'White-Label Gym Branding', description: 'Custom logo, favicon, theme colors, and branded documents.', category: 'Branding', entitlementType: 'BOOLEAN', isActive: true },
  { key: 'API_ACCESS', displayName: 'Platform API & Bridge Access', description: 'Programmatic bridge and integration API access.', category: 'Developer', entitlementType: 'BOOLEAN', isActive: true },
];

const ENTITLED_STATUSES = new Set(['TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD']);

const RESOURCE_LIMIT_MAP = {
  branches: { counterField: 'branches', limitField: 'maxBranches', label: 'branches' },
  activeMembers: { counterField: 'activeMembers', limitField: 'maxActiveMembers', label: 'active members' },
  employees: { counterField: 'employees', limitField: 'maxEmployees', label: 'employees' },
  biometricDevices: { counterField: 'biometricDevices', limitField: 'maxBiometricDevices', label: 'biometric devices' },
};

async function reconcileTenantUsage(tenantId) {
  if (!tenantId || !mongoose.Types.ObjectId.isValid(tenantId)) return null;
  const tId = new mongoose.Types.ObjectId(tenantId);

  const [activeMembers, branches, employees, biometricDevices] = await Promise.all([
    ClientProfile.countDocuments({ tenantId: tId, status: 'ACTIVE' }),
    Branch.countDocuments({ tenantId: tId, isActive: true }),
    Employee.countDocuments({ tenantId: tId, status: 'ACTIVE' }),
    BiometricDevice.countDocuments({ tenantId: tId, isActive: true, status: { $ne: 'REPLACED' } }),
  ]);

  return TenantUsageCounter.findOneAndUpdate(
    { tenantId: tId },
    {
      $set: {
        activeMembers,
        branches,
        employees,
        biometricDevices,
        lastReconciledAt: new Date(),
      },
    },
    { upsert: true, returnDocument: 'after' }
  ).lean();
}

async function getOrReconcileUsage(tenantId) {
  if (!tenantId) return null;
  const existing = await TenantUsageCounter.findOne({ tenantId }).lean();
  const staleMs = 5 * 60 * 1000;
  if (existing && existing.lastReconciledAt && Date.now() - new Date(existing.lastReconciledAt).getTime() < staleMs) {
    return existing;
  }
  return reconcileTenantUsage(tenantId);
}

async function getTenantEntitlements(tenantId) {
  const zeroLimits = {
    maxBranches: 0,
    maxActiveMembers: 0,
    maxEmployees: 0,
    maxBiometricDevices: 0,
    maxStorageMb: 0,
  };
  const zeroUsage = { activeMembers: 0, branches: 0, employees: 0, biometricDevices: 0, storageMb: 0 };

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

  const [sub, tenant, usage, platformSettings] = await Promise.all([
    SaasSubscription.findOne({ tenantId })
      .sort({ createdAt: -1 })
      .populate('planId')
      .lean(),
    Tenant.findById(tenantId).select('status subscriptionRef').lean(),
    getOrReconcileUsage(tenantId),
    PlatformSettings.findOne({ key: 'PLATFORM_SETTINGS' }).select('featureFlags.disabledPlatformFeatures').lean(),
  ]);
  const globalDisabledSet = new Set(
    Array.isArray(platformSettings?.featureFlags?.disabledPlatformFeatures)
      ? platformSettings.featureFlags.disabledPlatformFeatures
      : []
  );

  // Fail closed when no subscription exists unless tenant is explicitly marked LEGACY_APPROVED by platform migration
  if (!sub) {
    const isExplicitLegacyApproved =
      Boolean(tenant) &&
      tenant.status === 'ACTIVE' &&
      tenant.subscriptionRef?.status === 'LEGACY_APPROVED';

    if (isExplicitLegacyApproved) {
      return {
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
          maxEmployees: -1,
          maxBiometricDevices: -1,
          maxStorageMb: -1,
        },
        usage: usage || zeroUsage,
        warnings: [],
      };
    }

    return {
      hasSubscription: false,
      isLegacyUnassigned: false,
      isEntitled: false,
      status: !tenant ? 'MISSING_TENANT' : tenant.status === 'SUSPENDED' ? 'SUSPENDED' : 'NO_SUBSCRIPTION',
      plan: null,
      features: [],
      limits: zeroLimits,
      usage: usage || zeroUsage,
      warnings: [{ resource: 'subscription', level: 'BLOCKED', message: 'Active SaaS subscription required.' }],
    };
  }

  const plan = sub.planId || {};
  const isEntitled = ENTITLED_STATUSES.has(sub.status) && tenant?.status !== 'SUSPENDED';
  const disabledSet = new Set([...(plan.disabledFeatures || []), ...globalDisabledSet]);
  const features = isEntitled
    ? (plan.enabledFeatures || []).filter((f) => !disabledSet.has(f))
    : [];

  const limits = plan.limits || {
    maxBranches: 1,
    maxActiveMembers: 200,
    maxEmployees: 10,
    maxBiometricDevices: 2,
    maxStorageMb: 1024,
  };

  const warnings = [];
  if (usage) {
    for (const [key, meta] of Object.entries(RESOURCE_LIMIT_MAP)) {
      const limit = Number(limits[meta.limitField] ?? -1);
      const current = Number(usage[meta.counterField] ?? 0);
      if (limit > 0) {
        const pct = Math.round((current / limit) * 100);
        if (current >= limit) {
          warnings.push({
            resource: key,
            level: 'LIMIT_REACHED',
            current,
            limit,
            message: `You have reached your plan limit of ${limit} ${meta.label}. Upgrade your SaaS plan to add more.`,
          });
        } else if (pct >= 80) {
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

  return {
    hasSubscription: true,
    isLegacyUnassigned: false,
    isEntitled,
    status: sub.status,
    subscription: sub,
    plan,
    features,
    limits,
    usage: usage || { activeMembers: 0, branches: 0, employees: 0, biometricDevices: 0, storageMb: 0 },
    warnings,
  };
}

async function assertFeatureEntitled(tenantId, featureCode) {
  if (featureCode && !ALL_SAAS_FEATURES.includes(featureCode)) {
    const err = new Error(`Unknown feature capability: ${featureCode}`);
    err.statusCode = 403;
    err.code = 'UNKNOWN_FEATURE';
    throw err;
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

/**
 * Atomically checks and reserves a resource slot in TenantUsageCounter so concurrent
 * requests cannot bypass plan limits.
 */
async function assertWithinPlanLimit(tenantId, resourceKey, { increment = false } = {}) {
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

  const limit = Number(ent.limits?.[meta.limitField] ?? -1);
  if (limit < 0) {
    // Unlimited
    return { allowed: true, limit: -1, current: Number(ent.usage?.[meta.counterField] || 0) };
  }

  // Ensure reconciled counter exists
  await getOrReconcileUsage(tenantId);

  if (increment) {
    const updated = await TenantUsageCounter.findOneAndUpdate(
      { tenantId, [meta.counterField]: { $lt: limit } },
      { $inc: { [meta.counterField]: 1 } },
      { returnDocument: 'after' }
    ).lean();

    if (!updated) {
      const err = new Error(
        `Plan limit reached: your current plan allows up to ${limit} ${meta.label}. Upgrade your subscription in Settings → Subscription & Billing.`
      );
      err.statusCode = 403;
      err.code = 'PLAN_LIMIT_REACHED';
      throw err;
    }
    return { allowed: true, limit, current: updated[meta.counterField] };
  }

  const current = Number(ent.usage?.[meta.counterField] || 0);
  if (current >= limit) {
    const err = new Error(
      `Plan limit reached: your current plan allows up to ${limit} ${meta.label}. Upgrade your subscription in Settings → Subscription & Billing.`
    );
    err.statusCode = 403;
    err.code = 'PLAN_LIMIT_REACHED';
    throw err;
  }

  return { allowed: true, limit, current };
}

async function releaseReservedSlot(tenantId, resourceKey) {
  const meta = RESOURCE_LIMIT_MAP[resourceKey];
  if (!meta || !tenantId) return;
  await TenantUsageCounter.updateOne(
    { tenantId, [meta.counterField]: { $gt: 0 } },
    { $inc: { [meta.counterField]: -1 } }
  ).catch(() => {});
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

module.exports = {
  ALL_SAAS_FEATURES,
  FEATURE_CATALOG,
  ENTITLED_STATUSES,
  reconcileTenantUsage,
  getOrReconcileUsage,
  getTenantEntitlements,
  assertFeatureEntitled,
  assertWithinPlanLimit,
  releaseReservedSlot,
  requireFeature,
};
