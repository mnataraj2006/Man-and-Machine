const mongoose = require('mongoose');
const Branch = require('../models/Branch');
const ClientProfile = require('../models/ClientProfile');
const MembershipPlan = require('../models/MembershipPlan');
const Membership = require('../models/Membership');
const User = require('../models/User');
const BiometricDevice = require('../models/BiometricDevice');
const { requireTenantId, assertSameTenant } = require('./tenantContext');

const makeHttpError = (statusCode, message, code = 'REFERENTIAL_INTEGRITY_ERROR') => {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
};

const assertValidObjectId = (id, label = 'ID') => {
  if (!id || !mongoose.Types.ObjectId.isValid(String(id))) {
    throw makeHttpError(400, `Invalid ${label}`, 'INVALID_OBJECT_ID');
  }
  return new mongoose.Types.ObjectId(String(id));
};

const validateBranchInTenant = async (branchId, tenantId, { session = null, requireActive = false } = {}) => {
  const tId = requireTenantId(tenantId);
  const bId = assertValidObjectId(branchId, 'branchId');
  const query = Branch.findById(bId).select('_id tenantId name code branchCode city isActive');
  if (session) query.session(session);
  const branch = await query.lean();
  if (!branch) throw makeHttpError(404, 'Branch not found', 'BRANCH_NOT_FOUND');
  assertSameTenant(tId, branch.tenantId, 'Branch belongs to a different tenant');
  if (requireActive && branch.isActive === false) {
    throw makeHttpError(400, 'Branch is inactive', 'BRANCH_INACTIVE');
  }
  return branch;
};

const validateClientProfileInTenant = async (clientProfileId, tenantId, { session = null } = {}) => {
  const tId = requireTenantId(tenantId);
  const cId = assertValidObjectId(clientProfileId, 'clientProfileId');
  const query = ClientProfile.findById(cId).select('_id tenantId branchId userId clientId name status');
  if (session) query.session(session);
  const client = await query.lean();
  if (!client) throw makeHttpError(404, 'ClientProfile not found', 'CLIENT_NOT_FOUND');
  assertSameTenant(tId, client.tenantId, 'ClientProfile belongs to a different tenant');
  return client;
};

const validateMembershipPlanInTenant = async (planId, tenantId, { session = null, requireActive = false } = {}) => {
  const tId = requireTenantId(tenantId);
  const pId = assertValidObjectId(planId, 'planId');
  const query = MembershipPlan.findById(pId).select('_id tenantId name code isActive');
  if (session) query.session(session);
  const plan = await query.lean();
  if (!plan) throw makeHttpError(404, 'MembershipPlan not found', 'PLAN_NOT_FOUND');
  assertSameTenant(tId, plan.tenantId, 'MembershipPlan belongs to a different tenant');
  if (requireActive && plan.isActive === false) {
    throw makeHttpError(400, 'MembershipPlan is inactive', 'PLAN_INACTIVE');
  }
  return plan;
};

const validateMembershipInTenant = async (membershipId, tenantId, { session = null } = {}) => {
  const tId = requireTenantId(tenantId);
  const mId = assertValidObjectId(membershipId, 'membershipId');
  const query = Membership.findById(mId).select('_id tenantId clientProfileId userId branchId planId status');
  if (session) query.session(session);
  const membership = await query.lean();
  if (!membership) throw makeHttpError(404, 'Membership not found', 'MEMBERSHIP_NOT_FOUND');
  assertSameTenant(tId, membership.tenantId, 'Membership belongs to a different tenant');
  return membership;
};

const validateUserInTenant = async (userId, tenantId, { session = null, expectedRole = null } = {}) => {
  const tId = requireTenantId(tenantId);
  const uId = assertValidObjectId(userId, 'userId');
  const query = User.findById(uId).select('_id tenantId branchId role status email');
  if (session) query.session(session);
  const user = await query.lean();
  if (!user) throw makeHttpError(404, 'User not found', 'USER_NOT_FOUND');
  assertSameTenant(tId, user.tenantId, 'User belongs to a different tenant');
  if (expectedRole && user.role !== expectedRole) {
    throw makeHttpError(400, `User role must be ${expectedRole}`, 'INVALID_USER_ROLE');
  }
  return user;
};

const validateBiometricDeviceInTenant = async (deviceId, tenantId, { session = null } = {}) => {
  const tId = requireTenantId(tenantId);
  const dId = assertValidObjectId(deviceId, 'deviceId');
  const query = BiometricDevice.findById(dId).select('_id tenantId branchId serialNumber isActive status');
  if (session) query.session(session);
  const device = await query.lean();
  if (!device) throw makeHttpError(404, 'BiometricDevice not found', 'DEVICE_NOT_FOUND');
  assertSameTenant(tId, device.tenantId, 'BiometricDevice belongs to a different tenant');
  return device;
};

module.exports = {
  assertValidObjectId,
  validateBranchInTenant,
  validateClientProfileInTenant,
  validateMembershipPlanInTenant,
  validateMembershipInTenant,
  validateUserInTenant,
  validateBiometricDeviceInTenant,
};
