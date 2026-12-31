const crypto = require('crypto');
const mongoose = require('mongoose');
const SaasPlan = require('../models/SaasPlan');
const SaasPlanVersion = require('../models/SaasPlanVersion');
const SaasSubscription = require('../models/SaasSubscription');
const SaasPayment = require('../models/SaasPayment');
const SaasInvoice = require('../models/SaasInvoice');
const SaasBillingConfig = require('../models/SaasBillingConfig');
const SaasWebhookEvent = require('../models/SaasWebhookEvent');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const paymentGateway = require('./saasPaymentGatewayService');
const entitlementService = require('./saasUsageEntitlementService');

const VALID_TRANSITIONS = {
  TRIALING: ['ACTIVE', 'EXPIRED', 'CANCELLED', 'SUSPENDED', 'PAST_DUE'],
  ACTIVE: ['PAST_DUE', 'GRACE_PERIOD', 'CANCELLED', 'SUSPENDED', 'EXPIRED'],
  PAST_DUE: ['GRACE_PERIOD', 'ACTIVE', 'SUSPENDED', 'CANCELLED'],
  GRACE_PERIOD: ['ACTIVE', 'SUSPENDED', 'CANCELLED', 'EXPIRED'],
  SUSPENDED: ['ACTIVE', 'CANCELLED', 'EXPIRED'],
  CANCELLED: ['ACTIVE'],
  EXPIRED: ['ACTIVE'],
};

const INTERVAL_MONTHS = {
  MONTHLY: 1,
  QUARTERLY: 3,
  HALF_YEARLY: 6,
  ANNUAL: 12,
};

function addMonths(date, months) {
  const d = new Date(date);
  const targetDay = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const maxDayInMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(targetDay, maxDayInMonth));
  return d;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildPlanSnapshot(plan, { billingInterval = 'MONTHLY', agreedPrice = null, capturedAt = new Date() } = {}) {
  if (!plan) return null;
  const intervalKey =
    billingInterval === 'ANNUAL'
      ? 'annual'
      : billingInterval === 'HALF_YEARLY'
        ? 'halfYearly'
        : billingInterval === 'QUARTERLY'
          ? 'quarterly'
          : 'monthly';
  return {
    planVersion: plan.version || 1,
    planName: plan.name || '',
    agreedPrice:
      agreedPrice !== null && agreedPrice !== undefined && agreedPrice !== ''
        ? Number(agreedPrice)
        : Number(plan.pricing?.[intervalKey] || 0),
    currency: plan.pricing?.currency || 'INR',
    enabledFeatures: Array.isArray(plan.enabledFeatures) ? [...plan.enabledFeatures] : [],
    limits: plan.limits ? { ...plan.limits } : null,
    capturedAt,
  };
}

function assertPlanAccessibleToTenant(plan, tenantId) {
  if (!plan) return;
  if (plan.isCustom && Array.isArray(plan.assignedTenantIds) && plan.assignedTenantIds.length > 0) {
    const allowed = plan.assignedTenantIds.some((id) => String(id) === String(tenantId));
    if (!allowed) {
      const err = new Error('Forbidden: this custom subscription plan is not assigned to your gym.');
      err.statusCode = 403;
      err.code = 'PLAN_NOT_ASSIGNED';
      throw err;
    }
  }
}

function assertValidTransition(fromStatus, toStatus) {
  if (fromStatus === toStatus) return;
  const allowed = VALID_TRANSITIONS[fromStatus] || [];
  if (!allowed.includes(toStatus)) {
    const err = new Error(`Invalid subscription status transition from ${fromStatus} to ${toStatus}.`);
    err.statusCode = 409;
    throw err;
  }
}

async function syncTenantSubscriptionSnapshot(tenantId, subscription, planName = '') {
  if (!tenantId || !subscription) return;
  const tenantStatus = subscription.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
  await Tenant.updateOne(
    { _id: tenantId },
    {
      $set: {
        status: tenantStatus,
        subscriptionRef: {
          plan: planName || 'STANDARD',
          status: subscription.status,
          subscriptionId: subscription._id,
          trialEndsAt: subscription.trialEndDate || null,
          currentPeriodEnd: subscription.currentPeriodEnd || null,
          gracePeriodEnd: subscription.gracePeriodEnd || null,
        },
      },
    }
  );
  entitlementService.invalidateEntitlementCache(tenantId);
  try {
    const { publishInvalidation } = require('./platformConfigCache');
    publishInvalidation(`tenant:${tenantId}`);
  } catch {
    // best-effort cache invalidation
  }
}

async function notifyTenantOwners(tenantId, { eventKey, subject, message }) {
  try {
    const admins = await User.find({ tenantId, role: 'ADMIN', status: 'ACTIVE' })
      .select('email name phone')
      .lean();
    if (!admins.length) return;
    // Best-effort notification via existing email service if configured; never throws or blocks billing
    const { sendEmail } = require('./emailService');
    if (typeof sendEmail === 'function') {
      for (const admin of admins) {
        if (admin.email) {
          sendEmail({
            to: admin.email,
            subject: `[Man & Machine Billing] ${subject}`,
            text: message,
            idempotencyKey: `saas-${eventKey}-${tenantId}-${admin._id}`,
          }).catch(() => {});
        }
      }
    }
  } catch {
    // Non-fatal notification failure
  }
}

async function ensureDefaultPlans() {
  await entitlementService.ensureFeatureRegistrySynced();
  if (process.env.AUTO_SEED_DEFAULT_SAAS_PLANS !== 'true') return;
  const count = await SaasPlan.countDocuments();
  if (count > 0) return;

  const basicFeatures = [
    'GYM_ADMINISTRATION',
    'CLIENT_MANAGEMENT',
    'MEMBERSHIP_MANAGEMENT',
    'ATTENDANCE_TRACKING',
    'BIOMETRIC_INTEGRATION',
    'FINANCIAL_ANALYTICS',
    'EMPLOYEE_MANAGEMENT',
    'TRAINER_MANAGEMENT',
    'WORKOUT_MANAGEMENT',
    'FITNESS_PROGRESS',
    'EMAIL_NOTIFICATIONS',
    'SMS_NOTIFICATIONS',
    'DATA_EXPORTS',
  ];

  const premiumFeatures = [
    ...basicFeatures,
    'MIGRATION_CENTER',
    'CLIENT_LOGIN',
    'CLIENT_PORTAL',
    'CLIENT_SELF_REGISTRATION',
    'WHATSAPP_NOTIFICATIONS',
    'ADVANCED_REPORTS',
    'MULTI_BRANCH',
    'CUSTOM_BRANDING',
    'API_ACCESS',
  ];

  const defaults = [
    {
      code: 'BASIC',
      name: 'Basic',
      displayLabel: 'Gym Operations',
      description:
        'Complete staff-managed gym operations: client CRM, memberships, GST billing, attendance, biometric access, trainers, and employees.',
      pricing: {
        monthly: 1499,
        quarterly: 3999,
        halfYearly: 7499,
        annual: 14999,
        currency: 'INR',
        setupFee: 0,
        discounts: { monthly: 0, quarterly: 10, halfYearly: 15, annual: 20 },
        taxSettings: { taxMode: 'PLATFORM_DEFAULT', customTaxRatePercent: 0, taxInclusive: false },
      },
      trialDays: 14,
      limits: {
        maxBranches: 1,
        maxActiveMembers: 250,
        maxActiveClients: 250,
        maxTrainers: 5,
        maxEmployees: 10,
        maxAdmins: 3,
        maxBiometricDevices: 2,
        maxSmsPerMonth: 500,
        maxWhatsappPerMonth: 0,
        maxEmailsPerMonth: 1000,
        maxStorageMb: 1024,
        maxIntegrations: 2,
      },
      enabledFeatures: basicFeatures,
      isPublic: true,
      isRecommended: false,
      isDefault: true,
      status: 'PUBLISHED',
      sortOrder: 1,
    },
    {
      code: 'PREMIUM',
      name: 'Premium',
      displayLabel: 'Most Popular',
      description:
        'Full gymOS suite with member self-registration, client login & personal portal, multi-branch scale, WhatsApp alerts, and white-label branding.',
      pricing: {
        monthly: 2999,
        quarterly: 7999,
        halfYearly: 14999,
        annual: 29999,
        currency: 'INR',
        setupFee: 0,
        discounts: { monthly: 0, quarterly: 11, halfYearly: 17, annual: 20 },
        taxSettings: { taxMode: 'PLATFORM_DEFAULT', customTaxRatePercent: 0, taxInclusive: false },
      },
      trialDays: 14,
      limits: {
        maxBranches: 5,
        maxActiveMembers: 1500,
        maxActiveClients: 1500,
        maxTrainers: 25,
        maxEmployees: 50,
        maxAdmins: 10,
        maxBiometricDevices: 10,
        maxSmsPerMonth: 5000,
        maxWhatsappPerMonth: 5000,
        maxEmailsPerMonth: 10000,
        maxStorageMb: 10240,
        maxIntegrations: 10,
      },
      enabledFeatures: premiumFeatures,
      isPublic: true,
      isRecommended: true,
      isDefault: false,
      status: 'PUBLISHED',
      sortOrder: 2,
    },
  ];

  for (const d of defaults) {
    await SaasPlan.updateOne({ code: d.code }, { $setOnInsert: d }, { upsert: true }).catch((err) => {
      if (err?.code !== 11000) throw err;
    });
    const inserted = await SaasPlan.findOne({ code: d.code }).lean();
    if (inserted) {
      await recordPlanVersion(inserted, 'Initial default plan seeded', null).catch(() => {});
    }
  }
}

async function logPlanAudit({ actorUser, action, planId, previousState = null, newState = null, reason = '' }) {
  if (!actorUser?._id) return;
  await PlatformAuditLog.create({
    actorUserId: actorUser._id,
    actorRole: actorUser.role || 'PLATFORM_ADMIN',
    action,
    targetEntity: 'SaasPlan',
    targetId: String(planId || ''),
    previousState,
    newState,
    reason: String(reason || '').trim(),
  }).catch(() => {});
}

async function recordPlanVersion(planDoc, changeSummary = '', actorUser = null) {
  if (!planDoc?._id) return null;
  const ver = Number(planDoc.version || 1);
  return SaasPlanVersion.findOneAndUpdate(
    { planId: planDoc._id, version: ver },
    {
      $setOnInsert: {
        planId: planDoc._id,
        version: ver,
        code: planDoc.code,
        name: planDoc.name,
        displayLabel: planDoc.displayLabel || '',
        description: planDoc.description || '',
        pricing: planDoc.pricing || {},
        trialDays: Number(planDoc.trialDays ?? 14),
        limits: planDoc.limits || {},
        enabledFeatures: Array.isArray(planDoc.enabledFeatures) ? [...planDoc.enabledFeatures] : [],
        disabledFeatures: Array.isArray(planDoc.disabledFeatures) ? [...planDoc.disabledFeatures] : [],
        isPublic: planDoc.isPublic !== false,
        isRecommended: Boolean(planDoc.isRecommended),
        isCustom: Boolean(planDoc.isCustom),
        status: planDoc.status || 'DRAFT',
        subscriberPolicy: planDoc.subscriberPolicy || 'GRANDFATHER_EXISTING',
        effectiveFrom: planDoc.effectiveFrom || null,
        changeSummary: changeSummary || '',
        createdBy: actorUser?._id || null,
      },
    },
    { upsert: true, returnDocument: 'after' }
  ).lean();
}

async function validatePlanPayload(data = {}, { isUpdate = false } = {}) {
  if (!isUpdate && !String(data.name || '').trim()) {
    const err = new Error('Plan name is required.');
    err.statusCode = 400;
    throw err;
  }
  if (data.name !== undefined && !String(data.name || '').trim()) {
    const err = new Error('Plan name cannot be empty.');
    err.statusCode = 400;
    throw err;
  }
  if (data.pricing !== undefined) {
    for (const k of ['monthly', 'quarterly', 'halfYearly', 'annual', 'setupFee']) {
      if (data.pricing[k] !== undefined && Number(data.pricing[k]) < 0) {
        const err = new Error(`Pricing (${k}) cannot be negative.`);
        err.statusCode = 400;
        throw err;
      }
    }
    if (data.pricing.discounts && typeof data.pricing.discounts === 'object') {
      for (const k of ['monthly', 'quarterly', 'halfYearly', 'annual']) {
        const d = Number(data.pricing.discounts[k] ?? 0);
        if (d < 0 || d > 100) {
          const err = new Error(`Discount (${k}) must be between 0 and 100%.`);
          err.statusCode = 400;
          throw err;
        }
      }
    }
  }
  if (data.limits && typeof data.limits === 'object') {
    for (const [k, v] of Object.entries(data.limits)) {
      if (v !== undefined && v !== null && Number(v) < -1) {
        const err = new Error(`Limit (${k}) must be -1 (unlimited) or >= 0.`);
        err.statusCode = 400;
        throw err;
      }
    }
  }
  if (data.trialDays !== undefined && (Number(data.trialDays) < 0 || Number(data.trialDays) > 365)) {
    const err = new Error('Trial days must be between 0 and 365.');
    err.statusCode = 400;
    throw err;
  }
  if (data.enabledFeatures !== undefined) {
    const registry = await entitlementService.getFeatureRegistryList();
    const check = entitlementService.validateFeatureCombination(data.enabledFeatures, registry);
    if (!check.valid) {
      const err = new Error(check.errors[0] || 'Invalid feature combination.');
      err.statusCode = 400;
      err.code = 'INVALID_FEATURE_COMBINATION';
      err.details = check;
      throw err;
    }
    data.enabledFeatures = check.normalizedFeatures;
  }
}

