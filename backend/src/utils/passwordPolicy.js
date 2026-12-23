const { getCachedPlatformSettings } = require('../services/platformConfigCache');

const BASELINE_MIN_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 64;

function getEffectiveSecurityPolicy(settingsDoc) {
  const sp = settingsDoc?.securityPolicy || {};
  return {
    minPasswordLength: Math.max(BASELINE_MIN_LENGTH, Math.min(MAX_PASSWORD_LENGTH, Number(sp.minPasswordLength) || BASELINE_MIN_LENGTH)),
    requireUppercase: sp.requireUppercase !== false,
    requireNumber: sp.requireNumber !== false,
    requireSpecialChar: Boolean(sp.requireSpecialChar),
    maxLoginAttempts: Math.max(3, Math.min(20, Number(sp.maxLoginAttempts) || 5)),
    lockoutDurationMinutes: Math.max(5, Math.min(1440, Number(sp.lockoutDurationMinutes) || 15)),
    requirePlatformMfa: Boolean(sp.requirePlatformMfa),
    sessionExpirationMinutes: Math.max(60, Math.min(10080, Number(sp.sessionExpirationMinutes) || 1440)),
    sessionInactivityMinutes: Math.max(0, Math.min(1440, Number(sp.sessionInactivityMinutes) || 0)),
    allowSupportAccess: sp.allowSupportAccess !== false,
    maxSupportSessionMinutes: Math.max(15, Math.min(120, Number(sp.maxSupportSessionMinutes) || 60)),
  };
}

async function getCurrentSecurityPolicy() {
  const settings = await getCachedPlatformSettings().catch(() => null);
  return getEffectiveSecurityPolicy(settings);
}

/**
 * Strict variant for authorization & MFA enforcement.
 * Throws instead of silently returning permissive defaults when policy storage is unavailable.
 */
async function getCurrentSecurityPolicyStrict() {
  const settings = await getCachedPlatformSettings();
  return getEffectiveSecurityPolicy(settings);
}

function validatePasswordAgainstPolicy(password, policy) {
  const pw = String(password || '');
  const p = policy || getEffectiveSecurityPolicy(null);
  const errors = [];

  if (pw.length < p.minPasswordLength) {
    errors.push(`Password must be at least ${p.minPasswordLength} characters long.`);
  }
  if (pw.length > MAX_PASSWORD_LENGTH) {
    errors.push(`Password cannot exceed ${MAX_PASSWORD_LENGTH} characters.`);
  }
  if (p.requireUppercase && !/[A-Z]/.test(pw)) {
    errors.push('Password must include at least one uppercase letter.');
  }
  if (p.requireNumber && !/[0-9]/.test(pw)) {
    errors.push('Password must include at least one number.');
  }
  if (p.requireSpecialChar && !/[^A-Za-z0-9]/.test(pw)) {
    errors.push('Password must include at least one special character.');
  }
  // Baseline letter check even if requireUppercase is disabled
  if (!/[a-zA-Z]/.test(pw)) {
    errors.push('Password must include at least one letter.');
  }

  return {
    valid: errors.length === 0,
    errors,
    message: errors[0] || '',
    policy: p,
  };
}

async function assertPasswordMatchesPolicy(password) {
  const policy = await getCurrentSecurityPolicy();
  const result = validatePasswordAgainstPolicy(password, policy);
  if (!result.valid) {
    const err = new Error(result.message);
    err.statusCode = 400;
    err.code = 'PASSWORD_POLICY_VIOLATION';
    throw err;
  }
  return policy;
}

module.exports = {
  BASELINE_MIN_LENGTH,
  MAX_PASSWORD_LENGTH,
  getEffectiveSecurityPolicy,
  getCurrentSecurityPolicy,
  getCurrentSecurityPolicyStrict,
  validatePasswordAgainstPolicy,
  assertPasswordMatchesPolicy,
};
