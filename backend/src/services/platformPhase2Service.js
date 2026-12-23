const crypto = require('crypto');
const mongoose = require('mongoose');
const Tenant = require('../models/Tenant');
const User = require('../models/User');
const Branch = require('../models/Branch');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const BiometricDevice = require('../models/BiometricDevice');
const SaasSubscription = require('../models/SaasSubscription');
const SaasPayment = require('../models/SaasPayment');
const SaasInvoice = require('../models/SaasInvoice');
const SaasPlan = require('../models/SaasPlan');
const SaasFeature = require('../models/SaasFeature');
const OwnershipTransfer = require('../models/OwnershipTransfer');
const CustomerOffboarding = require('../models/CustomerOffboarding');
const TenantExportJob = require('../models/TenantExportJob');
const { SaasCoupon, SaasCouponRedemption } = require('../models/SaasCoupon');
const FeatureConfigVersion = require('../models/FeatureConfigVersion');
const DunningPolicy = require('../models/DunningPolicy');
const { invalidateAuthUserCache } = require('../middleware/authMiddleware');
const { recordDurablePlatformAudit } = require('./durablePlatformAuditService');
const { isPlatformRole } = require('../utils/platformPermissions');
const s3BackupAdapter = require('./s3BackupAdapter');

const ALLOWED_OFFBOARDING_TRANSITIONS = {
  INITIATED: ['REVIEWED', 'CANCELLED', 'RESTORED'],
  REVIEWED: ['SCHEDULED', 'EXPORTED', 'CANCELLED', 'RESTORED'],
  SCHEDULED: ['EXPORTED', 'RESTRICTED', 'CANCELLED', 'RESTORED'],
  EXPORTED: ['RESTRICTED', 'ARCHIVED', 'CANCELLED', 'RESTORED'],
  RESTRICTED: ['ARCHIVED', 'RESTORED', 'CANCELLED'],
  ARCHIVED: ['COMPLETED', 'RESTORED'],
  COMPLETED: [],
  CANCELLED: [],
  RESTORED: [],
};

const EXPORTABLE_DATASETS = [
  'tenant',
  'branches',
  'members',
  'employees',
  'membershipPlans',
  'memberships',
  'attendance',
  'payments',
  'invoices',
];

const EXCLUDED_EXPORT_FIELDS = [
  'passwords',
  'sessionTokens',
  'mfaSecrets',
  'recoveryCodes',
  'apiCredentials',
  'bridgeCredentials',
  'encryptionKeys',
  'biometricTemplates',
  'otherTenants',
];

// ============================================================================
// PO-11 — GYM OWNERSHIP TRANSFER
// ============================================================================

async function listOwnershipTransfers({ tenantId = null, status = null } = {}) {
  const filter = {};
  if (tenantId) filter.tenantId = tenantId;
  if (status) filter.status = status;
  return OwnershipTransfer.find(filter)
    .populate('tenantId', 'name slug status')
    .populate('currentOwnerId', 'name email role')
    .populate('newOwnerId', 'name email role')
    .populate('initiatedBy', 'name email')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
}

async function initiateOwnershipTransfer({
  tenantId,
  recipientEmail,
  recipientName = '',
  previousOwnerNextRole = 'GYM_ADMIN',
  reason,
  isRecoveryTransfer = false,
  actorUser,
  req = null,
}) {
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    const err = new Error('Gym tenant not found.');
    err.statusCode = 404;
    throw err;
  }
  const cleanEmail = String(recipientEmail || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    const err = new Error('Valid recipient email is required.');
    err.statusCode = 400;
    throw err;
  }
  if (!String(reason || '').trim()) {
    const err = new Error('Reason for ownership transfer is required.');
    err.statusCode = 400;
    throw err;
  }

  const currentOwner = await User.findOne({
    tenantId: tenant._id,
    role: { $in: ['GYM_OWNER', 'ADMIN'] },
    status: 'ACTIVE',
  })
    .sort({ createdAt: 1 })
    .lean();
  if (!currentOwner) {
    const err = new Error('No active registered owner found for this gym.');
    err.statusCode = 400;
    throw err;
  }

  const existingRecipient = await User.findOne({ email: cleanEmail }).lean();
  if (existingRecipient) {
    if (isPlatformRole(existingRecipient.role)) {
      const err = new Error('Platform staff accounts cannot be assigned as gym owners.');
      err.statusCode = 400;
      throw err;
    }
    if (existingRecipient.tenantId && String(existingRecipient.tenantId) !== String(tenant._id)) {
      const err = new Error('Recipient belongs to another unrelated gym tenant.');
      err.statusCode = 403;
      throw err;
    }
  }
  const transfer = await OwnershipTransfer.create({
    tenantId: tenant._id,
    currentOwnerId: currentOwner._id,
    newOwnerId: existingRecipient ? existingRecipient._id : null,
    recipientEmail: cleanEmail,
    recipientName: recipientName || existingRecipient?.name || '',
    previousOwnerNextRole,
    status: isRecoveryTransfer ? 'READY_FOR_TRANSFER' : 'AWAITING_RECIPIENT_ACCEPTANCE',
    reason: String(reason).trim(),
    isRecoveryTransfer: Boolean(isRecoveryTransfer),
    initiatedBy: actorUser._id,
    timeline: [
      {
        action: isRecoveryTransfer ? 'RECOVERY_INITIATED' : 'INITIATED',
        actorUserId: actorUser._id,
        note: String(reason).trim(),
      },
    ],
  });

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'OWNERSHIP_TRANSFER',
    action: 'OWNERSHIP_TRANSFER_INITIATED',
    targetEntity: 'OwnershipTransfer',
    targetId: transfer._id,
    tenantId: tenant._id,
    newState: { recipientEmail: cleanEmail, previousOwnerNextRole, status: transfer.status, isRecoveryTransfer },
    reason,
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });

  return transfer;
}