async function listPlans({ publicOnly = false, includeUsage = false } = {}) {
  await ensureDefaultPlans();
  const filter = publicOnly ? { isPublic: true, status: 'PUBLISHED' } : {};
  const plans = await SaasPlan.find(filter).sort({ sortOrder: 1, createdAt: 1 }).lean();
  if (!includeUsage) return plans;

  const planIds = plans.map((p) => p._id);
  const usageAgg = await SaasSubscription.aggregate([
    { $match: { planId: { $in: planIds } } },
    {
      $group: {
        _id: '$planId',
        totalSubscriptions: { $sum: 1 },
        activeSubscriptions: {
          $sum: { $cond: [{ $in: ['$status', ['ACTIVE', 'TRIALING', 'GRACE_PERIOD']] }, 1, 0] },
        },
        trialSubscriptions: { $sum: { $cond: [{ $eq: ['$status', 'TRIALING'] }, 1, 0] } },
        tenants: { $addToSet: '$tenantId' },
      },
    },
  ]);

  const usageMap = new Map(
    usageAgg.map((u) => [
      String(u._id),
      {
        totalSubscriptions: u.totalSubscriptions || 0,
        activeSubscriptions: u.activeSubscriptions || 0,
        trialSubscriptions: u.trialSubscriptions || 0,
        tenantCount: (u.tenants || []).filter(Boolean).length,
      },
    ])
  );

  return plans.map((p) => ({
    ...p,
    usage: usageMap.get(String(p._id)) || {
      totalSubscriptions: 0,
      activeSubscriptions: 0,
      trialSubscriptions: 0,
      tenantCount: 0,
    },
  }));
}

async function getPlanDetails(planId) {
  if (!mongoose.Types.ObjectId.isValid(planId)) {
    const err = new Error('Invalid SaaS plan ID.');
    err.statusCode = 400;
    throw err;
  }
  const plan = await SaasPlan.findById(planId).lean();
  if (!plan) {
    const err = new Error('SaaS plan not found.');
    err.statusCode = 404;
    throw err;
  }

  const subs = await SaasSubscription.find({ planId })
    .populate('tenantId', 'name slug city status')
    .sort({ createdAt: -1 })
    .lean();

  const activeStatuses = new Set(['ACTIVE', 'TRIALING', 'GRACE_PERIOD']);
  const usage = {
    totalSubscriptions: subs.length,
    activeSubscriptions: subs.filter((s) => activeStatuses.has(s.status)).length,
    trialSubscriptions: subs.filter((s) => s.status === 'TRIALING').length,
    expiredOrCancelled: subs.filter((s) => ['EXPIRED', 'CANCELLED', 'SUSPENDED'].includes(s.status)).length,
  };

  const tenants = subs.map((s) => ({
    subscriptionId: s._id,
    tenantId: s.tenantId?._id || null,
    tenantName: s.tenantId?.name || 'Unknown Tenant',
    tenantSlug: s.tenantId?.slug || '',
    tenantCity: s.tenantId?.city || '',
    subscriptionStatus: s.status,
    billingInterval: s.billingInterval,
    currentPeriodEnd: s.currentPeriodEnd,
  }));

  return { plan, usage, tenants };
}

async function createPlan(data, adminUser) {
  await validatePlanPayload(data, { isUpdate: false });
  const code = String(data.code || data.name || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '_');
  if (!code || !data.name) {
    const err = new Error('Plan name and code are required.');
    err.statusCode = 400;
    throw err;
  }

  const existing = await SaasPlan.findOne({ code }).lean();
  if (existing) {
    const err = new Error(`A SaaS plan with code "${code}" already exists.`);
    err.statusCode = 409;
    throw err;
  }

  if (data.isRecommended && data.isPublic !== false) {
    await SaasPlan.updateMany({ isRecommended: true }, { $set: { isRecommended: false } });
  }

  const plan = await SaasPlan.create({
    ...data,
    code,
    version: 1,
    createdBy: adminUser?._id || null,
    updatedBy: adminUser?._id || null,
  });

  await recordPlanVersion(plan, data.changeSummary || 'Plan created', adminUser);
  await logPlanAudit({
    actorUser: adminUser,
    action: 'SAAS_PLAN_CREATED',
    planId: plan._id,
    newState: { code: plan.code, name: plan.name, status: plan.status, version: plan.version },
  });

  return plan;
}

async function updatePlan(planId, data, adminUser) {
  if (!mongoose.Types.ObjectId.isValid(planId)) {
    const err = new Error('Invalid SaaS plan ID.');
    err.statusCode = 400;
    throw err;
  }
  await validatePlanPayload(data, { isUpdate: true });
  const plan = await SaasPlan.findById(planId);
  if (!plan) {
    const err = new Error('SaaS plan not found.');
    err.statusCode = 404;
    throw err;
  }
  if (data.expectedVersion !== undefined && data.expectedVersion !== null) {
    const currentVersion = Number(plan.version || 1);
    if (Number(data.expectedVersion) !== currentVersion) {
      const err = new Error(
        `Plan "${plan.name}" was updated by another administrator (expected version v${data.expectedVersion}, current is v${currentVersion}). Refresh and review before saving.`
      );
      err.statusCode = 409;
      err.code = 'VERSION_CONFLICT';
      throw err;
    }
  }
  const prev = {
    name: plan.name,
    status: plan.status,
    pricing: plan.pricing,
    limits: plan.limits,
    enabledFeatures: plan.enabledFeatures,
    version: plan.version,
  };
  const allowed = [
    'name',
    'displayLabel',
    'description',
    'pricing',
    'trialDays',
    'limits',
    'enabledFeatures',
    'disabledFeatures',
    'isPublic',
    'isRecommended',
    'isDefault',
    'isCustom',
    'assignedTenantIds',
    'effectiveFrom',
    'subscriberPolicy',
    'status',
    'sortOrder',
  ];
  for (const key of allowed) {
    if (data[key] !== undefined) plan[key] = data[key];
  }
  if (data.isRecommended === true && plan.isPublic !== false) {
    await SaasPlan.updateMany({ _id: { $ne: plan._id }, isRecommended: true }, { $set: { isRecommended: false } });
  }

  const versionBumped =
    data.pricing !== undefined ||
    data.limits !== undefined ||
    data.enabledFeatures !== undefined ||
    data.disabledFeatures !== undefined ||
    data.status !== undefined;

  if (versionBumped) {
    plan.version = Number(plan.version || 1) + 1;
  }
  plan.updatedBy = adminUser?._id || null;
  await plan.save();

  if (versionBumped) {
    await recordPlanVersion(plan, data.changeSummary || 'Plan configuration updated', adminUser);
  }
  entitlementService.invalidateEntitlementCache();

  await logPlanAudit({
    actorUser: adminUser,
    action: 'SAAS_PLAN_UPDATED',
    planId: plan._id,
    previousState: prev,
    newState: {
      name: plan.name,
      status: plan.status,
      pricing: plan.pricing,
      limits: plan.limits,
      enabledFeatures: plan.enabledFeatures,
      version: plan.version,
    },
    reason: data.changeSummary || '',
  });

  return plan;
}

async function duplicatePlan(planId, overrides = {}, adminUser = null) {
  if (!mongoose.Types.ObjectId.isValid(planId)) {
    const err = new Error('Invalid SaaS plan ID.');
    err.statusCode = 400;
    throw err;
  }
  const source = await SaasPlan.findById(planId).lean();
  if (!source) {
    const err = new Error('Source SaaS plan not found.');
    err.statusCode = 404;
    throw err;
  }

  let nextCode = String(overrides.code || `${source.code}_COPY`)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '_');
  let suffix = 2;
  while (await SaasPlan.exists({ code: nextCode })) {
    nextCode = `${source.code}_COPY_${suffix}`;
    suffix += 1;
  }

  const nextName = String(overrides.name || `${source.name} (Copy)`).trim();
  const payload = {
    code: nextCode,
    name: nextName,
    displayLabel: overrides.displayLabel !== undefined ? overrides.displayLabel : source.displayLabel,
    description: overrides.description !== undefined ? overrides.description : source.description,
    pricing: overrides.pricing || source.pricing,
    trialDays: overrides.trialDays !== undefined ? overrides.trialDays : source.trialDays,
    limits: overrides.limits || source.limits,
    enabledFeatures: overrides.enabledFeatures || source.enabledFeatures,
    disabledFeatures: overrides.disabledFeatures || source.disabledFeatures,
    isPublic: overrides.isPublic !== undefined ? Boolean(overrides.isPublic) : false,
    isRecommended: false,
    isDefault: false,
    isCustom: Boolean(overrides.isCustom ?? source.isCustom),
    duplicatedFromPlanId: source._id,
    subscriberPolicy: source.subscriberPolicy || 'GRANDFATHER_EXISTING',
    status: overrides.status || 'DRAFT',
    sortOrder: overrides.sortOrder !== undefined ? Number(overrides.sortOrder) : Number(source.sortOrder || 0) + 1,
    changeSummary: `Duplicated from ${source.name} (${source.code})`,
  };

  return createPlan(payload, adminUser);
}

async function previewPlanChanges(planId, proposed = {}) {
  if (!mongoose.Types.ObjectId.isValid(planId)) {
    const err = new Error('Invalid SaaS plan ID.');
    err.statusCode = 400;
    throw err;
  }
  const [plan, registry] = await Promise.all([
    SaasPlan.findById(planId).lean(),
    entitlementService.getFeatureRegistryList(),
  ]);
  if (!plan) {
    const err = new Error('SaaS plan not found.');
    err.statusCode = 404;
    throw err;
  }

  const nextFeatures = Array.isArray(proposed.enabledFeatures) ? proposed.enabledFeatures : plan.enabledFeatures || [];
  const validation = entitlementService.validateFeatureCombination(nextFeatures, registry);
  const currentFeatureSet = new Set(plan.enabledFeatures || []);
  const nextFeatureSet = new Set(validation.normalizedFeatures);
  const addedFeatures = validation.normalizedFeatures.filter((k) => !currentFeatureSet.has(k));
  const removedFeatures = (plan.enabledFeatures || []).filter((k) => !nextFeatureSet.has(k));

  const nextLimits = { ...(plan.limits || {}), ...(proposed.limits || {}) };
  const subs = await SaasSubscription.find({
    planId,
    status: { $in: ['TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD'] },
  })
    .populate('tenantId', 'name slug city')
    .lean();

  const tenantIds = subs.map((s) => s.tenantId?._id).filter(Boolean);
  const usages = tenantIds.length
    ? await require('../models/TenantUsageCounter').find({ tenantId: { $in: tenantIds } }).lean()
    : [];
  const usageByTenant = new Map(usages.map((u) => [String(u.tenantId), u]));

  const limitChecks = [
    { limitKey: 'maxBranches', usageKey: 'branches', label: 'Branches' },
    { limitKey: 'maxActiveClients', usageKey: 'activeMembers', label: 'Active Clients' },
    { limitKey: 'maxTrainers', usageKey: 'trainers', label: 'Trainers' },
    { limitKey: 'maxEmployees', usageKey: 'employees', label: 'Employees' },
    { limitKey: 'maxAdmins', usageKey: 'admins', label: 'Administrators' },
    { limitKey: 'maxBiometricDevices', usageKey: 'biometricDevices', label: 'Biometric Devices' },
  ];

  const affectedGyms = subs.map((s) => {
    const u = usageByTenant.get(String(s.tenantId?._id)) || {};
    const overLimitResources = [];
    for (const chk of limitChecks) {
      const lim = Number(nextLimits[chk.limitKey] ?? -1);
      const cur = Number(u[chk.usageKey] ?? 0);
      if (lim >= 0 && cur > lim) {
        overLimitResources.push({ resource: chk.label, current: cur, newLimit: lim });
      }
    }
    return {
      tenantId: s.tenantId?._id || null,
      tenantName: s.tenantId?.name || 'Unknown Gym',
      tenantSlug: s.tenantId?.slug || '',
      status: s.status,
      overLimitResources,
    };
  });

  const effectivePolicy = proposed.subscriberPolicy || plan.subscriberPolicy || 'GRANDFATHER_EXISTING';
  const grandfatheredCount =
    effectivePolicy === 'APPLY_IMMEDIATELY'
      ? 0
      : subs.filter((s) => Array.isArray(s.planSnapshot?.enabledFeatures) && s.planSnapshot.enabledFeatures.length > 0).length;
  const immediatelyAffectedCount = subs.length - grandfatheredCount;
  const overriddenGymsCount = subs.filter((s) => {
    const ov = s.tenantOverrides || {};
    return (
      (Array.isArray(ov.featureOverrides) && ov.featureOverrides.length > 0) ||
      (Array.isArray(ov.enabledFeatures) && ov.enabledFeatures.length > 0) ||
      (Array.isArray(ov.disabledFeatures) && ov.disabledFeatures.length > 0)
    );
  }).length;

  return {
    planId,
    currentVersion: plan.version || 1,
    nextVersion: Number(plan.version || 1) + 1,
    subscriberPolicy: effectivePolicy,
    validation,
    addedFeatures,
    removedFeatures,
    affectedSubscribersCount: affectedGyms.length,
    grandfatheredCount,
    immediatelyAffectedCount,
    overriddenGymsCount,
    gymsExceedingNewLimitsCount: affectedGyms.filter((g) => g.overLimitResources.length > 0).length,
    affectedGyms,
  };
}

