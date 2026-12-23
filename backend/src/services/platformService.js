const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const TrainerProfile = require('../models/TrainerProfile');
const Membership = require('../models/Membership');
const MembershipPlan = require('../models/MembershipPlan');
const Payment = require('../models/Payment');
const Attendance = require('../models/Attendance');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricDeviceLog = require('../models/BiometricDeviceLog');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BridgeRegistration = require('../models/BridgeRegistration');
const SaasPlan = require('../models/SaasPlan');
const SaasSubscription = require('../models/SaasSubscription');
const SaasPayment = require('../models/SaasPayment');
const SaasInvoice = require('../models/SaasInvoice');
const SaasWebhookEvent = require('../models/SaasWebhookEvent');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const SupportTicket = require('../models/SupportTicket');
const PlatformAnnouncement = require('../models/PlatformAnnouncement');
const PlatformSupportAccessSession = require('../models/PlatformSupportAccessSession');
const PlatformSettings = require('../models/PlatformSettings');
const generateToken = require('../utils/generateToken');
const { PLATFORM_ROLES, isPlatformRole, getPermissionsForRole } = require('../utils/platformPermissions');
const saasSubscriptionService = require('./saasSubscriptionService');
const { SUPPORTED_DEVICE_MODELS } = require('./biometricAdapters/deviceCatalog');

async function recordAuditLog({
  actorUserId,
  actorRole,
  action,
  targetEntity,
  targetId = '',
  tenantId = null,
  previousState = null,
  newState = null,
  reason = '',
  req = null,
}) {
  if (!actorUserId) return null;
  return PlatformAuditLog.create({
    actorUserId,
    actorRole: actorRole || 'PLATFORM_ADMIN',
    action,
    targetEntity,
    targetId: String(targetId || ''),
    tenantId: tenantId || null,
    previousState,
    newState,
    reason: String(reason || '').trim(),
    ipAddress: req?.ip || req?.socket?.remoteAddress || '',
    userAgent: String(req?.headers?.['user-agent'] || '').slice(0, 200),
  });
}

async function platformLogin({ email, password, mfaCode = '', recoveryCode = '', req = null }) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!cleanEmail || !password) {
    const err = new Error('Email and password are required.');
    err.statusCode = 400;
    throw err;
  }

  const user = await User.findOne({ email: cleanEmail }).select('+password +mfa.secretEncrypted +mfa.recoveryCodeHashes');
  if (!user || !(await user.matchPassword(password))) {
    const { logSecurityEvent } = require('../utils/securityAudit');
    logSecurityEvent({
      action: 'PLATFORM_LOGIN_FAILED',
      actorUserId: user?._id || null,
      actorRole: user?.role || 'ANONYMOUS',
      targetEntity: 'User',
      targetId: user?._id || null,
      outcome: 'FAILURE',
      reason: 'Invalid platform administrator credentials',
      req,
    });
    const err = new Error('Invalid platform administrator credentials.');
    err.statusCode = 401;
    throw err;
  }

  if (!isPlatformRole(user.role)) {
    const err = new Error('Forbidden: this login is restricted to Man & Machine platform staff.');
    err.statusCode = 403;
    throw err;
  }

  if (user.status !== 'ACTIVE') {
    const err = new Error('Platform account is disabled or suspended.');
    err.statusCode = 403;
    throw err;
  }

  if (user.mfa && user.mfa.enabled) {
    const { verifyTotpCode, hashRecoveryCode, decryptMfaSecret } = require('../utils/totpMfa');
    let mfaOk = false;
    if (mfaCode && user.mfa.secretEncrypted) {
      const activeSecret = decryptMfaSecret(user.mfa.secretEncrypted);
      mfaOk = verifyTotpCode(activeSecret, mfaCode);
    } else if (recoveryCode && Array.isArray(user.mfa.recoveryCodeHashes)) {
      const rHash = hashRecoveryCode(recoveryCode);
      const idx = user.mfa.recoveryCodeHashes.indexOf(rHash);
      if (idx !== -1) {
        mfaOk = true;
        user.mfa.recoveryCodeHashes.splice(idx, 1);
      }
    }
    if (!mfaOk) {
      const mfaErr = new Error('Multi-factor authentication verification code required.');
      mfaErr.statusCode = 401;
      mfaErr.code = 'MFA_REQUIRED';
      throw mfaErr;
    }
  }

  user.lastLoginAt = new Date();
  await user.save();

  await recordAuditLog({
    actorUserId: user._id,
    actorRole: user.role,
    action: 'PLATFORM_LOGIN',
    targetEntity: 'User',
    targetId: user._id,
    reason: 'Platform control center login',
    req,
  });

  const token = generateToken(user);
  return {
    token,
    user: {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      permissions: getPermissionsForRole(user.role),
      lastLoginAt: user.lastLoginAt,
    },
  };
}

function resolveDashboardDateWindow({ days = 30, from = '', to = '' } = {}) {
  const now = new Date();
  const todayEnd = new Date(now);
  todayEnd.setHours(23, 59, 59, 999);

  const parsedFrom = from ? new Date(from) : null;
  const parsedTo = to ? new Date(to) : null;
  const isCustom = Boolean(
    parsedFrom &&
    parsedTo &&
    !Number.isNaN(parsedFrom.getTime()) &&
    !Number.isNaN(parsedTo.getTime()) &&
    parsedFrom <= parsedTo
  );

  let periodStart;
  let periodEnd;
  let periodDays;

  if (isCustom) {
    periodStart = new Date(parsedFrom);
    periodStart.setHours(0, 0, 0, 0);
    periodEnd = new Date(parsedTo);
    periodEnd.setHours(23, 59, 59, 999);
    periodDays = Math.max(1, Math.min(366, Math.round((periodEnd - periodStart) / 86400000) + 1));
  } else {
    periodDays = [7, 30, 90].includes(Number(days)) ? Number(days) : 30;
    periodEnd = todayEnd;
    periodStart = new Date(now);
    periodStart.setHours(0, 0, 0, 0);
    periodStart.setDate(periodStart.getDate() - (periodDays - 1));
  }

  const prevDurationMs = periodEnd.getTime() - periodStart.getTime() + 1;
  const previousPeriodEnd = new Date(periodStart.getTime() - 1);
  const previousPeriodStart = new Date(previousPeriodEnd.getTime() - prevDurationMs + 1);

  return {
    isCustom,
    periodDays,
    periodStart,
    periodEnd,
    previousPeriodStart,
    previousPeriodEnd,
  };
}

function buildDateBuckets(days, startDate = null) {
  const buckets = [];
  const start = startDate ? new Date(startDate) : new Date();
  if (!startDate) {
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (days - 1));
  } else {
    start.setHours(0, 0, 0, 0);
  }
  for (let i = 0; i < days; i += 1) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    const key = d.toISOString().slice(0, 10);
    buckets.push({
      date: key,
      label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
    });
  }
  return buckets;
}

function calcPctChange(current, previous) {
  const curr = Number(current || 0);
  const prev = Number(previous || 0);
  if (!Number.isFinite(prev) || prev <= 0) return null;
  return Math.round(((curr - prev) / prev) * 1000) / 10;
}

function computeNormalizedMonthlyMrr(subscription) {
  if (!subscription || subscription.status !== 'ACTIVE' || !subscription.planId?.pricing) return 0;
  const pricing = subscription.planId.pricing;
  const price =
    subscription.customPriceOverride !== null && subscription.customPriceOverride !== undefined
      ? Number(subscription.customPriceOverride)
      : subscription.billingInterval === 'ANNUAL'
        ? Number(pricing.annual || 0) / 12
        : subscription.billingInterval === 'QUARTERLY'
          ? Number(pricing.quarterly || 0) / 3
          : Number(pricing.monthly || 0);
  return price * (1 - (Number(subscription.discountPercent || 0) / 100));
}