async function cancelOwnershipTransfer({ transferId, reason = 'Cancelled by operator', actorUser, req = null }) {
  const transfer = await OwnershipTransfer.findById(transferId);
  if (!transfer) {
    const err = new Error('Ownership transfer not found.');
    err.statusCode = 404;
    throw err;
  }
  if (['COMPLETED', 'CANCELLED', 'REJECTED', 'EXPIRED'].includes(transfer.status)) {
    const err = new Error(`Cannot cancel transfer in status ${transfer.status}.`);
    err.statusCode = 400;
    throw err;
  }
  transfer.status = 'CANCELLED';
  transfer.cancelledAt = new Date();
  transfer.timeline.push({ action: 'CANCELLED', actorUserId: actorUser._id, note: reason });
  await transfer.save();

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'OWNERSHIP_TRANSFER',
    action: 'OWNERSHIP_TRANSFER_CANCELLED',
    targetEntity: 'OwnershipTransfer',
    targetId: transfer._id,
    tenantId: transfer.tenantId,
    newState: { status: 'CANCELLED' },
    reason,
    req,
  });
  return transfer;
}

async function executeOwnershipTransfer({ transferId, reason = '', actorUser, req = null }) {
  const transfer = await OwnershipTransfer.findById(transferId);
  if (!transfer) {
    const err = new Error('Ownership transfer not found.');
    err.statusCode = 404;
    throw err;
  }
  if (transfer.status === 'COMPLETED') {
    const err = new Error('Ownership transfer has already been completed.');
    err.statusCode = 409;
    throw err;
  }
  if (transfer.status !== 'READY_FOR_TRANSFER' && !transfer.isRecoveryTransfer) {
    const err = new Error(
      `Transfer must be accepted and confirmed (READY_FOR_TRANSFER) before execution. Current status: ${transfer.status}.`
    );
    err.statusCode = 409;
    throw err;
  }
  if (transfer.expiresAt && new Date(transfer.expiresAt) < new Date()) {
    transfer.status = 'EXPIRED';
    await transfer.save();
    const err = new Error('Ownership transfer request has expired.');
    err.statusCode = 410;
    throw err;
  }

  const recipient = transfer.newOwnerId
    ? await User.findById(transfer.newOwnerId)
    : await User.findOne({ email: transfer.recipientEmail });
  if (!recipient) {
    const err = new Error('Recipient user account must exist before executing ownership transfer.');
    err.statusCode = 400;
    throw err;
  }

  const prevOwner = await User.findById(transfer.currentOwnerId);
  if (!prevOwner) {
    const err = new Error('Current owner record not found.');
    err.statusCode = 404;
    throw err;
  }

  // Execute ownership role swap preserving Tenant ID, branches, members, billing, and audit history
  const prevRole = prevOwner.role;
  const recipientPrevRole = recipient.role;

  prevOwner.role = transfer.previousOwnerNextRole === 'INACTIVE' ? 'GYM_ADMIN' : transfer.previousOwnerNextRole;
  if (transfer.previousOwnerNextRole === 'INACTIVE') {
    prevOwner.status = 'INACTIVE';
  }
  prevOwner.tokenVersion = Number(prevOwner.tokenVersion || 0) + 1;
  await prevOwner.save();

  recipient.tenantId = transfer.tenantId;
  recipient.role = 'GYM_OWNER';
  recipient.status = 'ACTIVE';
  recipient.tokenVersion = Number(recipient.tokenVersion || 0) + 1;
  await recipient.save();

  invalidateAuthUserCache(prevOwner._id);
  invalidateAuthUserCache(recipient._id);

  transfer.newOwnerId = recipient._id;
  transfer.status = 'COMPLETED';
  transfer.executedBy = actorUser._id;
  transfer.completedAt = new Date();
  transfer.timeline.push({
    action: 'COMPLETED',
    actorUserId: actorUser._id,
    note: reason || `Transferred ownership to ${recipient.email}`,
  });
  await transfer.save();

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'OWNERSHIP_TRANSFER',
    action: 'OWNERSHIP_TRANSFER_COMPLETED',
    targetEntity: 'Tenant',
    targetId: transfer.tenantId,
    tenantId: transfer.tenantId,
    previousState: { ownerId: String(prevOwner._id), ownerRole: prevRole, recipientRole: recipientPrevRole },
    newState: { ownerId: String(recipient._id), ownerRole: 'GYM_OWNER', previousOwnerNextRole: transfer.previousOwnerNextRole },
    reason: reason || transfer.reason,
    severity: 'CRITICAL',
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });

  return transfer;
}

