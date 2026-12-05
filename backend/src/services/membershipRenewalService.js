const crypto = require('crypto');
const mongoose = require('mongoose');
const Branch = require('../models/Branch');
const ClientProfile = require('../models/ClientProfile');
const User = require('../models/User');
const Membership = require('../models/Membership');
const MembershipPlan = require('../models/MembershipPlan');
const Invoice = require('../models/Invoice');
const FinanceConfig = require('../models/FinanceConfig');
const IdempotencyRecord = require('../models/IdempotencyRecord');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const financeService = require('./financeService');
const { evaluateClientMembershipEligibility, syncBiometricAccessForClient } = require('./membershipEligibilityService');
const { computeEffectiveStatus } = require('./biometricDeviceService');
const communicationService = require('./communicationService');
const {
  acquireUserPurchaseLock,
  releaseUserPurchaseLock,
  runWithOptionalTransaction,
  syncClientProfileMembership,
  resolveMembershipPlanPricing,
} = require('../utils/membershipSync');
const { resolveEffectivePermissions } = require('../utils/tenantPermissions');
const { assertBranchBelongsToTenant } = require('../utils/tenantContext');

function hasTenantPermission(actorUser, perm) {
  return resolveEffectivePermissions(actorUser).includes(perm);
}

function enforceAdminBranchAccess(actorUser, targetBranchId) {
  const tenantWideRoles = ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'PLATFORM_OWNER'];
  if (tenantWideRoles.includes(actorUser?.role)) return;
  const adminBranchId = actorUser?.branchId?._id || actorUser?.branchId || null;
  if (adminBranchId && targetBranchId && String(adminBranchId) !== String(targetBranchId)) {
    const err = new Error('Forbidden: member belongs to a different branch.');
    err.statusCode = 403;
    throw err;
  }
}

const DEFAULT_TZ = 'Asia/Kolkata';

const roundMoney = (val) => Math.round((Number(val) || 0) * 100) / 100;

function getBranchTimezone(branch, financeConfig) {
  return branch?.timezone || financeConfig?.defaults?.timezone || DEFAULT_TZ;
}

function getDatePartsInTz(input = new Date(), tz = DEFAULT_TZ) {
  const date = input instanceof Date ? input : new Date(input);
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(safe);
  const [year, month, day] = dateStr.split('-').map(Number);
  return { year, month, day, dateStr };
}

function getTzOffsetMinutes(date, tz = DEFAULT_TZ) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    timeZoneName: 'shortOffset',
  }).formatToParts(date);
  const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT+05:30';
  const match = tzPart.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!match) return 330; // +05:30 fallback
  const sign = match[1] === '-' ? -1 : 1;
  const hrs = Number(match[2] || 0);
  const mins = Number(match[3] || 0);
  return sign * (hrs * 60 + mins);
}

function startOfDayInTz(dateStr, tz = DEFAULT_TZ) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcGuess = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
  const offsetMins = getTzOffsetMinutes(utcGuess, tz);
  return new Date(utcGuess.getTime() - offsetMins * 60 * 1000);
}

function endOfDayInTz(dateStr, tz = DEFAULT_TZ) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcGuess = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999));
  const offsetMins = getTzOffsetMinutes(utcGuess, tz);
  return new Date(utcGuess.getTime() - offsetMins * 60 * 1000);
}

function addDaysToDateStr(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function daysBetweenDateStrs(fromStr, toStr) {
  const [y1, m1, d1] = fromStr.split('-').map(Number);
  const [y2, m2, d2] = toStr.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / (24 * 60 * 60 * 1000));
}