async function getPlatformDashboard({
  days = 30,
  from = '',
  to = '',
  environment = 'LIVE',
  refresh = false,
  gymSearch = '',
  gymStatus = 'ALL',
  gymSortBy = 'lastActivity',
  gymSortDir = 'desc',
  gymPage = 1,
  gymLimit = 8,
} = {}) {
  const envMode = ['LIVE', 'SANDBOX', 'ALL'].includes(String(environment || 'LIVE').toUpperCase())
    ? String(environment || 'LIVE').toUpperCase()
    : 'LIVE';
  const windowInfo = resolveDashboardDateWindow({ days, from, to });
  const { isCustom, periodDays, periodStart, periodEnd, previousPeriodStart, previousPeriodEnd } = windowInfo;

  const safeGymPage = Math.max(1, Number(gymPage) || 1);
  const safeGymLimit = Math.min(50, Math.max(5, Number(gymLimit) || 8));
  const cleanGymSearch = String(gymSearch || '').trim();
  const cleanGymStatus = String(gymStatus || 'ALL').toUpperCase();
  const cleanGymSortBy = String(gymSortBy || 'lastActivity');
  const cleanGymSortDir = String(gymSortDir || 'desc').toLowerCase() === 'asc' ? 1 : -1;

  // Redis short-TTL cache for default overview queries (bypassed on explicit refresh or custom table pagination/search)
  const redisManager = require('../config/redis');
  const canUseCache =
    !refresh &&
    !cleanGymSearch &&
    cleanGymStatus === 'ALL' &&
    safeGymPage === 1 &&
    cleanGymSortBy === 'lastActivity' &&
    cleanGymSortDir === -1;
  const cacheKey = `platform:dashboard:v2:${envMode}:${periodStart.toISOString().slice(0, 10)}:${periodEnd.toISOString().slice(0, 10)}:${safeGymLimit}`;
  if (canUseCache) {
    try {
      const cached = await redisManager.getJson(cacheKey);
      if (cached) return { ...cached, cached: true };
    } catch {
      // Cache miss or unavailable; continue live query
    }
  }

  const tenantEnvFilter =
    envMode === 'LIVE'
      ? { isTestTenant: { $ne: true } }
      : envMode === 'SANDBOX'
      ? { isTestTenant: true }
      : {};
  const matchingTenants = await Tenant.find({ ...tenantEnvFilter, status: { $ne: 'ARCHIVED' } })
    .select('_id name slug city status isTestTenant createdAt updatedAt')
    .lean();
  const scopedTenantIds = matchingTenants.map((t) => t._id);
  const tenantScopeMatch = envMode === 'ALL' ? {} : { tenantId: { $in: scopedTenantIds } };

  const saasPaymentEnvMatch =
    envMode === 'LIVE'
      ? { environment: { $ne: 'SANDBOX' }, isTestTransaction: { $ne: true } }
      : envMode === 'SANDBOX'
      ? { $or: [{ environment: 'SANDBOX' }, { isTestTransaction: true }] }
      : {};
  const saasInvoiceEnvMatch =
    envMode === 'LIVE'
      ? { environment: { $ne: 'SANDBOX' }, isTestInvoice: { $ne: true } }
      : envMode === 'SANDBOX'
      ? { $or: [{ environment: 'SANDBOX' }, { isTestInvoice: true }] }
      : {};

  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const expiringCutoff = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const fiveMinAgo = new Date(now.getTime() - 5 * 60 * 1000);

  const OperationalIncident = require('../models/OperationalIncident');
  const OperationalAlert = require('../models/OperationalAlert');
  const MigrationSession = require('../models/MigrationSession');

  const [
    systemHealth,
    openIncidents,
    openOperationalAlerts,
    allPlans,
    scopedSubscriptions,
    allBranches,
    memberStatusAgg,
    unassignedMemberCount,
    membershipAgg,
    membershipPeriodBreakdown,
    totalEmployees,
    activeEmployees,
    totalTrainers,
    todayAttendanceAgg,
    gymRevenuePeriodAgg,
    gymRevenueTotalAgg,
    saasPaymentStatsAgg,
    saasPaymentByCurrencyAgg,
    saasPaymentTrendAgg,
    saasRefundPeriodAgg,
    saasInvoiceStatsAgg,
    saasPreviousPeriodCollectedAgg,
    newTenantsInPeriod,
    newTenantsPrevPeriod,
    tenantRegTrendAgg,
    subConversionTrendAgg,
    subCancelTrendAgg,
    deviceAgg,
    failedBiometricCmds,
    pendingBiometricCmds,
    bridgeStatsAgg,
    openTicketsCount,
    highPriorityTicketsCount,
    failedMigrationsCount,
    pendingMigrationsCount,
    pendingOnboardingCount,
    branchMembersAgg,
    branchMembershipsAgg,
    branchTodayAttendanceAgg,
    branchMonthRevenueAgg,
    tenantBranchCountsAgg,
    tenantMemberCountsAgg,
    tenantActiveMembershipCountsAgg,
    tenantDeviceCountsAgg,
    tenantBridgeCountsAgg,
    membershipTrendAgg,
    gymRevenueTrendAgg,
    attendanceTrendAgg,
    recentTenants,
    recentSaasPayments,
    recentAuditLogs,
    recentMigrations,
    recentTickets,
    recentEmployees,
  ] = await Promise.all([
    getSystemHealth().catch(() => null),
    OperationalIncident.find({ status: { $in: ['OPEN', 'INVESTIGATING', 'IDENTIFIED', 'MONITORING'] } })
      .select('title severity status startedAt')
      .sort({ startedAt: -1 })
      .limit(10)
      .lean()
      .catch(() => []),
    OperationalAlert.find({ status: { $in: ['OPEN', 'ACKNOWLEDGED'] } })
      .select('title severity category status createdAt')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean()
      .catch(() => []),
    SaasPlan.find({}).select('name code pricing sortOrder').sort({ sortOrder: 1 }).lean(),
    SaasSubscription.find(tenantScopeMatch)
      .populate('planId', 'name code pricing')
      .populate('tenantId', 'name isTestTenant status')
      .lean(),
    Branch.find(tenantScopeMatch)
      .select('name city code isActive tenantId createdAt updatedAt')
      .populate('tenantId', 'name slug status isTestTenant')
      .sort({ isActive: -1, createdAt: 1 })
      .lean(),
    ClientProfile.aggregate([
      { $match: { ...tenantScopeMatch, isDeleted: { $ne: true } } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    ClientProfile.countDocuments({ ...tenantScopeMatch, isDeleted: { $ne: true }, status: 'ACTIVE', branchId: null }),
    Membership.aggregate([
      { $match: { ...tenantScopeMatch, isDeleted: { $ne: true } } },
      {
        $group: {
          _id: null,
          active: { $sum: { $cond: [{ $eq: ['$status', 'ACTIVE'] }, 1, 0] } },
          expiringSoon: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$status', 'ACTIVE'] },
                    { $gte: ['$expiryDate', now] },
                    { $lte: ['$expiryDate', expiringCutoff] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          expired: { $sum: { $cond: [{ $eq: ['$status', 'EXPIRED'] }, 1, 0] } },
        },
      },
    ]),
    Membership.aggregate([
      {
        $match: {
          ...tenantScopeMatch,
          isDeleted: { $ne: true },
          createdAt: { $gte: periodStart, $lte: periodEnd },
        },
      },
      {
        $group: {
          _id: null,
          totalCreated: { $sum: 1 },
          newInitial: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: [{ $ifNull: ['$transactionType', 'INITIAL'] }, 'INITIAL'] },
                    { $not: [{ $regexMatch: { input: { $ifNull: ['$notes', ''] }, regex: /migrated|imported/i } }] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          renewals: {
            $sum: { $cond: [{ $ne: [{ $ifNull: ['$transactionType', 'INITIAL'] }, 'INITIAL'] }, 1, 0] },
          },
          importedHistorical: {
            $sum: {
              $cond: [
                { $regexMatch: { input: { $ifNull: ['$notes', ''] }, regex: /migrated|imported/i } },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
    Employee.countDocuments({ ...tenantScopeMatch, isDeleted: { $ne: true } }),
    Employee.countDocuments({ ...tenantScopeMatch, isDeleted: { $ne: true }, employmentStatus: 'ACTIVE' }),
    TrainerProfile.countDocuments(tenantScopeMatch),
    Attendance.aggregate([
      { $match: { ...tenantScopeMatch, checkInTime: { $gte: startOfToday } } },
      {
        $group: {
          _id: null,
          totalCheckIns: { $sum: 1 },
          uniqueMembers: { $addToSet: { $ifNull: ['$clientProfileId', '$userId'] } },
          currentlyActive: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ['$checkOutTime', null] }, { $ne: ['$eventType', 'CHECK_OUT'] }] },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
    Payment.aggregate([
      { $match: { ...tenantScopeMatch, status: 'PAID', date: { $gte: periodStart, $lte: periodEnd } } },
      { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    Payment.aggregate([
      { $match: { ...tenantScopeMatch, status: 'PAID' } },
      {
        $group: {
          _id: null,
          totalCollected: { $sum: '$amount' },
          currentMonthCollected: { $sum: { $cond: [{ $gte: ['$date', startOfMonth] }, '$amount', 0] } },
        },
      },
    ]),
    SaasPayment.aggregate([
      { $match: saasPaymentEnvMatch },
      {
        $group: {
          _id: null,
          collectedAllTime: { $sum: { $cond: [{ $eq: ['$status', 'CAPTURED'] }, '$amount', 0] } },
          collectedAllTimeCount: { $sum: { $cond: [{ $eq: ['$status', 'CAPTURED'] }, 1, 0] } },
          collectedPeriod: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$status', 'CAPTURED'] },
                    { $gte: [{ $ifNull: ['$paidAt', '$createdAt'] }, periodStart] },
                    { $lte: [{ $ifNull: ['$paidAt', '$createdAt'] }, periodEnd] },
                  ],
                },
                '$amount',
                0,
              ],
            },
          },
          collectedPeriodCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$status', 'CAPTURED'] },
                    { $gte: [{ $ifNull: ['$paidAt', '$createdAt'] }, periodStart] },
                    { $lte: [{ $ifNull: ['$paidAt', '$createdAt'] }, periodEnd] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          failedCount: { $sum: { $cond: [{ $eq: ['$status', 'FAILED'] }, 1, 0] } },
          failedAmount: { $sum: { $cond: [{ $eq: ['$status', 'FAILED'] }, '$amount', 0] } },
        },
      },
    ]),
    SaasPayment.aggregate([
      {
        $match: {
          ...saasPaymentEnvMatch,
          status: 'CAPTURED',
          $or: [{ paidAt: { $gte: periodStart, $lte: periodEnd } }, { createdAt: { $gte: periodStart, $lte: periodEnd } }],
        },
      },
      { $group: { _id: { $ifNull: ['$currency', 'INR'] }, total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    SaasPayment.aggregate([
      {
        $match: {
          ...saasPaymentEnvMatch,
          status: 'CAPTURED',
          $expr: {
            $and: [
              { $gte: [{ $ifNull: ['$paidAt', '$createdAt'] }, periodStart] },
              { $lte: [{ $ifNull: ['$paidAt', '$createdAt'] }, periodEnd] },
            ],
          },
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: { $ifNull: ['$paidAt', '$createdAt'] } } },
          amount: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]),
    SaasPayment.aggregate([
      {
        $match: {
          ...saasPaymentEnvMatch,
          status: 'REFUNDED',
          createdAt: { $gte: periodStart, $lte: periodEnd },
        },
      },
      { $group: { _id: null, total: { $sum: '$refund.amount' }, count: { $sum: 1 } } },
    ]),
    SaasInvoice.aggregate([
      { $match: { ...saasInvoiceEnvMatch, status: { $in: ['ISSUED', 'OVERDUE'] } } },
      {
        $group: {
          _id: null,
          totalAmount: { $sum: '$totalAmount' },
          totalCount: { $sum: 1 },
          overdueCount: { $sum: { $cond: [{ $eq: ['$status', 'OVERDUE'] }, 1, 0] } },
          overdueAmount: { $sum: { $cond: [{ $eq: ['$status', 'OVERDUE'] }, '$totalAmount', 0] } },
        },
      },
    ]),
    SaasPayment.aggregate([
      {
        $match: {
          ...saasPaymentEnvMatch,
          status: 'CAPTURED',
          $expr: {
            $and: [
              { $gte: [{ $ifNull: ['$paidAt', '$createdAt'] }, previousPeriodStart] },
              { $lte: [{ $ifNull: ['$paidAt', '$createdAt'] }, previousPeriodEnd] },
            ],
          },
        },
      },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]),
    Tenant.countDocuments({ ...tenantEnvFilter, status: { $ne: 'ARCHIVED' }, createdAt: { $gte: periodStart, $lte: periodEnd } }),
    Tenant.countDocuments({ ...tenantEnvFilter, status: { $ne: 'ARCHIVED' }, createdAt: { $gte: previousPeriodStart, $lte: previousPeriodEnd } }),
    Tenant.aggregate([
      { $match: { ...tenantEnvFilter, status: { $ne: 'ARCHIVED' }, createdAt: { $gte: periodStart, $lte: periodEnd } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } },
    ]),
    SaasSubscription.aggregate([
      { $match: { ...tenantScopeMatch, createdAt: { $gte: periodStart, $lte: periodEnd } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          trials: { $sum: { $cond: [{ $eq: ['$status', 'TRIALING'] }, 1, 0] } },
          paid: { $sum: { $cond: [{ $eq: ['$status', 'ACTIVE'] }, 1, 0] } },
        },
      },
    ]),
    SaasSubscription.aggregate([
      { $match: { ...tenantScopeMatch, cancelledAt: { $gte: periodStart, $lte: periodEnd } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$cancelledAt' } }, count: { $sum: 1 } } },
    ]),
    BiometricDevice.aggregate([
      { $match: tenantScopeMatch },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          online: { $sum: { $cond: [{ $gte: ['$lastSeenAt', fiveMinAgo] }, 1, 0] } },
          statusOnline: { $sum: { $cond: [{ $eq: ['$status', 'ONLINE'] }, 1, 0] } },
        },
      },
    ]),
    BiometricDeviceCommand.countDocuments({ ...tenantScopeMatch, status: 'FAILED' }),
    BiometricDeviceCommand.countDocuments({ ...tenantScopeMatch, status: { $in: ['PENDING', 'SENT'] } }),
    BridgeRegistration.aggregate([
      { $match: { ...tenantScopeMatch, status: 'ACTIVE' } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          connected: { $sum: { $cond: [{ $gte: ['$lastHeartbeatAt', fiveMinAgo] }, 1, 0] } },
          lastHeartbeatAt: { $max: '$lastHeartbeatAt' },
        },
      },
    ]),
    SupportTicket.countDocuments({ ...tenantScopeMatch, status: { $in: ['OPEN', 'IN_PROGRESS'] } }),
    SupportTicket.countDocuments({ ...tenantScopeMatch, status: { $in: ['OPEN', 'IN_PROGRESS'] }, priority: { $in: ['HIGH', 'URGENT', 'CRITICAL'] } }),
    MigrationSession.countDocuments({ ...tenantScopeMatch, status: 'FAILED' }).catch(() => 0),
    MigrationSession.countDocuments({ ...tenantScopeMatch, status: { $nin: ['COMPLETED', 'FAILED', 'CANCELLED', 'ROLLED_BACK'] } }).catch(() => 0),
    Tenant.countDocuments({ ...tenantEnvFilter, status: { $ne: 'ARCHIVED' }, onboardingStatus: { $in: ['PENDING', 'IN_PROGRESS'] } }).catch(() => 0),
    ClientProfile.aggregate([
      { $match: { ...tenantScopeMatch, isDeleted: { $ne: true }, status: 'ACTIVE', branchId: { $ne: null } } },
      { $group: { _id: '$branchId', count: { $sum: 1 } } },
    ]),
    Membership.aggregate([
      { $match: { ...tenantScopeMatch, isDeleted: { $ne: true }, status: 'ACTIVE', branchId: { $ne: null } } },
      { $group: { _id: '$branchId', count: { $sum: 1 } } },
    ]),
    Attendance.aggregate([
      { $match: { ...tenantScopeMatch, checkInTime: { $gte: startOfToday }, branchId: { $ne: null } } },
      { $group: { _id: '$branchId', count: { $sum: 1 } } },
    ]),
    Payment.aggregate([
      { $match: { ...tenantScopeMatch, status: 'PAID', date: { $gte: startOfMonth }, branchId: { $ne: null } } },
      { $group: { _id: '$branchId', total: { $sum: '$amount' } } },
    ]),
    Branch.aggregate([
      { $match: tenantScopeMatch },
      { $group: { _id: '$tenantId', count: { $sum: 1 }, lastAt: { $max: '$updatedAt' } } },
    ]),
    ClientProfile.aggregate([
      { $match: { ...tenantScopeMatch, isDeleted: { $ne: true } } },
      { $group: { _id: '$tenantId', count: { $sum: 1 }, lastAt: { $max: '$createdAt' } } },
    ]),
    Membership.aggregate([
      { $match: { ...tenantScopeMatch, isDeleted: { $ne: true }, status: 'ACTIVE' } },
      { $group: { _id: '$tenantId', count: { $sum: 1 } } },
    ]),
    BiometricDevice.aggregate([
      { $match: tenantScopeMatch },
      {
        $group: {
          _id: '$tenantId',
          total: { $sum: 1 },
          online: { $sum: { $cond: [{ $or: [{ $gte: ['$lastSeenAt', fiveMinAgo] }, { $eq: ['$status', 'ONLINE'] }] }, 1, 0] } },
        },
      },
    ]),
    BridgeRegistration.aggregate([
      { $match: { ...tenantScopeMatch, status: 'ACTIVE' } },
      {
        $group: {
          _id: '$tenantId',
          total: { $sum: 1 },
          online: { $sum: { $cond: [{ $gte: ['$lastHeartbeatAt', fiveMinAgo] }, 1, 0] } },
        },
      },
    ]),
    Membership.aggregate([
      { $match: { ...tenantScopeMatch, isDeleted: { $ne: true }, createdAt: { $gte: periodStart, $lte: periodEnd } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          total: { $sum: 1 },
          newInitial: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: [{ $ifNull: ['$transactionType', 'INITIAL'] }, 'INITIAL'] },
                    { $not: [{ $regexMatch: { input: { $ifNull: ['$notes', ''] }, regex: /migrated|imported/i } }] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          renewals: {
            $sum: { $cond: [{ $ne: [{ $ifNull: ['$transactionType', 'INITIAL'] }, 'INITIAL'] }, 1, 0] },
          },
          imported: {
            $sum: {
              $cond: [{ $regexMatch: { input: { $ifNull: ['$notes', ''] }, regex: /migrated|imported/i } }, 1, 0],
            },
          },
        },
      },
    ]),
    Payment.aggregate([
      { $match: { ...tenantScopeMatch, status: 'PAID', date: { $gte: periodStart, $lte: periodEnd } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$date' } }, amount: { $sum: '$amount' } } },
    ]),
    Attendance.aggregate([
      { $match: { ...tenantScopeMatch, checkInTime: { $gte: periodStart, $lte: periodEnd } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$checkInTime' } }, count: { $sum: 1 } } },
    ]),
    Tenant.find({ ...tenantEnvFilter, status: { $ne: 'ARCHIVED' } }).select('name slug status isTestTenant createdAt').sort({ createdAt: -1 }).limit(5).lean(),
    SaasPayment.find(saasPaymentEnvMatch)
      .select('amount status environment tenantId planId paidAt createdAt')
      .populate('tenantId', 'name')
      .populate('planId', 'name')
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
    PlatformAuditLog.find(envMode === 'ALL' ? {} : { $or: [{ tenantId: null }, tenantScopeMatch] })
      .select('action targetEntity tenantId reason createdAt')
      .populate('tenantId', 'name')
      .sort({ createdAt: -1 })
      .limit(6)
      .lean()
      .catch(() => []),
    MigrationSession.find(tenantScopeMatch)
      .select('name migrationType status tenantId progress createdAt updatedAt')
      .populate('tenantId', 'name')
      .sort({ updatedAt: -1 })
      .limit(4)
      .lean()
      .catch(() => []),
    SupportTicket.find(tenantScopeMatch)
      .select('ticketNumber subject status priority tenantId createdAt')
      .populate('tenantId', 'name')
      .sort({ createdAt: -1 })
      .limit(4)
      .lean()
      .catch(() => []),
    Employee.find({ ...tenantScopeMatch, isDeleted: { $ne: true } })
      .select('fullName designation branchId tenantId createdAt')
      .populate('branchId', 'name city')
      .populate('tenantId', 'name')
      .sort({ createdAt: -1 })
      .limit(3)
      .lean(),
  ]);

  // Tenant counts
  const tenantCounts = { ACTIVE: 0, SUSPENDED: 0, INACTIVE: 0 };
  for (const t of matchingTenants) {
    if (tenantCounts[t.status] !== undefined) tenantCounts[t.status] += 1;
  }

  // Subscription metrics & plan distribution (scoped to selected environment)
  const subStatusCounts = {
    TRIALING: 0,
    ACTIVE: 0,
    PAST_DUE: 0,
    GRACE_PERIOD: 0,
    SUSPENDED: 0,
    CANCELLED: 0,
    EXPIRED: 0,
  };
  let mrr = 0;
  let liveMrr = 0;
  let sandboxMrr = 0;
  let livePayingGyms = 0;
  let sandboxPayingGyms = 0;
  let liveTrialGyms = 0;
  let sandboxTrialGyms = 0;
  let expiringSubscriptionsCount = 0;
  let upcomingTrialExpirations = 0;
  let cancelledInPeriod = 0;
  let convertedToPaidTotal = 0;
  let totalTrialsEvaluated = 0;

  const planContribMap = new Map();
  for (const p of allPlans) {
    planContribMap.set(String(p._id), {
      planId: String(p._id),
      planName: p.name,
      planCode: p.code,
      totalGyms: 0,
      activeGyms: 0,
      trialingGyms: 0,
      mrrContribution: 0,
    });
  }

  const subByTenantId = new Map();
  for (const s of scopedSubscriptions) {
    const tid = String(s.tenantId?._id || s.tenantId || '');
    if (tid && !subByTenantId.has(tid)) subByTenantId.set(tid, s);

    if (subStatusCounts[s.status] !== undefined) subStatusCounts[s.status] += 1;
    const isSandboxTenant = Boolean(s.tenantId?.isTestTenant);
    const monthly = computeNormalizedMonthlyMrr(s);
    if (s.status === 'ACTIVE') {
      if (isSandboxTenant) {
        sandboxPayingGyms += 1;
        sandboxMrr += monthly;
      } else {
        livePayingGyms += 1;
        liveMrr += monthly;
      }
      if (envMode !== 'ALL' || !isSandboxTenant) {
        mrr += monthly;
      }
      if (s.currentPeriodEnd && new Date(s.currentPeriodEnd) >= now && new Date(s.currentPeriodEnd) <= expiringCutoff) {
        expiringSubscriptionsCount += 1;
      }
    }
    if (s.status === 'TRIALING') {
      if (isSandboxTenant) sandboxTrialGyms += 1;
      else liveTrialGyms += 1;
      if (s.trialEndDate && new Date(s.trialEndDate) >= now && new Date(s.trialEndDate) <= expiringCutoff) {
        upcomingTrialExpirations += 1;
      }
    }
    if (s.cancelledAt && new Date(s.cancelledAt) >= periodStart && new Date(s.cancelledAt) <= periodEnd) {
      cancelledInPeriod += 1;
    }
    if (s.trialEndDate || s.status === 'TRIALING') {
      totalTrialsEvaluated += 1;
      if (s.status === 'ACTIVE') convertedToPaidTotal += 1;
    }

    const pid = String(s.planId?._id || '');
    if (pid) {
      if (!planContribMap.has(pid)) {
        planContribMap.set(pid, {
          planId: pid,
          planName: s.planId?.name || 'Custom Plan',
          planCode: s.planId?.code || '',
          totalGyms: 0,
          activeGyms: 0,
          trialingGyms: 0,
          mrrContribution: 0,
        });
      }
      const entry = planContribMap.get(pid);
      entry.totalGyms += 1;
      if (s.status === 'ACTIVE') {
        entry.activeGyms += 1;
        if (envMode !== 'ALL' || !isSandboxTenant) {
          entry.mrrContribution = Math.round((entry.mrrContribution + monthly) * 100) / 100;
        }
      } else if (s.status === 'TRIALING') {
        entry.trialingGyms += 1;
      }
    }
  }

  mrr = Math.round(mrr * 100) / 100;
  const arr = Math.round(mrr * 12 * 100) / 100;
  liveMrr = Math.round(liveMrr * 100) / 100;
  sandboxMrr = Math.round(sandboxMrr * 100) / 100;

  const payingGyms = envMode === 'SANDBOX' ? sandboxPayingGyms : envMode === 'ALL' ? livePayingGyms : livePayingGyms;
  const trialGyms = envMode === 'SANDBOX' ? sandboxTrialGyms : envMode === 'ALL' ? liveTrialGyms + sandboxTrialGyms : liveTrialGyms;
  const churnDenom = subStatusCounts.ACTIVE + subStatusCounts.TRIALING + cancelledInPeriod;
  const churnRatePct = churnDenom > 0 ? Math.round((cancelledInPeriod / churnDenom) * 1000) / 10 : null;
  const trialToPaidRatePct = totalTrialsEvaluated > 0 ? Math.round((convertedToPaidTotal / totalTrialsEvaluated) * 1000) / 10 : null;
  const arpu = payingGyms > 0 ? Math.round((mrr / payingGyms) * 100) / 100 : null;

  const saasPayStats = saasPaymentStatsAgg[0] || {
    collectedAllTime: 0,
    collectedAllTimeCount: 0,
    collectedPeriod: 0,
    collectedPeriodCount: 0,
    failedCount: 0,
    failedAmount: 0,
  };
  const saasPrevCollected = saasPreviousPeriodCollectedAgg[0]?.total || 0;
  const saasRefundStats = saasRefundPeriodAgg[0] || { total: 0, count: 0 };
  const saasInvStats = saasInvoiceStatsAgg[0] || { totalAmount: 0, totalCount: 0, overdueCount: 0, overdueAmount: 0 };

  const gymPeriodStats = gymRevenuePeriodAgg[0] || { total: 0, count: 0 };
  const gymTotalStats = gymRevenueTotalAgg[0] || { totalCollected: 0, currentMonthCollected: 0 };

  // Platform Health & Infrastructure
  const criticalIncidents = openIncidents.filter((i) => i.severity === 'CRITICAL');
  let platformHealthStatus = 'UNKNOWN';
  let platformHealthLabel = 'Unknown';
  if (systemHealth) {
    if (systemHealth.maintenanceState?.active) {
      platformHealthStatus = 'MAINTENANCE';
      platformHealthLabel = 'Maintenance';
    } else if (systemHealth.databaseStatus !== 'CONNECTED') {
      platformHealthStatus = 'MAJOR_OUTAGE';
      platformHealthLabel = 'Major Outage';
    } else if (criticalIncidents.length > 0 || (systemHealth.queueHealth?.enabled && !systemHealth.queueHealth?.healthy)) {
      platformHealthStatus = 'PARTIAL_OUTAGE';
      platformHealthLabel = 'Partial Outage';
    } else if ((systemHealth.degradedReasons || []).length > 0 || systemHealth.overallStatus === 'DEGRADED') {
      platformHealthStatus = 'DEGRADED';
      platformHealthLabel = 'Degraded Performance';
    } else {
      platformHealthStatus = 'OPERATIONAL';
      platformHealthLabel = 'Operational';
    }
  }

  const deviceStats = deviceAgg[0] || { total: 0, online: 0, statusOnline: 0 };
  const effectiveOnlineDevices = Math.max(deviceStats.online || 0, deviceStats.statusOnline || 0);
  const offlineDevices = Math.max(0, (deviceStats.total || 0) - effectiveOnlineDevices);
  const bridgeStats = bridgeStatsAgg[0] || { total: 0, connected: 0, lastHeartbeatAt: null };
  const disconnectedBridges = Math.max(0, (bridgeStats.total || 0) - (bridgeStats.connected || 0));

  const infrastructureItems = [
    {
      key: 'api',
      label: 'Backend API',
      status: systemHealth ? (systemHealth.monitoring?.requests?.errorRatePct > 5 && systemHealth.monitoring?.requests?.total >= 20 ? 'DEGRADED' : 'OPERATIONAL') : 'UNKNOWN',
      summary: systemHealth ? `${systemHealth.monitoring?.requests?.errorRatePct ?? 0}% error rate` : 'Unavailable',
      section: 'health',
    },
    {
      key: 'mongodb',
      label: 'MongoDB',
      status: !systemHealth ? 'UNKNOWN' : systemHealth.databaseStatus === 'CONNECTED' ? 'OPERATIONAL' : 'OUTAGE',
      summary: systemHealth?.dbPingMs !== null && systemHealth?.dbPingMs !== undefined ? `${systemHealth.dbPingMs} ms ping` : (systemHealth?.databaseStatus || 'Unavailable'),
      section: 'health',
    },
    {
      key: 'redis',
      label: 'Redis Cache',
      status: !systemHealth ? 'UNKNOWN' : !systemHealth.redisHealth?.enabled ? 'NOT_MONITORED' : systemHealth.redisHealth?.status === 'READY' ? 'OPERATIONAL' : 'DEGRADED',
      summary: systemHealth?.redisHealth?.enabled ? (systemHealth.redisHealth.status || 'UNKNOWN') : 'Not configured',
      section: 'health',
    },
    {
      key: 'queues',
      label: 'Background Queues',
      status: !systemHealth ? 'UNKNOWN' : !systemHealth.queueHealth?.enabled ? 'NOT_MONITORED' : systemHealth.queueHealth?.healthy ? 'OPERATIONAL' : 'DEGRADED',
      summary: systemHealth?.queueHealth?.enabled ? `${systemHealth.outboxDeadLetter || 0} dead-letter` : 'In-process mode',
      section: 'operations',
    },
    {
      key: 'bridges',
      label: 'GymOS Connect Bridges',
      status: bridgeStats.total === 0 ? 'NOT_MONITORED' : disconnectedBridges > 0 ? 'DEGRADED' : 'OPERATIONAL',
      summary: bridgeStats.total === 0 ? 'No bridges registered' : `${bridgeStats.connected}/${bridgeStats.total} connected`,
      section: 'devices',
    },
    {
      key: 'devices',
      label: 'Biometric Device Fleet',
      status: deviceStats.total === 0 ? 'NOT_MONITORED' : offlineDevices > 0 ? 'DEGRADED' : 'OPERATIONAL',
      summary: deviceStats.total === 0 ? 'No devices registered' : `${effectiveOnlineDevices}/${deviceStats.total} online • ${failedBiometricCmds} failed cmds`,
      section: 'devices',
    },
    {
      key: 'realtime',
      label: 'Real-time Sockets',
      status: !systemHealth ? 'UNKNOWN' : systemHealth.socketAdapter?.mode ? 'OPERATIONAL' : 'NOT_MONITORED',
      summary: systemHealth?.socketAdapter?.mode ? `${systemHealth.socketAdapter.mode} adapter` : 'Not monitored',
      section: 'health',
    },
    {
      key: 'backups',
      label: 'Backups & Recovery',
      status: !systemHealth?.backupSummary ? 'NOT_MONITORED' : systemHealth.backupSummary.lastFailedAt && (!systemHealth.backupSummary.lastSuccessAt || new Date(systemHealth.backupSummary.lastFailedAt) > new Date(systemHealth.backupSummary.lastSuccessAt)) ? 'OUTAGE' : 'OPERATIONAL',
      summary: systemHealth?.backupSummary?.lastSuccessAt
        ? `Last: ${new Date(systemHealth.backupSummary.lastSuccessAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`
        : 'No verified backup',
      section: 'backups',
    },
    {
      key: 'payments',
      label: 'Payment Webhooks',
      status: !systemHealth ? 'UNKNOWN' : (systemHealth.failedWebhooks || 0) > 0 ? 'DEGRADED' : 'OPERATIONAL',
      summary: `${systemHealth?.failedWebhooks || 0} failed webhooks`,
      section: 'revenue',
    },
    {
      key: 'notifications',
      label: 'Notification Services',
      status: systemHealth?.schedulers?.notificationOutbox === 'OFFLINE' ? 'DEGRADED' : systemHealth ? 'OPERATIONAL' : 'NOT_MONITORED',
      summary: `${systemHealth?.outboxPending || 0} pending outbox`,
      section: 'operations',
    },
  ];

  // Prioritized Requires Attention Alerts (real counts only, never fabricated)
  const alerts = [];
  if (systemHealth && systemHealth.databaseStatus !== 'CONNECTED') {
    alerts.push({ id: 'db-down', severity: 'critical', count: 1, title: 'MongoDB connectivity failure detected', scope: 'Global Infrastructure', section: 'health' });
  }
  if (criticalIncidents.length > 0) {
    alerts.push({ id: 'critical-incidents', severity: 'critical', count: criticalIncidents.length, title: `${criticalIncidents.length} active critical platform incident${criticalIncidents.length === 1 ? '' : 's'}`, scope: 'Platform Incidents', section: 'incidents' });
  }
  if (systemHealth?.outboxDeadLetter > 0) {
    alerts.push({ id: 'outbox-dlq', severity: 'critical', count: systemHealth.outboxDeadLetter, title: `${systemHealth.outboxDeadLetter} dead-letter outbox job${systemHealth.outboxDeadLetter === 1 ? '' : 's'} require recovery`, scope: 'Background Queues', section: 'operations' });
  }
  if (offlineDevices > 0) {
    alerts.push({ id: 'offline-devices', severity: 'warning', count: offlineDevices, title: `${offlineDevices} biometric device${offlineDevices === 1 ? '' : 's'} offline`, scope: envMode, section: 'devices', query: 'status=OFFLINE' });
  }
  if (disconnectedBridges > 0) {
    alerts.push({ id: 'disconnected-bridges', severity: 'warning', count: disconnectedBridges, title: `${disconnectedBridges} GymOS Connect bridge${disconnectedBridges === 1 ? '' : 's'} disconnected`, scope: envMode, section: 'devices' });
  }
  if (failedBiometricCmds > 0) {
    alerts.push({ id: 'failed-biometric-cmds', severity: 'warning', count: failedBiometricCmds, title: `${failedBiometricCmds} failed biometric sync command${failedBiometricCmds === 1 ? '' : 's'}`, scope: envMode, section: 'devices' });
  }
  if (saasPayStats.failedCount > 0) {
    alerts.push({ id: 'failed-saas-payments', severity: 'warning', count: saasPayStats.failedCount, title: `${saasPayStats.failedCount} failed SaaS subscription payment${saasPayStats.failedCount === 1 ? '' : 's'}`, scope: envMode, section: 'revenue', query: 'status=FAILED' });
  }
  if (expiringSubscriptionsCount > 0) {
    alerts.push({ id: 'expiring-saas-subs', severity: 'warning', count: expiringSubscriptionsCount, title: `${expiringSubscriptionsCount} SaaS subscription${expiringSubscriptionsCount === 1 ? '' : 's'} expiring within 7 days`, scope: envMode, section: 'tenants' });
  }
  if (saasInvStats.overdueCount > 0) {
    alerts.push({ id: 'overdue-saas-invoices', severity: 'warning', count: saasInvStats.overdueCount, title: `${saasInvStats.overdueCount} overdue SaaS invoice${saasInvStats.overdueCount === 1 ? '' : 's'}`, scope: envMode, section: 'revenue' });
  }
  if (highPriorityTicketsCount > 0) {
    alerts.push({ id: 'high-priority-tickets', severity: 'warning', count: highPriorityTicketsCount, title: `${highPriorityTicketsCount} high-priority support ticket${highPriorityTicketsCount === 1 ? '' : 's'} open`, scope: envMode, section: 'support' });
  }
  if (failedMigrationsCount > 0) {
    alerts.push({ id: 'failed-migrations', severity: 'warning', count: failedMigrationsCount, title: `${failedMigrationsCount} failed customer migration${failedMigrationsCount === 1 ? '' : 's'}`, scope: envMode, section: 'operations' });
  }
  if (newTenantsInPeriod > 0) {
    alerts.push({ id: 'new-gym-registrations', severity: 'info', count: newTenantsInPeriod, title: `${newTenantsInPeriod} new gym registration${newTenantsInPeriod === 1 ? '' : 's'} in selected period`, scope: envMode, section: 'tenants' });
  }
  if (pendingOnboardingCount > 0) {
    alerts.push({ id: 'pending-onboarding', severity: 'info', count: pendingOnboardingCount, title: `${pendingOnboardingCount} gym${pendingOnboardingCount === 1 ? '' : 's'} pending onboarding`, scope: envMode, section: 'tenants' });
  }
  if (pendingMigrationsCount > 0) {
    alerts.push({ id: 'pending-migrations', severity: 'info', count: pendingMigrationsCount, title: `${pendingMigrationsCount} pending customer migration${pendingMigrationsCount === 1 ? '' : 's'}`, scope: envMode, section: 'operations' });
  }
  if (upcomingTrialExpirations > 0) {
    alerts.push({ id: 'upcoming-trials', severity: 'info', count: upcomingTrialExpirations, title: `${upcomingTrialExpirations} trial${upcomingTrialExpirations === 1 ? '' : 's'} expiring within 7 days`, scope: envMode, section: 'tenants' });
  }
  const membershipsSummary = membershipAgg[0] || { active: 0, expiringSoon: 0, expired: 0 };
  if (membershipsSummary.expiringSoon > 0) {
    alerts.push({ id: 'expiring-memberships', severity: 'info', count: membershipsSummary.expiringSoon, title: `${membershipsSummary.expiringSoon} gym member membership${membershipsSummary.expiringSoon === 1 ? '' : 's'} expiring within 7 days`, scope: 'Gym Ecosystem', section: 'tenants' });
  }
  if (openTicketsCount > 0 && highPriorityTicketsCount === 0) {
    alerts.push({ id: 'open-support-tickets', severity: 'info', count: openTicketsCount, title: `${openTicketsCount} open support ticket${openTicketsCount === 1 ? '' : 's'} awaiting action`, scope: envMode, section: 'support' });
  }

  // Ecosystem member & branch stats (reconciling Issue A)
  const memberCounts = { total: 0, active: 0, inactive: 0, unassignedBranch: unassignedMemberCount };
  for (const row of memberStatusAgg) {
    memberCounts.total += row.count;
    if (row._id === 'ACTIVE') memberCounts.active += row.count;
    else memberCounts.inactive += row.count;
  }

  const activeBranches = allBranches.filter((b) => b.isActive !== false).length;
  const inactiveBranches = allBranches.length - activeBranches;
  const branchMemberMap = new Map(branchMembersAgg.map((r) => [String(r._id), r.count]));
  const branchMembershipMap = new Map(branchMembershipsAgg.map((r) => [String(r._id), r.count]));
  const branchAttendanceMap = new Map(branchTodayAttendanceAgg.map((r) => [String(r._id), r.count]));
  const branchRevenueMap = new Map(branchMonthRevenueAgg.map((r) => [String(r._id), r.total]));

  const branches = allBranches.map((b) => ({
    id: b._id,
    name: b.name,
    location: b.city || b.code || '—',
    code: b.code || '',
    tenantId: b.tenantId?._id || null,
    tenantName: b.tenantId?.name || 'Gym',
    activeMembers: branchMemberMap.get(String(b._id)) || 0,
    activeMemberships: branchMembershipMap.get(String(b._id)) || 0,
    todayCheckIns: branchAttendanceMap.get(String(b._id)) || 0,
    monthRevenue: branchRevenueMap.get(String(b._id)) || 0,
    status: b.isActive === false ? 'Inactive' : 'Active',
    isActive: b.isActive !== false,
  }));

  // Scalable Gym & Branch Overview
  const tBranchMap = new Map(tenantBranchCountsAgg.map((r) => [String(r._id), r]));
  const tMemberMap = new Map(tenantMemberCountsAgg.map((r) => [String(r._id), r]));
  const tMembershipMap = new Map(tenantActiveMembershipCountsAgg.map((r) => [String(r._id), r.count]));
  const tDeviceMap = new Map(tenantDeviceCountsAgg.map((r) => [String(r._id), r]));
  const tBridgeMap = new Map(tenantBridgeCountsAgg.map((r) => [String(r._id), r]));

  let gymRows = matchingTenants.map((t) => {
    const id = String(t._id);
    const sub = subByTenantId.get(id);
    const br = tBranchMap.get(id) || { count: 0, lastAt: null };
    const mem = tMemberMap.get(id) || { count: 0, lastAt: null };
    const dev = tDeviceMap.get(id) || { total: 0, online: 0 };
    const bdg = tBridgeMap.get(id) || { total: 0, online: 0 };
    const lastTs = [t.updatedAt, br.lastAt, mem.lastAt].filter(Boolean).map((d) => new Date(d).getTime());
    return {
      id,
      name: t.name || 'Unnamed Gym',
      slug: t.slug || '',
      environment: t.isTestTenant ? 'SANDBOX' : 'LIVE',
      location: t.city || '—',
      planName: sub?.planId?.name || 'Unassigned',
      subscriptionStatus: sub?.status || 'NONE',
      branchCount: br.count || 0,
      memberCount: mem.count || 0,
      activeMemberships: tMembershipMap.get(id) || 0,
      devicesOnline: dev.online || 0,
      devicesTotal: dev.total || 0,
      bridgesOnline: bdg.online || 0,
      bridgesTotal: bdg.total || 0,
      lastActivityAt: lastTs.length > 0 ? new Date(Math.max(...lastTs)).toISOString() : t.createdAt,
      status: t.status || 'ACTIVE',
    };
  });

  if (cleanGymSearch) {
    const q = cleanGymSearch.toLowerCase();
    gymRows = gymRows.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.location.toLowerCase().includes(q) ||
        g.planName.toLowerCase().includes(q)
    );
  }
  if (cleanGymStatus !== 'ALL') {
    gymRows = gymRows.filter((g) => g.status === cleanGymStatus || g.subscriptionStatus === cleanGymStatus);
  }

  gymRows.sort((a, b) => {
    const dir = cleanGymSortDir;
    if (cleanGymSortBy === 'name') return a.name.localeCompare(b.name) * dir;
    if (cleanGymSortBy === 'members') return (a.memberCount - b.memberCount) * dir;
    if (cleanGymSortBy === 'branches') return (a.branchCount - b.branchCount) * dir;
    if (cleanGymSortBy === 'status') return a.status.localeCompare(b.status) * dir;
    return (new Date(a.lastActivityAt).getTime() - new Date(b.lastActivityAt).getTime()) * dir;
  });

  const totalGymRows = gymRows.length;
  const pagedGyms = gymRows.slice((safeGymPage - 1) * safeGymLimit, safeGymPage * safeGymLimit);

  // Analytics buckets
  const buckets = buildDateBuckets(periodDays, periodStart);
  const saasRevMap = new Map(saasPaymentTrendAgg.map((r) => [r._id, r.amount]));
  const tenantRegMap = new Map(tenantRegTrendAgg.map((r) => [r._id, r.count]));
  const subConvMap = new Map(subConversionTrendAgg.map((r) => [r._id, r]));
  const subCancelMap = new Map(subCancelTrendAgg.map((r) => [r._id, r.count]));
  const memTrendMap = new Map(membershipTrendAgg.map((r) => [r._id, r]));
  const gymRevMap = new Map(gymRevenueTrendAgg.map((r) => [r._id, r.amount]));
  const attTrendMap = new Map(attendanceTrendAgg.map((r) => [r._id, r.count]));

  const saasRevenueTrend = buckets.map((b) => ({ ...b, value: saasRevMap.get(b.date) || 0 }));
  const gymRegistrationTrend = buckets.map((b) => ({
    ...b,
    registrations: tenantRegMap.get(b.date) || 0,
    trials: subConvMap.get(b.date)?.trials || 0,
    paid: subConvMap.get(b.date)?.paid || 0,
    cancelled: subCancelMap.get(b.date) || 0,
  }));
  const membershipTrends = buckets.map((b) => {
    const row = memTrendMap.get(b.date);
    return {
      ...b,
      value: row?.total || 0,
      newInitial: row?.newInitial || 0,
      renewals: row?.renewals || 0,
      imported: row?.imported || 0,
    };
  });
  const revenueTrends = buckets.map((b) => ({ ...b, value: gymRevMap.get(b.date) || 0 }));
  const attendanceTrends = buckets.map((b) => ({ ...b, value: attTrendMap.get(b.date) || 0 }));

  const attendanceToday = todayAttendanceAgg[0] || { totalCheckIns: 0, uniqueMembers: [], currentlyActive: 0 };
  const uniqueMembersToday = (attendanceToday.uniqueMembers || []).filter(Boolean).length;
  const memBreakdown = membershipPeriodBreakdown[0] || { totalCreated: 0, newInitial: 0, renewals: 0, importedHistorical: 0 };

  // Platform-first Recent Activity (Issue C fixed: never undefined/null/NaN)
  const recentActivity = [
    ...recentTenants.map((t) => ({
      id: `tenant-${t._id}`,
      type: t.isTestTenant ? 'Sandbox Gym Registered' : 'Gym Registered',
      name: t.name || 'New Gym',
      branch: t.slug || 'Platform',
      category: 'TENANT',
      timestamp: t.createdAt,
    })),
    ...recentSaasPayments.map((p) => ({
      id: `saas-pay-${p._id}`,
      type: p.status === 'CAPTURED' ? 'SaaS Payment Received' : p.status === 'FAILED' ? 'SaaS Payment Failed' : `SaaS Payment ${p.status}`,
      name: `₹${Number(p.amount || 0).toLocaleString('en-IN')}${p.planId?.name ? ` • ${p.planId.name}` : ''}`,
      branch: p.tenantId?.name || 'Platform Billing',
      category: 'BILLING',
      timestamp: p.paidAt || p.createdAt,
    })),
    ...recentMigrations.map((m) => ({
      id: `migration-${m._id}`,
      type: `Migration ${m.status === 'COMPLETED' ? 'Completed' : m.status === 'FAILED' ? 'Failed' : 'Updated'}`,
      name: `${m.name || 'Data Import'} (${m.migrationType || 'MEMBERS'})`,
      branch: m.tenantId?.name || 'Platform',
      category: 'MIGRATION',
      timestamp: m.updatedAt || m.createdAt,
    })),
    ...recentTickets.map((tk) => ({
      id: `ticket-${tk._id}`,
      type: `Support Ticket ${tk.status || 'OPEN'}`,
      name: tk.subject || tk.ticketNumber || 'Support Request',
      branch: tk.tenantId?.name || 'Support',
      category: 'SUPPORT',
      timestamp: tk.createdAt,
    })),
    ...recentAuditLogs.map((log) => ({
      id: `audit-${log._id}`,
      type: String(log.action || 'PLATFORM_EVENT').replace(/_/g, ' '),
      name: log.reason || log.targetEntity || 'Platform Configuration',
      branch: log.tenantId?.name || 'Platform',
      category: 'SECURITY',
      timestamp: log.createdAt,
    })),
    ...recentEmployees.map((e) => ({
      id: `employee-${e._id}`,
      type: 'Staff Added',
      name: `${e.fullName || 'Staff Member'}${e.designation ? ` (${e.designation})` : ''}`,
      branch: e.tenantId?.name ? `${e.tenantId.name} • ${e.branchId?.name || 'Main'}` : (e.branchId?.name || e.branchId?.city || 'Main'),
      category: 'STAFF',
      timestamp: e.createdAt,
    })),
  ]
    .filter((item) => item.timestamp && !Number.isNaN(new Date(item.timestamp).getTime()))
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    .slice(0, 12);

  const payload = {
    environment: envMode,
    periodDays,
    dateRange: {
      from: periodStart.toISOString().slice(0, 10),
      to: periodEnd.toISOString().slice(0, 10),
      isCustom,
      previousFrom: previousPeriodStart.toISOString().slice(0, 10),
      previousTo: previousPeriodEnd.toISOString().slice(0, 10),
    },
    refreshedAt: new Date().toISOString(),
    platformHealth: {
      status: platformHealthStatus,
      label: platformHealthLabel,
      criticalIncidents: criticalIncidents.length,
      degradedReasons: systemHealth?.degradedReasons || [],
      checkedAt: systemHealth?.checkedAt || null,
    },
    infrastructure: {
      items: infrastructureItems,
    },
    saasBusiness: {
      totalGyms: matchingTenants.length,
      activeGyms: tenantCounts.ACTIVE,
      suspendedGyms: tenantCounts.SUSPENDED,
      inactiveGyms: tenantCounts.INACTIVE,
      payingGyms,
      trialGyms,
      mrr,
      arr,
      newRegistrations: newTenantsInPeriod,
      newRegistrationsPrev: newTenantsPrevPeriod,
      newRegistrationsPct: calcPctChange(newTenantsInPeriod, newTenantsPrevPeriod),
      expiringSubscriptions: expiringSubscriptionsCount,
      expiredSubscriptions: subStatusCounts.EXPIRED,
      failedPaymentsCount: saasPayStats.failedCount,
      failedPaymentsAmount: saasPayStats.failedAmount,
      outstandingInvoicesCount: saasInvStats.totalCount,
      outstandingInvoicesAmount: saasInvStats.totalAmount,
      overdueInvoicesCount: saasInvStats.overdueCount,
      cancelledSubscriptions: cancelledInPeriod,
      churnRatePct,
      trialToPaidRatePct,
      arpu,
      subscriptionStatusCounts: subStatusCounts,
      byEnvironment: envMode === 'ALL'
        ? {
            live: {
              totalGyms: matchingTenants.filter((t) => !t.isTestTenant).length,
              payingGyms: livePayingGyms,
              trialGyms: liveTrialGyms,
              mrr: liveMrr,
              arr: Math.round(liveMrr * 12 * 100) / 100,
            },
            sandbox: {
              totalGyms: matchingTenants.filter((t) => t.isTestTenant).length,
              payingGyms: sandboxPayingGyms,
              trialGyms: sandboxTrialGyms,
              mrr: sandboxMrr,
              arr: Math.round(sandboxMrr * 12 * 100) / 100,
            },
          }
        : null,
    },
    saasRevenue: {
      mrr,
      arr,
      confirmedCollectedInPeriod: saasPayStats.collectedPeriod || 0,
      confirmedCollectedInPeriodCount: saasPayStats.collectedPeriodCount || 0,
      confirmedCollectedInPeriodPrev: saasPrevCollected,
      confirmedCollectedInPeriodPct: calcPctChange(saasPayStats.collectedPeriod || 0, saasPrevCollected),
      confirmedCollectedAllTime: saasPayStats.collectedAllTime || 0,
      outstandingInvoicesAmount: saasInvStats.totalAmount || 0,
      outstandingInvoicesCount: saasInvStats.totalCount || 0,
      failedPaymentsCount: saasPayStats.failedCount || 0,
      failedPaymentsAmount: saasPayStats.failedAmount || 0,
      refundedInPeriod: saasRefundStats.total || 0,
      currencyBreakdown: saasPaymentByCurrencyAgg.map((c) => ({ currency: c._id || 'INR', total: c.total || 0, count: c.count || 0 })),
    },
    gymEcosystemRevenue: {
      confirmedCollectionsInPeriod: gymPeriodStats.total || 0,
      paymentCountInPeriod: gymPeriodStats.count || 0,
      confirmedCollectionsMonth: gymTotalStats.currentMonthCollected || 0,
      confirmedCollectionsTotal: gymTotalStats.totalCollected || 0,
      currency: 'INR',
    },
    analytics: {
      saasRevenueTrend,
      gymRegistrationTrend,
      planDistribution: Array.from(planContribMap.values()),
      gymEcosystemTrends: {
        membershipTrend: membershipTrends,
        gymRevenueTrend: revenueTrends,
        attendanceTrend: attendanceTrends,
      },
    },
    gymEcosystem: {
      branches: {
        total: allBranches.length,
        active: activeBranches,
        inactive: inactiveBranches,
      },
      members: memberCounts,
      memberships: {
        active: membershipsSummary.active,
        expiringSoon: membershipsSummary.expiringSoon,
        expired: membershipsSummary.expired,
        newInPeriod: memBreakdown.newInitial,
        renewalsInPeriod: memBreakdown.renewals,
        importedInPeriod: memBreakdown.importedHistorical,
      },
      staff: {
        totalEmployees,
        activeEmployees,
        trainers: totalTrainers,
      },
      attendanceToday: {
        checkIns: attendanceToday.totalCheckIns || 0,
        uniqueMembers: uniqueMembersToday,
        currentlyActive: attendanceToday.currentlyActive || 0,
      },
    },
    gymsOverview: {
      items: pagedGyms,
      pagination: {
        page: safeGymPage,
        limit: safeGymLimit,
        total: totalGymRows,
        totalPages: Math.max(1, Math.ceil(totalGymRows / safeGymLimit)),
      },
    },
    // Backward-compatible properties
    summary: {
      branches: { total: allBranches.length, active: activeBranches, inactive: inactiveBranches },
      members: memberCounts,
      memberships: { active: membershipsSummary.active, expiringSoon: membershipsSummary.expiringSoon, expired: membershipsSummary.expired },
      staff: { totalEmployees, activeEmployees, trainers: totalTrainers },
      attendanceToday: { checkIns: attendanceToday.totalCheckIns || 0, uniqueMembers: uniqueMembersToday, currentlyActive: attendanceToday.currentlyActive || 0 },
      revenue: {
        gymCollectedTotal: gymTotalStats.totalCollected || 0,
        gymCurrentMonth: gymTotalStats.currentMonthCollected || 0,
        saasCollectedTotal: saasPayStats.collectedAllTime || 0,
        mrr,
        arr,
      },
      devices: { total: deviceStats.total || 0, online: effectiveOnlineDevices, offline: offlineDevices },
    },
    branches,
    attendance: {
      todayCheckIns: attendanceToday.totalCheckIns || 0,
      uniqueMembers: uniqueMembersToday,
      currentlyActive: attendanceToday.currentlyActive || 0,
    },
    revenue: {
      gymCollectedTotal: gymTotalStats.totalCollected || 0,
      gymCurrentMonth: gymTotalStats.currentMonthCollected || 0,
      mrr,
      arr,
      saasCollectedTotal: saasPayStats.collectedAllTime || 0,
    },
    membershipTrends,
    revenueTrends,
    attendanceTrends,
    alerts,
    recentActivity,
    businessOverview: {
      totalTenants: matchingTenants.length,
      tenantStatusCounts: tenantCounts,
      subscriptionStatusCounts: subStatusCounts,
      totalBranches: activeBranches,
      totalActiveGymMembers: memberCounts.active,
      totalBiometricDevices: deviceStats.total || 0,
      onlineDevices: effectiveOnlineDevices,
      offlineDevices,
      openSupportTickets: openTicketsCount,
    },
    revenueOverview: {
      mrr,
      arr,
      collectedRevenue: saasPayStats.collectedAllTime || 0,
      outstandingInvoicesAmount: saasInvStats.totalAmount || 0,
      outstandingInvoicesCount: saasInvStats.totalCount || 0,
      refundedTotal: saasRefundStats.total || 0,
      failedPaymentsCount: saasPayStats.failedCount || 0,
      planDistribution: Array.from(planContribMap.values()),
    },
  };

  if (canUseCache) {
    try {
      await redisManager.setJson(cacheKey, payload, 45);
    } catch {
      // Ignore cache write errors
    }
  }

  return payload;
}

async function listTenants(query = {}) {
  const {
    page = 1,
    limit = 25,
    search = '',
    status = 'ALL',
    planId = '',
    environment = 'LIVE',
    tab = 'directory',
    subscriptionStatus = 'ALL',
    onboardingStatus = 'ALL',
    paymentStatus = 'ALL',
    deviceConnectivity = 'ALL',
    bridgeConnectivity = 'ALL',
    from = '',
    to = '',
    upcomingRenewals = '',
    sortBy = 'createdAt',
    sortDir = 'desc',
  } = query;

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = [10, 25, 50, 100].includes(Number(limit)) ? Number(limit) : Math.min(100, Math.max(1, Number(limit) || 25));
  const envMode = ['LIVE', 'SANDBOX', 'ALL'].includes(String(environment || 'LIVE').toUpperCase())
    ? String(environment || 'LIVE').toUpperCase()
    : 'LIVE';
  const envFilter =
    envMode === 'LIVE'
      ? { isTestTenant: { $ne: true } }
      : envMode === 'SANDBOX'
      ? { isTestTenant: true }
      : {};

  const filter = { ...envFilter };
  if (tab === 'archived') {
    filter.status = 'ARCHIVED';
  } else if (status && status !== 'ALL') {
    filter.status = status;
  } else {
    filter.status = { $ne: 'ARCHIVED' };
  }

  if (from || to) {
    filter.createdAt = {};
    if (from) {
      const dFrom = new Date(from);
      if (!Number.isNaN(dFrom.getTime())) filter.createdAt.$gte = dFrom;
    }
    if (to) {
      const dTo = new Date(to);
      if (!Number.isNaN(dTo.getTime())) {
        dTo.setHours(23, 59, 59, 999);
        filter.createdAt.$lte = dTo;
      }
    }
    if (Object.keys(filter.createdAt).length === 0) delete filter.createdAt;
  }
  if (search && String(search).trim()) {
    const cleanSearch = String(search).trim();
    const rx = new RegExp(cleanSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const [ownerTenantIds, branchTenantIds] = await Promise.all([
      User.find({ role: { $in: ['ADMIN', 'GYM_OWNER'] }, $or: [{ name: rx }, { email: rx }, { phone: rx }] }).distinct('tenantId'),
      Branch.find({ $or: [{ name: rx }, { city: rx }, { code: rx }] }).distinct('tenantId'),
    ]);
    const orClauses = [
      { name: rx },
      { slug: rx },
      { contactEmail: rx },
      { contactPhone: rx },
      { city: rx },
      { state: rx },
    ];
    if (ownerTenantIds.length > 0) orClauses.push({ _id: { $in: ownerTenantIds } });
    if (branchTenantIds.length > 0) orClauses.push({ _id: { $in: branchTenantIds } });
    if (mongoose.Types.ObjectId.isValid(cleanSearch)) {
      orClauses.push({ _id: new mongoose.Types.ObjectId(cleanSearch) });
    }
    filter.$or = orClauses;
  }

  if (planId && mongoose.Types.ObjectId.isValid(planId)) {
    const subTenantIds = await SaasSubscription.find({ planId }).distinct('tenantId');
    filter._id = filter._id?.$in
      ? { $in: subTenantIds.filter((id) => filter._id.$in.some((x) => String(x) === String(id))) }
      : { $in: subTenantIds };
  }

  // Fetch matching tenants in environment for summary + secondary filters (scalable lean projection)
  const [envAllTenants, candidateTenants, liveCount, sandboxCount] = await Promise.all([
    Tenant.find(envFilter).select('_id status onboarding isTestTenant createdAt').lean(),
    Tenant.find(filter).sort({ createdAt: -1 }).lean(),
    Tenant.countDocuments({ isTestTenant: { $ne: true }, status: { $ne: 'ARCHIVED' } }),
    Tenant.countDocuments({ isTestTenant: true, status: { $ne: 'ARCHIVED' } }),
  ]);

  const envAllIds = envAllTenants.map((t) => t._id);
  const candidateIds = candidateTenants.map((t) => t._id);
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
  const now = new Date();
  const renewalCutoff = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const [
    envSubs,
    subs,
    branchesList,
    membersAgg,
    membershipsAgg,
    employeesAgg,
    trainersAgg,
    devicesAgg,
    bridgesAgg,
    owners,
    invoicesAgg,
    failedPaymentsAgg,
  ] = await Promise.all([
    SaasSubscription.find({ tenantId: { $in: envAllIds } }).select('tenantId status currentPeriodEnd').lean(),
    SaasSubscription.find({ tenantId: { $in: candidateIds } })
      .sort({ createdAt: -1 })
      .populate('planId', 'name code')
      .lean(),
    Branch.find({ tenantId: { $in: candidateIds } })
      .select('tenantId _id name city code isActive updatedAt')
      .sort({ createdAt: 1 })
      .lean(),
    ClientProfile.aggregate([
      { $match: { tenantId: { $in: candidateIds }, isDeleted: { $ne: true } } },
      {
        $group: {
          _id: '$tenantId',
          total: { $sum: 1 },
          active: { $sum: { $cond: [{ $eq: ['$status', 'ACTIVE'] }, 1, 0] } },
          lastAt: { $max: '$createdAt' },
        },
      },
    ]),
    Membership.aggregate([
      { $match: { tenantId: { $in: candidateIds }, isDeleted: { $ne: true }, status: 'ACTIVE' } },
      { $group: { _id: '$tenantId', count: { $sum: 1 } } },
    ]),
    Employee.aggregate([
      { $match: { tenantId: { $in: candidateIds }, isDeleted: { $ne: true }, employmentStatus: 'ACTIVE' } },
      { $group: { _id: '$tenantId', count: { $sum: 1 } } },
    ]),
    TrainerProfile.aggregate([
      { $match: { tenantId: { $in: candidateIds } } },
      { $group: { _id: '$tenantId', count: { $sum: 1 } } },
    ]),
    BiometricDevice.aggregate([
      { $match: { tenantId: { $in: candidateIds }, status: { $ne: 'REPLACED' } } },
      {
        $group: {
          _id: '$tenantId',
          total: { $sum: 1 },
          online: { $sum: { $cond: [{ $or: [{ $gte: ['$lastSeenAt', fiveMinAgo] }, { $eq: ['$status', 'ONLINE'] }] }, 1, 0] } },
        },
      },
    ]),
    BridgeRegistration.aggregate([
      { $match: { tenantId: { $in: candidateIds }, status: 'ACTIVE' } },
      {
        $group: {
          _id: '$tenantId',
          total: { $sum: 1 },
          online: { $sum: { $cond: [{ $gte: ['$lastHeartbeatAt', fiveMinAgo] }, 1, 0] } },
        },
      },
    ]),
    User.find({ tenantId: { $in: candidateIds }, role: { $in: ['ADMIN', 'GYM_OWNER'] } })
      .select('tenantId name email phone status lastLoginAt')
      .lean(),
    SaasInvoice.aggregate([
      { $match: { tenantId: { $in: candidateIds }, status: { $in: ['ISSUED', 'OVERDUE'] } } },
      { $group: { _id: '$tenantId', count: { $sum: 1 }, total: { $sum: '$totalAmount' } } },
    ]),
    SaasPayment.aggregate([
      { $match: { tenantId: { $in: candidateIds }, status: 'FAILED' } },
      { $group: { _id: '$tenantId', count: { $sum: 1 } } },
    ]),
  ]);

  // Environment-scoped summary metrics
  const envSubMap = new Map();
  for (const s of envSubs) {
    if (!envSubMap.has(String(s.tenantId))) envSubMap.set(String(s.tenantId), s);
  }
  const summary = {
    totalGyms: envAllTenants.filter((t) => t.status !== 'ARCHIVED').length,
    activeGyms: envAllTenants.filter((t) => t.status === 'ACTIVE').length,
    suspendedGyms: envAllTenants.filter((t) => t.status === 'SUSPENDED').length,
    archivedGyms: envAllTenants.filter((t) => t.status === 'ARCHIVED').length,
    payingGyms: 0,
    trialGyms: 0,
    pendingOnboarding: envAllTenants.filter((t) => t.status !== 'ARCHIVED' && !t.onboarding?.isCompleted).length,
    expiredSubscriptions: 0,
    upcomingRenewals: 0,
  };
  for (const t of envAllTenants) {
    if (t.status === 'ARCHIVED') continue;
    const sub = envSubMap.get(String(t._id));
    if (sub?.status === 'ACTIVE') {
      summary.payingGyms += 1;
      if (sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) >= now && new Date(sub.currentPeriodEnd) <= renewalCutoff) {
        summary.upcomingRenewals += 1;
      }
    } else if (sub?.status === 'TRIALING') {
      summary.trialGyms += 1;
    } else if (sub?.status === 'EXPIRED') {
      summary.expiredSubscriptions += 1;
    }
  }

  const subMap = new Map();
  for (const s of subs) {
    if (!subMap.has(String(s.tenantId))) subMap.set(String(s.tenantId), s);
  }
  const branchCountMap = new Map();
  const primaryBranchMap = new Map();
  const branchLastMap = new Map();
  for (const b of branchesList) {
    const key = String(b.tenantId);
    if (!primaryBranchMap.has(key)) primaryBranchMap.set(key, b);
    if (b.isActive !== false) branchCountMap.set(key, (branchCountMap.get(key) || 0) + 1);
    if (b.updatedAt) {
      const ts = new Date(b.updatedAt).getTime();
      if (!branchLastMap.has(key) || ts > branchLastMap.get(key)) branchLastMap.set(key, ts);
    }
  }
  const memberMap = new Map(membersAgg.map((m) => [String(m._id), m]));
  const membershipMap = new Map(membershipsAgg.map((m) => [String(m._id), m.count]));
  const employeeMap = new Map(employeesAgg.map((e) => [String(e._id), e.count]));
  const trainerMap = new Map(trainersAgg.map((tr) => [String(tr._id), tr.count]));
  const deviceMap = new Map(devicesAgg.map((d) => [String(d._id), d]));
  const bridgeMap = new Map(bridgesAgg.map((b) => [String(b._id), b]));
  const ownerMap = new Map(owners.map((o) => [String(o.tenantId), o]));
  const invoiceMap = new Map(invoicesAgg.map((i) => [String(i._id), i]));
  const failedPayMap = new Map(failedPaymentsAgg.map((p) => [String(p._id), p.count]));

  let enriched = candidateTenants.map((t) => {
    const idStr = String(t._id);
    const sub = subMap.get(idStr) || null;
    const owner = ownerMap.get(idStr) || null;
    const primaryBranch = primaryBranchMap.get(idStr) || null;
    const memberStat = memberMap.get(idStr) || { total: 0, active: 0, lastAt: null };
    const devStat = deviceMap.get(idStr) || { total: 0, online: 0 };
    const brgStat = bridgeMap.get(idStr) || { total: 0, online: 0 };
    const invStat = invoiceMap.get(idStr) || { count: 0, total: 0 };
    const failedPayCount = failedPayMap.get(idStr) || 0;

    let derivedOnboardingStatus = 'IN_PROGRESS';
    if (t.onboarding?.isCompleted) derivedOnboardingStatus = 'COMPLETED';
    else if (!owner) derivedOnboardingStatus = 'BLOCKED';
    else if ((t.onboarding?.currentStep || 1) <= 1 && (branchCountMap.get(idStr) || 0) === 0) derivedOnboardingStatus = 'NOT_STARTED';

    let connectivityStatus = 'NOT_CONFIGURED';
    if (devStat.total > 0 || brgStat.total > 0) {
      const totalNodes = devStat.total + brgStat.total;
      const onlineNodes = devStat.online + brgStat.online;
      if (onlineNodes === totalNodes) connectivityStatus = 'ONLINE';
      else if (onlineNodes > 0) connectivityStatus = 'PARTIALLY_ONLINE';
      else connectivityStatus = 'OFFLINE';
    }

    const derivedPaymentStatus =
      failedPayCount > 0 ? 'FAILED' : invStat.count > 0 ? 'OUTSTANDING' : sub?.status === 'ACTIVE' ? 'CURRENT' : 'NONE';

    const lastTimestamps = [t.updatedAt, owner?.lastLoginAt, memberStat.lastAt, branchLastMap.get(idStr)]
      .filter(Boolean)
      .map((d) => new Date(d).getTime())
      .filter((ms) => !Number.isNaN(ms));

    return {
      ...t,
      environment: t.isTestTenant ? 'SANDBOX' : 'LIVE',
      owner,
      primaryBranch,
      subscription: sub,
      onboardingStatus: derivedOnboardingStatus,
      connectivityStatus,
      paymentStatus: derivedPaymentStatus,
      outstandingInvoicesCount: invStat.count,
      outstandingInvoicesAmount: invStat.total,
      lastActiveAt: lastTimestamps.length > 0 ? new Date(Math.max(...lastTimestamps)).toISOString() : t.createdAt,
      counts: {
        branches: branchCountMap.get(idStr) || 0,
        totalMembers: memberStat.total || 0,
        activeMembers: memberStat.active || 0,
        activeMemberships: membershipMap.get(idStr) || 0,
        employees: employeeMap.get(idStr) || 0,
        trainers: trainerMap.get(idStr) || 0,
        devices: devStat.total || 0,
        devicesOnline: devStat.online || 0,
        bridges: brgStat.total || 0,
        bridgesOnline: brgStat.online || 0,
      },
    };
  });

  // Apply secondary filters
  if (subscriptionStatus && subscriptionStatus !== 'ALL') {
    enriched = enriched.filter((g) =>
      subscriptionStatus === 'NONE' ? !g.subscription : g.subscription?.status === subscriptionStatus
    );
  }
  if (onboardingStatus && onboardingStatus !== 'ALL') {
    enriched = enriched.filter((g) => g.onboardingStatus === onboardingStatus);
  }
  if (paymentStatus && paymentStatus !== 'ALL') {
    enriched = enriched.filter((g) => g.paymentStatus === paymentStatus);
  }
  if (deviceConnectivity && deviceConnectivity !== 'ALL') {
    enriched = enriched.filter((g) => {
      if (deviceConnectivity === 'ONLINE') return g.counts.devices > 0 && g.counts.devicesOnline === g.counts.devices;
      if (deviceConnectivity === 'OFFLINE') return g.counts.devices > 0 && g.counts.devicesOnline === 0;
      if (deviceConnectivity === 'NOT_CONFIGURED') return g.counts.devices === 0;
      return true;
    });
  }
  if (bridgeConnectivity && bridgeConnectivity !== 'ALL') {
    enriched = enriched.filter((g) => {
      if (bridgeConnectivity === 'ONLINE') return g.counts.bridges > 0 && g.counts.bridgesOnline === g.counts.bridges;
      if (bridgeConnectivity === 'OFFLINE') return g.counts.bridges > 0 && g.counts.bridgesOnline === 0;
      if (bridgeConnectivity === 'NOT_CONFIGURED') return g.counts.bridges === 0;
      return true;
    });
  }
  if (String(upcomingRenewals) === 'true' || String(upcomingRenewals) === '7d') {
    enriched = enriched.filter(
      (g) =>
        g.subscription?.status === 'ACTIVE' &&
        g.subscription?.currentPeriodEnd &&
        new Date(g.subscription.currentPeriodEnd) >= now &&
        new Date(g.subscription.currentPeriodEnd) <= renewalCutoff
    );
  }

  // Server-side sorting
  const dir = String(sortDir || 'desc').toLowerCase() === 'asc' ? 1 : -1;
  enriched.sort((a, b) => {
    if (sortBy === 'name') return (a.name || '').localeCompare(b.name || '') * dir;
    if (sortBy === 'memberCount') return (a.counts.totalMembers - b.counts.totalMembers) * dir;
    if (sortBy === 'branchCount') return (a.counts.branches - b.counts.branches) * dir;
    if (sortBy === 'planName') return (a.subscription?.planId?.name || 'Z').localeCompare(b.subscription?.planId?.name || 'Z') * dir;
    if (sortBy === 'renewalDate') {
      const aTime = a.subscription?.currentPeriodEnd ? new Date(a.subscription.currentPeriodEnd).getTime() : 0;
      const bTime = b.subscription?.currentPeriodEnd ? new Date(b.subscription.currentPeriodEnd).getTime() : 0;
      return (aTime - bTime) * dir;
    }
    if (sortBy === 'lastActivity') {
      return (new Date(a.lastActiveAt).getTime() - new Date(b.lastActiveAt).getTime()) * dir;
    }
    return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
  });

  const total = enriched.length;
  const pagedItems = enriched.slice((safePage - 1) * safeLimit, safePage * safeLimit);

  return {
    environment: envMode,
    countsByEnvironment: {
      live: liveCount,
      sandbox: sandboxCount,
      total: liveCount + sandboxCount,
    },
    summary,
    items: pagedItems,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function getTenantFullOverview(tenantId) {
  if (!mongoose.Types.ObjectId.isValid(tenantId)) {
    const err = new Error('Invalid tenant ID.');
    err.statusCode = 400;
    throw err;
  }
  const tenant = await Tenant.findById(tenantId).lean();
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }

  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const expiringCutoff = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const [
    owner,
    staffUsers,
    branches,
    billingOverview,
    devices,
    bridges,
    tickets,
    auditLogs,
    activeSupportSession,
    totalMembersCount,
    activeMembersCount,
    employeesCount,
    trainersCount,
    activeMembershipsCount,
    expiringMembershipsCount,
    recentRenewals,
    todayCheckInsCount,
    recentAttendance,
    monthRevenueAgg,
  ] = await Promise.all([
    User.findOne({ tenantId, role: { $in: ['ADMIN', 'GYM_OWNER'] } })
      .select('name email phone role status activationTokenExpires lastLoginAt createdAt')
      .lean(),
    User.find({ tenantId, role: { $in: ['ADMIN', 'GYM_OWNER', 'GYM_ADMIN', 'TRAINER', 'EMPLOYEE'] } })
      .select('name email phone role status branchId lastLoginAt createdAt')
      .sort({ createdAt: 1 })
      .limit(50)
      .lean(),
    Branch.find({ tenantId }).sort({ createdAt: 1 }).lean(),
    saasSubscriptionService.getTenantBillingOverview(tenantId),
    BiometricDevice.find({ tenantId }).select('-admsSecretKey -discoveredUsers').lean(),
    BridgeRegistration.find({ tenantId }).select('bridgeId bridgeName status softwareVersion lastHeartbeatAt queuePending branchId').lean(),
    SupportTicket.find({ tenantId }).sort({ createdAt: -1 }).limit(20).lean(),
    PlatformAuditLog.find({ tenantId }).sort({ createdAt: -1 }).limit(30).populate('actorUserId', 'name role').lean(),
    PlatformSupportAccessSession.findOne({ tenantId, status: 'ACTIVE', expiresAt: { $gt: now } })
      .populate('supportUserId', 'name email role')
      .lean(),
    ClientProfile.countDocuments({ tenantId, isDeleted: { $ne: true } }),
    ClientProfile.countDocuments({ tenantId, isDeleted: { $ne: true }, status: 'ACTIVE' }),
    Employee.countDocuments({ tenantId, isDeleted: { $ne: true }, employmentStatus: 'ACTIVE' }),
    TrainerProfile.countDocuments({ tenantId }),
    Membership.countDocuments({ tenantId, isDeleted: { $ne: true }, status: 'ACTIVE' }),
    Membership.countDocuments({ tenantId, isDeleted: { $ne: true }, status: 'ACTIVE', expiryDate: { $gte: now, $lte: expiringCutoff } }),
    Membership.find({ tenantId })
      .select('planName status startDate expiryDate userId')
      .populate('userId', 'name')
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
    Attendance.countDocuments({ tenantId, checkInTime: { $gte: startOfToday } }),
    Attendance.find({ tenantId })
      .select('subjectType checkInTime method verificationMethod userId')
      .populate('userId', 'name')
      .sort({ checkInTime: -1 })
      .limit(5)
      .lean(),
    Payment.aggregate([
      { $match: { tenantId: new mongoose.Types.ObjectId(tenantId), status: 'PAID', date: { $gte: startOfMonth } } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]),
  ]);

  const MigrationSession = require('../models/MigrationSession');
  const migrationHistory = await MigrationSession.find({ tenantId })
    .select('name migrationType status sourcePlatform progress createdAt updatedAt')
    .sort({ createdAt: -1 })
    .limit(20)
    .lean()
    .catch(() => []);

  return {
    tenant,
    owner,
    users: staffUsers,
    branches,
    bridges,
    activeSupportSession,
    subscription: billingOverview.entitlements?.subscription || null,
    entitlements: billingOverview.entitlements,
    billingHistory: {
      payments: billingOverview.payments,
      invoices: billingOverview.invoices,
    },
    usage: {
      ...billingOverview.entitlements?.usage,
      activeMembers: activeMembersCount,
      employees: employeesCount,
      branches: branches.length,
      biometricDevices: devices.length,
    },
    people: {
      totalMembers: totalMembersCount,
      activeMembers: activeMembersCount,
      employees: employeesCount,
      trainers: trainersCount,
    },
    membershipSummary: {
      active: activeMembershipsCount,
      expiringSoon: expiringMembershipsCount,
      recentRenewals,
    },
    attendanceSummary: {
      todayCheckIns: todayCheckInsCount,
      recentAttendance,
    },
    financeSummary: {
      currentMonthRevenue: monthRevenueAgg[0]?.total || 0,
    },
    devices,
    migrationHistory,
    supportHistory: tickets,
    auditHistory: auditLogs,
  };
}

function buildTenantSlug(name, explicitSlug) {
  const base = String(explicitSlug || name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || `tenant-${crypto.randomBytes(3).toString('hex')}`;
}

async function sendOwnerActivationInvitation({ user, tenant, branchName, actor }) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

  user.activationTokenHash = tokenHash;
  user.activationTokenExpires = expiresAt;
  user.status = 'PENDING_ACTIVATION';
  await user.save();

  const frontendBase = String(process.env.CLIENT_URL || process.env.FRONTEND_URL || 'http://localhost:5173')
    .split(',')[0]
    .trim()
    .replace(/\/+$/, '');
  const activationUrl = `${frontendBase}/activate-account/${rawToken}`;

  let invitationSent = false;
  let invitationError = '';
  try {
    const emailService = require('./emailService');
    const res = await emailService.sendEmail({
      tenantId: tenant._id,
      to: user.email,
      subject: `Activate your GymOS Owner Account — ${tenant.name}`,
      html: `
        <p>Hello ${user.name},</p>
        <p>Your gym workspace <strong>${tenant.name}</strong> (${branchName || 'Main Branch'}) has been provisioned on GymOS.</p>
        <p>Click the secure link below to set your password and activate your account (valid for 72 hours):</p>
        <p><a href="${activationUrl}">Activate GymOS Account</a></p>
        <p>If you did not expect this invitation, please contact platform support.</p>
      `,
      text: `Hello ${user.name}, activate your GymOS account for ${tenant.name} within 72 hours: ${activationUrl}`,
    });
    invitationSent = Boolean(res?.success !== false);
  } catch (err) {
    invitationError = err?.message || 'Email delivery unavailable';
  }

  return {
    invitationSent,
    invitationError,
    expiresAt: expiresAt.toISOString(),
    invitedBy: actor?._id || null,
  };
}

async function createTenant(payload = {}, actor, req = null) {
  const name = String(payload.name || '').trim();
  if (!name) {
    const err = new Error('Tenant / gym name is required.');
    err.statusCode = 400;
    throw err;
  }

  const saveAsDraft = Boolean(payload.saveAsDraft);
  const ownerName = String(payload.ownerName || '').trim();
  const ownerEmail = String(payload.ownerEmail || payload.contactEmail || '').trim().toLowerCase();
  const ownerPhone = String(payload.ownerPhone || payload.contactPhone || '').trim();

  if (!saveAsDraft) {
    if (!ownerName || !ownerEmail || !ownerPhone) {
      const err = new Error('Owner name, email, and phone are required to provision an active gym tenant (or save as onboarding draft).');
      err.statusCode = 400;
      throw err;
    }
    const existingUser = await User.findOne({ email: ownerEmail }).select('_id email').lean();
    if (existingUser) {
      const err = new Error(`An account with email "${ownerEmail}" already exists.`);
      err.statusCode = 409;
      throw err;
    }
  }

  let slug = buildTenantSlug(name, payload.slug);
  const existingSlug = await Tenant.findOne({ slug }).lean();
  if (existingSlug) {
    slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
  }

  const validStatuses = ['ACTIVE', 'INACTIVE', 'SUSPENDED'];
  const status = saveAsDraft ? 'INACTIVE' : validStatuses.includes(payload.status) ? payload.status : 'ACTIVE';

  const isTestTenant = Boolean(payload.isTestTenant || payload.environment === 'SANDBOX');
  const tenant = await Tenant.create({
    name,
    slug,
    contactEmail: String(payload.contactEmail || ownerEmail || '').trim().toLowerCase(),
    contactPhone: String(payload.contactPhone || ownerPhone || '').trim(),
    address: String(payload.address || '').trim(),
    city: String(payload.city || '').trim(),
    state: String(payload.state || '').trim(),
    country: String(payload.country || 'India').trim(),
    website: String(payload.website || '').trim(),
    status,
    isTestTenant,
    billingEnvironment: isTestTenant ? 'SANDBOX' : 'LIVE',
  });

  const branchCodeBase = slug
    .replace(/[^a-z0-9]/gi, '')
    .toUpperCase()
    .slice(0, 6) || 'MAIN';
  let branchCode = branchCodeBase;
  if (await Branch.findOne({ tenantId: tenant._id, code: branchCode }).lean()) {
    branchCode = `${branchCode.slice(0, 4)}${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
  }

  const branch = await Branch.create({
    tenantId: tenant._id,
    name: String(payload.branchName || `${name} Main`).trim(),
    city: String(payload.city || 'Headquarters').trim(),
    code: branchCode,
    address: String(payload.address || '').trim(),
    phone: String(payload.contactPhone || ownerPhone || '').trim(),
    email: String(payload.contactEmail || ownerEmail || '').trim().toLowerCase(),
    openingHours: String(payload.openingHours || '05:30 AM - 10:00 PM').trim(),
    isActive: status === 'ACTIVE',
  });

  let ownerUser = null;
  let invitation = null;
  if (!saveAsDraft && ownerEmail) {
    const randomPlaceholderSecret = crypto.randomBytes(24).toString('hex');
    ownerUser = await User.create({
      name: ownerName,
      email: ownerEmail,
      phone: ownerPhone,
      password: randomPlaceholderSecret,
      role: 'ADMIN',
      tenantId: tenant._id,
      branchId: branch._id,
      status: 'PENDING_ACTIVATION',
    });
    invitation = await sendOwnerActivationInvitation({
      user: ownerUser,
      tenant,
      branchName: branch.name,
      actor,
    });
  }

  let subscription = null;
  if (payload.planId && mongoose.Types.ObjectId.isValid(payload.planId)) {
    const trialDays = Math.max(0, Math.min(90, Number(payload.trialDays ?? 0) || 0));
    subscription = await saasSubscriptionService.assignPlanToTenant(
      tenant._id,
      {
        planId: payload.planId,
        billingInterval: payload.billingInterval || 'MONTHLY',
        status: trialDays > 0 ? 'TRIALING' : 'ACTIVE',
        reason: 'Assigned during manual tenant onboarding',
      },
      actor
    );
    if (trialDays > 0 && subscription?._id) {
      subscription.trialStartDate = new Date();
      subscription.trialEndDate = new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000);
      await subscription.save();
    }
  }

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: saveAsDraft ? 'TENANT_DRAFT_CREATED' : 'TENANT_CREATED',
    targetEntity: 'Tenant',
    targetId: tenant._id,
    tenantId: tenant._id,
    newState: {
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      branchId: branch._id,
      ownerProvisioned: Boolean(ownerUser),
      planId: payload.planId || null,
    },
    reason: saveAsDraft ? 'Saved as onboarding draft' : 'Created from Platform Tenants Control Center',
    req,
  });

  const safeOwner = ownerUser
    ? { _id: ownerUser._id, name: ownerUser.name, email: ownerUser.email, role: ownerUser.role, status: ownerUser.status }
    : null;

  return { tenant, branch, owner: safeOwner, invitation, subscription };
}

async function resendTenantOwnerInvitation(tenantId, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(tenantId)) {
    const err = new Error('Invalid tenant ID.');
    err.statusCode = 400;
    throw err;
  }
  const [tenant, branch, owner] = await Promise.all([
    Tenant.findById(tenantId),
    Branch.findOne({ tenantId }).sort({ createdAt: 1 }).lean(),
    User.findOne({ tenantId, role: { $in: ['ADMIN', 'GYM_OWNER'] } }),
  ]);
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!owner) {
    const err = new Error('No owner account found for this tenant.');
    err.statusCode = 404;
    throw err;
  }
  if (owner.status === 'ACTIVE') {
    const err = new Error('Owner account is already activated.');
    err.statusCode = 400;
    throw err;
  }

  const invitation = await sendOwnerActivationInvitation({
    user: owner,
    tenant,
    branchName: branch?.name || 'Main Branch',
    actor,
  });

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'TENANT_OWNER_INVITATION_RESENT',
    targetEntity: 'User',
    targetId: owner._id,
    tenantId: tenant._id,
    newState: { email: owner.email, invitationSent: invitation.invitationSent },
    reason: 'Resent owner onboarding activation link',
    req,
  });

  return invitation;
}

async function updateTenant(tenantId, payload = {}, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(tenantId)) {
    const err = new Error('Invalid tenant ID.');
    err.statusCode = 400;
    throw err;
  }
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }

  const prev = {
    name: tenant.name,
    contactEmail: tenant.contactEmail,
    contactPhone: tenant.contactPhone,
    address: tenant.address,
    city: tenant.city,
    state: tenant.state,
    country: tenant.country,
    website: tenant.website,
  };

  if (payload.name !== undefined) {
    const cleanName = String(payload.name || '').trim();
    if (!cleanName) {
      const err = new Error('Tenant name cannot be empty.');
      err.statusCode = 400;
      throw err;
    }
    tenant.name = cleanName;
  }
  if (payload.contactEmail !== undefined) tenant.contactEmail = String(payload.contactEmail || '').trim().toLowerCase();
  if (payload.contactPhone !== undefined) tenant.contactPhone = String(payload.contactPhone || '').trim();
  if (payload.address !== undefined) tenant.address = String(payload.address || '').trim();
  if (payload.city !== undefined) tenant.city = String(payload.city || '').trim();
  if (payload.state !== undefined) tenant.state = String(payload.state || '').trim();
  if (payload.country !== undefined) tenant.country = String(payload.country || 'India').trim();
  if (payload.website !== undefined) tenant.website = String(payload.website || '').trim();

  await tenant.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'TENANT_UPDATED',
    targetEntity: 'Tenant',
    targetId: tenant._id,
    tenantId: tenant._id,
    previousState: prev,
    newState: {
      name: tenant.name,
      contactEmail: tenant.contactEmail,
      contactPhone: tenant.contactPhone,
      city: tenant.city,
    },
    reason: String(payload.reason || 'Updated tenant profile').trim(),
    req,
  });

  return tenant;
}

async function updateTenantStatus(tenantId, { status, reason = '' }, actor, req = null) {
  const valid = ['ACTIVE', 'SUSPENDED', 'INACTIVE', 'ARCHIVED'];
  if (!valid.includes(status)) {
    const err = new Error('Invalid tenant status. Use ACTIVE, SUSPENDED, INACTIVE, or ARCHIVED.');
    err.statusCode = 400;
    throw err;
  }
  if (!String(reason || '').trim()) {
    const err = new Error('A reason is required for tenant status changes.');
    err.statusCode = 400;
    throw err;
  }
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }

  const previousStatus = tenant.status;
  if (status === 'ARCHIVED' && previousStatus !== 'ARCHIVED') {
    tenant.preArchiveStatus = ['ACTIVE', 'SUSPENDED', 'INACTIVE'].includes(previousStatus) ? previousStatus : 'ACTIVE';
    tenant.archivedAt = new Date();
    tenant.archivedBy = actor._id;
    tenant.archiveReason = String(reason).trim();
  } else if (status !== 'ARCHIVED' && previousStatus === 'ARCHIVED') {
    tenant.archivedAt = null;
    tenant.archivedBy = null;
    tenant.archiveReason = '';
    tenant.preArchiveStatus = '';
  }
  tenant.status = status;
  await tenant.save();

  await Branch.updateMany({ tenantId: tenant._id }, { $set: { isActive: status === 'ACTIVE' } });
  const entitlementService = require('./saasUsageEntitlementService');
  entitlementService.invalidateEntitlementCache(tenant._id);

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: `TENANT_STATUS_${status}`,
    targetEntity: 'Tenant',
    targetId: tenant._id,
    tenantId: tenant._id,
    previousState: { status: previousStatus },
    newState: { status },
    reason,
    req,
  });

  return tenant;
}

async function restoreArchivedTenant(tenantId, { reason = '' } = {}, actor, req = null) {
  if (!String(reason || '').trim()) {
    const err = new Error('A reason is required to restore an archived gym.');
    err.statusCode = 400;
    throw err;
  }
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    const err = new Error('Gym not found.');
    err.statusCode = 404;
    throw err;
  }
  if (tenant.status !== 'ARCHIVED') {
    const err = new Error('Only archived gyms can be restored.');
    err.statusCode = 409;
    throw err;
  }
  const restoredStatus = ['ACTIVE', 'SUSPENDED', 'INACTIVE'].includes(tenant.preArchiveStatus)
    ? tenant.preArchiveStatus
    : 'ACTIVE';
  tenant.status = restoredStatus;
  tenant.archivedAt = null;
  tenant.archivedBy = null;
  tenant.archiveReason = '';
  tenant.preArchiveStatus = '';
  await tenant.save();

  await Branch.updateMany({ tenantId: tenant._id }, { $set: { isActive: restoredStatus === 'ACTIVE' } });
  const entitlementService = require('./saasUsageEntitlementService');
  entitlementService.invalidateEntitlementCache(tenant._id);

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'TENANT_RESTORED',
    targetEntity: 'Tenant',
    targetId: tenant._id,
    tenantId: tenant._id,
    previousState: { status: 'ARCHIVED' },
    newState: { status: restoredStatus },
    reason: String(reason).trim(),
    req,
  });

  return tenant;
}

async function completeTenantOnboarding(tenantId, actor, req = null) {
  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    const err = new Error('Gym not found.');
    err.statusCode = 404;
    throw err;
  }
  const [branchCount, activeOwner] = await Promise.all([
    Branch.countDocuments({ tenantId: tenant._id }),
    User.findOne({ tenantId: tenant._id, role: { $in: ['ADMIN', 'GYM_OWNER'] }, status: 'ACTIVE' }).select('_id').lean(),
  ]);
  if (branchCount === 0 || !activeOwner) {
    const err = new Error('Cannot complete onboarding until an active owner and at least one branch exist.');
    err.statusCode = 409;
    throw err;
  }
  tenant.onboarding = {
    ...(tenant.onboarding || {}),
    isCompleted: true,
    completedAt: new Date(),
    currentStep: 7,
  };
  await tenant.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'TENANT_ONBOARDING_COMPLETED',
    targetEntity: 'Tenant',
    targetId: tenant._id,
    tenantId: tenant._id,
    newState: { isCompleted: true },
    reason: 'Marked onboarding completed from Gym Management',
    req,
  });

  return tenant;
}

async function exportTenantsCsv(actor, req = null) {
  const query = req?.query || {};
  const data = await listTenants({ ...query, page: 1, limit: 5000 });
  const exportTs = new Date().toISOString();
  const header = 'GymName,GymID,Environment,Location,RegistrationDate,Plan,SubscriptionStatus,RenewalDate,Branches,Members,AccountStatus,OnboardingStatus,ExportedAt\n';
  const rows = (data.items || [])
    .map((g) =>
      [
        neutralizeCsvFormula(g.name || ''),
        neutralizeCsvFormula(String(g._id || '')),
        neutralizeCsvFormula(g.environment || (g.isTestTenant ? 'SANDBOX' : 'LIVE')),
        neutralizeCsvFormula(g.city || g.primaryBranch?.city || ''),
        g.createdAt ? new Date(g.createdAt).toISOString() : '',
        neutralizeCsvFormula(g.subscription?.planId?.name || 'Unassigned'),
        neutralizeCsvFormula(g.subscription?.status || 'NONE'),
        g.subscription?.currentPeriodEnd ? new Date(g.subscription.currentPeriodEnd).toISOString() : '',
        g.counts?.branches ?? 0,
        g.counts?.totalMembers ?? 0,
        neutralizeCsvFormula(g.status || ''),
        neutralizeCsvFormula(g.onboardingStatus || ''),
        exportTs,
      ].join(',')
    )
    .join('\n');

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'EXPORT_GYM_DIRECTORY_CSV',
    targetEntity: 'Tenant',
    reason: `Exported ${(data.items || []).length} gyms (${data.environment})`,
    req,
  });

  return header + rows;
}

function resolveRevenueDateRange({ preset = '30d', from = '', to = '' } = {}) {
  const now = new Date();
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  let start = new Date(startOfToday);
  let end = new Date(endOfToday);

  if (preset === 'today') {
    // already startOfToday .. endOfToday
  } else if (preset === 'yesterday') {
    start.setDate(start.getDate() - 1);
    end = new Date(start);
    end.setHours(23, 59, 59, 999);
  } else if (preset === '7d') {
    start.setDate(start.getDate() - 6);
  } else if (preset === '30d') {
    start.setDate(start.getDate() - 29);
  } else if (preset === 'thisMonth') {
    start = new Date(now.getFullYear(), now.getMonth(), 1);
  } else if (preset === 'lastMonth') {
    start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
  } else if (preset === 'thisQuarter') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    start = new Date(now.getFullYear(), qStartMonth, 1);
  } else if (preset === 'thisYear') {
    start = new Date(now.getFullYear(), 0, 1);
  } else if (preset === 'custom' && (from || to)) {
    if (from) {
      const parsedFrom = new Date(from);
      if (!Number.isNaN(parsedFrom.getTime())) {
        start = new Date(parsedFrom);
        start.setHours(0, 0, 0, 0);
      }
    }
    if (to) {
      const parsedTo = new Date(to);
      if (!Number.isNaN(parsedTo.getTime())) {
        end = new Date(parsedTo);
        end.setHours(23, 59, 59, 999);
      }
    }
  } else if (preset === 'all') {
    start = new Date(2020, 0, 1);
  } else {
    start.setDate(start.getDate() - 29);
  }

  const durationMs = Math.max(1, end.getTime() - start.getTime() + 1);
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - durationMs + 1);

  return { preset, start, end, prevStart, prevEnd };
}

function buildPaymentMatchFilter({ start, end, tenantId = '', planId = '', status = '', provider = '', includeSandbox = false } = {}) {
  const match = {
    createdAt: { $gte: start, $lte: end },
  };
  if (!includeSandbox) {
    match.environment = { $ne: 'SANDBOX' };
    match.isTestTransaction = { $ne: true };
  }
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) {
    match.tenantId = new mongoose.Types.ObjectId(tenantId);
  }
  if (planId && mongoose.Types.ObjectId.isValid(planId)) {
    match.planId = new mongoose.Types.ObjectId(planId);
  }
  if (status && status !== 'ALL') {
    match.status = status;
  }
  if (provider && provider !== 'ALL') {
    match.provider = provider;
  }
  return match;
}

async function listPlatformBillingPayments({
  page = 1,
  limit = 25,
  status = '',
  provider = '',
  tenantId = '',
  planId = '',
  search = '',
  preset = '30d',
  from = '',
  to = '',
  environment = 'LIVE',
} = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const rawEnv = String(environment || 'LIVE').trim().toUpperCase();
  if (!['LIVE', 'SANDBOX', 'ALL'].includes(rawEnv)) {
    const err = new Error('Invalid environment filter. Use LIVE, SANDBOX, or ALL.');
    err.statusCode = 400;
    throw err;
  }
  const envMode = rawEnv;
  const range = resolveRevenueDateRange({ preset, from, to });

  const baseCountFilter = buildPaymentMatchFilter({
    start: range.start,
    end: range.end,
    tenantId,
    planId,
    status,
    provider,
    includeSandbox: true,
  });
  await applyPaymentSearchFilter(baseCountFilter, search);

  const liveEnvClause = { environment: { $ne: 'SANDBOX' }, isTestTransaction: { $ne: true } };
  const sandboxEnvClause = { $or: [{ environment: 'SANDBOX' }, { isTestTransaction: true }] };

  const filter = { ...baseCountFilter };
  if (envMode === 'LIVE') {
    filter.$and = [...(filter.$and || []), liveEnvClause];
  } else if (envMode === 'SANDBOX') {
    filter.$and = [...(filter.$and || []), sandboxEnvClause];
  }

  const [total, items, liveCount, sandboxCount] = await Promise.all([
    SaasPayment.countDocuments(filter),
    SaasPayment.find(filter)
      .populate('tenantId', 'name slug city')
      .populate('planId', 'name code')
      .populate('invoiceId', 'invoiceNumber')
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    SaasPayment.countDocuments({ ...baseCountFilter, $and: [...(baseCountFilter.$and || []), liveEnvClause] }),
    SaasPayment.countDocuments({ ...baseCountFilter, $and: [...(baseCountFilter.$and || []), sandboxEnvClause] }),
  ]);

  return {
    environment: envMode,
    countsByEnvironment: {
      live: liveCount,
      sandbox: sandboxCount,
      total: liveCount + sandboxCount,
    },
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function listPlatformBillingInvoices({ page = 1, limit = 25, status = '' } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const filter = {};
  if (status && status !== 'ALL') filter.status = status;

  const [total, items] = await Promise.all([
    SaasInvoice.countDocuments(filter),
    SaasInvoice.find(filter)
      .populate('tenantId', 'name slug')
      .sort({ issuedAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  return { items, pagination: { page: safePage, limit: safeLimit, total } };
}

async function getRevenueReport(query = {}) {
  const {
    preset = '30d',
    from = '',
    to = '',
    granularity = 'daily',
    tenantId = '',
    planId = '',
    status = '',
    provider = '',
    environment = 'LIVE',
  } = query || {};

  const rawEnv = String(environment || 'LIVE').trim().toUpperCase();
  if (!['LIVE', 'SANDBOX', 'ALL'].includes(rawEnv)) {
    const err = new Error('Invalid environment filter. Use LIVE, SANDBOX, or ALL.');
    err.statusCode = 400;
    throw err;
  }
  const envMode = rawEnv;
  const range = resolveRevenueDateRange({ preset, from, to });
  const baseMatch = buildPaymentMatchFilter({
    start: range.start,
    end: range.end,
    tenantId,
    planId,
    status,
    provider,
    includeSandbox: envMode === 'ALL' || envMode === 'SANDBOX',
  });
  const prevMatch = buildPaymentMatchFilter({
    start: range.prevStart,
    end: range.prevEnd,
    tenantId,
    planId,
    status,
    provider,
    includeSandbox: envMode === 'ALL' || envMode === 'SANDBOX',
  });
  if (envMode === 'SANDBOX') {
    const sbx = { $or: [{ environment: 'SANDBOX' }, { isTestTransaction: true }] };
    baseMatch.$and = [...(baseMatch.$and || []), sbx];
    prevMatch.$and = [...(prevMatch.$and || []), sbx];
  }

  const dateFormat = granularity === 'monthly' ? '%Y-%m' : granularity === 'weekly' ? '%Y-W%V' : '%Y-%m-%d';

  const [
    analytics,
    statusAgg,
    prevCapturedAgg,
    trendAgg,
    byTenantAgg,
    prevTenantAgg,
    byPlanAgg,
    byMethodAgg,
    recentRefunds,
    tenantList,
    planList,
    activeMembersByTenant,
    subsByPlan,
  ] = await Promise.all([
    saasSubscriptionService.getPlatformAnalytics(),
    SaasPayment.aggregate([
      { $match: baseMatch },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          amount: { $sum: '$amount' },
          refundedAmount: { $sum: { $ifNull: ['$refundedAmount', 0] } },
        },
      },
    ]),
    SaasPayment.aggregate([
      { $match: { ...prevMatch, status: 'CAPTURED' } },
      { $group: { _id: null, revenue: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    SaasPayment.aggregate([
      { $match: { ...baseMatch, status: 'CAPTURED' } },
      {
        $group: {
          _id: { $dateToString: { format: dateFormat, date: { $ifNull: ['$paidAt', '$createdAt'] } } },
          revenue: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
      { $limit: 90 },
    ]),
    SaasPayment.aggregate([
      { $match: { ...baseMatch, status: 'CAPTURED' } },
      {
        $group: {
          _id: '$tenantId',
          revenue: { $sum: '$amount' },
          transactions: { $sum: 1 },
        },
      },
      { $sort: { revenue: -1 } },
      { $lookup: { from: 'tenants', localField: '_id', foreignField: '_id', as: 'tenant' } },
      { $unwind: { path: '$tenant', preserveNullAndEmptyArrays: true } },
    ]),
    SaasPayment.aggregate([
      { $match: { ...prevMatch, status: 'CAPTURED' } },
      { $group: { _id: '$tenantId', revenue: { $sum: '$amount' } } },
    ]),
    SaasPayment.aggregate([
      { $match: { ...baseMatch, status: 'CAPTURED' } },
      {
        $group: {
          _id: '$planId',
          revenue: { $sum: '$amount' },
          successfulPayments: { $sum: 1 },
        },
      },
      { $sort: { revenue: -1 } },
      { $lookup: { from: 'saasplans', localField: '_id', foreignField: '_id', as: 'plan' } },
      { $unwind: { path: '$plan', preserveNullAndEmptyArrays: true } },
    ]),
    SaasPayment.aggregate([
      { $match: { ...baseMatch, status: 'CAPTURED' } },
      {
        $group: {
          _id: '$provider',
          count: { $sum: 1 },
          amount: { $sum: '$amount' },
        },
      },
      { $sort: { amount: -1 } },
    ]),
    SaasPayment.find({ ...baseMatch, status: 'REFUNDED' })
      .populate('tenantId', 'name slug')
      .populate('planId', 'name')
      .sort({ refundedAt: -1, createdAt: -1 })
      .limit(10)
      .lean(),
    Tenant.find({}).select('name slug').sort({ name: 1 }).lean(),
    SaasPlan.find({}).select('name code').sort({ sortOrder: 1 }).lean(),
    ClientProfile.aggregate([
      { $match: { status: 'ACTIVE', tenantId: { $ne: null } } },
      { $group: { _id: '$tenantId', count: { $sum: 1 } } },
    ]),
    SaasSubscription.aggregate([
      { $match: { status: { $in: ['ACTIVE', 'TRIALING', 'GRACE_PERIOD'] } } },
      { $group: { _id: '$planId', count: { $sum: 1 } } },
    ]),
  ]);

  const statusMap = new Map(statusAgg.map((s) => [s._id, s]));
  const successful = statusMap.get('CAPTURED') || { count: 0, amount: 0 };
  const createdStat = statusMap.get('CREATED') || { count: 0, amount: 0 };
  const authStat = statusMap.get('AUTHORIZED') || { count: 0, amount: 0 };
  const pending = {
    count: (createdStat.count || 0) + (authStat.count || 0),
    amount: (createdStat.amount || 0) + (authStat.amount || 0),
  };
  const failed = statusMap.get('FAILED') || { count: 0, amount: 0 };
  const refundedStat = statusMap.get('REFUNDED') || { count: 0, amount: 0, refundedAmount: 0 };
  const totalRefunded = refundedStat.refundedAmount > 0 ? refundedStat.refundedAmount : refundedStat.amount || 0;

  const totalRevenue = successful.amount || 0;
  const netRevenue = Math.max(0, totalRevenue - totalRefunded);
  const successfulCount = successful.count || 0;
  const averageTransaction = successfulCount > 0 ? Math.round(totalRevenue / successfulCount) : 0;
  const refundRate =
    successfulCount + (refundedStat.count || 0) > 0
      ? Number((((refundedStat.count || 0) / (successfulCount + (refundedStat.count || 0))) * 100).toFixed(1))
      : 0;

  const prevRevenue = prevCapturedAgg[0]?.revenue || 0;
  const growthPercent =
    prevRevenue > 0 ? Number((((totalRevenue - prevRevenue) / prevRevenue) * 100).toFixed(1)) : null;

  const memberCountMap = new Map(activeMembersByTenant.map((m) => [String(m._id), m.count]));
  const prevTenantMap = new Map(prevTenantAgg.map((t) => [String(t._id), t.revenue]));
  const subPlanMap = new Map(subsByPlan.map((s) => [String(s._id), s.count]));

  const byTenant = byTenantAgg.map((t) => {
    const idStr = String(t._id);
    const prevT = prevTenantMap.get(idStr) || 0;
    const tGrowth = prevT > 0 ? Number((((t.revenue - prevT) / prevT) * 100).toFixed(1)) : null;
    return {
      tenantId: t._id,
      name: t.tenant?.name || 'Unknown Tenant',
      slug: t.tenant?.slug || '',
      revenue: t.revenue,
      transactions: t.transactions,
      activeMembers: memberCountMap.get(idStr) || 0,
      sharePercent: totalRevenue > 0 ? Number(((t.revenue / totalRevenue) * 100).toFixed(1)) : 0,
      growthPercent: tGrowth,
    };
  });

  const byPlan = byPlanAgg.map((p) => ({
    planId: p._id,
    planName: p.plan?.name || 'Unknown Plan',
    revenue: p.revenue,
    successfulPayments: p.successfulPayments,
    subscriptionCount: subPlanMap.get(String(p._id)) || 0,
    averageTransactionValue: p.successfulPayments > 0 ? Math.round(p.revenue / p.successfulPayments) : 0,
    sharePercent: totalRevenue > 0 ? Number(((p.revenue / totalRevenue) * 100).toFixed(1)) : 0,
  }));

  const byMethod = byMethodAgg.map((m) => ({
    provider: m._id || 'SANDBOX',
    count: m.count,
    amount: m.amount,
    percentage: totalRevenue > 0 ? Number(((m.amount / totalRevenue) * 100).toFixed(1)) : 0,
  }));

  const insights = [];
  if (growthPercent !== null) {
    insights.push(
      `Revenue ${growthPercent >= 0 ? 'increased' : 'decreased'} ${Math.abs(growthPercent)}% compared with the previous period.`
    );
  }
  if (byTenant.length > 0) {
    insights.push(`${byTenant[0].name} generated the highest revenue (${byTenant[0].sharePercent}% of total).`);
  }
  if (byPlan.length > 0) {
    insights.push(`${byPlan[0].sharePercent}% of collected revenue came from ${byPlan[0].planName}.`);
  }
  if (pending.count > 0 || failed.count > 0) {
    insights.push(`${pending.count} pending and ${failed.count} failed transactions in this period.`);
  }

  return {
    ...analytics,
    dateRange: {
      preset,
      start: range.start.toISOString(),
      end: range.end.toISOString(),
    },
    summary: {
      totalRevenue,
      netRevenue,
      successfulPayments: successfulCount,
      averageTransaction,
      refundsAmount: totalRefunded,
      refundCount: refundedStat.count || 0,
      refundRate,
      pendingAmount: pending.amount,
      pendingCount: pending.count,
      failedAmount: failed.amount,
      failedCount: failed.count,
      previousRevenue: prevRevenue,
      growthPercent,
    },
    collectionStatus: {
      successful: { count: successfulCount, amount: totalRevenue },
      pending,
      failed: { count: failed.count || 0, amount: failed.amount || 0 },
      refunded: { count: refundedStat.count || 0, amount: totalRefunded },
    },
    trend: trendAgg.map((m) => ({ label: m._id, revenue: m.revenue, count: m.count })),
    byTenant,
    topTenants: byTenant.slice(0, 5),
    byPlan,
    byMethod,
    recentRefunds,
    insights,
    filterOptions: {
      tenants: tenantList,
      plans: planList,
      providers: ['RAZORPAY', 'SANDBOX', 'MANUAL'],
    },
    revenueByPlan: byPlan.map((p) => ({ planName: p.planName, revenue: p.revenue, count: p.successfulPayments })),
    monthlyTrend: trendAgg.map((m) => ({ month: m._id, revenue: m.revenue, count: m.count })),
  };
}

function neutralizeCsvFormula(val) {
  const str = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function applyPaymentSearchFilter(filter, search = '') {
  if (!search || !String(search).trim()) return filter;
  const clean = String(search).trim();
  const rx = new RegExp(clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const [matchingTenants, matchingPlans] = await Promise.all([
    Tenant.find({ $or: [{ name: rx }, { slug: rx }] }).distinct('_id'),
    SaasPlan.find({ $or: [{ name: rx }, { code: rx }] }).distinct('_id'),
  ]);
  const orClauses = [{ providerOrderId: rx }, { providerPaymentId: rx }];
  if (mongoose.Types.ObjectId.isValid(clean)) {
    orClauses.push({ _id: new mongoose.Types.ObjectId(clean) });
  }
  if (matchingTenants.length > 0) orClauses.push({ tenantId: { $in: matchingTenants } });
  if (matchingPlans.length > 0) orClauses.push({ planId: { $in: matchingPlans } });
  filter.$or = orClauses;
  return filter;
}

async function exportRevenueCsv(actor, req = null) {
  const query = req?.query || {};
  const range = resolveRevenueDateRange({
    preset: query.preset || 'all',
    from: query.from || '',
    to: query.to || '',
  });
  const envMode = String(query.environment || 'LIVE').toUpperCase();
  const filter = buildPaymentMatchFilter({
    start: range.start,
    end: range.end,
    tenantId: query.tenantId || '',
    planId: query.planId || '',
    status: query.status && query.status !== 'ALL' ? query.status : '',
    provider: query.provider || '',
    includeSandbox: envMode === 'ALL' || envMode === 'SANDBOX',
  });
  if (envMode === 'SANDBOX') {
    filter.$and = [{ $or: [{ environment: 'SANDBOX' }, { isTestTransaction: true }] }];
  }
  if (!filter.status) {
    filter.status = { $in: ['CAPTURED', 'REFUNDED', 'FAILED', 'CREATED'] };
  }
  await applyPaymentSearchFilter(filter, query.search || '');

  const payments = await SaasPayment.find(filter)
    .populate('tenantId', 'name slug')
    .populate('planId', 'name')
    .populate('invoiceId', 'invoiceNumber')
    .sort({ createdAt: -1 })
    .limit(10000)
    .lean();

  const header = 'InvoiceNumber,Tenant,Plan,Amount,RefundedAmount,Currency,Provider,Environment,OrderID,PaymentID,Status,Date\n';
  const rows = payments
    .map((p) =>
      [
        neutralizeCsvFormula(p.invoiceId?.invoiceNumber || ''),
        neutralizeCsvFormula(p.tenantId?.name || ''),
        neutralizeCsvFormula(p.planId?.name || ''),
        Number(p.amount || 0),
        Number(p.refund?.amount || 0),
        neutralizeCsvFormula(p.currency || 'INR'),
        neutralizeCsvFormula(p.provider || ''),
        neutralizeCsvFormula(p.environment || 'LIVE'),
        neutralizeCsvFormula(p.providerOrderId || ''),
        neutralizeCsvFormula(p.providerPaymentId || ''),
        neutralizeCsvFormula(p.status || ''),
        new Date(p.paidAt || p.createdAt).toISOString(),
      ].join(',')
    )
    .join('\n');

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'EXPORT_SAAS_REVENUE_CSV',
    targetEntity: 'SaasPayment',
    reason: `Exported ${payments.length} SaaS payment rows`,
    req,
  });

  return header + rows;
}

async function exportDashboardCsv(actor, req = null) {
  const query = req?.query || {};
  const data = await getPlatformDashboard({
    days: query.days,
    from: query.from,
    to: query.to,
    environment: query.environment || 'LIVE',
    refresh: true,
    gymLimit: 1000,
  });

  const exportTs = new Date().toISOString();
  const lines = [
    'Section,Metric,Value,Currency,Environment,PeriodFrom,PeriodTo,ExportedAt',
    ['Metadata', 'Environment Scope', neutralizeCsvFormula(data.environment), '', neutralizeCsvFormula(data.environment), data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['SaaS Business', 'Total Registered Gyms', data.saasBusiness.totalGyms, '', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['SaaS Business', 'Active Gyms', data.saasBusiness.activeGyms, '', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['SaaS Business', 'Paying Gyms', data.saasBusiness.payingGyms, '', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['SaaS Business', 'Trial Gyms', data.saasBusiness.trialGyms, '', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['GymOS SaaS Revenue', 'Monthly Recurring Revenue (MRR)', data.saasRevenue.mrr, 'INR', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['GymOS SaaS Revenue', 'Annual Recurring Revenue (ARR)', data.saasRevenue.arr, 'INR', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['GymOS SaaS Revenue', 'Confirmed SaaS Collections (Period)', data.saasRevenue.confirmedCollectedInPeriod, 'INR', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['GymOS SaaS Revenue', 'Outstanding SaaS Invoices', data.saasRevenue.outstandingInvoicesAmount, 'INR', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['GymOS SaaS Revenue', 'Refunded SaaS Payments (Period)', data.saasRevenue.refundedInPeriod, 'INR', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['Gym Ecosystem Revenue', 'Confirmed Gym Member Collections (Period)', data.gymEcosystemRevenue.confirmedCollectionsInPeriod, 'INR', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['Gym Ecosystem Revenue', 'Confirmed Gym Member Collections (Month)', data.gymEcosystemRevenue.confirmedCollectionsMonth, 'INR', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['Gym Ecosystem', 'Active Branches', data.gymEcosystem.branches.active, '', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['Gym Ecosystem', 'Total Members (Non-Deleted)', data.gymEcosystem.members.total, '', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    ['Gym Ecosystem', 'Active Memberships', data.gymEcosystem.memberships.active, '', data.environment, data.dateRange.from, data.dateRange.to, exportTs].join(','),
    '',
    'GymName,Environment,Location,Plan,SubscriptionStatus,Branches,Members,ActiveMemberships,DevicesOnline,DevicesTotal,Status,LastActivityAt',
    ...(data.gymsOverview?.items || []).map((g) =>
      [
        neutralizeCsvFormula(g.name),
        neutralizeCsvFormula(g.environment),
        neutralizeCsvFormula(g.location),
        neutralizeCsvFormula(g.planName),
        neutralizeCsvFormula(g.subscriptionStatus),
        g.branchCount,
        g.memberCount,
        g.activeMemberships,
        g.devicesOnline,
        g.devicesTotal,
        neutralizeCsvFormula(g.status),
        g.lastActivityAt || '',
      ].join(',')
    ),
  ];

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'EXPORT_PLATFORM_OVERVIEW_CSV',
    targetEntity: 'PlatformDashboard',
    reason: `Exported platform overview (${data.environment}, ${data.dateRange.from} to ${data.dateRange.to})`,
    req,
  });

  return lines.join('\n');
}

function computeDeviceHealth(device, cmdStats = { pending: 0, failed: 0 }) {
  const nowMs = Date.now();
  const timeoutMs = Math.max(60, Number(device.heartbeatTimeoutSeconds || 180)) * 1000;
  const lastComm = device.lastSeenAt || device.lastDeviceHeartbeatAt || device.lastAdmsRequestAt || null;
  const lastCommMs = lastComm ? new Date(lastComm).getTime() : 0;
  const isStale = lastCommMs > 0 ? nowMs - lastCommMs > timeoutMs : true;

  let effectiveStatus = device.status || 'OFFLINE';
  if (device.status === 'ONLINE' && isStale) {
    effectiveStatus = 'OFFLINE';
  }

  let syncHealth = 'UNKNOWN';
  if (device.status === 'DISABLED' || device.status === 'REPLACED') {
    syncHealth = 'FAILED';
  } else if (cmdStats.failed > 0 || device.lastAdmsError || device.status === 'ERROR') {
    syncHealth = 'FAILED';
  } else if (effectiveStatus === 'ONLINE' && device.lastSyncAt) {
    syncHealth = nowMs - new Date(device.lastSyncAt).getTime() > timeoutMs * 3 ? 'DELAYED' : 'HEALTHY';
  } else if (effectiveStatus === 'ONLINE') {
    syncHealth = 'HEALTHY';
  } else if (lastCommMs > 0) {
    syncHealth = 'DELAYED';
  }

  return { effectiveStatus, syncHealth, lastComm };
}

async function listGlobalDeviceFleet({
  page = 1,
  limit = 25,
  search = '',
  tenantId = '',
  branchId = '',
  manufacturer = '',
  model = '',
  status = '',
  protocol = '',
  syncStatus = '',
} = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const filter = { status: { $ne: 'REPLACED' } };
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) filter.tenantId = tenantId;
  if (branchId && mongoose.Types.ObjectId.isValid(branchId)) filter.branchId = branchId;
  if (manufacturer && manufacturer !== 'ALL') filter.manufacturer = manufacturer;
  if (model && model !== 'ALL') filter.model = model;
  if (protocol && protocol !== 'ALL') filter.communicationProtocol = protocol;
  if (status && status !== 'ALL' && status !== 'ONLINE' && status !== 'OFFLINE') {
    filter.status = status;
  }

  if (search && String(search).trim()) {
    const clean = String(search).trim();
    const rx = new RegExp(clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const matchingBranches = await Branch.find({ name: rx }).distinct('_id');
    const orClauses = [{ deviceName: rx }, { serialNumber: rx }, { model: rx }, { manufacturer: rx }];
    if (!Number.isNaN(Number(clean))) {
      orClauses.push({ deviceId: Number(clean) });
    }
    if (mongoose.Types.ObjectId.isValid(clean)) {
      orClauses.push({ _id: new mongoose.Types.ObjectId(clean) });
      orClauses.push({ branchId: new mongoose.Types.ObjectId(clean) });
    }
    if (matchingBranches.length > 0) {
      orClauses.push({ branchId: { $in: matchingBranches } });
    }
    filter.$or = orClauses;
  }

  const [allMatchingDevices, bridges, recentCommands, recentEvents, tenants, branches, models] = await Promise.all([
    BiometricDevice.find(filter)
      .select('-admsSecretKey -discoveredUsers')
      .populate('tenantId', 'name slug')
      .populate('branchId', 'name city code')
      .sort({ updatedAt: -1 })
      .lean(),
    BridgeRegistration.find({})
      .select('-credentialHash')
      .populate('tenantId', 'name slug')
      .populate('branchId', 'name city')
      .sort({ updatedAt: -1 })
      .limit(30)
      .lean(),
    BiometricDeviceCommand.find({})
      .populate('deviceId', 'deviceName serialNumber')
      .populate('branchId', 'name')
      .sort({ createdAt: -1 })
      .limit(30)
      .lean(),
    BiometricDeviceLog.find({})
      .populate('deviceId', 'deviceName serialNumber')
      .populate('branchId', 'name')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
    Tenant.find({}).select('name slug').sort({ name: 1 }).lean(),
    Branch.find({}).select('name city tenantId').sort({ name: 1 }).lean(),
    BiometricDevice.distinct('model'),
  ]);

  const deviceIds = allMatchingDevices.map((d) => d._id);
  const cmdCounts = await BiometricDeviceCommand.aggregate([
    { $match: { deviceId: { $in: deviceIds }, status: { $in: ['PENDING', 'SENT', 'FAILED'] } } },
    {
      $group: {
        _id: '$deviceId',
        pending: { $sum: { $cond: [{ $in: ['$status', ['PENDING', 'SENT']] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $eq: ['$status', 'FAILED'] }, 1, 0] } },
      },
    },
  ]);

  const cmdMap = new Map(cmdCounts.map((c) => [String(c._id), c]));
  const enriched = allMatchingDevices.map((d) => {
    const c = cmdMap.get(String(d._id)) || { pending: 0, failed: 0 };
    const { effectiveStatus, syncHealth } = computeDeviceHealth(d, c);
    const assignedBridge = bridges.find((b) =>
      (b.assignedDeviceIds || []).some((id) => String(id) === String(d._id))
    );
    return {
      ...d,
      effectiveStatus,
      syncHealth,
      pendingCommands: c.pending,
      failedCommands: c.failed,
      bridge: assignedBridge || null,
    };
  });

  const postFiltered = enriched.filter((d) => {
    if (status === 'ONLINE' && d.effectiveStatus !== 'ONLINE') return false;
    if (status === 'OFFLINE' && d.effectiveStatus !== 'OFFLINE') return false;
    if (syncStatus && syncStatus !== 'ALL' && d.syncHealth !== syncStatus) return false;
    return true;
  });

  const total = postFiltered.length;
  const pagedItems = postFiltered.slice((safePage - 1) * safeLimit, safePage * safeLimit);

  const onlineDevices = enriched.filter((d) => d.effectiveStatus === 'ONLINE').length;
  const offlineDevices = enriched.filter((d) => d.effectiveStatus === 'OFFLINE').length;
  const totalPendingCommands = enriched.reduce((s, d) => s + (d.pendingCommands || 0), 0);
  const syncIssues = enriched.filter((d) => d.syncHealth === 'FAILED' || d.syncHealth === 'DELAYED').length;
  const activeBranches = new Set(enriched.map((d) => String(d.branchId?._id || d.branchId)).filter(Boolean)).size;

  const alerts = [];
  for (const d of enriched) {
    if (d.effectiveStatus === 'OFFLINE' && d.isActive !== false) {
      alerts.push({
        id: `offline-${d._id}`,
        severity: 'warning',
        deviceId: d._id,
        title: `${d.deviceName} (${d.serialNumber}) is offline`,
      });
    } else if (d.syncHealth === 'FAILED') {
      alerts.push({
        id: `sync-${d._id}`,
        severity: 'danger',
        deviceId: d._id,
        title: `${d.deviceName} has sync/command failures`,
      });
    }
  }

  return {
    items: pagedItems,
    summary: {
      totalDevices: enriched.length,
      onlineDevices,
      offlineDevices,
      pendingCommands: totalPendingCommands,
      syncIssues,
      activeBranches,
    },
    alerts: alerts.slice(0, 10),
    bridges,
    commands: recentCommands,
    recentEvents,
    filterOptions: {
      tenants,
      branches,
      models: models.filter(Boolean),
      protocols: ['ADMS', 'TCP'],
    },
    supportedModels: SUPPORTED_DEVICE_MODELS,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function getFleetDeviceDetail(deviceId) {
  if (!mongoose.Types.ObjectId.isValid(deviceId)) {
    const err = new Error('Invalid device ID.');
    err.statusCode = 400;
    throw err;
  }
  const device = await BiometricDevice.findById(deviceId)
    .select('-admsSecretKey -discoveredUsers')
    .populate('tenantId', 'name slug')
    .populate('branchId', 'name city code')
    .lean();
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }

  const [commands, logs, bridge, mappingStats] = await Promise.all([
    BiometricDeviceCommand.find({ deviceId }).sort({ createdAt: -1 }).limit(20).lean(),
    BiometricDeviceLog.find({ deviceId }).sort({ createdAt: -1 }).limit(20).lean(),
    BridgeRegistration.findOne({ assignedDeviceIds: deviceId }).select('-credentialHash').lean(),
    BiometricUserMapping.aggregate([
      { $match: { branchId: device.branchId?._id || device.branchId } },
      {
        $group: {
          _id: null,
          totalMapped: { $sum: 1 },
          activeMapped: { $sum: { $cond: [{ $eq: ['$isActive', true] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const cmdStats = {
    pending: commands.filter((c) => ['PENDING', 'SENT'].includes(c.status)).length,
    failed: commands.filter((c) => c.status === 'FAILED').length,
  };
  const { effectiveStatus, syncHealth } = computeDeviceHealth(device, cmdStats);

  return {
    device: { ...device, effectiveStatus, syncHealth },
    bridge,
    commands,
    logs,
    userSync: {
      totalMapped: mappingStats[0]?.totalMapped || 0,
      activeMapped: mappingStats[0]?.activeMapped || 0,
    },
  };
}

async function queueFleetDeviceCommand(deviceId, { commandType = 'INFO' } = {}, actor, req = null) {
  const allowed = ['INFO', 'CHECK', 'DATA_QUERY_USERINFO'];
  if (!allowed.includes(commandType)) {
    const err = new Error('Unsupported or unsafe platform command type.');
    err.statusCode = 400;
    throw err;
  }
  if (!mongoose.Types.ObjectId.isValid(deviceId)) {
    const err = new Error('Invalid device ID.');
    err.statusCode = 400;
    throw err;
  }
  const device = await BiometricDevice.findById(deviceId);
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!device.isActive || device.status === 'DISABLED') {
    const err = new Error('Cannot queue commands for a disabled device.');
    err.statusCode = 400;
    throw err;
  }

  const commandId = `CMD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const commandPayload =
    commandType === 'INFO'
      ? `C:${commandId}:INFO`
      : commandType === 'CHECK'
      ? `C:${commandId}:CHECK`
      : `C:${commandId}:DATA QUERY USERINFO`;

  const cmd = await BiometricDeviceCommand.create({
    deviceId: device._id,
    branchId: device.branchId,
    commandId,
    commandType,
    commandPayload,
    status: 'PENDING',
  });

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_DEVICE_COMMAND_QUEUED',
    targetEntity: 'BiometricDeviceCommand',
    targetId: cmd._id,
    tenantId: device.tenantId,
    newState: { commandType, commandId, status: 'PENDING' },
    req,
  });

  return cmd;
}

const SAFE_DIAGNOSTIC_COMMAND_ALLOWLIST = new Set([
  'INFO',
  'CHECK',
  'GET_DEVICE_INFO',
  'QUERY_INFO',
  'LOG',
]);

async function retryFleetCommand(commandId, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(commandId)) {
    const err = new Error('Invalid command ID.');
    err.statusCode = 400;
    throw err;
  }
  const existing = await BiometricDeviceCommand.findById(commandId).lean();
  if (!existing) {
    const err = new Error('Device command not found.');
    err.statusCode = 404;
    throw err;
  }
  if (existing.status !== 'FAILED') {
    const err = new Error('Only FAILED commands can be retried safely.');
    err.statusCode = 409;
    throw err;
  }
  const opType = String(existing.commandType || existing.command || '').toUpperCase().trim();
  if (!SAFE_DIAGNOSTIC_COMMAND_ALLOWLIST.has(opType)) {
    const err = new Error(
      `Command "${opType || 'UNKNOWN'}" is not allowlisted for blind manual retry. Use the authoritative membership/enrollment workflow to issue a fresh command.`
    );
    err.statusCode = 403;
    throw err;
  }
  if (existing.supersededByCommandId) {
    const err = new Error('Command has been superseded by a newer command and cannot be retried.');
    err.statusCode = 409;
    throw err;
  }
  if (existing.expiresAt && new Date(existing.expiresAt) < new Date()) {
    const err = new Error('Command has expired and cannot be retried.');
    err.statusCode = 409;
    throw err;
  }
  const maxRetries =
    existing.maxRetries !== undefined && existing.maxRetries !== null ? Number(existing.maxRetries) : 3;
  if (Number(existing.retryCount || 0) >= maxRetries) {
    const err = new Error(`Command has reached maximum retry limit (${maxRetries}).`);
    err.statusCode = 409;
    throw err;
  }
  const device = await BiometricDevice.findById(existing.deviceId).select('status isActive isDeleted tenantId bridgeId').lean();
  if (
    !device ||
    device.isDeleted ||
    ['DISABLED', 'DELETED', 'REPLACED'].includes(device.status) ||
    device.isActive === false
  ) {
    const err = new Error('Target device is missing, deleted, replaced, or disabled.');
    err.statusCode = 409;
    throw err;
  }
  if (existing.tenantId && device.tenantId && String(existing.tenantId) !== String(device.tenantId)) {
    const err = new Error('Command tenant does not match target device tenant.');
    err.statusCode = 403;
    throw err;
  }
  if (device.bridgeId) {
    const BridgeRegistration = require('../models/BridgeRegistration');
    const bridge = await BridgeRegistration.findById(device.bridgeId).select('status tenantId').lean();
    if (!bridge || bridge.status === 'REVOKED' || String(bridge.tenantId) !== String(device.tenantId)) {
      const err = new Error('Target device bridge association is invalid or revoked.');
      err.statusCode = 409;
      throw err;
    }
  }

  // Record durable intent audit BEFORE mutating command state
  const { recordDurablePlatformAudit } = require('./durablePlatformAuditService');
  await recordDurablePlatformAudit({
    actorUserId: actor._id,
    actorName: actor.name,
    actorRole: actor.role,
    module: 'DEVICE_FLEET',
    action: 'PLATFORM_DEVICE_COMMAND_RETRY_INTENT',
    targetEntity: 'BiometricDeviceCommand',
    targetId: existing._id,
    tenantId: existing.tenantId || null,
    newState: { commandId: existing.commandId, commandType: opType },
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });

  // Atomic retry claim to prevent duplicate concurrent retries
  const cmd = await BiometricDeviceCommand.findOneAndUpdate(
    { _id: commandId, status: 'FAILED' },
    { $set: { status: 'PENDING', error: '' }, $inc: { retryCount: 1 } },
    { returnDocument: 'after' }
  );
  if (!cmd) {
    const err = new Error('Command is no longer in FAILED state or is already being retried.');
    err.statusCode = 409;
    throw err;
  }

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_DEVICE_COMMAND_RETRIED',
    targetEntity: 'BiometricDeviceCommand',
    targetId: cmd._id,
    newState: { commandId: cmd.commandId, commandType: opType, status: 'PENDING', retryCount: cmd.retryCount },
    req,
  });

  return {
    _id: cmd._id,
    commandId: cmd.commandId,
    commandType: opType,
    status: cmd.status,
    retryCount: cmd.retryCount,
  };
}

async function enableFleetDevice(deviceId, reason, actor, req = null) {
  const device = await BiometricDevice.findById(deviceId);
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  const prevStatus = device.status;
  device.isActive = true;
  device.status = 'OFFLINE';
  device.errorMessage = '';
  await device.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_DEVICE_ENABLED',
    targetEntity: 'BiometricDevice',
    targetId: device._id,
    tenantId: device.tenantId,
    previousState: { status: prevStatus, isActive: false },
    newState: { status: 'OFFLINE', isActive: true },
    reason: String(reason || 'Re-enabled from Platform Device Management').trim(),
    req,
  });

  return device;
}

async function disableFleetDevice(deviceId, reason, actor, req = null) {
  const device = await BiometricDevice.findById(deviceId);
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  const prevStatus = device.status;
  device.isActive = false;
  device.status = 'DISABLED';
  device.errorMessage = reason || 'Disabled by platform technical support';
  await device.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_DEVICE_DISABLED',
    targetEntity: 'BiometricDevice',
    targetId: device._id,
    tenantId: device.tenantId,
    previousState: { status: prevStatus, isActive: true },
    newState: { status: 'DISABLED', isActive: false },
    reason,
    req,
  });

  return device;
}

async function revokeFleetBridge(bridgeId, reason, actor, req = null) {
  const bridge = await BridgeRegistration.findById(bridgeId);
  if (!bridge) {
    const err = new Error('Bridge registration not found.');
    err.statusCode = 404;
    throw err;
  }
  const prevStatus = bridge.status;
  bridge.status = 'REVOKED';
  bridge.revokedAt = new Date();
  bridge.revokedBy = actor._id;
  await bridge.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_BRIDGE_REVOKED',
    targetEntity: 'BridgeRegistration',
    targetId: bridge._id,
    tenantId: bridge.tenantId,
    previousState: { status: prevStatus },
    newState: { status: 'REVOKED' },
    reason,
    req,
  });

  return bridge;
}

async function listPlatformUsers() {
  const users = await User.find({ role: { $in: PLATFORM_ROLES } })
    .select('-password -activationTokenHash -passwordResetTokenHash -mfa.secretEncrypted -mfa.recoveryCodeHashes -mfa.pendingSecretEncrypted -mfa.pendingRecoveryCodeHashes')
    .sort({ createdAt: -1 })
    .lean();
  const now = Date.now();
  return users.map((u) => ({
    ...u,
    mfaEnabled: Boolean(u.mfa?.enabled),
    mfaEnrolledAt: u.mfa?.enrolledAt || null,
    isLocked: Boolean(u.lockUntil && new Date(u.lockUntil).getTime() > now),
  }));
}

async function createPlatformUser({ name, email, phone, password, role, sendInvite = false, reason = '' }, actor, req = null) {
  if (!PLATFORM_ROLES.includes(role)) {
    const err = new Error(`Invalid platform role: ${role}`);
    err.statusCode = 400;
    throw err;
  }
  if (role === 'PLATFORM_OWNER' && String(actor?.role || '').toUpperCase() !== 'PLATFORM_OWNER') {
    const err = new Error('Forbidden: only a Platform Owner can create another Platform Owner.');
    err.statusCode = 403;
    throw err;
  }
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!cleanEmail || !isValidEmailAddress(cleanEmail)) {
    const err = new Error('Valid email address is required.');
    err.statusCode = 400;
    throw err;
  }
  const existing = await User.findOne({ email: cleanEmail }).lean();
  if (existing) {
    const err = new Error('Email is already registered.');
    err.statusCode = 409;
    throw err;
  }

  let user;
  if (sendInvite || !password) {
    const { generateSecureToken, hashToken, getFrontendBaseUrl } = require('../utils/tokenUtils');
    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    user = await User.create({
      name: String(name || '').trim(),
      email: cleanEmail,
      phone: phone || '9000000000',
      role,
      status: 'PENDING_ACTIVATION',
      activationTokenHash: tokenHash,
      activationTokenExpiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
      activationSentAt: new Date(),
    });
    const { isEmailConfigured, sendStaffInvitation } = require('../utils/emailService');
    if (isEmailConfigured() && typeof sendStaffInvitation === 'function') {
      sendStaffInvitation({
        to: cleanEmail,
        staffName: user.name,
        role: user.role,
        branchName: 'GymOS Platform',
        activationUrl: `${getFrontendBaseUrl()}/activate-account/${rawToken}`,
        expiresInHours: 72,
      }).catch(() => {});
    }
  } else {
    const { assertPasswordMatchesPolicy } = require('../utils/passwordPolicy');
    await assertPasswordMatchesPolicy(password);
    user = await User.create({
      name: String(name || '').trim(),
      email: cleanEmail,
      phone: phone || '9000000000',
      password,
      role,
      status: 'ACTIVE',
    });
  }

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_USER_CREATED',
    targetEntity: 'User',
    targetId: user._id,
    newState: { role: user.role, email: user.email, status: user.status },
    reason: String(reason || 'Created platform staff user').trim(),
    req,
  });

  const plain = user.toObject();
  delete plain.password;
  delete plain.activationTokenHash;
  return { ...plain, mfaEnabled: Boolean(plain.mfa?.enabled) };
}

async function updatePlatformUser(userId, { name, phone, role, status, revokeSession, unlockAccount, reason = '' }, actor, req = null) {
  const user = await User.findById(userId);
  if (!user || !isPlatformRole(user.role)) {
    const err = new Error('Platform user not found.');
    err.statusCode = 404;
    throw err;
  }

  const actorRole = String(actor?.role || '').toUpperCase();
  const isSelf = String(user._id) === String(actor?._id);

  // Prevent privilege escalation: only PLATFORM_OWNER can modify a PLATFORM_OWNER or assign PLATFORM_OWNER
  if ((user.role === 'PLATFORM_OWNER' || role === 'PLATFORM_OWNER') && actorRole !== 'PLATFORM_OWNER') {
    const err = new Error('Forbidden: only a Platform Owner can assign or modify Platform Owner accounts.');
    err.statusCode = 403;
    throw err;
  }

  // Prevent accidental self-lockout
  if (isSelf && status && ['SUSPENDED', 'INACTIVE'].includes(status)) {
    const err = new Error('You cannot suspend or deactivate your own account.');
    err.statusCode = 400;
    throw err;
  }
  if (isSelf && role && role !== user.role && user.role === 'PLATFORM_OWNER') {
    const err = new Error('You cannot demote your own Platform Owner role.');
    err.statusCode = 400;
    throw err;
  }

  const isRoleOrStatusChange = Boolean((role && role !== user.role) || (status && status !== user.status));
  if (isRoleOrStatusChange && !String(reason || '').trim()) {
    const err = new Error('An administrative reason is required for role or status changes.');
    err.statusCode = 400;
    throw err;
  }

  // Protect the last active PLATFORM_OWNER
  const removingOwnerPrivileges =
    user.role === 'PLATFORM_OWNER' &&
    ((role && role !== 'PLATFORM_OWNER') || (status && status !== 'ACTIVE'));
  if (removingOwnerPrivileges) {
    const activeOwners = await User.countDocuments({
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
      isDeleted: { $ne: true },
    });
    if (activeOwners <= 1) {
      const err = new Error('Cannot demote, suspend, or deactivate the last active Platform Owner.');
      err.statusCode = 400;
      throw err;
    }
  }

  const prev = { name: user.name, phone: user.phone, role: user.role, status: user.status };
  if (name !== undefined && String(name).trim()) user.name = String(name).trim();
  if (phone !== undefined) user.phone = String(phone).trim();
  const roleChanged = Boolean(role && PLATFORM_ROLES.includes(role) && role !== user.role);
  if (roleChanged) user.role = role;
  if (status && ['ACTIVE', 'SUSPENDED', 'INACTIVE'].includes(status)) user.status = status;
  if (unlockAccount) {
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
  }

  const shouldRevoke = Boolean(revokeSession || roleChanged || status === 'SUSPENDED' || status === 'INACTIVE');
  if (shouldRevoke) {
    user.tokenVersion = (user.tokenVersion || 0) + 1;
  }
  await user.save();

  if (shouldRevoke) {
    const UserSession = require('../models/UserSession');
    await UserSession.updateMany({ userId: user._id, isRevoked: false }, { $set: { isRevoked: true, revokedAt: new Date() } }).catch(() => {});
    const { invalidateAuthUserCache } = require('../middleware/authMiddleware');
    invalidateAuthUserCache(user._id);
    const { publishInvalidation } = require('./platformConfigCache');
    await publishInvalidation({ type: 'USER_AUTH', userId: String(user._id), minTokenVersion: user.tokenVersion }).catch(() => {});
  }

  if (roleChanged) {
    const { recordSecurityActivity } = require('../utils/sessionTracking');
    recordSecurityActivity({
      userId: user._id,
      eventType: 'ROLE_CHANGED',
      severity: 'HIGH',
      category: 'RBAC',
      summary: `Platform role changed from ${prev.role} to ${user.role}`,
      req,
    }).catch(() => {});
  }

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: roleChanged ? 'PLATFORM_USER_ROLE_CHANGED' : 'PLATFORM_USER_UPDATED',
    targetEntity: 'User',
    targetId: user._id,
    previousState: prev,
    newState: { name: user.name, phone: user.phone, role: user.role, status: user.status, sessionRevoked: shouldRevoke },
    reason: String(reason || '').trim(),
    req,
  });

  const plain = user.toObject();
  delete plain.password;
  return { ...plain, mfaEnabled: Boolean(plain.mfa?.enabled) };
}

async function listUserSessions(targetUserId) {
  if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
    const err = new Error('Invalid user ID.');
    err.statusCode = 400;
    throw err;
  }
  const UserSession = require('../models/UserSession');
  const [user, sessions] = await Promise.all([
    User.findById(targetUserId).select('name email role status tokenVersion lastLoginAt lastActivityAt lockUntil mfa.enabled mfa.enrolledAt').lean(),
    UserSession.find({ userId: targetUserId }).sort({ createdAt: -1 }).limit(25).lean(),
  ]);
  if (!user) {
    const err = new Error('User not found.');
    err.statusCode = 404;
    throw err;
  }
  return {
    user: { ...user, mfaEnabled: Boolean(user.mfa?.enabled) },
    sessions,
    revocationMode: 'ALL_SESSIONS_TOKEN_VERSION',
  };
}

async function revokeUserSessions(targetUserId, { reason = '' } = {}, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
    const err = new Error('Invalid user ID.');
    err.statusCode = 400;
    throw err;
  }
  if (!String(reason || '').trim()) {
    const err = new Error('A reason is required to revoke user sessions.');
    err.statusCode = 400;
    throw err;
  }
  const user = await User.findById(targetUserId);
  if (!user) {
    const err = new Error('User not found.');
    err.statusCode = 404;
    throw err;
  }
  if (user.role === 'PLATFORM_OWNER' && String(actor?.role || '').toUpperCase() !== 'PLATFORM_OWNER') {
    const err = new Error('Forbidden: only a Platform Owner can revoke Platform Owner sessions.');
    err.statusCode = 403;
    throw err;
  }

  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();

  const UserSession = require('../models/UserSession');
  const sessionRes = await UserSession.updateMany(
    { userId: user._id, isRevoked: false },
    { $set: { isRevoked: true, revokedAt: new Date() } }
  );

  const { invalidateAuthUserCache } = require('../middleware/authMiddleware');
  invalidateAuthUserCache(user._id);
  const { publishInvalidation } = require('./platformConfigCache');
  await publishInvalidation({ type: 'USER_AUTH', userId: String(user._id), minTokenVersion: user.tokenVersion }).catch(() => {});

  const { recordSecurityActivity } = require('../utils/sessionTracking');
  recordSecurityActivity({
    userId: user._id,
    tenantId: user.tenantId || null,
    eventType: 'SESSION_REVOKED',
    severity: 'HIGH',
    category: 'SESSION',
    summary: `All sessions revoked by ${actor?.name || actor?.role || 'Platform Admin'}`,
    req,
  }).catch(() => {});

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'USER_SESSIONS_REVOKED',
    targetEntity: 'User',
    targetId: user._id,
    tenantId: user.tenantId || null,
    newState: { tokenVersion: user.tokenVersion, revokedSessionRecords: sessionRes.modifiedCount || 0 },
    reason: String(reason).trim(),
    req,
  });

  return {
    userId: user._id,
    tokenVersion: user.tokenVersion,
    revokedSessionRecords: sessionRes.modifiedCount || 0,
  };
}