async function getPlanVersions(planId) {
  if (!mongoose.Types.ObjectId.isValid(planId)) {
    const err = new Error('Invalid SaaS plan ID.');
    err.statusCode = 400;
    throw err;
  }
  const [versions, auditLogs] = await Promise.all([
    SaasPlanVersion.find({ planId }).populate('createdBy', 'name email').sort({ version: -1 }).lean(),
    PlatformAuditLog.find({ targetEntity: 'SaasPlan', targetId: String(planId) })
      .populate('actorUserId', 'name email role')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
  ]);
  return { versions, auditLogs };
}

async function restorePlanVersion(planId, versionNumber, adminUser = null) {
  if (!mongoose.Types.ObjectId.isValid(planId)) {
    const err = new Error('Invalid SaaS plan ID.');
    err.statusCode = 400;
    throw err;
  }
  const verNum = Number(versionNumber);
  if (!Number.isInteger(verNum) || verNum < 1) {
    const err = new Error('Invalid plan version number.');
    err.statusCode = 400;
    throw err;
  }
  const targetVer = await SaasPlanVersion.findOne({ planId, version: verNum }).lean();
  if (!targetVer) {
    const err = new Error(`Plan version v${verNum} not found.`);
    err.statusCode = 404;
    throw err;
  }

  return updatePlan(
    planId,
    {
      name: targetVer.name,
      displayLabel: targetVer.displayLabel,
      description: targetVer.description,
      pricing: targetVer.pricing,
      trialDays: targetVer.trialDays,
      limits: targetVer.limits,
      enabledFeatures: targetVer.enabledFeatures,
      disabledFeatures: targetVer.disabledFeatures,
      isPublic: targetVer.isPublic,
      isRecommended: targetVer.isRecommended,
      subscriberPolicy: targetVer.subscriberPolicy,
      changeSummary: `Restored configuration from v${verNum}`,
    },
    adminUser
  );
}

async function updatePlanStatus(planId, { status, reason = '' } = {}, adminUser) {
  if (!mongoose.Types.ObjectId.isValid(planId)) {
    const err = new Error('Invalid SaaS plan ID.');
    err.statusCode = 400;
    throw err;
  }
  const valid = ['PUBLISHED', 'INACTIVE', 'DRAFT', 'ARCHIVED'];
  if (!valid.includes(status)) {
    const err = new Error('Invalid plan status. Use PUBLISHED, INACTIVE, DRAFT, or ARCHIVED.');
    err.statusCode = 400;
    throw err;
  }
  const plan = await SaasPlan.findById(planId);
  if (!plan) {
    const err = new Error('SaaS plan not found.');
    err.statusCode = 404;
    throw err;
  }
  const prevStatus = plan.status;
  plan.status = status;
  plan.updatedBy = adminUser?._id || null;
  await plan.save();

  await logPlanAudit({
    actorUser: adminUser,
    action: 'SAAS_PLAN_STATUS_CHANGED',
    planId: plan._id,
    previousState: { status: prevStatus },
    newState: { status },
    reason,
  });

  return plan;
}

async function deletePlan(planId, adminUser) {
  if (!mongoose.Types.ObjectId.isValid(planId)) {
    const err = new Error('Invalid SaaS plan ID.');
    err.statusCode = 400;
    throw err;
  }
  const plan = await SaasPlan.findById(planId);
  if (!plan) {
    const err = new Error('SaaS plan not found.');
    err.statusCode = 404;
    throw err;
  }
  const [subRefCount, historyRefCount, invoiceRefCount, paymentRefCount, versionCount] = await Promise.all([
    SaasSubscription.countDocuments({ planId }),
    SaasSubscription.countDocuments({
      $or: [{ 'planChangeHistory.fromPlanId': planId }, { 'planChangeHistory.toPlanId': planId }, { scheduledPlanId: planId }],
    }),
    SaasInvoice.countDocuments({ planId }),
    SaasPayment.countDocuments({ planId }),
    SaasPlanVersion.countDocuments({ planId }),
  ]);

  if (subRefCount > 0 || historyRefCount > 0 || invoiceRefCount > 0 || paymentRefCount > 0 || versionCount > 1) {
    const err = new Error(
      'This plan has existing or historical subscriptions, billing records, or version history and cannot be deleted. Archive it instead.'
    );
    err.statusCode = 409;
    err.code = 'PLAN_HAS_HISTORY';
    throw err;
  }

  await SaasPlan.deleteOne({ _id: planId });
  await logPlanAudit({
    actorUser: adminUser,
    action: 'SAAS_PLAN_DELETED',
    planId,
    previousState: { code: plan.code, name: plan.name },
  });

  return { deleted: true, planId };
}