function addCalendarMonthsToDateStr(dateStr, monthsToAdd) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const totalMonths = (y * 12) + (m - 1) + Number(monthsToAdd || 1);
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDayOfTargetMonth);
  const dt = new Date(Date.UTC(targetYear, targetMonthIndex, clampedDay, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function calculateExpiryDateStr({ startDateStr, plan }) {
  const calendarTypes = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY'];
  const months = Number(plan?.durationMonths || 0);
  const days = Math.max(1, Number(plan?.durationDays || 30));

  if (calendarTypes.includes(plan?.planType) && months > 0) {
    const exclusiveEnd = addCalendarMonthsToDateStr(startDateStr, months);
    return addDaysToDateStr(exclusiveEnd, -1);
  }
  return addDaysToDateStr(startDateStr, days - 1);
}

function isPlanEligibleForBranch(plan, branchId) {
  if (!plan || !plan.isActive) return false;
  if (plan.branchId && String(plan.branchId) !== String(branchId)) return false;
  if (Array.isArray(plan.branchPricing) && plan.branchPricing.length > 0) {
    const bp = plan.branchPricing.find(
      (entry) => String(entry.branchId?._id || entry.branchId || '') === String(branchId)
    );
    if (bp && bp.isAvailable === false) return false;
  }
  return true;
}

async function resolveMemberEntities({ tenantId, clientProfileId, userId, membershipId }) {
  let membership = null;
  if (membershipId) {
    membership = await Membership.findOne({ _id: membershipId, tenantId }).lean();
    if (!membership) {
      const err = new Error('Membership record not found for this tenant.');
      err.statusCode = 404;
      throw err;
    }
  }

  const resolvedProfileId = clientProfileId || membership?.clientProfileId || null;
  const resolvedUserId = userId || membership?.userId || null;

  let profile = resolvedProfileId
    ? await ClientProfile.findOne({ _id: resolvedProfileId, tenantId })
    : null;
  if (!profile && resolvedUserId) {
    profile = await ClientProfile.findOne({ userId: resolvedUserId, tenantId });
  }

  const user = resolvedUserId
    ? await User.findOne({ _id: resolvedUserId, tenantId, role: 'CLIENT' }).select('-password')
    : profile?.userId
      ? await User.findOne({ _id: profile.userId, tenantId, role: 'CLIENT' }).select('-password')
      : null;

  if (!profile && !user) {
    const err = new Error('Member not found for this tenant.');
    err.statusCode = 404;
    throw err;
  }

  if (!profile && user) {
    profile = await ClientProfile.create({
      tenantId,
      userId: user._id,
      branchId: user.branchId,
      name: user.name,
      email: user.email,
      phone: user.phone,
    });
  }

  const branchId = profile.branchId || user?.branchId || membership?.branchId;
  if (!branchId) {
    const err = new Error('Member is not assigned to a valid branch.');
    err.statusCode = 400;
    throw err;
  }

  return { profile, user, branchId, requestedMembership: membership };
}

function classifyMemberStatus({ profile, user, eligibility, allMemberships, tz, now }) {
  const todayStr = getDatePartsInTz(now, tz).dateStr;
  const endOfToday = endOfDayInTz(todayStr, tz);

  if (profile.status === 'SUSPENDED' || user?.status === 'SUSPENDED') {
    return { status: 'SUSPENDED', label: 'Suspended', currentMembership: eligibility.activeMembership || eligibility.latestMembership, remainingDays: 0 };
  }

  const activeNow = allMemberships.find(
    (m) =>
      m.status === 'ACTIVE' &&
      !m.reversal?.isReversed &&
      new Date(m.startDate) <= endOfToday &&
      new Date(m.expiryDate) >= now
  );

  const upcoming = allMemberships
    .filter((m) => ['ACTIVE', 'PENDING_PAYMENT'].includes(m.status) && !m.reversal?.isReversed && new Date(m.startDate) > endOfToday)
    .sort((a, b) => new Date(a.startDate) - new Date(b.startDate));

  if (activeNow) {
    const expStr = getDatePartsInTz(activeNow.expiryDate, tz).dateStr;
    const remainingDays = Math.max(0, daysBetweenDateStrs(todayStr, expStr) + 1);
    const status = remainingDays <= 7 ? 'EXPIRING_SOON' : 'ACTIVE';
    return {
      status,
      label: status === 'EXPIRING_SOON' ? 'Expiring soon' : 'Active',
      currentMembership: activeNow,
      upcomingMemberships: upcoming,
      remainingDays,
    };
  }

  if (upcoming.length > 0) {
    return {
      status: 'UPCOMING',
      label: 'Upcoming membership',
      currentMembership: upcoming[0],
      upcomingMemberships: upcoming,
      remainingDays: 0,
    };
  }

  const latest = allMemberships.find((m) => !m.reversal?.isReversed) || allMemberships[0] || null;
  if (!latest) {
    return { status: 'NO_ACTIVE_MEMBERSHIP', label: 'No active membership', currentMembership: null, upcomingMemberships: [], remainingDays: 0 };
  }
  if (latest.status === 'FROZEN' || latest.status === 'PAUSED') {
    return { status: 'FROZEN', label: latest.status === 'PAUSED' ? 'Paused' : 'Frozen', currentMembership: latest, upcomingMemberships: [], remainingDays: 0 };
  }
  if (latest.status === 'CANCELLED') {
    return { status: 'CANCELLED', label: 'Cancelled', currentMembership: latest, upcomingMemberships: [], remainingDays: 0 };
  }
  if (latest.status === 'EXPIRED' || new Date(latest.expiryDate) < now) {
    return { status: 'EXPIRED', label: 'Expired', currentMembership: latest, upcomingMemberships: [], remainingDays: 0 };
  }

  return { status: 'NO_ACTIVE_MEMBERSHIP', label: 'No active membership', currentMembership: latest, upcomingMemberships: [], remainingDays: 0 };
}

async function buildBiometricSummary(profileId, branchId) {
  const [enrollments, devices] = await Promise.all([
    BiometricEnrollment.find({ clientProfileId: profileId }).lean(),
    BiometricDevice.find({ branchId, isActive: { $ne: false } }).lean(),
  ]);

  let onlineCount = 0;
  let offlineCount = 0;
  for (const dev of devices) {
    const eff = computeEffectiveStatus(dev);
    if (eff.isOnline) onlineCount += 1;
    else offlineCount += 1;
  }

  const primary = enrollments[0] || null;
  return {
    hasEnrollment: enrollments.length > 0,
    biometricUserId: primary?.biometricUserId || null,
    enrollmentStatus: primary?.status || 'NOT_ENROLLED',
    accessState: primary?.accessState || 'UNKNOWN',
    accessDenialReason: primary?.accessDenialReason || '',
    devicesTotalCount: devices.length,
    devicesOnlineCount: onlineCount,
    devicesOfflineCount: offlineCount,
  };
}

async function getRenewalContext({
  tenantId,
  actorUser,
  clientProfileId = null,
  userId = null,
  membershipId = null,
  now = new Date(),
}) {
  const { profile, user, branchId } = await resolveMemberEntities({
    tenantId,
    clientProfileId,
    userId,
    membershipId,
  });

  await assertBranchBelongsToTenant(branchId, { tenantId }, { requireActive: true });
  enforceAdminBranchAccess(actorUser, branchId);

  const [branch, financeConfig, allMemberships, rawPlans, unpaidInvoices, biometricSummary] = await Promise.all([
    Branch.findOne({ _id: branchId, tenantId }).lean(),
    FinanceConfig.getOrCreateConfig(tenantId),
    Membership.find({
      tenantId,
      ...(profile.userId
        ? { $or: [{ clientProfileId: profile._id }, { userId: profile.userId }] }
        : { clientProfileId: profile._id }),
    })
      .sort({ expiryDate: -1, createdAt: -1 })
      .populate('renewedBy', 'name role')
      .lean(),
    MembershipPlan.find({ tenantId, isActive: true }).sort({ displayOrder: 1, createdAt: 1 }).lean(),
    Invoice.find({
      tenantId,
      ...(profile.userId
        ? { $or: [{ clientProfileId: profile._id }, { clientId: profile.userId }] }
        : { clientProfileId: profile._id }),
      status: { $in: ['PENDING', 'PARTIALLY_PAID'] },
      balanceAmount: { $gt: 0 },
    })
      .select('invoiceNumber category description totalAmount paidAmount balanceAmount status invoiceDate dueDate')
      .sort({ invoiceDate: -1 })
      .lean(),
    buildBiometricSummary(profile._id, branchId),
  ]);

  const tz = getBranchTimezone(branch, financeConfig);
  const todayStr = getDatePartsInTz(now, tz).dateStr;
  const eligibility = await evaluateClientMembershipEligibility(profile, { branchId, now });
  const classified = classifyMemberStatus({ profile, user, eligibility, allMemberships, tz, now });

  // Determine default renewal start date
  const activeOrUpcoming = allMemberships
    .filter((m) => m.status === 'ACTIVE' && !m.reversal?.isReversed && new Date(m.expiryDate) >= now)
    .sort((a, b) => new Date(b.expiryDate) - new Date(a.expiryDate));

  let defaultStartDateStr = todayStr;
  let hasUpcomingMembership = (classified.upcomingMemberships || []).length > 0;
  if (activeOrUpcoming.length > 0) {
    const latestEndStr = getDatePartsInTz(activeOrUpcoming[0].expiryDate, tz).dateStr;
    defaultStartDateStr = addDaysToDateStr(latestEndStr, 1);
  }

  const eligiblePlans = [];
  for (const plan of rawPlans) {
    if (!isPlanEligibleForBranch(plan, branchId)) continue;
    try {
      const pricing = resolveMembershipPlanPricing({ plan, branchId, allowCustomAmount: false });
      eligiblePlans.push({
        _id: plan._id,
        name: plan.name,
        code: plan.code || '',
        description: plan.description || '',
        planType: plan.planType,
        durationDays: pricing.durationDays,
        durationMonths: pricing.durationMonths,
        basePrice: pricing.basePrice,
        joiningFee: pricing.joiningFee,
        discountType: pricing.discountType,
        discountValue: pricing.discountValue,
        finalPrice: pricing.finalPrice,
        benefits: plan.benefits || [],
        isCurrentPlan: classified.currentMembership?.planId
          ? String(classified.currentMembership.planId) === String(plan._id)
          : false,
      });
    } catch {
      // Skip plans not priced for this branch
    }
  }

  const previousOutstandingBalance = roundMoney(
    unpaidInvoices.reduce((sum, inv) => sum + Number(inv.balanceAmount || 0), 0)
  );

  const gstEnabled = Boolean(financeConfig.invoiceSettings?.gstEnabled);
  const gstRate = gstEnabled ? roundMoney(financeConfig.invoiceSettings?.gstRate || 0) : 0;

  const paymentMethods = (financeConfig.paymentMethods || []).filter((pm) => pm.isActive !== false);

  const canOverridePrice = hasTenantPermission(actorUser, 'memberships.override_price');
  const canRenew = hasTenantPermission(actorUser, 'memberships.renew');

  return {
    timezone: tz,
    todayDateStr: todayStr,
    currency: {
      code: financeConfig.defaults?.currency || 'INR',
      symbol: financeConfig.defaults?.currencySymbol || '₹',
    },
    taxConfig: {
      gstEnabled,
      gstRate,
      gstNumber: financeConfig.invoiceSettings?.gstNumber || '',
    },
    member: {
      clientProfileId: profile._id,
      userId: user?._id || profile.userId || null,
      memberId: profile.clientId || String(profile._id).slice(-6).toUpperCase(),
      name: profile.name || user?.name || 'Member',
      email: profile.email || user?.email || '',
      phone: profile.phone || user?.phone || '',
      photoUrl: profile.photoUrl || user?.profileImage || '',
      accountStatus: profile.status || 'ACTIVE',
      branch: {
        _id: branch._id,
        name: branch.name,
        city: branch.city,
        code: branch.code || '',
      },
    },
    currentStatus: {
      state: classified.status,
      label: classified.label,
      remainingDays: classified.remainingDays,
      hasUpcomingMembership,
      upcomingCount: (classified.upcomingMemberships || []).length,
      currentMembership: classified.currentMembership,
      eligibleForAccess: eligibility.eligible,
    },
    defaultStartDateStr,
    eligiblePlans,
    previousOutstandingBalance,
    previousUnpaidInvoices: unpaidInvoices,
    paymentMethods,
    biometricSummary,
    membershipHistory: allMemberships,
    permissions: {
      canRenew,
      canOverridePrice,
      canApplyDiscount: canOverridePrice,
      canBackdate: canOverridePrice,
    },
  };
}

function validateAndComputeRenewal({
  context,
  actorUser,
  planId,
  startDateStr,
  discountType = 'NONE',
  discountValue = 0,
  discountReason = '',
  paymentOption = 'PAID_IN_FULL',
  amountReceived,
  paymentMethod = 'CASH',
  paymentDateStr = null,
  transactionReference = '',
  allowAccessWithBalance = false,
  notes = '',
}) {
  if (!context.permissions.canRenew) {
    const err = new Error('Forbidden: you do not have permission to renew memberships.');
    err.statusCode = 403;
    throw err;
  }

  const plan = context.eligiblePlans.find((p) => String(p._id) === String(planId));
  if (!plan) {
    const err = new Error('Selected membership plan is inactive, archived, or not eligible for this branch.');
    err.statusCode = 400;
    throw err;
  }

  const resolvedStartStr = (startDateStr || context.defaultStartDateStr || context.todayDateStr).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(resolvedStartStr)) {
    const err = new Error('Invalid renewal start date format (expected YYYY-MM-DD).');
    err.statusCode = 400;
    throw err;
  }

  if (resolvedStartStr < context.todayDateStr && !context.permissions.canBackdate) {
    const err = new Error('Forbidden: backdating renewal start dates requires price/date override permission.');
    err.statusCode = 403;
    throw err;
  }

  const expiryDateStr = calculateExpiryDateStr({ startDateStr: resolvedStartStr, plan });
  const startDate = startOfDayInTz(resolvedStartStr, context.timezone);
  const expiryDate = endOfDayInTz(expiryDateStr, context.timezone);

  if (expiryDate <= startDate) {
    const err = new Error('Calculated expiry date must be after start date.');
    err.statusCode = 400;
    throw err;
  }

  // Prevent overlapping active/pending memberships
  const overlapping = (context.membershipHistory || []).find((m) => {
    if (m.reversal?.isReversed) return false;
    if (!['ACTIVE', 'PENDING_PAYMENT'].includes(m.status)) return false;
    const mStart = new Date(m.startDate);
    const mEnd = new Date(m.expiryDate);
    return startDate <= mEnd && expiryDate >= mStart;
  });

  if (overlapping) {
    const ovStart = getDatePartsInTz(overlapping.startDate, context.timezone).dateStr;
    const ovEnd = getDatePartsInTz(overlapping.expiryDate, context.timezone).dateStr;
    const err = new Error(
      `Renewal dates (${resolvedStartStr} to ${expiryDateStr}) overlap with existing membership "${overlapping.planName}" (${ovStart} to ${ovEnd}).`
    );
    err.statusCode = 409;
    throw err;
  }

  // Pricing & Discount calculation (renewal does NOT charge joiningFee again by default)
  const membershipFee = roundMoney(plan.finalPrice > 0 ? plan.finalPrice : plan.basePrice);
  const normalizedDiscountType = String(discountType || 'NONE').toUpperCase();
  const numericDiscountVal = Number(discountValue || 0);

  if (numericDiscountVal < 0 || Number.isNaN(numericDiscountVal)) {
    const err = new Error('Discount value cannot be negative.');
    err.statusCode = 400;
    throw err;
  }

  let discountAmount = 0;
  if (normalizedDiscountType === 'FIXED') {
    discountAmount = roundMoney(numericDiscountVal);
  } else if (normalizedDiscountType === 'PERCENTAGE') {
    if (numericDiscountVal > 100) {
      const err = new Error('Percentage discount cannot exceed 100%.');
      err.statusCode = 400;
      throw err;
    }
    discountAmount = roundMoney((membershipFee * numericDiscountVal) / 100);
  } else if (normalizedDiscountType !== 'NONE') {
    const err = new Error('Invalid discount type.');
    err.statusCode = 400;
    throw err;
  }

  if (discountAmount > 0 && !context.permissions.canApplyDiscount) {
    const err = new Error('Forbidden: you do not have permission to apply renewal discounts.');
    err.statusCode = 403;
    throw err;
  }
  if (discountAmount > membershipFee) {
    const err = new Error('Discount amount cannot exceed the membership fee.');
    err.statusCode = 400;
    throw err;
  }
  if (discountAmount > 0 && !String(discountReason || '').trim()) {
    const err = new Error('A discount reason is required when applying a discount.');
    err.statusCode = 400;
    throw err;
  }

  const taxableBase = roundMoney(Math.max(0, membershipFee - discountAmount));
  const taxRate = context.taxConfig.gstEnabled ? roundMoney(context.taxConfig.gstRate) : 0;
  const taxAmount = taxRate > 0 ? roundMoney((taxableBase * taxRate) / 100) : 0;
  const totalPayable = roundMoney(taxableBase + taxAmount);

  // Payment validation
  const normalizedOption = String(paymentOption || 'PAID_IN_FULL').toUpperCase();
  let resolvedPaid = 0;
  if (normalizedOption === 'PAID_IN_FULL') {
    resolvedPaid = amountReceived !== undefined && amountReceived !== '' ? roundMoney(amountReceived) : totalPayable;
    if (resolvedPaid !== totalPayable) {
      const err = new Error('Paid in full requires amount received to equal total payable.');
      err.statusCode = 400;
      throw err;
    }
  } else if (normalizedOption === 'PARTIAL') {
    resolvedPaid = roundMoney(amountReceived);
    if (resolvedPaid <= 0 || resolvedPaid >= totalPayable) {
      const err = new Error('Partial payment must be greater than 0 and less than total payable.');
      err.statusCode = 400;
      throw err;
    }
  } else if (normalizedOption === 'UNPAID') {
    resolvedPaid = amountReceived !== undefined && amountReceived !== '' ? roundMoney(amountReceived) : 0;
    if (resolvedPaid > 0) {
      const err = new Error('Unpaid renewal cannot have an amount received greater than 0.');
      err.statusCode = 400;
      throw err;
    }
  } else {
    const err = new Error('Invalid payment option.');
    err.statusCode = 400;
    throw err;
  }

  const normalizedMethod = String(paymentMethod || 'CASH').toUpperCase().trim();
  const validMethodCodes = context.paymentMethods.map((m) => m.code);
  if (resolvedPaid > 0 && validMethodCodes.length > 0 && !validMethodCodes.includes(normalizedMethod)) {
    const err = new Error(`Unsupported payment method: ${normalizedMethod}`);
    err.statusCode = 400;
    throw err;
  }

  const newOutstanding = roundMoney(Math.max(0, totalPayable - resolvedPaid));
  const derivedPaymentStatus =
    totalPayable === 0 || resolvedPaid >= totalPayable
      ? 'PAID'
      : resolvedPaid > 0
      ? 'PARTIALLY_PAID'
      : 'UNPAID';

  const durationDays = Math.max(1, daysBetweenDateStrs(resolvedStartStr, expiryDateStr) + 1);

  return {
    plan,
    startDateStr: resolvedStartStr,
    expiryDateStr,
    startDate,
    expiryDate,
    durationDays,
    durationMonths: plan.durationMonths,
    membershipFee,
    discountType: normalizedDiscountType,
    discountValue: roundMoney(numericDiscountVal),
    discountAmount,
    discountReason: String(discountReason || '').trim(),
    taxRate,
    taxAmount,
    totalPayable,
    paymentOption: normalizedOption,
    amountReceived: resolvedPaid,
    newOutstanding,
    previousOutstandingBalance: context.previousOutstandingBalance,
    totalAccountOutstanding: roundMoney(context.previousOutstandingBalance + newOutstanding),
    paymentStatus: derivedPaymentStatus,
    paymentMethod: normalizedMethod,
    paymentDate: paymentDateStr ? startOfDayInTz(paymentDateStr.slice(0, 10), context.timezone) : new Date(),
    transactionReference: String(transactionReference || '').trim(),
    allowAccessWithBalance: Boolean(allowAccessWithBalance),
    notes: String(notes || '').trim(),
    actorUserId: actorUser?._id || null,
  };
}

async function computeBiometricRenewalStatus({ profile, branchId, startDate, context, syncRes, now }) {
  if (!context.biometricSummary.hasEnrollment) {
    return {
      status: 'NOT_ENROLLED',
      label: 'No biometric enrollment',
      message: 'Member has no biometric face/fingerprint template enrolled. Financial renewal succeeded.',
      eligibleNow: context.currentStatus.eligibleForAccess,
      queuedCommandsCount: 0,
      devicesOnlineCount: context.biometricSummary.devicesOnlineCount,
      devicesOfflineCount: context.biometricSummary.devicesOfflineCount,
      hardwareVerified: false,
    };
  }

  if (context.currentStatus.state === 'SUSPENDED' || context.currentStatus.state === 'FROZEN') {
    return {
      status: 'SUSPENDED_RESTRICTED',
      label: 'Access remains restricted',
      message: `Member account is ${context.currentStatus.label.toLowerCase()}. Biometric access was not restored.`,
      eligibleNow: false,
      queuedCommandsCount: 0,
      devicesOnlineCount: context.biometricSummary.devicesOnlineCount,
      devicesOfflineCount: context.biometricSummary.devicesOfflineCount,
      hardwareVerified: false,
    };
  }

  const todayEnd = endOfDayInTz(context.todayDateStr, context.timezone);
  const isFutureStart = new Date(startDate) > todayEnd;
  const eligibleNow = Boolean(syncRes?.eligibility?.eligible);

  if (!eligibleNow && isFutureStart) {
    return {
      status: 'SCHEDULED_FUTURE_START',
      label: 'Scheduled for future start',
      message: `Access will activate automatically on ${getDatePartsInTz(startDate, context.timezone).dateStr}.`,
      eligibleNow: false,
      queuedCommandsCount: syncRes?.queuedCommands?.length || 0,
      devicesOnlineCount: context.biometricSummary.devicesOnlineCount,
      devicesOfflineCount: context.biometricSummary.devicesOfflineCount,
      hardwareVerified: false,
    };
  }

  const queuedCount = syncRes?.queuedCommands?.length || 0;
  if (eligibleNow && queuedCount === 0) {
    return {
      status: 'ACCESS_UNCHANGED_ELIGIBLE',
      label: 'Active access uninterrupted',
      message: 'Member already has active biometric access; existing enrollment and permissions remain uninterrupted.',
      eligibleNow: true,
      queuedCommandsCount: 0,
      devicesOnlineCount: context.biometricSummary.devicesOnlineCount,
      devicesOfflineCount: context.biometricSummary.devicesOfflineCount,
      hardwareVerified: false,
    };
  }

  if (eligibleNow && queuedCount > 0) {
    if (context.biometricSummary.devicesOfflineCount > 0 && context.biometricSummary.devicesOnlineCount === 0) {
      return {
        status: 'SYNC_QUEUED_DEVICE_OFFLINE',
        label: 'Queued (device offline)',
        message: 'Biometric device is currently offline. Access sync command has been queued for delivery when device reconnects.',
        eligibleNow: true,
        queuedCommandsCount: queuedCount,
        devicesOnlineCount: context.biometricSummary.devicesOnlineCount,
        devicesOfflineCount: context.biometricSummary.devicesOfflineCount,
        hardwareVerified: false,
      };
    }

    return {
      status: 'SYNC_IN_PROGRESS',
      label: 'Synchronization queued',
      message: `${queuedCount} device command(s) queued via GymOS Connect. Hardware lock acknowledgment pending.`,
      eligibleNow: true,
      queuedCommandsCount: queuedCount,
      devicesOnlineCount: context.biometricSummary.devicesOnlineCount,
      devicesOfflineCount: context.biometricSummary.devicesOfflineCount,
      hardwareVerified: false,
    };
  }

  return {
    status: 'SYNC_PENDING',
    label: 'Biometric sync pending',
    message: syncRes?.accessDenialReason || 'Access remains pending payment or eligibility verification.',
    eligibleNow,
    queuedCommandsCount: queuedCount,
    devicesOnlineCount: context.biometricSummary.devicesOnlineCount,
    devicesOfflineCount: context.biometricSummary.devicesOfflineCount,
    hardwareVerified: false,
  };
}

async function executeMembershipRenewal({
  tenantId,
  actorUser,
  idempotencyKey,
  payload,
  now = new Date(),
}) {
  const cleanKey = String(idempotencyKey || '').trim();
  if (!cleanKey) {
    const err = new Error('Idempotency key is required for membership renewal.');
    err.statusCode = 400;
    throw err;
  }

  const fingerprint = crypto
    .createHash('sha256')
    .update(JSON.stringify({
      clientProfileId: payload.clientProfileId || null,
      userId: payload.userId || null,
      planId: payload.planId,
      startDateStr: payload.startDateStr || null,
      discountType: payload.discountType || 'NONE',
      discountValue: Number(payload.discountValue || 0),
      paymentOption: payload.paymentOption || 'PAID_IN_FULL',
      amountReceived: payload.amountReceived ?? null,
      paymentMethod: payload.paymentMethod || 'CASH',
    }))
    .digest('hex');

  // Check existing idempotency record
  const existingIdem = await IdempotencyRecord.findOne({
    tenantId,
    operationType: 'MEMBERSHIP_RENEWAL',
    idempotencyKey: cleanKey,
  }).lean();

  if (existingIdem) {
    if (existingIdem.requestFingerprint !== fingerprint) {
      const err = new Error('Idempotency key reuse with different renewal parameters.');
      err.statusCode = 409;
      throw err;
    }
    if (existingIdem.status === 'COMPLETED' && existingIdem.responseBody) {
      return { ...existingIdem.responseBody, idempotentReplay: true };
    }
    if (existingIdem.status === 'PROCESSING') {
      const err = new Error('A renewal request with this idempotency key is already processing.');
      err.statusCode = 409;
      throw err;
    }
  }

  const context = await getRenewalContext({
    tenantId,
    actorUser,
    clientProfileId: payload.clientProfileId,
    userId: payload.userId,
    membershipId: payload.membershipId,
    now,
  });

  const lockKey = `renew:${context.member.clientProfileId}`;
  if (!acquireUserPurchaseLock(lockKey)) {
    const err = new Error('Another renewal operation is already in progress for this member.');
    err.statusCode = 409;
    throw err;
  }

  let idemRecord = null;
  try {
    try {
      idemRecord = await IdempotencyRecord.findOneAndUpdate(
        { tenantId, operationType: 'MEMBERSHIP_RENEWAL', idempotencyKey: cleanKey },
        {
          $setOnInsert: {
            tenantId,
            operationType: 'MEMBERSHIP_RENEWAL',
            idempotencyKey: cleanKey,
            actorUserId: actorUser?._id || null,
            requestFingerprint: fingerprint,
            status: 'PROCESSING',
          },
        },
        { upsert: true, new: true }
      );
    } catch (dupErr) {
      if (dupErr.code === 11000) {
        const err = new Error('Concurrent duplicate renewal request detected.');
        err.statusCode = 409;
        throw err;
      }
      throw dupErr;
    }

    const calc = validateAndComputeRenewal({
      context,
      actorUser,
      ...payload,
    });

    const isEligibleStatus =
      calc.totalPayable === 0 ||
      calc.amountReceived >= calc.totalPayable ||
      calc.allowAccessWithBalance;

    const newMembershipStatus =
      context.currentStatus.state === 'SUSPENDED'
        ? 'PAUSED'
        : isEligibleStatus
        ? 'ACTIVE'
        : 'PENDING_PAYMENT';

    const txResult = await runWithOptionalTransaction(async (session) => {
      const opts = session ? { session } : {};
      const previousMembershipId = context.currentStatus.currentMembership?._id || null;

      const pricingSnapshot = {
        planId: calc.plan._id,
        planName: calc.plan.name,
        planType: calc.plan.planType,
        durationDays: calc.durationDays,
        durationMonths: calc.durationMonths,
        basePrice: calc.membershipFee,
        joiningFee: 0,
        discountType: calc.discountType,
        discountValue: calc.discountValue,
        discountAmount: calc.discountAmount,
        taxRate: calc.taxRate,
        taxAmount: calc.taxAmount,
        finalAmount: calc.totalPayable,
        currency: context.currency.code,
        capturedAt: now,
      };

      const [membership] = await Membership.create(
        [
          {
            tenantId,
            userId: context.member.userId,
            clientProfileId: context.member.clientProfileId,
            branchId: context.member.branch._id,
            planId: calc.plan._id,
            planName: calc.plan.name,
            status: newMembershipStatus,
            startDate: calc.startDate,
            expiryDate: calc.expiryDate,
            durationDays: calc.durationDays,
            durationMonths: calc.durationMonths,
            basePrice: calc.membershipFee,
            joiningFee: 0,
            discountType: calc.discountType,
            discountValue: calc.discountValue,
            discountAmount: calc.discountAmount,
            discountReason: calc.discountReason,
            taxRate: calc.taxRate,
            taxAmount: calc.taxAmount,
            finalAmount: calc.totalPayable,
            amount: calc.totalPayable,
            paymentStatus: calc.paymentStatus,
            paidAmount: calc.amountReceived,
            outstandingAmount: calc.newOutstanding,
            paymentMethod: calc.paymentMethod,
            assignedBy: actorUser?._id || null,
            renewedBy: actorUser?._id || null,
            renewedAt: now,
            previousMembershipId,
            transactionType: context.currentStatus.state === 'CANCELLED' ? 'REACTIVATION' : 'RENEWAL',
            notes: calc.notes,
            pricingSnapshot,
          },
        ],
        opts
      );

      if (previousMembershipId) {
        await Membership.updateOne(
          { _id: previousMembershipId, tenantId },
          { $set: { renewalRequested: false } },
          opts
        );
      }

      let invoice = null;
      let payment = null;
      if (calc.totalPayable > 0 || calc.amountReceived > 0) {
        const finRes = await financeService.createInvoiceAndOptionalPayment({
          tenantId,
          clientId: context.member.userId,
          clientProfileId: context.member.clientProfileId,
          branchId: context.member.branch._id,
          membershipId: membership._id,
          category: 'MEMBERSHIP_RENEWAL',
          description: `Membership Renewal: ${calc.plan.name} (${calc.startDateStr} to ${calc.expiryDateStr})`,
          subtotal: calc.membershipFee,
          joiningFee: 0,
          discount: calc.discountAmount,
          taxRate: calc.taxRate,
          taxAmount: calc.taxAmount,
          totalAmount: calc.totalPayable,
          paidAmount: calc.amountReceived,
          paymentMethod: calc.paymentMethod,
          invoiceDate: calc.paymentDate || now,
          referenceNumber: calc.transactionReference,
          notes: calc.notes || (calc.discountReason ? `Discount: ${calc.discountReason}` : ''),
          createdBy: actorUser?._id || null,
          pendingApproval: false,
          session,
        });
        invoice = finRes.invoice;
        payment = finRes.payment;

        membership.invoiceId = invoice?._id || null;
        membership.invoiceNumber = invoice?.invoiceNumber || '';
        membership.paymentId = payment?._id || null;
        await membership.save(opts);
      }

      const synced = await syncClientProfileMembership({
        userId: context.member.userId,
        clientProfileId: context.member.clientProfileId,
        session,
      });

      return { membership, invoice, payment, profile: synced?.profile || null };
    });

    // Audit log (best-effort)
    PlatformAuditLog.create({
      actorUserId: actorUser?._id || null,
      actorEmail: actorUser?.email || '',
      actorRole: actorUser?.role || '',
      targetTenantId: tenantId,
      action: 'MEMBERSHIP_RENEWED',
      entityType: 'Membership',
      entityId: String(txResult.membership._id),
      metadata: {
        memberId: context.member.memberId,
        planName: calc.plan.name,
        startDateStr: calc.startDateStr,
        expiryDateStr: calc.expiryDateStr,
        totalPayable: calc.totalPayable,
        amountReceived: calc.amountReceived,
        outstandingAmount: calc.newOutstanding,
        invoiceNumber: txResult.invoice?.invoiceNumber || null,
        paymentMethod: calc.paymentMethod,
        isManualVerification: true,
      },
    }).catch(() => {});

    // Post-commit biometric synchronization (never rolls back valid financial renewal)
    let biometricSync = null;
    try {
      const profileDoc = txResult.profile || (await ClientProfile.findById(context.member.clientProfileId));
      const syncRes =
        profileDoc && context.biometricSummary.hasEnrollment
          ? await syncBiometricAccessForClient(profileDoc, { actorUserId: actorUser?._id || null, now })
          : null;
      biometricSync = await computeBiometricRenewalStatus({
        profile: profileDoc,
        branchId: context.member.branch._id,
        startDate: calc.startDate,
        context,
        syncRes,
        now,
      });
    } catch (bioErr) {
      biometricSync = {
        status: 'SYNC_FAILED',
        label: 'Biometric sync failed',
        message: `Financial renewal succeeded, but biometric sync encountered an error: ${bioErr.message}`,
        eligibleNow: false,
        queuedCommandsCount: 0,
        hardwareVerified: false,
      };
    }

    // Post-commit notifications (idempotent via actionRef, failure never fails renewal)
    try {
      const clientLean = await ClientProfile.findById(context.member.clientProfileId).lean();
      if (clientLean) {
        communicationService.triggerMembershipStatusChange({
          client: clientLean,
          membership: txResult.membership,
          branch: context.member.branch,
          status: 'ACTIVE',
          actionRef: `renewal:${txResult.membership._id}`,
        });
        if (txResult.payment && calc.amountReceived > 0) {
          communicationService.triggerMembershipPayment({
            client: clientLean,
            payment: txResult.payment,
            membership: txResult.membership,
            branch: context.member.branch,
          });
        }
      }
    } catch {
      // Non-blocking notification failure
    }

    const responsePayload = {
      success: true,
      message: 'Membership renewed successfully',
      membership: txResult.membership,
      invoice: txResult.invoice
        ? {
            _id: txResult.invoice._id,
            invoiceNumber: txResult.invoice.invoiceNumber,
            totalAmount: txResult.invoice.totalAmount,
            paidAmount: txResult.invoice.paidAmount,
            balanceAmount: txResult.invoice.balanceAmount,
            status: txResult.invoice.status,
          }
        : null,
      payment: txResult.payment
        ? {
            _id: txResult.payment._id,
            receiptNumber: txResult.payment.receiptNumber || '',
            transactionId: txResult.payment.transactionId || '',
            amount: txResult.payment.amount,
            paymentMethod: txResult.payment.paymentMethod,
            status: txResult.payment.status,
          }
        : null,
      summary: {
        memberName: context.member.name,
        planName: calc.plan.name,
        startDateStr: calc.startDateStr,
        expiryDateStr: calc.expiryDateStr,
        totalPayable: calc.totalPayable,
        amountReceived: calc.amountReceived,
        newOutstanding: calc.newOutstanding,
        totalAccountOutstanding: calc.totalAccountOutstanding,
        currencySymbol: context.currency.symbol,
      },
      biometricSync,
    };

    if (idemRecord) {
      await IdempotencyRecord.updateOne(
        { _id: idemRecord._id },
        { $set: { status: 'COMPLETED', responseBody: responsePayload, completedAt: new Date() } }
      ).catch(() => {});
    }

    return responsePayload;
  } catch (err) {
    if (idemRecord) {
      await IdempotencyRecord.deleteOne({ _id: idemRecord._id, status: 'PROCESSING' }).catch(() => {});
    }
    throw err;
  } finally {
    releaseUserPurchaseLock(lockKey);
  }
}

module.exports = {
  getRenewalContext,
  validateAndComputeRenewal,
  executeMembershipRenewal,
  calculateExpiryDateStr,
  addCalendarMonthsToDateStr,
  addDaysToDateStr,
};
