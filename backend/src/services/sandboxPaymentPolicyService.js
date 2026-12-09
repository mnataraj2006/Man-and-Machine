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

const getEnvAllowedEmails = () =>
  String(process.env.SANDBOX_ALLOWED_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

const isAuthorizationRequired = () => {
  if (process.env.NODE_ENV === 'production') return true;
  if (String(process.env.REQUIRE_SANDBOX_AUTHORIZATION || '').trim().toLowerCase() === 'true') {
    return true;
  }
  return false;
};

async function evaluateSandboxAuthorization({
  email = '',
  gymEmail = '',
  sandboxAccessKey = '',
  actorUser = null,
  consumeToken = false,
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

  const now = new Date();
  const cleanEmails = [email, gymEmail]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);

  // 1. Env tester allowlist
  const envEmails = getEnvAllowedEmails();
  if (cleanEmails.some((e) => envEmails.includes(e))) {
    return {
      sandboxTestingEnabled: true,
      authorized: true,
      method: 'ENV_ALLOWLIST',
      reason: '',
    };
  }

  // 2. Env test access key
  const envAccessKey = String(process.env.SANDBOX_TEST_ACCESS_KEY || '').trim();
  if (envAccessKey && sandboxAccessKey && timingSafeEqualStr(sandboxAccessKey, envAccessKey)) {
    return {
      sandboxTestingEnabled: true,
      authorized: true,
      method: 'ENV_ACCESS_KEY',
      reason: '',
    };
  }

  // 3. Platform Owner-configured reusable sandbox access code
  const settings = await PlatformSettings.getSettings();
  const reusable = settings?.sandboxTesting?.reusableAccessCode;
  if (reusable?.enabled && reusable?.codeHash && sandboxAccessKey) {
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

  // 4. Platform Owner-configured allowlist & expiring invite tokens (optional)
  const authorizedEmails = settings?.sandboxTesting?.authorizedEmails || [];
  const matchedEmailEntry = authorizedEmails.find(
    (entry) =>
      cleanEmails.includes(String(entry.email || '').toLowerCase()) &&
      (!entry.expiresAt || new Date(entry.expiresAt) > now)
  );
  if (matchedEmailEntry) {
    return {
      sandboxTestingEnabled: true,
      authorized: true,
      method: 'PLATFORM_ALLOWLIST',
      reason: '',
    };
  }

  if (sandboxAccessKey) {
    const incomingHash = hashToken(sandboxAccessKey);
    const inviteTokens = settings?.sandboxTesting?.inviteTokens || [];
    const matchedToken = inviteTokens.find(
      (t) =>
        t.tokenHash === incomingHash &&
        new Date(t.expiresAt) > now &&
        (t.maxUses <= 0 || t.usedCount < t.maxUses)
    );
    if (matchedToken) {
      if (consumeToken) {
        await PlatformSettings.updateOne(
          { key: 'PLATFORM_SETTINGS', 'sandboxTesting.inviteTokens._id': matchedToken._id },
          { $inc: { 'sandboxTesting.inviteTokens.$.usedCount': 1 } }
        );
      }
      return {
        sandboxTestingEnabled: true,
        authorized: true,
        method: 'INVITE_TOKEN',
        reason: '',
      };
    }
  }

  // In non-production dev/test environments, allow sandbox unless explicit authorization rules are configured
  const hasExplicitRules =
    envEmails.length > 0 ||
    Boolean(envAccessKey) ||
    Boolean(reusable?.enabled && reusable?.codeHash) ||
    authorizedEmails.length > 0 ||
    (settings?.sandboxTesting?.inviteTokens || []).length > 0;

  if (!isAuthorizationRequired() && !hasExplicitRules) {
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
    reason: 'Sandbox payment completion is restricted to authorized test registrations.',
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

  const now = new Date();
  const authorizedEmails = (settings?.sandboxTesting?.authorizedEmails || []).map((e) => ({
    _id: e._id,
    email: e.email,
    note: e.note || '',
    expiresAt: e.expiresAt || null,
    addedAt: e.addedAt || null,
    expired: Boolean(e.expiresAt && new Date(e.expiresAt) <= now),
  }));

  const inviteTokens = (settings?.sandboxTesting?.inviteTokens || []).map((t) => ({
    _id: t._id,
    label: t.label,
    tokenPrefix: t.tokenPrefix || '',
    expiresAt: t.expiresAt,
    maxUses: t.maxUses,
    usedCount: t.usedCount,
    createdAt: t.createdAt,
    expired: new Date(t.expiresAt) <= now,
  }));

  return {
    paymentMode: mode === 'live' ? 'LIVE' : 'SANDBOX',
    provider,
    gatewayConfigured,
    sandboxTestingEnabled,
    nodeEnv: process.env.NODE_ENV || 'development',
    requireAuthorization: isAuthorizationRequired(),
    envAllowedEmails: getEnvAllowedEmails(),
    hasEnvAccessKey: Boolean(String(process.env.SANDBOX_TEST_ACCESS_KEY || '').trim()),
    reusableAccessCode: {
      enabled: Boolean(settings?.sandboxTesting?.reusableAccessCode?.enabled),
      configured: Boolean(settings?.sandboxTesting?.reusableAccessCode?.codeHash),
      codePrefix: settings?.sandboxTesting?.reusableAccessCode?.codePrefix || '',
      updatedAt: settings?.sandboxTesting?.reusableAccessCode?.updatedAt || null,
    },
    authorizedEmails,
    inviteTokens,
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
      actorEmail: actorUser?.email || '',
      action: 'SANDBOX_REUSABLE_CODE_DISABLED',
      targetType: 'PLATFORM_SETTINGS',
      details: {},
    }).catch(() => {});

    return { generatedCode: null, summary: await getPaymentConfigurationSummary() };
  }

  let rawCode = String(accessCode || '').trim();
  let generatedCode = null;
  if (rotate || !rawCode) {
    if (!current.codeHash || rotate) {
      rawCode = `GYMOS-SBX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      generatedCode = rawCode;
    }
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
    actorEmail: actorUser?.email || '',
    action: rotate ? 'SANDBOX_REUSABLE_CODE_ROTATED' : 'SANDBOX_REUSABLE_CODE_UPDATED',
    targetType: 'PLATFORM_SETTINGS',
    details: { enabled: true, rotated: Boolean(rotate || generatedCode) },
  }).catch(() => {});

  return {
    generatedCode,
    summary: await getPaymentConfigurationSummary(),
  };
}

async function addAuthorizedTesterEmail({ email, note = '', expiresAt = null, actorUser }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    const err = new Error('Please provide a valid tester email address.');
    err.statusCode = 400;
    throw err;
  }

  const settings = await PlatformSettings.getSettings();
  const existing = (settings.sandboxTesting?.authorizedEmails || []).filter(
    (e) => e.email !== cleanEmail
  );
  existing.push({
    email: cleanEmail,
    note: String(note || '').trim(),
    expiresAt: expiresAt ? new Date(expiresAt) : null,
    addedAt: new Date(),
    addedBy: actorUser?._id || null,
  });

  settings.sandboxTesting = settings.sandboxTesting || {};
  settings.sandboxTesting.authorizedEmails = existing;
  await settings.save();

  await PlatformAuditLog.create({
    actorUserId: actorUser?._id || null,
    actorEmail: actorUser?.email || '',
    action: 'SANDBOX_TESTER_AUTHORIZED',
    targetType: 'PLATFORM_SETTINGS',
    details: { email: cleanEmail, expiresAt },
  }).catch(() => {});

  return getPaymentConfigurationSummary();
}

async function removeAuthorizedTesterEmail({ email, actorUser }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const settings = await PlatformSettings.getSettings();
  settings.sandboxTesting = settings.sandboxTesting || {};
  settings.sandboxTesting.authorizedEmails = (settings.sandboxTesting.authorizedEmails || []).filter(
    (e) => e.email !== cleanEmail
  );
  await settings.save();

  await PlatformAuditLog.create({
    actorUserId: actorUser?._id || null,
    actorEmail: actorUser?.email || '',
    action: 'SANDBOX_TESTER_REMOVED',
    targetType: 'PLATFORM_SETTINGS',
    details: { email: cleanEmail },
  }).catch(() => {});

  return getPaymentConfigurationSummary();
}

async function createSandboxInviteToken({ label = 'Sandbox Test Invite', expiresInHours = 24, maxUses = 25, actorUser }) {
  const rawToken = `sbx_${crypto.randomBytes(12).toString('hex')}`;
  const hours = Math.min(720, Math.max(1, Number(expiresInHours) || 24));
  const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);

  const settings = await PlatformSettings.getSettings();
  settings.sandboxTesting = settings.sandboxTesting || {};
  settings.sandboxTesting.inviteTokens = settings.sandboxTesting.inviteTokens || [];
  settings.sandboxTesting.inviteTokens.push({
    label: String(label || 'Sandbox Test Invite').trim(),
    tokenHash: hashToken(rawToken),
    tokenPrefix: rawToken.slice(0, 10),
    expiresAt,
    maxUses: Math.max(1, Number(maxUses) || 25),
    usedCount: 0,
    createdAt: new Date(),
    createdBy: actorUser?._id || null,
  });
  await settings.save();

  await PlatformAuditLog.create({
    actorUserId: actorUser?._id || null,
    actorEmail: actorUser?.email || '',
    action: 'SANDBOX_INVITE_TOKEN_CREATED',
    targetType: 'PLATFORM_SETTINGS',
    details: { label, tokenPrefix: rawToken.slice(0, 10), expiresAt },
  }).catch(() => {});

  return {
    token: rawToken,
    summary: await getPaymentConfigurationSummary(),
  };
}

async function revokeSandboxInviteToken({ tokenId, actorUser }) {
  const settings = await PlatformSettings.getSettings();
  settings.sandboxTesting = settings.sandboxTesting || {};
  settings.sandboxTesting.inviteTokens = (settings.sandboxTesting.inviteTokens || []).filter(
    (t) => String(t._id) !== String(tokenId)
  );
  await settings.save();

  await PlatformAuditLog.create({
    actorUserId: actorUser?._id || null,
    actorEmail: actorUser?.email || '',
    action: 'SANDBOX_INVITE_TOKEN_REVOKED',
    targetType: 'PLATFORM_SETTINGS',
    details: { tokenId },
  }).catch(() => {});

  return getPaymentConfigurationSummary();
}

module.exports = {
  evaluateSandboxAuthorization,
  getPaymentConfigurationSummary,
  setReusableAccessCode,
  addAuthorizedTesterEmail,
  removeAuthorizedTesterEmail,
  createSandboxInviteToken,
  revokeSandboxInviteToken,
};