// ============================================================================
// PO-12 — CONTROLLED CUSTOMER OFFBOARDING
// ============================================================================

async function listOffboardings({ tenantId = null, stage = null } = {}) {
  const filter = {};
  if (tenantId) filter.tenantId = tenantId;
  if (stage) filter.stage = stage;
  return CustomerOffboarding.find(filter)
    .populate('tenantId', 'name slug status')
    .populate('initiatedBy', 'name email')
    .populate('exportJobId', 'exportId status expiresAt')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
}

async function initiateOffboarding({
  tenantId,
  reason,
  requestedTerminationDate = null,
  retentionDays = 90,
  actorUser,
  req = null,
}) {
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    const err = new Error('Gym tenant not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!String(reason || '').trim()) {
    const err = new Error('Offboarding reason is required.');
    err.statusCode = 400;
    throw err;
  }

  const [branchesCount, membersCount, employeesCount, devicesCount, sub, unpaidInvoices] = await Promise.all([
    Branch.countDocuments({ tenantId: tenant._id }),
    ClientProfile.countDocuments({ tenantId: tenant._id }),
    Employee.countDocuments({ tenantId: tenant._id }),
    BiometricDevice.countDocuments({ tenantId: tenant._id }),
    SaasSubscription.findOne({ tenantId: tenant._id }).sort({ createdAt: -1 }).lean(),
    SaasInvoice.find({ tenantId: tenant._id, status: { $in: ['PENDING', 'OVERDUE', 'PAST_DUE'] } })
      .select('totalAmount')
      .lean(),
  ]);

  const outstandingBalance = unpaidInvoices.reduce((s, i) => s + Number(i.totalAmount || 0), 0);
  const retentionExpiresAt = new Date(Date.now() + Math.max(30, Number(retentionDays) || 90) * 86400000);

  const record = await CustomerOffboarding.create({
    tenantId: tenant._id,
    stage: 'INITIATED',
    reason: String(reason).trim(),
    requestedTerminationDate: requestedTerminationDate ? new Date(requestedTerminationDate) : null,
    retentionExpiresAt,
    snapshot: {
      branchesCount,
      membersCount,
      employeesCount,
      devicesCount,
      subscriptionStatus: sub?.status || 'NONE',
      outstandingBalance,
      previousTenantStatus: tenant.status || 'ACTIVE',
    },
    initiatedBy: actorUser._id,
    timeline: [{ stage: 'INITIATED', actorUserId: actorUser._id, note: String(reason).trim() }],
  });

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'OFFBOARDING',
    action: 'OFFBOARDING_INITIATED',
    targetEntity: 'CustomerOffboarding',
    targetId: record._id,
    tenantId: tenant._id,
    newState: { stage: 'INITIATED', snapshot: record.snapshot },
    reason,
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });

  return record;
}

