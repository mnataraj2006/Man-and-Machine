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
const DunningNotification = require('../models/DunningNotification');
const { invalidateAuthUserCache } = require('../middleware/authMiddleware');
const { recordDurablePlatformAudit } = require('./durablePlatformAuditService');
const { isPlatformRole } = require('../utils/platformPermissions');
const { runWithOptionalTransaction } = require('../utils/membershipSync');
const { invalidateEntitlementCache } = require('./saasUsageEntitlementService');
const s3BackupAdapter = require('./s3BackupAdapter');
const tenantExportPipeline = require('./tenantExportPipeline');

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
  actorUser,
  req = null,
}) {
  return _createOwnershipTransfer({
    tenantId,
    recipientEmail,
    recipientName,
    previousOwnerNextRole,
    reason,
    isRecoveryTransfer: false,
    actorUser,
    req,
  });
}

async function initiateRecoveryOwnershipTransfer({
  tenantId,
  recipientEmail,
  recipientName = '',
  previousOwnerNextRole = 'INACTIVE',
  reason,
  actorUser,
  req = null,
}) {
  if (!String(reason || '').trim() || String(reason).trim().length < 10) {
    const err = new Error('Recovery ownership transfer requires a detailed reason (at least 10 characters).');
    err.statusCode = 400;
    throw err;
  }
  return _createOwnershipTransfer({
    tenantId,
    recipientEmail,
    recipientName,
    previousOwnerNextRole,
    reason,
    isRecoveryTransfer: true,
    actorUser,
    req,
  });
}

