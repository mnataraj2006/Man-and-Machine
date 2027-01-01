const pkg = require('../../package.json');

const VALID_ENVIRONMENTS = ['development', 'test', 'staging', 'production'];
const STARTED_AT = new Date().toISOString();

function getEnvironmentName() {
  return String(process.env.APP_ENV || process.env.NODE_ENV || 'development').trim().toLowerCase();
}

function getReleaseMetadata() {
  return {
    name: pkg.name || 'man-and-machine-backend',
    version: pkg.version || '1.0.0',
    environment: getEnvironmentName(),
    gitCommit:
      process.env.RENDER_GIT_COMMIT ||
      process.env.VERCEL_GIT_COMMIT_SHA ||
      process.env.GIT_COMMIT ||
      'local',
    startedAt: STARTED_AT,
    nodeVersion: process.version,
  };
}

/**
 * Validates mandatory environment configuration on startup.
 * Fails safely in production/staging if secrets or database URIs are missing or insecure.
 */
function validateEnvironment(env = process.env) {
  const nodeEnv = String(env.NODE_ENV || 'development').trim().toLowerCase();
  const appEnv = String(env.APP_ENV || nodeEnv).trim().toLowerCase();
  const errors = [];
  const warnings = [];

  if (!VALID_ENVIRONMENTS.includes(appEnv)) {
    warnings.push(`Unrecognized APP_ENV "${appEnv}". Expected one of: ${VALID_ENVIRONMENTS.join(', ')}.`);
  }

  const isStrict = nodeEnv === 'production' || appEnv === 'production' || appEnv === 'staging';

  const jwtSecret = String(env.JWT_SECRET || '').trim();
  if (isStrict) {
    if (!jwtSecret || jwtSecret.length < 32 || /change|default|placeholder|secret123/i.test(jwtSecret)) {
      errors.push('JWT_SECRET must be at least 32 characters and non-default in production/staging.');
    }
    const mongoUri = String(env.MONGODB_URI || '').trim();
    if (!mongoUri || mongoUri.includes('PASTE_THE_MONGODB_ATLAS_CONNECTION_STRING_HERE')) {
      errors.push('MONGODB_URI is required in production/staging.');
    } else if (nodeEnv === 'production' && (mongoUri.includes('127.0.0.1') || mongoUri.includes('localhost'))) {
      errors.push('Production MONGODB_URI must not point to localhost.');
    }
    if (!String(env.CLIENT_URL || env.FRONTEND_URL || '').trim()) {
      warnings.push('CLIENT_URL / FRONTEND_URL is not set; CORS will rely on *.vercel.app fallback.');
    }
    const billingMode = String(env.PAYMENT_MODE || env.SAAS_BILLING_MODE || '').trim().toLowerCase();
    if (billingMode === 'live') {
      if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET || !env.RAZORPAY_WEBHOOK_SECRET) {
        errors.push('Live PAYMENT_MODE/SAAS_BILLING_MODE requires RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET.');
      }
    }
  }

  return {
    ok: errors.length === 0,
    environment: appEnv,
    errors,
    warnings,
  };
}

module.exports = {
  VALID_ENVIRONMENTS,
  getEnvironmentName,
  getReleaseMetadata,
  validateEnvironment,
};
