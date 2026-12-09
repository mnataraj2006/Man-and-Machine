const crypto = require('crypto');
const PlatformSettings = require('../models/PlatformSettings');
const SaasPayment = require('../models/SaasPayment');
const Tenant = require('../models/Tenant');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const paymentGateway = require('./saasPaymentGatewayService');

const hashToken = (raw) =>
  crypto.createHash('sha256').update(String(raw || '').trim()).digest('hex');

const timingSafeEqualStr = (a, b) => {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a).trim(), 'utf8');
  const bufB = Buffer.from(String(b).trim(), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const isAuthorizationRequired = () => {
  if (process.env.NODE_ENV === 'production') return true;
  if (String(process.env.REQUIRE_SANDBOX_AUTHORIZATION || '').trim().toLowerCase() === 'true') {
    return true;
  }
  return false;
};

async function evaluateSandboxAuthorization({
  sandboxAccessKey = '',
  actorUser = null,
} = {}) {
  const sandboxAllowed = paymentGateway.isSandboxPaymentsAllowed();
  if (!sandboxAllowed) {
    return {
      sandboxTestingEnabled: false,
      authorized: false,
      method: '',
      reason:
        paymentGateway.getPaymentMode() === 'live' || paymentGateway.getConfiguredProvider() !== 'SANDBOX'
          ? 'Sandbox testing is disabled in live payment mode.'
          : 'Simulated sandbox payment completion is disabled in production.',
    };
  }

  if (actorUser?.role === 'PLATFORM_OWNER') {
    return {
      sandboxTestingEnabled: true,
      authorized: true,
      method: 'PLATFORM_OWNER',
      reason: '',
    };
  }

  // Single source of truth: Platform Owner-configured reusable sandbox access code in DB
  const settings = await PlatformSettings.getSettings();
  const reusable = settings?.sandboxTesting?.reusableAccessCode;

  if (reusable?.enabled && reusable?.codeHash) {
    if (sandboxAccessKey) {
      const incomingHash = hashToken(sandboxAccessKey);
      if (timingSafeEqualStr(incomingHash, reusable.codeHash)) {
        return {
          sandboxTestingEnabled: true,
          authorized: true,
          method: 'REUSABLE_ACCESS_CODE',
          reason: '',
        };
      }
    }
    return {
      sandboxTestingEnabled: true,
      authorized: false,
      method: '',
      reason: 'Invalid or missing sandbox access code.',
    };
  }

  // If a code was configured and explicitly disabled, never fall back to open dev access
  if (reusable?.codeHash && !reusable?.enabled) {
    return {
      sandboxTestingEnabled: true,
      authorized: false,
      method: '',
      reason: 'Sandbox access code is currently disabled.',
    };
  }

  // In non-production dev/test environments with no code configured yet, allow local testing
  if (!isAuthorizationRequired()) {
    return {
      sandboxTestingEnabled: true,
      authorized: true,
      method: 'NON_PROD_DEFAULT',
      reason: '',
    };
  }

  return {
    sandboxTestingEnabled: true,
    authorized: false,
    method: '',
    reason: 'Sandbox access code is not configured or enabled.',
  };
}

async function getPaymentConfigurationSummary() {
  const mode = paymentGateway.getPaymentMode();
  const provider = paymentGateway.getConfiguredProvider();
  const sandboxTestingEnabled = paymentGateway.isSandboxPaymentsAllowed();
  const gatewayConfigured = Boolean(
    String(process.env.RAZORPAY_KEY_ID || '').trim() &&
      String(process.env.RAZORPAY_KEY_SECRET || '').trim() &&
      String(process.env.RAZORPAY_WEBHOOK_SECRET || process.env.SAAS_WEBHOOK_SECRET || '').trim()
  );

  const [settings, testTransactionCount, testTenantCount] = await Promise.all([
    PlatformSettings.getSettings(),
    SaasPayment.countDocuments({ $or: [{ environment: 'SANDBOX' }, { isTestTransaction: true }] }),
    Tenant.countDocuments({ isTestTenant: true }),
  ]);

  return {
    paymentMode: mode === 'live' ? 'LIVE' : 'SANDBOX',
    provider,
    gatewayConfigured,
    sandboxTestingEnabled,
    nodeEnv: process.env.NODE_ENV || 'development',
    reusableAccessCode: {
      enabled: Boolean(settings?.sandboxTesting?.reusableAccessCode?.enabled),
      configured: Boolean(settings?.sandboxTesting?.reusableAccessCode?.codeHash),
      codePrefix: settings?.sandboxTesting?.reusableAccessCode?.codePrefix || '',
      updatedAt: settings?.sandboxTesting?.reusableAccessCode?.updatedAt || null,
    },
    testTransactionCount,
    testTenantCount,
  };
}

async function setReusableAccessCode({ accessCode = '', enabled = true, rotate = false, actorUser }) {
  const settings = await PlatformSettings.getSettings();
  settings.sandboxTesting = settings.sandboxTesting || {};
  const current = settings.sandboxTesting.reusableAccessCode || {};

  if (!enabled) {
    settings.sandboxTesting.reusableAccessCode = {
      enabled: false,
      codeHash: current.codeHash || '',
      codePrefix: current.codePrefix || '',
      updatedAt: new Date(),
      updatedBy: actorUser?._id || null,
    };
    await settings.save();

    await PlatformAuditLog.create({
      actorUserId: actorUser?._id || null,
      actorRole: actorUser?.role || 'PLATFORM_OWNER',
      action: 'SANDBOX_REUSABLE_CODE_DISABLED',
      targetEntity: 'PlatformSettings',
      targetId: String(settings._id),
      newState: { enabled: false },
    }).catch(() => {});

    return { generatedCode: null, summary: await getPaymentConfigurationSummary() };
  }

  let rawCode = String(accessCode || '').trim();
  let generatedCode = null;
  if (rotate || (!rawCode && !current.codeHash)) {
    rawCode = `GYMOS-SBX-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    generatedCode = rawCode;
  }

  if (rawCode && rawCode.length < 6) {
    const err = new Error('Sandbox access code must be at least 6 characters.');
    err.statusCode = 400;
    throw err;
  }

  if (rawCode) {
    settings.sandboxTesting.reusableAccessCode = {
      enabled: true,
      codeHash: hashToken(rawCode),
      codePrefix: rawCode.slice(0, 4),
      updatedAt: new Date(),
      updatedBy: actorUser?._id || null,
    };
  } else {
    settings.sandboxTesting.reusableAccessCode = {
      ...current,
      enabled: true,
      updatedAt: new Date(),
      updatedBy: actorUser?._id || null,
    };
  }

  await settings.save();

  await PlatformAuditLog.create({
    actorUserId: actorUser?._id || null,
    actorRole: actorUser?.role || 'PLATFORM_OWNER',
    action: rotate ? 'SANDBOX_REUSABLE_CODE_ROTATED' : 'SANDBOX_REUSABLE_CODE_UPDATED',
    targetEntity: 'PlatformSettings',
    targetId: String(settings._id),
    newState: { enabled: true, rotated: Boolean(rotate || generatedCode) },
  }).catch(() => {});

  return {
    generatedCode,
    summary: await getPaymentConfigurationSummary(),
  };
}

module.exports = {
  evaluateSandboxAuthorization,
  getPaymentConfigurationSummary,
  setReusableAccessCode,
};