async function resetUserMfa(targetUserId, { reason = '', currentPassword = '' } = {}, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
    const err = new Error('Invalid user ID.');
    err.statusCode = 400;
    throw err;
  }
  if (!String(reason || '').trim()) {
    const err = new Error('A reason is required to reset MFA.');
    err.statusCode = 400;
    throw err;
  }
  if (!currentPassword) {
    const err = new Error('Current administrator password is required to reset MFA.');
    err.statusCode = 403;
    throw err;
  }
  const actorDoc = await User.findById(actor._id).select('+password');
  if (!actorDoc || !(await actorDoc.matchPassword(String(currentPassword)))) {
    const err = new Error('Administrator reauthentication failed: invalid password.');
    err.statusCode = 403;
    throw err;
  }

  const target = await User.findById(targetUserId);
  if (!target) {
    const err = new Error('Target user not found.');
    err.statusCode = 404;
    throw err;
  }
  if (target.role === 'PLATFORM_OWNER' && String(actor?.role || '').toUpperCase() !== 'PLATFORM_OWNER') {
    const err = new Error('Forbidden: only a Platform Owner can reset Platform Owner MFA.');
    err.statusCode = 403;
    throw err;
  }

  target.mfa = {
    enabled: false,
    secretEncrypted: '',
    recoveryCodeHashes: [],
    enrolledAt: null,
    pendingSecretEncrypted: '',
    pendingRecoveryCodeHashes: [],
    pendingExpiresAt: null,
  };
  target.tokenVersion = (target.tokenVersion || 0) + 1;
  await target.save();

  const UserSession = require('../models/UserSession');
  await UserSession.updateMany({ userId: target._id, isRevoked: false }, { $set: { isRevoked: true, revokedAt: new Date() } }).catch(() => {});
  const { invalidateAuthUserCache } = require('../middleware/authMiddleware');
  invalidateAuthUserCache(target._id);
  const { publishInvalidation } = require('./platformConfigCache');
  await publishInvalidation({ type: 'USER_AUTH', userId: String(target._id), minTokenVersion: target.tokenVersion }).catch(() => {});

  const { recordSecurityActivity } = require('../utils/sessionTracking');
  recordSecurityActivity({
    userId: target._id,
    tenantId: target.tenantId || null,
    eventType: 'MFA_RESET_BY_ADMIN',
    severity: 'HIGH',
    category: 'MFA',
    summary: `MFA reset by ${actor?.name || actor?.role || 'Platform Admin'}`,
    req,
  }).catch(() => {});

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'USER_MFA_RESET',
    targetEntity: 'User',
    targetId: target._id,
    tenantId: target.tenantId || null,
    newState: { mfaEnabled: false, tokenVersion: target.tokenVersion },
    reason: String(reason).trim(),
    req,
  });

  return { userId: target._id, mfaEnabled: false, tokenVersion: target.tokenVersion };
}