async function startTrialForTenant(tenantId, planCodeOrId = null, { actorUserId = null } = {}) {
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }

  // Prevent duplicate trial abuse
  const priorTrialOrSub = await SaasSubscription.findOne({ tenantId }).lean();
  if (priorTrialOrSub) {
    const err = new Error('Tenant already has or previously used a SaaS subscription/trial.');
    err.statusCode = 409;
    throw err;
  }

  await ensureDefaultPlans();
  const config = await SaasBillingConfig.getConfig();

  let plan = null;
  if (planCodeOrId && mongoose.Types.ObjectId.isValid(planCodeOrId)) {
    plan = await SaasPlan.findById(planCodeOrId);
  } else if (planCodeOrId) {
    plan = await SaasPlan.findOne({ code: String(planCodeOrId).toUpperCase() });
  } else {
    plan = await SaasPlan.findOne({ status: 'PUBLISHED', isPublic: true }).sort({ sortOrder: 1 });
  }

  if (!plan) {
    const err = new Error('No published SaaS plan available for trial.');
    err.statusCode = 404;
    throw err;
  }

  const trialDays = Number(plan.trialDays ?? config.defaultTrialDays ?? 14);
  const now = new Date();
  const trialEnd = addDays(now, trialDays);
  const subNum = `SUB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const sub = await SaasSubscription.create({
    subscriptionNumber: subNum,
    tenantId,
    planId: plan._id,
    planSnapshot: {
      planVersion: plan.version || 1,
      planName: plan.name,
      agreedPrice: Number(plan.pricing?.monthly || 0),
      currency: plan.pricing?.currency || 'INR',
      enabledFeatures: Array.isArray(plan.enabledFeatures) ? [...plan.enabledFeatures] : [],
      limits: plan.limits ? { ...plan.limits } : null,
      capturedAt: now,
    },
    status: 'TRIALING',
    billingInterval: 'MONTHLY',
    startDate: now,
    trialStartDate: now,
    trialEndDate: trialEnd,
    currentPeriodStart: now,
    currentPeriodEnd: trialEnd,
    nextBillingDate: trialEnd,
    planChangeHistory: [
      { fromPlanId: null, toPlanId: plan._id, action: 'INITIAL', reason: 'Free trial started', actorUserId, effectiveAt: now },
    ],
    auditLogs: [
      { action: 'TRIAL_STARTED', previousStatus: '', newStatus: 'TRIALING', reason: `${trialDays}-day trial started`, actorUserId },
    ],
  });

  await syncTenantSubscriptionSnapshot(tenantId, sub, plan.name);
  await notifyTenantOwners(tenantId, {
    eventKey: `trial-start-${sub._id}`,
    subject: `Your ${plan.name} Free Trial Has Started`,
    message: `Your ${trialDays}-day free trial for ${plan.name} is active until ${trialEnd.toDateString()}.`,
  });

  return sub;
}

async function extendTrial(subscriptionId, extraDays, reason = '', adminUser = null) {
  const days = Number(extraDays);
  if (!Number.isInteger(days) || days < 1 || days > 90) {
    const err = new Error('Trial extension must be between 1 and 90 days.');
    err.statusCode = 400;
    throw err;
  }
  const sub = await SaasSubscription.findById(subscriptionId).populate('planId');
  if (!sub) {
    const err = new Error('Subscription not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!['TRIALING', 'EXPIRED'].includes(sub.status)) {
    const err = new Error(`Cannot extend trial while subscription is ${sub.status}.`);
    err.statusCode = 409;
    throw err;
  }

  const baseDate = sub.trialEndDate && new Date(sub.trialEndDate) > new Date() ? new Date(sub.trialEndDate) : new Date();
  const newEnd = addDays(baseDate, days);
  const prevStatus = sub.status;
  if (sub.status === 'EXPIRED') {
    sub.status = 'TRIALING';
  }
  sub.trialEndDate = newEnd;
  sub.currentPeriodEnd = newEnd;
  sub.nextBillingDate = newEnd;
  sub.auditLogs.push({
    action: 'TRIAL_EXTENDED',
    previousStatus: prevStatus,
    newStatus: sub.status,
    reason: reason || `Extended trial by ${days} days`,
    actorUserId: adminUser?._id || null,
  });
  await sub.save();
  await syncTenantSubscriptionSnapshot(sub.tenantId, sub, sub.planId?.name || '');
  return sub;
}

function computePlanAmount(
  plan,
  billingInterval,
  { discountPercent = 0, customPriceOverride = null, includeSetupFee = false } = {}
) {
  const interval = String(billingInterval || 'MONTHLY').toUpperCase();
  const intervalField =
    interval === 'ANNUAL'
      ? 'annual'
      : interval === 'HALF_YEARLY'
        ? 'halfYearly'
        : interval === 'QUARTERLY'
          ? 'quarterly'
          : 'monthly';

  const rawIntervalPrice =
    customPriceOverride !== null && customPriceOverride !== undefined
      ? Number(customPriceOverride)
      : Number(plan.pricing?.[intervalField] || 0);

  const setupFee =
    includeSetupFee && customPriceOverride === null ? Math.max(0, Number(plan.pricing?.setupFee || 0)) : 0;
  const basePrice = rawIntervalPrice + setupFee;

  const planDiscountPct =
    customPriceOverride === null ? Math.min(100, Math.max(0, Number(plan.pricing?.discounts?.[intervalField] || 0))) : 0;
  const subDiscountPct = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const combinedDiscountPct = Math.min(100, planDiscountPct + subDiscountPct);
  const discountAmount = Math.round(((rawIntervalPrice * combinedDiscountPct) / 100) * 100) / 100;
  const taxableAmount = Math.max(0, Math.round((basePrice - discountAmount) * 100) / 100);
  return { basePrice, setupFee, discountAmount, taxableAmount };
}

function computeIndianGst(taxableAmount, customerState = '', billingConfig = null) {
  const tax = billingConfig?.taxConfig || { gstEnabled: false, gstRatePercent: 0, sellerState: 'Tamil Nadu' };
  if (!tax.gstEnabled || !tax.gstRatePercent) {
    return {
      gstEnabled: false,
      gstRatePercent: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      totalTax: 0,
      placeOfSupply: customerState || '',
      taxExemptReason: 'GST not enabled on platform configuration',
    };
  }

  const rate = Number(tax.gstRatePercent);
  const totalTax = Math.round(((taxableAmount * rate) / 100) * 100) / 100;
  const sameState =
    customerState &&
    tax.sellerState &&
    customerState.trim().toLowerCase() === tax.sellerState.trim().toLowerCase();

  if (sameState) {
    const half = Math.round((totalTax / 2) * 100) / 100;
    return {
      gstEnabled: true,
      gstRatePercent: rate,
      cgstAmount: half,
      sgstAmount: Math.round((totalTax - half) * 100) / 100,
      igstAmount: 0,
      totalTax,
      placeOfSupply: customerState,
      taxExemptReason: '',
    };
  }

  return {
    gstEnabled: true,
    gstRatePercent: rate,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: totalTax,
    totalTax,
    placeOfSupply: customerState || 'Interstate',
    taxExemptReason: '',
  };
}

async function createInvoiceForOrder({ tenant, subscription, plan, billingInterval, periodStart, periodEnd, subtotal, discountAmount, taxableAmount, isSandboxOrder = false }) {
  const config = await SaasBillingConfig.getConfig();
  const invoiceNumber = await SaasBillingConfig.allocateNextInvoiceNumber();
  const taxBreakdown = computeIndianGst(taxableAmount, tenant.state, config);
  const totalAmount = Math.round((taxableAmount + taxBreakdown.totalTax) * 100) / 100;

  const invoice = await SaasInvoice.create({
    invoiceNumber,
    tenantId: tenant._id,
    subscriptionId: subscription._id,
    planName: plan.name,
    billingInterval,
    periodStart,
    periodEnd,
    environment: isSandboxOrder ? 'SANDBOX' : 'LIVE',
    isTestInvoice: Boolean(isSandboxOrder),
    sellerInfo: config.sellerInfo || {},
    customerInfo: {
      name: tenant.name,
      email: tenant.contactEmail || '',
      phone: tenant.contactPhone || '',
      address: tenant.address || '',
      city: tenant.city || '',
      state: tenant.state || '',
      country: tenant.country || 'India',
      gstin: tenant.gstin || '',
    },
    subtotal,
    discountAmount,
    taxableAmount,
    taxConfig: {
      gstEnabled: taxBreakdown.gstEnabled,
      gstRatePercent: taxBreakdown.gstRatePercent,
      cgstAmount: taxBreakdown.cgstAmount,
      sgstAmount: taxBreakdown.sgstAmount,
      igstAmount: taxBreakdown.igstAmount,
      placeOfSupply: taxBreakdown.placeOfSupply,
      taxExemptReason: taxBreakdown.taxExemptReason,
    },
    totalAmount,
    currency: plan.pricing?.currency || 'INR',
    status: 'ISSUED',
    issuedAt: new Date(),
    dueDate: addDays(new Date(), 7),
  });

  return invoice;
}

/**
 * Create a checkout order for a tenant's SaaS subscription (upgrade, renewal, or trial conversion).
 * Prices are ALWAYS computed on the backend from SaasPlan + Tenant discount, never from frontend input.
 */
async function createBillingCheckoutOrder(tenantId, { planId = null, billingInterval = 'MONTHLY' } = {}, adminUser = null) {
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }

  let sub = await SaasSubscription.findOne({ tenantId }).sort({ createdAt: -1 });
  let plan = null;
  if (planId && mongoose.Types.ObjectId.isValid(planId)) {
    plan = await SaasPlan.findById(planId);
  } else if (sub?.planId) {
    plan = await SaasPlan.findById(sub.planId);
  }
  if (!plan) {
    const err = new Error('Target SaaS plan not found.');
    err.statusCode = 404;
    throw err;
  }

  const interval = String(billingInterval || sub?.billingInterval || 'MONTHLY').toUpperCase();
  if (!INTERVAL_MONTHS[interval]) {
    const err = new Error('Invalid billingInterval. Use MONTHLY, QUARTERLY, HALF_YEARLY, or ANNUAL.');
    err.statusCode = 400;
    throw err;
  }

  const isSamePlanRenewal = Boolean(sub && String(sub.planId) === String(plan._id));
  if (!isSamePlanRenewal) {
    assertPlanAccessibleToTenant(plan, tenantId);
  }
  if (plan.status !== 'PUBLISHED' && !isSamePlanRenewal) {
    const err = new Error('Selected subscription plan is not currently available for purchase.');
    err.statusCode = 400;
    throw err;
  }

  const now = new Date();
  if (!sub) {
    const subNum = `SUB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    sub = await SaasSubscription.create({
      subscriptionNumber: subNum,
      tenantId,
      planId: plan._id,
      status: 'PAST_DUE',
      billingInterval: interval,
      startDate: now,
      currentPeriodStart: now,
      currentPeriodEnd: now,
      nextBillingDate: now,
      planChangeHistory: [
        { fromPlanId: null, toPlanId: plan._id, action: 'INITIAL', reason: 'Direct checkout initiated', actorUserId: adminUser?._id || null },
      ],
    });
  }

  const { basePrice, discountAmount, taxableAmount } = computePlanAmount(plan, interval, {
    discountPercent: sub.discountPercent || 0,
    customPriceOverride: String(sub.planId) === String(plan._id) ? sub.customPriceOverride : null,
  });

  const periodStart = now;
  const periodEnd = addMonths(now, INTERVAL_MONTHS[interval]);
  const isSandboxMode = paymentGateway.getConfiguredProvider() === 'SANDBOX' || Boolean(tenant.isTestTenant);

  const invoice = await createInvoiceForOrder({
    tenant,
    subscription: sub,
    plan,
    billingInterval: interval,
    periodStart,
    periodEnd,
    subtotal: basePrice,
    discountAmount,
    taxableAmount,
    isSandboxOrder: isSandboxMode,
  });

  const amountPaise = Math.round(invoice.totalAmount * 100);
  const gwOrder = await paymentGateway.createOrder({
    amountPaise,
    currency: invoice.currency,
    receipt: invoice.invoiceNumber,
    notes: {
      tenantId: String(tenant._id),
      subscriptionId: String(sub._id),
      planId: String(plan._id),
      invoiceId: String(invoice._id),
    },
  });

  const isSandboxOrder = gwOrder.provider === 'SANDBOX' || Boolean(tenant.isTestTenant);
  const payment = await SaasPayment.create({
    tenantId: tenant._id,
    subscriptionId: sub._id,
    planId: plan._id,
    invoiceId: invoice._id,
    amount: invoice.totalAmount,
    amountPaise,
    currency: invoice.currency,
    environment: isSandboxOrder ? 'SANDBOX' : 'LIVE',
    isTestTransaction: isSandboxOrder,
    billingInterval: interval,
    provider: gwOrder.provider,
    providerOrderId: gwOrder.orderId,
    status: 'CREATED',
    createdBy: adminUser?._id || null,
  });

  return {
    order: gwOrder,
    payment,
    invoice,
    subscription: sub,
    plan,
  };
}

async function finalizeCapturedPayment({
  payment,
  providerPaymentId,
  signature = '',
  actorUserId = null,
  source = 'VERIFY',
  expectedAmountPaise = null,
  expectedCurrency = null,
  webhookProvider = null,
}) {
  // Environment isolation: a SANDBOX webhook/provider can never capture a LIVE order
  if (webhookProvider === 'SANDBOX' && payment.environment === 'LIVE') {
    const err = new Error('Sandbox payment events cannot activate live subscriptions.');
    err.statusCode = 403;
    throw err;
  }
  if (expectedAmountPaise !== null && expectedAmountPaise !== undefined && Number(expectedAmountPaise) !== Number(payment.amountPaise)) {
    const err = new Error(`Payment amount mismatch (expected ${payment.amountPaise} paise, got ${expectedAmountPaise}).`);
    err.statusCode = 400;
    err.code = 'PAYMENT_AMOUNT_MISMATCH';
    throw err;
  }
  if (expectedCurrency && String(expectedCurrency).toUpperCase() !== String(payment.currency || 'INR').toUpperCase()) {
    const err = new Error(`Payment currency mismatch (expected ${payment.currency}, got ${expectedCurrency}).`);
    err.statusCode = 400;
    err.code = 'PAYMENT_CURRENCY_MISMATCH';
    throw err;
  }

  const now = new Date();
  // Atomic state transition prevents concurrent verify + webhook from double-extending subscription period.
  // Also supports safe crash recovery when status === 'CAPTURED' but activationStatus !== 'COMPLETED'.
  const setFields = {
    status: 'CAPTURED',
    activationStatus: 'PROCESSING',
    providerPaymentId,
    paidAt: payment.paidAt || now,
  };
  if (signature) setFields.providerSignature = signature;

  const claimedPayment = await SaasPayment.findOneAndUpdate(
    {
      _id: payment._id,
      $or: [
        { status: { $in: ['CREATED', 'AUTHORIZED', 'FAILED'] } },
        { status: 'CAPTURED', activationStatus: { $in: ['PENDING', 'FAILED'] } },
      ],
    },
    { $set: setFields },
    { returnDocument: 'after' }
  );

  if (!claimedPayment) {
    const currentPayment = await SaasPayment.findById(payment._id);
    if (currentPayment?.status === 'CAPTURED') {
      const sub = await SaasSubscription.findById(currentPayment.subscriptionId).populate('planId');
      const invoice = await SaasInvoice.findById(currentPayment.invoiceId);
      return { alreadyCaptured: true, payment: currentPayment, subscription: sub, invoice };
    }
    const err = new Error(`Payment cannot be captured from status ${currentPayment?.status || 'UNKNOWN'}.`);
    err.statusCode = 409;
    throw err;
  }

  payment = claimedPayment;
  const { runWithOptionalTransaction } = require('../utils/membershipSync');
  let txOut;
  try {
    txOut = await runWithOptionalTransaction(async (session) => {
      const opts = session ? { session } : {};
      const inv = await SaasInvoice.findByIdAndUpdate(
        payment.invoiceId,
        { $set: { status: 'PAID', paidAt: payment.paidAt || now, paymentId: payment._id, paymentReference: providerPaymentId } },
        { returnDocument: 'after', ...opts }
      );

      const subDoc = await SaasSubscription.findById(payment.subscriptionId).session(session || null);
      const targetPlanDoc = await SaasPlan.findById(payment.planId).session(session || null);
      const alreadyApplied = (subDoc.auditLogs || []).some(
        (a) => a.reason && String(a.reason).includes(`paymentId=${String(payment._id)}`)
      );

      if (!alreadyApplied) {
        const prevStatus = subDoc.status;
        const prevPlanId = subDoc.planId;
        const planChanged = String(prevPlanId) !== String(payment.planId);

        const periodBase =
          subDoc.status === 'ACTIVE' && subDoc.currentPeriodEnd && new Date(subDoc.currentPeriodEnd) > now
            ? new Date(subDoc.currentPeriodEnd)
            : now;
        const periodEnd = addMonths(periodBase, INTERVAL_MONTHS[payment.billingInterval] || 1);

        subDoc.planId = payment.planId;
        subDoc.planVersion = targetPlanDoc?.version || subDoc.planVersion || 1;
        subDoc.planSnapshot = buildPlanSnapshot(targetPlanDoc, {
          billingInterval: payment.billingInterval,
          agreedPrice: planChanged ? null : (subDoc.customPriceOverride ?? null),
          capturedAt: now,
        });
        if (planChanged) {
          subDoc.customPriceOverride = null;
        }
        subDoc.billingInterval = payment.billingInterval;
        subDoc.scheduledPlanId = null;
        subDoc.scheduledBillingInterval = null;
        subDoc.status = 'ACTIVE';
        subDoc.currentPeriodStart = periodBase;
        subDoc.currentPeriodEnd = periodEnd;
        subDoc.nextBillingDate = periodEnd;
        subDoc.gracePeriodEnd = null;
        subDoc.cancelAtPeriodEnd = false;
        subDoc.renewalRetryCount = 0;

        if (planChanged) {
          subDoc.planChangeHistory.push({
            fromPlanId: prevPlanId,
            toPlanId: payment.planId,
            action: 'UPGRADE',
            reason: `Paid ${source} (${providerPaymentId})`,
            actorUserId,
            effectiveAt: now,
          });
        }

        subDoc.auditLogs.push({
          action: prevStatus === 'SUSPENDED' ? 'SUBSCRIPTION_REACTIVATED' : 'PAYMENT_CAPTURED',
          previousStatus: prevStatus,
          newStatus: 'ACTIVE',
          reason: `Payment ${providerPaymentId} captured via ${source} (paymentId=${String(payment._id)})`,
          actorUserId,
        });
        await subDoc.save(opts);
      }

      await SaasPayment.updateOne(
        { _id: payment._id },
        { $set: { activationStatus: 'COMPLETED' } },
        opts
      );
      payment.activationStatus = 'COMPLETED';

      return { invoice: inv, sub: subDoc, targetPlan: targetPlanDoc };
    });
  } catch (actErr) {
    await SaasPayment.updateOne(
      { _id: payment._id, activationStatus: 'PROCESSING' },
      { $set: { activationStatus: 'FAILED', failureReason: String(actErr?.message || 'Activation failed').slice(0, 500) } }
    ).catch(() => {});
    throw actErr;
  }

  const { invoice, sub, targetPlan } = txOut;

  await syncTenantSubscriptionSnapshot(sub.tenantId, sub, targetPlan?.name || '');
  await entitlementService.reconcileTenantUsage(sub.tenantId);
  entitlementService.invalidateEntitlementCache(sub.tenantId);
  try {
    require('../utils/dashboardCache').invalidateAdminDashboards(sub.tenantId);
  } catch {
    // non-fatal
  }

  await notifyTenantOwners(sub.tenantId, {
    eventKey: `payment-${payment._id}`,
    subject: `Payment Confirmed — ${invoice?.invoiceNumber || ''}`,
    message: `Your payment of ${payment.currency} ${payment.amount} for ${targetPlan?.name || 'SaaS Plan'} is confirmed. Invoice: ${invoice?.invoiceNumber}.`,
  });

  return { alreadyCaptured: false, payment, subscription: sub, invoice };
}

