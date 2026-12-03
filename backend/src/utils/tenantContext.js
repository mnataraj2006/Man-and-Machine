const mongoose = require('mongoose');
const { AsyncLocalStorage } = require('node:async_hooks');
const { isPlatformRole } = require('./platformPermissions');

const tenantStorage = new AsyncLocalStorage();

function getActiveTenantContext() {
  return tenantStorage.getStore() || null;
}

function isPlatformContextActive() {
  const ctx = getActiveTenantContext();
  return Boolean(ctx && ctx.isPlatform === true && isPlatformRole(ctx.role));
}

/**
 * Runs an HTTP request lifecycle within an authenticated tenant or platform context.
 */
function runWithTenantRequestContext(ctx, fn) {
  return tenantStorage.run(ctx, fn);
}

/**
 * Explicit platform-wide execution context — restricted to verified platform roles only.
 */
function runWithPlatformContext(actorUser, fn) {
  if (!actorUser || !isPlatformRole(actorUser.role)) {
    const err = new Error('Forbidden: Platform role required for cross-tenant execution context.');
    err.statusCode = 403;
    throw err;
  }
  return tenantStorage.run(
    {
      isPlatform: true,
      userId: actorUser._id || null,
      role: actorUser.role,
      tenantId: null,
      scopeType: 'PLATFORM',
    },
    fn
  );
}

/**
 * Explicit system execution context for a single resolved tenant (webhooks, ADMS, scheduler per-tenant passes).
 */
function runWithSystemTenantContext(tenantId, reason, fn) {
  if (!tenantId || !mongoose.Types.ObjectId.isValid(tenantId)) {
    const err = new Error(`Forbidden: Valid tenantId required for system context (${reason || 'unknown'}).`);
    err.statusCode = 403;
    throw err;
  }
  return tenantStorage.run(
    {
      isPlatform: false,
      userId: null,
      role: 'SYSTEM',
      tenantId: new mongoose.Types.ObjectId(String(tenantId)),
      reason: String(reason || 'system'),
      scopeType: 'SYSTEM_TENANT',
    },
    fn
  );
}

/**
 * Extracts tenantId strictly from trusted authentication/execution context — NEVER from request input.
 */
function getTenantId(reqOrUser) {
  if (!reqOrUser) {
    const ctx = getActiveTenantContext();
    return ctx?.tenantId ? String(ctx.tenantId) : null;
  }
  if (reqOrUser instanceof mongoose.Types.ObjectId || typeof reqOrUser === 'string') {
    return mongoose.Types.ObjectId.isValid(reqOrUser) ? String(reqOrUser) : null;
  }
  if (reqOrUser.tenantId !== undefined) {
    const raw = reqOrUser.tenantId?._id || reqOrUser.tenantId;
    return raw && mongoose.Types.ObjectId.isValid(raw) ? String(raw) : null;
  }
  if (reqOrUser.user) {
    const raw = reqOrUser.user.tenantId?._id || reqOrUser.user.tenantId;
    return raw && mongoose.Types.ObjectId.isValid(raw) ? String(raw) : null;
  }
  const ctx = getActiveTenantContext();
  return ctx?.tenantId ? String(ctx.tenantId) : null;
}

/**
 * Fail-closed tenantId resolution. Rejects missing or invalid tenantId with 403.
 */
function requireTenantId(reqOrTenantId) {
  const tId = getTenantId(reqOrTenantId);
  if (!tId || !mongoose.Types.ObjectId.isValid(tId)) {
    const err = new Error('Forbidden: Valid gym tenant context is required.');
    err.statusCode = 403;
    throw err;
  }
  return new mongoose.Types.ObjectId(tId);
}

/**
 * Fail-closed tenant filter. Never silently returns `{}` for non-platform operations.
 */
function getTenantFilter(reqOrTenantId, options = {}) {
  if (options.allowPlatform && isPlatformContextActive() && !getTenantId(reqOrTenantId)) {
    return {};
  }
  const tId = requireTenantId(reqOrTenantId);
  return { tenantId: tId };
}

/**
 * Fail-closed cross-tenant ownership assertion.
 * Rejects missing actorTenantId (unless inside verified platform context), missing resourceTenantId, or mismatch.
 */
function assertSameTenant(reqOrTenantId, resourceTenantId, entityName = 'Resource') {
  if (isPlatformContextActive() && !getTenantId(reqOrTenantId)) {
    return;
  }

  const actorTenantId = getTenantId(reqOrTenantId);
  if (!actorTenantId) {
    const err = new Error(`Forbidden: Tenant authentication context missing for ${entityName}.`);
    err.statusCode = 403;
    throw err;
  }

  const targetTenantId = resourceTenantId?._id
    ? String(resourceTenantId._id)
    : resourceTenantId
      ? String(resourceTenantId)
      : null;

  if (!targetTenantId || actorTenantId !== targetTenantId) {
    const err = new Error(`Forbidden: ${entityName} belongs to a different gym tenant.`);
    err.statusCode = 403;
    throw err;
  }
}

/**
 * Verifies branchId belongs to the authenticated tenant (and is active when requireActive=true).
 */
async function assertBranchBelongsToTenant(branchId, reqOrTenantId, { requireActive = false } = {}) {
  const Branch = require('../models/Branch');
  if (!branchId || !mongoose.Types.ObjectId.isValid(branchId)) {
    const err = new Error('Valid branchId is required.');
    err.statusCode = 400;
    throw err;
  }
  const tenantFilter = getTenantFilter(reqOrTenantId);
  const query = { _id: branchId, ...tenantFilter };
  if (requireActive) query.isActive = true;

  const branch = await Branch.findOne(query).select('tenantId isActive city name code').lean();
  if (!branch) {
    const err = new Error(requireActive ? 'Active branch not found in your organization.' : 'Branch not found.');
    err.statusCode = 404;
    throw err;
  }
  return branch;
}

/**
 * Centralized tenant-scoped findById helper (never leaks cross-tenant record existence).
 */
async function findTenantRecordById(Model, id, reqOrTenantId, entityName = 'Record', extraFilter = {}) {
  if (!id || !mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error(`Invalid ${entityName} ID.`);
    err.statusCode = 400;
    throw err;
  }
  const tenantFilter = getTenantFilter(reqOrTenantId);
  const doc = await Model.findOne({ _id: id, ...tenantFilter, ...extraFilter });
  if (!doc) {
    const err = new Error(`${entityName} not found.`);
    err.statusCode = 404;
    throw err;
  }
  return doc;
}

/**
 * Validates that admin branch restrictions match targetBranchId when admin has a branchId assigned.
 */
function assertAdminBranchAccess(reqUser, targetBranchId) {
  const adminBranch = reqUser?.branchId?._id || reqUser?.branchId;
  if (!adminBranch || !targetBranchId) return;
  if (String(adminBranch) !== String(targetBranchId?._id || targetBranchId)) {
    const err = new Error('Access denied: You do not have permission for this branch.');
    err.statusCode = 403;
    throw err;
  }
}

module.exports = {
  getActiveTenantContext,
  isPlatformContextActive,
  runWithTenantRequestContext,
  runWithPlatformContext,
  runWithSystemTenantContext,
  getTenantId,
  requireTenantId,
  getTenantFilter,
  assertSameTenant,
  assertBranchBelongsToTenant,
  findTenantRecordById,
  assertAdminBranchAccess,
};