async function advanceOffboardingStage({ offboardingId, nextStage, note = '', actorUser, req = null }) {
  const rec = await CustomerOffboarding.findById(offboardingId);
  if (!rec) {
    const err = new Error('Offboarding record not found.');
    err.statusCode = 404;
    throw err;
  }
  const allowedNext = ALLOWED_OFFBOARDING_TRANSITIONS[rec.stage] || [];
  if (!allowedNext.includes(nextStage)) {
    const err = new Error(`Invalid offboarding transition: ${rec.stage} → ${nextStage}.`);
    err.statusCode = 400;
    throw err;
  }
  if (rec.retentionHold && nextStage === 'COMPLETED') {
    const err = new Error('Cannot complete offboarding while a legal/retention hold is active.');
    err.statusCode = 409;
    throw err;
  }

  const prevStage = rec.stage;
  const tenantDoc = await Tenant.findById(rec.tenantId).select('status').lean();
  if (!rec.snapshot.previousTenantStatus && tenantDoc?.status) {
    rec.snapshot.previousTenantStatus = tenantDoc.status;
  }
  rec.stage = nextStage;
  if (nextStage === 'COMPLETED') rec.completedAt = new Date();
  if (nextStage === 'CANCELLED') rec.cancelledAt = new Date();
  if (nextStage === 'RESTORED') rec.restoredAt = new Date();
  rec.timeline.push({ stage: nextStage, actorUserId: actorUser._id, note });
  await rec.save();

  // Safely update Tenant status without deleting financial/attendance records
  if (nextStage === 'RESTRICTED') {
    await Tenant.findByIdAndUpdate(rec.tenantId, { status: 'SUSPENDED' });
  } else if (nextStage === 'ARCHIVED') {
    await Tenant.findByIdAndUpdate(rec.tenantId, { status: 'ARCHIVED' });
  } else if (nextStage === 'RESTORED' || nextStage === 'CANCELLED') {
    const restoreStatus = rec.snapshot.previousTenantStatus || 'ACTIVE';
    await Tenant.findByIdAndUpdate(rec.tenantId, { status: restoreStatus });
  }

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'OFFBOARDING',
    action: `OFFBOARDING_${nextStage}`,
    targetEntity: 'CustomerOffboarding',
    targetId: rec._id,
    tenantId: rec.tenantId,
    previousState: { stage: prevStage },
    newState: { stage: nextStage },
    reason: note,
    severity: nextStage === 'ARCHIVED' || nextStage === 'COMPLETED' ? 'CRITICAL' : 'SENSITIVE',
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });

  return rec;
}

async function toggleRetentionHold({ offboardingId, hold, reason = '', actorUser, req = null }) {
  const rec = await CustomerOffboarding.findById(offboardingId);
  if (!rec) {
    const err = new Error('Offboarding record not found.');
    err.statusCode = 404;
    throw err;
  }
  rec.retentionHold = Boolean(hold);
  rec.retentionHoldReason = hold ? String(reason).trim() : '';
  rec.timeline.push({
    stage: rec.stage,
    actorUserId: actorUser._id,
    note: hold ? `Retention hold enabled: ${reason}` : `Retention hold removed: ${reason}`,
  });
  await rec.save();

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'OFFBOARDING',
    action: hold ? 'RETENTION_HOLD_ENABLED' : 'RETENTION_HOLD_REMOVED',
    targetEntity: 'CustomerOffboarding',
    targetId: rec._id,
    tenantId: rec.tenantId,
    newState: { retentionHold: rec.retentionHold, retentionHoldReason: rec.retentionHoldReason },
    reason,
    req,
  });

  return rec;
}

// ============================================================================
// PO-13 — AUTHORIZED FULL-TENANT DATA EXPORT
// ============================================================================

async function listTenantExportJobs({ tenantId = null } = {}) {
  const filter = tenantId ? { tenantId } : {};
  return TenantExportJob.find(filter)
    .populate('tenantId', 'name slug')
    .populate('requestedBy', 'name email')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
}

async function createTenantExportJob({
  tenantId,
  datasets = EXPORTABLE_DATASETS,
  format = 'JSON',
  purpose,
  actorUser,
  req = null,
}) {
  const tenant = await Tenant.findById(tenantId).lean();
  if (!tenant) {
    const err = new Error('Gym tenant not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!String(purpose || '').trim()) {
    const err = new Error('Export purpose is required.');
    err.statusCode = 400;
    throw err;
  }

  const selected = (Array.isArray(datasets) ? datasets : EXPORTABLE_DATASETS).filter((d) =>
    EXPORTABLE_DATASETS.includes(d)
  );
  const recordCounts = {};
  if (selected.includes('tenant')) recordCounts.tenant = 1;
  if (selected.includes('branches')) recordCounts.branches = await Branch.countDocuments({ tenantId });
  if (selected.includes('members')) recordCounts.members = await ClientProfile.countDocuments({ tenantId });
  if (selected.includes('employees')) recordCounts.employees = await Employee.countDocuments({ tenantId });
  const totalRecords = Object.values(recordCounts).reduce((s, n) => s + Number(n || 0), 0);

  const exportId = `exp_${new Date().toISOString().replace(/[:.]/g, '-')}_${crypto.randomBytes(3).toString('hex')}`;
  const manifestHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ exportId, tenantId: String(tenantId), selected, recordCounts }))
    .digest('hex');

  const s3Cfg = s3BackupAdapter.getS3BackupConfig();
  const job = await TenantExportJob.create({
    exportId,
    tenantId,
    status: s3Cfg.configured ? 'PENDING' : 'STORAGE_REQUIRED',
    format: ['JSON', 'CSV', 'ZIP'].includes(format) ? format : 'JSON',
    datasets: selected,
    purpose: String(purpose).trim(),
    requestedBy: actorUser._id,
    storageTarget: s3Cfg.configured ? 'S3_OBJECT_STORAGE' : 'NONE',
    manifest: {
      schemaVersion: '1.0',
      recordCounts,
      totalRecords,
      sha256Checksum: manifestHash,
      excludedCategories: EXCLUDED_EXPORT_FIELDS,
      generatedAt: new Date(),
    },
    failureReason: s3Cfg.configured
      ? ''
      : 'Durable private object storage is not configured; archive generation deferred to avoid ephemeral public storage.',
  });

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'DATA_EXPORT',
    action: 'TENANT_EXPORT_REQUESTED',
    targetEntity: 'TenantExportJob',
    targetId: job._id,
    tenantId,
    newState: { exportId, format: job.format, datasets: selected, status: job.status, totalRecords },
    reason: purpose,
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });

  return job;
}