async function verifyAndCapturePayment(tenantId, { orderId, paymentId, signature }, adminUser = null) {
  if (!orderId || !paymentId || !signature) {
    const err = new Error('orderId, paymentId, and signature are required.');
    err.statusCode = 400;
    throw err;
  }

  const payment = await SaasPayment.findOne({ providerOrderId: orderId });
  if (!payment) {
    const err = new Error('Payment order not found.');
    err.statusCode = 404;
    throw err;
  }

  if (String(payment.tenantId) !== String(tenantId)) {
    const err = new Error('Forbidden: payment order belongs to a different gym tenant.');
    err.statusCode = 403;
    throw err;
  }

  const validSig = paymentGateway.verifyPaymentSignature({ orderId, paymentId, signature });
  if (!validSig) {
    // Never downgrade an already CAPTURED or REFUNDED payment on a forged/invalid signature replay
    if (!['CAPTURED', 'REFUNDED'].includes(payment.status)) {
      payment.status = 'FAILED';
      payment.failureReason = 'Invalid payment signature';
      await payment.save();
    }
    const err = new Error('Invalid payment signature verification failed.');
    err.statusCode = 400;
    throw err;
  }

  return finalizeCapturedPayment({
    payment,
    providerPaymentId: paymentId,
    signature,
    actorUserId: adminUser?._id || null,
    source: 'CHECKOUT_VERIFY',
  });
}

async function processWebhook({ rawBody, signature, payload, provider = 'SANDBOX' }) {
  if (!paymentGateway.verifyWebhookSignature({ rawBody, signature })) {
    const err = new Error('Invalid webhook signature.');
    err.statusCode = 401;
    throw err;
  }

  const eventId = String(payload?.eventId || payload?.id || '').trim();
  const eventType = String(payload?.event || '').trim();
  if (!eventId || !eventType) {
    const err = new Error('Webhook eventId and event type are required.');
    err.statusCode = 400;
    throw err;
  }

  const payloadHash = crypto
    .createHash('sha256')
    .update(Buffer.isBuffer(rawBody) ? rawBody : JSON.stringify(payload || {}))
    .digest('hex');

  // Idempotency guard via unique eventId index
  let webhookDoc;
  try {
    webhookDoc = await SaasWebhookEvent.create({
      provider,
      eventId,
      eventType,
      payloadHash,
      status: 'PROCESSING',
    });
  } catch (err) {
    if (err?.code === 11000) {
      return { duplicate: true, eventId, status: 'ALREADY_PROCESSED' };
    }
    throw err;
  }

  try {
    const entity = payload?.payload?.payment?.entity || payload?.payload?.order?.entity || payload?.payload?.refund?.entity || {};
    const orderId = entity.order_id || (eventType.startsWith('order.') ? entity.id : '') || payload?.orderId || '';
    const paymentId = entity.payment_id || (eventType.startsWith('payment.') ? entity.id : '') || payload?.paymentId || '';

    let payment = null;
    if (orderId) {
      payment = await SaasPayment.findOne({ providerOrderId: orderId });
    }
    if (!payment && paymentId) {
      payment = await SaasPayment.findOne({ providerPaymentId: paymentId });
    }

    if (!payment) {
      const PendingGymRegistration = require('../models/PendingGymRegistration');
      const pendingReg = orderId
        ? await PendingGymRegistration.findOne({ 'payment.orderId': orderId })
        : null;
      if (pendingReg) {
        webhookDoc.providerOrderId = orderId;
        webhookDoc.providerPaymentId = paymentId || '';
        if (eventType === 'payment.captured' || eventType === 'order.paid') {
          const pubRegService = require('./publicGymRegistrationService');
          const res = await pubRegService.finalizePendingRegistration({
            pendingReg,
            paymentId: paymentId || `wh_${eventId}`,
            signature,
            source: 'WEBHOOK',
          });
          webhookDoc.tenantId = res.tenant?._id || pendingReg.activatedTenantId || null;
          webhookDoc.status = 'PROCESSED';
          webhookDoc.processedAt = new Date();
          await webhookDoc.save();
          return { duplicate: false, eventId, status: 'PROCESSED', registrationRef: pendingReg.registrationRef };
        }
        if (eventType === 'payment.failed' && pendingReg.status !== 'COMPLETED') {
          const pubRegService = require('./publicGymRegistrationService');
          await pubRegService.markRegistrationPaymentStatus({
            orderId,
            status: 'FAILED',
            reason: entity.error_description || 'Payment failed at gateway',
          });
          webhookDoc.status = 'PROCESSED';
          webhookDoc.processedAt = new Date();
          await webhookDoc.save();
          return { duplicate: false, eventId, status: 'PROCESSED' };
        }
      }

      webhookDoc.status = 'IGNORED';
      webhookDoc.errorMessage = 'No matching server-created payment order found.';
      webhookDoc.processedAt = new Date();
      await webhookDoc.save();
      return { duplicate: false, ignored: true, eventId };
    }

    webhookDoc.tenantId = payment.tenantId;
    webhookDoc.providerOrderId = payment.providerOrderId || '';
    webhookDoc.providerPaymentId = paymentId || payment.providerPaymentId || '';

    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      await finalizeCapturedPayment({
        payment,
        providerPaymentId: paymentId || payment.providerPaymentId || `wh_${eventId}`,
        source: 'WEBHOOK',
        expectedAmountPaise: entity.amount !== undefined ? Number(entity.amount) : null,
        expectedCurrency: entity.currency || null,
        webhookProvider: provider,
      });
    } else if (eventType === 'payment.failed') {
      // Out-of-order protection: never downgrade an already CAPTURED payment to FAILED
      if (payment.status !== 'CAPTURED' && payment.status !== 'REFUNDED') {
        payment.status = 'FAILED';
        payment.failureReason = entity.error_description || 'Payment failed at gateway';
        await payment.save();
      }
    } else if (eventType === 'refund.processed') {
      if (payment.status === 'CAPTURED') {
        payment.status = 'REFUNDED';
        payment.refund = {
          ...(payment.refund?.toObject ? payment.refund.toObject() : payment.refund || {}),
          refundId: entity.id || `rfnd_${eventId}`,
          amount: entity.amount ? entity.amount / 100 : payment.amount,
          status: 'PROCESSED',
          refundedAt: new Date(),
        };
        await payment.save();
        if (payment.invoiceId) {
          await SaasInvoice.updateOne({ _id: payment.invoiceId }, { $set: { status: 'REFUNDED' } });
        }
      }
    }

    webhookDoc.status = 'PROCESSED';
    webhookDoc.processedAt = new Date();
    await webhookDoc.save();
    return { duplicate: false, processed: true, eventId, tenantId: String(payment.tenantId) };
  } catch (err) {
    webhookDoc.status = 'FAILED';
    webhookDoc.errorMessage = err.message;
    await webhookDoc.save();
    throw err;
  }
}

function classifyPlanAction({ sub, currentPlan, targetPlan, targetInterval, hasOutstandingInvoice = false }) {
  if (!sub || !currentPlan) {
    return { actionType: 'SUBSCRIBE', label: 'Subscribe' };
  }
  const samePlan = String(currentPlan._id) === String(targetPlan._id);
  const sameInterval = String(sub.billingInterval || 'MONTHLY').toUpperCase() === String(targetInterval || 'MONTHLY').toUpperCase();

  if (samePlan) {
    if (hasOutstandingInvoice && ['PAST_DUE', 'GRACE_PERIOD', 'SUSPENDED'].includes(sub.status)) {
      return { actionType: 'PAYMENT_REQUIRED', label: 'Pay Outstanding Invoice' };
    }
    if (sub.status === 'CANCELLED' || sub.cancelAtPeriodEnd) {
      return { actionType: 'RESUME', label: 'Resume Subscription' };
    }
    if (['EXPIRED', 'SUSPENDED', 'PAST_DUE', 'GRACE_PERIOD', 'TRIALING'].includes(sub.status)) {
      return { actionType: 'RENEW', label: sub.status === 'TRIALING' ? 'Activate Plan' : 'Renew Subscription' };
    }
    if (!sameInterval) {
      return { actionType: 'CHANGE_BILLING_CYCLE', label: 'Change Billing Cycle' };
    }
    return { actionType: 'CURRENT_PLAN', label: 'Current Plan' };
  }

  const curOrder = Number(currentPlan.sortOrder ?? 0);
  const tgtOrder = Number(targetPlan.sortOrder ?? 0);
  const curMonthly = Number(currentPlan.pricing?.monthly ?? 0);
  const tgtMonthly = Number(targetPlan.pricing?.monthly ?? 0);

  const isUpgrade = tgtOrder > curOrder || (tgtOrder === curOrder && tgtMonthly > curMonthly);
  if (isUpgrade) {
    return { actionType: 'UPGRADE', label: 'Upgrade Plan' };
  }
  return { actionType: 'DOWNGRADE', label: 'Downgrade Plan' };
}

function validateUsageAgainstLimits(usage = {}, rawLimits = {}) {
  const limits = entitlementService.normalizeLimits(rawLimits);
  const checks = [
    { resource: 'branches', label: 'Branches', current: Number(usage.branches || 0), limit: limits.maxBranches, route: '/admin/branches' },
    { resource: 'activeMembers', label: 'Active Members', current: Number(usage.activeMembers || 0), limit: limits.maxActiveMembers, route: '/admin/clients' },
    { resource: 'employees', label: 'Employees', current: Number(usage.employees || 0), limit: limits.maxEmployees, route: '/admin/employees' },
    { resource: 'trainers', label: 'Trainers', current: Number(usage.trainers || 0), limit: limits.maxTrainers, route: '/admin/trainers' },
    { resource: 'biometricDevices', label: 'Biometric Devices', current: Number(usage.biometricDevices || 0), limit: limits.maxBiometricDevices, route: '/admin/biometric' },
  ];
  const exceededLimits = checks.filter((c) => c.limit >= 0 && c.current > c.limit);
  return { eligible: exceededLimits.length === 0, exceededLimits, checks };
}

