const jwt = require('jsonwebtoken');
const User = require('../models/User');
const RevokedToken = require('../models/RevokedToken');
const { isPlatformRole } = require('../utils/platformPermissions');
const { runWithTenantRequestContext } = require('../utils/tenantContext');
const { logSecurityEvent } = require('../utils/securityAudit');

/**
 * Middleware to protect private endpoints.
 * Validates Bearer JWT (HS256), session revocation (jti & tokenVersion), account status,
 * and binds fail-closed AsyncLocalStorage tenant/platform execution context.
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

    const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });

    if (decoded.jti) {
      const revoked = await RevokedToken.exists({ jti: decoded.jti });
      if (revoked) {
        return res.status(401).json({
          success: false,
          message: 'Session has been logged out or revoked. Please log in again.',
        });
      }
    }

    const user = await User.findById(decoded.id)
      .select('-password -activationTokenHash -passwordResetTokenHash -passwordResetTokenExpiresAt')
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

    const isPlatform = isPlatformRole(user.role);
    const resolvedTenantId = user.tenantId?._id || user.tenantId || user.branchId?.tenantId || null;

    if (decoded.tenantId && resolvedTenantId && String(decoded.tenantId) !== String(resolvedTenantId)) {
      logSecurityEvent({
        action: 'TENANT_CONTEXT_MISMATCH',
        actorUserId: user._id,
        actorRole: user.role,
        tenantId: resolvedTenantId,
        outcome: 'DENIED',
        reason: 'JWT tenantId claim mismatched user tenantId',
        req,
      });
      return res.status(401).json({
        success: false,
        message: 'Tenant context mismatch. Please log in again.',
      });
    }
    if (decoded.tenantId && !resolvedTenantId && !isPlatform) {
      return res.status(401).json({
        success: false,
        message: 'Tenant context mismatch. Please log in again.',
      });
    }
    if (!isPlatform && !resolvedTenantId) {
      logSecurityEvent({
        action: 'MISSING_TENANT_CONTEXT',
        actorUserId: user._id,
        actorRole: user.role,
        outcome: 'DENIED',
        reason: 'Non-platform user lacks tenantId assignment',
        req,
      });
      return res.status(403).json({
        success: false,
        code: 'MISSING_TENANT_CONTEXT',
        message: 'Forbidden: Gym tenant ownership is not configured for this account.',
      });
    }

    if (user.tenantId && typeof user.tenantId === 'object' && ['SUSPENDED', 'INACTIVE'].includes(user.tenantId.status)) {
      const reqUrl = String(req.originalUrl || '');
      const isBillingOrMe =
        user.role === 'ADMIN' &&
        (reqUrl.startsWith('/api/billing') || reqUrl.startsWith('/api/auth/me') || reqUrl.startsWith('/api/auth/logout'));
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
    req.authJti = decoded.jti || null;
    req.authExp = decoded.exp || null;
    req.tenantId = isPlatform ? null : resolvedTenantId;
    req.tenant = user.tenantId && typeof user.tenantId === 'object' ? user.tenantId : null;

    return runWithTenantRequestContext(
      {
        tenantId: isPlatform ? null : resolvedTenantId,
        userId: user._id,
        role: user.role,
        isPlatform,
        scopeType: isPlatform ? 'PLATFORM_HTTP' : 'TENANT_HTTP',
      },
      async () => {
        if (!isPlatform && user.customRoleId) {
          const CustomRole = require('../models/CustomRole');
          req.customRole = await CustomRole.findOne({ _id: user.customRoleId, isActive: true }).lean().catch(() => null);
        }
        return next();
      }
    );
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

/**
 * Authorization middleware for tenant admin/staff portals that permits either
 * an allowed built-in role OR an active tenant CustomRole with operational permissions.
 */
const authorizeTenantAdminPortal = (...roles) => {
  return (req, res, next) => {
    if (!req.user || isPlatformRole(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. Role '${req.user ? req.user.role : 'GUEST'}' is not permitted to access this area.`,
      });
    }
    if (roles.includes(req.user.role)) {
      return next();
    }
    const customPerms =
      req.customRole && req.customRole.isActive && Array.isArray(req.customRole.permissions)
        ? req.customRole.permissions
        : [];
    const hasOperationalCustomPerm = customPerms.some((p) => p && p !== 'attendance.read');
    if (hasOperationalCustomPerm) {
      return next();
    }
    return res.status(403).json({
      success: false,
      message: `Access denied. Role '${req.user.role}' is not permitted to access this area.`,
    });
  };
};

module.exports = { protect, authorize, authorizeTenantAdminPortal };