async function getOnboardingOverview({ environment = 'LIVE' } = {}) {
  const PendingGymRegistration = require('../models/PendingGymRegistration');
  const envMode = ['LIVE', 'SANDBOX', 'ALL'].includes(String(environment || 'LIVE').toUpperCase())
    ? String(environment || 'LIVE').toUpperCase()
    : 'LIVE';
  const envFilter =
    envMode === 'LIVE'
      ? { isTestTenant: { $ne: true }, status: { $ne: 'ARCHIVED' } }
      : envMode === 'SANDBOX'
      ? { isTestTenant: true, status: { $ne: 'ARCHIVED' } }
      : { status: { $ne: 'ARCHIVED' } };
  const pendingFilter =
    envMode === 'LIVE'
      ? { isTestTenant: { $ne: true } }
      : envMode === 'SANDBOX'
      ? { isTestTenant: true }
      : {};

  const [tenants, pendingRegs] = await Promise.all([
    Tenant.find(envFilter).sort({ createdAt: -1 }).limit(150).lean(),
    PendingGymRegistration.find(pendingFilter)
      .select('-owner.passwordHash')
      .populate('planId', 'name code')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
  ]);

  const tenantIds = tenants.map((t) => t._id);
  const [branchesAgg, plansAgg, empAgg, devAgg, subsAgg, owners] = await Promise.all([
    Branch.aggregate([{ $match: { tenantId: { $in: tenantIds } } }, { $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    MembershipPlan.aggregate([{ $match: { tenantId: { $in: tenantIds } } }, { $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    Employee.aggregate([{ $match: { tenantId: { $in: tenantIds }, isDeleted: { $ne: true } } }, { $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    BiometricDevice.aggregate([{ $match: { tenantId: { $in: tenantIds } } }, { $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    SaasSubscription.find({ tenantId: { $in: tenantIds }, status: { $in: ['TRIALING', 'ACTIVE'] } }).select('tenantId status').lean(),
    User.find({ tenantId: { $in: tenantIds }, role: { $in: ['ADMIN', 'GYM_OWNER'] } })
      .select('tenantId email name status activationTokenExpires')
      .lean(),
  ]);

  const bSet = new Set(branchesAgg.map((x) => String(x._id)));
  const pSet = new Set(plansAgg.map((x) => String(x._id)));
  const eSet = new Set(empAgg.map((x) => String(x._id)));
  const dSet = new Set(devAgg.map((x) => String(x._id)));
  const sSet = new Set(subsAgg.map((x) => String(x.tenantId)));
  const ownerMap = new Map(owners.map((o) => [String(o.tenantId), o]));

  const summary = { pending: 0, inProgress: 0, blocked: 0, completed: 0 };
  const tenantProgress = tenants.map((t) => {
    const id = String(t._id);
    const owner = ownerMap.get(id) || null;
    const checks = {
      registrationCompleted: true,
      ownerActivated: owner ? owner.status === 'ACTIVE' : false,
      businessDetailsCompleted: Boolean(t.name && t.contactEmail),
      firstBranchCreated: bSet.has(id),
      membershipPlansConfigured: pSet.has(id),
      employeesAdded: eSet.has(id),
      biometricSetupCompleted: dSet.has(id),
      subscriptionActivated: sSet.has(id),
    };
    const pendingRequirements = [];
    if (!checks.ownerActivated) pendingRequirements.push('Owner Activation');
    if (!checks.firstBranchCreated) pendingRequirements.push('Initial Branch');
    if (!checks.subscriptionActivated) pendingRequirements.push('Subscription');
    if (!checks.membershipPlansConfigured) pendingRequirements.push('Membership Plans');

    const done = Object.values(checks).filter(Boolean).length;
    const completionPercent = Math.round((done / Object.keys(checks).length) * 100);
    let onboardingStatus = 'IN_PROGRESS';
    if (t.onboarding?.isCompleted) {
      onboardingStatus = 'COMPLETED';
      summary.completed += 1;
    } else if (!owner) {
      onboardingStatus = 'BLOCKED';
      summary.blocked += 1;
    } else if (!checks.ownerActivated) {
      onboardingStatus = 'PENDING';
      summary.pending += 1;
    } else {
      summary.inProgress += 1;
    }

    return {
      tenantId: t._id,
      name: t.name,
      slug: t.slug,
      status: t.status,
      environment: t.isTestTenant ? 'SANDBOX' : 'LIVE',
      isTestTenant: Boolean(t.isTestTenant),
      registrationSource: t.isTestTenant ? 'Sandbox' : 'Gym Workspace',
      ownerName: owner?.name || '',
      ownerStatus: owner?.status || 'MISSING',
      ownerEmail: owner?.email || t.contactEmail || '',
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      checks,
      pendingRequirements,
      onboardingStatus,
      completionPercent,
      canComplete: Boolean(checks.ownerActivated && checks.firstBranchCreated && !t.onboarding?.isCompleted),
      stuck: onboardingStatus === 'BLOCKED' || (completionPercent < 70 && onboardingStatus !== 'COMPLETED'),
    };
  });

  const enrichedPendingRegs = pendingRegs.map((reg) => ({
    ...reg,
    provisioningStatus: reg.status,
    failureReason: reg.payment?.failureReason || '',
    lastAttemptAt: reg.updatedAt || reg.createdAt,
  }));

  return {
    environment: envMode,
    summary,
    tenants: tenantProgress,
    pendingRegistrations: enrichedPendingRegs,
  };
}

async function retryOnboardingProvisioning(registrationId, actor, req = null) {
  const PendingGymRegistration = require('../models/PendingGymRegistration');
  const publicGymRegistrationService = require('./publicGymRegistrationService');
  const entitlementService = require('./saasUsageEntitlementService');

  const reg = await PendingGymRegistration.findById(registrationId).select('+owner.passwordHash');
  if (!reg) {
    const err = new Error('Onboarding registration record not found.');
    err.statusCode = 404;
    throw err;
  }
  if (reg.payment?.status !== 'CAPTURED') {
    const err = new Error('Cannot retry provisioning without a verified CAPTURED payment.');
    err.statusCode = 400;
    throw err;
  }
  if (reg.status === 'COMPLETED' && reg.activatedTenantId) {
    return {
      alreadyCompleted: true,
      reconciledExisting: true,
      tenantId: reg.activatedTenantId,
      tenant: { _id: reg.activatedTenantId },
    };
  }

  const provisioned = await publicGymRegistrationService.finalizePendingRegistration({
    pendingReg: reg,
    paymentId: reg.payment?.paymentId || '',
    signature: reg.payment?.signature || '',
    source: 'PLATFORM_ADMIN_RETRY',
  });
  const targetTenantId = provisioned?.tenant?._id || reg.activatedTenantId || null;
  if (targetTenantId) {
    entitlementService.invalidateEntitlementCache(targetTenantId);
  }
  try {
    const redisManager = require('../config/redis');
    await redisManager.delPattern?.('platform:dashboard:*');
  } catch {
    // Cache invalidation best-effort
  }

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'ONBOARDING_PROVISIONING_RETRIED',
    targetEntity: 'PendingGymRegistration',
    targetId: reg._id,
    tenantId: targetTenantId,
    newState: {
      status: 'COMPLETED',
      registrationRef: reg.registrationRef,
      reconciledExisting: Boolean(provisioned?.reconciledExisting),
    },
    reason: provisioned?.reconciledExisting
      ? 'Reconciled pending registration with existing gym workspace'
      : 'Manual provisioning retry from Platform Onboarding Console',
    req,
  });

  return {
    ...provisioned,
    tenantId: targetTenantId,
  };
}

function getAnnouncementChannelAvailability() {
  return {
    IN_APP: { enabled: true, reason: 'Active across platform & tenant portals' },
    EMAIL: {
      enabled: Boolean(process.env.SMTP_HOST || process.env.EMAIL_HOST || process.env.MAIL_HOST),
      reason:
        process.env.SMTP_HOST || process.env.EMAIL_HOST || process.env.MAIL_HOST
          ? 'SMTP provider configured'
          : 'SMTP provider credentials not configured',
    },
    WHATSAPP: {
      enabled: Boolean(process.env.WHATSAPP_API_TOKEN || process.env.WHATSAPP_TOKEN),
      reason:
        process.env.WHATSAPP_API_TOKEN || process.env.WHATSAPP_TOKEN
          ? 'WhatsApp Business API configured'
          : 'WhatsApp provider credentials not configured',
    },
  };
}

async function resolveAnnouncementRecipientCount({ targetScope = 'ALL_ACTIVE', targetIds = [], targetAudience = 'BRANCH_ADMINS' }) {
  const validIds = (Array.isArray(targetIds) ? targetIds : []).filter((id) => mongoose.Types.ObjectId.isValid(id));
  if (targetScope === 'PLATFORM_ADMINS' || targetAudience === 'PLATFORM_ADMINS') {
    return User.countDocuments({ role: { $in: PLATFORM_ROLES }, status: 'ACTIVE' });
  }
  if (targetScope === 'SPECIFIC_BRANCHES') {
    if (validIds.length === 0) return 0;
    return Branch.countDocuments({ _id: { $in: validIds }, isActive: true });
  }
  let tenantFilter = { status: 'ACTIVE' };
  if (targetScope === 'SPECIFIC_TENANTS') {
    if (validIds.length === 0) return 0;
    tenantFilter = { _id: { $in: validIds } };
  } else if (targetScope === 'SPECIFIC_PLANS') {
    if (validIds.length === 0) return 0;
    const tIds = await SaasSubscription.find({
      planId: { $in: validIds },
      status: { $in: ['TRIALING', 'ACTIVE'] },
    }).distinct('tenantId');
    tenantFilter = { _id: { $in: tIds } };
  }
  return Tenant.countDocuments(tenantFilter);
}

async function processDueAnnouncements() {
  const now = new Date();
  const dueScheduled = await PlatformAnnouncement.find({
    status: 'SCHEDULED',
    scheduledAt: { $lte: now },
  }).lean();

  for (const item of dueScheduled) {
    const count = await resolveAnnouncementRecipientCount(item);
    await PlatformAnnouncement.updateOne(
      { _id: item._id, status: 'SCHEDULED' },
      {
        $set: {
          status: 'PUBLISHED',
          publishedAt: now,
          recipientCount: count,
          deliveredCount: count,
        },
      }
    );
  }

  await PlatformAnnouncement.updateMany(
    {
      status: { $in: ['PUBLISHED', 'SENT'] },
      expiresAt: { $ne: null, $lte: now },
    },
    { $set: { status: 'EXPIRED' } }
  );
}

async function sendPlatformAnnouncement(payload = {}, actor, req = null) {
  const {
    title,
    summary = '',
    message,
    category = 'ANNOUNCEMENT',
    priority = 'NORMAL',
    targetScope = 'ALL_ACTIVE',
    targetAudience = 'BRANCH_ADMINS',
    targetIds = [],
    channels = ['IN_APP'],
    action = 'PUBLISH',
    scheduledAt = null,
    expiresAt = null,
    idempotencyKey = '',
  } = payload;

  if (!String(title || '').trim() || !String(message || '').trim()) {
    const err = new Error('Announcement title and message are required.');
    err.statusCode = 400;
    throw err;
  }

  const validTargetIds = (Array.isArray(targetIds) ? targetIds : []).filter((id) => mongoose.Types.ObjectId.isValid(id));
  if (
    ['SPECIFIC_TENANTS', 'SPECIFIC_PLANS', 'SPECIFIC_BRANCHES'].includes(targetScope) &&
    validTargetIds.length === 0
  ) {
    const err = new Error('Please select at least one target tenant, plan, or branch.');
    err.statusCode = 400;
    throw err;
  }

  const now = new Date();
  let parsedSchedule = scheduledAt ? new Date(scheduledAt) : null;
  let parsedExpiry = expiresAt ? new Date(expiresAt) : null;
  if (parsedSchedule && Number.isNaN(parsedSchedule.getTime())) parsedSchedule = null;
  if (parsedExpiry && Number.isNaN(parsedExpiry.getTime())) parsedExpiry = null;

  if (action === 'SCHEDULE') {
    if (!parsedSchedule || parsedSchedule <= now) {
      const err = new Error('Scheduled publication time must be in the future.');
      err.statusCode = 400;
      throw err;
    }
  }
  const effectivePubTime = action === 'SCHEDULE' && parsedSchedule ? parsedSchedule : now;
  if (parsedExpiry && parsedExpiry <= effectivePubTime) {
    const err = new Error('Expiry date must be later than the publication time.');
    err.statusCode = 400;
    throw err;
  }

  const channelAvail = getAnnouncementChannelAvailability();
  const { getCachedPlatformSettings } = require('./platformConfigCache');
  const platSettings = await getCachedPlatformSettings().catch(() => null);
  const nd = platSettings?.notificationDefaults || {};
  const isCriticalAnnouncement = String(priority || '').toUpperCase() === 'CRITICAL';
  const safeChannels = (Array.isArray(channels) ? channels : ['IN_APP']).filter((ch) => {
    if (!channelAvail[ch]?.enabled) return false;
    if (isCriticalAnnouncement) return true;
    if (ch === 'EMAIL' && nd.emailEnabled === false) return false;
    if (ch === 'WHATSAPP' && nd.whatsappEnabled === false) return false;
    if (ch === 'IN_APP' && nd.inAppEnabled === false) return false;
    return true;
  });
  if (safeChannels.length === 0) safeChannels.push('IN_APP');

  const recipientCount = await resolveAnnouncementRecipientCount({
    targetScope,
    targetIds: validTargetIds,
    targetAudience,
  });

  const status =
    action === 'DRAFT' ? 'DRAFT' : action === 'SCHEDULE' ? 'SCHEDULED' : 'PUBLISHED';
  const key = idempotencyKey || `ann-${crypto.randomBytes(6).toString('hex')}`;

  const doc = await PlatformAnnouncement.create({
    title: String(title).trim(),
    summary: String(summary || '').trim(),
    message: String(message).trim(),
    category,
    priority,
    targetScope,
    targetAudience,
    targetIds: validTargetIds,
    channels: safeChannels,
    recipientCount,
    deliveredCount: status === 'PUBLISHED' ? recipientCount : 0,
    failedCount: 0,
    status,
    scheduledAt: status === 'SCHEDULED' ? parsedSchedule : null,
    publishedAt: status === 'PUBLISHED' ? now : null,
    expiresAt: parsedExpiry,
    sentByUserId: actor._id,
    idempotencyKey: key,
  });

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: `PLATFORM_ANNOUNCEMENT_${status}`,
    targetEntity: 'PlatformAnnouncement',
    targetId: doc._id,
    newState: { targetScope, status, priority, recipientCount },
    reason: doc.title,
    req,
  });

  return doc;
}

async function listAnnouncements(query = {}) {
  await processDueAnnouncements();
  const {
    page = 1,
    limit = 20,
    search = '',
    status = 'ALL',
    category = 'ALL',
    priority = 'ALL',
    targetScope = 'ALL',
    sort = 'newest',
  } = query || {};

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const filter = {};
  if (status && status !== 'ALL') {
    if (status === 'PUBLISHED') filter.status = { $in: ['PUBLISHED', 'SENT'] };
    else filter.status = status;
  }
  if (category && category !== 'ALL') filter.category = category;
  if (priority && priority !== 'ALL') filter.priority = priority;
  if (targetScope && targetScope !== 'ALL') filter.targetScope = targetScope;
  if (search && String(search).trim()) {
    const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ title: rx }, { summary: rx }, { message: rx }];
  }

  let sortSpec = { createdAt: -1 };
  if (sort === 'oldest') sortSpec = { createdAt: 1 };
  else if (sort === 'priority') sortSpec = { priority: 1, createdAt: -1 };
  else if (sort === 'publishDate') sortSpec = { publishedAt: -1, scheduledAt: -1, createdAt: -1 };

  const [total, announcements, statusCountsAgg, tenants, plans, branches] = await Promise.all([
    PlatformAnnouncement.countDocuments(filter),
    PlatformAnnouncement.find(filter)
      .populate('sentByUserId', 'name role')
      .sort(sortSpec)
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    PlatformAnnouncement.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Tenant.find({}).select('name slug city status').sort({ name: 1 }).lean(),
    SaasPlan.find({}).select('name code status').sort({ sortOrder: 1 }).lean(),
    Branch.find({ isActive: true }).select('name city tenantId').sort({ name: 1 }).lean(),
  ]);

  const countMap = new Map(statusCountsAgg.map((s) => [s._id, s.count]));
  const publishedCount = (countMap.get('PUBLISHED') || 0) + (countMap.get('SENT') || 0);
  const scheduledCount = countMap.get('SCHEDULED') || 0;
  const draftsCount = countMap.get('DRAFT') || 0;
  const expiredOrArchivedCount = (countMap.get('EXPIRED') || 0) + (countMap.get('ARCHIVED') || 0);
  const totalAll = statusCountsAgg.reduce((s, r) => s + r.count, 0);

  return {
    announcements,
    summary: {
      total: totalAll,
      published: publishedCount,
      scheduled: scheduledCount,
      drafts: draftsCount,
      expiredOrArchived: expiredOrArchivedCount,
    },
    channelAvailability: getAnnouncementChannelAvailability(),
    filterOptions: { tenants, plans, branches },
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function updateAnnouncement(id, payload = {}, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid announcement ID.');
    err.statusCode = 400;
    throw err;
  }
  const doc = await PlatformAnnouncement.findById(id);
  if (!doc) {
    const err = new Error('Announcement not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!['DRAFT', 'SCHEDULED'].includes(doc.status)) {
    const err = new Error('Only DRAFT or SCHEDULED announcements can be edited directly.');
    err.statusCode = 409;
    throw err;
  }

  if (payload.title !== undefined) doc.title = String(payload.title || '').trim();
  if (payload.summary !== undefined) doc.summary = String(payload.summary || '').trim();
  if (payload.message !== undefined) doc.message = String(payload.message || '').trim();
  if (payload.category !== undefined) doc.category = payload.category;
  if (payload.priority !== undefined) doc.priority = payload.priority;
  if (payload.targetScope !== undefined) doc.targetScope = payload.targetScope;
  if (payload.targetAudience !== undefined) doc.targetAudience = payload.targetAudience;
  if (payload.targetIds !== undefined) {
    doc.targetIds = (Array.isArray(payload.targetIds) ? payload.targetIds : []).filter((x) =>
      mongoose.Types.ObjectId.isValid(x)
    );
  }
  if (payload.scheduledAt !== undefined) {
    doc.scheduledAt = payload.scheduledAt ? new Date(payload.scheduledAt) : null;
  }
  if (payload.expiresAt !== undefined) {
    doc.expiresAt = payload.expiresAt ? new Date(payload.expiresAt) : null;
  }

  doc.recipientCount = await resolveAnnouncementRecipientCount(doc);
  doc.updatedByUserId = actor._id;
  doc.editHistory.push({
    editedByUserId: actor._id,
    editedAt: new Date(),
    note: String(payload.editNote || 'Updated announcement').trim(),
  });
  await doc.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_ANNOUNCEMENT_UPDATED',
    targetEntity: 'PlatformAnnouncement',
    targetId: doc._id,
    reason: doc.title,
    req,
  });

  return doc;
}

async function publishAnnouncement(id, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid announcement ID.');
    err.statusCode = 400;
    throw err;
  }
  const doc = await PlatformAnnouncement.findById(id);
  if (!doc) {
    const err = new Error('Announcement not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!['DRAFT', 'SCHEDULED'].includes(doc.status)) {
    const err = new Error('Announcement is already published or archived.');
    err.statusCode = 409;
    throw err;
  }

  const count = await resolveAnnouncementRecipientCount(doc);
  doc.status = 'PUBLISHED';
  doc.publishedAt = new Date();
  doc.recipientCount = count;
  doc.deliveredCount = count;
  doc.updatedByUserId = actor._id;
  await doc.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_ANNOUNCEMENT_PUBLISHED',
    targetEntity: 'PlatformAnnouncement',
    targetId: doc._id,
    newState: { recipientCount: count },
    reason: doc.title,
    req,
  });

  return doc;
}

async function cancelScheduledAnnouncement(id, actor, req = null) {
  const doc = await PlatformAnnouncement.findById(id);
  if (!doc || doc.status !== 'SCHEDULED') {
    const err = new Error('Only SCHEDULED announcements can be cancelled.');
    err.statusCode = 409;
    throw err;
  }
  doc.status = 'DRAFT';
  doc.cancelledAt = new Date();
  doc.scheduledAt = null;
  doc.updatedByUserId = actor._id;
  await doc.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_ANNOUNCEMENT_CANCELLED',
    targetEntity: 'PlatformAnnouncement',
    targetId: doc._id,
    reason: doc.title,
    req,
  });
  return doc;
}

async function duplicateAnnouncement(id, actor, req = null) {
  const source = await PlatformAnnouncement.findById(id).lean();
  if (!source) {
    const err = new Error('Announcement not found.');
    err.statusCode = 404;
    throw err;
  }
  const copy = await PlatformAnnouncement.create({
    title: `${source.title} (Copy)`.slice(0, 200),
    summary: source.summary || '',
    message: source.message,
    category: source.category,
    priority: source.priority || 'NORMAL',
    targetScope: source.targetScope,
    targetAudience: source.targetAudience || 'BRANCH_ADMINS',
    targetIds: source.targetIds || [],
    channels: source.channels || ['IN_APP'],
    recipientCount: source.recipientCount || 0,
    deliveredCount: 0,
    failedCount: 0,
    status: 'DRAFT',
    sentByUserId: actor._id,
    idempotencyKey: `ann-${crypto.randomBytes(6).toString('hex')}`,
  });

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_ANNOUNCEMENT_DUPLICATED',
    targetEntity: 'PlatformAnnouncement',
    targetId: copy._id,
    reason: copy.title,
    req,
  });
  return copy;
}

