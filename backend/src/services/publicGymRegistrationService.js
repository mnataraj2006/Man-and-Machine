const crypto = require('crypto');
const passwordService = require('./passwordService');
const PendingGymRegistration = require('../models/PendingGymRegistration');
const SaasPlan = require('../models/SaasPlan');
const SaasBillingConfig = require('../models/SaasBillingConfig');
const SaasSubscription = require('../models/SaasSubscription');
const SaasPayment = require('../models/SaasPayment');
const SaasInvoice = require('../models/SaasInvoice');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const Branch = require('../models/Branch');
const FinanceConfig = require('../models/FinanceConfig');
const SmsSettings = require('../models/SmsSettings');
const TenantUsageCounter = require('../models/TenantUsageCounter');
const paymentGateway = require('./saasPaymentGatewayService');
const sandboxPaymentPolicyService = require('./sandboxPaymentPolicyService');
const saasSubscriptionService = require('./saasSubscriptionService');
const entitlementService = require('./saasUsageEntitlementService');
const { runWithOptionalTransaction } = require('../utils/membershipSync');
const { logSecurityEvent } = require('../utils/securityAudit');
const generateToken = require('../utils/generateToken');
const { ensureRegistrationMultiTenantIndexes } = require('./registrationIndexService');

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

function slugify(input) {
  const base = String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || 'gym';
}

async function generateUniqueSlug(gymName, requestedSlug = '') {
  if (requestedSlug && String(requestedSlug).trim()) {
    const clean = String(requestedSlug).trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(clean)) {
      const err = new Error('Gym slug may only contain lowercase letters, numbers, and hyphens.');
      err.statusCode = 400;
      throw err;
    }
    if (await Tenant.exists({ slug: clean })) {
      const err = new Error(`The gym URL slug "${clean}" is already taken.`);
      err.statusCode = 409;
      throw err;
    }
    return clean;
  }

  const base = slugify(gymName);
  if (!(await Tenant.exists({ slug: base }))) return base;
  for (let i = 2; i <= 25; i += 1) {
    const candidate = `${base}-${i}`;
    if (!(await Tenant.exists({ slug: candidate }))) return candidate;
  }
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}

function formatPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    const ten = digits.slice(2);
    return `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`;
  }
  return String(rawPhone || '').trim();
}

async function getOrCreateBillingConfig() {
  let cfg = await SaasBillingConfig.findOne({ key: 'DEFAULT' }).lean();
  if (!cfg) {
    cfg = await SaasBillingConfig.create({ key: 'DEFAULT' });
    cfg = cfg.toObject();
  }
  return cfg;
}

async function calculateRegistrationQuote({ planId, planCode, billingInterval = 'MONTHLY', couponCode = '' }) {
  await saasSubscriptionService.ensureDefaultPlans();
  const interval = String(billingInterval || 'MONTHLY').toUpperCase();
  if (!INTERVAL_MONTHS[interval]) {
    const err = new Error('Invalid billing interval. Must be MONTHLY, QUARTERLY, HALF_YEARLY, or ANNUAL.');
    err.statusCode = 400;
    throw err;
  }

  let plan = null;
  if (planId) {
    plan = await SaasPlan.findOne({ _id: planId, isPublic: true, status: 'PUBLISHED' }).lean();
  } else if (planCode) {
    plan = await SaasPlan.findOne({ code: String(planCode).toUpperCase(), isPublic: true, status: 'PUBLISHED' }).lean();
  }

  if (!plan) {
    const err = new Error('Selected subscription plan is not available.');
    err.statusCode = 404;
    throw err;
  }

  const priceField =
    interval === 'ANNUAL'
      ? 'annual'
      : interval === 'HALF_YEARLY'
        ? 'halfYearly'
        : interval === 'QUARTERLY'
          ? 'quarterly'
          : 'monthly';
  const intervalPrice = Number(plan.pricing?.[priceField] ?? 0);
  const setupFee = Math.max(0, Number(plan.pricing?.setupFee ?? 0));
  const discountPct = Math.min(100, Math.max(0, Number(plan.pricing?.discounts?.[priceField] ?? 0)));
  const discountAmount = Math.round((intervalPrice * discountPct) / 100);
  const baseAmountBeforeCoupon = Math.max(0, intervalPrice - discountAmount + setupFee);
  let couponQuote = null;
  let couponDiscountAmount = 0;
  const cleanCouponCode = String(couponCode || '').trim().toUpperCase();
  if (cleanCouponCode) {
    const { validateAndQuoteCoupon } = require('./platformPhase2Service');
    couponQuote = await validateAndQuoteCoupon({
      code: cleanCouponCode,
      amount: baseAmountBeforeCoupon,
      planId: plan._id,
      billingInterval: interval,
    });
    couponDiscountAmount = Number(couponQuote.discountAmount || 0);
  }
  const baseAmount = Math.max(0, baseAmountBeforeCoupon - couponDiscountAmount);

  const cfg = await getOrCreateBillingConfig();
  const taxCfg = plan.pricing?.taxSettings || { taxMode: 'PLATFORM_DEFAULT', customTaxRatePercent: 0, taxInclusive: false };
  let taxRate = 0;
  if (taxCfg.taxMode === 'CUSTOM_RATE') {
    taxRate = Number(taxCfg.customTaxRatePercent || 0);
  } else if (taxCfg.taxMode !== 'EXEMPT') {
    taxRate = cfg.taxConfig?.gstEnabled || cfg.gstEnabled ? Number(cfg.taxConfig?.gstRatePercent ?? cfg.gstRate ?? 18) : 0;
  }
  const taxAmount = taxCfg.taxInclusive ? 0 : Math.round((baseAmount * taxRate) / 100);
  const totalAmount = baseAmount + taxAmount;

  return {
    plan: {
      _id: plan._id,
      code: plan.code,
      name: plan.name,
      displayLabel: plan.displayLabel || '',
      description: plan.description,
      pricing: plan.pricing,
      trialDays: plan.trialDays,
      limits: plan.limits,
      enabledFeatures: plan.enabledFeatures,
    },
    billingInterval: interval,
    coupon: couponQuote
      ? {
          code: couponQuote.code,
          couponId: couponQuote.couponId,
          discountType: couponQuote.discountType,
          discountValue: couponQuote.discountValue,
          discountAmount: couponDiscountAmount,
        }
      : null,
    pricing: {
      intervalPrice,
      setupFee,
      discountPercent: discountPct,
      discountAmount,
      couponCode: couponQuote?.code || '',
      couponDiscountAmount,
      baseAmountBeforeCoupon,
      baseAmount,
      taxRate,
      taxInclusive: Boolean(taxCfg.taxInclusive),
      taxAmount,
      totalAmount,
      currency: plan.pricing?.currency || cfg.currency || 'INR',
    },
  };
}

