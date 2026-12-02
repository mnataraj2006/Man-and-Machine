const crypto = require('crypto');
const mongoose = require('mongoose');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const Branch = require('../models/Branch');
const MembershipPlan = require('../models/MembershipPlan');
const FinanceConfig = require('../models/FinanceConfig');
const SmsSettings = require('../models/SmsSettings');
const SmsTemplate = require('../models/SmsTemplate');
const smsService = require('./smsService');
const generateToken = require('../utils/generateToken');

const STEP_ORDER = [
  'gymDetails',
  'firstBranch',
  'businessHours',
  'membershipPlans',
  'paymentPreferences',
  'notifications',
  'completed',
];

const OPTIONAL_STEPS = new Set([
  'businessHours',
  'membershipPlans',
  'paymentPreferences',
  'notifications',
]);

const slugify = (input) => {
  const base = String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || 'gym';
};

const generateUniqueSlug = async (gymName, requestedSlug = '') => {
  if (requestedSlug && String(requestedSlug).trim()) {
    const clean = String(requestedSlug).trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(clean)) {
      const err = new Error('Gym slug may only contain lowercase letters, numbers, and hyphens.');
      err.statusCode = 400;
      throw err;
    }
    const exists = await Tenant.exists({ slug: clean });
    if (exists) {
      const err = new Error(`The gym URL slug "${clean}" is already taken.`);
      err.statusCode = 409;
      throw err;
    }
    return clean;
  }

  const base = slugify(gymName);
  if (!(await Tenant.exists({ slug: base }))) {
    return base;
  }
  for (let i = 2; i <= 25; i += 1) {
    const candidate = `${base}-${i}`;
    if (!(await Tenant.exists({ slug: candidate }))) {
      return candidate;
    }
  }
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
};

const formatPhone = (rawPhone) => {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    const ten = digits.slice(2);
    return `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`;
  }
  return String(rawPhone || '').trim();
};