async function archiveAnnouncement(id, actor, req = null) {
  const doc = await PlatformAnnouncement.findById(id);
  if (!doc) {
    const err = new Error('Announcement not found.');
    err.statusCode = 404;
    throw err;
  }
  doc.status = 'ARCHIVED';
  doc.archivedAt = new Date();
  doc.updatedByUserId = actor._id;
  await doc.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_ANNOUNCEMENT_ARCHIVED',
    targetEntity: 'PlatformAnnouncement',
    targetId: doc._id,
    reason: doc.title,
    req,
  });
  return doc;
}

async function restoreAnnouncement(id, actor, req = null) {
  const doc = await PlatformAnnouncement.findById(id);
  if (!doc || doc.status !== 'ARCHIVED') {
    const err = new Error('Only ARCHIVED announcements can be restored.');
    err.statusCode = 409;
    throw err;
  }
  doc.status = doc.publishedAt ? 'PUBLISHED' : 'DRAFT';
  doc.archivedAt = null;
  doc.updatedByUserId = actor._id;
  await doc.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_ANNOUNCEMENT_RESTORED',
    targetEntity: 'PlatformAnnouncement',
    targetId: doc._id,
    reason: doc.title,
    req,
  });
  return doc;
}

async function deleteAnnouncement(id, actor, req = null) {
  const doc = await PlatformAnnouncement.findById(id);
  if (!doc) {
    const err = new Error('Announcement not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!['DRAFT', 'ARCHIVED'].includes(doc.status) || doc.deliveredCount > 0) {
    const err = new Error('Published announcements with delivery history cannot be deleted. Archive them instead.');
    err.statusCode = 409;
    throw err;
  }
  await PlatformAnnouncement.deleteOne({ _id: id });
  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_ANNOUNCEMENT_DELETED',
    targetEntity: 'PlatformAnnouncement',
    targetId: id,
    reason: doc.title,
    req,
  });
  return { deleted: true, id };
}

