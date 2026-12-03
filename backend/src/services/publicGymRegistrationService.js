const crypto = require('crypto');
const bcrypt = require('bcryptjs');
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
const saasSubscriptionService = require('./saasSubscriptionService');
const entitlementService = require('./saasUsageEntitlementService');
const generateToken = require('../utils/generateToken');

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

async function calculateRegistrationQuote({ planId, planCode, billingInterval = 'MONTHLY' }) {
  await saasSubscriptionService.ensureDefaultPlans();
  const interval = String(billingInterval || 'MONTHLY').toUpperCase();
  if (!INTERVAL_MONTHS[interval]) {
    const err = new Error('Invalid billing interval. Must be MONTHLY, QUARTERLY, or ANNUAL.');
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

  const priceField = interval === 'ANNUAL' ? 'annual' : interval === 'QUARTERLY' ? 'quarterly' : 'monthly';
  const baseAmount = Number(plan.pricing?.[priceField] ?? 0);
  const cfg = await getOrCreateBillingConfig();
  const taxRate = cfg.gstEnabled ? Number(cfg.gstRate || 18) : 0;
  const taxAmount = Math.round((baseAmount * taxRate) / 100);
  const totalAmount = baseAmount + taxAmount;

  return {
    plan: {
      _id: plan._id,
      code: plan.code,
      name: plan.name,
      description: plan.description,
      pricing: plan.pricing,
      trialDays: plan.trialDays,
      limits: plan.limits,
      enabledFeatures: plan.enabledFeatures,
    },
    billingInterval: interval,
    pricing: {
      baseAmount,
      taxRate,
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

  // Idempotent return if same registration request is retried
  const existingByKey = await PendingGymRegistration.findOne({ idempotencyKey }).lean();
  if (existingByKey) {
    if (existingByKey.status === 'COMPLETED' && existingByKey.activatedTenantId) {
      const [tenant, user, sub] = await Promise.all([
        Tenant.findById(existingByKey.activatedTenantId).lean(),
        User.findById(existingByKey.activatedOwnerUserId).lean(),
        SaasSubscription.findById(existingByKey.activatedSubscriptionId).populate('planId').lean(),
      ]);
      return {
        alreadyCompleted: true,
        registrationRef: existingByKey.registrationRef,
        tenant,
        user,
        subscription: sub,
      };
    }
    if (existingByKey.status === 'PENDING_PAYMENT') {
      const quote = await calculateRegistrationQuote({
        planId: existingByKey.planId,
        billingInterval: existingByKey.billingInterval,
      });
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
      };
    }
  }

  validateRegistrationPayload(payload);

  const normalizedOwnerEmail = String(owner.email).toLowerCase().trim();
  const existingUser = await User.findOne({ email: normalizedOwnerEmail }).select('_id').lean();
  if (existingUser) {
    const err = new Error('An account with this email address is already registered.');
    err.statusCode = 409;
    throw err;
  }

  const quote = await calculateRegistrationQuote({ planId, planCode, billingInterval });
  const registrationRef = `REG-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const passwordHash = await bcrypt.hash(String(owner.password), 10);

  const order = await paymentGateway.createOrder({
    amountPaise: Math.round(quote.pricing.totalAmount * 100),
    currency: quote.pricing.currency,
    receipt: registrationRef,
    notes: {
      registrationRef,
      planCode: quote.plan.code,
      billingInterval: quote.billingInterval,
      ownerEmail: normalizedOwnerEmail,
    },
  });

  await PendingGymRegistration.create({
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
  };
}

async function finalizePendingRegistration({ pendingReg, paymentId, signature, source = 'CHECKOUT_VERIFY' }) {
  // Atomic claim so concurrent webhook + checkout callback never double-create a tenant
  const claimed = await PendingGymRegistration.findOneAndUpdate(
    {
      _id: pendingReg._id,
      status: { $in: ['PENDING_PAYMENT', 'FAILED'] },
    },
    {
      $set: {
        status: 'COMPLETED',
        'payment.status': 'CAPTURED',
        'payment.paymentId': paymentId,
        'payment.signature': signature || '',
        'payment.paidAt': new Date(),
      },
    },
    { returnDocument: 'after' }
  ).select('+owner.passwordHash');

  if (!claimed) {
    // Already completed by another concurrent request or webhook — return idempotently
    const existing = await PendingGymRegistration.findById(pendingReg._id).lean();
    if (existing?.status === 'COMPLETED' && existing.activatedTenantId) {
      const [tenant, user, branch, subscription, invoice] = await Promise.all([
        Tenant.findById(existing.activatedTenantId).lean(),
        User.findById(existing.activatedOwnerUserId).lean(),
        Branch.findById(existing.activatedBranchId).lean(),
        SaasSubscription.findById(existing.activatedSubscriptionId).populate('planId').lean(),
        SaasInvoice.findById(existing.activatedInvoiceId).lean(),
      ]);
      const token = user ? generateToken(user) : null;
      return {
        alreadyCompleted: true,
        registrationRef: existing.registrationRef,
        token,
        user,
        tenant,
        branch,
        subscription,
        invoice,
      };
    }
    const err = new Error('Registration could not be completed in its current state.');
    err.statusCode = 409;
    throw err;
  }

  const plan = await SaasPlan.findById(claimed.planId).lean();
  if (!plan) {
    const err = new Error('Subscription plan no longer exists.');
    err.statusCode = 404;
    throw err;
  }

  // Ensure owner email was not claimed between initiation and payment
  const duplicateUser = await User.findOne({ email: claimed.owner.email }).select('_id').lean();
  if (duplicateUser) {
    const err = new Error('This owner email was already registered.');
    err.statusCode = 409;
    throw err;
  }

  const finalSlug = await generateUniqueSlug(claimed.gym.name, claimed.gym.slug);
  const bridgeKey = crypto.randomBytes(24).toString('hex');
  const currencySymbol = claimed.branch.currency === 'USD' ? '$' : '₹';

  const tenant = await Tenant.create({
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
  });

  const branchCodeBase = (claimed.gym.city || 'MAIN').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'MAIN';
  const branch = await Branch.create({
    tenantId: tenant._id,
    name: claimed.branch.name || `${claimed.gym.name} Main`,
    city: claimed.gym.city,
    code: `${branchCodeBase}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    address: claimed.branch.address || claimed.gym.address,
    phone: claimed.branch.phone || claimed.gym.phone,
    email: claimed.gym.email,
    openingHours: claimed.branch.openingHours,
    timezone: claimed.branch.timezone || 'Asia/Kolkata',
    isActive: true,
  });

  // Create owner ADMIN user with pre-hashed passwordHash (avoid double hashing in User pre-save)
  const ownerUser = new User({
    tenantId: tenant._id,
    branchId: branch._id,
    name: claimed.owner.name,
    email: claimed.owner.email,
    phone: claimed.owner.phone,
    password: 'TempPassword123!',
    role: 'ADMIN',
    status: 'ACTIVE',
    activationUsedAt: new Date(),
  });
  await ownerUser.save();
  await User.updateOne({ _id: ownerUser._id }, { $set: { password: claimed.owner.passwordHash } });

  await Promise.all([
    FinanceConfig.create({
      tenantId: tenant._id,
      invoiceSettings: { prefix: 'MM', gstEnabled: Boolean(claimed.gym.gstin), gstNumber: claimed.gym.gstin || '' },
    }),
    SmsSettings.create({
      tenantId: tenant._id,
      ownerName: claimed.owner.name,
      ownerPhone: claimed.owner.phone,
      ownerEmail: claimed.owner.email,
      smsEnabled: false,
      emailEnabled: true,
    }),
    TenantUsageCounter.create({
      tenantId: tenant._id,
      branches: 1,
      activeMembers: 0,
      employees: 0,
      biometricDevices: 0,
      lastReconciledAt: new Date(),
    }),
  ]);

  const now = new Date();
  const months = INTERVAL_MONTHS[claimed.billingInterval] || 1;
  const periodEnd = addMonths(now, months);
  const subscriptionNumber = `SUB-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;

  const subscription = await SaasSubscription.create({
    subscriptionNumber,
    tenantId: tenant._id,
    planId: plan._id,
    billingInterval: claimed.billingInterval,
    status: 'ACTIVE',
    startDate: now,
    currentPeriodStart: now,
    currentPeriodEnd: periodEnd,
    nextBillingDate: periodEnd,
    autoRenew: true,
    planHistory: [
      {
        fromPlanId: null,
        toPlanId: plan._id,
        action: 'INITIAL',
        reason: `Public registration (${claimed.registrationRef})`,
        effectiveAt: now,
      },
    ],
  });

  const invoiceNumber = `SAAS-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;

  const invoice = await SaasInvoice.create({
    tenantId: tenant._id,
    subscriptionId: subscription._id,
    planId: plan._id,
    invoiceNumber,
    planName: plan.name,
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
    subtotal: claimed.pricing.baseAmount,
    discountAmount: 0,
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
  });

  await SaasPayment.create({
    tenantId: tenant._id,
    subscriptionId: subscription._id,
    invoiceId: invoice._id,
    planId: plan._id,
    billingInterval: claimed.billingInterval,
    amount: claimed.pricing.totalAmount,
    amountPaise: Math.round(claimed.pricing.totalAmount * 100),
    currency: claimed.pricing.currency,
    provider: claimed.payment.provider,
    providerOrderId: claimed.payment.orderId,
    providerPaymentId: paymentId,
    providerSignature: signature || '',
    status: 'CAPTURED',
    paidAt: now,
    metadata: { source, registrationRef: claimed.registrationRef },
  });

  await saasSubscriptionService.syncTenantSubscriptionSnapshot(tenant._id, subscription, plan.name);

  await PendingGymRegistration.updateOne(
    { _id: claimed._id },
    {
      $set: {
        activatedTenantId: tenant._id,
        activatedOwnerUserId: ownerUser._id,
        activatedBranchId: branch._id,
        activatedSubscriptionId: subscription._id,
        activatedInvoiceId: invoice._id,
      },
    }
  );

  const entitlements = await entitlementService.getTenantEntitlements(tenant._id);
  const freshUser = await User.findById(ownerUser._id)
    .select('-password')
    .populate('branchId', 'name city address phone')
    .populate('tenantId', 'name slug logoUrl faviconUrl branding config.timezone config.currency config.currencySymbol status')
    .lean();

  const token = generateToken(ownerUser);

  return {
    registrationRef: claimed.registrationRef,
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

async function verifyAndCompleteRegistration({ orderId, paymentId, signature }) {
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

  if (pendingReg.status === 'COMPLETED') {
    return finalizePendingRegistration({ pendingReg, paymentId, signature, source: 'IDEMPOTENT_REPLAY' });
  }

  const validSig = paymentGateway.verifyPaymentSignature({ orderId, paymentId, signature });
  if (!validSig) {
    await PendingGymRegistration.updateOne(
      { _id: pendingReg._id },
      { $set: { status: 'FAILED', 'payment.status': 'FAILED', 'payment.failureReason': 'Invalid payment signature' } }
    );
    const err = new Error('Payment signature verification failed.');
    err.statusCode = 400;
    throw err;
  }

  return finalizePendingRegistration({ pendingReg, paymentId, signature, source: 'CHECKOUT_VERIFY' });
}

async function completeSandboxRegistration({ orderId }) {
  if (paymentGateway.getConfiguredProvider() !== 'SANDBOX') {
    const err = new Error('Sandbox completion is disabled in live billing mode.');
    err.statusCode = 403;
    throw err;
  }
  if (!orderId) {
    const err = new Error('orderId is required.');
    err.statusCode = 400;
    throw err;
  }
  const paymentId = `pay_sbx_${crypto.randomBytes(8).toString('hex')}`;
  const signature = paymentGateway.computeOrderPaymentSignature(orderId, paymentId);
  return verifyAndCompleteRegistration({ orderId, paymentId, signature });
}

async function markRegistrationPaymentStatus({ orderId, status = 'CANCELLED', reason = '' }) {
  if (!orderId) return null;
  const targetStatus = status === 'FAILED' ? 'FAILED' : 'CANCELLED';
  return PendingGymRegistration.findOneAndUpdate(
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
}

module.exports = {
  calculateRegistrationQuote,
  initiatePublicRegistration,
  verifyAndCompleteRegistration,
  completeSandboxRegistration,
  finalizePendingRegistration,
  markRegistrationPaymentStatus,
};
