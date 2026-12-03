const crypto = require('crypto');
const mongoose = require('mongoose');
const SaasPlan = require('../models/SaasPlan');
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
  ANNUAL: 12,
};

function addMonths(date, months) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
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
        'subscriptionRef.plan': planName || 'STANDARD',
        'subscriptionRef.status': subscription.status,
        'subscriptionRef.subscriptionId': subscription._id,
        'subscriptionRef.trialEndsAt': subscription.trialEndDate || null,
        'subscriptionRef.currentPeriodEnd': subscription.currentPeriodEnd || null,
        'subscriptionRef.gracePeriodEnd': subscription.gracePeriodEnd || null,
      },
    }
  );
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
  const count = await SaasPlan.countDocuments();
  if (count > 0) return;

  const defaults = [
    {
      code: 'STARTER',
      name: 'Starter',
      description: 'Single-branch gym management essentials.',
      pricing: { monthly: 1499, quarterly: 3999, annual: 14999, currency: 'INR' },
      trialDays: 14,
      limits: { maxBranches: 1, maxActiveMembers: 250, maxEmployees: 10, maxBiometricDevices: 2, maxStorageMb: 1024 },
      enabledFeatures: ['EMAIL_NOTIFICATIONS', 'EMPLOYEE_MANAGEMENT', 'TRAINER_MANAGEMENT'],
      isPublic: true,
      status: 'PUBLISHED',
      sortOrder: 1,
    },
    {
      code: 'PROFESSIONAL',
      name: 'Professional',
      description: 'Biometric ADMS integration, WhatsApp alerts, and advanced analytics.',
      pricing: { monthly: 2999, quarterly: 7999, annual: 29999, currency: 'INR' },
      trialDays: 14,
      limits: { maxBranches: 2, maxActiveMembers: 750, maxEmployees: 25, maxBiometricDevices: 4, maxStorageMb: 5120 },
      enabledFeatures: [
        'MULTI_BRANCH',
        'BIOMETRIC_INTEGRATION',
        'ADVANCED_REPORTS',
        'FINANCIAL_ANALYTICS',
        'WHATSAPP_NOTIFICATIONS',
        'EMAIL_NOTIFICATIONS',
        'EMPLOYEE_MANAGEMENT',
        'TRAINER_MANAGEMENT',
        'DATA_EXPORTS',
      ],
      isPublic: true,
      status: 'PUBLISHED',
      sortOrder: 2,
    },
    {
      code: 'BUSINESS',
      name: 'Business',
      description: 'Multi-branch fitness chains with white-label branding.',
      pricing: { monthly: 5999, quarterly: 15999, annual: 59999, currency: 'INR' },
      trialDays: 14,
      limits: { maxBranches: 10, maxActiveMembers: 3000, maxEmployees: 100, maxBiometricDevices: 20, maxStorageMb: 20480 },
      enabledFeatures: [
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
      ],
      isPublic: true,
      status: 'PUBLISHED',
      sortOrder: 3,
    },
    {
      code: 'ENTERPRISE',
      name: 'Enterprise',
      description: 'Unlimited scale, API access, and dedicated SLA support.',
      pricing: { monthly: 11999, quarterly: 32999, annual: 119999, currency: 'INR' },
      trialDays: 14,
      limits: { maxBranches: -1, maxActiveMembers: -1, maxEmployees: -1, maxBiometricDevices: -1, maxStorageMb: -1 },
      enabledFeatures: [...entitlementService.ALL_SAAS_FEATURES],
      isPublic: true,
      status: 'PUBLISHED',
      sortOrder: 4,
    },
  ];

  for (const d of defaults) {
    await SaasPlan.updateOne({ code: d.code }, { $setOnInsert: d }, { upsert: true }).catch((err) => {
      if (err?.code !== 11000) throw err;
    });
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

function validatePlanPayload(data = {}, { isUpdate = false } = {}) {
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
    for (const k of ['monthly', 'quarterly', 'annual']) {
      if (data.pricing[k] !== undefined && Number(data.pricing[k]) < 0) {
        const err = new Error(`Pricing (${k}) cannot be negative.`);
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
  validatePlanPayload(data, { isUpdate: false });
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

  const plan = await SaasPlan.create({
    ...data,
    code,
    createdBy: adminUser?._id || null,
    updatedBy: adminUser?._id || null,
  });

  await logPlanAudit({
    actorUser: adminUser,
    action: 'SAAS_PLAN_CREATED',
    planId: plan._id,
    newState: { code: plan.code, name: plan.name, status: plan.status },
  });

  return plan;
}

async function updatePlan(planId, data, adminUser) {
  if (!mongoose.Types.ObjectId.isValid(planId)) {
    const err = new Error('Invalid SaaS plan ID.');
    err.statusCode = 400;
    throw err;
  }
  validatePlanPayload(data, { isUpdate: true });
  const plan = await SaasPlan.findById(planId);
  if (!plan) {
    const err = new Error('SaaS plan not found.');
    err.statusCode = 404;
    throw err;
  }
  const prev = { name: plan.name, status: plan.status, pricing: plan.pricing };
  const allowed = [
    'name',
    'description',
    'pricing',
    'trialDays',
    'limits',
    'enabledFeatures',
    'disabledFeatures',
    'isPublic',
    'isCustom',
    'status',
    'sortOrder',
  ];
  for (const key of allowed) {
    if (data[key] !== undefined) plan[key] = data[key];
  }
  plan.updatedBy = adminUser?._id || null;
  await plan.save();

  await logPlanAudit({
    actorUser: adminUser,
    action: 'SAAS_PLAN_UPDATED',
    planId: plan._id,
    previousState: prev,
    newState: { name: plan.name, status: plan.status, pricing: plan.pricing },
  });

  return plan;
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
  const refCount = await SaasSubscription.countDocuments({ planId });
  if (refCount > 0) {
    const err = new Error('Cannot delete a plan referenced by existing tenant subscriptions. Deactivate it instead.');
    err.statusCode = 409;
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

function computePlanAmount(plan, billingInterval, { discountPercent = 0, customPriceOverride = null } = {}) {
  const interval = String(billingInterval || 'MONTHLY').toUpperCase();
  const basePrice =
    customPriceOverride !== null && customPriceOverride !== undefined
      ? Number(customPriceOverride)
      : interval === 'ANNUAL'
        ? Number(plan.pricing?.annual || 0)
        : interval === 'QUARTERLY'
          ? Number(plan.pricing?.quarterly || 0)
          : Number(plan.pricing?.monthly || 0);

  const safeDiscountPct = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const discountAmount = Math.round(((basePrice * safeDiscountPct) / 100) * 100) / 100;
  const taxableAmount = Math.max(0, Math.round((basePrice - discountAmount) * 100) / 100);
  return { basePrice, discountAmount, taxableAmount };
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

async function createInvoiceForOrder({ tenant, subscription, plan, billingInterval, periodStart, periodEnd, subtotal, discountAmount, taxableAmount }) {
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
    const err = new Error('Invalid billingInterval. Use MONTHLY, QUARTERLY, or ANNUAL.');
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

  const payment = await SaasPayment.create({
    tenantId: tenant._id,
    subscriptionId: sub._id,
    planId: plan._id,
    invoiceId: invoice._id,
    amount: invoice.totalAmount,
    amountPaise,
    currency: invoice.currency,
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

async function finalizeCapturedPayment({ payment, providerPaymentId, signature = '', actorUserId = null, source = 'VERIFY' }) {
  if (payment.status === 'CAPTURED') {
    const sub = await SaasSubscription.findById(payment.subscriptionId).populate('planId');
    const invoice = await SaasInvoice.findById(payment.invoiceId);
    return { alreadyCaptured: true, payment, subscription: sub, invoice };
  }

  const now = new Date();
  payment.status = 'CAPTURED';
  payment.providerPaymentId = providerPaymentId;
  if (signature) payment.providerSignature = signature;
  payment.paidAt = now;
  await payment.save();

  const invoice = await SaasInvoice.findByIdAndUpdate(
    payment.invoiceId,
    { $set: { status: 'PAID', paidAt: now, paymentId: payment._id, paymentReference: providerPaymentId } },
    { returnDocument: 'after' }
  );

  const sub = await SaasSubscription.findById(payment.subscriptionId);
  const targetPlan = await SaasPlan.findById(payment.planId);
  const prevStatus = sub.status;
  const prevPlanId = sub.planId;

  const periodBase =
    sub.status === 'ACTIVE' && sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) > now
      ? new Date(sub.currentPeriodEnd)
      : now;
  const periodEnd = addMonths(periodBase, INTERVAL_MONTHS[payment.billingInterval] || 1);

  sub.planId = payment.planId;
  sub.billingInterval = payment.billingInterval;
  sub.scheduledPlanId = null;
  sub.scheduledBillingInterval = null;
  sub.status = 'ACTIVE';
  sub.currentPeriodStart = periodBase;
  sub.currentPeriodEnd = periodEnd;
  sub.nextBillingDate = periodEnd;
  sub.gracePeriodEnd = null;
  sub.cancelAtPeriodEnd = false;
  sub.renewalRetryCount = 0;

  if (String(prevPlanId) !== String(payment.planId)) {
    sub.planChangeHistory.push({
      fromPlanId: prevPlanId,
      toPlanId: payment.planId,
      action: 'UPGRADE',
      reason: `Paid ${source} (${providerPaymentId})`,
      actorUserId,
      effectiveAt: now,
    });
  }

  sub.auditLogs.push({
    action: prevStatus === 'SUSPENDED' ? 'SUBSCRIPTION_REACTIVATED' : 'PAYMENT_CAPTURED',
    previousStatus: prevStatus,
    newStatus: 'ACTIVE',
    reason: `Payment ${providerPaymentId} captured via ${source}`,
    actorUserId,
  });
  await sub.save();

  await syncTenantSubscriptionSnapshot(sub.tenantId, sub, targetPlan?.name || '');
  await entitlementService.reconcileTenantUsage(sub.tenantId);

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
    payment.status = 'FAILED';
    payment.failureReason = 'Invalid payment signature';
    await payment.save();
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

  const currentMonthly = Number(sub.planId?.pricing?.monthly || 0);
  const targetMonthly = Number(targetPlan.pricing?.monthly || 0);
  const isDowngrade = targetMonthly < currentMonthly || mode === 'SCHEDULED';

  if (isDowngrade && sub.status === 'ACTIVE') {
    sub.scheduledPlanId = targetPlan._id;
    sub.scheduledBillingInterval = billingInterval || sub.billingInterval;
    sub.planChangeHistory.push({
      fromPlanId: sub.planId?._id || null,
      toPlanId: targetPlan._id,
      action: 'SCHEDULED_DOWNGRADE',
      reason: 'Scheduled downgrade for end of current billing period',
      actorUserId: adminUser?._id || null,
      effectiveAt: sub.currentPeriodEnd || new Date(),
    });
    await sub.save();
    return { scheduled: true, subscription: sub, targetPlan };
  }

  // Upgrade or trial conversion creates a checkout order
  return createBillingCheckoutOrder(
    tenantId,
    { planId: targetPlan._id, billingInterval: billingInterval || sub.billingInterval },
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
  { planId, billingInterval = 'MONTHLY', status = 'ACTIVE', isLegacyArrangement = false, discountPercent = 0, customPriceOverride = null, internalNotes = '', reason = 'Platform admin assignment' },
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

  const now = new Date();
  let sub = await SaasSubscription.findOne({ tenantId }).sort({ createdAt: -1 });
  const periodEnd = addMonths(now, INTERVAL_MONTHS[billingInterval] || 1);

  if (!sub) {
    sub = await SaasSubscription.create({
      subscriptionNumber: `SUB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      tenantId,
      planId: plan._id,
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
  return sub;
}

async function processRefund(paymentId, { amount = null, reason = '' } = {}, adminUser = null) {
  const payment = await SaasPayment.findById(paymentId);
  if (!payment) {
    const err = new Error('SaaS payment not found.');
    err.statusCode = 404;
    throw err;
  }
  if (payment.status !== 'CAPTURED') {
    const err = new Error('Only captured payments can be refunded.');
    err.statusCode = 400;
    throw err;
  }

  const refundAmount = amount !== null && amount !== undefined ? Number(amount) : payment.amount;
  const gwRefund = await paymentGateway.createRefund({
    paymentId: payment.providerPaymentId,
    amountPaise: Math.round(refundAmount * 100),
    reason,
  });

  payment.status = 'REFUNDED';
  payment.refund = {
    refundId: gwRefund.refundId,
    amount: refundAmount,
    reason,
    status: 'PROCESSED',
    refundedAt: new Date(),
    actorUserId: adminUser?._id || null,
  };
  await payment.save();

  if (payment.invoiceId) {
    await SaasInvoice.updateOne({ _id: payment.invoiceId }, { $set: { status: 'REFUNDED' } });
  }

  return payment;
}

async function getTenantBillingOverview(tenantId) {
  const [entitlements, plans, payments, invoices] = await Promise.all([
    entitlementService.getTenantEntitlements(tenantId),
    listPlans({ publicOnly: true }),
    SaasPayment.find({ tenantId }).sort({ createdAt: -1 }).limit(30).lean(),
    SaasInvoice.find({ tenantId }).sort({ issuedAt: -1 }).limit(30).lean(),
  ]);

  let trialDaysRemaining = null;
  if (entitlements.subscription?.status === 'TRIALING' && entitlements.subscription?.trialEndDate) {
    const msLeft = new Date(entitlements.subscription.trialEndDate).getTime() - Date.now();
    trialDaysRemaining = Math.max(0, Math.ceil(msLeft / (1000 * 60 * 60 * 24)));
  }

  const outstandingInvoices = invoices.filter((inv) => ['ISSUED', 'OVERDUE'].includes(inv.status));

  return {
    entitlements,
    trialDaysRemaining,
    availablePlans: plans,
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

async function getPlatformAnalytics() {
  const [
    totalGyms,
    subs,
    capturedPayments,
    refundedPayments,
    outstandingInvs,
    plans,
  ] = await Promise.all([
    Tenant.countDocuments(),
    SaasSubscription.find({}).populate('planId', 'name code pricing').lean(),
    SaasPayment.aggregate([
      { $match: { status: 'CAPTURED' } },
      { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    SaasPayment.aggregate([
      { $match: { status: 'REFUNDED' } },
      { $group: { _id: null, total: { $sum: '$refund.amount' }, count: { $sum: 1 } } },
    ]),
    SaasInvoice.aggregate([
      { $match: { status: { $in: ['ISSUED', 'OVERDUE'] } } },
      { $group: { _id: null, total: { $sum: '$totalAmount' }, count: { $sum: 1 } } },
    ]),
    SaasPlan.find({}).sort({ sortOrder: 1 }).lean(),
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

    if (s.status === 'ACTIVE' && s.planId?.pricing) {
      const price =
        s.customPriceOverride !== null && s.customPriceOverride !== undefined
          ? Number(s.customPriceOverride)
          : s.billingInterval === 'ANNUAL'
            ? Number(s.planId.pricing.annual || 0) / 12
            : s.billingInterval === 'QUARTERLY'
              ? Number(s.planId.pricing.quarterly || 0) / 3
              : Number(s.planId.pricing.monthly || 0);
      const netMonthly = price * (1 - (Number(s.discountPercent || 0) / 100));
      mrr += netMonthly;
    }
  }

  mrr = Math.round(mrr * 100) / 100;
  const arr = Math.round(mrr * 12 * 100) / 100;

  return {
    totalGyms,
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
  updatePlanStatus,
  deletePlan,
  startTrialForTenant,
  extendTrial,
  createBillingCheckoutOrder,
  verifyAndCapturePayment,
  processWebhook,
  requestPlanChange,
  cancelSubscription,
  suspendSubscription,
  reactivateSubscription,
  assignPlanToTenant,
  processRefund,
  getTenantBillingOverview,
  getTenantInvoiceById,
  getPlatformAnalytics,
  listPlatformTenantsWithSubscriptions,
  notifyTenantOwners,
  syncTenantSubscriptionSnapshot,
};