// ============================================================================
// PO-23 — SAAS DISCOUNT & COUPON MANAGEMENT
// ============================================================================

async function listCoupons({ status = null } = {}) {
  const filter = status ? { status } : {};
  return SaasCoupon.find(filter).sort({ createdAt: -1 }).lean();
}

async function createCoupon({ payload = {}, actorUser, req = null }) {
  const code = String(payload.code || '').trim().toUpperCase();
  if (!code || !/^[A-Z0-9_-]{3,32}$/.test(code)) {
    const err = new Error('Coupon code must be 3–32 uppercase letters, numbers, underscores, or hyphens.');
    err.statusCode = 400;
    throw err;
  }
  const discountType = payload.discountType === 'FIXED' ? 'FIXED' : 'PERCENTAGE';
  const discountValue = Number(payload.discountValue);
  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    const err = new Error('Discount value must be greater than zero.');
    err.statusCode = 400;
    throw err;
  }
  if (discountType === 'PERCENTAGE' && discountValue > 100) {
    const err = new Error('Percentage discount cannot exceed 100%.');
    err.statusCode = 400;
    throw err;
  }

  const coupon = await SaasCoupon.create({
    code,
    name: String(payload.name || code).trim(),
    description: String(payload.description || '').trim(),
    discountType,
    discountValue,
    maxDiscountAmount: payload.maxDiscountAmount ? Number(payload.maxDiscountAmount) : null,
    minPurchaseAmount: Math.max(0, Number(payload.minPurchaseAmount || 0)),
    eligiblePlanIds: Array.isArray(payload.eligiblePlanIds) ? payload.eligiblePlanIds : [],
    eligibleBillingIntervals: Array.isArray(payload.eligibleBillingIntervals) ? payload.eligibleBillingIntervals : [],
    eligibleTenantIds: Array.isArray(payload.eligibleTenantIds) ? payload.eligibleTenantIds : [],
    newCustomersOnly: Boolean(payload.newCustomersOnly),
    existingCustomersOnly: Boolean(payload.existingCustomersOnly),
    firstPurchaseOnly: Boolean(payload.firstPurchaseOnly),
    allowRenewals: payload.allowRenewals !== false,
    maxTotalRedemptions: payload.maxTotalRedemptions ? Number(payload.maxTotalRedemptions) : null,
    maxRedemptionsPerGym: Math.max(1, Number(payload.maxRedemptionsPerGym || 1)),
    startsAt: payload.startsAt ? new Date(payload.startsAt) : null,
    expiresAt: payload.expiresAt ? new Date(payload.expiresAt) : null,
    status: payload.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    createdBy: actorUser._id,
    updatedBy: actorUser._id,
  });

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'SAAS_COUPONS',
    action: 'COUPON_CREATED',
    targetEntity: 'SaasCoupon',
    targetId: coupon._id,
    newState: { code: coupon.code, discountType, discountValue, status: coupon.status },
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });

  return coupon;
}