async function previewPlanChange(tenantId, { targetPlanId, billingInterval = null } = {}) {
  const [tenant, ent, targetPlan, config] = await Promise.all([
    Tenant.findById(tenantId).lean(),
    entitlementService.getTenantEntitlements(tenantId, { bypassCache: true }),
    SaasPlan.findById(targetPlanId).lean(),
    SaasBillingConfig.getConfig(),
  ]);
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!targetPlan) {
    const err = new Error('Target SaaS plan not found.');
    err.statusCode = 404;
    throw err;
  }

  const sub = ent.subscription;
  const currentPlan = ent.plan;
  const interval = String(billingInterval || sub?.billingInterval || 'MONTHLY').toUpperCase();
  if (!INTERVAL_MONTHS[interval]) {
    const err = new Error('Invalid billingInterval. Use MONTHLY, QUARTERLY, HALF_YEARLY, or ANNUAL.');
    err.statusCode = 400;
    throw err;
  }

  const classification = classifyPlanAction({
    sub,
    currentPlan,
    targetPlan,
    targetInterval: interval,
  });

  const { basePrice, discountAmount, taxableAmount } = computePlanAmount(targetPlan, interval, {
    discountPercent: sub?.discountPercent || 0,
    customPriceOverride: sub && String(sub.planId) === String(targetPlan._id) ? sub.customPriceOverride : null,
  });
  const taxBreakdown = computeIndianGst(taxableAmount, tenant.state, config);
  const totalPayable = Math.round((taxableAmount + taxBreakdown.totalTax) * 100) / 100;

  const currentFeatures = new Set(currentPlan?.enabledFeatures || ent.features || []);
  const targetFeatures = new Set(targetPlan.enabledFeatures || []);
  const newlyUnlockedFeatures = [...targetFeatures].filter((f) => !currentFeatures.has(f));
  const removedFeatures = [...currentFeatures].filter((f) => !targetFeatures.has(f));

  const limitValidation = validateUsageAgainstLimits(ent.usage, targetPlan.limits);
  const now = new Date();
  const isScheduledDowngrade = classification.actionType === 'DOWNGRADE' && sub?.status === 'ACTIVE';
  const effectiveDate = isScheduledDowngrade && sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd) : now;
  const periodBase =
    !isScheduledDowngrade && sub?.status === 'ACTIVE' && sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) > now
      ? new Date(sub.currentPeriodEnd)
      : effectiveDate;
  const newPeriodEnd = addMonths(periodBase, INTERVAL_MONTHS[interval]);

  return {
    actionType: classification.actionType,
    actionLabel: classification.label,
    eligible: classification.actionType === 'DOWNGRADE' ? limitValidation.eligible : true,
    exceededLimits: classification.actionType === 'DOWNGRADE' ? limitValidation.exceededLimits : [],
    limitChecks: limitValidation.checks,
    currentPlan: currentPlan ? { _id: currentPlan._id, name: currentPlan.name, code: currentPlan.code } : null,
    targetPlan: { _id: targetPlan._id, name: targetPlan.name, code: targetPlan.code, limits: targetPlan.limits },
    currentBillingInterval: sub?.billingInterval || null,
    targetBillingInterval: interval,
    currentPeriodEnd: sub?.currentPeriodEnd || null,
    effectiveDate,
    newPeriodStart: periodBase,
    newPeriodEnd,
    isScheduledDowngrade,
    pricing: {
      currency: targetPlan.pricing?.currency || 'INR',
      subtotal: basePrice,
      discountAmount,
      taxableAmount,
      taxBreakdown,
      totalPayable,
      prorationSupported: false,
      prorationPolicy: 'Upgrades activate immediately and extend your billing cycle from the current period end; downgrades take effect at the end of the current paid period.',
    },
    newlyUnlockedFeatures,
    removedFeatures,
  };
}

async function requestPlanChange(tenantId, { targetPlanId, billingInterval = null, mode = 'AUTO' }, adminUser = null) {
  const sub = await SaasSubscription.findOne({ tenantId }).sort({ createdAt: -1 }).populate('planId');
  if (!sub) {
    return createBillingCheckoutOrder(tenantId, { planId: targetPlanId, billingInterval: billingInterval || 'MONTHLY' }, adminUser);
  }
  const targetPlan = await SaasPlan.findById(targetPlanId);
  if (!targetPlan) {
    const err = new Error('Target SaaS plan not found.');
    err.statusCode = 404;
    throw err;
  }
  if (targetPlan.status !== 'PUBLISHED' && String(sub.planId?._id || sub.planId) !== String(targetPlan._id)) {
    const err = new Error('Target SaaS plan is not currently published.');
    err.statusCode = 400;
    throw err;
  }
  if (String(sub.planId?._id || sub.planId) !== String(targetPlan._id)) {
    assertPlanAccessibleToTenant(targetPlan, tenantId);
  }

  const interval = String(billingInterval || sub.billingInterval || 'MONTHLY').toUpperCase();
  const classification = classifyPlanAction({
    sub,
    currentPlan: sub.planId,
    targetPlan,
    targetInterval: interval,
  });
  // Security: never allow scheduling an UPGRADE for free via mode='SCHEDULED'
  const isDowngrade =
    classification.actionType === 'DOWNGRADE' ||
    (mode === 'SCHEDULED' && classification.actionType === 'CHANGE_BILLING_CYCLE');

  if (isDowngrade) {
    const ent = await entitlementService.getTenantEntitlements(tenantId, { bypassCache: true });
    const limitCheck = validateUsageAgainstLimits(ent.usage, targetPlan.limits);
    if (!limitCheck.eligible) {
      const summary = limitCheck.exceededLimits
        .map((c) => `${c.label}: ${c.current} used vs ${c.limit} allowed`)
        .join('; ');
      const err = new Error(`Cannot downgrade to ${targetPlan.name} because current usage exceeds plan limits (${summary}).`);
      err.statusCode = 409;
      err.code = 'DOWNGRADE_LIMIT_EXCEEDED';
      err.exceededLimits = limitCheck.exceededLimits;
      throw err;
    }

    if (sub.status === 'ACTIVE') {
      sub.scheduledPlanId = targetPlan._id;
      sub.scheduledBillingInterval = interval;
      sub.planChangeHistory.push({
        fromPlanId: sub.planId?._id || null,
        toPlanId: targetPlan._id,
        action: 'SCHEDULED_DOWNGRADE',
        reason: 'Scheduled downgrade for end of current billing period',
        actorUserId: adminUser?._id || null,
        effectiveAt: sub.currentPeriodEnd || new Date(),
      });
      await sub.save();
      entitlementService.invalidateEntitlementCache(tenantId);
      return { scheduled: true, subscription: sub, targetPlan };
    }
  }

  // Upgrade, cycle change, or trial conversion creates a checkout order
  return createBillingCheckoutOrder(
    tenantId,
    { planId: targetPlan._id, billingInterval: interval },
    adminUser
  );
}

async function cancelSubscription(tenantId, { immediate = false, reason = '' } = {}, adminUser = null) {
  const sub = await SaasSubscription.findOne({ tenantId }).sort({ createdAt: -1 }).populate('planId');
  if (!sub) {
    const err = new Error('No active subscription found.');
    err.statusCode = 404;
    throw err;
  }

  const prevStatus = sub.status;
  sub.cancellationReason = String(reason || '').trim();
  sub.cancelledAt = new Date();

  if (immediate || sub.status === 'TRIALING' || sub.status === 'SUSPENDED') {
    assertValidTransition(prevStatus, 'CANCELLED');
    sub.status = 'CANCELLED';
    sub.cancelAtPeriodEnd = false;
  } else {
    sub.cancelAtPeriodEnd = true;
  }

  sub.auditLogs.push({
    action: immediate ? 'SUBSCRIPTION_CANCELLED_IMMEDIATE' : 'SUBSCRIPTION_CANCEL_SCHEDULED',
    previousStatus: prevStatus,
    newStatus: sub.status,
    reason: sub.cancellationReason || 'Cancelled by tenant administrator',
    actorUserId: adminUser?._id || null,
  });
  await sub.save();
  await syncTenantSubscriptionSnapshot(tenantId, sub, sub.planId?.name || '');
  entitlementService.invalidateEntitlementCache(tenantId);

  await notifyTenantOwners(tenantId, {
    eventKey: `cancel-${sub._id}-${Date.now()}`,
    subject: 'SaaS Subscription Cancellation Confirmed',
    message: immediate
      ? 'Your Man & Machine SaaS subscription has been cancelled. Your gym data is safely retained.'
      : `Your subscription is scheduled to cancel at the end of the current period (${sub.currentPeriodEnd?.toDateString() || ''}).`,
  });

  return sub;
}

async function suspendSubscription(subscriptionId, reason = 'Overdue SaaS billing', adminUser = null) {
  const sub = await SaasSubscription.findById(subscriptionId).populate('planId');
  if (!sub) {
    const err = new Error('Subscription not found.');
    err.statusCode = 404;
    throw err;
  }
  const prevStatus = sub.status;
  assertValidTransition(prevStatus, 'SUSPENDED');
  sub.status = 'SUSPENDED';
  sub.auditLogs.push({
    action: 'SUBSCRIPTION_SUSPENDED',
    previousStatus: prevStatus,
    newStatus: 'SUSPENDED',
    reason,
    actorUserId: adminUser?._id || null,
  });
  await sub.save();
  await syncTenantSubscriptionSnapshot(sub.tenantId, sub, sub.planId?.name || '');

  await notifyTenantOwners(sub.tenantId, {
    eventKey: `suspend-${sub._id}-${sub.auditLogs.length}`,
    subject: 'Action Required: Gym SaaS Subscription Suspended',
    message: `Your SaaS subscription has been suspended (${reason}). All gym member, biometric, and financial data is preserved. Log in to Settings → Subscription & Billing to reactivate.`,
  });

  return sub;
}

async function reactivateSubscription(subscriptionId, reason = 'Platform admin reactivation', adminUser = null) {
  const sub = await SaasSubscription.findById(subscriptionId).populate('planId');
  if (!sub) {
    const err = new Error('Subscription not found.');
    err.statusCode = 404;
    throw err;
  }
  const prevStatus = sub.status;
  assertValidTransition(prevStatus, 'ACTIVE');
  const now = new Date();
  sub.status = 'ACTIVE';
  sub.gracePeriodEnd = null;
  if (!sub.currentPeriodEnd || new Date(sub.currentPeriodEnd) < now) {
    sub.currentPeriodStart = now;
    sub.currentPeriodEnd = addMonths(now, INTERVAL_MONTHS[sub.billingInterval] || 1);
    sub.nextBillingDate = sub.currentPeriodEnd;
  }
  sub.auditLogs.push({
    action: 'SUBSCRIPTION_REACTIVATED_OVERRIDE',
    previousStatus: prevStatus,
    newStatus: 'ACTIVE',
    reason,
    actorUserId: adminUser?._id || null,
  });
  await sub.save();
  await syncTenantSubscriptionSnapshot(sub.tenantId, sub, sub.planId?.name || '');
  await entitlementService.reconcileTenantUsage(sub.tenantId);

  await notifyTenantOwners(sub.tenantId, {
    eventKey: `reactivate-${sub._id}-${sub.auditLogs.length}`,
    subject: 'SaaS Subscription Reactivated',
    message: 'Your Man & Machine SaaS subscription is now ACTIVE and all features are restored.',
  });

  return sub;
}

