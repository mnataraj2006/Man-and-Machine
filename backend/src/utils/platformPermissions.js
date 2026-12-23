const PLATFORM_ROLES = [
  'PLATFORM_OWNER',
  'PLATFORM_ADMIN',
  'PLATFORM_SUPPORT',
  'PLATFORM_FINANCE',
  'PLATFORM_TECHNICAL_SUPPORT',
];

const ALL_PERMISSIONS = [
  'VIEW_DASHBOARD',
  'MANAGE_TENANTS',
  'MANAGE_SUBSCRIPTIONS',
  'MANAGE_PLANS',
  'VIEW_BILLING',
  'MANAGE_REFUNDS',
  'EXPORT_REVENUE',
  'VIEW_DEVICE_FLEET',
  'MANAGE_DEVICE_FLEET',
  'MANAGE_SUPPORT',
  'MANAGE_PLATFORM_USERS',
  'SEND_ANNOUNCEMENTS',
  'VIEW_AUDIT_LOGS',
  'VIEW_SYSTEM_HEALTH',
  'MANAGE_PLATFORM_SETTINGS',
  'SUPPORT_ACCESS',
];

const ROLE_PERMISSIONS = {
  PLATFORM_OWNER: [...ALL_PERMISSIONS],
  PLATFORM_ADMIN: [
    'VIEW_DASHBOARD',
    'MANAGE_TENANTS',
    'MANAGE_SUBSCRIPTIONS',
    'MANAGE_PLANS',
    'VIEW_BILLING',
    'MANAGE_REFUNDS',
    'EXPORT_REVENUE',
    'VIEW_DEVICE_FLEET',
    'MANAGE_DEVICE_FLEET',
    'MANAGE_SUPPORT',
    'SEND_ANNOUNCEMENTS',
    'VIEW_AUDIT_LOGS',
    'VIEW_SYSTEM_HEALTH',
    'MANAGE_PLATFORM_SETTINGS',
    'SUPPORT_ACCESS',
  ],
  PLATFORM_SUPPORT: [
    'VIEW_DASHBOARD',
    'MANAGE_TENANTS',
    'MANAGE_SUPPORT',
    'VIEW_DEVICE_FLEET',
    'SUPPORT_ACCESS',
  ],
  PLATFORM_FINANCE: [
    'VIEW_DASHBOARD',
    'VIEW_BILLING',
    'MANAGE_REFUNDS',
    'EXPORT_REVENUE',
    'MANAGE_SUBSCRIPTIONS',
    'MANAGE_PLANS',
  ],
  PLATFORM_TECHNICAL_SUPPORT: [
    'VIEW_DASHBOARD',
    'VIEW_DEVICE_FLEET',
    'MANAGE_DEVICE_FLEET',
    'VIEW_SYSTEM_HEALTH',
    'MANAGE_SUPPORT',
  ],
};

function isPlatformRole(role) {
  return PLATFORM_ROLES.includes(String(role || '').toUpperCase());
}

function hasPlatformPermission(role, permission) {
  const perms = ROLE_PERMISSIONS[String(role || '').toUpperCase()] || [];
  return perms.includes(permission);
}

function getPermissionsForRole(role) {
  return [...(ROLE_PERMISSIONS[String(role || '').toUpperCase()] || [])];
}

function requirePlatformPermission(permission) {
  return async (req, res, next) => {
    const role = req.user?.role;
    if (!isPlatformRole(role)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: platform administrator access required.',
      });
    }
    if (permission && !hasPlatformPermission(role, permission)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: role ${role} lacks required permission (${permission}).`,
      });
    }
    try {
      const { getCurrentSecurityPolicyStrict } = require('./passwordPolicy');
      const secPolicy = await getCurrentSecurityPolicyStrict();
      const reqUrl = String(req.originalUrl || '');
      const isAllowedDuringMfaSetup =
        reqUrl.startsWith('/api/platform/auth/me') ||
        reqUrl.startsWith('/api/platform/auth/step-up') ||
        (String(role).toUpperCase() === 'PLATFORM_OWNER' && reqUrl.startsWith('/api/platform/settings'));
      if (secPolicy.requirePlatformMfa && !req.user?.mfa?.enabled && !isAllowedDuringMfaSetup) {
        return res.status(403).json({
          success: false,
          code: 'MFA_ENROLLMENT_REQUIRED',
          message: 'Platform security policy requires MFA enrollment before accessing platform controls.',
        });
      }
    } catch (policyErr) {
      // Fail closed (SEC-03): never silently bypass MFA enforcement when policy lookup fails.
      try {
        const incidentAlertService = require('../services/incidentAlertService');
        incidentAlertService
          .triggerDeduplicatedAlert({
            code: 'MFA_POLICY_VERIFICATION_FAILED',
            severity: 'CRITICAL',
            service: 'platform-auth',
            title: 'Platform MFA policy verification failed',
            message: `Security policy could not be verified for ${String(req.originalUrl || 'platform route')}. Access was denied (fail-closed).`,
          })
          .catch(() => {});
      } catch {
        // Alert emission must never override the fail-closed 503 response.
      }
      return res.status(503).json({
        success: false,
        code: 'SECURITY_POLICY_UNAVAILABLE',
        message: 'Security policy verification is temporarily unavailable. Access denied for safety.',
      });
    }
    const { runWithPlatformContext } = require('./tenantContext');
    return runWithPlatformContext(req.user, next);
  };
}

module.exports = {
  PLATFORM_ROLES,
  ALL_PERMISSIONS,
  ROLE_PERMISSIONS,
  isPlatformRole,
  hasPlatformPermission,
  getPermissionsForRole,
  requirePlatformPermission,
};