const registerGymTenant = async ({
  gymName,
  ownerName,
  email,
  phone,
  password,
  country,
  state,
  city,
  slug = '',
  _simulateFailureAfterTenant = false,
}) => {
  const normalizedEmail = String(email || '').toLowerCase().trim();

  const existingUser = await User.findOne({ email: normalizedEmail }).select('_id').lean();
  if (existingUser) {
    const err = new Error('An account with this email address is already registered.');
    err.statusCode = 409;
    throw err;
  }

  const finalSlug = await generateUniqueSlug(gymName, slug);
  const formattedPhone = formatPhone(phone);
  const bridgeKey = crypto.randomBytes(24).toString('hex');

  let createdTenant = null;
  let createdUser = null;

  const runProvisioning = async (session = null) => {
    const opts = session ? { session } : {};
    const [tenantDoc] = await Tenant.create(
      [
        {
          name: String(gymName).trim(),
          slug: finalSlug,
          contactEmail: normalizedEmail,
          contactPhone: formattedPhone,
          country: String(country).trim(),
          state: String(state).trim(),
          city: String(city).trim(),
          status: 'ACTIVE',
          config: {
            timezone: 'Asia/Kolkata',
            currency: 'INR',
            currencySymbol: '₹',
            admsBridgeKey: bridgeKey,
          },
          onboarding: {
            isCompleted: false,
            currentStep: 2,
            steps: {
              gymDetails: 'COMPLETED',
              firstBranch: 'PENDING',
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
    createdTenant = tenantDoc;

    if (_simulateFailureAfterTenant) {
      throw new Error('Simulated partial registration failure for rollback verification.');
    }

    const [userDoc] = await User.create(
      [
        {
          tenantId: tenantDoc._id,
          branchId: null,
          name: String(ownerName).trim(),
          email: normalizedEmail,
          phone: formattedPhone,
          password,
          role: 'ADMIN',
          status: 'ACTIVE',
        },
      ],
      opts
    );
    createdUser = userDoc;

    // Seed default tenant configurations outside transaction if needed (or inside)
    await FinanceConfig.getOrCreateConfig(tenantDoc._id);
    await smsService.getOrCreateSettings({ tenantId: tenantDoc._id });
  };

  // Attempt MongoDB transaction first; fall back to compensation rollback on standalone topologies
  let session = null;
  let usedTransaction = false;
  try {
    session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await runProvisioning(session);
      });
      usedTransaction = true;
    } catch (txErr) {
      const msg = String(txErr?.message || '');
      const isUnsupportedTx =
        msg.includes('Transaction numbers are only allowed') ||
        msg.includes('replica set') ||
        msg.includes('retryable writes') ||
        msg.includes('retryWrites') ||
        txErr?.code === 20;
      if (isUnsupportedTx) {
        usedTransaction = false;
        createdTenant = null;
        createdUser = null;
        await runProvisioning(null);
      } else {
        throw txErr;
      }
    }
  } catch (err) {
    // Compensation rollback when running without multi-document transaction
    if (!usedTransaction && createdTenant?._id) {
      const tid = createdTenant._id;
      await Promise.allSettled([
        User.deleteMany({ tenantId: tid }),
        FinanceConfig.deleteMany({ tenantId: tid }),
        SmsSettings.deleteMany({ tenantId: tid }),
        SmsTemplate.deleteMany({ tenantId: tid }),
        Tenant.deleteOne({ _id: tid }),
      ]);
    }
    throw err;
  } finally {
    if (session) {
      await session.endSession().catch(() => {});
    }
  }

  const token = generateToken(createdUser._id, createdUser.tokenVersion || 0, createdTenant._id);

  return {
    token,
    user: {
      id: createdUser._id,
      name: createdUser.name,
      email: createdUser.email,
      phone: createdUser.phone,
      role: createdUser.role,
      tenantId: createdTenant._id,
      branchId: null,
      preferences: createdUser.preferences || { theme: 'dark' },
      tenant: {
        id: createdTenant._id,
        name: createdTenant.name,
        slug: createdTenant.slug,
        logoUrl: createdTenant.logoUrl || '',
        status: createdTenant.status,
      },
    },
    tenant: {
      name: createdTenant.name,
      slug: createdTenant.slug,
      logoUrl: createdTenant.logoUrl || '',
      country: createdTenant.country,
      state: createdTenant.state,
      city: createdTenant.city,
      onboarding: createdTenant.onboarding,
    },
  };
};

const getPublicTenantBySlug = async (slug) => {
  const clean = typeof slug === 'string' ? slug.trim().toLowerCase() : '';
  if (!clean || !/^[a-z0-9-]+$/.test(clean)) {
    const err = new Error('Invalid gym slug.');
    err.statusCode = 400;
    throw err;
  }
  const tenant = await Tenant.findOne({ slug: clean, status: 'ACTIVE' })
    .select('name slug logoUrl faviconUrl branding config.timezone config.currency config.currencySymbol config.dateFormat config.timeFormat config.language country state city -_id')
    .lean();
  if (!tenant) {
    const err = new Error('Gym not found.');
    err.statusCode = 404;
    throw err;
  }
  return tenant;
};

const getOnboardingStatus = async (tenantId) => {
  if (!tenantId) {
    const err = new Error('Tenant context is required for onboarding.');
    err.statusCode = 400;
    throw err;
  }

  const [tenant, branchCount, firstBranch, planCount, financeConfig, smsSettings] = await Promise.all([
    Tenant.findById(tenantId).lean(),
    Branch.countDocuments({ tenantId }),
    Branch.findOne({ tenantId }).sort({ createdAt: 1 }).lean(),
    MembershipPlan.countDocuments({ tenantId }),
    FinanceConfig.findOne({ tenantId, key: 'default' }).lean(),
    SmsSettings.findOne({ tenantId, scopeKey: 'GLOBAL' }).lean(),
  ]);

  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }

  const stored = tenant.onboarding?.steps || {};
  const computedSteps = {
    gymDetails: stored.gymDetails === 'COMPLETED' || Boolean(tenant.name && tenant.city) ? 'COMPLETED' : 'PENDING',
    firstBranch: branchCount > 0 ? 'COMPLETED' : stored.firstBranch || 'PENDING',
    businessHours:
      stored.businessHours && stored.businessHours !== 'PENDING'
        ? stored.businessHours
        : firstBranch?.openingHours
          ? 'COMPLETED'
          : 'PENDING',
    membershipPlans:
      planCount > 0 ? 'COMPLETED' : stored.membershipPlans || 'PENDING',
    paymentPreferences:
      stored.paymentPreferences && stored.paymentPreferences !== 'PENDING'
        ? stored.paymentPreferences
        : 'PENDING',
    notifications:
      stored.notifications && stored.notifications !== 'PENDING'
        ? stored.notifications
        : 'PENDING',
    completed: tenant.onboarding?.isCompleted ? 'COMPLETED' : stored.completed || 'PENDING',
  };

  const stepMeta = [
    { key: 'gymDetails', step: 1, title: 'Gym Details', optional: false, link: '/admin/onboarding', status: computedSteps.gymDetails },
    { key: 'firstBranch', step: 2, title: 'Create First Branch', optional: false, link: '/admin/branches', status: computedSteps.firstBranch },
    { key: 'businessHours', step: 3, title: 'Configure Business Hours', optional: true, link: '/admin/branches', status: computedSteps.businessHours },
    { key: 'membershipPlans', step: 4, title: 'Configure Membership Plans', optional: true, link: '/admin/membership-plans', status: computedSteps.membershipPlans },
    { key: 'paymentPreferences', step: 5, title: 'Configure Payment Preferences', optional: true, link: '/admin/finance/config', status: computedSteps.paymentPreferences },
    { key: 'notifications', step: 6, title: 'Configure Notifications', optional: true, link: '/admin/sms-settings', status: computedSteps.notifications },
    { key: 'completed', step: 7, title: 'Complete Onboarding', optional: false, link: '/admin/dashboard', status: computedSteps.completed },
  ];

  const doneCount = stepMeta.filter((s) => s.status === 'COMPLETED' || s.status === 'SKIPPED').length;
  const completionPercentage = Math.round((doneCount / stepMeta.length) * 100);
  const isReadyToOperate = computedSteps.gymDetails === 'COMPLETED' && branchCount > 0;

  return {
    completionPercentage,
    isCompleted: Boolean(tenant.onboarding?.isCompleted),
    completedAt: tenant.onboarding?.completedAt || null,
    isReadyToOperate,
    currentStep: tenant.onboarding?.currentStep || 1,
    steps: stepMeta,
    summary: {
      branchCount,
      planCount,
      hasFinanceConfig: Boolean(financeConfig),
      hasSmsSettings: Boolean(smsSettings),
    },
    tenant: {
      name: tenant.name,
      slug: tenant.slug,
      logoUrl: tenant.logoUrl || '',
      contactEmail: tenant.contactEmail || '',
      contactPhone: tenant.contactPhone || '',
      address: tenant.address || '',
      country: tenant.country || 'India',
      state: tenant.state || '',
      city: tenant.city || '',
      config: {
        timezone: tenant.config?.timezone || 'Asia/Kolkata',
        currency: tenant.config?.currency || 'INR',
        currencySymbol: tenant.config?.currencySymbol || '₹',
      },
    },
    primaryBranch: firstBranch
      ? {
          id: firstBranch._id,
          name: firstBranch.name,
          city: firstBranch.city,
          code: firstBranch.code,
          openingHours: firstBranch.openingHours || '',
        }
      : null,
  };
};

const saveOnboardingStep = async (tenantId, stepKey, payload = {}, adminUser = null) => {
  if (!STEP_ORDER.includes(stepKey)) {
    const err = new Error(`Unknown onboarding step "${stepKey}".`);
    err.statusCode = 400;
    throw err;
  }

  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }

  const isSkip = Boolean(payload?.skip);
  if (isSkip && !OPTIONAL_STEPS.has(stepKey)) {
    const err = new Error(`Step "${stepKey}" is required and cannot be skipped.`);
    err.statusCode = 400;
    throw err;
  }

  if (!tenant.onboarding) {
    tenant.onboarding = { isCompleted: false, currentStep: 1, steps: {} };
  }

  if (isSkip) {
    tenant.onboarding.steps[stepKey] = 'SKIPPED';
  } else {
    switch (stepKey) {
      case 'gymDetails': {
        if (payload.name && String(payload.name).trim()) tenant.name = String(payload.name).trim();
        if (payload.contactEmail !== undefined) tenant.contactEmail = String(payload.contactEmail).trim().toLowerCase();
        if (payload.contactPhone !== undefined) tenant.contactPhone = formatPhone(payload.contactPhone);
        if (payload.address !== undefined) tenant.address = String(payload.address).trim();
        if (payload.country !== undefined) tenant.country = String(payload.country).trim();
        if (payload.state !== undefined) tenant.state = String(payload.state).trim();
        if (payload.city !== undefined) tenant.city = String(payload.city).trim();
        if (payload.logoUrl !== undefined) tenant.logoUrl = String(payload.logoUrl).trim();
        if (payload.timezone) tenant.config.timezone = String(payload.timezone).trim();
        if (payload.currency) tenant.config.currency = String(payload.currency).trim().toUpperCase();
        if (payload.currencySymbol) tenant.config.currencySymbol = String(payload.currencySymbol).trim();
        tenant.onboarding.steps.gymDetails = 'COMPLETED';
        break;
      }
      case 'firstBranch': {
        const bName = String(payload.name || `${tenant.name} Main`).trim();
        const bCity = String(payload.city || tenant.city || '').trim();
        const bCode = String(payload.code || bCity.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4) || 'MAIN')
          .trim()
          .toUpperCase();
        if (!bCity) {
          const err = new Error('Branch city is required.');
          err.statusCode = 400;
          throw err;
        }
        const existingBranch = await Branch.findOne({ tenantId });
        if (existingBranch) {
          existingBranch.name = bName;
          existingBranch.city = bCity;
          existingBranch.code = bCode;
          if (payload.address !== undefined) existingBranch.address = String(payload.address).trim();
          if (payload.phone !== undefined) existingBranch.phone = formatPhone(payload.phone);
          await existingBranch.save();
        } else {
          await Branch.create({
            tenantId,
            name: bName,
            city: bCity,
            code: bCode,
            address: String(payload.address || tenant.address || '').trim(),
            phone: formatPhone(payload.phone || tenant.contactPhone || ''),
            isActive: true,
          });
        }
        tenant.onboarding.steps.firstBranch = 'COMPLETED';
        break;
      }
      case 'businessHours': {
        const openingHours = String(payload.openingHours || '').trim();
        if (!openingHours) {
          const err = new Error('Business hours text is required (or skip this step).');
          err.statusCode = 400;
          throw err;
        }
        const branch = await Branch.findOne({ tenantId }).sort({ createdAt: 1 });
        if (!branch) {
          const err = new Error('Please create your first branch before configuring business hours.');
          err.statusCode = 400;
          throw err;
        }
        branch.openingHours = openingHours;
        await branch.save();
        tenant.onboarding.steps.businessHours = 'COMPLETED';
        break;
      }
      case 'membershipPlans': {
        const planName = String(payload.name || '').trim();
        const durationDays = Number(payload.durationDays || 30);
        const price = Number(payload.price || 0);
        if (!planName || durationDays <= 0 || price < 0) {
          const err = new Error('Valid plan name, durationDays, and price are required.');
          err.statusCode = 400;
          throw err;
        }
        const dup = await MembershipPlan.findOne({ tenantId, name: planName });
        if (!dup) {
          await MembershipPlan.create({
            tenantId,
            name: planName,
            durationDays,
            price,
            description: String(payload.description || '').trim(),
            isActive: true,
          });
        }
        tenant.onboarding.steps.membershipPlans = 'COMPLETED';
        break;
      }
      case 'paymentPreferences': {
        const cfg = await FinanceConfig.getOrCreateConfig(tenantId);
        if (Array.isArray(payload.paymentMethods) && payload.paymentMethods.length > 0) {
          cfg.paymentMethods = payload.paymentMethods
            .filter((m) => m && m.label)
            .map((m) => ({
              code: String(m.code || m.label).toUpperCase().trim().replace(/[^A-Z0-9]+/g, '_'),
              label: String(m.label).trim(),
              isActive: m.isActive !== false,
            }));
        }
        if (payload.gstEnabled !== undefined) cfg.invoiceSettings.gstEnabled = Boolean(payload.gstEnabled);
        if (payload.gstRate !== undefined) cfg.invoiceSettings.gstRate = Math.max(0, Math.min(100, Number(payload.gstRate) || 0));
        if (payload.prefix) cfg.invoiceSettings.prefix = String(payload.prefix).toUpperCase().trim().slice(0, 6);
        cfg.updatedBy = adminUser?._id || null;
        await cfg.save();
        tenant.onboarding.steps.paymentPreferences = 'COMPLETED';
        break;
      }
      case 'notifications': {
        await smsService.updateSettings(
          {
            smsEnabled: payload.smsEnabled !== undefined ? Boolean(payload.smsEnabled) : undefined,
            emailEnabled: payload.emailEnabled !== undefined ? Boolean(payload.emailEnabled) : undefined,
            ownerName: payload.ownerName,
            ownerPhone: payload.ownerPhone,
            ownerEmail: payload.ownerEmail,
          },
          { ...adminUser, tenantId }
        );
        tenant.onboarding.steps.notifications = 'COMPLETED';
        break;
      }
      case 'completed': {
        const branchCount = await Branch.countDocuments({ tenantId });
        if (branchCount === 0) {
          const err = new Error('Create at least one branch before completing onboarding.');
          err.statusCode = 400;
          throw err;
        }
        tenant.onboarding.isCompleted = true;
        tenant.onboarding.completedAt = new Date();
        tenant.onboarding.steps.completed = 'COMPLETED';
        break;
      }
      default:
        break;
    }
  }

  const nextIdx = Math.min(STEP_ORDER.length, STEP_ORDER.indexOf(stepKey) + 2);
  tenant.onboarding.currentStep = nextIdx;
  await tenant.save();

  return getOnboardingStatus(tenantId);
};

module.exports = {
  generateUniqueSlug,
  registerGymTenant,
  getPublicTenantBySlug,
  getOnboardingStatus,
  saveOnboardingStep,
};