async function _createOwnershipTransfer({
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

  const allowedNextRoles = ['GYM_ADMIN', 'ADMIN', 'MANAGER', 'INACTIVE'];
  if (!allowedNextRoles.includes(previousOwnerNextRole)) {
    const err = new Error('Invalid previousOwnerNextRole.');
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
  if (String(currentOwner.email || '').toLowerCase() === cleanEmail) {
    const err = new Error('Recipient cannot be the current registered owner.');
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
    action: isRecoveryTransfer ? 'OWNERSHIP_TRANSFER_RECOVERY_INITIATED' : 'OWNERSHIP_TRANSFER_INITIATED',
    targetEntity: 'OwnershipTransfer',
    targetId: transfer._id,
    tenantId: tenant._id,
    newState: { recipientEmail: cleanEmail, previousOwnerNextRole, status: transfer.status, isRecoveryTransfer },
    reason,
    severity: isRecoveryTransfer ? 'CRITICAL' : 'SENSITIVE',
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });

  return transfer;
}

async function acceptOwnershipTransfer({ transferId, actorUser, req = null }) {
  const transfer = await OwnershipTransfer.findById(transferId);
  if (!transfer) {
    const err = new Error('Ownership transfer not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!['AWAITING_RECIPIENT_ACCEPTANCE', 'AWAITING_CONFIRMATION'].includes(transfer.status)) {
    const err = new Error(`Transfer cannot be accepted in status ${transfer.status}.`);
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
  if (isPlatformRole(actorUser.role)) {
    const err = new Error('Platform staff accounts cannot accept gym ownership.');
    err.statusCode = 403;
    throw err;
  }
  if (String(actorUser.email || '').trim().toLowerCase() !== String(transfer.recipientEmail).toLowerCase()) {
    const err = new Error('Only the designated recipient can accept this ownership transfer.');
    err.statusCode = 403;
    throw err;
  }
  if (actorUser.tenantId && String(actorUser.tenantId) !== String(transfer.tenantId)) {
    const err = new Error('Recipient belongs to another unrelated gym tenant.');
    err.statusCode = 403;
    throw err;
  }

  transfer.newOwnerId = actorUser._id;
  transfer.recipientAcceptedAt = new Date();
  transfer.status = transfer.currentOwnerConfirmedAt ? 'READY_FOR_TRANSFER' : 'AWAITING_CONFIRMATION';
  transfer.timeline.push({
    action: 'RECIPIENT_ACCEPTED',
    actorUserId: actorUser._id,
    note: `Accepted by ${actorUser.email}`,
  });
  await transfer.save();

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'OWNERSHIP_TRANSFER',
    action: 'OWNERSHIP_TRANSFER_RECIPIENT_ACCEPTED',
    targetEntity: 'OwnershipTransfer',
    targetId: transfer._id,
    tenantId: transfer.tenantId,
    newState: { status: transfer.status, recipientAcceptedAt: transfer.recipientAcceptedAt },
    req,
  });
  return transfer;
}

async function confirmOwnershipTransfer({ transferId, actorUser, req = null }) {
  const transfer = await OwnershipTransfer.findById(transferId);
  if (!transfer) {
    const err = new Error('Ownership transfer not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!['AWAITING_RECIPIENT_ACCEPTANCE', 'AWAITING_CONFIRMATION'].includes(transfer.status)) {
    const err = new Error(`Transfer cannot be confirmed in status ${transfer.status}.`);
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
  if (String(actorUser._id) !== String(transfer.currentOwnerId)) {
    const err = new Error('Only the current registered gym owner can confirm this transfer.');
    err.statusCode = 403;
    throw err;
  }

  transfer.currentOwnerConfirmedAt = new Date();
  transfer.status = transfer.recipientAcceptedAt ? 'READY_FOR_TRANSFER' : 'AWAITING_RECIPIENT_ACCEPTANCE';
  transfer.timeline.push({
    action: 'CURRENT_OWNER_CONFIRMED',
    actorUserId: actorUser._id,
    note: `Confirmed by ${actorUser.email}`,
  });
  await transfer.save();

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'OWNERSHIP_TRANSFER',
    action: 'OWNERSHIP_TRANSFER_OWNER_CONFIRMED',
    targetEntity: 'OwnershipTransfer',
    targetId: transfer._id,
    tenantId: transfer.tenantId,
    newState: { status: transfer.status, currentOwnerConfirmedAt: transfer.currentOwnerConfirmedAt },
    req,
  });
  return transfer;
}

async function rejectOwnershipTransfer({ transferId, reason = 'Rejected', actorUser, req = null }) {
  const transfer = await OwnershipTransfer.findById(transferId);
  if (!transfer) {
    const err = new Error('Ownership transfer not found.');
    err.statusCode = 404;
    throw err;
  }
  if (['COMPLETED', 'CANCELLED', 'REJECTED', 'EXPIRED'].includes(transfer.status)) {
    const err = new Error(`Cannot reject transfer in status ${transfer.status}.`);
    err.statusCode = 409;
    throw err;
  }
  const isOwner = String(actorUser._id) === String(transfer.currentOwnerId);
  const isRecipient =
    String(actorUser.email || '').trim().toLowerCase() === String(transfer.recipientEmail).toLowerCase();
  if (!isOwner && !isRecipient && !isPlatformRole(actorUser.role)) {
    const err = new Error('Not authorized to reject this ownership transfer.');
    err.statusCode = 403;
    throw err;
  }
  transfer.status = 'REJECTED';
  transfer.failureReason = String(reason || 'Rejected').slice(0, 400);
  transfer.timeline.push({ action: 'REJECTED', actorUserId: actorUser._id, note: transfer.failureReason });
  await transfer.save();

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'OWNERSHIP_TRANSFER',
    action: 'OWNERSHIP_TRANSFER_REJECTED',
    targetEntity: 'OwnershipTransfer',
    targetId: transfer._id,
    tenantId: transfer.tenantId,
    newState: { status: 'REJECTED' },
    reason: transfer.failureReason,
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
  const result = await runWithOptionalTransaction(async (session) => {
    const queryOpts = session ? { session } : {};
    const transfer = await OwnershipTransfer.findById(transferId, null, queryOpts);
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
    if (transfer.expiresAt && new Date(transfer.expiresAt) < new Date()) {
      transfer.status = 'EXPIRED';
      await transfer.save(queryOpts);
      const err = new Error('Ownership transfer request has expired.');
      err.statusCode = 410;
      throw err;
    }
    if (!transfer.isRecoveryTransfer && (transfer.status !== 'READY_FOR_TRANSFER' || !transfer.recipientAcceptedAt || !transfer.currentOwnerConfirmedAt)) {
      const err = new Error(
        `Transfer must be accepted by recipient and confirmed by current owner (READY_FOR_TRANSFER) before execution. Current status: ${transfer.status}.`
      );
      err.statusCode = 409;
      throw err;
    }

    // Atomic status transition guard to prevent concurrent double-execution
    const locked = await OwnershipTransfer.findOneAndUpdate(
      { _id: transfer._id, status: transfer.isRecoveryTransfer ? { $in: ['READY_FOR_TRANSFER'] } : 'READY_FOR_TRANSFER' },
      { $set: { status: 'COMPLETED', executedBy: actorUser._id, completedAt: new Date() } },
      { returnDocument: 'after', ...queryOpts }
    );
    if (!locked) {
      const err = new Error('Ownership transfer is already being executed or is no longer ready.');
      err.statusCode = 409;
      throw err;
    }

    // Revalidate recipient eligibility and current ownership at execution time
    const recipient = locked.newOwnerId
      ? await User.findById(locked.newOwnerId, null, queryOpts)
      : await User.findOne({ email: locked.recipientEmail }, null, queryOpts);
    if (!recipient) {
      const err = new Error('Recipient user account must exist before executing ownership transfer.');
      err.statusCode = 400;
      throw err;
    }
    if (isPlatformRole(recipient.role)) {
      const err = new Error('Platform staff accounts cannot be assigned as gym owners.');
      err.statusCode = 400;
      throw err;
    }
    if (recipient.tenantId && String(recipient.tenantId) !== String(locked.tenantId)) {
      const err = new Error('Recipient belongs to another unrelated gym tenant.');
      err.statusCode = 403;
      throw err;
    }

    const prevOwner = await User.findById(locked.currentOwnerId, null, queryOpts);
    if (!prevOwner) {
      const err = new Error('Current owner record not found.');
      err.statusCode = 404;
      throw err;
    }

    const prevRole = prevOwner.role;
    const recipientPrevRole = recipient.role;

    prevOwner.role = locked.previousOwnerNextRole === 'INACTIVE' ? 'GYM_ADMIN' : locked.previousOwnerNextRole;
    if (locked.previousOwnerNextRole === 'INACTIVE') {
      prevOwner.status = 'INACTIVE';
    }
    prevOwner.tokenVersion = Number(prevOwner.tokenVersion || 0) + 1;
    await prevOwner.save(queryOpts);

    recipient.tenantId = locked.tenantId;
    recipient.role = 'GYM_OWNER';
    recipient.status = 'ACTIVE';
    recipient.tokenVersion = Number(recipient.tokenVersion || 0) + 1;
    await recipient.save(queryOpts);

    locked.newOwnerId = recipient._id;
    locked.timeline.push({
      action: 'COMPLETED',
      actorUserId: actorUser._id,
      note: reason || `Transferred ownership to ${recipient.email}`,
    });
    await locked.save(queryOpts);

    await recordDurablePlatformAudit({
      actorUserId: actorUser._id,
      actorName: actorUser.name,
      actorRole: actorUser.role,
      module: 'OWNERSHIP_TRANSFER',
      action: 'OWNERSHIP_TRANSFER_COMPLETED',
      targetEntity: 'Tenant',
      targetId: locked.tenantId,
      tenantId: locked.tenantId,
      previousState: { ownerId: String(prevOwner._id), ownerRole: prevRole, recipientRole: recipientPrevRole },
      newState: { ownerId: String(recipient._id), ownerRole: 'GYM_OWNER', previousOwnerNextRole: locked.previousOwnerNextRole },
      reason: reason || locked.reason,
      severity: 'CRITICAL',
      stepUpVerified: Boolean(req?.stepUpVerified),
      req,
      session,
    });

    return { transfer: locked, prevOwnerId: prevOwner._id, recipientId: recipient._id };
  });

  invalidateAuthUserCache(result.prevOwnerId);
  invalidateAuthUserCache(result.recipientId);
  return result.transfer;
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
  return runWithOptionalTransaction(async (session) => {
    const queryOpts = session ? { session } : {};
    const rec = await CustomerOffboarding.findById(offboardingId, null, queryOpts);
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
    const tenantDoc = await Tenant.findById(rec.tenantId, null, queryOpts).select('status').lean();
    if (!rec.snapshot.previousTenantStatus && tenantDoc?.status) {
      rec.snapshot.previousTenantStatus = tenantDoc.status;
    }
    if (
      ['RESTRICTED', 'ARCHIVED'].includes(nextStage) &&
      rec.requestedTerminationDate &&
      new Date(rec.requestedTerminationDate) > new Date()
    ) {
      const err = new Error(
        `Cannot move offboarding to ${nextStage} before scheduled termination date (${new Date(rec.requestedTerminationDate).toISOString().slice(0, 10)}).`
      );
      err.statusCode = 409;
      throw err;
    }
    if (['RESTRICTED', 'ARCHIVED'].includes(nextStage) && rec.exportJobId) {
      const linkedExport = await TenantExportJob.findById(rec.exportJobId, null, queryOpts).select('status').lean();
      if (!linkedExport || linkedExport.status !== 'READY') {
        const err = new Error(
          `Required customer data export is not READY (current status: ${linkedExport?.status || 'MISSING'}). Complete the export before ${nextStage}.`
        );
        err.statusCode = 409;
        throw err;
      }
    }
    rec.stage = nextStage;
    if (nextStage === 'COMPLETED') rec.completedAt = new Date();
    if (nextStage === 'CANCELLED') rec.cancelledAt = new Date();
    if (nextStage === 'RESTORED') rec.restoredAt = new Date();
    rec.timeline.push({ stage: nextStage, actorUserId: actorUser._id, note });
    await rec.save(queryOpts);

    // Safely update Tenant status without deleting financial/attendance records
    if (nextStage === 'RESTRICTED') {
      await Tenant.findByIdAndUpdate(rec.tenantId, { status: 'SUSPENDED' }, queryOpts);
    } else if (nextStage === 'ARCHIVED') {
      await Tenant.findByIdAndUpdate(rec.tenantId, { status: 'ARCHIVED' }, queryOpts);
    } else if (nextStage === 'RESTORED' || nextStage === 'CANCELLED') {
      const restoreStatus = rec.snapshot.previousTenantStatus || 'ACTIVE';
      await Tenant.findByIdAndUpdate(rec.tenantId, { status: restoreStatus }, queryOpts);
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
      newState: { stage: nextStage, previousTenantStatus: rec.snapshot.previousTenantStatus },
      reason: note,
      severity: nextStage === 'ARCHIVED' || nextStage === 'COMPLETED' ? 'CRITICAL' : 'SENSITIVE',
      stepUpVerified: Boolean(req?.stepUpVerified),
      req,
      session,
    });

    return rec;
  });
}