function sanitizeAuditPayload(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeAuditPayload);
  const sensitivePattern = /password|secret|token|hash|signature|template|key|cookie|auth/i;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (sensitivePattern.test(k)) {
      out[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !(v instanceof Date)) {
      out[k] = sanitizeAuditPayload(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function buildAuditFilter({ action = '', tenantId = '', actorUserId = '', search = '', from = '', to = '' } = {}) {
  const filter = {};
  if (action && action !== 'ALL') filter.action = action;
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) filter.tenantId = tenantId;
  if (actorUserId && mongoose.Types.ObjectId.isValid(actorUserId)) filter.actorUserId = actorUserId;
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = new Date(from);
    if (to) filter.createdAt.$lte = new Date(to);
  }
  if (search && String(search).trim()) {
    const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ action: rx }, { targetEntity: rx }, { targetId: rx }, { reason: rx }, { actorRole: rx }];
  }
  return filter;
}

async function listAuditLogs({ page = 1, limit = 30, action = '', tenantId = '', actorUserId = '', search = '', from = '', to = '' } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 30));
  const filter = buildAuditFilter({ action, tenantId, actorUserId, search, from, to });

  const [total, rawItems] = await Promise.all([
    PlatformAuditLog.countDocuments(filter),
    PlatformAuditLog.find(filter)
      .populate('actorUserId', 'name email role')
      .populate('tenantId', 'name slug')
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  const items = rawItems.map((it) => ({
    ...it,
    previousState: sanitizeAuditPayload(it.previousState),
    newState: sanitizeAuditPayload(it.newState),
  }));

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function exportAuditLogsCsv(query = {}) {
  const filter = buildAuditFilter(query);
  const rows = await PlatformAuditLog.find(filter)
    .populate('actorUserId', 'name email role')
    .populate('tenantId', 'name slug')
    .sort({ createdAt: -1 })
    .limit(5000)
    .lean();

  const header = ['Timestamp', 'Action', 'Actor', 'Actor Role', 'Target Entity', 'Target ID', 'Tenant', 'Reason', 'IP Address'];
  const lines = [header.join(',')];
  for (const r of rows) {
    const cols = [
      r.createdAt ? new Date(r.createdAt).toISOString() : '',
      r.action || '',
      r.actorUserId?.email || r.actorUserId?.name || 'System',
      r.actorRole || '',
      r.targetEntity || '',
      r.targetId || '',
      r.tenantId?.name || '',
      r.reason || '',
      r.ipAddress || '',
    ].map((v) => `"${neutralizeCsvFormula(String(v)).replace(/"/g, '""')}"`);
    lines.push(cols.join(','));
  }
  return lines.join('\n');
}

function buildSecurityActivityFilter({ eventType = '', severity = '', category = '', userId = '', tenantId = '', search = '', from = '', to = '' } = {}) {
  const filter = {};
  if (eventType && eventType !== 'ALL') filter.eventType = eventType;
  if (severity && severity !== 'ALL') filter.severity = severity;
  if (category && category !== 'ALL') filter.category = category;
  if (userId && mongoose.Types.ObjectId.isValid(userId)) filter.userId = userId;
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) filter.tenantId = tenantId;
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = new Date(from);
    if (to) filter.createdAt.$lte = new Date(to);
  }
  if (search && String(search).trim()) {
    const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ eventType: rx }, { summary: rx }, { ipAddress: rx }, { deviceLabel: rx }];
  }
  return filter;
}

async function listSecurityActivity({ page = 1, limit = 30, eventType = '', severity = '', category = '', userId = '', tenantId = '', search = '', from = '', to = '' } = {}) {
  const SecurityActivity = require('../models/SecurityActivity');
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 30));
  const filter = buildSecurityActivityFilter({ eventType, severity, category, userId, tenantId, search, from, to });

  const [total, items] = await Promise.all([
    SecurityActivity.countDocuments(filter),
    SecurityActivity.find(filter)
      .populate('userId', 'name email role')
      .populate('tenantId', 'name slug')
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function exportSecurityActivityCsv(query = {}) {
  const SecurityActivity = require('../models/SecurityActivity');
  const filter = buildSecurityActivityFilter(query);
  const rows = await SecurityActivity.find(filter)
    .populate('userId', 'name email role')
    .populate('tenantId', 'name slug')
    .sort({ createdAt: -1 })
    .limit(5000)
    .lean();

  const header = ['Timestamp', 'Event Type', 'Severity', 'Category', 'Account', 'Role', 'Tenant', 'Summary', 'IP Address'];
  const lines = [header.join(',')];
  for (const r of rows) {
    const cols = [
      r.createdAt ? new Date(r.createdAt).toISOString() : '',
      r.eventType || '',
      r.severity || 'INFO',
      r.category || 'AUTH',
      r.userId?.email || r.userId?.name || '',
      r.userId?.role || '',
      r.tenantId?.name || '',
      r.summary || '',
      r.ipAddress || '',
    ].map((v) => `"${neutralizeCsvFormula(String(v)).replace(/"/g, '""')}"`);
    lines.push(cols.join(','));
  }
  return lines.join('\n');
}

async function getSystemHealth() {
  const monitoringService = require('./monitoringService');
  const backupService = require('./backupService');
  const schedulerHeartbeatService = require('./schedulerHeartbeatService');
  const maintenanceService = require('./maintenanceService');
  const redisManager = require('../config/redis');
  const { getQueueHealthMetrics } = require('../jobs/queueRegistry');
  const { getQueueRedisHealth } = require('../jobs/queueRedis');
  const { getAdapterStatus } = require('./socketService');
  const OutboxEvent = require('../models/OutboxEvent');

  const dbConnected = mongoose.connection.readyState === 1;
  let dbPingMs = null;
  let dbError = null;
  if (dbConnected) {
    try {
      const t0 = process.hrtime.bigint();
      await mongoose.connection.db.admin().ping();
      dbPingMs = Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100;
    } catch (err) {
      dbError = err?.message || 'MongoDB ping failed';
    }
  } else {
    dbError = 'Mongoose connection is not in CONNECTED state.';
  }

  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
  const [
    failedWebhooks,
    failedSaasPayments,
    pendingCommands,
    failedCommands,
    activeBridges,
    offlineBridges,
    totalDevices,
    onlineDevices,
    backupSummary,
    outboxPending,
    outboxDeadLetter,
    redisHealth,
    queueHealth,
    queueRedisHealth,
    schedulerList,
    maintenanceState,
  ] = await Promise.all([
    dbConnected ? SaasWebhookEvent.countDocuments({ status: 'FAILED' }) : 0,
    dbConnected ? SaasPayment.countDocuments({ status: 'FAILED', isTestTransaction: { $ne: true }, environment: { $ne: 'SANDBOX' } }) : 0,
    dbConnected ? BiometricDeviceCommand.countDocuments({ status: { $in: ['PENDING', 'SENT'] } }) : 0,
    dbConnected ? BiometricDeviceCommand.countDocuments({ status: 'FAILED' }) : 0,
    dbConnected ? BridgeRegistration.countDocuments({ status: 'ACTIVE' }) : 0,
    dbConnected ? BridgeRegistration.countDocuments({ status: 'ACTIVE', lastHeartbeatAt: { $lt: fiveMinAgo } }) : 0,
    dbConnected ? BiometricDevice.countDocuments({}) : 0,
    dbConnected ? BiometricDevice.countDocuments({ lastSeenAt: { $gte: fiveMinAgo } }) : 0,
    dbConnected ? backupService.getBackupStatusSummary().catch(() => null) : null,
    dbConnected ? OutboxEvent.countDocuments({ status: { $in: ['PENDING', 'PROCESSING'] } }) : 0,
    dbConnected ? OutboxEvent.countDocuments({ status: 'DEAD_LETTER' }) : 0,
    redisManager.getHealthSummary().catch(() => ({ status: 'UNAVAILABLE', enabled: false })),
    getQueueHealthMetrics().catch(() => ({ enabled: false, healthy: false, degradedReasons: ['QUEUE_PROBE_FAILED'], queues: {} })),
    getQueueRedisHealth().catch(() => ({ status: 'UNAVAILABLE', enabled: false })),
    schedulerHeartbeatService.getAllSchedulerHealth().catch(() => []),
    maintenanceService.getMaintenanceState().catch(() => ({ active: false, status: 'INACTIVE' })),
  ]);

  const monitoring = monitoringService.collectProductionHealthSnapshot();
  const schedulersMap = {};
  for (const s of schedulerList) {
    schedulersMap[s.schedulerKey] = s.status;
  }

  const degradedReasons = [];
  if (!dbConnected || dbError) degradedReasons.push('MONGODB_DISCONNECTED');
  if (redisHealth.enabled && redisHealth.status !== 'READY') degradedReasons.push(`REDIS_${redisHealth.status}`);
  if (queueHealth.enabled && !queueHealth.healthy) {
    degradedReasons.push(...(queueHealth.degradedReasons || ['QUEUE_DEGRADED']));
  }
  if (outboxDeadLetter > 0) degradedReasons.push(`OUTBOX_DEAD_LETTER:${outboxDeadLetter}`);
  if (failedWebhooks > 0) degradedReasons.push(`FAILED_WEBHOOKS:${failedWebhooks}`);
  const unhealthySchedulers = schedulerList.filter((s) => ['STALE', 'DEGRADED', 'OFFLINE', 'UNAVAILABLE'].includes(s.status));
  if (unhealthySchedulers.length > 0) {
    degradedReasons.push(`SCHEDULERS_ATTENTION:${unhealthySchedulers.map((s) => s.schedulerKey).join(',')}`);
  }
  if (monitoring.requests?.errorRatePct > 5 && monitoring.requests?.total >= 20) {
    degradedReasons.push('HIGH_5XX_ERROR_RATE');
  }

  const overallStatus = !dbConnected || dbError ? 'UNHEALTHY' : degradedReasons.length > 0 ? 'DEGRADED' : 'HEALTHY';
  const checkedAt = new Date().toISOString();

  const healthPayload = {
    overallStatus,
    apiStatus: overallStatus,
    databaseStatus: dbConnected && !dbError ? 'CONNECTED' : 'DISCONNECTED',
    checkedAt,
    observedAt: checkedAt,
    degradedReasons,
    database: {
      status: dbConnected && !dbError ? 'HEALTHY' : 'UNHEALTHY',
      connectionState: dbConnected ? 'CONNECTED' : 'DISCONNECTED',
      latencyMs: dbPingMs,
      lastCheckedAt: checkedAt,
      error: dbError,
    },
    redis: {
      enabled: Boolean(redisHealth.enabled),
      status: redisHealth.enabled ? (redisHealth.status === 'READY' ? 'HEALTHY' : 'DEGRADED') : 'NOT_CONFIGURED',
      rawState: redisHealth.status || 'DISABLED',
      latencyMs: redisHealth.lastLatencyMs ?? null,
      fallbackMode: !redisHealth.enabled || redisHealth.status !== 'READY',
      lastError: redisHealth.lastErrorMessage || null,
      socketAdapter: typeof getAdapterStatus === 'function' ? getAdapterStatus() : null,
      lastCheckedAt: checkedAt,
    },
    queues: {
      ...queueHealth,
      queueRedis: queueRedisHealth,
    },
    monitoring,
    backups: backupSummary,
    webhooks: {
      failedEvents: failedWebhooks,
      failedSaasPayments,
    },
    outbox: { pendingCount: outboxPending, deadLetterCount: outboxDeadLetter },
    biometric: {
      activeBridges,
      offlineBridges,
      totalDevices,
      onlineDevices,
      offlineDevices: Math.max(0, totalDevices - onlineDevices),
      pendingCommands,
      failedCommands,
    },
    schedulerDetails: schedulerList,
    schedulers: schedulersMap,
    maintenance: maintenanceState,
  };

  monitoringService.flushMetricBucket({
    dbPingMs,
    redisPingMs: redisHealth?.lastLatencyMs ?? null,
    queueWaiting: queueHealth?.totals?.waiting || 0,
    queueFailed: queueHealth?.totals?.failed || 0,
    outboxPending,
    outboxDeadLetter,
  }).catch(() => {});
  require('./incidentAlertService').evaluateOperationalAlerts(healthPayload).catch(() => {});

  return healthPayload;
}

const SUPPORTED_CURRENCIES = ['INR', 'USD', 'AED', 'GBP', 'EUR', 'SGD'];
const SUPPORTED_LOCALES = ['en-IN', 'en-US', 'en-GB', 'en-AE'];
const SUPPORTED_DATE_FORMATS = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'];
const SUPPORTED_TIME_FORMATS = ['12h', '24h'];

function isValidEmailAddress(val) {
  if (typeof val !== 'string') return false;
  const s = val.trim();
  return s.length > 0 && s.length <= 254 && !/[\r\n]/.test(s) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function isValidSafeUrl(val) {
  const s = String(val || '').trim();
  if (!s) return true;
  if (s.startsWith('/') && !s.startsWith('//')) return true;
  try {
    const parsed = new URL(s);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidHexColor(val) {
  return /^#[0-9A-Fa-f]{6}$/.test(String(val || '').trim());
}

function isValidTimezone(tz) {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: String(tz || '').trim() });
    return true;
  } catch {
    return false;
  }
}

function redactSettingsDiff(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const copy = JSON.parse(JSON.stringify(obj));
  delete copy.__v;
  return copy;
}

async function buildSettingsWorkspace(settingsDoc) {
  const whatsappService = require('./whatsappService');
  const saasPaymentGatewayService = require('./saasPaymentGatewayService');
  const backupService = require('./backupService');
  const { FEATURE_CATALOG } = require('./saasUsageEntitlementService');
  let appVersion = '1.0.0';
  try {
    // eslint-disable-next-line global-require
    appVersion = require('../../package.json').version || '1.0.0';
  } catch {
    appVersion = '1.0.0';
  }

  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
  const [
    activeBridges,
    totalDevices,
    onlineDevices,
    failedCommands,
    pendingCommands,
    failedWebhooks,
    backupSummary,
    platformRolesCount,
  ] = await Promise.all([
    BridgeRegistration.countDocuments({ status: 'ACTIVE' }),
    BiometricDevice.countDocuments(),
    BiometricDevice.countDocuments({ lastSeenAt: { $gte: fiveMinAgo } }),
    BiometricDeviceCommand.countDocuments({ status: 'FAILED' }),
    BiometricDeviceCommand.countDocuments({ status: { $in: ['PENDING', 'SENT'] } }),
    SaasWebhookEvent.countDocuments({ status: 'FAILED' }),
    backupService.getBackupStatusSummary().catch(() => null),
    Promise.resolve(Array.isArray(PLATFORM_ROLES) ? PLATFORM_ROLES.length : Object.keys(PLATFORM_ROLES || {}).length),
  ]);

  const smtpConfigured = Boolean(process.env.SMTP_HOST && (process.env.SMTP_USER || process.env.SMTP_FROM));
  const whatsappConfigured = whatsappService.configured();
  const paymentProvider = saasPaymentGatewayService.getConfiguredProvider();
  const admsConfigured = Boolean(process.env.ADMS_BASE_URL || totalDevices > 0 || activeBridges > 0);
  const disabledFeatures = Array.isArray(settingsDoc?.featureFlags?.disabledPlatformFeatures)
    ? settingsDoc.featureFlags.disabledPlatformFeatures
    : [];

  return {
    integrations: [
      {
        key: 'EMAIL',
        name: 'Email (SMTP)',
        purpose: 'Transactional emails, password resets, and platform announcements',
        configurationStatus: smtpConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        connectionStatus: smtpConfigured ? 'READY_TO_VERIFY' : 'UNAVAILABLE',
        configurationSource: 'Environment Variables (SMTP_HOST / SMTP_PORT / SMTP_USER) & Tenant Overrides',
        lastActivityAt: null,
        lastError: null,
        testSupported: true,
        details: {
          hostConfigured: Boolean(process.env.SMTP_HOST),
          port: process.env.SMTP_PORT || '587 (default)',
          encryptionKeyConfigured: Boolean(
            String(process.env.COMMUNICATION_ENCRYPTION_KEY || process.env.SMTP_ENCRYPTION_KEY || '').trim().length >= 16
          ),
        },
      },
      {
        key: 'WHATSAPP',
        name: 'WhatsApp Cloud API',
        purpose: 'Automated member reminders, payment links, and platform alerts',
        configurationStatus: whatsappConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        connectionStatus: whatsappConfigured ? 'READY_TO_VERIFY' : 'UNAVAILABLE',
        configurationSource: 'Environment Variables (WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID)',
        lastActivityAt: null,
        lastError: null,
        testSupported: true,
        details: {
          apiUrl: process.env.WHATSAPP_API_URL ? 'Custom Graph URL' : 'https://graph.facebook.com/v21.0',
          phoneNumberIdConfigured: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID),
        },
      },
      {
        key: 'PAYMENT_GATEWAY',
        name: 'SaaS Billing Gateway',
        purpose: 'Gym owner SaaS plan subscriptions, upgrades, and webhook reconciliation',
        configurationStatus: paymentProvider === 'RAZORPAY' ? 'CONFIGURED_LIVE' : 'SANDBOX_MODE',
        connectionStatus: paymentProvider === 'RAZORPAY' ? 'LIVE_CONFIGURED' : 'SANDBOX_ACTIVE',
        configurationSource: 'Environment Variables (PAYMENT_MODE / ALLOW_SANDBOX_PAYMENTS / RAZORPAY_KEY_ID)',
        lastActivityAt: null,
        lastError: failedWebhooks > 0 ? `${failedWebhooks} failed webhook event(s)` : null,
        testSupported: false,
        details: {
          mode: paymentProvider,
          sandboxTestingEnabled: require('./saasPaymentGatewayService').isSandboxPaymentsAllowed(),
          failedWebhooks,
        },
      },
      {
        key: 'BIOMETRIC',
        name: 'Biometric & ADMS Infrastructure',
        purpose: 'eSSL X2008 ADMS push protocol & local Windows bridge synchronization',
        configurationStatus: admsConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        connectionStatus: onlineDevices > 0 || activeBridges > 0 ? 'ONLINE_ACTIVITY_DETECTED' : 'NO_LIVE_HEARTBEAT',
        configurationSource: 'ADMS Endpoints & Bridge Registration Keys',
        lastActivityAt: null,
        lastError: failedCommands > 0 ? `${failedCommands} failed device command(s)` : null,
        testSupported: true,
        details: {
          activeBridges,
          totalDevices,
          onlineDevices,
          pendingCommands,
          failedCommands,
        },
      },
      {
        key: 'BACKUP',
        name: 'Encrypted Backup Engine',
        purpose: 'AES-256-GCM compressed database snapshots and verification records',
        configurationStatus: process.env.BACKUP_ENCRYPTION_KEY || process.env.JWT_SECRET ? 'CONFIGURED' : 'MISCONFIGURED',
        connectionStatus: backupSummary?.latestBackup?.status || 'NO_BACKUPS_YET',
        configurationSource: backupSummary?.durableStorage?.configured
          ? `S3 Object Storage (${backupSummary.durableStorage.bucket})`
          : 'Local Non-Durable Archive (BACKUP_ENCRYPTION_KEY)',
        lastActivityAt: backupSummary?.latestBackup?.createdAt || null,
        lastError: backupSummary?.latestBackup?.status === 'FAILED' ? backupSummary.latestBackup.errorMessage || 'Last backup failed' : null,
        testSupported: true,
        details: {
          totalBackups: backupSummary?.totalBackups ?? 0,
          durableConfigured: Boolean(backupSummary?.durableStorage?.configured),
          encrypted: true,
        },
      },
    ],
    securityOverview: {
      jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
      passwordHashing: 'bcrypt (salted)',
      tokenRevocationEnabled: true,
      rateLimitingActive: true,
      platformRolesCount,
      twoFactorAuth: {
        available: true,
        status: 'AVAILABLE',
        note: 'TOTP Multi-Factor Authentication (MFA) is supported for platform and tenant accounts.',
      },
    },
    featuresSummary: {
      totalCatalogFeatures: FEATURE_CATALOG.length,
      globallyDisabledCount: disabledFeatures.length,
      disabledKeys: disabledFeatures,
      publicGymRegistration: settingsDoc?.featureFlags?.publicGymRegistration !== false,
      freeTrialsEnabled: settingsDoc?.featureFlags?.freeTrialsEnabled !== false,
    },
    operationalHealth: {
      apiStatus: mongoose.connection.readyState === 1 ? 'HEALTHY' : 'UNHEALTHY',
      databaseConnected: mongoose.connection.readyState === 1,
      activeBridges,
      onlineDevices,
      pendingCommands,
      failedCommands,
      failedWebhooks,
      backupSummary,
    },
    maintenanceState: require('./maintenanceService').evaluateEffectiveMaintenanceState(
      settingsDoc?.maintenanceMode?.toObject?.() || settingsDoc?.maintenanceMode || {}
    ),
    advancedInfo: {
      appVersion,
      nodeEnv: process.env.NODE_ENV || 'development',
      configVersion: settingsDoc?.configVersion || 1,
      schedulers: await require('./schedulerHeartbeatService')
        .getAllSchedulerHealth()
        .then((list) => Object.fromEntries(list.map((s) => [s.schedulerKey, s.status])))
        .catch(() => ({})),
      envManagedSecrets: [
        { key: 'MONGODB_URI', category: 'Database', configured: Boolean(process.env.MONGODB_URI || process.env.MONGO_URI) },
        { key: 'JWT_SECRET', category: 'Authentication', configured: Boolean(process.env.JWT_SECRET) },
        { key: 'RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET', category: 'Billing', configured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) },
        { key: 'RAZORPAY_WEBHOOK_SECRET', category: 'Webhooks', configured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET || process.env.SAAS_WEBHOOK_SECRET) },
        { key: 'WHATSAPP_ACCESS_TOKEN', category: 'WhatsApp', configured: Boolean(process.env.WHATSAPP_ACCESS_TOKEN) },
        { key: 'COMMUNICATION_ENCRYPTION_KEY', category: 'SMTP Encryption', configured: Boolean(process.env.COMMUNICATION_ENCRYPTION_KEY || process.env.SMTP_ENCRYPTION_KEY) },
        { key: 'BACKUP_ENCRYPTION_KEY', category: 'Backups', configured: Boolean(process.env.BACKUP_ENCRYPTION_KEY) },
        { key: 'S3_BACKUP_BUCKET', category: 'Durable Backups', configured: Boolean(backupSummary?.durableStorage?.configured) },
      ],
    },
  };
}

