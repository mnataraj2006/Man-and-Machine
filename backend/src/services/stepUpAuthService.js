const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { verifyTotpCode, decryptMfaSecret, hashRecoveryCode } = require('../utils/totpMfa');
const { recordDurablePlatformAudit } = require('./durablePlatformAuditService');
const incidentAlertService = require('./incidentAlertService');

const STEP_UP_TTL_MS = 5 * 60 * 1000; // Maximum 5-minute lifetime
const MAX_STEP_UP_FAILURES = 5;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

/**
 * Centralized Platform Owner Action Risk Registry.
 * Single source of truth for step-up auth, confirmation, and audit requirements.
 */
const ACTION_RISK_REGISTRY = {
  // High Risk — Require RBAC + Step-Up Auth + Confirmation + Durable Audit
  TENANT_STATUS_CHANGE: {
    label: 'Change Gym Status (Suspend / Reactivate)',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  TENANT_RESTORE: {
    label: 'Restore Archived Gym',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  PLATFORM_USER_PRIVILEGE_CHANGE: {
    label: 'Create or Modify Platform Staff Account',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  PLATFORM_USER_MFA_RESET: {
    label: 'Reset Staff Multi-Factor Authentication',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: true,
    durableAudit: true,
    reversible: false,
  },
  SESSION_REVOKE: {
    label: 'Revoke User Sessions',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: false,
  },
  BRIDGE_CREDENTIAL_REVOKE: {
    label: 'Revoke GymOS Connect Bridge Credentials',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: false,
  },
  DEVICE_DISABLE: {
    label: 'Disable Biometric Device',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  FEATURE_STATUS_CHANGE: {
    label: 'Enable or Disable Global Feature',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  TENANT_FEATURE_OVERRIDE: {
    label: 'Modify Tenant Feature Override',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: false,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  REFUND_RECONCILE: {
    label: 'Reconcile Pending SaaS Refund',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: false,
  },
  WEBHOOK_REPLAY: {
    label: 'Replay Failed Payment Webhook',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: false,
  },
  PLAN_STATUS_CHANGE: {
    label: 'Archive or Delete SaaS Plan',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: true,
    durableAudit: true,
    reversible: true,
  },
  PAYMENT_REFUND: {
    label: 'Execute SaaS Payment Refund',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: true,
    durableAudit: true,
    reversible: false,
  },
  SUBSCRIPTION_MODIFY: {
    label: 'Modify Subscription (Assign / Extend / Suspend)',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  // Critical Risk — Require RBAC + Recent MFA Step-Up + Typed Confirm + Durable Audit
  RETENTION_EXECUTE: {
    label: 'Execute Data Retention Cleanup',
    risk: 'CRITICAL',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: true,
    durableAudit: true,
    reversible: false,
  },
  BACKUP_RESTORE_VERIFY: {
    label: 'Run Backup Restore Verification',
    risk: 'CRITICAL',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  PLATFORM_SETTINGS_UPDATE: {
    label: 'Modify Global Platform Security / Settings',
    risk: 'CRITICAL',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  LEGACY_INVOICE_MAINTENANCE: {
    label: 'Run Legacy Invoice Maintenance Sync',
    risk: 'CRITICAL',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: true,
    durableAudit: true,
    reversible: false,
  },
  // Phase 2 — Business & Customer Control
  OWNERSHIP_TRANSFER_INITIATE: {
    label: 'Initiate Gym Ownership Transfer',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  OWNERSHIP_TRANSFER_EXECUTE: {
    label: 'Execute Gym Ownership Transfer',
    risk: 'CRITICAL',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: true,
    durableAudit: true,
    reversible: false,
  },
  OFFBOARDING_INITIATE: {
    label: 'Initiate Customer Offboarding',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  OFFBOARDING_EXECUTE: {
    label: 'Execute Customer Archive / Offboarding Stage',
    risk: 'CRITICAL',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: true,
    durableAudit: true,
    reversible: true,
  },
  TENANT_DATA_EXPORT: {
    label: 'Generate Authorized Tenant Data Export',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: false,
  },
  COUPON_HIGH_IMPACT_CHANGE: {
    label: 'Create or Modify SaaS Coupon',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: false,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  FEATURE_CONFIG_ROLLBACK: {
    label: 'Rollback Feature Configuration Version',
    risk: 'CRITICAL',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: true,
    durableAudit: true,
    reversible: true,
  },
  DUNNING_POLICY_UPDATE: {
    label: 'Update Failed-Payment Follow-Up Policy',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: false,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  // Phase 3 — Infrastructure & Background Operations Control
  QUEUE_PAUSE_RESUME: {
    label: 'Pause or Resume Background Queue',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  FAILED_JOB_RETRY: {
    label: 'Retry Eligible Failed Background Job',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: false,
  },
  SCHEDULED_TASK_RUN: {
    label: 'Execute Scheduled Maintenance Task',
    risk: 'HIGH',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: false,
    requireTypedConfirm: false,
    durableAudit: true,
    reversible: true,
  },
  INVOICE_MAINTENANCE_EXECUTE: {
    label: 'Execute Dry-Run Approved Invoice Maintenance',
    risk: 'CRITICAL',
    requireStepUp: true,
    requireMfaWhenEnabled: true,
    requireReason: true,
    requireTypedConfirm: true,
    durableAudit: true,
    reversible: false,
  },
};

// In-memory hashed token store (never stores raw tokens; single-use replay protection)
const tokenStore = new Map();
const failureCounts = new Map();

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || ''), 'utf8').digest('hex');
}

function pruneExpiredTokens() {
  const now = Date.now();
  for (const [key, entry] of tokenStore.entries()) {
    if (entry.expiresAt <= now || entry.used) {
      tokenStore.delete(key);
    }
  }
}

function recordFailureAndMaybeAlert(userId, action) {
  const now = Date.now();
  const key = String(userId);
  const existing = failureCounts.get(key);
  if (!existing || now - existing.firstAt > FAILURE_WINDOW_MS) {
    failureCounts.set(key, { count: 1, firstAt: now });
    return;
  }
  existing.count += 1;
  if (existing.count >= MAX_STEP_UP_FAILURES) {
    incidentAlertService
      .triggerDeduplicatedAlert({
        code: 'STEP_UP_VERIFICATION_FAILED',
        severity: 'HIGH',
        service: 'platform-auth',
        title: 'Repeated step-up authentication failures',
        message: `Operator ${key} failed step-up verification ${existing.count} times in 15m (action: ${action}).`,
      })
      .catch(() => {});
  }
}

/**
 * Verify operator identity (TOTP MFA, recovery code, or password when MFA is not enrolled)
 * and issue a single-use, 5-minute scoped step-up token.
 */
async function issueStepUpToken({ userId, sessionId = '', action, targetId = '', mfaCode = '', recoveryCode = '', password = '', req = null }) {
  const meta = ACTION_RISK_REGISTRY[action];
  if (!meta) {
    const err = new Error(`Unsupported step-up action scope: ${action}`);
    err.statusCode = 400;
    err.code = 'INVALID_STEP_UP_ACTION';
    throw err;
  }

  const user = await User.findById(userId).select('+password +mfa.secretEncrypted +mfa.recoveryCodeHashes role name status tokenVersion mfa.enabled');
  if (!user || user.status !== 'ACTIVE') {
    const err = new Error('Operator account is not active.');
    err.statusCode = 403;
    throw err;
  }

  let verified = false;
  let method = '';

  if (user.mfa?.enabled) {
    if (mfaCode && user.mfa.secretEncrypted) {
      const secret = decryptMfaSecret(user.mfa.secretEncrypted);
      if (verifyTotpCode(secret, String(mfaCode).trim())) {
        verified = true;
        method = 'TOTP';
      }
    } else if (recoveryCode && Array.isArray(user.mfa.recoveryCodeHashes)) {
      const rHash = hashRecoveryCode(recoveryCode);
      const idx = user.mfa.recoveryCodeHashes.indexOf(rHash);
      if (idx !== -1) {
        user.mfa.recoveryCodeHashes.splice(idx, 1);
        await user.save();
        verified = true;
        method = 'RECOVERY_CODE';
      }
    }
  } else if (meta.risk === 'CRITICAL' && process.env.NODE_ENV === 'production') {
    const err = new Error('MFA enrollment is required to authorize CRITICAL operations in production.');
    err.statusCode = 403;
    err.code = 'MFA_REQUIRED_FOR_CRITICAL';
    throw err;
  } else if (password) {
    const match = await bcrypt.compare(String(password), user.password || '');
    if (match) {
      verified = true;
      method = 'PASSWORD';
    }
  }

  if (!verified) {
    recordFailureAndMaybeAlert(user._id, action);
    await recordDurablePlatformAudit(
      {
        actorUserId: user._id,
        actorName: user.name,
        actorRole: user.role,
        action: 'STEP_UP_AUTH_FAILED',
        targetEntity: 'PlatformSecurity',
        targetId: String(targetId || ''),
        reason: `Failed verification for ${action}`,
        outcome: 'FAILED',
        severity: 'SENSITIVE',
        stepUpVerified: false,
        req,
      },
      { failOnError: false }
    );
    const err = new Error(
      user.mfa?.enabled
        ? 'Invalid authenticator code or recovery code.'
        : 'Invalid password verification.'
    );
    err.statusCode = 401;
    err.code = 'STEP_UP_VERIFICATION_FAILED';
    throw err;
  }

  failureCounts.delete(String(user._id));
  pruneExpiredTokens();

  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = Date.now() + STEP_UP_TTL_MS;

  tokenStore.set(tokenHash, {
    userId: String(user._id),
    tokenVersion: Number(user.tokenVersion ?? 0),
    sessionId: String(sessionId || ''),
    action,
    targetId: String(targetId || ''),
    method,
    expiresAt,
    used: false,
  });

  await recordDurablePlatformAudit(
    {
      actorUserId: user._id,
      actorName: user.name,
      actorRole: user.role,
      action: 'STEP_UP_AUTH_ISSUED',
      targetEntity: 'PlatformSecurity',
      targetId: String(targetId || ''),
      reason: `Issued ${method} step-up authorization for ${action}`,
      outcome: 'SUCCESS',
      severity: meta.risk === 'CRITICAL' ? 'CRITICAL' : 'SENSITIVE',
      stepUpVerified: true,
      metadata: { action, method, expiresAt: new Date(expiresAt).toISOString() },
      req,
    },
    { failOnError: false }
  );

  return {
    stepUpToken: rawToken,
    action,
    targetId: String(targetId || ''),
    method,
    expiresAt: new Date(expiresAt).toISOString(),
    ttlSeconds: Math.floor(STEP_UP_TTL_MS / 1000),
  };
}

/**
 * Atomically consume and validate a step-up token for a specific action & target.
 */
function consumeStepUpToken({ rawToken, userId, tokenVersion = 0, sessionId = '', action, targetId = '' }) {
  if (!rawToken) return { ok: false, reason: 'MISSING' };
  const tokenHash = hashToken(rawToken);
  const entry = tokenStore.get(tokenHash);
  if (!entry) return { ok: false, reason: 'INVALID' };
  if (entry.used) return { ok: false, reason: 'REPLAYED' };
  if (entry.expiresAt <= Date.now()) {
    tokenStore.delete(tokenHash);
    return { ok: false, reason: 'EXPIRED' };
  }
  if (entry.userId !== String(userId)) return { ok: false, reason: 'USER_MISMATCH' };
  if (entry.tokenVersion !== Number(tokenVersion ?? 0)) return { ok: false, reason: 'SESSION_REVOKED' };
  if (entry.sessionId && sessionId && entry.sessionId !== String(sessionId)) {
    return { ok: false, reason: 'SESSION_MISMATCH' };
  }
  if (entry.action !== action) return { ok: false, reason: 'ACTION_MISMATCH' };
  if (entry.targetId && entry.targetId !== String(targetId || '')) {
    return { ok: false, reason: 'TARGET_MISMATCH' };
  }

  // Atomic single-use mark & immediate removal (prevents concurrent replay)
  entry.used = true;
  tokenStore.delete(tokenHash);
  return { ok: true, method: entry.method };
}

/**
 * Express middleware enforcing step-up authentication AFTER RBAC checks.
 */
function requireStepUp(action, { getTargetId = null } = {}) {
  return (req, res, next) => {
    const meta = ACTION_RISK_REGISTRY[action];
    if (!meta) {
      return res.status(403).json({
        success: false,
        code: 'STEP_UP_ACTION_INVALID',
        message: 'Security verification policy for this action is not recognized. Access denied.',
      });
    }
    if (!meta.requireStepUp) return next();

    const rawToken = req.headers['x-step-up-token'] || '';
    const targetId = getTargetId ? String(getTargetId(req) || '') : String(req.params?.tenantId || req.params?.id || req.params?.key || req.params?.backupId || '');
    const sessionId = String(req.user?.sessionId || req.headers['x-session-id'] || '');

    const check = consumeStepUpToken({
      rawToken,
      userId: req.user?._id,
      tokenVersion: req.user?.tokenVersion ?? 0,
      sessionId,
      action,
      targetId,
    });

    if (!check.ok) {
      return res.status(403).json({
        success: false,
        code: 'STEP_UP_REQUIRED',
        stepUp: {
          action,
          label: meta.label,
          risk: meta.risk,
          targetId,
          requireMfa: Boolean(req.user?.mfa?.enabled),
          requireReason: Boolean(meta.requireReason),
          requireTypedConfirm: Boolean(meta.requireTypedConfirm),
          reversible: Boolean(meta.reversible),
          reason: check.reason,
        },
        message: `Additional identity verification is required to perform: ${meta.label}.`,
      });
    }

    req.stepUpVerified = true;
    req.stepUpMethod = check.method;
    req.stepUpAction = action;
    return next();
  };
}

module.exports = {
  STEP_UP_TTL_MS,
  ACTION_RISK_REGISTRY,
  issueStepUpToken,
  consumeStepUpToken,
  requireStepUp,
};