async function validateAndQuoteCoupon({
  code,
  amount,
  planId = null,
  billingInterval = null,
  tenantId = null,
  isRenewal = false,
  now = new Date(),
}) {
  const cleanCode = String(code || '').trim().toUpperCase();
  const baseAmount = Math.max(0, Math.round((Number(amount) || 0) * 100) / 100);
  const coupon = await SaasCoupon.findOne({ code: cleanCode }).lean();
  if (!coupon || coupon.status !== 'ACTIVE') {
    const err = new Error('Coupon code is invalid or inactive.');
    err.statusCode = 400;
    throw err;
  }
  if (coupon.startsAt && new Date(coupon.startsAt) > now) {
    const err = new Error('This coupon is not active yet.');
    err.statusCode = 400;
    throw err;
  }
  if (coupon.expiresAt && new Date(coupon.expiresAt) < now) {
    const err = new Error('This coupon has expired.');
    err.statusCode = 400;
    throw err;
  }
  if (baseAmount < Number(coupon.minPurchaseAmount || 0)) {
    const err = new Error(`Minimum purchase amount for ${coupon.code} is ₹${coupon.minPurchaseAmount}.`);
    err.statusCode = 400;
    throw err;
  }
  if (coupon.eligiblePlanIds?.length > 0) {
    if (!planId || !coupon.eligiblePlanIds.map(String).includes(String(planId))) {
      const err = new Error('This coupon is not eligible for the selected plan.');
      err.statusCode = 400;
      throw err;
    }
  }
  if (coupon.eligibleBillingIntervals?.length > 0) {
    if (!billingInterval || !coupon.eligibleBillingIntervals.includes(String(billingInterval).toUpperCase())) {
      const err = new Error('This coupon is not eligible for the selected billing cycle.');
      err.statusCode = 400;
      throw err;
    }
  }
  if (isRenewal && coupon.allowRenewals === false) {
    const err = new Error('This coupon cannot be used for subscription renewals.');
    err.statusCode = 400;
    throw err;
  }
  if (coupon.maxTotalRedemptions && coupon.redemptionCount >= coupon.maxTotalRedemptions) {
    const err = new Error('This coupon has reached its maximum redemption limit.');
    err.statusCode = 400;
    throw err;
  }
  if (tenantId) {
    if (coupon.eligibleTenantIds?.length > 0 && !coupon.eligibleTenantIds.map(String).includes(String(tenantId))) {
      const err = new Error('This coupon is not eligible for this gym.');
      err.statusCode = 400;
      throw err;
    }
    const priorForGym = await SaasCouponRedemption.countDocuments({
      couponId: coupon._id,
      tenantId,
      status: { $in: ['REDEEMED', 'RESERVED'] },
    });
    if (priorForGym >= (coupon.maxRedemptionsPerGym || 1)) {
      const err = new Error('This gym has already used this coupon the maximum number of times.');
      err.statusCode = 400;
      throw err;
    }
    if (coupon.firstPurchaseOnly) {
      const paidCount = await SaasPayment.countDocuments({ tenantId, status: 'CAPTURED', environment: 'LIVE' });
      if (paidCount > 0) {
        const err = new Error('This coupon is valid for first-time purchases only.');
        err.statusCode = 400;
        throw err;
      }
    }
  }

  let rawDiscount =
    coupon.discountType === 'PERCENTAGE'
      ? (baseAmount * coupon.discountValue) / 100
      : coupon.discountValue;
  if (coupon.maxDiscountAmount !== null && coupon.maxDiscountAmount !== undefined) {
    rawDiscount = Math.min(rawDiscount, Number(coupon.maxDiscountAmount));
  }
  const discountAmount = Math.round(Math.max(0, Math.min(baseAmount, rawDiscount)) * 100) / 100;
  const finalAmount = Math.round(Math.max(0, baseAmount - discountAmount) * 100) / 100;

  return {
    couponId: coupon._id,
    code: coupon.code,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue,
    originalAmount: baseAmount,
    discountAmount,
    finalAmount,
  };
}

async function listCouponRedemptions(couponId = null) {
  const filter = couponId ? { couponId } : {};
  return SaasCouponRedemption.find(filter)
    .populate('tenantId', 'name slug')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
}

// ============================================================================
// PO-24 — CHURN ANALYTICS & FAILED-PAYMENT FOLLOW-UP (DUNNING)
// ============================================================================

