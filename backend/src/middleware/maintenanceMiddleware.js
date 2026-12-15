const jwt = require('jsonwebtoken');
const { getMaintenanceState } = require('../services/maintenanceService');
const { isPlatformRole } = require('../utils/platformPermissions');

const EXEMPT_EXACT_PATHS = new Set([
  '/',
  '/api/health',
  '/api/health/ready',
  '/api/maintenance/status',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/me',
  '/api/auth/forgot-password',
]);

const EXEMPT_PREFIXES = [
  '/api/platform',
  '/api/billing/platform',
  '/api/billing/webhook',
  '/api/whatsapp/webhook',
  '/api/webhooks/communications',
  '/iclock',
  '/api/bridge',
  '/api/auth/mfa',
  '/api/auth/reset-password',
  '/uploads',
];

function isExemptPath(originalUrl = '') {
  const pathOnly = String(originalUrl || '').split('?')[0];
  if (EXEMPT_EXACT_PATHS.has(pathOnly)) return true;
  return EXEMPT_PREFIXES.some((prefix) => pathOnly === prefix || pathOnly.startsWith(`${prefix}/`));
}

function hasPlatformBearerToken(req) {
  try {
    const authHeader = req.headers?.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return false;
    const token = authHeader.slice(7).trim();
    const secret = process.env.JWT_SECRET;
    if (!token || !secret) return false;
    const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
    return Boolean(decoded && isPlatformRole(decoded.role));
  } catch {
    return false;
  }
}

async function maintenanceMiddleware(req, res, next) {
  try {
    if (req.method === 'OPTIONS') return next();
    if (isExemptPath(req.originalUrl)) return next();

    const state = await getMaintenanceState();
    if (!state.active) return next();

    if (hasPlatformBearerToken(req)) {
      return next();
    }

    if (state.retryAfterSeconds) {
      res.setHeader('Retry-After', String(state.retryAfterSeconds));
    }

    return res.status(503).json({
      success: false,
      code: 'MAINTENANCE_MODE',
      message: state.message || 'GymOS is temporarily undergoing scheduled maintenance.',
      maintenance: {
        active: true,
        status: state.status,
        message: state.message,
        scheduledStart: state.scheduledStart,
        scheduledEnd: state.scheduledEnd,
        retryAfterSeconds: state.retryAfterSeconds,
      },
    });
  } catch {
    return next();
  }
}

module.exports = {
  maintenanceMiddleware,
  isExemptPath,
};