async function getPlatformSettings() {
  const doc = await PlatformSettings.getSettings();
  await doc.populate('updatedBy', 'name email role');
  await doc.populate('maintenanceMode.updatedBy', 'name email role');
  return doc;
}

async function getPlatformSettingsWithWorkspace() {
  const settings = await getPlatformSettings();
  const workspace = await buildSettingsWorkspace(settings);
  return { settings, workspace };
}

async function updatePlatformSettings(data, actor, req = null) {
  const settings = await PlatformSettings.getSettings();

  if (data.expectedVersion !== undefined && Number(data.expectedVersion) !== Number(settings.configVersion || 1)) {
    const err = new Error('Settings were modified by another administrator. Please refresh before saving.');
    err.statusCode = 409;
    throw err;
  }

  const prev = redactSettingsDiff(settings.toObject());

  if (data.businessName !== undefined) {
    const name = String(data.businessName || '').trim();
    if (!name || name.length > 120) {
      const err = new Error('Platform display name must be between 1 and 120 characters.');
      err.statusCode = 400;
      throw err;
    }
    settings.businessName = name;
  }

  if (data.supportEmail !== undefined) {
    const cleanEmail = String(data.supportEmail || '').trim().toLowerCase();
    if (cleanEmail && !isValidEmailAddress(cleanEmail)) {
      const err = new Error('Please enter a valid support email address.');
      err.statusCode = 400;
      throw err;
    }
    settings.supportEmail = cleanEmail;
  }

  if (data.supportPhone !== undefined) {
    settings.supportPhone = String(data.supportPhone || '').trim().slice(0, 30);
  }

  if (data.supportConfig && typeof data.supportConfig === 'object') {
    const sc = data.supportConfig;
    const prevSc = settings.supportConfig || {};
    settings.supportConfig = {
      phoneEnabled: sc.phoneEnabled !== undefined ? Boolean(sc.phoneEnabled) : Boolean(prevSc.phoneEnabled),
      whatsappEnabled: sc.whatsappEnabled !== undefined ? Boolean(sc.whatsappEnabled) : Boolean(prevSc.whatsappEnabled),
      whatsappNumber:
        sc.whatsappNumber !== undefined
          ? String(sc.whatsappNumber || '').trim().slice(0, 30)
          : String(prevSc.whatsappNumber || ''),
      emailEnabled: sc.emailEnabled !== undefined ? Boolean(sc.emailEnabled) : Boolean(prevSc.emailEnabled),
      businessDays:
        sc.businessDays !== undefined
          ? String(sc.businessDays || '').trim().slice(0, 80)
          : String(prevSc.businessDays || 'Monday – Saturday'),
      openingHour:
        sc.openingHour !== undefined
          ? String(sc.openingHour || '').trim().slice(0, 20)
          : String(prevSc.openingHour || '09:00'),
      closingHour:
        sc.closingHour !== undefined
          ? String(sc.closingHour || '').trim().slice(0, 20)
          : String(prevSc.closingHour || '19:00'),
      timezone:
        sc.timezone !== undefined
          ? String(sc.timezone || '').trim().slice(0, 60)
          : String(prevSc.timezone || 'Asia/Kolkata'),
      availabilityMessage:
        sc.availabilityMessage !== undefined
          ? String(sc.availabilityMessage || '').trim().slice(0, 240)
          : String(prevSc.availabilityMessage || ''),
    };
  }

  if (data.defaultCurrency !== undefined) {
    const cur = String(data.defaultCurrency || '').trim().toUpperCase();
    if (!SUPPORTED_CURRENCIES.includes(cur)) {
      const err = new Error(`Unsupported currency "${cur}". Supported: ${SUPPORTED_CURRENCIES.join(', ')}`);
      err.statusCode = 400;
      throw err;
    }
    settings.defaultCurrency = cur;
  }

  if (Array.isArray(data.supportedCurrencies)) {
    const cleaned = [...new Set(data.supportedCurrencies.map((c) => String(c).trim().toUpperCase()).filter((c) => SUPPORTED_CURRENCIES.includes(c)))];
    if (cleaned.length > 0) settings.supportedCurrencies = cleaned;
  }

  if (data.general && typeof data.general === 'object') {
    const cur = settings.general ? settings.general.toObject?.() || { ...settings.general } : {};
    if (data.general.websiteUrl !== undefined && !isValidSafeUrl(data.general.websiteUrl)) {
      const err = new Error('Official website URL must start with http://, https://, or /.');
      err.statusCode = 400;
      throw err;
    }
    if (data.general.defaultTimezone !== undefined && !isValidTimezone(data.general.defaultTimezone)) {
      const err = new Error('Unsupported default timezone.');
      err.statusCode = 400;
      throw err;
    }
    if (data.general.defaultLocale !== undefined && !SUPPORTED_LOCALES.includes(data.general.defaultLocale)) {
      const err = new Error(`Unsupported locale. Supported: ${SUPPORTED_LOCALES.join(', ')}`);
      err.statusCode = 400;
      throw err;
    }
    if (data.general.defaultDateFormat !== undefined && !SUPPORTED_DATE_FORMATS.includes(data.general.defaultDateFormat)) {
      const err = new Error('Unsupported date format.');
      err.statusCode = 400;
      throw err;
    }
    if (data.general.defaultTimeFormat !== undefined && !SUPPORTED_TIME_FORMATS.includes(data.general.defaultTimeFormat)) {
      const err = new Error('Unsupported time format.');
      err.statusCode = 400;
      throw err;
    }
    settings.general = {
      ...cur,
      description: data.general.description !== undefined ? String(data.general.description).trim().slice(0, 400) : cur.description,
      websiteUrl: data.general.websiteUrl !== undefined ? String(data.general.websiteUrl).trim() : cur.websiteUrl,
      defaultTimezone: data.general.defaultTimezone !== undefined ? String(data.general.defaultTimezone).trim() : cur.defaultTimezone,
      defaultLocale: data.general.defaultLocale !== undefined ? data.general.defaultLocale : cur.defaultLocale,
      defaultDateFormat: data.general.defaultDateFormat !== undefined ? data.general.defaultDateFormat : cur.defaultDateFormat,
      defaultTimeFormat: data.general.defaultTimeFormat !== undefined ? data.general.defaultTimeFormat : cur.defaultTimeFormat,
    };
  }

  if (data.platformBranding && typeof data.platformBranding === 'object') {
    const cur = settings.platformBranding ? settings.platformBranding.toObject?.() || { ...settings.platformBranding } : {};
    if (data.platformBranding.primaryColor !== undefined && !isValidHexColor(data.platformBranding.primaryColor)) {
      const err = new Error('Primary brand color must be a valid hex color (e.g. #EB3E2E).');
      err.statusCode = 400;
      throw err;
    }
    if (data.platformBranding.accentColor !== undefined && !isValidHexColor(data.platformBranding.accentColor)) {
      const err = new Error('Accent color must be a valid hex color (e.g. #F97316).');
      err.statusCode = 400;
      throw err;
    }
    if (data.platformBranding.logoUrl !== undefined && !isValidSafeUrl(data.platformBranding.logoUrl)) {
      const err = new Error('Logo URL must be a valid http://, https://, or relative / path.');
      err.statusCode = 400;
      throw err;
    }
    if (data.platformBranding.faviconUrl !== undefined && !isValidSafeUrl(data.platformBranding.faviconUrl)) {
      const err = new Error('Favicon URL must be a valid http://, https://, or relative / path.');
      err.statusCode = 400;
      throw err;
    }
    settings.platformBranding = {
      ...cur,
      primaryColor: data.platformBranding.primaryColor !== undefined ? data.platformBranding.primaryColor.trim() : cur.primaryColor,
      accentColor: data.platformBranding.accentColor !== undefined ? data.platformBranding.accentColor.trim() : cur.accentColor,
      logoUrl: data.platformBranding.logoUrl !== undefined ? String(data.platformBranding.logoUrl).trim() : cur.logoUrl,
      faviconUrl: data.platformBranding.faviconUrl !== undefined ? String(data.platformBranding.faviconUrl).trim() : cur.faviconUrl,
      loginSubtitle: data.platformBranding.loginSubtitle !== undefined ? String(data.platformBranding.loginSubtitle).trim().slice(0, 120) : cur.loginSubtitle,
      emailHeaderName: data.platformBranding.emailHeaderName !== undefined ? String(data.platformBranding.emailHeaderName).trim().slice(0, 100) : cur.emailHeaderName,
    };
  }

  if (data.securityPolicy && typeof data.securityPolicy === 'object') {
    const cur = settings.securityPolicy ? settings.securityPolicy.toObject?.() || { ...settings.securityPolicy } : {};
    const minLen = data.securityPolicy.minPasswordLength !== undefined ? Number(data.securityPolicy.minPasswordLength) : cur.minPasswordLength || 8;
    const maxAttempts = data.securityPolicy.maxLoginAttempts !== undefined ? Number(data.securityPolicy.maxLoginAttempts) : cur.maxLoginAttempts || 5;
    const lockout = data.securityPolicy.lockoutDurationMinutes !== undefined ? Number(data.securityPolicy.lockoutDurationMinutes) : cur.lockoutDurationMinutes || 15;
    const maxSupport = data.securityPolicy.maxSupportSessionMinutes !== undefined ? Number(data.securityPolicy.maxSupportSessionMinutes) : cur.maxSupportSessionMinutes || 60;
    if (!Number.isFinite(minLen) || minLen < 8 || minLen > 64) {
      const err = new Error('Minimum password length must be between 8 and 64 characters.');
      err.statusCode = 400;
      throw err;
    }
    if (!Number.isFinite(maxAttempts) || maxAttempts < 3 || maxAttempts > 20) {
      const err = new Error('Max login attempts must be between 3 and 20.');
      err.statusCode = 400;
      throw err;
    }
    if (!Number.isFinite(lockout) || lockout < 5 || lockout > 1440) {
      const err = new Error('Lockout duration must be between 5 and 1440 minutes.');
      err.statusCode = 400;
      throw err;
    }
    const sessionExp = data.securityPolicy.sessionExpirationMinutes !== undefined
      ? Number(data.securityPolicy.sessionExpirationMinutes)
      : cur.sessionExpirationMinutes ?? 1440;
    const sessionIdle = data.securityPolicy.sessionInactivityMinutes !== undefined
      ? Number(data.securityPolicy.sessionInactivityMinutes)
      : cur.sessionInactivityMinutes ?? 0;

    settings.securityPolicy = {
      ...cur,
      minPasswordLength: minLen,
      requireUppercase: data.securityPolicy.requireUppercase !== undefined ? Boolean(data.securityPolicy.requireUppercase) : cur.requireUppercase,
      requireNumber: data.securityPolicy.requireNumber !== undefined ? Boolean(data.securityPolicy.requireNumber) : cur.requireNumber,
      requireSpecialChar: data.securityPolicy.requireSpecialChar !== undefined ? Boolean(data.securityPolicy.requireSpecialChar) : cur.requireSpecialChar,
      maxLoginAttempts: maxAttempts,
      lockoutDurationMinutes: lockout,
      requirePlatformMfa: data.securityPolicy.requirePlatformMfa !== undefined ? Boolean(data.securityPolicy.requirePlatformMfa) : Boolean(cur.requirePlatformMfa),
      sessionExpirationMinutes: Math.min(10080, Math.max(60, Number.isFinite(sessionExp) ? sessionExp : 1440)),
      sessionInactivityMinutes: Math.min(1440, Math.max(0, Number.isFinite(sessionIdle) ? sessionIdle : 0)),
      allowSupportAccess: data.securityPolicy.allowSupportAccess !== undefined ? Boolean(data.securityPolicy.allowSupportAccess) : cur.allowSupportAccess,
      maxSupportSessionMinutes: Math.min(120, Math.max(15, maxSupport)),
    };
  }

  if (data.notificationDefaults && typeof data.notificationDefaults === 'object') {
    const cur = settings.notificationDefaults ? settings.notificationDefaults.toObject?.() || { ...settings.notificationDefaults } : {};
    if (data.notificationDefaults.senderEmail && !isValidEmailAddress(data.notificationDefaults.senderEmail)) {
      const err = new Error('Notification sender email must be a valid email address.');
      err.statusCode = 400;
      throw err;
    }
    const retries = data.notificationDefaults.retryAttempts !== undefined ? Number(data.notificationDefaults.retryAttempts) : cur.retryAttempts || 3;
    settings.notificationDefaults = {
      ...cur,
      inAppEnabled: data.notificationDefaults.inAppEnabled !== undefined ? Boolean(data.notificationDefaults.inAppEnabled) : cur.inAppEnabled,
      emailEnabled: data.notificationDefaults.emailEnabled !== undefined ? Boolean(data.notificationDefaults.emailEnabled) : cur.emailEnabled,
      whatsappEnabled: data.notificationDefaults.whatsappEnabled !== undefined ? Boolean(data.notificationDefaults.whatsappEnabled) : cur.whatsappEnabled,
      senderDisplayName: data.notificationDefaults.senderDisplayName !== undefined ? String(data.notificationDefaults.senderDisplayName).trim().slice(0, 80) : cur.senderDisplayName,
      senderEmail: data.notificationDefaults.senderEmail !== undefined ? String(data.notificationDefaults.senderEmail).trim().toLowerCase() : cur.senderEmail,
      retryAttempts: Math.min(10, Math.max(1, Number(retries) || 3)),
      defaultChannels: Array.isArray(data.notificationDefaults.defaultChannels)
        ? data.notificationDefaults.defaultChannels.filter((c) => ['IN_APP', 'EMAIL', 'WHATSAPP'].includes(c))
        : cur.defaultChannels,
    };
  }

  if (data.platformDefaults && typeof data.platformDefaults === 'object') {
    const cur = settings.platformDefaults ? settings.platformDefaults.toObject?.() || { ...settings.platformDefaults } : {};
    if (data.platformDefaults.defaultTimezone !== undefined && !isValidTimezone(data.platformDefaults.defaultTimezone)) {
      const err = new Error('Unsupported tenant default timezone.');
      err.statusCode = 400;
      throw err;
    }
    if (data.platformDefaults.defaultBranchCurrency !== undefined && !SUPPORTED_CURRENCIES.includes(String(data.platformDefaults.defaultBranchCurrency).toUpperCase())) {
      const err = new Error('Unsupported default branch currency.');
      err.statusCode = 400;
      throw err;
    }
    const trialDays = data.platformDefaults.defaultTrialDays !== undefined ? Number(data.platformDefaults.defaultTrialDays) : cur.defaultTrialDays ?? 14;
    const graceDays = data.platformDefaults.defaultGracePeriodDays !== undefined ? Number(data.platformDefaults.defaultGracePeriodDays) : cur.defaultGracePeriodDays ?? 7;
    settings.platformDefaults = {
      ...cur,
      defaultTrialDays: Math.min(90, Math.max(0, Number(trialDays) || 0)),
      defaultGracePeriodDays: Math.min(30, Math.max(0, Number(graceDays) || 0)),
      defaultTimezone: data.platformDefaults.defaultTimezone !== undefined ? String(data.platformDefaults.defaultTimezone).trim() : cur.defaultTimezone,
      defaultLocale: data.platformDefaults.defaultLocale !== undefined ? data.platformDefaults.defaultLocale : cur.defaultLocale,
      defaultBranchCurrency: data.platformDefaults.defaultBranchCurrency !== undefined ? String(data.platformDefaults.defaultBranchCurrency).toUpperCase() : cur.defaultBranchCurrency,
      allowPublicGymSignup: data.platformDefaults.allowPublicGymSignup !== undefined ? Boolean(data.platformDefaults.allowPublicGymSignup) : cur.allowPublicGymSignup,
    };
  }

  if (data.retentionPolicy && typeof data.retentionPolicy === 'object') {
    const cur = settings.retentionPolicy ? settings.retentionPolicy.toObject?.() || { ...settings.retentionPolicy } : {};
    const clamp = (val, min, max, fallback) => {
      const n = val !== undefined ? Number(val) : fallback;
      if (!Number.isFinite(n) || n < min || n > max) {
        const err = new Error(`Retention days must be between ${min} and ${max}.`);
        err.statusCode = 400;
        throw err;
      }
      return Math.round(n);
    };
    settings.retentionPolicy = {
      ...cur,
      auditLogRetentionDays: clamp(data.retentionPolicy.auditLogRetentionDays, 30, 3650, cur.auditLogRetentionDays ?? 365),
      securityActivityRetentionDays: clamp(data.retentionPolicy.securityActivityRetentionDays, 30, 365, cur.securityActivityRetentionDays ?? 90),
      notificationHistoryRetentionDays: clamp(data.retentionPolicy.notificationHistoryRetentionDays, 7, 365, cur.notificationHistoryRetentionDays ?? 90),
      archivedAnnouncementRetentionDays: clamp(data.retentionPolicy.archivedAnnouncementRetentionDays, 30, 1825, cur.archivedAnnouncementRetentionDays ?? 180),
      expiredSupportSessionRetentionDays: clamp(data.retentionPolicy.expiredSupportSessionRetentionDays, 30, 365, cur.expiredSupportSessionRetentionDays ?? 90),
      backupRetentionDays: clamp(data.retentionPolicy.backupRetentionDays, 7, 365, cur.backupRetentionDays ?? 30),
      retentionExecution: {
        ...(cur.retentionExecution || {}),
        enabled: data.retentionPolicy.retentionExecution?.enabled !== undefined
          ? Boolean(data.retentionPolicy.retentionExecution.enabled)
          : Boolean(cur.retentionExecution?.enabled),
      },
    };
  }

  let maintenanceAuditAction = null;
  if (data.maintenanceMode && typeof data.maintenanceMode === 'object') {
    const cur = settings.maintenanceMode ? settings.maintenanceMode.toObject?.() || { ...settings.maintenanceMode } : {};
    const start = data.maintenanceMode.scheduledStart ? new Date(data.maintenanceMode.scheduledStart) : null;
    const end = data.maintenanceMode.scheduledEnd ? new Date(data.maintenanceMode.scheduledEnd) : null;
    if (start && Number.isNaN(start.getTime())) {
      const err = new Error('Invalid maintenance start time.');
      err.statusCode = 400;
      throw err;
    }
    if (end && Number.isNaN(end.getTime())) {
      const err = new Error('Invalid maintenance end time.');
      err.statusCode = 400;
      throw err;
    }
    if (start && end && end <= start) {
      const err = new Error('Maintenance end time must be after start time.');
      err.statusCode = 400;
      throw err;
    }
    const nextEnabled = data.maintenanceMode.enabled !== undefined ? Boolean(data.maintenanceMode.enabled) : Boolean(cur.enabled);
    const nextStart = data.maintenanceMode.scheduledStart !== undefined ? start : cur.scheduledStart;
    const nextEnd = data.maintenanceMode.scheduledEnd !== undefined ? end : cur.scheduledEnd;
    const nextReason = data.maintenanceMode.reason !== undefined
      ? String(data.maintenanceMode.reason).trim().slice(0, 300)
      : cur.reason || '';

    settings.maintenanceMode = {
      enabled: nextEnabled,
      message: data.maintenanceMode.message !== undefined ? String(data.maintenanceMode.message).trim().slice(0, 300) : cur.message,
      scheduledStart: nextStart,
      scheduledEnd: nextEnd,
      allowPlatformAdmins: true, // Always allow platform admins to avoid lockout
      affectedPortals: Array.isArray(data.maintenanceMode.affectedPortals)
        ? data.maintenanceMode.affectedPortals.filter((p) => ['TENANT_ADMIN', 'MEMBER', 'TRAINER', 'PUBLIC_SIGNUP'].includes(p))
        : cur.affectedPortals || ['TENANT_ADMIN', 'MEMBER', 'TRAINER', 'PUBLIC_SIGNUP'],
      reason: nextReason,
      updatedAt: new Date(),
      updatedBy: actor._id,
    };

    if (Boolean(cur.enabled) !== nextEnabled || String(cur.scheduledStart || '') !== String(nextStart || '')) {
      if (nextEnabled && (!nextStart || nextStart <= new Date())) {
        maintenanceAuditAction = 'PLATFORM_MAINTENANCE_ENABLED';
      } else if (nextStart && nextStart > new Date()) {
        maintenanceAuditAction = 'PLATFORM_MAINTENANCE_SCHEDULED';
      } else {
        maintenanceAuditAction = 'PLATFORM_MAINTENANCE_DISABLED';
      }
    }
  }

  if (data.featureFlags && typeof data.featureFlags === 'object') {
    settings.featureFlags = { ...(settings.featureFlags || {}), ...data.featureFlags };
    settings.markModified('featureFlags');
  }

  settings.configVersion = Number(settings.configVersion || 1) + 1;
  settings.updatedBy = actor._id;
  await settings.save();
  await settings.populate('updatedBy', 'name email role');
  await settings.populate('maintenanceMode.updatedBy', 'name email role');

  if (data.maintenanceMode && typeof data.maintenanceMode === 'object') {
    const maintenanceService = require('./maintenanceService');
    await maintenanceService.publishMaintenanceUpdate(
      settings.maintenanceMode.toObject?.() || settings.maintenanceMode
    );
  }

  const auditReason =
    (data.maintenanceMode?.reason && String(data.maintenanceMode.reason).trim()) ||
    (data.auditCategory ? `Category: ${String(data.auditCategory)}` : 'Platform settings updated');

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: maintenanceAuditAction || 'PLATFORM_SETTINGS_UPDATED',
    targetEntity: 'PlatformSettings',
    targetId: settings._id,
    previousState: prev,
    newState: redactSettingsDiff(settings.toObject()),
    reason: auditReason,
    req,
  });

  try {
    const { publishInvalidation } = require('./platformConfigCache');
    await publishInvalidation({ type: 'SETTINGS', configVersion: settings.configVersion });
  } catch (_) {}

  const workspace = await buildSettingsWorkspace(settings);
  return { settings, workspace };
}

async function getPublicBranding() {
  const { getCachedPlatformSettings } = require('./platformConfigCache');
  const s = await getCachedPlatformSettings();
  return {
    businessName: s?.businessName || 'Man & Machine Fitness SaaS',
    platformBranding: s?.platformBranding || {},
  };
}

async function testPlatformIntegration(provider, actor, req = null) {
  const key = String(provider || '').trim().toUpperCase();
  let result = null;

  if (key === 'WHATSAPP') {
    const whatsappService = require('./whatsappService');
    result = await whatsappService.testConnection();
  } else if (key === 'EMAIL') {
    const smtpConfigured = Boolean(process.env.SMTP_HOST);
    if (!smtpConfigured) {
      result = { status: 'NOT_CONFIGURED', message: 'SMTP_HOST is not configured in environment variables.' };
    } else {
      try {
        const nodemailer = require('nodemailer');
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT || 587),
          secure: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465,
          auth: process.env.SMTP_USER
            ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' }
            : undefined,
        });
        await transporter.verify();
        result = { status: 'CONNECTED', message: `SMTP connection verified (${process.env.SMTP_HOST}).` };
      } catch (err) {
        result = { status: 'FAILED', message: err.message || 'SMTP verification failed.' };
      }
    }
  } else if (key === 'BIOMETRIC') {
    const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
    const [activeBridges, onlineDevices, totalDevices] = await Promise.all([
      BridgeRegistration.countDocuments({ status: 'ACTIVE' }),
      BiometricDevice.countDocuments({ lastSeenAt: { $gte: fiveMinAgo } }),
      BiometricDevice.countDocuments(),
    ]);
    result = {
      status: onlineDevices > 0 || activeBridges > 0 ? 'CONNECTED' : 'NO_LIVE_HEARTBEAT',
      message: `${onlineDevices}/${totalDevices} device(s) seen in last 5m; ${activeBridges} active bridge(s).`,
    };
  } else if (key === 'BACKUP') {
    const backupService = require('./backupService');
    const summary = await backupService.getBackupStatusSummary().catch(() => null);
    result = {
      status: summary?.latestBackup ? 'CONNECTED' : 'READY',
      message: summary?.latestBackup
        ? `Last backup: ${summary.latestBackup.status} (${new Date(summary.latestBackup.createdAt).toLocaleString()})`
        : 'Backup engine ready; no backup runs recorded yet.',
    };
  } else {
    const err = new Error(`Unsupported integration test key: ${key}`);
    err.statusCode = 400;
    throw err;
  }

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_INTEGRATION_TESTED',
    targetEntity: 'PlatformSettings',
    newState: { provider: key, status: result.status },
    reason: result.message,
    req,
  });

  return { provider: key, ...result, checkedAt: new Date().toISOString() };
}

async function getPlatformSettingsHistory({ page = 1, limit = 25, category = '' } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const allActions = [
    'PLATFORM_SETTINGS_UPDATED',
    'PLATFORM_INTEGRATION_TESTED',
    'PLATFORM_MAINTENANCE_ENABLED',
    'PLATFORM_MAINTENANCE_SCHEDULED',
    'PLATFORM_MAINTENANCE_DISABLED',
  ];
  const filter = {
    action: { $in: allActions },
  };
  if (category && category !== 'ALL') {
    if (String(category).toLowerCase() === 'maintenance') {
      filter.$or = [
        { action: { $in: ['PLATFORM_MAINTENANCE_ENABLED', 'PLATFORM_MAINTENANCE_SCHEDULED', 'PLATFORM_MAINTENANCE_DISABLED'] } },
        { reason: { $regex: 'maintenance', $options: 'i' } },
      ];
      delete filter.action;
    } else {
      filter.reason = { $regex: category, $options: 'i' };
    }
  }
  const [total, items] = await Promise.all([
    PlatformAuditLog.countDocuments(filter),
    PlatformAuditLog.find(filter)
      .populate('actorUserId', 'name email role')
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);
  return { items, pagination: { page: safePage, limit: safeLimit, total } };
}

async function startSupportAccess({ tenantId, reason, ticketId = null, durationMinutes = 30 }, actor, req = null) {
  if (!reason || !String(reason).trim()) {
    const err = new Error('A clear reason is required to start controlled support access.');
    err.statusCode = 400;
    throw err;
  }
  const settings = await PlatformSettings.getSettings();
  if (settings?.securityPolicy?.allowSupportAccess === false) {
    const err = new Error('Controlled support access is currently disabled by Platform Security Policy.');
    err.statusCode = 403;
    throw err;
  }
  const tenant = await Tenant.findById(tenantId).select('_id name slug').lean();
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }

  // Mark any expired active sessions as EXPIRED first
  await PlatformSupportAccessSession.updateMany(
    { supportUserId: actor._id, status: 'ACTIVE', expiresAt: { $lte: new Date() } },
    { $set: { status: 'EXPIRED' } }
  );

  const maxAllowed = Math.min(120, Math.max(15, Number(settings?.securityPolicy?.maxSupportSessionMinutes) || 60));
  const mins = Math.min(maxAllowed, Math.max(5, Number(durationMinutes) || 30));
  const session = await PlatformSupportAccessSession.create({
    tenantId,
    supportUserId: actor._id,
    reason: String(reason).trim(),
    ticketId: ticketId && mongoose.Types.ObjectId.isValid(ticketId) ? ticketId : null,
    readOnly: true,
    status: 'ACTIVE',
    expiresAt: new Date(Date.now() + mins * 60 * 1000),
  });

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'SUPPORT_ACCESS_STARTED',
    targetEntity: 'PlatformSupportAccessSession',
    targetId: session._id,
    tenantId,
    newState: { expiresAt: session.expiresAt, readOnly: true, ticketId: session.ticketId },
    reason,
    req,
  });

  return PlatformSupportAccessSession.findById(session._id).populate('tenantId', 'name slug').lean();
}

async function revokeSupportAccess(sessionId, actor, req = null) {
  const session = await PlatformSupportAccessSession.findById(sessionId);
  if (!session) {
    const err = new Error('Support access session not found.');
    err.statusCode = 404;
    throw err;
  }
  session.status = 'REVOKED';
  session.revokedAt = new Date();
  session.revokedByUserId = actor._id;
  await session.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'SUPPORT_ACCESS_REVOKED',
    targetEntity: 'PlatformSupportAccessSession',
    targetId: session._id,
    tenantId: session.tenantId,
    reason: 'Revoked by platform staff',
    req,
  });

  return session;
}

async function listActiveSupportAccess(actor) {
  const now = new Date();
  await PlatformSupportAccessSession.updateMany(
    { supportUserId: actor._id, status: 'ACTIVE', expiresAt: { $lte: now } },
    { $set: { status: 'EXPIRED' } }
  );
  return PlatformSupportAccessSession.find({
    supportUserId: actor._id,
    status: 'ACTIVE',
    expiresAt: { $gt: now },
  })
    .populate('tenantId', 'name slug')
    .lean();
}

