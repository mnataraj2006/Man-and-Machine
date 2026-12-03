const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { isPlatformRole } = require('../utils/platformPermissions');

/**
 * Middleware to protect private endpoints.
 * Validates Bearer token in Authorization header, account status, and session tokenVersion.
 */
const protect = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer ')
  ) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Not authorized, no token provided',
    });
  }

  try {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new Error('JWT_SECRET is missing');
    }

    const decoded = jwt.verify(token, secret);
    const user = await User.findById(decoded.id)
      .select('-password')
      .populate('branchId', 'name city address phone tenantId')
      .populate('tenantId', 'name slug logoUrl faviconUrl branding config.timezone config.currency config.currencySymbol config.dateFormat config.timeFormat config.language documentBranding status');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized, user not found',
      });
    }

    // Revoke access immediately if tokenVersion was incremented (reset / suspension / deactivation)
    const decodedVer = typeof decoded.tokenVersion === 'number' ? decoded.tokenVersion : 0;
    const userVer = typeof user.tokenVersion === 'number' ? user.tokenVersion : 0;
    if (decodedVer !== userVer) {
      return res.status(401).json({
        success: false,
        message: 'Session has been invalidated. Please log in again.',
      });
    }

    const resolvedTenantId = user.tenantId?._id || user.tenantId || user.branchId?.tenantId || null;
    if (decoded.tenantId && resolvedTenantId && String(decoded.tenantId) !== String(resolvedTenantId)) {
      return res.status(401).json({
        success: false,
        message: 'Tenant context mismatch. Please log in again.',
      });
    }
    if (decoded.tenantId && !resolvedTenantId && !isPlatformRole(user.role)) {
      return res.status(401).json({
        success: false,
        message: 'Tenant context mismatch. Please log in again.',
      });
    }

    if (user.tenantId && typeof user.tenantId === 'object' && ['SUSPENDED', 'INACTIVE'].includes(user.tenantId.status)) {
      const reqUrl = String(req.originalUrl || '');
      const isBillingOrMe =
        user.role === 'ADMIN' &&
        (reqUrl.startsWith('/api/billing') || reqUrl.startsWith('/api/auth/me'));
      if (!isBillingOrMe) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_SUSPENDED',
          message: 'Gym account is suspended or inactive. Please settle SaaS billing or contact platform support.',
        });
      }
    }

    if (user.status === 'PENDING_ACTIVATION' || user.status === 'PENDING') {
      return res.status(403).json({
        success: false,
        message: 'Account activation is pending. Please set your password via your invitation link.',
      });
    }

    if (user.status === 'SUSPENDED' || user.status === 'INACTIVE') {
      return res.status(403).json({
        success: false,
        message: 'Account is deactivated or suspended. Please contact management.',
      });
    }

    req.user = user;
    req.tenantId = resolvedTenantId;
    req.tenant = user.tenantId && typeof user.tenantId === 'object' ? user.tenantId : null;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Not authorized, invalid or expired token',
    });
  }
};

/**
 * Role-based authorization middleware.
 * Usage: authorize('ADMIN'), authorize('TRAINER', 'ADMIN'), authorize('CLIENT')
 */
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. Role '${req.user ? req.user.role : 'GUEST'}' is not permitted to access this area.`,
      });
    }
    next();
  };
};

module.exports = { protect, authorize };