async function assignPlanToTenant(
  tenantId,
  {
    planId,
    billingInterval = 'MONTHLY',
    status = 'ACTIVE',
    isLegacyArrangement = false,
    discountPercent = 0,
    customPriceOverride = null,
    tenantOverrides = undefined,
    effectiveAt = null,
    internalNotes = '',
    reason = 'Platform admin assignment',
  },
  adminUser = null
) {
  const [tenant, plan] = await Promise.all([
    Tenant.findById(tenantId),
    SaasPlan.findById(planId),
  ]);
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!plan) {
    const err = new Error('SaaS plan not found.');
    err.statusCode = 404;
    throw err;
  }

  const overrideFeatureKeys = [
    ...(tenantOverrides?.enabledFeatures || []),
    ...((Array.isArray(tenantOverrides?.featureOverrides) ? tenantOverrides.featureOverrides : [])
      .filter((o) => o?.mode === 'GRANT' && o?.featureKey)
      .map((o) => o.featureKey)),
  ];
  if (overrideFeatureKeys.length) {
    const registry = await entitlementService.getFeatureRegistryList();
    const mergedFeatures = Array.from(
      new Set([...(plan.enabledFeatures || []), ...overrideFeatureKeys])
    );
    const check = entitlementService.validateFeatureCombination(mergedFeatures, registry);
    if (!check.valid) {
      const err = new Error(check.errors[0] || 'Invalid feature override combination.');
      err.statusCode = 400;
      throw err;
    }
  }

  const now = effectiveAt ? new Date(effectiveAt) : new Date();
  let sub = await SaasSubscription.findOne({ tenantId }).sort({ createdAt: -1 });
  const periodEnd = addMonths(now, INTERVAL_MONTHS[billingInterval] || 1);
  const snapshotPayload = {
    planVersion: plan.version || 1,
    planName: plan.name,
    agreedPrice:
      customPriceOverride !== null && customPriceOverride !== undefined && customPriceOverride !== ''
        ? Number(customPriceOverride)
        : Number(
            plan.pricing?.[
              billingInterval === 'ANNUAL'
                ? 'annual'
                : billingInterval === 'HALF_YEARLY'
                  ? 'halfYearly'
                  : billingInterval === 'QUARTERLY'
                    ? 'quarterly'
                    : 'monthly'
            ] || 0
          ),
    currency: plan.pricing?.currency || 'INR',
    enabledFeatures: Array.isArray(plan.enabledFeatures) ? [...plan.enabledFeatures] : [],
    limits: plan.limits ? { ...plan.limits } : null,
    capturedAt: now,
  };

  if (!sub) {
    sub = await SaasSubscription.create({
      subscriptionNumber: `SUB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      tenantId,
      planId: plan._id,
      planVersion: plan.version || 1,
      planSnapshot: snapshotPayload,
      tenantOverrides: tenantOverrides || { customLimits: null, enabledFeatures: [], disabledFeatures: [] },
      status,
      billingInterval,
      startDate: now,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      nextBillingDate: periodEnd,
      isLegacyArrangement: Boolean(isLegacyArrangement),
      discountPercent: Number(discountPercent) || 0,
      customPriceOverride: customPriceOverride !== null && customPriceOverride !== undefined ? Number(customPriceOverride) : null,
      internalNotes,
      planChangeHistory: [
        { fromPlanId: null, toPlanId: plan._id, action: 'ADMIN_ASSIGN', reason, actorUserId: adminUser?._id || null, effectiveAt: now },
      ],
      auditLogs: [
        { action: 'ADMIN_PLAN_ASSIGNED', previousStatus: '', newStatus: status, reason, actorUserId: adminUser?._id || null },
      ],
    });
  } else {
    const prevPlanId = sub.planId;
    const prevStatus = sub.status;
    sub.planId = plan._id;
    sub.planVersion = plan.version || 1;
    sub.planSnapshot = snapshotPayload;
    if (tenantOverrides !== undefined) {
      sub.tenantOverrides = tenantOverrides;
    }
    sub.billingInterval = billingInterval;
    sub.status = status;
    sub.isLegacyArrangement = Boolean(isLegacyArrangement);
    if (discountPercent !== undefined) sub.discountPercent = Number(discountPercent) || 0;
    if (customPriceOverride !== undefined) {
      sub.customPriceOverride = customPriceOverride !== null && customPriceOverride !== '' ? Number(customPriceOverride) : null;
    }
    if (internalNotes !== undefined) sub.internalNotes = internalNotes;
    sub.planChangeHistory.push({
      fromPlanId: prevPlanId,
      toPlanId: plan._id,
      action: 'ADMIN_ASSIGN',
      reason,
      actorUserId: adminUser?._id || null,
      effectiveAt: now,
    });
    sub.auditLogs.push({
      action: 'ADMIN_PLAN_UPDATED',
      previousStatus: prevStatus,
      newStatus: status,
      reason,
      actorUserId: adminUser?._id || null,
    });
    await sub.save();
  }

  await syncTenantSubscriptionSnapshot(tenantId, sub, plan.name);
  await entitlementService.reconcileTenantUsage(tenantId);
  entitlementService.invalidateEntitlementCache(tenantId);
  if (adminUser?._id) {
    await PlatformAuditLog.create({
      actorUserId: adminUser._id,
      actorRole: adminUser.role || 'PLATFORM_ADMIN',
      action: 'SAAS_PLAN_ASSIGNED_TO_TENANT',
      targetEntity: 'SaasSubscription',
      targetId: String(sub._id),
      tenantId,
      newState: {
        planId: String(plan._id),
        planName: plan.name,
        status: sub.status,
        billingInterval,
        discountPercent: sub.discountPercent,
        customPriceOverride: sub.customPriceOverride,
        isLegacyArrangement: sub.isLegacyArrangement,
      },
      reason: String(reason || '').trim(),
    }).catch(() => {});
  }
  return sub;
}

async function processRefund(paymentId, { amount = null, reason = '' } = {}, adminUser = null) {
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) {
    const err = new Error('A refund reason (at least 3 characters) is required.');
    err.statusCode = 400;
    throw err;
  }

  const existing = await SaasPayment.findById(paymentId);
  if (!existing) {
    const err = new Error('SaaS payment not found.');
    err.statusCode = 404;
    throw err;
  }
  if (existing.status !== 'CAPTURED') {
    const err = new Error('Only captured payments can be refunded.');
    err.statusCode = 400;
    throw err;
  }
  if (existing.refund?.status === 'PENDING') {
    const err = new Error('A refund is already in progress for this payment.');
    err.statusCode = 409;
    throw err;
  }

  const alreadyRefunded = Number(existing.refund?.amount || 0);
  const remainingRefundable = Math.max(0, Number(existing.amount || 0) - alreadyRefunded);
  const refundAmount = amount !== null && amount !== undefined && amount !== '' ? Number(amount) : remainingRefundable;

  if (!Number.isFinite(refundAmount) || refundAmount <= 0) {
    const err = new Error('Refund amount must be greater than zero.');
    err.statusCode = 400;
    throw err;
  }
  if (refundAmount > remainingRefundable) {
    const err = new Error(`Refund amount (${refundAmount}) exceeds remaining refundable balance (${remainingRefundable}).`);
    err.statusCode = 400;
    throw err;
  }

  // Atomic concurrency guard so duplicate clicks cannot issue duplicate gateway refunds
  const locked = await SaasPayment.findOneAndUpdate(
    {
      _id: paymentId,
      status: 'CAPTURED',
      'refund.status': { $ne: 'PENDING' },
    },
    {
      $set: {
        'refund.status': 'PENDING',
        'refund.reason': cleanReason,
        'refund.actorUserId': adminUser?._id || null,
      },
    },
    { returnDocument: 'after' }
  );
  if (!locked) {
    const err = new Error('Payment is already being refunded or is no longer eligible.');
    err.statusCode = 409;
    throw err;
  }

  try {
    const gwRefund = await paymentGateway.createRefund({
      paymentId: locked.providerPaymentId || locked.providerOrderId,
      amountPaise: Math.round(refundAmount * 100),
      reason: cleanReason,
    });

    const totalRefunded = Math.round((alreadyRefunded + refundAmount) * 100) / 100;
    locked.status = totalRefunded >= Number(locked.amount || 0) ? 'REFUNDED' : 'CAPTURED';
    locked.refund = {
      refundId: gwRefund.refundId,
      amount: totalRefunded,
      reason: cleanReason,
      status: 'PROCESSED',
      refundedAt: new Date(),
      actorUserId: adminUser?._id || null,
    };
    await locked.save();

    if (locked.invoiceId && locked.status === 'REFUNDED') {
      await SaasInvoice.updateOne({ _id: locked.invoiceId }, { $set: { status: 'REFUNDED' } });
    }

    const PlatformAuditLog = require('../models/PlatformAuditLog');
    await PlatformAuditLog.create({
      actorUserId: adminUser?._id || null,
      actorRole: adminUser?.role || 'PLATFORM_FINANCE',
      action: 'SAAS_PAYMENT_REFUNDED',
      targetEntity: 'SaasPayment',
      targetId: String(locked._id),
      tenantId: locked.tenantId,
      newState: { refundId: gwRefund.refundId, refundAmount, totalRefunded, status: locked.status },
      reason: cleanReason,
    }).catch(() => {});

    return locked;
  } catch (err) {
    const isAmbiguousTimeout = /ETIMEDOUT|ECONNRESET|ESOCKETTIMEDOUT|EAI_AGAIN|timeout|504/i.test(
      `${err?.code || ''} ${err?.message || ''}`
    );
    await SaasPayment.updateOne(
      { _id: paymentId, 'refund.status': { $in: ['REQUESTED', 'PENDING'] } },
      {
        $set: {
          'refund.status': isAmbiguousTimeout ? 'REQUESTED' : 'FAILED',
          'refund.reason': isAmbiguousTimeout
            ? `${cleanReason} [AMBIGUOUS_TIMEOUT: reconciliation required before retry]`
            : cleanReason,
        },
      }
    ).catch(() => {});
    throw err;
  }
}

async function withdrawScheduledChanges(tenantId, adminUser = null) {
  const sub = await SaasSubscription.findOne({ tenantId }).sort({ createdAt: -1 }).populate('planId');
  if (!sub) {
    const err = new Error('Subscription not found.');
    err.statusCode = 404;
    throw err;
  }
  const prevStatus = sub.status;
  sub.cancelAtPeriodEnd = false;
  sub.scheduledPlanId = null;
  sub.scheduledBillingInterval = null;
  if (sub.status === 'CANCELLED' && sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) > new Date()) {
    const tenantDoc = await Tenant.findById(tenantId).select('status').lean();
    if (tenantDoc?.status === 'SUSPENDED') {
      const err = new Error('Cannot reactivate a suspended tenant subscription directly.');
      err.statusCode = 409;
      throw err;
    }
    assertValidTransition(prevStatus, 'ACTIVE');
    sub.status = 'ACTIVE';
  }
  sub.auditLogs.push({
    action: 'SCHEDULED_CHANGES_WITHDRAWN',
    previousStatus: prevStatus,
    newStatus: sub.status,
    reason: 'Scheduled cancellation or plan change withdrawn by gym administrator',
    actorUserId: adminUser?._id || null,
  });
  await sub.save();
  await syncTenantSubscriptionSnapshot(tenantId, sub, sub.planId?.name || '');
  entitlementService.invalidateEntitlementCache(tenantId);
  return sub;
}

async function completeSandboxPayment(tenantId, { orderId, sandboxAccessKey = '' }, adminUser = null) {
  if (!paymentGateway.isSandboxPaymentsAllowed()) {
    const err = new Error('Sandbox payments are disabled in this environment.');
    err.statusCode = 403;
    throw err;
  }
  const sandboxPolicy = require('./sandboxPaymentPolicyService');
  const authCheck = await sandboxPolicy.evaluateSandboxAuthorization({
    sandboxAccessKey,
    actorUser: adminUser,
  });
  if (!authCheck.authorized) {
    const err = new Error(authCheck.reason || 'Sandbox payment authorization required.');
    err.statusCode = 403;
    throw err;
  }
  if (!orderId) {
    const err = new Error('orderId is required.');
    err.statusCode = 400;
    throw err;
  }
  const payment = await SaasPayment.findOne({ providerOrderId: orderId });
  if (!payment) {
    const err = new Error('Payment order not found.');
    err.statusCode = 404;
    throw err;
  }
  if (String(payment.tenantId) !== String(tenantId)) {
    const err = new Error('Forbidden: payment order belongs to a different gym tenant.');
    err.statusCode = 403;
    throw err;
  }
  if (payment.environment !== 'SANDBOX' && payment.provider !== 'SANDBOX') {
    const err = new Error('Only sandbox orders can be completed via sandbox confirmation.');
    err.statusCode = 403;
    throw err;
  }
  const paymentId = `pay_sbx_${crypto.randomBytes(6).toString('hex')}`;
  const signature = paymentGateway.computeOrderPaymentSignature(orderId, paymentId);
  return verifyAndCapturePayment(tenantId, { orderId, paymentId, signature }, adminUser);
}

async function updateBillingProfile(tenantId, payload = {}, adminUser = null) {
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }
  const allowedFields = ['name', 'contactEmail', 'contactPhone', 'address', 'city', 'state', 'country', 'gstin'];
  for (const field of allowedFields) {
    if (payload[field] !== undefined) {
      tenant[field] = typeof payload[field] === 'string' ? payload[field].trim() : payload[field];
    }
  }
  await tenant.save();
  return {
    name: tenant.name,
    contactEmail: tenant.contactEmail || '',
    contactPhone: tenant.contactPhone || '',
    address: tenant.address || '',
    city: tenant.city || '',
    state: tenant.state || '',
    country: tenant.country || 'India',
    gstin: tenant.gstin || '',
    isTestTenant: Boolean(tenant.isTestTenant),
  };
}

async function getTenantBillingOverview(tenantId) {
  const [entitlements, plans, payments, invoices, tenant, registry, billingConfig] = await Promise.all([
    entitlementService.getTenantEntitlements(tenantId, { bypassCache: true }),
    listPlans({ publicOnly: true }),
    SaasPayment.find({ tenantId }).sort({ createdAt: -1 }).limit(100).lean(),
    SaasInvoice.find({ tenantId }).sort({ issuedAt: -1 }).limit(100).lean(),
    Tenant.findById(tenantId)
      .select('name contactEmail contactPhone address city state country gstin isTestTenant')
      .lean(),
    entitlementService.getFeatureRegistryList(),
    SaasBillingConfig.getConfig(),
  ]);

  let trialDaysRemaining = null;
  if (entitlements.subscription?.status === 'TRIALING' && entitlements.subscription?.trialEndDate) {
    const msLeft = new Date(entitlements.subscription.trialEndDate).getTime() - Date.now();
    trialDaysRemaining = Math.max(0, Math.ceil(msLeft / (1000 * 60 * 60 * 24)));
  }

  const outstandingInvoices = invoices.filter((inv) => ['ISSUED', 'OVERDUE'].includes(inv.status));
  const sub = entitlements.subscription || null;
  const currentPlan = entitlements.plan || null;

  let scheduledPlan = null;
  if (sub?.scheduledPlanId) {
    scheduledPlan =
      plans.find((p) => String(p._id) === String(sub.scheduledPlanId)) ||
      (await SaasPlan.findById(sub.scheduledPlanId).select('name code').lean());
  }

  const planActions = {};
  const intervals = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL'];
  for (const p of plans) {
    planActions[String(p._id)] = {};
    for (const intv of intervals) {
      planActions[String(p._id)][intv] = classifyPlanAction({
        sub,
        currentPlan,
        targetPlan: p,
        targetInterval: intv,
        hasOutstandingInvoice: outstandingInvoices.length > 0,
      });
    }
  }

  let currentContractPrice = null;
  if (sub && currentPlan) {
    if (sub.planSnapshot?.agreedPrice > 0) {
      currentContractPrice = {
        amount: sub.planSnapshot.agreedPrice,
        currency: sub.planSnapshot.currency || currentPlan.pricing?.currency || 'INR',
      };
    } else {
      const computed = computePlanAmount(currentPlan, sub.billingInterval || 'MONTHLY', {
        discountPercent: sub.discountPercent || 0,
        customPriceOverride: sub.customPriceOverride,
      });
      currentContractPrice = {
        amount: computed.taxableAmount,
        currency: currentPlan.pricing?.currency || 'INR',
      };
    }
  }

  const featureCatalog = (registry || [])
    .filter((f) => f.supportedByCode !== false && f.isActive !== false)
    .map((f) => ({
      key: f.key,
      displayName: f.displayName,
      description: f.description,
      category: f.category,
      configType: f.configType,
      dependsOn: f.dependsOn || [],
    }));

  return {
    entitlements,
    trialDaysRemaining,
    currentPlan,
    scheduledPlan,
    currentContractPrice,
    autoRenewalSupported: false,
    availablePlans: plans,
    planActions,
    featureCatalog,
    billingProfile: tenant
      ? {
          name: tenant.name || '',
          contactEmail: tenant.contactEmail || '',
          contactPhone: tenant.contactPhone || '',
          address: tenant.address || '',
          city: tenant.city || '',
          state: tenant.state || '',
          country: tenant.country || 'India',
          gstin: tenant.gstin || '',
          isTestTenant: Boolean(tenant.isTestTenant),
        }
      : null,
    paymentConfig: {
      mode: paymentGateway.getPaymentMode(),
      provider: paymentGateway.getConfiguredProvider(),
      sandboxTestingEnabled: paymentGateway.isSandboxPaymentsAllowed(),
    },
    taxConfig: {
      gstEnabled: Boolean(billingConfig?.taxConfig?.gstEnabled),
      gstRatePercent: Number(billingConfig?.taxConfig?.gstRatePercent || 0),
    },
    payments,
    invoices,
    outstandingInvoices,
  };
}

async function getTenantInvoiceById(tenantId, invoiceId) {
  const invoice = await SaasInvoice.findById(invoiceId).lean();
  if (!invoice) {
    const err = new Error('SaaS invoice not found.');
    err.statusCode = 404;
    throw err;
  }
  if (String(invoice.tenantId) !== String(tenantId)) {
    const err = new Error('Forbidden: invoice belongs to a different gym tenant.');
    err.statusCode = 403;
    throw err;
  }
  return invoice;
}

async function generateInvoiceHtml(invoiceId, tenantId) {
  const inv = await getTenantInvoiceById(tenantId, invoiceId);
  const isSandboxInvoice = Boolean(inv.isTestInvoice || inv.environment === 'SANDBOX');
  const sandboxBanner = isSandboxInvoice
    ? `<div style="background:#FEF3F2;border:1px solid #FECDCA;color:#B42318;padding:10px 14px;border-radius:6px;margin-bottom:16px;font-weight:600;">SANDBOX TEST RECEIPT — NO REAL PAYMENT WAS CHARGED. NOT A VALID TAX INVOICE.</div>`
    : '';
  const totalTax =
    (Number(inv.taxConfig?.cgstAmount) || 0) +
    (Number(inv.taxConfig?.sgstAmount) || 0) +
    (Number(inv.taxConfig?.igstAmount) || 0);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(inv.invoiceNumber)}</title>
<style>body{font-family:sans-serif;max-width:760px;margin:40px auto;color:#111}h1{margin:0}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{border-bottom:1px solid #ddd;padding:10px;text-align:left}.right{text-align:right}</style></head>
<body>${sandboxBanner}<h1>${escapeHtml(inv.sellerInfo?.legalName || 'Man & Machine Fitness SaaS')}</h1>
<p>Invoice: <strong>${escapeHtml(inv.invoiceNumber)}</strong> | Status: <strong>${escapeHtml(inv.status)}</strong>${isSandboxInvoice ? ' (SANDBOX TEST)' : ''} | Date: ${escapeHtml(new Date(inv.issuedAt).toDateString())}</p>
<p>Billed To: <strong>${escapeHtml(inv.customerInfo?.name || '')}</strong> (${escapeHtml(inv.customerInfo?.email || '')}) ${inv.customerInfo?.gstin ? `| GSTIN: ${escapeHtml(inv.customerInfo.gstin)}` : ''}</p>
<table><thead><tr><th>Description</th><th>Interval</th><th class="right">Amount</th></tr></thead>
<tbody><tr><td>${escapeHtml(inv.planName)} SaaS Subscription</td><td>${escapeHtml(inv.billingInterval)}</td><td class="right">${escapeHtml(inv.currency)} ${escapeHtml(inv.subtotal)}</td></tr>
<tr><td colspan="2">Discount</td><td class="right">-${escapeHtml(inv.currency)} ${escapeHtml(inv.discountAmount)}</td></tr>
<tr><td colspan="2">GST (${inv.taxConfig?.gstEnabled ? `${escapeHtml(inv.taxConfig.gstRatePercent)}%` : 'Exempt'})</td><td class="right">${escapeHtml(inv.currency)} ${escapeHtml(Math.round(totalTax * 100) / 100)}</td></tr>
<tr><td colspan="2"><strong>Total</strong></td><td class="right"><strong>${escapeHtml(inv.currency)} ${escapeHtml(inv.totalAmount)}</strong></td></tr></tbody></table>
</body></html>`;
}

async function getPlatformAnalytics() {
  const nonSandboxPaymentFilter = { environment: { $ne: 'SANDBOX' }, isTestTransaction: { $ne: true } };
  const liveTenantDocs = await Tenant.find({ isTestTenant: { $ne: true } }).select('_id').lean();
  const liveTenantIds = liveTenantDocs.map((t) => t._id);
  const testTenantCount = await Tenant.countDocuments({ isTestTenant: true });

  const [
    totalGyms,
    subs,
    capturedPayments,
    refundedPayments,
    outstandingInvs,
    plans,
    testTransactionCount,
  ] = await Promise.all([
    Promise.resolve(liveTenantIds.length),
    SaasSubscription.find({ tenantId: { $in: liveTenantIds } }).populate('planId', 'name code pricing').lean(),
    SaasPayment.aggregate([
      { $match: { status: 'CAPTURED', tenantId: { $in: liveTenantIds }, ...nonSandboxPaymentFilter } },
      { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    SaasPayment.aggregate([
      {
        $match: {
          tenantId: { $in: liveTenantIds },
          ...nonSandboxPaymentFilter,
          $or: [{ status: 'REFUNDED' }, { status: 'CAPTURED', 'refund.amount': { $gt: 0 } }],
        },
      },
      { $group: { _id: null, total: { $sum: '$refund.amount' }, count: { $sum: 1 } } },
    ]),
    SaasInvoice.aggregate([
      {
        $match: {
          status: { $in: ['ISSUED', 'OVERDUE'] },
          tenantId: { $in: liveTenantIds },
          environment: { $ne: 'SANDBOX' },
          isTestInvoice: { $ne: true },
        },
      },
      { $group: { _id: null, total: { $sum: '$totalAmount' }, count: { $sum: 1 } } },
    ]),
    SaasPlan.find({}).sort({ sortOrder: 1 }).lean(),
    SaasPayment.countDocuments({ $or: [{ environment: 'SANDBOX' }, { isTestTransaction: true }] }),
  ]);

  const statusCounts = {
    TRIALING: 0,
    ACTIVE: 0,
    PAST_DUE: 0,
    GRACE_PERIOD: 0,
    SUSPENDED: 0,
    CANCELLED: 0,
    EXPIRED: 0,
  };
  const planDistribution = {};
  let mrr = 0;

  for (const s of subs) {
    if (statusCounts[s.status] !== undefined) statusCounts[s.status] += 1;
    const planName = s.planId?.name || 'Unassigned';
    planDistribution[planName] = (planDistribution[planName] || 0) + 1;

    if (s.status === 'ACTIVE' && (s.planId?.pricing || s.planSnapshot?.agreedPrice > 0)) {
      const intervalDivisor =
        s.billingInterval === 'ANNUAL'
          ? 12
          : s.billingInterval === 'HALF_YEARLY'
            ? 6
            : s.billingInterval === 'QUARTERLY'
              ? 3
              : 1;
      const rawPrice =
        s.customPriceOverride !== null && s.customPriceOverride !== undefined
          ? Number(s.customPriceOverride)
          : s.planSnapshot?.agreedPrice > 0
            ? Number(s.planSnapshot.agreedPrice)
            : Number(
                s.planId?.pricing?.[
                  s.billingInterval === 'ANNUAL'
                    ? 'annual'
                    : s.billingInterval === 'HALF_YEARLY'
                      ? 'halfYearly'
                      : s.billingInterval === 'QUARTERLY'
                        ? 'quarterly'
                        : 'monthly'
                ] || 0
              );
      const netMonthly = (rawPrice / intervalDivisor) * (1 - (Number(s.discountPercent || 0) / 100));
      mrr += netMonthly;
    }
  }

  mrr = Math.round(mrr * 100) / 100;
  const arr = Math.round(mrr * 12 * 100) / 100;

  return {
    totalGyms,
    testTenantCount,
    testTransactionCount,
    statusCounts,
    mrr,
    arr,
    collectedRevenue: capturedPayments[0]?.total || 0,
    collectedPaymentCount: capturedPayments[0]?.count || 0,
    refundedTotal: refundedPayments[0]?.total || 0,
    outstandingInvoicesAmount: outstandingInvs[0]?.total || 0,
    outstandingInvoicesCount: outstandingInvs[0]?.count || 0,
    planDistribution,
    plans,
  };
}

async function listPlatformTenantsWithSubscriptions() {
  const [tenants, subs, usages] = await Promise.all([
    Tenant.find({}).sort({ createdAt: -1 }).lean(),
    SaasSubscription.find({}).populate('planId', 'name code pricing limits').lean(),
    require('../models/TenantUsageCounter').find({}).lean(),
  ]);

  const subByTenant = new Map();
  for (const s of subs) {
    if (!subByTenant.has(String(s.tenantId))) {
      subByTenant.set(String(s.tenantId), s);
    }
  }
  const usageByTenant = new Map(usages.map((u) => [String(u.tenantId), u]));

  return tenants.map((t) => ({
    ...t,
    subscription: subByTenant.get(String(t._id)) || null,
    usage: usageByTenant.get(String(t._id)) || null,
  }));
}

module.exports = {
  VALID_TRANSITIONS,
  ensureDefaultPlans,
  listPlans,
  getPlanDetails,
  createPlan,
  updatePlan,
  duplicatePlan,
  previewPlanChanges,
  getPlanVersions,
  restorePlanVersion,
  updatePlanStatus,
  deletePlan,
  startTrialForTenant,
  extendTrial,
  createBillingCheckoutOrder,
  verifyAndCapturePayment,
  processWebhook,
  requestPlanChange,
  previewPlanChange,
  withdrawScheduledChanges,
  completeSandboxPayment,
  updateBillingProfile,
  cancelSubscription,
  suspendSubscription,
  reactivateSubscription,
  assignPlanToTenant,
  processRefund,
  getTenantBillingOverview,
  getTenantInvoiceById,
  generateInvoiceHtml,
  getPlatformAnalytics,
  buildPlanSnapshot,
  addMonths,
  listPlatformTenantsWithSubscriptions,
  notifyTenantOwners,
  syncTenantSubscriptionSnapshot,
};
