const mongoose = require('mongoose');
const Branch = require('../models/Branch');

function getTenantId(reqOrUser) {
  if (!reqOrUser) return null;
  if (reqOrUser.tenantId !== undefined) {
    const raw = reqOrUser.tenantId?._id || reqOrUser.tenantId;
    return raw ? String(raw) : null;
  }
  if (reqOrUser.user) {
    const raw = reqOrUser.user.tenantId?._id || reqOrUser.user.tenantId;
    return raw ? String(raw) : null;
  }
  return null;
}

function getTenantFilter(reqOrTenantId) {
  const tId =
    typeof reqOrTenantId === 'string' || reqOrTenantId instanceof mongoose.Types.ObjectId
      ? String(reqOrTenantId)
      : getTenantId(reqOrTenantId);
  if (tId && mongoose.Types.ObjectId.isValid(tId)) {
    return { tenantId: new mongoose.Types.ObjectId(tId) };
  }
  return {};
}

function assertSameTenant(reqOrTenantId, resourceTenantId, entityName = 'Resource') {
  const actorTenantId =
    typeof reqOrTenantId === 'string' || reqOrTenantId instanceof mongoose.Types.ObjectId
      ? String(reqOrTenantId)
      : getTenantId(reqOrTenantId);
  if (!actorTenantId) return;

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

async function assertBranchBelongsToTenant(branchId, reqOrTenantId) {
  if (!branchId || !mongoose.Types.ObjectId.isValid(branchId)) {
    const err = new Error('Valid branchId is required.');
    err.statusCode = 400;
    throw err;
  }
  const branch = await Branch.findById(branchId).select('tenantId isActive city name').lean();
  if (!branch) {
    const err = new Error('Branch not found.');
    err.statusCode = 404;
    throw err;
  }
  assertSameTenant(reqOrTenantId, branch.tenantId, 'Branch');
  return branch;
}

module.exports = {
  getTenantId,
  getTenantFilter,
  assertSameTenant,
  assertBranchBelongsToTenant,
};