function validateRegistrationPayload(payload = {}) {
  const { gym = {}, owner = {}, branch = {} } = payload;

  if (!gym.name || String(gym.name).trim().length < 2) {
    const err = new Error('Gym / business name is required (min 2 characters).');
    err.statusCode = 400;
    throw err;
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const gymEmail = gym.email || owner.email;
  if (!gymEmail || !emailRegex.test(String(gymEmail).trim())) {
    const err = new Error('A valid gym contact email is required.');
    err.statusCode = 400;
    throw err;
  }
  const gymPhoneDigits = String(gym.phone || owner.phone || '').replace(/\D/g, '');
  if (gymPhoneDigits.length < 7 || gymPhoneDigits.length > 15) {
    const err = new Error('A valid gym phone number is required.');
    err.statusCode = 400;
    throw err;
  }
  if (!gym.country || !String(gym.country).trim() || !gym.state || !String(gym.state).trim() || !gym.city || !String(gym.city).trim()) {
    const err = new Error('Gym country, state, and city are required.');
    err.statusCode = 400;
    throw err;
  }
  if (!gym.address || String(gym.address).trim().length < 4) {
    const err = new Error('Gym street address is required.');
    err.statusCode = 400;
    throw err;
  }

  if (!owner.name || String(owner.name).trim().length < 2) {
    const err = new Error('Owner full name is required (min 2 characters).');
    err.statusCode = 400;
    throw err;
  }
  if (!owner.email || !emailRegex.test(String(owner.email).trim())) {
    const err = new Error('Owner email address is required.');
    err.statusCode = 400;
    throw err;
  }
  const ownerPhoneDigits = String(owner.phone || '').replace(/\D/g, '');
  if (ownerPhoneDigits.length < 7 || ownerPhoneDigits.length > 15) {
    const err = new Error('Owner mobile number is required.');
    err.statusCode = 400;
    throw err;
  }
  const pwd = String(owner.password || '');
  if (pwd.length < 8 || !/[a-zA-Z]/.test(pwd) || !/[0-9]/.test(pwd)) {
    const err = new Error('Owner password must be at least 8 characters and include at least one letter and one number.');
    err.statusCode = 400;
    throw err;
  }
  if (owner.confirmPassword !== undefined && pwd !== owner.confirmPassword) {
    const err = new Error('Owner passwords do not match.');
    err.statusCode = 400;
    throw err;
  }

  if (!branch.name || String(branch.name).trim().length < 2) {
    const err = new Error('Initial branch name is required.');
    err.statusCode = 400;
    throw err;
  }
}

async function initiatePublicRegistration(payload = {}) {
  const { planId, planCode, billingInterval = 'MONTHLY', idempotencyKey: rawKey, gym = {}, owner = {}, branch = {} } = payload;

  const idempotencyKey = String(rawKey || '').trim() || `reg_${crypto.randomBytes(12).toString('hex')}`;

  // Idempotent return if same registration request is retried (never issue auth token on unauthenticated retry)
  const existingByKey = await PendingGymRegistration.findOne({ idempotencyKey }).lean();
  if (existingByKey) {
    if (existingByKey.status === 'COMPLETED' && existingByKey.activatedTenantId) {
      return {
        alreadyCompleted: true,
        registrationRef: existingByKey.registrationRef,
        gymName: existingByKey.gym?.name || '',
        message: 'Registration already completed. Please sign in to access your gym dashboard.',
      };
    }
    if (existingByKey.status === 'RECOVERY_REQUIRED') {
      return {
        recoveryRequired: true,
        alreadyPaid: existingByKey.payment?.status === 'CAPTURED',
        registrationRef: existingByKey.registrationRef,
        order: {
          provider: existingByKey.payment.provider,
          orderId: existingByKey.payment.orderId,
        },
        message: 'Payment was verified and provisioning recovery can be retried safely.',
      };
    }
    if (existingByKey.status === 'PENDING_PAYMENT') {
      const quote = await calculateRegistrationQuote({
        planId: existingByKey.planId,
        billingInterval: existingByKey.billingInterval,
      });
      const isSandboxOrder = existingByKey.payment?.provider === 'SANDBOX';
      const sandboxAuth = isSandboxOrder
        ? await sandboxPaymentPolicyService.evaluateSandboxAuthorization({
            sandboxAccessKey: payload.sandboxAccessKey || '',
          })
        : { sandboxTestingEnabled: false, authorized: false };
      if (isSandboxOrder && sandboxAuth.authorized && !existingByKey.isSandboxAuthorized) {
        await PendingGymRegistration.updateOne(
          { _id: existingByKey._id },
          { $set: { isSandboxAuthorized: true, sandboxAuthMethod: sandboxAuth.method || '' } }
        );
      }
      return {
        registrationRef: existingByKey.registrationRef,
        idempotencyKey,
        order: {
          provider: existingByKey.payment.provider,
          orderId: existingByKey.payment.orderId,
          amountPaise: Math.round(existingByKey.pricing.totalAmount * 100),
          currency: existingByKey.pricing.currency,
          publicKeyId: process.env.RAZORPAY_KEY_ID || 'rzp_test_sandbox_key',
        },
        pricing: existingByKey.pricing,
        plan: quote.plan,
        billingInterval: existingByKey.billingInterval,
        sandboxTestingEnabled: sandboxAuth.sandboxTestingEnabled,
        sandboxAuthorized: Boolean(existingByKey.isSandboxAuthorized || sandboxAuth.authorized),
      };
    }
  }

  validateRegistrationPayload(payload);

  const normalizedOwnerEmail = String(owner.email).toLowerCase().trim();
  const existingUser = await User.findOne({ email: normalizedOwnerEmail }).select('_id').lean();
  if (existingUser) {
    const err = new Error('An account with this email address already exists. Please sign in or use a different email address.');
    err.statusCode = 409;
    throw err;
  }

  const quote = await calculateRegistrationQuote({
    planId,
    planCode,
    billingInterval,
    couponCode: payload.couponCode || '',
  });
  let couponRedemption = null;
  if (quote.coupon?.code) {
    const { reserveCouponForCheckout } = require('./platformPhase2Service');
    couponRedemption = await reserveCouponForCheckout({
      code: quote.coupon.code,
      amount: quote.pricing.baseAmountBeforeCoupon,
      planId: quote.plan._id,
      billingInterval: quote.billingInterval,
      idempotencyKey: `reg:${idempotencyKey}`,
    });
    quote.pricing.couponRedemptionId = couponRedemption?._id || null;
  }
  const registrationRef = `REG-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const passwordHash = await passwordService.hashPassword(String(owner.password), 10);

  const amountPaise = Math.round(quote.pricing.totalAmount * 100);
  if (amountPaise === 0) {
    const freeOrderId = `free_${crypto.randomBytes(8).toString('hex')}`;
    const freePaymentId = `pay_free_${crypto.randomBytes(8).toString('hex')}`;
    const pendingReg = await PendingGymRegistration.create({
      registrationRef,
      idempotencyKey,
      planId: quote.plan._id,
      billingInterval: quote.billingInterval,
      gym: {
        name: String(gym.name).trim(),
        legalName: String(gym.legalName || '').trim(),
        gymType: String(gym.gymType || 'Fitness & Strength').trim(),
        description: String(gym.description || '').trim(),
        email: String(gym.email || normalizedOwnerEmail).toLowerCase().trim(),
        phone: formatPhone(gym.phone || owner.phone),
        website: String(gym.website || '').trim(),
        gstin: String(gym.gstin || '').toUpperCase().trim(),
        slug: String(gym.slug || '').toLowerCase().trim(),
        country: String(gym.country || 'India').trim(),
        state: String(gym.state).trim(),
        district: String(gym.district || '').trim(),
        city: String(gym.city).trim(),
        area: String(gym.area || '').trim(),
        address: String(gym.address).trim(),
        addressLine2: String(gym.addressLine2 || '').trim(),
        postalCode: String(gym.postalCode || '').trim(),
        landmark: String(gym.landmark || '').trim(),
      },
      owner: {
        name: String(owner.name).trim(),
        email: normalizedOwnerEmail,
        phone: formatPhone(owner.phone),
        passwordHash,
      },
      branch: {
        name: String(branch.name || 'Main Branch').trim(),
        address: String(branch.address || gym.address).trim(),
        phone: formatPhone(branch.phone || gym.phone || owner.phone),
        openingHours: String(
          branch.openingHours || 'Mon-Sat: 5:30 AM - 9:30 PM | Sun: 6:00 AM - 12:00 PM'
        ).trim(),
        operatingSchedule: branch.operatingSchedule || null,
        timezone: String(branch.timezone || 'Asia/Kolkata').trim(),
        currency: String(branch.currency || quote.pricing.currency || 'INR').trim(),
      },
      pricing: quote.pricing,
      payment: {
        provider: 'FREE_TRIAL',
        orderId: freeOrderId,
        status: 'PENDING',
      },
      status: 'PENDING_PAYMENT',
    });

    return finalizePendingRegistration({
      pendingReg,
      paymentId: freePaymentId,
      signature: 'FREE_PLAN_ACTIVATION',
      source: 'FREE_PLAN',
    });
  }

  let order;
  try {
    order = await paymentGateway.createOrder({
      amountPaise,
      currency: quote.pricing.currency,
      receipt: registrationRef,
      notes: {
        registrationRef,
        planCode: quote.plan.code,
        billingInterval: quote.billingInterval,
        ownerEmail: normalizedOwnerEmail,
      },
    });
  } catch (orderErr) {
    if (quote.pricing.couponRedemptionId) {
      try {
        const { releaseCouponReservation } = require('./platformPhase2Service');
        await releaseCouponReservation({ redemptionId: quote.pricing.couponRedemptionId });
      } catch (_) {}
    }
    throw orderErr;
  }

  const isSandboxOrder = order.provider === 'SANDBOX';
  const sandboxAuth = isSandboxOrder
    ? await sandboxPaymentPolicyService.evaluateSandboxAuthorization({
        sandboxAccessKey: payload.sandboxAccessKey || '',
      })
    : { sandboxTestingEnabled: false, authorized: false, method: '' };

  await PendingGymRegistration.create({
    registrationRef,
    idempotencyKey,
    planId: quote.plan._id,
    billingInterval: quote.billingInterval,
    environment: isSandboxOrder ? 'SANDBOX' : 'LIVE',
    isSandboxAuthorized: Boolean(sandboxAuth.authorized),
    sandboxAuthMethod: sandboxAuth.method || '',
    gym: {
      name: String(gym.name).trim(),
      legalName: String(gym.legalName || '').trim(),
      gymType: String(gym.gymType || 'Fitness & Strength').trim(),
      description: String(gym.description || '').trim(),
      email: String(gym.email || normalizedOwnerEmail).toLowerCase().trim(),
      phone: formatPhone(gym.phone || owner.phone),
      website: String(gym.website || '').trim(),
      gstin: String(gym.gstin || '').toUpperCase().trim(),
      slug: String(gym.slug || '').toLowerCase().trim(),
      country: String(gym.country || 'India').trim(),
      state: String(gym.state).trim(),
      district: String(gym.district || '').trim(),
      city: String(gym.city).trim(),
      area: String(gym.area || '').trim(),
      address: String(gym.address).trim(),
      addressLine2: String(gym.addressLine2 || '').trim(),
      postalCode: String(gym.postalCode || '').trim(),
      landmark: String(gym.landmark || '').trim(),
    },
    owner: {
      name: String(owner.name).trim(),
      email: normalizedOwnerEmail,
      phone: formatPhone(owner.phone),
      passwordHash,
    },
    branch: {
      name: String(branch.name || 'Main Branch').trim(),
      address: String(branch.address || gym.address).trim(),
      phone: formatPhone(branch.phone || gym.phone || owner.phone),
      openingHours: String(
        branch.openingHours || 'Mon-Sat: 5:30 AM - 9:30 PM | Sun: 6:00 AM - 12:00 PM'
      ).trim(),
      operatingSchedule: branch.operatingSchedule || null,
      timezone: String(branch.timezone || 'Asia/Kolkata').trim(),
      currency: String(branch.currency || quote.pricing.currency || 'INR').trim(),
    },
    pricing: quote.pricing,
    payment: {
      provider: order.provider,
      orderId: order.orderId,
      status: 'PENDING',
    },
    status: 'PENDING_PAYMENT',
  });

  return {
    registrationRef,
    idempotencyKey,
    order,
    pricing: quote.pricing,
    plan: quote.plan,
    billingInterval: quote.billingInterval,
    sandboxTestingEnabled: sandboxAuth.sandboxTestingEnabled,
    sandboxAuthorized: Boolean(sandboxAuth.authorized),
  };
}

function parseDuplicateKeyError(err) {
  const msg = String(err?.message || '');
  const colMatch = msg.match(/collection:\s*([^\s]+)/i);
  const idxMatch = msg.match(/index:\s*([^\s]+)/i);
  const collection = colMatch ? colMatch[1].split('.').pop() : '';
  const indexName = idxMatch ? idxMatch[1] : '';
  const keyPattern = err?.keyPattern ? Object.keys(err.keyPattern) : [];
  const diagnosticRef = `E11000-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  let userMessage = `Registration could not be completed. Please retry safely. (Ref: ${diagnosticRef})`;
  let isLegacyConfigIndex = false;

  if (collection === 'users' || keyPattern.includes('email')) {
    userMessage = 'An account with this email address already exists. Please sign in or use a different email address.';
  } else if (collection === 'tenants' || keyPattern.includes('slug')) {
    userMessage = 'This gym identifier is already in use. Please choose a different gym name or URL slug.';
  } else if (collection === 'saassubscriptions' || (indexName.includes('tenantId') && collection === 'saassubscriptions')) {
    userMessage = 'This gym has already been activated.';
  } else if (collection === 'pendinggymregistrations') {
    userMessage = 'Registration is already in progress. Please wait a moment and retry.';
  } else if (
    (collection === 'financeconfigs' && (indexName === 'key_1' || keyPattern.includes('key'))) ||
    (collection === 'smssettings' && (indexName === 'scopeKey_1' || keyPattern.includes('scopeKey'))) ||
    (collection === 'branches' && ['city_1', 'tenantId_1_city_1', 'code_1', 'name_1'].includes(indexName))
  ) {
    isLegacyConfigIndex = true;
  }

  return {
    diagnosticRef,
    collection,
    indexName,
    keyPattern,
    userMessage,
    isLegacyConfigIndex,
  };
}

function timingSafeTextEqual(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

async function finalizePendingRegistration({ pendingReg, paymentId, signature = '', source = 'CHECKOUT_VERIFY' }) {
  // Re-fetch authoritative state
  const current = await PendingGymRegistration.findById(pendingReg._id).select('+payment.signature +owner.passwordHash');
  if (!current) {
    const err = new Error('Pending registration record not found.');
    err.statusCode = 404;
    throw err;
  }

  // Prevent paymentId reuse across different orders/registrations
  if (paymentId) {
    const [reusedPayment, reusedPending] = await Promise.all([
      SaasPayment.findOne({ providerPaymentId: paymentId, providerOrderId: { $ne: current.payment.orderId } }).select('_id').lean(),
      PendingGymRegistration.findOne({ 'payment.paymentId': paymentId, _id: { $ne: current._id } }).select('_id').lean(),
    ]);
    if (reusedPayment || reusedPending) {
      logSecurityEvent({
        action: 'PAYMENT_ID_REUSE_REJECTED',
        outcome: 'DENIED',
        reason: 'Attempted to reuse an existing paymentId for another registration',
        metadata: { registrationRef: current.registrationRef, orderId: current.payment.orderId },
      });
      const err = new Error('This payment reference has already been used for another registration.');
      err.statusCode = 409;
      throw err;
    }
  }

  if (current.status === 'COMPLETED' && current.activatedTenantId) {
    const paymentMatches = current.payment?.paymentId ? timingSafeTextEqual(current.payment.paymentId, paymentId) : true;
    if (!paymentMatches) {
      logSecurityEvent({
        action: 'REGISTRATION_REPLAY_REJECTED',
        tenantId: current.activatedTenantId,
        outcome: 'DENIED',
        reason: 'Completed registration replay attempted with mismatched paymentId',
        metadata: { registrationRef: current.registrationRef },
      });
      const err = new Error('Registration has already been completed with a different payment reference.');
      err.statusCode = 409;
      throw err;
    }
    const [tenant, subscription] = await Promise.all([
      Tenant.findById(current.activatedTenantId).select('_id name slug status').lean(),
      SaasSubscription.findById(current.activatedSubscriptionId).populate('planId').lean(),
    ]);
    // Never issue a fresh JWT session token on replay
    return {
      alreadyCompleted: true,
      registrationRef: current.registrationRef,
      token: null,
      tenant,
      subscription,
      message: 'Registration already completed. Please sign in to access your gym dashboard.',
    };
  }

  // Atomically claim into PROCESSING (never mark COMPLETED before provisioning succeeds!)
  const staleProcessingCutoff = new Date(Date.now() - 60 * 1000);
  const claimed = await PendingGymRegistration.findOneAndUpdate(
    {
      _id: current._id,
      $or: [
        { status: { $in: ['PENDING_PAYMENT', 'PAYMENT_VERIFIED', 'FAILED', 'RECOVERY_REQUIRED'] } },
        { status: 'PROCESSING', updatedAt: { $lt: staleProcessingCutoff } },
      ],
    },
    {
      $set: {
        status: 'PROCESSING',
        'payment.status': 'CAPTURED',
        'payment.paymentId': paymentId || current.payment?.paymentId || '',
        'payment.signature': signature || current.payment?.signature || '',
        'payment.paidAt': current.payment?.paidAt || new Date(),
        'payment.failureReason': '',
      },
    },
    { returnDocument: 'after' }
  ).select('+owner.passwordHash');

  if (!claimed) {
    const latest = await PendingGymRegistration.findById(current._id).lean();
    if (latest?.status === 'COMPLETED' && latest.activatedTenantId) {
      return {
        alreadyCompleted: true,
        registrationRef: latest.registrationRef,
        token: null,
        tenant: { _id: latest.activatedTenantId },
        message: 'Registration already completed. Please sign in to continue.',
      };
    }
    const err = new Error('Registration is currently being processed or cannot be finalized in its current state.');
    err.statusCode = 409;
    throw err;
  }

  const executeProvisioning = () =>
    runWithOptionalTransaction(async (session) => {
      const opts = session ? { session } : {};

      const plan = await SaasPlan.findById(claimed.planId).session(session || null).lean();
      if (!plan) {
        const err = new Error('Subscription plan no longer exists.');
        err.statusCode = 404;
        throw err;
      }

      // Idempotent reconciliation: check if a prior attempt or existing workspace already owns this gym/owner
      const isSandbox = claimed.environment === 'SANDBOX' || claimed.payment?.provider === 'SANDBOX';
      let existingTenant = claimed.activatedTenantId
        ? await Tenant.findById(claimed.activatedTenantId).session(session || null)
        : null;
      let existingUser = await User.findOne({ email: claimed.owner.email }).session(session || null);

      if (!existingTenant && existingUser?.tenantId) {
        const candidateTenant = await Tenant.findById(existingUser.tenantId).session(session || null);
        if (candidateTenant) {
          const sameName =
            String(candidateTenant.name || '').trim().toLowerCase() ===
            String(claimed.gym?.name || '').trim().toLowerCase();
          const sameEmail =
            String(candidateTenant.contactEmail || '').trim().toLowerCase() ===
            String(claimed.gym?.email || '').trim().toLowerCase();
          if (sameName || sameEmail || ['ADMIN', 'GYM_OWNER'].includes(existingUser.role)) {
            existingTenant = candidateTenant;
          }
        }
      }

      if (existingUser && !existingTenant) {
        const err = new Error('An account with this email address already exists on another workspace. Please sign in or use a different email address.');
        err.statusCode = 409;
        throw err;
      }

      if (existingTenant) {
        let branch = await Branch.findOne({ tenantId: existingTenant._id }).sort({ createdAt: 1 }).session(session || null);
        if (!branch) {
          const branchCodeBase = (claimed.gym.city || 'MAIN').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'MAIN';
          [branch] = await Branch.create(
            [
              {
                tenantId: existingTenant._id,
                name: claimed.branch.name || `${existingTenant.name} Main`,
                city: claimed.gym.city || existingTenant.city,
                code: `${branchCodeBase}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
                address: claimed.branch.address || claimed.gym.address || existingTenant.address,
                phone: claimed.branch.phone || claimed.gym.phone || existingTenant.contactPhone,
                email: claimed.gym.email || existingTenant.contactEmail,
                openingHours: claimed.branch.openingHours,
                operatingSchedule: claimed.branch.operatingSchedule || null,
                timezone: claimed.branch.timezone || 'Asia/Kolkata',
                isActive: existingTenant.status === 'ACTIVE',
              },
            ],
            opts
          );
        }

        let ownerUser = existingUser;
        if (!ownerUser) {
          ownerUser = await User.findOne({ tenantId: existingTenant._id, role: { $in: ['ADMIN', 'GYM_OWNER'] } }).session(session || null);
        }
        if (!ownerUser) {
          ownerUser = new User({
            tenantId: existingTenant._id,
            branchId: branch._id,
            name: claimed.owner.name,
            email: claimed.owner.email,
            phone: claimed.owner.phone,
            password: claimed.owner.passwordHash,
            role: 'ADMIN',
            status: 'ACTIVE',
            activationUsedAt: new Date(),
          });
          ownerUser.$locals.skipPasswordHash = true;
          await ownerUser.save(opts);
        }

        const now = new Date();
        const months = INTERVAL_MONTHS[claimed.billingInterval] || 1;
        const periodEnd = addMonths(now, months);

        let subscription = await SaasSubscription.findOne({ tenantId: existingTenant._id })
          .sort({ createdAt: -1 })
          .session(session || null);
        if (!subscription) {
          const subscriptionNumber = `SUB-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-${crypto
            .randomBytes(3)
            .toString('hex')
            .toUpperCase()}`;
          [subscription] = await SaasSubscription.create(
            [
              {
                subscriptionNumber,
                tenantId: existingTenant._id,
                planId: plan._id,
                billingInterval: claimed.billingInterval,
                status: 'ACTIVE',
                startDate: now,
                currentPeriodStart: now,
                currentPeriodEnd: periodEnd,
                nextBillingDate: periodEnd,
                autoRenew: false,
                planVersion: plan.version || 1,
                planSnapshot: saasSubscriptionService.buildPlanSnapshot(plan, {
                  billingInterval: claimed.billingInterval,
                  capturedAt: now,
                }),
                planChangeHistory: [
                  {
                    fromPlanId: null,
                    toPlanId: plan._id,
                    action: 'INITIAL',
                    reason: `Reconciled registration (${claimed.registrationRef})`,
                    effectiveAt: now,
                  },
                ],
              },
            ],
            opts
          );
        }

        let existingPayment = await SaasPayment.findOne({
          tenantId: existingTenant._id,
          $or: [
            ...(paymentId ? [{ providerPaymentId: paymentId }] : []),
            ...(claimed.payment?.orderId ? [{ providerOrderId: claimed.payment.orderId }] : []),
            { 'metadata.registrationRef': claimed.registrationRef },
          ],
        }).session(session || null);

        let invoice = existingPayment?.invoiceId
          ? await SaasInvoice.findById(existingPayment.invoiceId).session(session || null)
          : await SaasInvoice.findById(claimed.activatedInvoiceId).session(session || null);

        if (!invoice) {
          const invoiceNumber = `SAAS-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-${crypto
            .randomBytes(3)
            .toString('hex')
            .toUpperCase()}`;
          [invoice] = await SaasInvoice.create(
            [
              {
                tenantId: existingTenant._id,
                subscriptionId: subscription._id,
                planId: plan._id,
                invoiceNumber,
                planName: plan.name,
                environment: isSandbox ? 'SANDBOX' : 'LIVE',
                isTestInvoice: isSandbox,
                billingInterval: claimed.billingInterval,
                customerInfo: {
                  name: existingTenant.name,
                  email: existingTenant.contactEmail,
                  phone: existingTenant.contactPhone,
                  address: existingTenant.address,
                  city: existingTenant.city,
                  state: existingTenant.state,
                  country: existingTenant.country,
                  gstin: existingTenant.gstin || '',
                },
                subtotal: Number(claimed.pricing.baseAmount || 0) + Number(claimed.pricing.couponDiscountAmount || 0),
                discountAmount: Number(claimed.pricing.couponDiscountAmount || 0),
                taxableAmount: claimed.pricing.baseAmount,
                taxConfig: {
                  gstEnabled: claimed.pricing.taxRate > 0,
                  gstRatePercent: claimed.pricing.taxRate,
                  igstAmount: claimed.pricing.taxAmount,
                },
                taxAmount: claimed.pricing.taxAmount,
                totalAmount: claimed.pricing.totalAmount,
                currency: claimed.pricing.currency,
                status: 'PAID',
                periodStart: now,
                periodEnd,
                paidAt: claimed.payment?.paidAt || now,
                lineItems: [
                  {
                    description: `${plan.name} (${claimed.billingInterval}) — Reconciled Gym Subscription`,
                    quantity: 1,
                    unitPrice: claimed.pricing.baseAmount,
                    amount: claimed.pricing.baseAmount,
                  },
                ],
              },
            ],
            opts
          );
        }

        if (!existingPayment) {
          await SaasPayment.create(
            [
              {
                tenantId: existingTenant._id,
                subscriptionId: subscription._id,
                invoiceId: invoice._id,
                planId: plan._id,
                billingInterval: claimed.billingInterval,
                amount: claimed.pricing.totalAmount,
                amountPaise: Math.round(claimed.pricing.totalAmount * 100),
                currency: claimed.pricing.currency,
                environment: isSandbox ? 'SANDBOX' : 'LIVE',
                isTestTransaction: isSandbox,
                provider: claimed.payment.provider,
                providerOrderId: claimed.payment.orderId,
                providerPaymentId: paymentId,
                providerSignature: signature || '',
                status: 'CAPTURED',
                paidAt: claimed.payment?.paidAt || now,
                metadata: { source: `${source}_RECONCILED`, registrationRef: claimed.registrationRef },
              },
            ],
            opts
          );
        }

        await PendingGymRegistration.updateOne(
          { _id: claimed._id },
          {
            $set: {
              status: 'COMPLETED',
              activatedTenantId: existingTenant._id,
              activatedOwnerUserId: ownerUser._id,
              activatedBranchId: branch._id,
              activatedSubscriptionId: subscription._id,
              activatedInvoiceId: invoice._id,
              'payment.failureReason': '',
            },
          },
          opts
        );

        return {
          tenant: existingTenant,
          branch,
          ownerUser,
          subscription,
          invoice,
          plan,
          reconciledExisting: true,
        };
      }

      const finalSlug = await generateUniqueSlug(claimed.gym.name, claimed.gym.slug);
      const bridgeKey = crypto.randomBytes(24).toString('hex');
      const currencySymbol = claimed.branch.currency === 'USD' ? '$' : '₹';

      const [tenant] = await Tenant.create(
        [
          {
            name: claimed.gym.name,
            slug: finalSlug,
            website: claimed.gym.website || '',
            contactEmail: claimed.gym.email,
            contactPhone: claimed.gym.phone,
            address: claimed.gym.address,
            country: claimed.gym.country,
            state: claimed.gym.state,
            city: claimed.gym.city,
            gstin: claimed.gym.gstin || '',
            status: 'ACTIVE',
            isTestTenant: isSandbox,
            billingEnvironment: isSandbox ? 'SANDBOX' : 'LIVE',
            config: {
              timezone: claimed.branch.timezone || 'Asia/Kolkata',
              currency: claimed.branch.currency || 'INR',
              currencySymbol,
              admsBridgeKey: bridgeKey,
            },
            onboarding: {
              isCompleted: false,
              currentStep: 3,
              steps: {
                gymDetails: 'COMPLETED',
                firstBranch: 'COMPLETED',
                businessHours: 'PENDING',
                membershipPlans: 'PENDING',
                paymentPreferences: 'PENDING',
                notifications: 'PENDING',
                completed: 'PENDING',
              },
            },
          },
        ],
        opts
      );

      const branchCodeBase = (claimed.gym.city || 'MAIN').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'MAIN';
      const [branch] = await Branch.create(
        [
          {
            tenantId: tenant._id,
            name: claimed.branch.name || `${claimed.gym.name} Main`,
            city: claimed.gym.city,
            code: `${branchCodeBase}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
            address: claimed.branch.address || claimed.gym.address,
            phone: claimed.branch.phone || claimed.gym.phone,
            email: claimed.gym.email,
            openingHours: claimed.branch.openingHours,
            operatingSchedule: claimed.branch.operatingSchedule || null,
            timezone: claimed.branch.timezone || 'Asia/Kolkata',
            isActive: true,
          },
        ],
        opts
      );

      // Create owner ADMIN user directly with verified pre-hashed passwordHash (zero shared temporary password!)
      const ownerUser = new User({
        tenantId: tenant._id,
        branchId: branch._id,
        name: claimed.owner.name,
        email: claimed.owner.email,
        phone: claimed.owner.phone,
        password: claimed.owner.passwordHash,
        role: 'ADMIN',
        status: 'ACTIVE',
        activationUsedAt: new Date(),
      });
      ownerUser.$locals.skipPasswordHash = true;
      await ownerUser.save(opts);

      await FinanceConfig.findOneAndUpdate(
        { tenantId: tenant._id, key: 'default' },
        {
          $setOnInsert: {
            tenantId: tenant._id,
            key: 'default',
            invoiceSettings: { prefix: 'MM', gstEnabled: Boolean(claimed.gym.gstin), gstNumber: claimed.gym.gstin || '' },
          },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, ...(session ? { session } : {}) }
      );
      await SmsSettings.findOneAndUpdate(
        { tenantId: tenant._id, scopeKey: 'GLOBAL_SMS_SETTINGS' },
        {
          $setOnInsert: {
            tenantId: tenant._id,
            scopeKey: 'GLOBAL_SMS_SETTINGS',
            ownerName: claimed.owner.name,
            ownerPhone: claimed.owner.phone,
            ownerEmail: claimed.owner.email,
            smsEnabled: false,
            emailEnabled: true,
          },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, ...(session ? { session } : {}) }
      );
      await TenantUsageCounter.findOneAndUpdate(
        { tenantId: tenant._id },
        {
          $setOnInsert: {
            tenantId: tenant._id,
            branches: 1,
            activeMembers: 0,
            employees: 0,
            biometricDevices: 0,
            lastReconciledAt: new Date(),
          },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, ...(session ? { session } : {}) }
      );

      const now = new Date();
      const months = INTERVAL_MONTHS[claimed.billingInterval] || 1;
      const periodEnd = addMonths(now, months);
      const subscriptionNumber = `SUB-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-${crypto
        .randomBytes(3)
        .toString('hex')
        .toUpperCase()}`;

      const [subscription] = await SaasSubscription.create(
        [
          {
            subscriptionNumber,
            tenantId: tenant._id,
            planId: plan._id,
            billingInterval: claimed.billingInterval,
            status: 'ACTIVE',
            startDate: now,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
            nextBillingDate: periodEnd,
            autoRenew: false,
            planVersion: plan.version || 1,
            planSnapshot: saasSubscriptionService.buildPlanSnapshot(plan, {
              billingInterval: claimed.billingInterval,
              capturedAt: now,
            }),
            planChangeHistory: [
              {
                fromPlanId: null,
                toPlanId: plan._id,
                action: 'INITIAL',
                reason: `Public registration (${claimed.registrationRef})`,
                effectiveAt: now,
              },
            ],
          },
        ],
        opts
      );

      const invoiceNumber = `SAAS-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-${crypto
        .randomBytes(3)
        .toString('hex')
        .toUpperCase()}`;

      const [invoice] = await SaasInvoice.create(
        [
          {
            tenantId: tenant._id,
            subscriptionId: subscription._id,
            planId: plan._id,
            invoiceNumber,
            planName: plan.name,
            environment: isSandbox ? 'SANDBOX' : 'LIVE',
            isTestInvoice: isSandbox,
            billingInterval: claimed.billingInterval,
            customerInfo: {
              name: tenant.name,
              email: tenant.contactEmail,
              phone: tenant.contactPhone,
              address: tenant.address,
              city: tenant.city,
              state: tenant.state,
              country: tenant.country,
              gstin: tenant.gstin || '',
            },
            subtotal: Number(claimed.pricing.baseAmount || 0) + Number(claimed.pricing.couponDiscountAmount || 0),
            discountAmount: Number(claimed.pricing.couponDiscountAmount || 0),
            taxableAmount: claimed.pricing.baseAmount,
            taxConfig: {
              gstEnabled: claimed.pricing.taxRate > 0,
              gstRatePercent: claimed.pricing.taxRate,
              igstAmount: claimed.pricing.taxAmount,
            },
            taxAmount: claimed.pricing.taxAmount,
            totalAmount: claimed.pricing.totalAmount,
            currency: claimed.pricing.currency,
            status: 'PAID',
            periodStart: now,
            periodEnd,
            paidAt: now,
            lineItems: [
              {
                description: `${plan.name} (${claimed.billingInterval}) — Initial Gym Subscription`,
                quantity: 1,
                unitPrice: claimed.pricing.baseAmount,
                amount: claimed.pricing.baseAmount,
              },
            ],
          },
        ],
        opts
      );

      await SaasPayment.create(
        [
          {
            tenantId: tenant._id,
            subscriptionId: subscription._id,
            invoiceId: invoice._id,
            planId: plan._id,
            billingInterval: claimed.billingInterval,
            amount: claimed.pricing.totalAmount,
            amountPaise: Math.round(claimed.pricing.totalAmount * 100),
            currency: claimed.pricing.currency,
            environment: isSandbox ? 'SANDBOX' : 'LIVE',
            isTestTransaction: isSandbox,
            provider: claimed.payment.provider,
            providerOrderId: claimed.payment.orderId,
            providerPaymentId: paymentId,
            providerSignature: signature || '',
            status: 'CAPTURED',
            paidAt: now,
            metadata: { source, registrationRef: claimed.registrationRef },
          },
        ],
        opts
      );

      await Tenant.updateOne(
        { _id: tenant._id },
        {
          $set: {
            subscriptionRef: {
              plan: plan.name,
              status: subscription.status,
              externalId: subscription.subscriptionNumber || '',
              subscriptionId: subscription._id,
              trialEndsAt: subscription.trialEndDate || null,
              currentPeriodEnd: subscription.currentPeriodEnd || null,
              gracePeriodEnd: subscription.gracePeriodEnd || null,
            },
          },
        },
        opts
      );

      // ONLY mark COMPLETED once every tenant/branch/owner/subscription/invoice/payment record succeeds
      await PendingGymRegistration.updateOne(
        { _id: claimed._id },
        {
          $set: {
            status: 'COMPLETED',
            activatedTenantId: tenant._id,
            activatedOwnerUserId: ownerUser._id,
            activatedBranchId: branch._id,
            activatedSubscriptionId: subscription._id,
            activatedInvoiceId: invoice._id,
          },
        },
        opts
      );

      return { tenant, branch, ownerUser, subscription, invoice, plan };
    });

  let provisioned = null;
  try {
    try {
      provisioned = await executeProvisioning();
    } catch (firstErr) {
      if (firstErr?.code === 11000) {
        const parsed = parseDuplicateKeyError(firstErr);
        console.error(
          `[GymRegistration][E11000] ref=${claimed.registrationRef} diagRef=${parsed.diagnosticRef} collection=${parsed.collection} index=${parsed.indexName} keys=${parsed.keyPattern.join(',')}`
        );
        if (parsed.isLegacyConfigIndex) {
          await ensureRegistrationMultiTenantIndexes();
          provisioned = await executeProvisioning();
        } else {
          const dupErr = new Error(parsed.userMessage);
          dupErr.statusCode = 409;
          dupErr.diagnosticRef = parsed.diagnosticRef;
          throw dupErr;
        }
      } else {
        throw firstErr;
      }
    }
  } catch (provErr) {
    let finalErr = provErr;
    if (provErr?.code === 11000) {
      const parsed = parseDuplicateKeyError(provErr);
      console.error(
        `[GymRegistration][E11000] ref=${claimed.registrationRef} diagRef=${parsed.diagnosticRef} collection=${parsed.collection} index=${parsed.indexName} keys=${parsed.keyPattern.join(',')}`
      );
      finalErr = new Error(parsed.userMessage);
      finalErr.statusCode = 409;
      finalErr.diagnosticRef = parsed.diagnosticRef;
    }

    // Preserve verified payment evidence and allow safe recovery without double charging
    await PendingGymRegistration.updateOne(
      { _id: claimed._id },
      {
        $set: {
          status: 'RECOVERY_REQUIRED',
          'payment.status': 'CAPTURED',
          'payment.failureReason': String(finalErr.message || 'Provisioning interrupted').slice(0, 500),
        },
      }
    ).catch(() => {});

    logSecurityEvent({
      action: 'REGISTRATION_RECOVERY_REQUIRED',
      outcome: 'FAILURE',
      reason: finalErr.message || 'Provisioning failed after payment capture',
      metadata: {
        registrationRef: claimed.registrationRef,
        orderId: claimed.payment.orderId,
        ...(finalErr.diagnosticRef ? { diagnosticRef: finalErr.diagnosticRef } : {}),
      },
    });
    throw finalErr;
  }

  const { tenant, branch, ownerUser, subscription, invoice, plan } = provisioned;
  const entitlements = await entitlementService.getTenantEntitlements(tenant._id);
  const freshUser = await User.findById(ownerUser._id)
    .select('-password -activationTokenHash -passwordResetTokenHash -passwordResetTokenExpiresAt')
    .populate('branchId', 'name city address phone')
    .populate('tenantId', 'name slug logoUrl faviconUrl branding config.timezone config.currency config.currencySymbol status')
    .lean();

  const token = generateToken(ownerUser._id, ownerUser.tokenVersion || 0, tenant._id);

  logSecurityEvent({
    action: 'GYM_REGISTRATION_COMPLETED',
    actorUserId: ownerUser._id,
    actorRole: 'ADMIN',
    tenantId: tenant._id,
    targetEntity: 'Tenant',
    targetId: tenant._id,
    outcome: 'SUCCESS',
    reason: `Provisioned via ${source}`,
    metadata: { registrationRef: claimed.registrationRef },
  });

  return {
    registrationRef: claimed.registrationRef,
    reconciledExisting: Boolean(provisioned.reconciledExisting),
    token,
    user: {
      ...freshUser,
      id: freshUser._id,
      entitlements,
    },
    tenant,
    branch,
    subscription: { ...subscription.toObject(), planId: plan },
    invoice,
    entitlements,
  };
}

async function verifyAndCompleteRegistration({ orderId, paymentId, signature, amountPaise = null, currency = null }) {
  if (!orderId || !paymentId || !signature) {
    const err = new Error('orderId, paymentId, and signature are required.');
    err.statusCode = 400;
    throw err;
  }

  const pendingReg = await PendingGymRegistration.findOne({ 'payment.orderId': orderId });
  if (!pendingReg) {
    const err = new Error('Pending registration order not found.');
    err.statusCode = 404;
    throw err;
  }

  // Never allow sandbox references or sandbox registrations to bypass live payment verification
  if (
    paymentGateway.getConfiguredProvider() === 'RAZORPAY' &&
    (String(paymentId).startsWith('pay_sbx_') || pendingReg.environment === 'SANDBOX')
  ) {
    const err = new Error('Sandbox payment references cannot be used in live billing mode.');
    err.statusCode = 403;
    throw err;
  }

  // Always verify cryptographic payment signature FIRST — even for already-completed orders (prevents unauthenticated replay!)
  const validSig = paymentGateway.verifyPaymentSignature({ orderId, paymentId, signature });
  if (!validSig) {
    logSecurityEvent({
      action: pendingReg.status === 'COMPLETED' ? 'REGISTRATION_REPLAY_REJECTED' : 'PAYMENT_VERIFICATION_FAILED',
      tenantId: pendingReg.activatedTenantId || null,
      outcome: 'DENIED',
      reason: 'Invalid payment signature provided on registration verification',
      metadata: { orderId, registrationRef: pendingReg.registrationRef },
    });
    if (pendingReg.status === 'PENDING_PAYMENT') {
      await PendingGymRegistration.updateOne(
        { _id: pendingReg._id },
        { $set: { status: 'FAILED', 'payment.status': 'FAILED', 'payment.failureReason': 'Invalid payment signature' } }
      );
    }
    const err = new Error('Payment signature verification failed.');
    err.statusCode = 400;
    throw err;
  }

  // Validate expected amount/currency when provided by client/gateway payload
  const expectedPaise = Math.round(Number(pendingReg.pricing?.totalAmount || 0) * 100);
  if (amountPaise !== null && amountPaise !== undefined && Number(amountPaise) !== expectedPaise) {
    const err = new Error('Payment amount mismatch for this registration order.');
    err.statusCode = 400;
    throw err;
  }
  if (currency && String(currency).toUpperCase() !== String(pendingReg.pricing?.currency || 'INR').toUpperCase()) {
    const err = new Error('Payment currency mismatch for this registration order.');
    err.statusCode = 400;
    throw err;
  }

  if (pendingReg.status === 'COMPLETED') {
    return finalizePendingRegistration({ pendingReg, paymentId, signature, source: 'IDEMPOTENT_REPLAY' });
  }

  return finalizePendingRegistration({ pendingReg, paymentId, signature, source: 'CHECKOUT_VERIFY' });
}

async function completeSandboxRegistration({ orderId, sandboxAccessKey = '', actorUser = null }) {
  if (paymentGateway.getPaymentMode() === 'live' || paymentGateway.getConfiguredProvider() !== 'SANDBOX') {
    const err = new Error('Sandbox completion is disabled in live billing mode.');
    err.statusCode = 403;
    throw err;
  }
  if (!paymentGateway.isSandboxPaymentsAllowed()) {
    const err = new Error('Simulated sandbox payment completion is disabled in production.');
    err.statusCode = 403;
    throw err;
  }
  if (!orderId) {
    const err = new Error('orderId is required.');
    err.statusCode = 400;
    throw err;
  }

  const pendingReg = await PendingGymRegistration.findOne({ 'payment.orderId': orderId })
    .select('+payment.signature')
    .lean();
  if (!pendingReg) {
    const err = new Error('Pending registration order not found.');
    err.statusCode = 404;
    throw err;
  }

  if (pendingReg.payment?.paymentId && ['COMPLETED', 'RECOVERY_REQUIRED', 'FAILED'].includes(pendingReg.status)) {
    return verifyAndCompleteRegistration({
      orderId,
      paymentId: pendingReg.payment.paymentId,
      signature:
        pendingReg.payment.signature ||
        paymentGateway.computeOrderPaymentSignature(orderId, pendingReg.payment.paymentId),
    });
  }

  if (!pendingReg.isSandboxAuthorized) {
    const auth = await sandboxPaymentPolicyService.evaluateSandboxAuthorization({
      sandboxAccessKey,
      actorUser,
    });
    if (!auth.authorized) {
      logSecurityEvent({
        action: 'SANDBOX_PAYMENT_UNAUTHORIZED',
        outcome: 'DENIED',
        reason: auth.reason || 'Unauthorized sandbox payment completion attempt',
        metadata: { orderId, registrationRef: pendingReg.registrationRef, ownerEmail: pendingReg.owner?.email },
      });
      const err = new Error(auth.reason || 'Sandbox payment completion is restricted to authorized test registrations.');
      err.statusCode = 403;
      throw err;
    }
    await PendingGymRegistration.updateOne(
      { _id: pendingReg._id },
      { $set: { isSandboxAuthorized: true, sandboxAuthMethod: auth.method || '' } }
    );
  }

  const paymentId = `pay_sbx_${crypto.randomBytes(8).toString('hex')}`;
  const signature = paymentGateway.computeOrderPaymentSignature(orderId, paymentId);
  const result = await verifyAndCompleteRegistration({ orderId, paymentId, signature });
  const redeemedTenantId = result?.tenant?._id || result?.tenantId || null;
  if (redeemedTenantId && pendingReg?.pricing?.couponRedemptionId) {
    try {
      const { redeemReservedCoupon } = require('./platformPhase2Service');
      await redeemReservedCoupon({
        redemptionId: pendingReg.pricing.couponRedemptionId,
        tenantId: redeemedTenantId,
        invoiceId: result.invoice?._id || result.invoiceId || null,
        paymentId: result.paymentId || null,
      });
    } catch (cpnErr) {
      console.warn('[PO-23] Failed to finalize coupon redemption after registration:', cpnErr.message);
    }
  }
  return result;
}

async function markRegistrationPaymentStatus({ orderId, status = 'CANCELLED', reason = '' }) {
  if (!orderId) return null;
  const targetStatus = status === 'FAILED' ? 'FAILED' : 'CANCELLED';
  const updated = await PendingGymRegistration.findOneAndUpdate(
    { 'payment.orderId': orderId, status: 'PENDING_PAYMENT' },
    {
      $set: {
        status: targetStatus,
        'payment.status': targetStatus,
        'payment.failureReason': reason || (targetStatus === 'CANCELLED' ? 'Cancelled by user' : 'Payment failed'),
      },
    },
    { returnDocument: 'after' }
  ).lean();
  if (updated?.pricing?.couponRedemptionId) {
    try {
      const { releaseCouponReservation } = require('./platformPhase2Service');
      await releaseCouponReservation({ redemptionId: updated.pricing.couponRedemptionId });
    } catch (cpnErr) {
      console.warn('[PO-23] Failed to release coupon reservation:', cpnErr.message);
    }
  }
  return updated;
}

module.exports = {
  calculateRegistrationQuote,
  initiatePublicRegistration,
  verifyAndCompleteRegistration,
  completeSandboxRegistration,
  finalizePendingRegistration,
  markRegistrationPaymentStatus,
};
