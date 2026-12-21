const mongoose = require('mongoose');

const TENANT_PERMISSIONS = [
  'members.read',
  'members.create',
  'members.update',
  'members.archive',
  'members.assign_trainer',
  'members.manage_login',
  'memberships.read',
  'memberships.create',
  'memberships.renew',
  'memberships.upgrade',
  'memberships.upgrade_immediate',
  'memberships.upgrade_cancel',
  'memberships.cancel',
  'memberships.override_price',
  'payments.read',
  'payments.create',
  'payments.approve',
  'payments.refund',
  'invoices.read',
  'invoices.create',
  'invoices.download',
  'expenses.read',
  'expenses.create',
  'expenses.adjust',
  'reports.view',
  'reports.view_financial',
  'reports.view_employee_activity',
  'reports.view_audit',
  'reports.view_sensitive_audit',
  'reports.view_upgrades',
  'reports.export',
  'reports.export_audit',
  'employees.read',
  'employees.manage',
  'trainers.manage',
  'attendance.read',
  'attendance.correct',
  'biometric.devices.read',
  'biometric.devices.manage',
  'biometric.enrollment.manage',
  'biometric.commands.manage',
  'branches.manage',
  'users.manage',
  'roles.manage',
  'settings.manage',
  'subscription.manage',
];

const ROLE_DEFAULT_PERMISSIONS = {
  GYM_OWNER: [...TENANT_PERMISSIONS],
  ADMIN: [...TENANT_PERMISSIONS],
  GYM_ADMIN: TENANT_PERMISSIONS.filter((p) => !['roles.manage', 'subscription.manage'].includes(p)),
  BRANCH_MANAGER: [
    'members.read',
    'members.create',
    'members.update',
    'members.assign_trainer',
    'memberships.read',
    'memberships.create',
    'memberships.renew',
    'memberships.upgrade',
    'memberships.upgrade_immediate',
    'memberships.upgrade_cancel',
    'payments.read',
    'payments.create',
    'invoices.read',
    'invoices.create',
    'invoices.download',
    'expenses.read',
    'expenses.create',
    'employees.read',
    'attendance.read',
    'attendance.correct',
    'biometric.devices.read',
    'biometric.enrollment.manage',
    'reports.view',
    'reports.export',
  ],
  RECEPTIONIST: [
    'members.read',
    'members.create',
    'members.update',
    'memberships.read',
    'memberships.create',
    'memberships.renew',
    'memberships.upgrade',
    'memberships.upgrade_immediate',
    'memberships.upgrade_cancel',
    'payments.read',
    'payments.create',
    'invoices.read',
    'invoices.download',
    'attendance.read',
    'biometric.enrollment.manage',
  ],
  ACCOUNTANT: [
    'payments.read',
    'payments.create',
    'payments.approve',
    'invoices.read',
    'invoices.create',
    'invoices.download',
    'expenses.read',
    'expenses.create',
    'expenses.adjust',
    'reports.view',
    'reports.view_financial',
    'reports.export',
  ],
  TRAINER: ['members.read', 'attendance.read'],
  EMPLOYEE: ['attendance.read'],
  CLIENT: [],
};

const resolveEffectivePermissions = (user, customRole = null) => {
  if (!user) return [];
  const base = ROLE_DEFAULT_PERMISSIONS[user.role] || [];
  const explicit = Array.isArray(user.permissions) ? user.permissions : [];
  const custom = customRole && customRole.isActive && Array.isArray(customRole.permissions) ? customRole.permissions : [];
  return Array.from(new Set([...base, ...explicit, ...custom]));
};

const requireTenantPermission = (...requiredPermissions) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }
    const effective = resolveEffectivePermissions(req.user, req.customRole || null);
    const hasAll = requiredPermissions.every((p) => effective.includes(p));
    if (!hasAll) {
      return res.status(403).json({
        success: false,
        code: 'PERMISSION_DENIED',
        message: `Forbidden: missing required permission (${requiredPermissions.join(', ')})`,
      });
    }
    return next();
  };
};

const resolveAuthorizedBranchFilter = (user, requestedBranchId = null) => {
  if (!user) {
    const err = new Error('Authentication required');
    err.statusCode = 401;
    throw err;
  }

  const isTenantWide =
    ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN'].includes(user.role) &&
    !user.branchId &&
    (!Array.isArray(user.authorizedBranchIds) || user.authorizedBranchIds.length === 0) &&
    user.branchAccessScope !== 'SELECTED_BRANCHES';

  if (isTenantWide) {
    if (!requestedBranchId) return {};
    if (!mongoose.Types.ObjectId.isValid(String(requestedBranchId))) {
      const err = new Error('Invalid branchId');
      err.statusCode = 400;
      throw err;
    }
    return { branchId: new mongoose.Types.ObjectId(String(requestedBranchId)) };
  }

  const allowedSet = new Set();
  if (user.branchId) allowedSet.add(String(user.branchId));
  if (Array.isArray(user.authorizedBranchIds)) {
    for (const id of user.authorizedBranchIds) {
      if (id) allowedSet.add(String(id));
    }
  }

  if (requestedBranchId) {
    const reqStr = String(requestedBranchId);
    if (!allowedSet.has(reqStr)) {
      const err = new Error('Forbidden: requested branch is outside your authorized branch scope');
      err.statusCode = 403;
      err.code = 'BRANCH_ACCESS_DENIED';
      throw err;
    }
    return { branchId: new mongoose.Types.ObjectId(reqStr) };
  }

  const allowedIds = Array.from(allowedSet)
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => new mongoose.Types.ObjectId(id));

  if (allowedIds.length === 0) {
    const err = new Error('Forbidden: no authorized branch assigned');
    err.statusCode = 403;
    err.code = 'BRANCH_ACCESS_DENIED';
    throw err;
  }

  return allowedIds.length === 1 ? { branchId: allowedIds[0] } : { branchId: { $in: allowedIds } };
};

module.exports = {
  TENANT_PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  resolveEffectivePermissions,
  requireTenantPermission,
  resolveAuthorizedBranchFilter,
};