async function getChurnAnalytics({ months = 6 } = {}) {
  const [subscriptions, livePayments] = await Promise.all([
    SaasSubscription.find({}).select('tenantId status billingInterval planSnapshot createdAt cancelledAt updatedAt').lean(),
    SaasPayment.find({ environment: 'LIVE', status: 'CAPTURED' }).select('amount createdAt').lean(),
  ]);

  const activeSubs = subscriptions.filter((s) => s.status === 'ACTIVE' && Number(s?.planSnapshot?.agreedPrice || 0) > 0);
  const totalSubscribed = new Set(subscriptions.map((s) => String(s.tenantId))).size;
  const activePaying = new Set(activeSubs.map((s) => String(s.tenantId))).size;
  const trialing = new Set(subscriptions.filter((s) => s.status === 'TRIALING').map((s) => String(s.tenantId))).size;
  const cancelled = new Set(subscriptions.filter((s) => s.status === 'CANCELLED').map((s) => String(s.tenantId))).size;
  const expired = new Set(subscriptions.filter((s) => s.status === 'EXPIRED').map((s) => String(s.tenantId))).size;
  const suspended = new Set(subscriptions.filter((s) => s.status === 'SUSPENDED').map((s) => String(s.tenantId))).size;
  const pastDue = new Set(subscriptions.filter((s) => ['PAST_DUE', 'GRACE_PERIOD'].includes(s.status)).map((s) => String(s.tenantId))).size;

  const monthlyValue = (s) => {
    const price = Number(s?.planSnapshot?.agreedPrice || 0);
    if (s.billingInterval === 'ANNUAL') return price / 12;
    if (s.billingInterval === 'HALF_YEARLY') return price / 6;
    if (s.billingInterval === 'QUARTERLY') return price / 3;
    return price;
  };

  const mrr = Math.round(
    subscriptions.filter((s) => s.status === 'ACTIVE').reduce((sum, s) => sum + monthlyValue(s), 0) * 100
  ) / 100;
  const arr = Math.round(mrr * 12 * 100) / 100;
  const lostMrr = Math.round(
    subscriptions
      .filter((s) => ['CANCELLED', 'EXPIRED'].includes(s.status))
      .reduce((sum, s) => sum + monthlyValue(s), 0) * 100
  ) / 100;

  const churnBase = activePaying + cancelled + expired;
  const hasSufficientData = churnBase > 0;
  const customerChurnRate = hasSufficientData
    ? Math.round(((cancelled + expired) / churnBase) * 10000) / 100
    : null;
  const retentionRate = customerChurnRate !== null ? Math.round((100 - customerChurnRate) * 100) / 100 : null;

  return {
    periodMonths: months,
    hasSufficientData,
    sandboxExcluded: true,
    totals: {
      totalSubscribed,
      activePaying,
      trialing,
      cancelled,
      expired,
      suspended,
      pastDue,
      capturedLivePaymentsCount: livePayments.length,
    },
    revenue: {
      mrr,
      arr,
      lostMrr,
      currency: 'INR',
    },
    rates: {
      customerChurnRate,
      retentionRate,
    },
  };
}

async function listFailedPaymentFollowUps() {
  const subs = await SaasSubscription.find({
    status: { $in: ['PAST_DUE', 'GRACE_PERIOD', 'SUSPENDED'] },
  })
    .populate('tenantId', 'name slug contactEmail contactPhone status')
    .populate('planId', 'name')
    .sort({ updatedAt: -1 })
    .limit(100)
    .lean();

  const failedPayments = await SaasPayment.find({
    status: { $in: ['FAILED', 'PENDING'] },
    environment: { $ne: 'SANDBOX' },
  })
    .populate('tenantId', 'name slug contactEmail')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  return {
    subscriptionsAtRisk: subs,
    failedPayments,
  };
}

async function getDunningPolicy() {
  let policy = await DunningPolicy.findOne({ key: 'GLOBAL_DEFAULT' }).lean();
  if (!policy) {
    policy = await DunningPolicy.create({ key: 'GLOBAL_DEFAULT' });
    policy = policy.toObject();
  }
  return policy;
}

async function updateDunningPolicy({ payload = {}, actorUser, req = null }) {
  const updated = await DunningPolicy.findOneAndUpdate(
    { key: 'GLOBAL_DEFAULT' },
    {
      $set: {
        reminderDaysAfterFailure: Array.isArray(payload.reminderDaysAfterFailure)
          ? payload.reminderDaysAfterFailure.map(Number).filter((n) => n >= 0)
          : [1, 3, 7],
        gracePeriodReminderDaysBeforeExpiry: Array.isArray(payload.gracePeriodReminderDaysBeforeExpiry)
          ? payload.gracePeriodReminderDaysBeforeExpiry.map(Number).filter((n) => n >= 0)
          : [3, 1],
        maxFollowUpAttempts: Math.max(1, Math.min(12, Number(payload.maxFollowUpAttempts || 4))),
        channels: Array.isArray(payload.channels) && payload.channels.length > 0 ? payload.channels : ['EMAIL'],
        escalateAfterAttempts: Math.max(1, Math.min(12, Number(payload.escalateAfterAttempts || 3))),
        autoSuspendAfterGraceDays: Boolean(payload.autoSuspendAfterGraceDays),
        updatedBy: actorUser._id,
      },
    },
    { upsert: true, new: true }
  );

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'DUNNING',
    action: 'DUNNING_POLICY_UPDATED',
    targetEntity: 'DunningPolicy',
    targetId: updated._id,
    newState: updated.toObject(),
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });

  return updated;
}