async function getPlatformFeaturesCatalog() {
  const entitlementService = require('./saasUsageEntitlementService');
  await saasSubscriptionService.ensureDefaultPlans();

  const [registryList, settingsDoc, plans, activeSubs, recentAuditLogs] = await Promise.all([
    entitlementService.getFeatureRegistryList(),
    PlatformSettings.getSettings(),
    SaasPlan.find({})
      .select('code name displayLabel status isPublic isRecommended enabledFeatures subscriberPolicy version sortOrder')
      .sort({ sortOrder: 1, createdAt: 1 })
      .lean(),
    SaasSubscription.find({ status: { $in: ['TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD'] } })
      .select('tenantId planId status tenantOverrides planSnapshot')
      .populate('tenantId', 'name slug city status')
      .lean(),
    PlatformAuditLog.find({ targetEntity: { $in: ['PlatformFeature', 'GymFeatureOverride', 'SaasPlan'] } })
      .populate('actorUserId', 'name email role')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
  ]);

  const now = new Date();
  const flags = settingsDoc?.featureFlags || {};
  const disabledSet = new Set(Array.isArray(flags.disabledPlatformFeatures) ? flags.disabledPlatformFeatures : []);
  const overrides = flags.featureOverrides && typeof flags.featureOverrides === 'object' ? flags.featureOverrides : {};

  const subsByPlan = new Map();
  const overrideCountsByFeature = new Map();
  let gymsWithOverridesCount = 0;

  for (const s of activeSubs) {
    const pid = String(s.planId);
    if (!subsByPlan.has(pid)) subsByPlan.set(pid, []);
    subsByPlan.get(pid).push(s);

    const { granted, restricted } = entitlementService.resolveActiveOverrides(s.tenantOverrides, now);
    if (granted.size > 0 || restricted.size > 0) {
      gymsWithOverridesCount += 1;
      for (const k of granted) overrideCountsByFeature.set(k, (overrideCountsByFeature.get(k) || 0) + 1);
      for (const k of restricted) overrideCountsByFeature.set(k, (overrideCountsByFeature.get(k) || 0) + 1);
    }
  }

  const features = registryList.map((base) => {
    const ov = overrides[base.key] || {};
    const plansUsing = plans.filter((p) => Array.isArray(p.enabledFeatures) && p.enabledFeatures.includes(base.key));
    const tenantMap = new Map();
    for (const p of plansUsing) {
      const pSubs = subsByPlan.get(String(p._id)) || [];
      for (const s of pSubs) {
        if (s.tenantId?._id) {
          tenantMap.set(String(s.tenantId._id), {
            tenantId: s.tenantId._id,
            name: s.tenantId.name,
            slug: s.tenantId.slug,
            city: s.tenantId.city || '',
            planName: p.name,
            subscriptionStatus: s.status,
          });
        }
      }
    }

    const isActive = base.supportedByCode !== false && base.isActive !== false && !disabledSet.has(base.key);
    const featureRecentChanges = recentAuditLogs
      .filter((log) => String(log.targetId || '').toUpperCase() === base.key || String(log.metadata?.featureKey || '').toUpperCase() === base.key)
      .slice(0, 8)
      .map((log) => ({
        action: log.action,
        actorName: log.actorUserId?.name || 'Platform Admin',
        reason: log.reason || '',
        createdAt: log.createdAt,
      }));

    return {
      ...base,
      displayName: ov.displayName || base.displayName,
      description: ov.description !== undefined ? ov.description : base.description,
      category: ov.category || base.category,
      updatedAt: base.updatedAt || ov.updatedAt || settingsDoc?.updatedAt || null,
      isActive,
      status: isActive ? 'ACTIVE' : 'INACTIVE',
      plansCount: plansUsing.length,
      activePlansCount: plansUsing.filter((p) => p.status === 'PUBLISHED').length,
      plans: plansUsing.map((p) => ({ _id: p._id, code: p.code, name: p.name, status: p.status })),
      tenantsCount: tenantMap.size,
      tenants: Array.from(tenantMap.values()),
      overridesCount: overrideCountsByFeature.get(base.key) || 0,
      recentChanges: featureRecentChanges,
    };
  });

  const activeFeatures = features.filter((f) => f.isActive).length;
  const planCoveredFeatures = features.filter((f) => f.activePlansCount > 0).length;
  const totalActiveTenants = new Set(activeSubs.map((s) => String(s.tenantId?._id || s.tenantId))).size;

  return {
    features,
    plans: plans.map((p) => ({
      ...p,
      subscribersCount: (subsByPlan.get(String(p._id)) || []).length,
    })),
    summary: {
      totalFeatures: features.length,
      activeFeatures,
      inactiveFeatures: features.length - activeFeatures,
      totalPlans: plans.length,
      publishedPlans: plans.filter((p) => p.status === 'PUBLISHED').length,
      gymsWithOverrides: gymsWithOverridesCount,
      planCoveredFeatures,
      planCoveragePercent: features.length > 0 ? Math.round((planCoveredFeatures / features.length) * 100) : 0,
      totalActiveTenants,
    },
  };
}

async function getPlatformFeatureDetail(featureKey) {
  const { features, summary } = await getPlatformFeaturesCatalog();
  const feature = features.find((f) => f.key === String(featureKey || '').toUpperCase().trim());
  if (!feature) {
    const err = new Error('Platform feature not found.');
    err.statusCode = 404;
    throw err;
  }
  return { feature, summary };
}

async function updatePlatformFeature(featureKey, payload = {}, actor, req = null) {
  const entitlementService = require('./saasUsageEntitlementService');
  const SaasFeature = require('../models/SaasFeature');
  await entitlementService.ensureFeatureRegistrySynced();
  const key = String(featureKey || '').toUpperCase().trim();
  const featureDoc = await SaasFeature.findOne({ key });
  if (!featureDoc) {
    const err = new Error('Platform feature not found.');
    err.statusCode = 404;
    throw err;
  }

  const displayName = String(payload.displayName ?? featureDoc.displayName).trim();
  if (!displayName) {
    const err = new Error('Feature display name is required.');
    err.statusCode = 400;
    throw err;
  }

  const prev = {
    displayName: featureDoc.displayName,
    description: featureDoc.description,
    category: featureDoc.category,
  };

  featureDoc.displayName = displayName;
  featureDoc.description = String(payload.description ?? featureDoc.description).trim();
  featureDoc.category = String(payload.category ?? featureDoc.category).trim() || featureDoc.category;
  featureDoc.updatedBy = actor?._id || null;
  await featureDoc.save();

  entitlementService.invalidateEntitlementCache();

  try {
    const { recordFeatureConfigVersion } = require('./platformPhase2Service');
    await recordFeatureConfigVersion({
      scope: 'GLOBAL_FEATURE',
      featureKey: key,
      previousState: { isActive: prevActive },
      newState: { isActive: Boolean(isActive) },
      reason: String(reason || `Feature ${Boolean(isActive) ? 'activated' : 'deactivated'} globally`).trim(),
      actorUser: actor,
    });
  } catch (verErr) {
    console.warn('[PO-30] Unable to record global feature config version:', verErr.message);
  }

  await recordAuditLog({
    actorUserId: actor?._id,
    actorRole: actor?.role,
    action: 'PLATFORM_FEATURE_UPDATED',
    targetEntity: 'PlatformFeature',
    targetId: key,
    previousState: prev,
    newState: {
      displayName: featureDoc.displayName,
      description: featureDoc.description,
      category: featureDoc.category,
    },
    reason: String(payload.reason || 'Updated platform feature metadata').trim(),
    req,
  });

  const detail = await getPlatformFeatureDetail(key);
  return detail.feature;
}

async function updatePlatformFeatureStatus(featureKey, { isActive, reason = '' } = {}, actor, req = null) {
  const entitlementService = require('./saasUsageEntitlementService');
  const SaasFeature = require('../models/SaasFeature');
  await entitlementService.ensureFeatureRegistrySynced();
  const key = String(featureKey || '').toUpperCase().trim();
  const featureDoc = await SaasFeature.findOne({ key });
  if (!featureDoc) {
    const err = new Error('Platform feature not found.');
    err.statusCode = 404;
    throw err;
  }
  if (Boolean(isActive) && featureDoc.supportedByCode === false) {
    const err = new Error(`${featureDoc.displayName} is not implemented in application code yet and cannot be activated.`);
    err.statusCode = 400;
    throw err;
  }
  if (!Boolean(isActive) && featureDoc.isSystemCore) {
    const err = new Error(`${featureDoc.displayName} is a protected core platform capability and cannot be disabled.`);
    err.statusCode = 400;
    err.code = 'PROTECTED_CORE_FEATURE';
    throw err;
  }

  const prevActive = Boolean(featureDoc.isActive);
  featureDoc.isActive = Boolean(isActive);
  featureDoc.updatedBy = actor?._id || null;
  await featureDoc.save();

  const settings = await PlatformSettings.getSettings();
  const flags = { ...(settings.featureFlags || {}) };
  const disabledList = new Set(Array.isArray(flags.disabledPlatformFeatures) ? flags.disabledPlatformFeatures : []);
  if (Boolean(isActive)) {
    disabledList.delete(key);
  } else {
    disabledList.add(key);
  }
  flags.disabledPlatformFeatures = Array.from(disabledList);
  settings.featureFlags = flags;
  settings.updatedBy = actor?._id || null;
  settings.markModified('featureFlags');
  await settings.save();

  entitlementService.invalidateEntitlementCache();

  try {
    const { recordFeatureConfigVersion } = require('./platformPhase2Service');
    await recordFeatureConfigVersion({
      scope: 'GLOBAL_FEATURE',
      featureKey: key,
      previousState: { isActive: prevActive },
      newState: { isActive: Boolean(isActive) },
      reason: String(reason || `Feature ${Boolean(isActive) ? 'activated' : 'deactivated'} globally`).trim(),
      actorUser: actor,
    });
  } catch (verErr) {
    console.warn('[PO-30] Unable to record global feature config version:', verErr.message);
  }

  await recordAuditLog({
    actorUserId: actor?._id,
    actorRole: actor?.role,
    action: Boolean(isActive) ? 'PLATFORM_FEATURE_ACTIVATED' : 'PLATFORM_FEATURE_DEACTIVATED',
    targetEntity: 'PlatformFeature',
    targetId: key,
    previousState: { isActive: prevActive },
    newState: { isActive: Boolean(isActive) },
    reason: String(reason || `Feature ${Boolean(isActive) ? 'activated' : 'deactivated'} globally`).trim(),
    req,
  });

  const detail = await getPlatformFeatureDetail(key);
  return detail.feature;
}

async function bulkUpdatePlanFeatureMatrix({ updates = [], changeSummary = '' } = {}, actor, req = null) {
  const entitlementService = require('./saasUsageEntitlementService');
  if (!Array.isArray(updates) || updates.length === 0) {
    const err = new Error('At least one plan update is required.');
    err.statusCode = 400;
    throw err;
  }

  const registry = await entitlementService.getFeatureRegistryList();
  const planIds = updates.map((u) => u.planId).filter((id) => mongoose.Types.ObjectId.isValid(id));
  if (planIds.length !== updates.length) {
    const err = new Error('One or more invalid plan IDs were provided.');
    err.statusCode = 400;
    throw err;
  }

  const existingPlans = await SaasPlan.find({ _id: { $in: planIds } }).lean();
  const planMap = new Map(existingPlans.map((p) => [String(p._id), p]));

  // Pre-validate all updates (dependencies, supportedByCode, and version conflicts) before writing any plan
  for (const item of updates) {
    const existing = planMap.get(String(item.planId));
    if (!existing) {
      const err = new Error(`Subscription plan not found (${item.planId}).`);
      err.statusCode = 404;
      throw err;
    }
    if (item.expectedVersion !== undefined && item.expectedVersion !== null) {
      const curVer = Number(existing.version || 1);
      if (Number(item.expectedVersion) !== curVer) {
        const err = new Error(
          `Plan "${existing.name}" was updated by another administrator (expected v${item.expectedVersion}, current v${curVer}). Please refresh and review.`
        );
        err.statusCode = 409;
        err.code = 'VERSION_CONFLICT';
        throw err;
      }
    }
    const validation = entitlementService.validateFeatureCombination(item.enabledFeatures || [], registry);
    if (!validation.valid) {
      const err = new Error(`${existing.name}: ${validation.errors[0] || 'Invalid feature combination.'}`);
      err.statusCode = 400;
      throw err;
    }
  }

  const updatedPlans = [];
  for (const item of updates) {
    const updated = await saasSubscriptionService.updatePlan(
      item.planId,
      {
        enabledFeatures: item.enabledFeatures,
        expectedVersion: item.expectedVersion,
        changeSummary: String(changeSummary || 'Updated via Platform Feature Management matrix').trim(),
      },
      actor
    );
    updatedPlans.push(updated);
  }

  entitlementService.invalidateEntitlementCache();

  try {
    const { recordFeatureConfigVersion } = require('./platformPhase2Service');
    await recordFeatureConfigVersion({
      scope: 'PLAN_MATRIX',
      affectedPlanIds: updatedPlans.map((p) => p._id),
      previousState: {
        planFeatures: existingPlans.map((p) => ({
          planId: String(p._id),
          enabledFeatures: Array.isArray(p.enabledFeatures) ? p.enabledFeatures : [],
        })),
      },
      newState: {
        planFeatures: updatedPlans.map((p) => ({
          planId: String(p._id),
          enabledFeatures: Array.isArray(p.enabledFeatures) ? p.enabledFeatures : [],
        })),
      },
      reason: String(changeSummary || 'Bulk plan feature matrix update').trim(),
      actorUser: actor,
    });
  } catch (verErr) {
    console.warn('[PO-30] Unable to record plan matrix config version:', verErr.message);
  }

  await recordAuditLog({
    actorUserId: actor?._id,
    actorRole: actor?.role,
    action: 'PLATFORM_PLAN_MATRIX_UPDATED',
    targetEntity: 'SaasPlan',
    targetId: updatedPlans.map((p) => String(p._id)).join(','),
    newState: {
      plansUpdated: updatedPlans.map((p) => ({ id: p._id, name: p.name, version: p.version })),
    },
    reason: String(changeSummary || 'Bulk plan feature matrix update').trim(),
    req,
  });

  const catalog = await getPlatformFeaturesCatalog();
  return { updatedPlans, ...catalog };
}

async function searchFeatureOverrideGyms({ search = '', page = 1, limit = 10 } = {}) {
  const entitlementService = require('./saasUsageEntitlementService');
  const safePage = Math.max(1, parseInt(page, 10) || 1);
  const safeLimit = Math.min(25, Math.max(1, parseInt(limit, 10) || 10));
  const q = String(search || '').trim();

  const filter = {};
  if (q) {
    const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const matchingOwners = await User.find({
      role: { $in: ['ADMIN', 'GYM_OWNER', 'GYM_ADMIN'] },
      $or: [{ name: regex }, { email: regex }],
    })
      .select('tenantId')
      .limit(50)
      .lean();
    const ownerTenantIds = matchingOwners.map((u) => u.tenantId).filter(Boolean);
    filter.$or = [
      { name: regex },
      { slug: regex },
      { city: regex },
      ...(ownerTenantIds.length ? [{ _id: { $in: ownerTenantIds } }] : []),
    ];
  }

  const [total, tenants] = await Promise.all([
    Tenant.countDocuments(filter),
    Tenant.find(filter)
      .select('name slug city status createdAt')
      .sort({ name: 1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  const tenantIds = tenants.map((t) => t._id);
  const subs = tenantIds.length
    ? await SaasSubscription.find({ tenantId: { $in: tenantIds } })
        .sort({ createdAt: -1 })
        .populate('planId', 'name code status')
        .lean()
    : [];

  const subByTenant = new Map();
  for (const s of subs) {
    const tid = String(s.tenantId);
    if (!subByTenant.has(tid)) subByTenant.set(tid, s);
  }

  const now = new Date();
  const gyms = tenants.map((t) => {
    const sub = subByTenant.get(String(t._id)) || null;
    const { granted, restricted } = sub
      ? entitlementService.resolveActiveOverrides(sub.tenantOverrides, now)
      : { granted: new Set(), restricted: new Set() };
    return {
      tenantId: t._id,
      name: t.name,
      slug: t.slug,
      city: t.city || '',
      status: t.status,
      subscriptionStatus: sub?.status || 'NO_SUBSCRIPTION',
      planName: sub?.planId?.name || 'No Plan',
      planCode: sub?.planId?.code || null,
      activeOverridesCount: granted.size + restricted.size,
      grantedCount: granted.size,
      restrictedCount: restricted.size,
    };
  });

  return {
    gyms,
    pagination: {
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function getTenantFeatureOverridesDetail(tenantId) {
  const entitlementService = require('./saasUsageEntitlementService');
  if (!mongoose.Types.ObjectId.isValid(tenantId)) {
    const err = new Error('Invalid gym ID.');
    err.statusCode = 400;
    throw err;
  }

  const [tenant, sub, registryList, settingsDoc, entitlements] = await Promise.all([
    Tenant.findById(tenantId).select('name slug city status subscriptionRef').lean(),
    SaasSubscription.findOne({ tenantId })
      .sort({ createdAt: -1 })
      .populate('planId', 'name code status enabledFeatures disabledFeatures subscriberPolicy')
      .lean(),
    entitlementService.getFeatureRegistryList(),
    PlatformSettings.getSettings(),
    entitlementService.getTenantEntitlements(tenantId, { bypassCache: true }),
  ]);

  if (!tenant) {
    const err = new Error('Gym not found.');
    err.statusCode = 404;
    throw err;
  }

  const now = new Date();
  const globalDisabledSet = new Set(
    Array.isArray(settingsDoc?.featureFlags?.disabledPlatformFeatures)
      ? settingsDoc.featureFlags.disabledPlatformFeatures
      : []
  );
  const plan = sub?.planId || null;
  const useSnapshot =
    sub?.planSnapshot &&
    Array.isArray(sub.planSnapshot.enabledFeatures) &&
    sub.planSnapshot.enabledFeatures.length > 0 &&
    plan?.subscriberPolicy !== 'APPLY_IMMEDIATELY';

  const planFeaturesSet = new Set(
    sub ? (useSnapshot ? sub.planSnapshot.enabledFeatures : plan?.enabledFeatures || []) : []
  );
  const effectiveSet = new Set(entitlements.features || []);
  const { metadataByKey } = sub
    ? entitlementService.resolveActiveOverrides(sub.tenantOverrides, now)
    : { metadataByKey: new Map() };

  const featureMap = new Map(registryList.map((f) => [f.key, f]));

  const rows = registryList.map((f) => {
    const globallyBlocked = f.supportedByCode === false || f.isActive === false || globalDisabledSet.has(f.key);
    const planIncluded = Boolean(sub) && planFeaturesSet.has(f.key);
    const ov = metadataByKey.get(f.key) || null;
    const effectiveEnabled = effectiveSet.has(f.key);

    let blockedReason = '';
    if (!effectiveEnabled) {
      if (tenant.status === 'SUSPENDED') {
        blockedReason = 'Gym account is suspended.';
      } else if (!entitlements.isEntitled) {
        blockedReason = `Subscription status (${entitlements.status}) does not permit access.`;
      } else if (globallyBlocked) {
        blockedReason = f.supportedByCode === false ? 'Not implemented in application code.' : 'Disabled globally.';
      } else if (ov?.status === 'ACTIVE' && ov.mode === 'RESTRICT') {
        blockedReason = ov.reason || 'Restricted by platform override.';
      } else if (
        (planIncluded || (ov?.status === 'ACTIVE' && ov.mode === 'GRANT')) &&
        (f.dependsOn || []).some((dep) => !effectiveSet.has(dep))
      ) {
        const missing = (f.dependsOn || [])
          .filter((dep) => !effectiveSet.has(dep))
          .map((dep) => featureMap.get(dep)?.displayName || dep);
        blockedReason = `Requires: ${missing.join(', ')}`;
      }
    }

    return {
      key: f.key,
      displayName: f.displayName,
      description: f.description,
      category: f.category,
      isSystemCore: Boolean(f.isSystemCore),
      supportedByCode: f.supportedByCode !== false,
      globallyActive: !globallyBlocked,
      dependsOn: f.dependsOn || [],
      planIncluded,
      overrideMode: ov?.mode || 'NONE',
      overrideStatus: ov?.status || 'NONE',
      startsAt: ov?.startsAt || null,
      expiresAt: ov?.expiresAt || null,
      overrideReason: ov?.reason || '',
      effectiveEnabled,
      blockedReason,
    };
  });

  const history = Array.isArray(sub?.featureOverrideHistory)
    ? [...sub.featureOverrideHistory]
        .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0))
        .slice(0, 50)
        .map((h) => ({
          ...h,
          featureName: featureMap.get(h.featureKey)?.displayName || h.featureKey,
        }))
    : [];

  return {
    gym: {
      tenantId: tenant._id,
      name: tenant.name,
      slug: tenant.slug,
      city: tenant.city || '',
      status: tenant.status,
      hasSubscription: Boolean(sub),
      subscriptionStatus: sub?.status || entitlements.status,
      planName: plan?.name || (entitlements.isLegacyUnassigned ? 'Legacy Approved' : 'No Plan'),
      planCode: plan?.code || null,
      isEntitled: entitlements.isEntitled,
      activeOverridesCount: rows.filter((r) => r.overrideStatus === 'ACTIVE' || r.overrideStatus === 'SCHEDULED').length,
      effectiveFeaturesCount: effectiveSet.size,
    },
    features: rows,
    history,
  };
}

async function updateTenantFeatureOverride(
  tenantId,
  { featureKey, mode = 'PLAN_DEFAULT', reason = '', startsAt = null, expiresAt = null } = {},
  actor = null,
  req = null
) {
  const entitlementService = require('./saasUsageEntitlementService');
  if (!mongoose.Types.ObjectId.isValid(tenantId)) {
    const err = new Error('Invalid gym ID.');
    err.statusCode = 400;
    throw err;
  }

  const key = String(featureKey || '').toUpperCase().trim();
  const normalizedMode = String(mode || 'PLAN_DEFAULT').toUpperCase().trim();
  if (!['PLAN_DEFAULT', 'GRANT', 'RESTRICT'].includes(normalizedMode)) {
    const err = new Error('Invalid override mode. Use PLAN_DEFAULT, GRANT, or RESTRICT.');
    err.statusCode = 400;
    throw err;
  }

  const trimmedReason = String(reason || '').trim();
  if (normalizedMode !== 'PLAN_DEFAULT' && trimmedReason.length < 3) {
    const err = new Error('A brief reason (at least 3 characters) is required for feature overrides.');
    err.statusCode = 400;
    throw err;
  }

  const [tenant, sub, registryList, settingsDoc] = await Promise.all([
    Tenant.findById(tenantId).lean(),
    SaasSubscription.findOne({ tenantId }).sort({ createdAt: -1 }).populate('planId'),
    entitlementService.getFeatureRegistryList(),
    PlatformSettings.getSettings(),
  ]);

  if (!tenant) {
    const err = new Error('Gym not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!sub) {
    const err = new Error('This gym does not have a subscription record yet. Assign a subscription plan first.');
    err.statusCode = 400;
    throw err;
  }

  const featureDef = registryList.find((f) => f.key === key);
  if (!featureDef) {
    const err = new Error('Feature not found.');
    err.statusCode = 404;
    throw err;
  }

  const globalDisabledSet = new Set(
    Array.isArray(settingsDoc?.featureFlags?.disabledPlatformFeatures)
      ? settingsDoc.featureFlags.disabledPlatformFeatures
      : []
  );

  if (normalizedMode === 'GRANT') {
    if (featureDef.supportedByCode === false || featureDef.isActive === false || globalDisabledSet.has(key)) {
      const err = new Error(`${featureDef.displayName} is globally disabled or unavailable and cannot be granted.`);
      err.statusCode = 400;
      throw err;
    }
  }
  if (normalizedMode === 'RESTRICT' && featureDef.isSystemCore) {
    const err = new Error(`${featureDef.displayName} is a protected core capability and cannot be restricted.`);
    err.statusCode = 400;
    throw err;
  }

  const parsedStart = startsAt ? new Date(startsAt) : null;
  const parsedExpiry = expiresAt ? new Date(expiresAt) : null;
  if (parsedStart && Number.isNaN(parsedStart.getTime())) {
    const err = new Error('Invalid start date.');
    err.statusCode = 400;
    throw err;
  }
  if (parsedExpiry && Number.isNaN(parsedExpiry.getTime())) {
    const err = new Error('Invalid expiration date.');
    err.statusCode = 400;
    throw err;
  }
  if (parsedExpiry && parsedExpiry.getTime() <= Date.now()) {
    const err = new Error('Expiration date must be in the future.');
    err.statusCode = 400;
    throw err;
  }
  if (parsedStart && parsedExpiry && parsedExpiry.getTime() <= parsedStart.getTime()) {
    const err = new Error('Expiration date must be after the start date.');
    err.statusCode = 400;
    throw err;
  }

  const now = new Date();
  const currentEntries = Array.isArray(sub.tenantOverrides?.featureOverrides)
    ? sub.tenantOverrides.featureOverrides.map((e) => (typeof e.toObject === 'function' ? e.toObject() : { ...e }))
    : [];
  const prevEntry = currentEntries.find((e) => String(e.featureKey).toUpperCase() === key) || null;
  const nextEntries = currentEntries.filter((e) => String(e.featureKey).toUpperCase() !== key);

  if (normalizedMode !== 'PLAN_DEFAULT') {
    nextEntries.push({
      featureKey: key,
      mode: normalizedMode,
      reason: trimmedReason,
      startsAt: parsedStart,
      expiresAt: parsedExpiry,
      createdBy: prevEntry?.createdBy || actor?._id || null,
      updatedBy: actor?._id || null,
      createdAt: prevEntry?.createdAt || now,
      updatedAt: now,
    });
  }

  // Validate dependency consistency against the resulting effective feature set
  const plan = sub.planId || {};
  const useSnapshot =
    sub.planSnapshot &&
    Array.isArray(sub.planSnapshot.enabledFeatures) &&
    sub.planSnapshot.enabledFeatures.length > 0 &&
    plan.subscriberPolicy !== 'APPLY_IMMEDIATELY';
  const baseFeatures = useSnapshot ? sub.planSnapshot.enabledFeatures : (plan.enabledFeatures || []);
  const { granted, restricted } = entitlementService.resolveActiveOverrides(
    { featureOverrides: nextEntries },
    now
  );
  const candidateSet = new Set([...baseFeatures, ...granted]);
  for (const r of restricted) candidateSet.delete(r);

  if (normalizedMode === 'GRANT') {
    for (const dep of featureDef.dependsOn || []) {
      if (!candidateSet.has(dep)) {
        const depDef = registryList.find((f) => f.key === dep);
        const err = new Error(
          `Cannot grant ${featureDef.displayName} because required dependency "${depDef?.displayName || dep}" is not enabled for this gym.`
        );
        err.statusCode = 400;
        throw err;
      }
    }
  }
  if (normalizedMode === 'RESTRICT') {
    const blockingDependents = registryList.filter(
      (f) => candidateSet.has(f.key) && (f.dependsOn || []).includes(key)
    );
    if (blockingDependents.length > 0) {
      const err = new Error(
        `Cannot restrict ${featureDef.displayName} while dependent feature(s) are enabled: ${blockingDependents
          .map((d) => d.displayName)
          .join(', ')}.`
      );
      err.statusCode = 400;
      throw err;
    }
  }

  const prevTenantOverridesSnapshot = JSON.parse(
    JSON.stringify(sub.tenantOverrides || { customLimits: null, enabledFeatures: [], disabledFeatures: [], featureOverrides: [] })
  );

  sub.tenantOverrides = {
    ...(sub.tenantOverrides || {}),
    customLimits: sub.tenantOverrides?.customLimits || null,
    enabledFeatures: Array.from(granted),
    disabledFeatures: Array.from(restricted),
    featureOverrides: nextEntries,
  };

  const prevAccess = prevEntry ? `${prevEntry.mode}` : 'PLAN_DEFAULT';
  const newAccess = normalizedMode === 'PLAN_DEFAULT' ? 'PLAN_DEFAULT' : normalizedMode;
  const historyAction =
    normalizedMode === 'PLAN_DEFAULT'
      ? 'REMOVED'
      : prevEntry
        ? 'UPDATED'
        : normalizedMode === 'GRANT'
          ? 'GRANTED'
          : 'RESTRICTED';

  sub.featureOverrideHistory = sub.featureOverrideHistory || [];
  sub.featureOverrideHistory.push({
    featureKey: key,
    action: historyAction,
    previousAccess: prevAccess,
    newAccess,
    reason: trimmedReason || 'Restored to subscription plan default',
    actorUserId: actor?._id || null,
    actorName: actor?.name || 'Platform Admin',
    startsAt: parsedStart,
    expiresAt: parsedExpiry,
    timestamp: now,
  });

  sub.markModified('tenantOverrides');
  sub.markModified('featureOverrideHistory');
  await sub.save();

  entitlementService.invalidateEntitlementCache(tenantId);

  try {
    const { recordFeatureConfigVersion } = require('./platformPhase2Service');
    await recordFeatureConfigVersion({
      scope: 'TENANT_OVERRIDE',
      featureKey: key,
      tenantId,
      previousState: { tenantOverrides: prevTenantOverridesSnapshot },
      newState: { tenantOverrides: JSON.parse(JSON.stringify(sub.tenantOverrides)) },
      affectedGymsCount: 1,
      reason: trimmedReason || 'Restored to subscription plan default',
      actorUser: actor,
    });
  } catch (verErr) {
    console.warn('[PO-30] Unable to record tenant override config version:', verErr.message);
  }

  await recordAuditLog({
    actorUserId: actor?._id,
    actorRole: actor?.role,
    action: `GYM_FEATURE_OVERRIDE_${historyAction}`,
    targetEntity: 'GymFeatureOverride',
    targetId: String(tenantId),
    previousState: { featureKey: key, access: prevAccess },
    newState: { featureKey: key, access: newAccess, startsAt: parsedStart, expiresAt: parsedExpiry },
    reason: trimmedReason || 'Restored to subscription plan default',
    metadata: { featureKey: key, tenantId: String(tenantId), tenantName: tenant.name },
    req,
  });

  return getTenantFeatureOverridesDetail(tenantId);
}

module.exports = {
  recordAuditLog,
  platformLogin,
  getPlatformDashboard,
  listTenants,
  exportTenantsCsv,
  getTenantFullOverview,
  createTenant,
  resendTenantOwnerInvitation,
  updateTenant,
  updateTenantStatus,
  restoreArchivedTenant,
  completeTenantOnboarding,
  listPlatformBillingPayments,
  listPlatformBillingInvoices,
  getRevenueReport,
  exportRevenueCsv,
  exportDashboardCsv,
  listGlobalDeviceFleet,
  getFleetDeviceDetail,
  queueFleetDeviceCommand,
  retryFleetCommand,
  enableFleetDevice,
  disableFleetDevice,
  revokeFleetBridge,
  listPlatformUsers,
  createPlatformUser,
  updatePlatformUser,
  listUserSessions,
  revokeUserSessions,
  resetUserMfa,
  getOnboardingOverview,
  retryOnboardingProvisioning,
  sendPlatformAnnouncement,
  listAnnouncements,
  updateAnnouncement,
  publishAnnouncement,
  cancelScheduledAnnouncement,
  duplicateAnnouncement,
  archiveAnnouncement,
  restoreAnnouncement,
  deleteAnnouncement,
  listAuditLogs,
  exportAuditLogsCsv,
  listSecurityActivity,
  exportSecurityActivityCsv,
  getSystemHealth,
  getPlatformSettings,
  getPlatformSettingsWithWorkspace,
  updatePlatformSettings,
  getPublicBranding,
  testPlatformIntegration,
  getPlatformSettingsHistory,
  startSupportAccess,
  revokeSupportAccess,
  listActiveSupportAccess,
  getPlatformFeaturesCatalog,
  getPlatformFeatureDetail,
  updatePlatformFeature,
  updatePlatformFeatureStatus,
  bulkUpdatePlanFeatureMatrix,
  searchFeatureOverrideGyms,
  getTenantFeatureOverridesDetail,
  updateTenantFeatureOverride,
};