async function toggleRetentionHold({ offboardingId, hold, reason = '', actorUser, req = null }) {
  const rec = await CustomerOffboarding.findById(offboardingId);
  if (!rec) {
    const err = new Error('Offboarding record not found.');
    err.statusCode = 404;
    throw err;
  }
  const cleanReason = String(reason || '').trim();
  if (!hold && cleanReason.length < 5) {
    const err = new Error('Removing a legal/retention hold requires a clear justification (at least 5 characters).');
    err.statusCode = 400;
    throw err;
  }
  rec.retentionHold = Boolean(hold);
  rec.retentionHoldReason = hold ? cleanReason : '';
  rec.timeline.push({
    stage: rec.stage,
    actorUserId: actorUser._id,
    note: hold ? `Retention hold enabled: ${cleanReason}` : `Retention hold removed: ${cleanReason}`,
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
    reason: cleanReason,
    severity: hold ? 'SENSITIVE' : 'CRITICAL',
    stepUpVerified: Boolean(req?.stepUpVerified),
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
  let job = await TenantExportJob.create({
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

  // When private S3-compatible object storage is configured, enqueue background export job
  // instead of executing archive generation synchronously in the HTTP request
  if (s3Cfg.configured) {
    const { enqueueTenantExportBackground } = require('./platformPhase3OpsService');
    const enq = await enqueueTenantExportBackground(exportId);
    if (enq.queued) {
      job = await TenantExportJob.findOne({ exportId });
    }
  }

  return job;
}

async function retryTenantExportJob({ exportId, actorUser, req = null }) {
  const existing = await TenantExportJob.findOne({ exportId });
  if (!existing) {
    const err = new Error('Export job not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!['FAILED', 'STORAGE_REQUIRED', 'PENDING'].includes(existing.status)) {
    const err = new Error(`Export job cannot be retried in status ${existing.status}.`);
    err.statusCode = 409;
    throw err;
  }
  const s3Cfg = s3BackupAdapter.getS3BackupConfig();
  if (!s3Cfg.configured) {
    existing.status = 'STORAGE_REQUIRED';
    await existing.save();
    return existing;
  }
  existing.status = 'PENDING';
  existing.failureReason = '';
  existing.progressPercent = 0;
  await existing.save();
  const { enqueueTenantExportBackground } = require('./platformPhase3OpsService');
  const enq = await enqueueTenantExportBackground(exportId, { forceNewJobId: true });
  const job = enq.queued ? await TenantExportJob.findOne({ exportId }) : existing;
  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'DATA_EXPORT',
    action: 'TENANT_EXPORT_RETRIED',
    targetEntity: 'TenantExportJob',
    targetId: job._id,
    tenantId: job.tenantId,
    newState: { exportId, status: job.status, queued: enq.queued },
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

async function updateCoupon({ couponId, payload = {}, actorUser, req = null }) {
  const coupon = await SaasCoupon.findById(couponId);
  if (!coupon) {
    const err = new Error('Coupon not found.');
    err.statusCode = 404;
    throw err;
  }
  const prev = {
    name: coupon.name,
    description: coupon.description,
    maxTotalRedemptions: coupon.maxTotalRedemptions,
    maxRedemptionsPerGym: coupon.maxRedemptionsPerGym,
    expiresAt: coupon.expiresAt,
    status: coupon.status,
  };
  if (payload.name !== undefined) coupon.name = String(payload.name).trim();
  if (payload.description !== undefined) coupon.description = String(payload.description).trim();
  if (payload.maxTotalRedemptions !== undefined) {
    coupon.maxTotalRedemptions = payload.maxTotalRedemptions ? Number(payload.maxTotalRedemptions) : null;
  }
  if (payload.maxRedemptionsPerGym !== undefined) {
    coupon.maxRedemptionsPerGym = Math.max(1, Number(payload.maxRedemptionsPerGym));
  }
  if (payload.startsAt !== undefined) coupon.startsAt = payload.startsAt ? new Date(payload.startsAt) : null;
  if (payload.expiresAt !== undefined) coupon.expiresAt = payload.expiresAt ? new Date(payload.expiresAt) : null;
  if (payload.allowRenewals !== undefined) coupon.allowRenewals = Boolean(payload.allowRenewals);
  coupon.updatedBy = actorUser._id;
  await coupon.save();

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'SAAS_COUPONS',
    action: 'COUPON_UPDATED',
    targetEntity: 'SaasCoupon',
    targetId: coupon._id,
    previousState: prev,
    newState: { name: coupon.name, maxTotalRedemptions: coupon.maxTotalRedemptions, expiresAt: coupon.expiresAt, status: coupon.status },
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });
  return coupon;
}

async function updateCouponStatus({ couponId, status, actorUser, req = null }) {
  if (!['ACTIVE', 'INACTIVE', 'ARCHIVED'].includes(status)) {
    const err = new Error('Status must be ACTIVE, INACTIVE, or ARCHIVED.');
    err.statusCode = 400;
    throw err;
  }
  const coupon = await SaasCoupon.findById(couponId);
  if (!coupon) {
    const err = new Error('Coupon not found.');
    err.statusCode = 404;
    throw err;
  }
  const prevStatus = coupon.status;
  coupon.status = status;
  coupon.updatedBy = actorUser._id;
  await coupon.save();

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'SAAS_COUPONS',
    action: `COUPON_STATUS_${status}`,
    targetEntity: 'SaasCoupon',
    targetId: coupon._id,
    previousState: { status: prevStatus },
    newState: { status },
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });
  return coupon;
}

async function reserveCouponForCheckout({
  code,
  amount,
  planId = null,
  billingInterval = null,
  tenantId = null,
  isRenewal = false,
  idempotencyKey = '',
}) {
  if (idempotencyKey) {
    const existing = await SaasCouponRedemption.findOne({ idempotencyKey, status: { $in: ['RESERVED', 'REDEEMED'] } }).lean();
    if (existing) return existing;
  }
  const quote = await validateAndQuoteCoupon({ code, amount, planId, billingInterval, tenantId, isRenewal });

  // Clean up expired reservations before checking remaining quota
  await SaasCouponRedemption.updateMany(
    { couponId: quote.couponId, status: 'RESERVED', reservedUntil: { $lt: new Date() } },
    { $set: { status: 'EXPIRED' } }
  );

  const coupon = await SaasCoupon.findById(quote.couponId).lean();
  if (coupon.maxTotalRedemptions) {
    const activeReservations = await SaasCouponRedemption.countDocuments({
      couponId: coupon._id,
      status: 'RESERVED',
      reservedUntil: { $gte: new Date() },
    });
    if ((coupon.redemptionCount || 0) + activeReservations >= coupon.maxTotalRedemptions) {
      const err = new Error('This coupon has reached its maximum redemption limit.');
      err.statusCode = 409;
      throw err;
    }
  }

  return SaasCouponRedemption.create({
    couponId: quote.couponId,
    couponCode: quote.code,
    tenantId: tenantId || null,
    planId: planId || null,
    idempotencyKey: idempotencyKey || '',
    originalAmount: quote.originalAmount,
    discountAmount: quote.discountAmount,
    finalAmount: quote.finalAmount,
    status: 'RESERVED',
    reservedUntil: new Date(Date.now() + 30 * 60 * 1000),
  });
}

async function redeemReservedCoupon({ redemptionId = null, idempotencyKey = '', tenantId = null, invoiceId = null, paymentId = null }) {
  const filter = redemptionId
    ? { _id: redemptionId }
    : { idempotencyKey };
  const updated = await SaasCouponRedemption.findOneAndUpdate(
    { ...filter, status: 'RESERVED' },
    {
      $set: {
        status: 'REDEEMED',
        redeemedAt: new Date(),
        ...(tenantId ? { tenantId } : {}),
        ...(invoiceId ? { invoiceId } : {}),
        ...(paymentId ? { paymentId } : {}),
      },
    },
    { returnDocument: 'after' }
  );
  if (!updated) {
    const existing = await SaasCouponRedemption.findOne(filter).lean();
    return existing || null;
  }
  await SaasCoupon.findByIdAndUpdate(updated.couponId, {
    $inc: { redemptionCount: 1, totalDiscountGranted: updated.discountAmount },
  });
  return updated;
}

async function releaseCouponReservation({ redemptionId = null, idempotencyKey = '' }) {
  const filter = redemptionId ? { _id: redemptionId } : { idempotencyKey };
  return SaasCouponRedemption.findOneAndUpdate(
    { ...filter, status: 'RESERVED' },
    { $set: { status: 'RELEASED' } },
    { returnDocument: 'after' }
  );
}

// ============================================================================
// PO-24 — CHURN ANALYTICS & FAILED-PAYMENT FOLLOW-UP (DUNNING)
// ============================================================================

async function getChurnAnalytics({ months = 6 } = {}) {
  const safeMonths = Math.max(1, Math.min(36, Number(months) || 6));
  const periodStart = new Date();
  periodStart.setMonth(periodStart.getMonth() - safeMonths);

  const [subscriptions, livePayments, sandboxPaymentSubIds] = await Promise.all([
    SaasSubscription.find({})
      .select('tenantId status billingInterval planSnapshot createdAt cancelledAt updatedAt')
      .lean(),
    SaasPayment.find({ environment: 'LIVE', status: 'CAPTURED', createdAt: { $gte: periodStart } })
      .select('tenantId subscriptionId amount createdAt')
      .lean(),
    SaasPayment.distinct('subscriptionId', { environment: 'SANDBOX', subscriptionId: { $ne: null } }),
  ]);

  const sandboxSubIdSet = new Set(sandboxPaymentSubIds.map(String));
  const excludedSandboxSubs = subscriptions.filter((s) => sandboxSubIdSet.has(String(s._id)));
  const liveSubscriptions = subscriptions.filter((s) => !sandboxSubIdSet.has(String(s._id)));

  // Deduplicate active paid subscriptions per tenant (keep latest) to prevent inflated MRR
  const activePaidByTenant = new Map();
  for (const s of liveSubscriptions) {
    if (s.status !== 'ACTIVE') continue;
    const price = Number(s?.planSnapshot?.agreedPrice || 0);
    if (price <= 0) continue; // exclude complimentary subscriptions from paying MRR
    const tid = String(s.tenantId);
    const prev = activePaidByTenant.get(tid);
    if (!prev || new Date(s.updatedAt || s.createdAt) > new Date(prev.updatedAt || prev.createdAt)) {
      activePaidByTenant.set(tid, s);
    }
  }
  const activePaidSubs = Array.from(activePaidByTenant.values());

  const periodChurnedTenants = new Set(
    liveSubscriptions
      .filter((s) => {
        if (!['CANCELLED', 'EXPIRED'].includes(s.status)) return false;
        const churnDate = new Date(s.cancelledAt || s.updatedAt || s.createdAt);
        return churnDate >= periodStart;
      })
      .map((s) => String(s.tenantId))
  );
  const newInPeriodTenants = new Set(
    liveSubscriptions
      .filter((s) => new Date(s.createdAt) >= periodStart && Number(s?.planSnapshot?.agreedPrice || 0) > 0)
      .map((s) => String(s.tenantId))
  );

  const totalSubscribed = new Set(liveSubscriptions.map((s) => String(s.tenantId))).size;
  const activePaying = activePaidByTenant.size;
  const complimentary = new Set(
    liveSubscriptions
      .filter((s) => s.status === 'ACTIVE' && Number(s?.planSnapshot?.agreedPrice || 0) <= 0)
      .map((s) => String(s.tenantId))
  ).size;
  const trialing = new Set(liveSubscriptions.filter((s) => s.status === 'TRIALING').map((s) => String(s.tenantId))).size;
  const cancelled = new Set(liveSubscriptions.filter((s) => s.status === 'CANCELLED').map((s) => String(s.tenantId))).size;
  const expired = new Set(liveSubscriptions.filter((s) => s.status === 'EXPIRED').map((s) => String(s.tenantId))).size;
  const suspended = new Set(liveSubscriptions.filter((s) => s.status === 'SUSPENDED').map((s) => String(s.tenantId))).size;
  const pastDue = new Set(
    liveSubscriptions.filter((s) => ['PAST_DUE', 'GRACE_PERIOD'].includes(s.status)).map((s) => String(s.tenantId))
  ).size;

  const monthlyValue = (s) => {
    const price = Number(s?.planSnapshot?.agreedPrice || 0);
    if (s.billingInterval === 'ANNUAL') return price / 12;
    if (s.billingInterval === 'HALF_YEARLY') return price / 6;
    if (s.billingInterval === 'QUARTERLY') return price / 3;
    return price;
  };

  const mrr = Math.round(activePaidSubs.reduce((sum, s) => sum + monthlyValue(s), 0) * 100) / 100;
  const arr = Math.round(mrr * 12 * 100) / 100;
  const lostMrr = Math.round(
    liveSubscriptions
      .filter((s) => ['CANCELLED', 'EXPIRED'].includes(s.status) && new Date(s.cancelledAt || s.updatedAt || s.createdAt) >= periodStart)
      .reduce((sum, s) => sum + monthlyValue(s), 0) * 100
  ) / 100;

  const churnBase = activePaying + periodChurnedTenants.size;
  const hasSufficientData = churnBase > 0;
  const customerChurnRate = hasSufficientData
    ? Math.round((periodChurnedTenants.size / churnBase) * 10000) / 100
    : null;
  const retentionRate = customerChurnRate !== null ? Math.round((100 - customerChurnRate) * 100) / 100 : null;

  return {
    periodMonths: safeMonths,
    periodStart: periodStart.toISOString(),
    hasSufficientData,
    sandboxExcluded: true,
    sandboxSubscriptionsExcludedCount: excludedSandboxSubs.length,
    totals: {
      totalSubscribed,
      activePaying,
      complimentary,
      newPayingInPeriod: newInPeriodTenants.size,
      churnedInPeriod: periodChurnedTenants.size,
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

async function listDunningNotifications({ subscriptionId = null, limit = 100 } = {}) {
  const filter = subscriptionId ? { subscriptionId } : {};
  return DunningNotification.find(filter)
    .populate('tenantId', 'name slug contactEmail')
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
}

async function cancelDunningForPaidTenant(tenantId) {
  const result = await DunningNotification.updateMany(
    { tenantId, status: 'QUEUED' },
    { $set: { status: 'CANCELLED_PAID', cancelledAt: new Date() } }
  );
  return { cancelledCount: result.modifiedCount || 0 };
}

async function executeDunningRun({ dryRun = false, includeSandbox = false, actorUser = null, req = null } = {}) {
  const emailProviderService = require('./emailProviderService');
  const policy = await getDunningPolicy();
  const [atRiskSubs, sandboxSubIds] = await Promise.all([
    SaasSubscription.find({ status: { $in: ['PAST_DUE', 'GRACE_PERIOD'] } })
      .populate('tenantId', 'name slug contactEmail contactPhone')
      .lean(),
    includeSandbox
      ? Promise.resolve([])
      : SaasPayment.distinct('subscriptionId', { environment: 'SANDBOX', subscriptionId: { $ne: null } }),
  ]);
  const sandboxSet = new Set(sandboxSubIds.map(String));

  const today = new Date().toISOString().slice(0, 10);
  const results = [];
  let sentCount = 0;
  let failedCount = 0;
  let unconfiguredCount = 0;
  let skippedCount = 0;

  for (const sub of atRiskSubs) {
    // Prevent production reminders for sandbox subscriptions
    if (!includeSandbox && sandboxSet.has(String(sub._id))) {
      skippedCount += 1;
      continue;
    }
    // Verify payment status before dispatch — cancel pending reminders if already paid
    const paidRecent = await SaasPayment.exists({
      tenantId: sub.tenantId?._id || sub.tenantId,
      environment: 'LIVE',
      status: 'CAPTURED',
      createdAt: { $gte: sub.currentPeriodStart || sub.updatedAt || sub.createdAt },
    });
    if (paidRecent) {
      await cancelDunningForPaidTenant(sub.tenantId?._id || sub.tenantId);
      skippedCount += 1;
      continue;
    }
    // Only count actually sent/delivered attempts toward maxFollowUpAttempts
    const successfulAttempts = await DunningNotification.countDocuments({
      subscriptionId: sub._id,
      status: { $in: ['SENT', 'DELIVERED'] },
    });
    if (successfulAttempts >= policy.maxFollowUpAttempts) {
      skippedCount += 1;
      continue;
    }

    const channel = policy.channels?.[0] || 'EMAIL';
    const dedupeKey = `dunning:${sub._id}:${channel}:${today}`;
    const alreadyExists = await DunningNotification.exists({ dedupeKey });
    if (alreadyExists) {
      skippedCount += 1;
      continue;
    }

    const attemptNumber = successfulAttempts + 1;
    const summary = `Payment follow-up reminder #${attemptNumber} for ${sub.tenantId?.name || 'Gym'} (${sub.status}).`;

    if (dryRun) {
      results.push({
        subscriptionId: sub._id,
        tenantId: sub.tenantId?._id,
        channel,
        attemptNumber,
        status: 'DRY_RUN',
        messageSummary: summary,
      });
      continue;
    }

    // 1. Persist QUEUED before attempting any external provider dispatch
    const rec = await DunningNotification.create({
      tenantId: sub.tenantId?._id || sub.tenantId,
      subscriptionId: sub._id,
      channel,
      attemptNumber,
      stage: sub.status,
      dedupeKey,
      status: 'QUEUED',
      recipientEmail: sub.tenantId?.contactEmail || '',
      recipientPhone: sub.tenantId?.contactPhone || '',
      messageSummary: summary,
      sentAt: null,
      triggeredBy: actorUser?._id || null,
    });

    // 2. Attempt real provider dispatch (emailProviderService supports mocked test adapter)
    if (channel === 'EMAIL' && rec.recipientEmail) {
      try {
        const dispatchRes = await emailProviderService.sendEmail({
          to: rec.recipientEmail,
          subject: `GymOS Payment Reminder #${attemptNumber}`,
          text: summary,
          html: `<p>${summary}</p>`,
          tenantId: rec.tenantId,
          notificationKey: 'SAAS_DUNNING_REMINDER',
        });
        if (dispatchRes && (dispatchRes.ok === true || dispatchRes.status === 'SENT')) {
          rec.status = 'SENT';
          rec.sentAt = new Date();
          rec.providerMessageId = dispatchRes.providerMessageId || dispatchRes.messageId || '';
          sentCount += 1;
        } else if (
          dispatchRes &&
          (dispatchRes.status === 'SKIPPED' || dispatchRes.providerResponse === 'EMAIL_PROVIDER_NOT_CONFIGURED')
        ) {
          rec.status = 'PROVIDER_NOT_CONFIGURED';
          rec.errorReason = dispatchRes.failureReason || 'Email provider not configured.';
          unconfiguredCount += 1;
        } else {
          rec.status = 'FAILED';
          rec.errorReason = String(dispatchRes?.failureReason || dispatchRes?.error || 'Dispatch not accepted by provider.').slice(0, 400);
          failedCount += 1;
        }
      } catch (dispatchErr) {
        const msg = String(dispatchErr?.message || 'Email dispatch failed.');
        if (/not configured|missing smtp|credentials/i.test(msg)) {
          rec.status = 'PROVIDER_NOT_CONFIGURED';
          unconfiguredCount += 1;
        } else {
          rec.status = 'FAILED';
          failedCount += 1;
        }
        rec.errorReason = msg.slice(0, 400);
      }
    } else {
      rec.status = 'PROVIDER_NOT_CONFIGURED';
      rec.errorReason = channel === 'WHATSAPP'
        ? 'WhatsApp dunning transport is not configured.'
        : 'Recipient contact email is missing.';
      unconfiguredCount += 1;
    }

    await rec.save();
    results.push(rec);
  }

  if (!dryRun && actorUser) {
    await recordDurablePlatformAudit({
      actorUserId: actorUser._id,
      actorName: actorUser.name,
      actorRole: actorUser.role,
      module: 'DUNNING',
      action: 'DUNNING_RUN_EXECUTED',
      targetEntity: 'DunningPolicy',
      newState: { evaluatedCount: atRiskSubs.length, sentCount, failedCount, unconfiguredCount, skippedCount },
      stepUpVerified: Boolean(req?.stepUpVerified),
      req,
    });
  }

  return {
    dryRun: Boolean(dryRun),
    evaluatedCount: atRiskSubs.length,
    sentCount,
    failedCount,
    unconfiguredCount,
    skippedCount,
    results,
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

async function previewFeatureRollback(versionNumber) {
  const target = await FeatureConfigVersion.findOne({ versionNumber: Number(versionNumber) }).lean();
  if (!target) {
    const err = new Error(`Feature configuration version ${versionNumber} not found.`);
    err.statusCode = 404;
    throw err;
  }
  const latest = await FeatureConfigVersion.findOne({}).sort({ versionNumber: -1 }).select('versionNumber').lean();
  const canRollback = ['GLOBAL_FEATURE', 'PLAN_MATRIX', 'TENANT_OVERRIDE'].includes(target.scope);
  return {
    versionNumber: target.versionNumber,
    latestVersionNumber: latest?.versionNumber || target.versionNumber,
    scope: target.scope,
    featureKey: target.featureKey,
    tenantId: target.tenantId,
    canRollback,
    willRestoreState: target.previousState,
    willReplaceState: target.newState,
    affectedPlanIds: target.affectedPlanIds || [],
    affectedGymsCount: target.affectedGymsCount || 0,
  };
}

async function rollbackFeatureConfigVersion({ versionNumber, reason, expectedLatestVersion = null, actorUser, req = null }) {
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

  const latest = await FeatureConfigVersion.findOne({}).sort({ versionNumber: -1 }).select('versionNumber').lean();
  if (expectedLatestVersion !== null && expectedLatestVersion !== undefined && Number(expectedLatestVersion) !== Number(latest?.versionNumber || 0)) {
    const err = new Error(
      `Stale configuration version: expected latest v${expectedLatestVersion}, found v${latest?.versionNumber || 0}. Refresh and retry.`
    );
    err.statusCode = 409;
    throw err;
  }

  const rollbackVersion = await runWithOptionalTransaction(async (session) => {
    const queryOpts = session ? { session } : {};

    if (target.scope === 'GLOBAL_FEATURE' && target.featureKey) {
      const currentDoc = await SaasFeature.findOne({ key: target.featureKey }, null, queryOpts);
      if (!currentDoc) {
        const err = new Error(`Target feature ${target.featureKey} no longer exists; rollback aborted.`);
        err.statusCode = 404;
        throw err;
      }
      if (target.previousState && typeof target.previousState === 'object') {
        if (target.previousState.isActive !== undefined) {
          currentDoc.isActive = Boolean(target.previousState.isActive);
        }
        if (target.previousState.defaultEnabled !== undefined) {
          currentDoc.defaultEnabled = Boolean(target.previousState.defaultEnabled);
        }
        if (Array.isArray(target.previousState.dependencies)) {
          currentDoc.dependencies = target.previousState.dependencies;
        }
        currentDoc.updatedBy = actorUser._id;
        await currentDoc.save(queryOpts);
      }
    } else if (target.scope === 'PLAN_MATRIX' && target.previousState?.planFeatures) {
      const planFeatures = target.previousState.planFeatures;
      const entries = Array.isArray(planFeatures) ? planFeatures : [planFeatures];
      for (const entry of entries) {
        if (!entry.planId) continue;
        await SaasPlan.findByIdAndUpdate(
          entry.planId,
          { $set: { enabledFeatures: Array.isArray(entry.enabledFeatures) ? entry.enabledFeatures : [] } },
          queryOpts
        );
      }
    } else if (target.scope === 'TENANT_OVERRIDE' && target.tenantId) {
      const sub = await SaasSubscription.findOne({ tenantId: target.tenantId }, null, queryOpts).sort({ createdAt: -1 });
      if (!sub) {
        const err = new Error('Target tenant subscription no longer exists; rollback aborted.');
        err.statusCode = 404;
        throw err;
      }
      if (target.previousState && typeof target.previousState === 'object') {
        sub.tenantOverrides = target.previousState.tenantOverrides || target.previousState;
        await sub.save(queryOpts);
      }
    } else {
      const err = new Error(`Rollback for scope ${target.scope} is not supported or lacks restorable state.`);
      err.statusCode = 400;
      throw err;
    }

    const nextVersion = (latest?.versionNumber || 0) + 1;
    const [created] = await FeatureConfigVersion.create(
      [
        {
          versionNumber: nextVersion,
          scope: 'ROLLBACK',
          featureKey: target.featureKey,
          tenantId: target.tenantId,
          affectedPlanIds: target.affectedPlanIds || [],
          previousState: target.newState,
          newState: target.previousState,
          reason: `Rollback to v${target.versionNumber}: ${reason}`,
          rolledBackFromVersion: target.versionNumber,
          changedBy: actorUser?._id || null,
          changedByName: actorUser?.name || '',
          status: 'APPLIED',
        },
      ],
      queryOpts
    );

    await recordDurablePlatformAudit({
      actorUserId: actorUser._id,
      actorName: actorUser.name,
      actorRole: actorUser.role,
      module: 'FEATURE_GOVERNANCE',
      action: 'FEATURE_CONFIG_ROLLED_BACK',
      targetEntity: 'FeatureConfigVersion',
      targetId: created._id,
      tenantId: target.tenantId,
      previousState: target.newState,
      newState: target.previousState,
      reason,
      severity: 'CRITICAL',
      stepUpVerified: Boolean(req?.stepUpVerified),
      req,
      session,
    });

    return created;
  });

  // Invalidate entitlement cache so backend enforcement reflects rollback immediately
  invalidateEntitlementCache(target.tenantId || null);

  return rollbackVersion;
}

module.exports = {
  // PO-11
  listOwnershipTransfers,
  initiateOwnershipTransfer,
  initiateRecoveryOwnershipTransfer,
  acceptOwnershipTransfer,
  confirmOwnershipTransfer,
  rejectOwnershipTransfer,
  cancelOwnershipTransfer,
  executeOwnershipTransfer,
  // PO-12
  ALLOWED_OFFBOARDING_TRANSITIONS,
  listOffboardings,
  initiateOffboarding,
  advanceOffboardingStage,
  toggleRetentionHold,
  // PO-13
  EXPORTABLE_DATASETS,
  EXCLUDED_EXPORT_FIELDS,
  listTenantExportJobs,
  createTenantExportJob,
  retryTenantExportJob,
  downloadTenantExportArchive: tenantExportPipeline.downloadTenantExportArchive,
  expireOldTenantExports: tenantExportPipeline.expireOldTenantExports,
  // PO-23
  listCoupons,
  createCoupon,
  updateCoupon,
  updateCouponStatus,
  validateAndQuoteCoupon,
  reserveCouponForCheckout,
  redeemReservedCoupon,
  releaseCouponReservation,
  listCouponRedemptions,
  // PO-24
  getChurnAnalytics,
  listFailedPaymentFollowUps,
  getDunningPolicy,
  updateDunningPolicy,
  listDunningNotifications,
  cancelDunningForPaidTenant,
  executeDunningRun,
  // PO-30
  recordFeatureConfigVersion,
  listFeatureConfigVersions,
  previewFeatureRollback,
  rollbackFeatureConfigVersion,
};
