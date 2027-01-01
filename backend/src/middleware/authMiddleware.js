const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const Branch = require('../models/Branch');
const RevokedToken = require('../models/RevokedToken');
const redisManager = require('../config/redis');
const { isPlatformRole } = require('../utils/platformPermissions');
const { runWithTenantRequestContext } = require('../utils/tenantContext');
const { logSecurityEvent } = require('../utils/securityAudit');

// Short-TTL (5s) bounded L1 cache for User+Tenant+CustomRole identity resolution.
// Never bypasses JWT verification, tokenVersion check, or positive RevokedToken check.
const AUTH_CACHE_TTL_MS = Math.max(0, parseInt(process.env.AUTH_IDENTITY_CACHE_MS, 10) || 5000);
const AUTH_CACHE_MAX = 2000;
const authIdentityCache = new Map();

function getCachedIdentity(cacheKey) {
  if (AUTH_CACHE_TTL_MS <= 0) return null;
  const entry = authIdentityCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    authIdentityCache.delete(cacheKey);
    return null;
  }
  return entry.value;
}

function setCachedIdentity(cacheKey, value) {
  if (AUTH_CACHE_TTL_MS <= 0) return;
  if (authIdentityCache.size >= AUTH_CACHE_MAX) {
    const first = authIdentityCache.keys().next().value;
    if (first) authIdentityCache.delete(first);
  }
  authIdentityCache.set(cacheKey, { value, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
}

function invalidateAuthUserCache(userId) {
  if (!userId) return;
  const prefix = `${String(userId)}:`;
  for (const k of authIdentityCache.keys()) {
    if (k.startsWith(prefix)) authIdentityCache.delete(k);
  }
}

try {
  const { registerAuthInvalidationListener } = require('../services/platformConfigCache');
  registerAuthInvalidationListener((uid) => invalidateAuthUserCache(uid));
} catch (_) {}

/**
 * Middleware to protect private endpoints.
 * Validates Bearer JWT (HS256), session revocation (jti & tokenVersion), account status,
 * and binds fail-closed AsyncLocalStorage tenant/platform execution context.
 * Optimized in Phase 3 to execute RevokedToken.exists + lean User/Tenant/CustomRole lookup
 * in parallel without Mongoose document hydration or unnecessary Branch/Branding payloads.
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
    if (!decoded?.id || !mongoose.Types.ObjectId.isValid(decoded.id)) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized, invalid or expired token',
      });
    }

    const userObjectId = new mongoose.Types.ObjectId(String(decoded.id));
    const redisCfg = redisManager.getConfig();
    const redisClient = redisManager.getClient();

    // Optional positive-only revocation fast-reject (never caches negative results)
    if (decoded.jti && redisCfg.authRevocationCacheEnabled && redisClient && redisClient.status === 'ready') {
      try {
        const cachedRevoked = await redisClient.get(`${redisCfg.keyPrefix}revoked:jti:${decoded.jti}`);
        if (cachedRevoked === '1') {
          return res.status(401).json({
            success: false,
            message: 'Session has been logged out or revoked. Please log in again.',
          });
        }
      } catch {
        // Fall through to authoritative MongoDB check
      }
    }

    const decodedVer = typeof decoded.tokenVersion === 'number' ? decoded.tokenVersion : 0;
    const identityKey = `${String(decoded.id)}:${decodedVer}`;
    const cachedIdentity = getCachedIdentity(identityKey);

    let revoked = false;
    let rawUser = null;
    let tenantDoc = null;
    let customRoleDoc = null;

    if (cachedIdentity) {
      revoked = decoded.jti ? await RevokedToken.exists({ jti: decoded.jti }) : false;
      rawUser = cachedIdentity.rawUser;
      tenantDoc = cachedIdentity.tenantDoc;
      customRoleDoc = cachedIdentity.customRoleDoc;
    } else {
      const [revokedRes, userAgg] = await Promise.all([
        decoded.jti ? RevokedToken.exists({ jti: decoded.jti }) : Promise.resolve(false),
        User.aggregate([
          { $match: { _id: userObjectId } },
          {
            $project: {
              name: 1,
              email: 1,
              phone: 1,
              role: 1,
              status: 1,
              tenantId: 1,
              branchId: 1,
              customRoleId: 1,
              permissions: 1,
              preferences: 1,
              tokenVersion: 1,
              lastActivityAt: 1,
              'mfa.enabled': 1,
              assignedBranches: 1,
              authorizedBranchIds: 1,
              branchAccessScope: 1,
              isDeleted: 1,
            },
          },
          {
            $lookup: {
              from: 'tenants',
              localField: 'tenantId',
              foreignField: '_id',
              pipeline: [{ $project: { name: 1, slug: 1, status: 1 } }],
              as: '_tenant',
            },
          },
          {
            $lookup: {
              from: 'customroles',
              let: { crId: '$customRoleId', uTenantId: '$tenantId' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $ne: ['$$crId', null] },
                        { $eq: ['$_id', '$$crId'] },
                        { $eq: ['$isActive', true] },
                        { $eq: ['$tenantId', '$$uTenantId'] },
                      ],
                    },
                  },
                },
                { $project: { name: 1, permissions: 1, isActive: 1 } },
              ],
              as: '_customRole',
            },
          },
        ]),
      ]);
      revoked = revokedRes;
      rawUser = userAgg[0] || null;
      if (rawUser) {
        tenantDoc = Array.isArray(rawUser._tenant) ? rawUser._tenant[0] || null : null;
        customRoleDoc = Array.isArray(rawUser._customRole) ? rawUser._customRole[0] || null : null;
        delete rawUser._tenant;
        delete rawUser._customRole;
      }
    }

    if (revoked) {
      if (decoded.jti && redisCfg.authRevocationCacheEnabled && redisClient && redisClient.status === 'ready') {
        const ttlSec = decoded.exp ? Math.max(60, decoded.exp - Math.floor(Date.now() / 1000)) : 3600;
        redisClient.set(`${redisCfg.keyPrefix}revoked:jti:${decoded.jti}`, '1', 'EX', ttlSec).catch(() => {});
      }
      return res.status(401).json({
        success: false,
        message: 'Session has been logged out or revoked. Please log in again.',
      });
    }

    if (!rawUser) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized, user not found',
      });
    }

    if (!cachedIdentity && rawUser.status === 'ACTIVE') {
      const userVerCheck = typeof rawUser.tokenVersion === 'number' ? rawUser.tokenVersion : 0;
      if (decodedVer === userVerCheck) {
        setCachedIdentity(identityKey, { rawUser, tenantDoc, customRoleDoc });
      }
    }

    const user = {
      ...rawUser,
      tenantId: tenantDoc || rawUser.tenantId || null,
    };

    // Revoke access immediately if tokenVersion was incremented (reset / suspension / deactivation)
    const userVer = typeof user.tokenVersion === 'number' ? user.tokenVersion : 0;
    let effectiveMinVer = userVer;
    try {
      const { getMinTokenVersionFromRedis } = require('../services/platformConfigCache');
      const redisMinVer = await getMinTokenVersionFromRedis(user._id);
      if (typeof redisMinVer === 'number' && redisMinVer > effectiveMinVer) {
        effectiveMinVer = redisMinVer;
        invalidateAuthUserCache(user._id);
      }
    } catch (_) {}
    if (decodedVer < effectiveMinVer || decodedVer !== userVer) {
      return res.status(401).json({
        success: false,
        message: 'Session has been invalidated. Please log in again.',
      });
    }

    const isPlatform = isPlatformRole(user.role);
    let resolvedTenantId = tenantDoc?._id || rawUser.tenantId || null;
    if (!resolvedTenantId && user.branchId && !isPlatform) {
      const br = await Branch.findById(user.branchId).select('tenantId').lean();
      resolvedTenantId = br?.tenantId || null;
    }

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

    if (tenantDoc && tenantDoc.status === 'ARCHIVED') {
      const reqUrl = String(req.originalUrl || '');
      if (!reqUrl.startsWith('/api/auth/logout')) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_ARCHIVED',
          message: 'This gym tenant has been archived and is no longer accessible.',
        });
      }
    }

    if (tenantDoc && ['SUSPENDED', 'INACTIVE'].includes(tenantDoc.status)) {
      const reqUrl = String(req.originalUrl || '').split('?')[0];
      const isBillingOrMe =
        ['ADMIN', 'GYM_OWNER'].includes(user.role) &&
        (reqUrl === '/api/billing' ||
          reqUrl.startsWith('/api/billing/') ||
          reqUrl === '/api/auth/me' ||
          reqUrl === '/api/auth/logout');
      if (!isBillingOrMe) {
        return res.status(403).json({
          success: false,
          code: 'TENANT_SUSPENDED',
          message: 'Gym account is suspended or inactive. Please settle SaaS billing or contact platform support.',
        });
      }
    }

    // Enforce optional session inactivity timeout from PlatformSettings.securityPolicy
    try {
      const { getCurrentSecurityPolicy } = require('../utils/passwordPolicy');
      const secPolicy = await getCurrentSecurityPolicy();
      if (secPolicy.sessionInactivityMinutes > 0 && user.lastActivityAt) {
        const idleMs = Date.now() - new Date(user.lastActivityAt).getTime();
        if (idleMs > secPolicy.sessionInactivityMinutes * 60 * 1000) {
          return res.status(401).json({
            success: false,
            code: 'SESSION_INACTIVE',
            message: 'Your session expired due to inactivity. Please log in again.',
          });
        }
      }
      // Throttled lastActivityAt update (at most once every 60s)
      if (!user.lastActivityAt || Date.now() - new Date(user.lastActivityAt).getTime() > 60 * 1000) {
        User.updateOne({ _id: user._id }, { $set: { lastActivityAt: new Date() } }).catch(() => {});
      }
    } catch (_) {}

    if (user.isDeleted) {
      return res.status(403).json({
        success: false,
        message: 'Account has been deleted. Please contact management.',
      });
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
    req.tenant = tenantDoc;
    if (!isPlatform && customRoleDoc) {
      req.customRole = customRoleDoc;
    }

    return runWithTenantRequestContext(
      {
        tenantId: isPlatform ? null : resolvedTenantId,
        userId: user._id,
        role: user.role,
        isPlatform,
        scopeType: isPlatform ? 'PLATFORM_HTTP' : 'TENANT_HTTP',
      },
      () => next()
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

module.exports = { protect, authorize, authorizeTenantAdminPortal, invalidateAuthUserCache };