// ============================================================================
// PO-30 — FEATURE CONFIGURATION HISTORY & ROLLBACK
// ============================================================================

async function recordFeatureConfigVersion({
  scope,
  featureKey = '',
  tenantId = null,
  previousState = null,
  newState = null,
  affectedPlanIds = [],
  affectedGymsCount = 0,
  reason = '',
  rolledBackFromVersion = null,
  actorUser = null,
}) {
  const latest = await FeatureConfigVersion.findOne({}).sort({ versionNumber: -1 }).select('versionNumber').lean();
  const nextVersion = (latest?.versionNumber || 0) + 1;
  return FeatureConfigVersion.create({
    versionNumber: nextVersion,
    scope,
    featureKey,
    tenantId,
    affectedPlanIds,
    previousState,
    newState,
    affectedGymsCount,
    reason,
    rolledBackFromVersion,
    changedBy: actorUser?._id || null,
    changedByName: actorUser?.name || '',
    status: 'APPLIED',
  });
}

async function listFeatureConfigVersions({ featureKey = null, tenantId = null } = {}) {
  const filter = {};
  if (featureKey) filter.featureKey = String(featureKey).toUpperCase();
  if (tenantId) filter.tenantId = tenantId;
  return FeatureConfigVersion.find(filter)
    .populate('tenantId', 'name slug')
    .sort({ versionNumber: -1 })
    .limit(100)
    .lean();
}

async function rollbackFeatureConfigVersion({ versionNumber, reason, actorUser, req = null }) {
  const target = await FeatureConfigVersion.findOne({ versionNumber: Number(versionNumber) }).lean();
  if (!target) {
    const err = new Error(`Feature configuration version ${versionNumber} not found.`);
    err.statusCode = 404;
    throw err;
  }
  if (!String(reason || '').trim()) {
    const err = new Error('Rollback reason is required.');
    err.statusCode = 400;
    throw err;
  }

  let currentDoc = null;
  if (target.scope === 'GLOBAL_FEATURE' && target.featureKey) {
    currentDoc = await SaasFeature.findOne({ key: target.featureKey });
    if (!currentDoc) {
      const err = new Error(`Target feature ${target.featureKey} no longer exists; rollback aborted.`);
      err.statusCode = 404;
      throw err;
    }
    if (target.previousState && typeof target.previousState === 'object') {
      if (target.previousState.isActive !== undefined) {
        currentDoc.isActive = Boolean(target.previousState.isActive);
      }
      currentDoc.updatedBy = actorUser._id;
      await currentDoc.save();
    }
  } else {
    const err = new Error(`Rollback for scope ${target.scope} requires manual target verification.`);
    err.statusCode = 400;
    throw err;
  }

  // Create a NEW version entry rather than erasing history
  const rollbackVersion = await recordFeatureConfigVersion({
    scope: 'ROLLBACK',
    featureKey: target.featureKey,
    tenantId: target.tenantId,
    previousState: target.newState,
    newState: target.previousState,
    reason: `Rollback to v${target.versionNumber}: ${reason}`,
    rolledBackFromVersion: target.versionNumber,
    actorUser,
  });

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'FEATURE_GOVERNANCE',
    action: 'FEATURE_CONFIG_ROLLED_BACK',
    targetEntity: 'FeatureConfigVersion',
    targetId: rollbackVersion._id,
    tenantId: target.tenantId,
    previousState: target.newState,
    newState: target.previousState,
    reason,
    severity: 'CRITICAL',
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });

  return rollbackVersion;
}

module.exports = {
  // PO-11
  listOwnershipTransfers,
  initiateOwnershipTransfer,
  cancelOwnershipTransfer,
  executeOwnershipTransfer,
  // PO-12
  listOffboardings,
  initiateOffboarding,
  advanceOffboardingStage,
  toggleRetentionHold,
  // PO-13
  EXPORTABLE_DATASETS,
  EXCLUDED_EXPORT_FIELDS,
  listTenantExportJobs,
  createTenantExportJob,
  // PO-23
  listCoupons,
  createCoupon,
  validateAndQuoteCoupon,
  listCouponRedemptions,
  // PO-24
  getChurnAnalytics,
  listFailedPaymentFollowUps,
  getDunningPolicy,
  updateDunningPolicy,
  // PO-30
  recordFeatureConfigVersion,
  listFeatureConfigVersions,
  rollbackFeatureConfigVersion,
};
