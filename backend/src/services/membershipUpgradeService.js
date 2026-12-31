const mongoose = require('mongoose');
const Membership = require('../models/Membership');
const MembershipPlan = require('../models/MembershipPlan');
const MembershipUpgrade = require('../models/MembershipUpgrade');
const ClientProfile = require('../models/ClientProfile');
const Branch = require('../models/Branch');
const { syncClientProfileMembership } = require('../utils/membershipSync');
const { syncMemberBiometricAccessOnMembershipChange } = require('./biometricAccessControlService');
const financeService = require('./financeService');
const employeeAuditService = require('./employeeAuditService');
const { resolveAuthorizedBranchFilter } = require('../utils/tenantPermissions');

const roundMoney = (v) => Math.round((Number(v) || 0) * 100) / 100;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function extractId(val) {
  if (!val) return null;
  if (typeof val === 'object' && val._id) return String(val._id);
  return String(val);
}

function toObjectId(val) {
  const s = extractId(val);
  return s && mongoose.Types.ObjectId.isValid(s) ? new mongoose.Types.ObjectId(s) : null;
}

function getDatePartsIST(date = new Date()) {
  const d = new Date(date);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function startOfDayIST(dateStr) {
  return new Date(`${dateStr}T00:00:00+05:30`);
}

function endOfDayIST(dateStr) {
  return new Date(`${dateStr}T23:59:59.999+05:30`);
}

function addDaysIST(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00+05:30`);
  d.setUTCDate(d.getUTCDate() + Number(days || 0));
  return getDatePartsIST(d);
}

function diffDaysInclusive(startStr, endStr) {
  const s = new Date(`${startStr}T12:00:00+05:30`).getTime();
  const e = new Date(`${endStr}T12:00:00+05:30`).getTime();
  return Math.round((e - s) / MS_PER_DAY) + 1;
}

function resolvePlanPriceForBranch(plan, branchId) {
  const bStr = extractId(branchId);
  const branchEntries = Array.isArray(plan.branchPricing) ? plan.branchPricing : [];
  const matched = branchEntries.find((bp) => extractId(bp.branchId) === bStr);
  if (matched) {
    return {
      isAvailable: Boolean(matched.isAvailable),
      price: roundMoney(matched.finalPrice ?? matched.basePrice ?? plan.price ?? 0),
      basePrice: roundMoney(matched.basePrice ?? matched.finalPrice ?? plan.price ?? 0),
    };
  }
  return {
    isAvailable: plan.isActive !== false && !plan.isArchived,
    price: roundMoney(plan.price ?? 0),
    basePrice: roundMoney(plan.price ?? 0),
  };
}

function resolveDiscount(amount, discountType = 'NONE', discountValue = 0) {
  const base = roundMoney(amount);
  const val = Math.max(0, Number(discountValue) || 0);
  if (discountType === 'PERCENTAGE') {
    return roundMoney(Math.min(base, (base * Math.min(100, val)) / 100));
  }
  if (discountType === 'FIXED') {
    return roundMoney(Math.min(base, val));
  }
  return 0;
}

async function loadAndValidateUpgradeInputs({
  tenantId,
  membershipId,
  targetPlanId,
  upgradeType = 'SCHEDULED',
  discountType = 'NONE',
  discountValue = 0,
  user,
  now = new Date(),
}) {
  const tId = toObjectId(tenantId || user?.tenantId);
  if (!mongoose.Types.ObjectId.isValid(String(membershipId))) {
    const err = new Error('Invalid membership ID.');
    err.statusCode = 400;
    throw err;
  }
  if (!mongoose.Types.ObjectId.isValid(String(targetPlanId))) {
    const err = new Error('Select a valid target membership plan.');
    err.statusCode = 400;
    throw err;
  }

  const normalizedType = String(upgradeType || 'SCHEDULED').toUpperCase();
  if (!['SCHEDULED', 'IMMEDIATE'].includes(normalizedType)) {
    const err = new Error('Upgrade type must be SCHEDULED or IMMEDIATE.');
    err.statusCode = 400;
    throw err;
  }

  const current = await Membership.findOne({ _id: membershipId, ...(tId ? { tenantId: tId } : {}) }).lean();
  if (!current) {
    const err = new Error('Membership not found.');
    err.statusCode = 404;
    throw err;
  }

  // Enforce branch scope
  if (user) {
    resolveAuthorizedBranchFilter(user, extractId(current.branchId));
  }

  if (['CANCELLED', 'UPGRADED'].includes(current.status)) {
    const err = new Error(`Cannot upgrade a ${current.status.toLowerCase()} membership. Use Create or Renew Membership instead.`);
    err.statusCode = 400;
    err.code = 'MEMBERSHIP_INELIGIBLE';
    throw err;
  }

  const todayStrCheck = getDatePartsIST(now);
  const currentExpiryStrCheck = getDatePartsIST(current.expiryDate);
  const isExpiredMembership = current.status === 'EXPIRED' || currentExpiryStrCheck < todayStrCheck;

  if (isExpiredMembership && normalizedType === 'SCHEDULED') {
    const err = new Error('Expired memberships cannot use Scheduled Upgrade. Select Immediate Plan Switch starting today.');
    err.statusCode = 400;
    err.code = 'EXPIRED_SCHEDULED_NOT_ALLOWED';
    throw err;
  }

  const targetPlan = await MembershipPlan.findOne({
    _id: targetPlanId,
    ...(tId ? { tenantId: tId } : {}),
  }).lean();
  if (!targetPlan || targetPlan.isArchived || !targetPlan.isActive) {
    const err = new Error('Selected target membership plan is inactive or unavailable.');
    err.statusCode = 400;
    throw err;
  }

  if (current.planId && String(current.planId) === String(targetPlan._id)) {
    const err = new Error('Target plan must be different from the current membership plan. Use Renew to continue the same plan.');
    err.statusCode = 400;
    throw err;
  }

  const branchPrice = resolvePlanPriceForBranch(targetPlan, current.branchId);
  if (!branchPrice.isAvailable) {
    const err = new Error('Selected plan is not available for this branch.');
    err.statusCode = 400;
    throw err;
  }

  const profile = current.clientProfileId
    ? await ClientProfile.findById(current.clientProfileId).select('_id name clientId userId branchId').lean()
    : current.userId
    ? await ClientProfile.findOne({ userId: current.userId, ...(tId ? { tenantId: tId } : {}) }).select('_id name clientId userId branchId').lean()
    : null;

  if (!profile) {
    const err = new Error('Associated member profile not found.');
    err.statusCode = 404;
    throw err;
  }

  const [branchDoc, existingUpcoming] = await Promise.all([
    current.branchId ? Branch.findById(current.branchId).select('name city').lean() : Promise.resolve(null),
    Membership.find({
      ...(tId ? { tenantId: tId } : {}),
      _id: { $ne: current._id },
      $or: [
        { clientProfileId: profile._id },
        ...(current.userId ? [{ userId: current.userId }] : []),
      ],
      status: 'UPCOMING',
    })
      .sort({ startDate: 1 })
      .lean(),
  ]);

  const todayStr = getDatePartsIST(now);
  const currentStartStr = getDatePartsIST(current.startDate);
  const currentExpiryStr = getDatePartsIST(current.expiryDate);
  const rawRemainingDays = diffDaysInclusive(todayStr, currentExpiryStr);
  const remainingDays = Math.max(0, rawRemainingDays);
  const originalDurationDays = Math.max(
    1,
    Number(current.durationDays) || diffDaysInclusive(currentStartStr, currentExpiryStr)
  );

  // Target plan duration
  const targetDurationDays = Math.max(1, Number(targetPlan.durationDays) || (Number(targetPlan.durationMonths || 1) * 30));
  const newPlanPrice = branchPrice.price;
  const discountAmount = resolveDiscount(newPlanPrice, discountType, discountValue);
  const priceAfterDiscount = roundMoney(Math.max(0, newPlanPrice - discountAmount));

  // Eligible credit calculation (only for IMMEDIATE upgrades)
  const originalPaid = current.reversal?.isReversed
    ? 0
    : roundMoney(Math.max(0, Number(current.paidAmount || 0)));
  const isComplimentary = Boolean(current.isFree) || originalPaid === 0;
  const isFrozen = current.status === 'FROZEN' || current.status === 'PAUSED';

  let creditApplied = 0;
  let creditNote = '';
  let effectiveStartStr = todayStr;
  let newExpiryStr = addDaysIST(todayStr, targetDurationDays - 1);

  if (normalizedType === 'SCHEDULED') {
    // Schedule day after current expiry (or after latest upcoming if requested)
    const baseExpiryStr = existingUpcoming.length > 0
      ? getDatePartsIST(existingUpcoming[existingUpcoming.length - 1].expiryDate)
      : currentExpiryStr;
    effectiveStartStr = baseExpiryStr >= todayStr ? addDaysIST(baseExpiryStr, 1) : todayStr;
    newExpiryStr = addDaysIST(effectiveStartStr, targetDurationDays - 1);
    creditApplied = 0;
    creditNote = 'Scheduled upgrade preserves all remaining days on the current membership. No proration credit applied.';
  } else {
    // IMMEDIATE
    if (isFrozen) {
      const err = new Error('Resume the frozen membership before performing an immediate upgrade.');
      err.statusCode = 400;
      throw err;
    }
    if (isComplimentary) {
      creditApplied = 0;
      creditNote = 'No credit issued for complimentary or unpaid membership.';
    } else if (remainingDays <= 0) {
      creditApplied = 0;
      creditNote = 'Current membership has no remaining days; no unused credit available.';
    } else {
      const prorated = roundMoney((originalPaid * Math.min(remainingDays, originalDurationDays)) / originalDurationDays);
      creditApplied = roundMoney(Math.min(originalPaid, prorated));
      creditNote = `Prorated credit from ₹${originalPaid} paid × ${Math.min(remainingDays, originalDurationDays)} / ${originalDurationDays} days.`;
    }
    if (creditApplied > priceAfterDiscount) {
      const err = new Error(
        `Eligible membership credit (₹${creditApplied}) exceeds the new plan price (₹${priceAfterDiscount}). Choose a higher-value plan or schedule the upgrade after expiry.`
      );
      err.statusCode = 400;
      err.code = 'CREDIT_EXCEEDS_NEW_PLAN';
      throw err;
    }
    effectiveStartStr = todayStr;
    newExpiryStr = addDaysIST(todayStr, targetDurationDays - 1);
  }

  const finalPayableAmount = roundMoney(Math.max(0, priceAfterDiscount - creditApplied));
  const outstandingBalance = roundMoney(Math.max(0, Number(current.outstandingAmount || 0)));

  return {
    tenantId: tId,
    current,
    profile,
    branchName: branchDoc?.name || branchDoc?.city || '',
    targetPlan,
    upgradeType: normalizedType,
    isExpiredMembership,
    isFrozenMembership: isFrozen,
    existingUpcoming: existingUpcoming.map((u) => ({
      id: String(u._id),
      planName: u.planName,
      startDate: u.startDate,
      expiryDate: u.expiryDate,
      status: u.status,
    })),
    timeline: {
      currentStartDate: startOfDayIST(currentStartStr),
      currentExpiryDate: endOfDayIST(currentExpiryStr),
      effectiveStartDate: startOfDayIST(effectiveStartStr),
      newExpiryDate: endOfDayIST(newExpiryStr),
      remainingDays,
      originalDurationDays,
      targetDurationDays,
      expectedStatus: normalizedType === 'SCHEDULED' ? 'UPCOMING' : 'ACTIVE',
    },
    pricing: {
      newPlanPrice,
      discountType,
      discountValue: roundMoney(discountValue),
      discountAmount,
      originalAmountPaid: originalPaid,
      creditApplied,
      creditNote,
      outstandingBalance,
      finalPayableAmount,
    },
  };
}

async function getUpgradeQuote(params) {
  const ctx = await loadAndValidateUpgradeInputs(params);
  return {
    currentMembership: {
      id: String(ctx.current._id),
      planId: ctx.current.planId ? String(ctx.current.planId) : null,
      planName: ctx.current.planName,
      status: ctx.current.status,
      startDate: ctx.current.startDate,
      expiryDate: ctx.current.expiryDate,
      originalPrice: roundMoney(ctx.current.finalAmount ?? ctx.current.amount ?? 0),
      paidAmount: roundMoney(ctx.current.paidAmount ?? 0),
      outstandingAmount: roundMoney(ctx.current.outstandingAmount ?? 0),
    },
    member: {
      id: String(ctx.profile._id),
      clientId: ctx.profile.clientId || '',
      name: ctx.profile.name || '',
      branchName: ctx.branchName || '',
    },
    eligibility: {
      isExpired: ctx.isExpiredMembership,
      isFrozen: ctx.isFrozenMembership,
      allowScheduled: !ctx.isExpiredMembership,
      allowImmediate: !ctx.isFrozenMembership,
    },
    targetPlan: {
      id: String(ctx.targetPlan._id),
      name: ctx.targetPlan.name,
      durationDays: ctx.timeline.targetDurationDays,
      price: ctx.pricing.newPlanPrice,
    },
    upgradeType: ctx.upgradeType,
    existingUpcoming: ctx.existingUpcoming,
    timeline: ctx.timeline,
    pricing: ctx.pricing,
  };
}

async function executeUpgrade({
  tenantId,
  membershipId,
  targetPlanId,
  upgradeType = 'SCHEDULED',
  paymentMethod = 'CASH',
  paymentOption = 'FULL',
  amountReceived,
  referenceNumber = '',
  discountType = 'NONE',
  discountValue = 0,
  reason = '',
  notes = '',
  allowScheduleAfterUpcoming = false,
  idempotencyKey = '',
  user,
  reqMeta = {},
}) {
  const cleanReason = employeeAuditService.assertReasonProvided(reason, 'Membership upgrade');
  const tId = toObjectId(tenantId || user?.tenantId);

  // Idempotency replay protection
  if (idempotencyKey) {
    const existingUpgrade = await MembershipUpgrade.findOne({
      ...(tId ? { tenantId: tId } : {}),
      idempotencyKey: String(idempotencyKey).trim(),
    }).lean();
    if (existingUpgrade) {
      const newMembership = await Membership.findById(existingUpgrade.newMembershipId).lean();
      return { replayed: true, upgrade: existingUpgrade, membership: newMembership };
    }
  }

  const ctx = await loadAndValidateUpgradeInputs({
    tenantId: tId,
    membershipId,
    targetPlanId,
    upgradeType,
    discountType,
    discountValue,
    user,
  });

  if (ctx.existingUpcoming.length > 0 && ctx.upgradeType === 'SCHEDULED' && !allowScheduleAfterUpcoming) {
    const err = new Error(
      `Member already has an upcoming membership (${ctx.existingUpcoming[0].planName}). Explicitly confirm scheduling after it or cancel it first.`
    );
    err.statusCode = 409;
    err.code = 'UPCOMING_MEMBERSHIP_CONFLICT';
    err.existingUpcoming = ctx.existingUpcoming;
    throw err;
  }

  const normalizedPayOption = String(paymentOption || 'FULL').toUpperCase().trim();
  const finalPayable = ctx.pricing.finalPayableAmount;
  const normalizedMethod = finalPayable === 0
    ? 'CREDIT_ADJUSTMENT'
    : normalizedPayOption === 'PAY_LATER' || normalizedPayOption === 'PENDING'
    ? 'NONE'
    : String(paymentMethod || 'CASH').toUpperCase().trim();

  let paidNow = 0;
  if (finalPayable === 0 || normalizedPayOption === 'FULL') {
    paidNow = finalPayable;
  } else if (normalizedPayOption === 'PARTIAL') {
    paidNow = roundMoney(Math.min(finalPayable, Math.max(0, Number(amountReceived) || 0)));
  } else if (normalizedPayOption === 'PAY_LATER' || normalizedPayOption === 'PENDING') {
    paidNow = 0;
  } else {
    paidNow = roundMoney(Math.min(finalPayable, Math.max(0, Number(amountReceived ?? finalPayable) || 0)));
  }

  const outstandingOnNew = roundMoney(Math.max(0, finalPayable - paidNow));
  const derivedPaymentStatus =
    finalPayable === 0
      ? 'FREE'
      : paidNow >= finalPayable
      ? 'PAID'
      : paidNow > 0
      ? 'PARTIALLY_PAID'
      : 'UNPAID';

  const isPaymentSufficientToActivate = finalPayable === 0 || paidNow >= finalPayable;

  // Determine initial status of the new membership & upgrade record
  let newMembershipStatus;
  let upgradeStatus;
  if (ctx.upgradeType === 'SCHEDULED') {
    newMembershipStatus = isPaymentSufficientToActivate || paidNow > 0 ? 'UPCOMING' : 'PENDING_PAYMENT';
    upgradeStatus = isPaymentSufficientToActivate || paidNow > 0 ? 'SCHEDULED' : 'PENDING_PAYMENT';
  } else {
    // IMMEDIATE
    newMembershipStatus = isPaymentSufficientToActivate ? 'ACTIVE' : 'PENDING_PAYMENT';
    upgradeStatus = isPaymentSufficientToActivate ? 'COMPLETED' : 'PENDING_PAYMENT';
  }

  const newMembership = await Membership.create({
    tenantId: ctx.tenantId,
    userId: ctx.current.userId || null,
    clientProfileId: ctx.profile._id,
    branchId: ctx.current.branchId,
    planId: ctx.targetPlan._id,
    planName: ctx.targetPlan.name,
    status: newMembershipStatus,
    startDate: ctx.timeline.effectiveStartDate,
    expiryDate: ctx.timeline.newExpiryDate,
    durationDays: ctx.timeline.targetDurationDays,
    durationMonths: ctx.targetPlan.durationMonths || 1,
    basePrice: ctx.pricing.newPlanPrice,
    joiningFee: 0,
    discountType,
    discountValue: roundMoney(discountValue),
    discountAmount: ctx.pricing.discountAmount,
    finalAmount: finalPayable,
    amount: finalPayable,
    paidAmount: paidNow,
    outstandingAmount: outstandingOnNew,
    paymentStatus: derivedPaymentStatus,
    paymentMethod: normalizedMethod,
    previousMembershipId: ctx.current._id,
    transactionType: 'UPGRADE',
    assignedBy: user?._id || null,
    notes: String(notes || '').trim(),
    upgradeDetails: {
      isUpgrade: true,
      upgradeType: ctx.upgradeType,
      previousPlanId: ctx.current.planId || null,
      previousPlanName: ctx.current.planName,
      creditApplied: ctx.pricing.creditApplied,
      remainingDaysAtUpgrade: ctx.timeline.remainingDays,
      originalDurationDays: ctx.timeline.originalDurationDays,
      upgradedAt: new Date(),
      upgradedBy: user?._id || null,
    },
  });

  // Centralized Invoice & Payment creation (instant cash confirmation — zero approval queue!)
  let invoice = null;
  let payment = null;
  if (finalPayable > 0 || ctx.pricing.creditApplied > 0) {
    const finRes = await financeService.createInvoiceAndOptionalPayment({
      clientId: ctx.current.userId || null,
      clientProfileId: ctx.profile._id,
      branchId: ctx.current.branchId,
      membershipId: newMembership._id,
      category: 'MEMBERSHIP_PURCHASE',
      description: `Membership Upgrade (${ctx.upgradeType}): ${ctx.current.planName} → ${ctx.targetPlan.name}`,
      subtotal: ctx.pricing.newPlanPrice,
      joiningFee: 0,
      discount: roundMoney(ctx.pricing.discountAmount + ctx.pricing.creditApplied),
      totalAmount: finalPayable,
      paidAmount: paidNow,
      paymentMethod: normalizedMethod,
      referenceNumber,
      invoiceDate: new Date(),
      createdBy: user?._id || null,
      pendingApproval: false,
      notes: ctx.pricing.creditApplied > 0
        ? `Includes ₹${ctx.pricing.creditApplied} prorated credit from ${ctx.current.planName}.`
        : notes,
    });
    invoice = finRes.invoice || null;
    payment = finRes.payment || null;
    if (invoice) {
      newMembership.invoiceId = invoice._id;
      newMembership.invoiceNumber = invoice.invoiceNumber || '';
    }
    if (payment) {
      newMembership.paymentId = payment._id;
    }
    await newMembership.save();
  }

  const upgradeDoc = await MembershipUpgrade.create({
    tenantId: ctx.tenantId,
    branchId: ctx.current.branchId,
    userId: ctx.current.userId || null,
    clientProfileId: ctx.profile._id,
    memberDisplayId: ctx.profile.clientId || '',
    memberName: ctx.profile.name || '',
    previousMembershipId: ctx.current._id,
    newMembershipId: newMembership._id,
    previousPlanId: ctx.current.planId || null,
    previousPlanName: ctx.current.planName,
    newPlanId: ctx.targetPlan._id,
    newPlanName: ctx.targetPlan.name,
    upgradeType: ctx.upgradeType,
    status: upgradeStatus,
    effectiveDate: ctx.timeline.effectiveStartDate,
    newExpiryDate: ctx.timeline.newExpiryDate,
    previousExpiryDate: ctx.current.expiryDate,
    remainingDaysAtUpgrade: ctx.timeline.remainingDays,
    originalDurationDays: ctx.timeline.originalDurationDays,
    originalAmountPaid: ctx.pricing.originalAmountPaid,
    newPlanPrice: ctx.pricing.newPlanPrice,
    discountAmount: ctx.pricing.discountAmount,
    creditApplied: ctx.pricing.creditApplied,
    finalPayableAmount: finalPayable,
    amountCollected: paidNow,
    outstandingAmount: outstandingOnNew,
    paymentMethod: normalizedMethod,
    paymentStatus: derivedPaymentStatus,
    invoiceId: invoice?._id || null,
    invoiceNumber: invoice?.invoiceNumber || '',
    paymentId: payment?._id || null,
    reason: cleanReason,
    notes: String(notes || '').trim(),
    performedBy: user?._id || null,
    performedByName: user?.name || user?.email || '',
    performedByRole: user?.role || '',
    activatedAt: upgradeStatus === 'COMPLETED' ? new Date() : null,
    ...(idempotencyKey ? { idempotencyKey: String(idempotencyKey).trim() } : {}),
  });

  await Membership.updateOne(
    { _id: newMembership._id },
    { $set: { 'upgradeDetails.upgradeId': upgradeDoc._id } }
  );

  // For finalized IMMEDIATE upgrade: supersede old membership & sync biometric access (preserving PIN!)
  if (ctx.upgradeType === 'IMMEDIATE' && upgradeStatus === 'COMPLETED') {
    await Membership.updateOne(
      { _id: ctx.current._id },
      {
        $set: {
          status: 'UPGRADED',
          'upgradeDetails.supersededByMembershipId': newMembership._id,
          'upgradeDetails.upgradeId': upgradeDoc._id,
          'upgradeDetails.upgradedAt': new Date(),
          'upgradeDetails.upgradedBy': user?._id || null,
        },
      }
    );

    const synced = await syncClientProfileMembership({
      userId: ctx.current.userId || null,
      clientProfileId: ctx.profile._id,
    });
    const bioTargetId = synced?.profile?._id || ctx.profile._id;
    await syncMemberBiometricAccessOnMembershipChange({
      tenantId: ctx.tenantId,
      clientId: bioTargetId,
      branchId: ctx.current.branchId,
      reason: 'MEMBERSHIP_UPGRADED',
      triggeredBy: user?._id || null,
    }).catch(() => {});
  }

  // Centralized immutable audit event
  await employeeAuditService.recordAuditEvent({
    tenantId: ctx.tenantId,
    branchId: ctx.current.branchId,
    actor: user,
    module: 'MEMBERSHIPS',
    action: ctx.upgradeType === 'IMMEDIATE' ? 'MEMBERSHIP_IMMEDIATE_UPGRADE' : 'MEMBERSHIP_SCHEDULED_UPGRADE',
    targetEntity: 'MembershipUpgrade',
    targetId: String(upgradeDoc._id),
    entityDisplayId: ctx.profile.clientId || '',
    entityName: ctx.profile.name || '',
    changedFields: ['planName', 'startDate', 'expiryDate', 'status'],
    previousState: {
      planName: ctx.current.planName,
      startDate: ctx.current.startDate,
      expiryDate: ctx.current.expiryDate,
      status: ctx.current.status,
      paidAmount: ctx.pricing.originalAmountPaid,
    },
    newState: {
      planName: ctx.targetPlan.name,
      upgradeType: ctx.upgradeType,
      startDate: ctx.timeline.effectiveStartDate,
      expiryDate: ctx.timeline.newExpiryDate,
      status: newMembershipStatus,
      newPlanPrice: ctx.pricing.newPlanPrice,
      creditApplied: ctx.pricing.creditApplied,
      amountCollected: paidNow,
      paymentMethod: normalizedMethod,
      invoiceNumber: invoice?.invoiceNumber || '',
    },
    reason: cleanReason,
    severity: ctx.pricing.creditApplied > 0 ? 'SENSITIVE' : 'INFO',
    relatedRef: {
      previousMembershipId: String(ctx.current._id),
      newMembershipId: String(newMembership._id),
      invoiceId: invoice ? String(invoice._id) : null,
      paymentId: payment ? String(payment._id) : null,
    },
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
  }).catch(() => {});

  try {
    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(ctx.tenantId);
  } catch {}

  return {
    replayed: false,
    upgrade: upgradeDoc,
    membership: newMembership,
    invoice,
    payment,
  };
}

/**
 * Automatically activates due UPCOMING scheduled upgrades (safe & idempotent on restart/re-run).
 */
async function activateDueScheduledUpgrades({ tenantId = null, now = new Date() } = {}) {
  const filter = {
    status: 'UPCOMING',
    startDate: { $lte: now },
    ...(tenantId ? { tenantId: toObjectId(tenantId) } : {}),
  };

  const dueMemberships = await Membership.find(filter).lean();
  let activatedCount = 0;

  for (const mem of dueMemberships) {
    let reservedSlot = false;
    if (mem.tenantId) {
      const existingActive = await Membership.exists({
        tenantId: mem.tenantId,
        _id: { $ne: mem._id },
        status: 'ACTIVE',
        expiryDate: { $gt: now },
        'reversal.isReversed': { $ne: true },
        ...(mem.clientProfileId ? { clientProfileId: mem.clientProfileId } : { userId: mem.userId }),
      });
      if (!existingActive) {
        const entitlementService = require('./saasUsageEntitlementService');
        try {
          const upRes = await entitlementService.assertWithinPlanLimit(mem.tenantId, 'activeMembers', { increment: true });
          reservedSlot = upRes?.reservationId || true;
        } catch (quotaErr) {
          continue; // Defer activation when tenant is at/above SaaS active-member quota or suspended
        }
      }
    }

    const updated = await Membership.findOneAndUpdate(
      { _id: mem._id, status: 'UPCOMING' },
      { $set: { status: 'ACTIVE' } },
      { returnDocument: 'after' }
    );
    if (!updated) {
      if (reservedSlot) {
        const entitlementService = require('./saasUsageEntitlementService');
        await entitlementService.releaseReservedSlot(
          mem.tenantId,
          'activeMembers',
          1,
          typeof reservedSlot === 'string' ? { reservationId: reservedSlot } : {}
        ).catch(() => {});
      }
      continue;
    }
    if (typeof reservedSlot === 'string') {
      const entitlementService = require('./saasUsageEntitlementService');
      await entitlementService.commitReservation(reservedSlot, mem.tenantId, 'activateScheduledMembership');
    }

    if (mem.previousMembershipId) {
      await Membership.updateOne(
        { _id: mem.previousMembershipId, status: { $in: ['ACTIVE', 'PAUSED', 'FROZEN'] } },
        {
          $set: {
            status: 'EXPIRED',
            'upgradeDetails.supersededByMembershipId': mem._id,
          },
        }
      );
    }

    await MembershipUpgrade.updateMany(
      { newMembershipId: mem._id, status: 'SCHEDULED' },
      { $set: { status: 'COMPLETED', activatedAt: now } }
    );

    const synced = await syncClientProfileMembership({
      userId: mem.userId || null,
      clientProfileId: mem.clientProfileId || null,
    });
    const bioTargetId = synced?.profile?._id || mem.clientProfileId;
    if (bioTargetId) {
      await syncMemberBiometricAccessOnMembershipChange({
        tenantId: mem.tenantId || null,
        clientId: bioTargetId,
        branchId: mem.branchId,
        reason: 'SCHEDULED_UPGRADE_ACTIVATED',
      }).catch(() => {});
    }

    await employeeAuditService.recordAuditEvent({
      tenantId: mem.tenantId || null,
      branchId: mem.branchId,
      actorRole: 'SYSTEM',
      actorName: 'GymOS Scheduler',
      actorType: 'SYSTEM',
      module: 'MEMBERSHIPS',
      action: 'MEMBERSHIP_ACTIVATED',
      targetEntity: 'Membership',
      targetId: String(mem._id),
      entityName: mem.planName,
      changedFields: ['status'],
      previousState: { status: 'UPCOMING' },
      newState: { status: 'ACTIVE' },
      reason: 'Scheduled membership upgrade reached effective start date',
    }).catch(() => {});

    activatedCount += 1;
  }

  if (activatedCount > 0) {
    try {
      const dashboardCache = require('../utils/dashboardCache');
      dashboardCache.invalidateAdminDashboards(tenantId || null);
    } catch {}
  }

  return { activatedCount };
}

async function cancelScheduledUpgrade({ tenantId, upgradeId, reason, user, reqMeta = {} }) {
  const cleanReason = employeeAuditService.assertReasonProvided(reason, 'Cancel scheduled upgrade');
  const tId = toObjectId(tenantId || user?.tenantId);
  const upg = await MembershipUpgrade.findOne({ _id: upgradeId, ...(tId ? { tenantId: tId } : {}) });
  if (!upg) {
    const err = new Error('Membership upgrade record not found.');
    err.statusCode = 404;
    throw err;
  }
  if (user) {
    resolveAuthorizedBranchFilter(user, extractId(upg.branchId));
  }
  if (!['SCHEDULED', 'PENDING_PAYMENT'].includes(upg.status)) {
    const err = new Error(`Only scheduled or pending-payment upgrades can be cancelled (current status: ${upg.status}).`);
    err.statusCode = 400;
    throw err;
  }

  const prevStatus = upg.status;
  upg.status = 'CANCELLED';
  upg.cancelledAt = new Date();
  upg.cancelledBy = user?._id || null;
  upg.cancelReason = cleanReason;
  await upg.save();

  await Membership.updateOne(
    { _id: upg.newMembershipId, status: { $in: ['UPCOMING', 'PENDING_PAYMENT'] } },
    { $set: { status: 'CANCELLED', notes: `Upgrade cancelled: ${cleanReason}` } }
  );

  await employeeAuditService.recordAuditEvent({
    tenantId: upg.tenantId,
    branchId: upg.branchId,
    actor: user,
    module: 'MEMBERSHIPS',
    action: 'MEMBERSHIP_UPGRADE_CANCELLED',
    targetEntity: 'MembershipUpgrade',
    targetId: String(upg._id),
    entityDisplayId: upg.memberDisplayId,
    entityName: upg.memberName,
    changedFields: ['status'],
    previousState: { status: prevStatus },
    newState: { status: 'CANCELLED' },
    reason: cleanReason,
    severity: 'SENSITIVE',
    ipAddress: reqMeta.ipAddress || '',
    userAgent: reqMeta.userAgent || '',
  }).catch(() => {});

  try {
    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(upg.tenantId);
  } catch {}

  return { upgrade: upg };
}

async function getUpgradeReport(query = {}, user) {
  const { resolveReportDateRange } = require('./reportService');
  const range = resolveReportDateRange({
    preset: query.preset || 'this_month',
    from: query.from,
    to: query.to,
  });
  const tId = toObjectId(user?.tenantId);
  const branchFilter = resolveAuthorizedBranchFilter(user, query.branchId && query.branchId !== 'ALL' ? query.branchId : null);

  const match = {
    ...(tId ? { tenantId: tId } : {}),
    ...branchFilter,
    createdAt: { $gte: range.start, $lte: range.end },
  };

  if (query.upgradeType && query.upgradeType !== 'ALL') match.upgradeType = String(query.upgradeType).toUpperCase();
  if (query.status && query.status !== 'ALL') match.status = String(query.status).toUpperCase();
  if (query.paymentMethod && query.paymentMethod !== 'ALL') match.paymentMethod = String(query.paymentMethod).toUpperCase();
  if (query.paymentStatus && query.paymentStatus !== 'ALL') match.paymentStatus = String(query.paymentStatus).toUpperCase();
  if (query.search && String(query.search).trim()) {
    const rx = new RegExp(String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    match.$or = [
      { memberName: rx },
      { memberDisplayId: rx },
      { previousPlanName: rx },
      { newPlanName: rx },
      { performedByName: rx },
      { reason: rx },
    ];
  }

  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
  const skip = (page - 1) * limit;

  const [facetRes] = await MembershipUpgrade.aggregate([
    { $match: match },
    {
      $facet: {
        rows: [
          { $sort: { createdAt: -1 } },
          { $skip: skip },
          { $limit: limit },
        ],
        summary: [
          {
            $group: {
              _id: null,
              totalUpgrades: { $sum: 1 },
              scheduledUpgrades: { $sum: { $cond: [{ $eq: ['$upgradeType', 'SCHEDULED'] }, 1, 0] } },
              immediateUpgrades: { $sum: { $cond: [{ $eq: ['$upgradeType', 'IMMEDIATE'] }, 1, 0] } },
              upcomingCount: { $sum: { $cond: [{ $eq: ['$status', 'SCHEDULED'] }, 1, 0] } },
              completedCount: { $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] } },
              cancelledCount: { $sum: { $cond: [{ $eq: ['$status', 'CANCELLED'] }, 1, 0] } },
              totalTransactionValue: { $sum: '$newPlanPrice' },
              totalCreditApplied: { $sum: '$creditApplied' },
              totalAmountCollected: { $sum: '$amountCollected' },
            },
          },
        ],
      },
    },
  ]);

  const rawRows = facetRes?.rows || [];
  const summary = facetRes?.summary?.[0] || {
    totalUpgrades: 0,
    scheduledUpgrades: 0,
    immediateUpgrades: 0,
    upcomingCount: 0,
    completedCount: 0,
    cancelledCount: 0,
    totalTransactionValue: 0,
    totalCreditApplied: 0,
    totalAmountCollected: 0,
  };

  const branchIds = Array.from(new Set(rawRows.map((r) => r.branchId).filter(Boolean).map(String)));
  const branches = branchIds.length
    ? await Branch.find({ _id: { $in: branchIds } }).select('name city').lean()
    : [];
  const branchMap = new Map(branches.map((b) => [String(b._id), b.name || b.city || 'Branch']));

  const rows = rawRows.map((r) => ({
    id: String(r._id),
    memberDisplayId: r.memberDisplayId || '',
    memberName: r.memberName || '',
    previousPlanName: r.previousPlanName || '',
    newPlanName: r.newPlanName || '',
    upgradeType: r.upgradeType,
    status: r.status,
    upgradeDate: r.createdAt,
    effectiveDate: r.effectiveDate,
    newExpiryDate: r.newExpiryDate,
    newPlanPrice: roundMoney(r.newPlanPrice),
    creditApplied: roundMoney(r.creditApplied),
    amountCollected: roundMoney(r.amountCollected),
    outstandingAmount: roundMoney(r.outstandingAmount),
    paymentMethod: r.paymentMethod,
    paymentStatus: r.paymentStatus,
    performedByName: r.performedByName || r.performedByRole || 'Staff',
    branch: branchMap.get(String(r.branchId)) || 'Branch',
    reason: r.reason || '',
  }));

  return {
    range,
    kpis: {
      totalUpgrades: summary.totalUpgrades,
      scheduledUpgrades: summary.scheduledUpgrades,
      immediateUpgrades: summary.immediateUpgrades,
      upcomingCount: summary.upcomingCount,
      completedCount: summary.completedCount,
      cancelledCount: summary.cancelledCount,
      totalTransactionValue: roundMoney(summary.totalTransactionValue),
      totalCreditApplied: roundMoney(summary.totalCreditApplied),
      totalAmountCollected: roundMoney(summary.totalAmountCollected),
    },
    rows,
    pagination: {
      page,
      limit,
      total: summary.totalUpgrades,
      totalPages: Math.max(1, Math.ceil(summary.totalUpgrades / limit)),
    },
  };
}

module.exports = {
  getUpgradeQuote,
  executeUpgrade,
  activateDueScheduledUpgrades,
  cancelScheduledUpgrade,
  getUpgradeReport,
};
