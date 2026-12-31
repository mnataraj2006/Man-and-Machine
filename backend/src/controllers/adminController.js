const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const TrainerProfile = require('../models/TrainerProfile');
const Branch = require('../models/Branch');
const Membership = require('../models/Membership');
const MembershipPlan = require('../models/MembershipPlan');
const Attendance = require('../models/Attendance');
const Payment = require('../models/Payment');
const WorkoutPlan = require('../models/WorkoutPlan');
const WorkoutSession = require('../models/WorkoutSession');
const ProgressRecord = require('../models/ProgressRecord');
const Notification = require('../models/Notification');
const Enquiry = require('../models/Enquiry');
const Exercise = require('../models/Exercise');
const TrainerBooking = require('../models/TrainerBooking');
const TrainingAppointment = require('../models/TrainingAppointment');
const Invoice = require('../models/Invoice');
const Employee = require('../models/Employee');
const BiometricDevice = require('../models/BiometricDevice');
const financeService = require('../services/financeService');
const biometricDeviceService = require('../services/biometricDeviceService');
const notificationService = require('../services/notificationService');
const { assertWithinPlanLimit, assertFeatureEntitled, releaseReservedSlot } = require('../services/saasUsageEntitlementService');
const {
  processTrainerPhotoBuffer,
  saveProcessedTrainerPhoto,
  deleteStoredTrainerPhoto,
  emptyProfilePhoto,
  serializeTrainerPhoto,
} = require('../services/trainerPhotoService');
const { generateSecureToken, hashToken, getFrontendBaseUrl } = require('../utils/tokenUtils');
const { sendTrainerInvitation, sendClientInvitation, sendPasswordResetEmail, sendAnnouncementEmail, isEmailConfigured } = require('../utils/emailService');
const { normalizeIndianPhone } = require('../utils/phone');
const dashboardCache = require('../utils/dashboardCache');
const { parsePagination, buildPaginationMeta, escapeRegex } = require('../utils/pagination');
const { logSecurityEvent } = require('../utils/securityAudit');
const {
  getTenantId,
  requireTenantId,
  getTenantFilter,
  assertSameTenant,
  assertBranchBelongsToTenant,
} = require('../utils/tenantContext');
const {
  acquireUserPurchaseLock,
  releaseUserPurchaseLock,
  runWithOptionalTransaction,
  syncClientProfileMembership,
  resolveMembershipPlanPricing,
} = require('../utils/membershipSync');
const {
  evaluateMembershipValidity,
  getTodayBoundariesInTz,
  resolveTimezone,
  getDatePartsInTz,
  startOfDayInTz,
  endOfDayInTz,
  addDaysToDateStr,
  daysBetweenDateStrs,
  calculateExpiryDateStr,
} = require('../services/membershipValidityService');
const { resolveMembershipFinancials } = require('../services/membershipFinancialService');
const {
  syncMemberBiometricAccessOnMembershipChange,
  getMemberBiometricAccessSummary,
} = require('../services/biometricAccessControlService');
const PlatformAuditLog = require('../models/PlatformAuditLog');

// Helper to construct branch query filter
const getBranchFilter = (branchId) => {
  if (!branchId || branchId === 'ALL' || branchId === 'all') return {};
  if (mongoose.Types.ObjectId.isValid(branchId)) return { branchId };
  return {};
};

const enforceAdminBranchAccess = (reqUser, targetBranchId, requestedBranchId = null) => {
  const adminBranchId = reqUser?.branchId?._id || reqUser?.branchId || null;
  if (adminBranchId && targetBranchId && String(adminBranchId) !== String(targetBranchId)) {
    const err = new Error('Access denied: trainer belongs to a different branch.');
    err.statusCode = 403;
    throw err;
  }
  if (
    requestedBranchId &&
    requestedBranchId !== 'ALL' &&
    requestedBranchId !== 'all' &&
    mongoose.Types.ObjectId.isValid(requestedBranchId) &&
    targetBranchId &&
    String(requestedBranchId) !== String(targetBranchId)
  ) {
    const err = new Error('Branch mismatch: trainer does not belong to the selected branch.');
    err.statusCode = 403;
    throw err;
  }
};

// Asia/Kolkata (IST: UTC+5:30) Date Boundary Helpers
const getKolkataDateParts = (date = new Date()) => {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.format(date); // YYYY-MM-DD
  const [year, month, day] = parts.split('-').map(Number);
  return { year, month, day, dateStr: parts };
};

const getKolkataStartOfToday = () => {
  const { dateStr } = getKolkataDateParts();
  return new Date(`${dateStr}T00:00:00+05:30`);
};

const getKolkataEndOfToday = () => {
  const { dateStr } = getKolkataDateParts();
  return new Date(`${dateStr}T23:59:59.999+05:30`);
};

const getKolkataStartOfMonth = (offsetMonths = 0) => {
  const { year, month } = getKolkataDateParts();
  let targetMonth = month - offsetMonths;
  let targetYear = year;
  while (targetMonth < 1) {
    targetMonth += 12;
    targetYear -= 1;
  }
  const mStr = String(targetMonth).padStart(2, '0');
  return new Date(`${targetYear}-${mStr}-01T00:00:00+05:30`);
};

const getKolkataEndOfMonth = (offsetMonths = 0) => {
  const { year, month } = getKolkataDateParts();
  let nextMonth = month - offsetMonths + 1;
  let nextYear = year;
  while (nextMonth < 1) {
    nextMonth += 12;
    nextYear -= 1;
  }
  while (nextMonth > 12) {
    nextMonth -= 12;
    nextYear += 1;
  }
  const mStr = String(nextMonth).padStart(2, '0');
  const nextStart = new Date(`${nextYear}-${mStr}-01T00:00:00+05:30`);
  return new Date(nextStart.getTime() - 1);
};

// Helper for date range filter
const getDateRangeFilter = (range, startDate, endDate, dateField = 'createdAt') => {
  const now = new Date();
  let filter = {};

  if (range === 'today') {
    const startOfToday = getKolkataStartOfToday();
    filter[dateField] = { $gte: startOfToday };
  } else if (range === '7days') {
    const past7 = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    filter[dateField] = { $gte: past7 };
  } else if (range === '30days') {
    const past30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    filter[dateField] = { $gte: past30 };
  } else if (range === 'thisMonth') {
    const startOfMonth = getKolkataStartOfMonth(0);
    filter[dateField] = { $gte: startOfMonth };
  } else if (range === 'lastMonth') {
    const startOfLastMonth = getKolkataStartOfMonth(1);
    const endOfLastMonth = getKolkataEndOfMonth(1);
    filter[dateField] = { $gte: startOfLastMonth, $lte: endOfLastMonth };
  } else if (range === 'custom' && (startDate || endDate)) {
    filter[dateField] = {};
    if (startDate) filter[dateField].$gte = new Date(startDate);
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      filter[dateField].$lte = end;
    }
  }

  return filter;
};

// ==========================================
// 1. DASHBOARD & KPIS
// ==========================================

const resolveDashboardRangeWindow = (range = 'thisMonth', startDate = null, endDate = null) => {
  const { dateStr: todayStr } = getKolkataDateParts();
  const addDaysStr = (str, delta) => {
    const d = new Date(`${str}T12:00:00+05:30`);
    d.setUTCDate(d.getUTCDate() + delta);
    return getKolkataDateParts(d).dateStr;
  };
  const toStart = (str) => new Date(`${str}T00:00:00+05:30`);
  const toEnd = (str) => new Date(`${str}T23:59:59.999+05:30`);

  if (range === 'today') {
    const prevStr = addDaysStr(todayStr, -1);
    return {
      key: 'today',
      label: 'Today',
      startStr: todayStr,
      endStr: todayStr,
      start: toStart(todayStr),
      end: toEnd(todayStr),
      prevStart: toStart(prevStr),
      prevEnd: toEnd(prevStr),
      prevLabel: 'vs yesterday',
      attendanceDays: 7,
    };
  }
  if (range === '7days') {
    const startStr = addDaysStr(todayStr, -6);
    const prevEndStr = addDaysStr(startStr, -1);
    const prevStartStr = addDaysStr(prevEndStr, -6);
    return {
      key: '7days',
      label: 'Last 7 Days',
      startStr,
      endStr: todayStr,
      start: toStart(startStr),
      end: toEnd(todayStr),
      prevStart: toStart(prevStartStr),
      prevEnd: toEnd(prevEndStr),
      prevLabel: 'vs prior 7 days',
      attendanceDays: 7,
    };
  }
  if (range === '30days') {
    const startStr = addDaysStr(todayStr, -29);
    const prevEndStr = addDaysStr(startStr, -1);
    const prevStartStr = addDaysStr(prevEndStr, -29);
    return {
      key: '30days',
      label: 'Last 30 Days',
      startStr,
      endStr: todayStr,
      start: toStart(startStr),
      end: toEnd(todayStr),
      prevStart: toStart(prevStartStr),
      prevEnd: toEnd(prevEndStr),
      prevLabel: 'vs prior 30 days',
      attendanceDays: 14,
    };
  }
  if (range === 'lastMonth') {
    const start = getKolkataStartOfMonth(1);
    const end = getKolkataEndOfMonth(1);
    const prevStart = getKolkataStartOfMonth(2);
    const prevEnd = getKolkataEndOfMonth(2);
    return {
      key: 'lastMonth',
      label: 'Last Month',
      startStr: getKolkataDateParts(start).dateStr,
      endStr: getKolkataDateParts(end).dateStr,
      start,
      end,
      prevStart,
      prevEnd,
      prevLabel: 'vs prior month',
      attendanceDays: 14,
    };
  }
  if (range === 'custom' && startDate && endDate) {
    const sStr = String(startDate).slice(0, 10);
    const eStr = String(endDate).slice(0, 10);
    const start = toStart(sStr);
    const end = toEnd(eStr);
    const spanDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000));
    const prevEndStr = addDaysStr(sStr, -1);
    const prevStartStr = addDaysStr(prevEndStr, -(spanDays - 1));
    return {
      key: 'custom',
      label: `${sStr} to ${eStr}`,
      startStr: sStr,
      endStr: eStr,
      start,
      end,
      prevStart: toStart(prevStartStr),
      prevEnd: toEnd(prevEndStr),
      prevLabel: 'vs prior period',
      attendanceDays: Math.min(30, Math.max(7, spanDays)),
    };
  }

  // Default: thisMonth
  const start = getKolkataStartOfMonth(0);
  const end = getKolkataEndOfMonth(0);
  const prevStart = getKolkataStartOfMonth(1);
  const prevEnd = getKolkataEndOfMonth(1);
  return {
    key: 'thisMonth',
    label: 'This Month',
    startStr: getKolkataDateParts(start).dateStr,
    endStr: getKolkataDateParts(end).dateStr,
    start,
    end,
    prevStart,
    prevEnd,
    prevLabel: 'vs last month',
    attendanceDays: 7,
  };
};

const hasFinancialViewAccess = (reqUser) => {
  if (!reqUser) return false;
  if (['GYM_OWNER', 'ADMIN', 'GYM_ADMIN'].includes(reqUser.role)) return true;
  const perms = reqUser.effectivePermissions || reqUser.customRole?.permissions || [];
  if (!Array.isArray(perms)) return false;
  return (
    perms.includes('*') ||
    perms.includes('finance.view') ||
    perms.includes('payments.view') ||
    perms.includes('reports.view')
  );
};

const resolveMemberDisplay = (doc) => {
  const cp = doc?.clientProfileId && typeof doc.clientProfileId === 'object' ? doc.clientProfileId : null;
  const u = doc?.userId && typeof doc.userId === 'object' ? doc.userId : null;
  const rawName = (cp?.name || u?.name || '').trim();
  const memberCode = cp?.clientId || cp?.legacyMemberId || (cp?._id ? String(cp._id).slice(-6).toUpperCase() : u?._id ? String(u._id).slice(-6).toUpperCase() : '');
  const clientProfileId = cp?._id ? String(cp._id) : null;
  const userId = u?._id ? String(u._id) : null;
  const isGenericOrMissing = !rawName || rawName.toLowerCase() === 'athlete' || rawName.toLowerCase() === 'client';
  const displayName = !isGenericOrMissing
    ? rawName
    : memberCode
      ? `Unnamed Member (${memberCode})`
      : 'Unnamed Member';
  return {
    memberName: displayName,
    memberCode,
    hasMissingName: isGenericOrMissing,
    clientProfileId,
    userId,
    phone: cp?.phone || u?.phone || '',
    email: cp?.email || u?.email || '',
  };
};

const getDashboardOverview = async (req, res, next) => {
  try {
    const { branchId: reqBranchId, range = 'thisMonth', startDate = null, endDate = null } = req.query;
    const tenantId = getTenantId(req);
    const tenantFilter = getTenantFilter(req);

    // Enforce branch-scoped staff authorization
    const userBranchId = req.user?.branchId?._id || req.user?.branchId || null;
    const branchId = userBranchId ? String(userBranchId) : reqBranchId || 'ALL';

    if (branchId && branchId !== 'ALL' && branchId !== 'all' && mongoose.Types.ObjectId.isValid(branchId) && tenantId) {
      await assertBranchBelongsToTenant(branchId, tenantId);
    }

    const canViewFinance = hasFinancialViewAccess(req.user);
    const rangeWindow = resolveDashboardRangeWindow(range, startDate, endDate);
    const cacheKey = `admin:dashboard:${tenantId || 'GLOBAL'}:${branchId}:${rangeWindow.key}:${rangeWindow.startStr}:${rangeWindow.endStr}:${canViewFinance ? 'fin' : 'nofin'}`;

    const payload = await dashboardCache.getOrSetCached(cacheKey, 45000, async () => {
      const rawBranchFilter = getBranchFilter(branchId);
      const branchFilter = { ...tenantFilter, ...rawBranchFilter };
      const aggTenantFilter = tenantFilter.tenantId
        ? { tenantId: new mongoose.Types.ObjectId(String(tenantFilter.tenantId)) }
        : tenantFilter;
      const aggOnlyBranchFilter = rawBranchFilter.branchId
        ? { branchId: new mongoose.Types.ObjectId(rawBranchFilter.branchId) }
        : {};
      const aggBranchFilter = {
        ...aggTenantFilter,
        ...aggOnlyBranchFilter,
      };

      const now = new Date();
      const startOfToday = getKolkataStartOfToday();
      const endOfToday = getKolkataEndOfToday();
      const tomorrowBase = new Date(startOfToday.getTime() + 86400000);
      const tomorrowStr = getKolkataDateParts(tomorrowBase).dateStr;
      const startOfTomorrow = new Date(`${tomorrowStr}T00:00:00+05:30`);
      const endOfTomorrow = new Date(`${tomorrowStr}T23:59:59.999+05:30`);
      const in7Days = new Date(endOfToday.getTime() + 7 * 86400000);
      const sixMonthsStart = getKolkataStartOfMonth(5);

      const attDays = rangeWindow.attendanceDays || 7;
      const attStartBase = new Date(startOfToday.getTime() - (attDays - 1) * 86400000);
      const attStartStr = getKolkataDateParts(attStartBase).dateStr;
      const attRangeStart = new Date(`${attStartStr}T00:00:00+05:30`);

      const { getOperationalMemberScope } = require('../services/memberStatsService');
      const dashMemberScope = await getOperationalMemberScope({
        tenantId: req.tenantId || null,
        branchId: aggOnlyBranchFilter.branchId || null,
      });
      const validMemberOwnerMatch =
        dashMemberScope.validUserIds.length > 0 || dashMemberScope.validProfileIds.length > 0
          ? {
              $or: [
                ...(dashMemberScope.validUserIds.length > 0 ? [{ userId: { $in: dashMemberScope.validUserIds } }] : []),
                ...(dashMemberScope.validProfileIds.length > 0 ? [{ clientProfileId: { $in: dashMemberScope.validProfileIds } }] : []),
              ],
            }
          : { _id: null };

      const [
        clientProfileAgg,
        trainerAgg,
        activeEmployees,
        membershipFacetAgg,
        paymentFacetAgg,
        attendanceFacetAgg,
        financeSummary,
        biometricHealth,
        newEnquiries,
        branches,
        recentClients,
        recentMemberships,
        recentPayments,
        recentAttendances,
        recentDevices,
        expiringIn7DaysRaw,
        expiredListRaw,
        pendingPaymentsAlerts,
      ] = await Promise.all([
        ClientProfile.aggregate([
          { $match: { ...aggTenantFilter, isDeleted: { $ne: true } } },
          { $project: { branchId: 1, status: 1, createdAt: 1 } },
          {
            $facet: {
              totalMembers: [{ $match: aggOnlyBranchFilter }, { $count: 'count' }],
              activeProfiles: [{ $match: { ...aggOnlyBranchFilter, status: 'ACTIVE' } }, { $count: 'count' }],
              suspendedProfiles: [{ $match: { ...aggOnlyBranchFilter, status: 'SUSPENDED' } }, { $count: 'count' }],
              todayRegistrations: [
                { $match: { ...aggOnlyBranchFilter, createdAt: { $gte: startOfToday, $lte: endOfToday } } },
                { $count: 'count' },
              ],
              periodRegistrations: [
                { $match: { ...aggOnlyBranchFilter, createdAt: { $gte: rangeWindow.start, $lte: rangeWindow.end } } },
                { $count: 'count' },
              ],
              branchClientAgg: [{ $group: { _id: '$branchId', count: { $sum: 1 } } }],
            },
          },
        ]),
        User.aggregate([
          { $match: { ...aggBranchFilter, role: 'TRAINER' } },
          { $project: { status: 1 } },
          {
            $facet: {
              totalTrainers: [{ $count: 'count' }],
              activeTrainers: [{ $match: { status: 'ACTIVE' } }, { $count: 'count' }],
            },
          },
        ]),
        Employee.countDocuments({ ...branchFilter, employmentStatus: 'ACTIVE', isDeleted: { $ne: true } }),
        Membership.aggregate([
          { $match: { ...aggTenantFilter, ...validMemberOwnerMatch } },
          { $project: { clientProfileId: 1, userId: 1, branchId: 1, status: 1, startDate: 1, expiryDate: 1, createdAt: 1, renewedFrom: 1 } },
          {
            $facet: {
              activeMemberIds: [
                {
                  $match: {
                    ...aggOnlyBranchFilter,
                    $or: [{ clientProfileId: { $ne: null } }, { userId: { $ne: null } }],
                    status: 'ACTIVE',
                    startDate: { $lte: endOfToday },
                    expiryDate: { $gte: now },
                  },
                },
                { $group: { _id: { $ifNull: ['$clientProfileId', '$userId'] } } },
              ],
              expiredMemberIds: [
                {
                  $match: {
                    ...aggOnlyBranchFilter,
                    $and: [
                      { $or: [{ clientProfileId: { $ne: null } }, { userId: { $ne: null } }] },
                      { $or: [{ status: 'EXPIRED' }, { status: 'ACTIVE', expiryDate: { $lt: now } }] },
                    ],
                  },
                },
                { $group: { _id: { $ifNull: ['$clientProfileId', '$userId'] } } },
              ],
              allMembershipMemberIds: [
                {
                  $match: {
                    ...aggOnlyBranchFilter,
                    $or: [{ clientProfileId: { $ne: null } }, { userId: { $ne: null } }],
                  },
                },
                { $group: { _id: { $ifNull: ['$clientProfileId', '$userId'] } } },
              ],
              periodNewMemberships: [
                {
                  $match: {
                    ...aggOnlyBranchFilter,
                    createdAt: { $gte: rangeWindow.start, $lte: rangeWindow.end },
                    $or: [{ renewedFrom: null }, { renewedFrom: { $exists: false } }],
                  },
                },
                { $count: 'count' },
              ],
              periodRenewals: [
                {
                  $match: {
                    ...aggOnlyBranchFilter,
                    createdAt: { $gte: rangeWindow.start, $lte: rangeWindow.end },
                    renewedFrom: { $ne: null },
                  },
                },
                { $count: 'count' },
              ],
              expiringTodayCount: [
                { $match: { ...aggOnlyBranchFilter, status: 'ACTIVE', expiryDate: { $gte: startOfToday, $lte: endOfToday } } },
                { $count: 'count' },
              ],
              expiringTomorrowCount: [
                { $match: { ...aggOnlyBranchFilter, status: 'ACTIVE', expiryDate: { $gte: startOfTomorrow, $lte: endOfTomorrow } } },
                { $count: 'count' },
              ],
              expiring7DaysCount: [
                { $match: { ...aggOnlyBranchFilter, status: 'ACTIVE', expiryDate: { $gte: startOfToday, $lte: in7Days } } },
                { $count: 'count' },
              ],
              branchActiveAgg: [
                { $match: { status: 'ACTIVE', startDate: { $lte: endOfToday }, expiryDate: { $gte: now } } },
                { $group: { _id: '$branchId', count: { $sum: 1 } } },
              ],
              membershipDistAgg: [
                { $match: aggOnlyBranchFilter },
                {
                  $project: {
                    effectiveStatus: {
                      $cond: [
                        { $and: [{ $eq: ['$status', 'ACTIVE'] }, { $lt: ['$expiryDate', now] }] },
                        'EXPIRED',
                        '$status',
                      ],
                    },
                  },
                },
                { $group: { _id: '$effectiveStatus', count: { $sum: 1 } } },
              ],
            },
          },
        ]),
        Payment.aggregate([
          { $match: aggTenantFilter },
          { $project: { branchId: 1, status: 1, date: 1, amount: 1 } },
          {
            $facet: {
              prevPeriodCollections: [
                { $match: { ...aggOnlyBranchFilter, status: 'PAID', date: { $gte: rangeWindow.prevStart, $lte: rangeWindow.prevEnd } } },
                { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
              ],
              revenueChartAgg: [
                { $match: { ...aggOnlyBranchFilter, status: 'PAID', date: { $gte: sixMonthsStart } } },
                {
                  $group: {
                    _id: {
                      year: { $year: { date: '$date', timezone: 'Asia/Kolkata' } },
                      month: { $month: { date: '$date', timezone: 'Asia/Kolkata' } },
                    },
                    revenue: { $sum: { $ifNull: ['$amount', 0] } },
                  },
                },
              ],
              branchRevAgg: [
                { $match: { status: 'PAID', date: { $gte: rangeWindow.start, $lte: rangeWindow.end } } },
                { $group: { _id: '$branchId', total: { $sum: { $ifNull: ['$amount', 0] } } } },
              ],
            },
          },
        ]),
        Attendance.aggregate([
          { $match: { ...aggTenantFilter, date: { $gte: attRangeStart } } },
          {
            $project: {
              branchId: 1,
              subjectType: 1,
              eventType: 1,
              clientProfileId: 1,
              userId: 1,
              date: 1,
              checkInTime: 1,
              checkOutTime: 1,
              eventTime: 1,
            },
          },
          {
            $facet: {
              todayUniqueMembers: [
                {
                  $match: {
                    ...aggOnlyBranchFilter,
                    date: { $gte: startOfToday, $lte: endOfToday },
                    $and: [
                      { $or: [{ subjectType: 'CLIENT' }, { subjectType: { $exists: false } }] },
                      { $or: [{ eventType: 'CHECK_IN' }, { eventType: { $exists: false } }, { eventType: 'UNKNOWN' }] },
                    ],
                  },
                },
                { $group: { _id: { $ifNull: ['$clientProfileId', { $ifNull: ['$userId', '$_id'] }] } } },
                { $count: 'count' },
              ],
              todayCheckInEvents: [
                {
                  $match: {
                    ...aggOnlyBranchFilter,
                    date: { $gte: startOfToday, $lte: endOfToday },
                    $and: [
                      { $or: [{ subjectType: 'CLIENT' }, { subjectType: { $exists: false } }] },
                      { $or: [{ eventType: 'CHECK_IN' }, { eventType: { $exists: false } }, { eventType: 'UNKNOWN' }] },
                    ],
                  },
                },
                { $count: 'count' },
              ],
              todayCheckOutEvents: [
                {
                  $match: {
                    ...aggOnlyBranchFilter,
                    date: { $gte: startOfToday, $lte: endOfToday },
                    $and: [
                      { $or: [{ subjectType: 'CLIENT' }, { subjectType: { $exists: false } }] },
                      { $or: [{ eventType: 'CHECK_OUT' }, { checkOutTime: { $ne: null } }] },
                    ],
                  },
                },
                { $count: 'count' },
              ],
              todayEmployeeCheckIns: [
                {
                  $match: {
                    ...aggOnlyBranchFilter,
                    date: { $gte: startOfToday, $lte: endOfToday },
                    subjectType: 'EMPLOYEE',
                  },
                },
                { $group: { _id: { $ifNull: ['$userId', '$_id'] } } },
                { $count: 'count' },
              ],
              peakHoursToday: [
                {
                  $match: {
                    ...aggOnlyBranchFilter,
                    date: { $gte: startOfToday, $lte: endOfToday },
                    $or: [{ subjectType: 'CLIENT' }, { subjectType: { $exists: false } }],
                  },
                },
                {
                  $group: {
                    _id: { $hour: { date: { $ifNull: ['$eventTime', { $ifNull: ['$checkInTime', '$date'] }] }, timezone: 'Asia/Kolkata' } },
                    count: { $sum: 1 },
                  },
                },
                { $sort: { _id: 1 } },
              ],
              todayLatestPerMember: [
                {
                  $match: {
                    ...aggOnlyBranchFilter,
                    date: { $gte: startOfToday, $lte: endOfToday },
                    $or: [{ subjectType: 'CLIENT' }, { subjectType: { $exists: false } }],
                  },
                },
                { $sort: { eventTime: -1, checkInTime: -1, _id: -1 } },
                {
                  $group: {
                    _id: { $ifNull: ['$clientProfileId', { $ifNull: ['$userId', '$_id'] }] },
                    latestEventType: { $first: '$eventType' },
                    latestCheckOutTime: { $first: '$checkOutTime' },
                  },
                },
                {
                  $match: {
                    latestEventType: { $ne: 'CHECK_OUT' },
                    latestCheckOutTime: null,
                  },
                },
                { $count: 'count' },
              ],
              dailyAttendanceAgg: [
                {
                  $match: {
                    ...aggOnlyBranchFilter,
                    date: { $gte: attRangeStart, $lte: endOfToday },
                    $or: [{ subjectType: 'CLIENT' }, { subjectType: { $exists: false } }],
                  },
                },
                {
                  $group: {
                    _id: {
                      dateStr: { $dateToString: { format: '%Y-%m-%d', date: '$date', timezone: 'Asia/Kolkata' } },
                      memberId: { $ifNull: ['$clientProfileId', { $ifNull: ['$userId', '$_id'] }] },
                    },
                    checkIns: {
                      $sum: {
                        $cond: [{ $ne: ['$eventType', 'CHECK_OUT'] }, 1, 0],
                      },
                    },
                    checkOuts: {
                      $sum: {
                        $cond: [{ $or: [{ $eq: ['$eventType', 'CHECK_OUT'] }, { $ne: ['$checkOutTime', null] }] }, 1, 0],
                      },
                    },
                  },
                },
                {
                  $group: {
                    _id: '$_id.dateStr',
                    uniqueMembers: { $sum: { $cond: [{ $gt: ['$checkIns', 0] }, 1, 0] } },
                    checkInEvents: { $sum: '$checkIns' },
                    checkOutEvents: { $sum: '$checkOuts' },
                  },
                },
              ],
              branchAttendanceAgg: [
                {
                  $match: {
                    date: { $gte: rangeWindow.start, $lte: rangeWindow.end },
                    $and: [
                      { $or: [{ subjectType: 'CLIENT' }, { subjectType: { $exists: false } }] },
                      { $or: [{ eventType: 'CHECK_IN' }, { eventType: { $exists: false } }, { eventType: 'UNKNOWN' }] },
                    ],
                  },
                },
                { $group: { _id: '$branchId', count: { $sum: 1 } } },
              ],
            },
          },
        ]),
        canViewFinance && tenantId
          ? financeService.computeFinanceSummary({
              tenantId,
              branchId,
              startDate: rangeWindow.startStr,
              endDate: rangeWindow.endStr,
            })
          : Promise.resolve(null),
        biometricDeviceService.getDashboardBiometricHealth({ tenantId, branchId }).catch(() => null),
        Enquiry.countDocuments({ ...branchFilter, status: 'NEW' }),
        Branch.find({ ...tenantFilter, isActive: true }).select('name city code').lean(),
        ClientProfile.find({ ...branchFilter, isDeleted: { $ne: true } })
          .sort({ createdAt: -1 })
          .limit(4)
          .select('name clientId branchId createdAt')
          .populate('branchId', 'city name')
          .lean(),
        Membership.find(branchFilter)
          .sort({ createdAt: -1 })
          .limit(4)
          .select('planName status clientProfileId userId branchId createdAt')
          .populate('clientProfileId', 'name clientId')
          .populate('userId', 'name')
          .populate('branchId', 'city name')
          .lean(),
        canViewFinance
          ? Payment.find({ ...branchFilter, status: { $in: ['PAID', 'REFUNDED'] } })
              .sort({ date: -1 })
              .limit(4)
              .select('amount status description paymentMethod date userId clientProfileId branchId')
              .populate('clientProfileId', 'name clientId')
              .populate('userId', 'name')
              .populate('branchId', 'city name')
              .lean()
          : Promise.resolve([]),
        Attendance.find({
          ...branchFilter,
          $or: [{ subjectType: 'CLIENT' }, { subjectType: { $exists: false } }],
        })
          .sort({ eventTime: -1, checkInTime: -1, date: -1 })
          .limit(5)
          .select('date checkInTime checkOutTime eventTime eventType userId clientProfileId branchId')
          .populate('clientProfileId', 'name clientId')
          .populate('userId', 'name')
          .populate('branchId', 'city name')
          .lean(),
        BiometricDevice.find({ ...branchFilter, isDeleted: { $ne: true }, status: { $ne: 'DELETED' } })
          .sort({ updatedAt: -1 })
          .limit(3)
          .select('deviceName status isActive lastSeenAt lastDeviceHeartbeatAt heartbeatTimeoutSeconds branchId updatedAt')
          .populate('branchId', 'city name')
          .lean(),
        Membership.find({ ...branchFilter, ...validMemberOwnerMatch, status: 'ACTIVE', expiryDate: { $gte: startOfToday, $lte: in7Days } })
          .sort({ expiryDate: 1 })
          .limit(10)
          .select('userId clientProfileId branchId expiryDate planName status')
          .populate('clientProfileId', 'name clientId legacyMemberId phone email')
          .populate('userId', 'name phone email')
          .populate('branchId', 'city name')
          .lean(),
        Membership.find({
          ...branchFilter,
          ...validMemberOwnerMatch,
          $or: [{ status: 'EXPIRED' }, { status: 'ACTIVE', expiryDate: { $lt: startOfToday } }],
        })
          .sort({ expiryDate: -1 })
          .limit(10)
          .select('userId clientProfileId branchId expiryDate planName status')
          .populate('clientProfileId', 'name clientId legacyMemberId phone email')
          .populate('userId', 'name phone email')
          .populate('branchId', 'city name')
          .lean(),
        canViewFinance
          ? Invoice.find({ ...branchFilter, status: { $in: ['PENDING', 'PARTIALLY_PAID'] }, balanceAmount: { $gt: 0 } })
              .sort({ dueDate: 1, invoiceDate: -1 })
              .limit(10)
              .select('invoiceNumber balanceAmount dueDate clientId clientProfileId branchId')
              .populate('clientProfileId', 'name clientId')
              .populate('clientId', 'name')
              .populate('branchId', 'city name')
              .lean()
          : Promise.resolve([]),
      ]);

      const cpFacet = clientProfileAgg[0] || {};
      const totalClients = cpFacet.totalMembers?.[0]?.count || 0;
      const activeProfiles = cpFacet.activeProfiles?.[0]?.count || 0;
      const suspendedProfiles = cpFacet.suspendedProfiles?.[0]?.count || 0;
      const todayRegistrations = cpFacet.todayRegistrations?.[0]?.count || 0;
      const periodRegistrations = cpFacet.periodRegistrations?.[0]?.count || 0;
      const branchClientAgg = cpFacet.branchClientAgg || [];

      const tFacet = trainerAgg[0] || {};
      const totalTrainers = tFacet.totalTrainers?.[0]?.count || 0;
      const activeTrainers = tFacet.activeTrainers?.[0]?.count || 0;

      const mFacet = membershipFacetAgg[0] || {};
      const activeMemberIds = (mFacet.activeMemberIds || []).map((x) => x._id).filter(Boolean);
      const expiredMemberIds = (mFacet.expiredMemberIds || []).map((x) => x._id).filter(Boolean);
      const allMembershipMemberIds = (mFacet.allMembershipMemberIds || []).map((x) => x._id).filter(Boolean);
      const activeMembers = activeMemberIds.length;
      const activeUserSet = new Set(activeMemberIds.map((id) => String(id)));
      const expiredMemberships = expiredMemberIds.filter((id) => !activeUserSet.has(String(id))).length;
      const membersWithoutMembership = Math.max(0, totalClients - allMembershipMemberIds.length);
      const periodNewMembershipsCount = mFacet.periodNewMemberships?.[0]?.count || 0;
      const periodRenewalsCount = mFacet.periodRenewals?.[0]?.count || 0;
      const expiringTodayCount = mFacet.expiringTodayCount?.[0]?.count || 0;
      const expiringTomorrowCount = mFacet.expiringTomorrowCount?.[0]?.count || 0;
      const expiring7DaysCount = mFacet.expiring7DaysCount?.[0]?.count || 0;
      const branchActiveAgg = mFacet.branchActiveAgg || [];
      const membershipDistAgg = mFacet.membershipDistAgg || [];

      const pFacet = paymentFacetAgg[0] || {};
      const prevPeriodCollections = pFacet.prevPeriodCollections?.[0]?.total || 0;
      const revenueChartAgg = pFacet.revenueChartAgg || [];
      const branchRevAgg = pFacet.branchRevAgg || [];

      const aFacet = attendanceFacetAgg[0] || {};
      const todayUniqueCheckIns = aFacet.todayUniqueMembers?.[0]?.count || 0;
      const todayCheckInEvents = aFacet.todayCheckInEvents?.[0]?.count || 0;
      const todayCheckOutEvents = aFacet.todayCheckOutEvents?.[0]?.count || 0;
      const todayEmployeeCheckIns = aFacet.todayEmployeeCheckIns?.[0]?.count || 0;
      const peakHoursToday = (aFacet.peakHoursToday || []).map((h) => ({ hour: h._id, count: h.count || 0 }));
      const dailyAttendanceAgg = aFacet.dailyAttendanceAgg || [];
      const branchAttendanceAgg = aFacet.branchAttendanceAgg || [];

      // Only report currentlyInside when a CHECK_OUT device is configured or check-outs occurred today
      const canCalculateOccupancy = Boolean(biometricHealth?.hasCheckOutDevice) || todayCheckOutEvents > 0;
      const currentlyInside = canCalculateOccupancy ? aFacet.todayLatestPerMember?.[0]?.count || 0 : null;

      // 6-Month Collections Trend (IST)
      const revMap = new Map(revenueChartAgg.map((r) => [`${r._id.year}-${r._id.month}`, r.revenue]));
      const { year: curYear, month: curMonth } = getKolkataDateParts(now);
      const revenueChart = [];
      for (let i = 5; i >= 0; i--) {
        let m = curMonth - i;
        let y = curYear;
        while (m < 1) {
          m += 12;
          y -= 1;
        }
        const dSample = new Date(Date.UTC(y, m - 1, 15));
        const monthLabel = dSample.toLocaleString('en-US', { month: 'short', timeZone: 'Asia/Kolkata' });
        revenueChart.push({
          month: monthLabel,
          year: y,
          revenue: canViewFinance ? revMap.get(`${y}-${m}`) || 0 : 0,
        });
      }

      // Daily Attendance Trend (IST)
      const attMap = new Map(dailyAttendanceAgg.map((a) => [a._id, a]));
      const dailyAttendanceChart = [];
      for (let i = attDays - 1; i >= 0; i--) {
        const dayBase = new Date(startOfToday.getTime() - i * 86400000);
        const { dateStr } = getKolkataDateParts(dayBase);
        const row = attMap.get(dateStr);
        dailyAttendanceChart.push({
          day: dayBase.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'Asia/Kolkata' }),
          dateLabel: dayBase.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }),
          date: dateStr,
          count: row?.uniqueMembers || 0,
          checkInEvents: row?.checkInEvents || 0,
          checkOutEvents: row?.checkOutEvents || 0,
        });
      }

      // Branch Comparison
      const activeByBranch = new Map(branchActiveAgg.map((x) => [String(x._id), x.count]));
      const clientsByBranch = new Map(branchClientAgg.map((x) => [String(x._id), x.count]));
      const revByBranch = new Map(branchRevAgg.map((x) => [String(x._id), x.total]));
      const attByBranch = new Map(branchAttendanceAgg.map((x) => [String(x._id), x.count]));
      const branchComparison = branches.map((b) => {
        const key = String(b._id);
        return {
          branchId: b._id,
          city: b.city || b.name,
          name: b.name,
          activeCount: activeByBranch.get(key) || 0,
          clientCount: clientsByBranch.get(key) || 0,
          attendanceCount: attByBranch.get(key) || 0,
          monthlyRevenue: canViewFinance ? revByBranch.get(key) || 0 : null,
        };
      });

      // Membership Status Distribution (mutually exclusive)
      const memDistMap = new Map(membershipDistAgg.map((m) => [m._id, m.count]));
      const membershipDistribution = [
        { status: 'ACTIVE', label: 'Active', count: memDistMap.get('ACTIVE') || 0 },
        { status: 'EXPIRED', label: 'Expired', count: memDistMap.get('EXPIRED') || 0 },
        { status: 'FROZEN', label: 'Frozen', count: memDistMap.get('FROZEN') || 0 },
        { status: 'PAUSED', label: 'Paused', count: memDistMap.get('PAUSED') || 0 },
        { status: 'PENDING', label: 'Pending', count: (memDistMap.get('PENDING') || 0) + (memDistMap.get('PENDING_PAYMENT') || 0) },
        { status: 'CANCELLED', label: 'Cancelled', count: memDistMap.get('CANCELLED') || 0 },
      ];

      // Normalize expiry & overdue lists with real member names
      const formatMembershipReminder = (m) => {
        const resolved = resolveMemberDisplay(m);
        return {
          _id: m._id,
          memberName: resolved.memberName,
          memberCode: resolved.memberCode,
          hasMissingName: resolved.hasMissingName,
          clientProfileId: resolved.clientProfileId,
          userId: resolved.userId,
          phone: resolved.phone,
          planName: m.planName || 'Membership',
          expiryDate: m.expiryDate,
          status: m.status,
          branchName: m.branchId?.city || m.branchId?.name || '',
        };
      };

      const expiringIn7Days = expiringIn7DaysRaw.map(formatMembershipReminder);
      const expiredMembershipsList = expiredListRaw.map(formatMembershipReminder);

      // Recent Gym Events
      const activities = [
        ...recentClients.map((c) => ({
          id: `client-${c._id}`,
          type: 'MEMBER_REGISTERED',
          title: 'Member registered',
          memberName: c.name || (c.clientId ? `Unnamed Member (${c.clientId})` : 'Unnamed Member'),
          description: `${c.name || 'New member'} joined`,
          branchName: c.branchId?.city || c.branchId?.name || 'Main Branch',
          timestamp: c.createdAt,
          route: c.clientId ? `/admin/clients?search=${encodeURIComponent(c.clientId)}` : '/admin/clients',
        })),
        ...recentMemberships.map((m) => {
          const resolved = resolveMemberDisplay(m);
          return {
            id: `mem-${m._id}`,
            type: 'MEMBERSHIP_CREATED',
            title: 'Membership assigned',
            memberName: resolved.memberName,
            description: `${resolved.memberName} • ${m.planName}`,
            branchName: m.branchId?.city || m.branchId?.name || 'Main Branch',
            timestamp: m.createdAt,
            route: '/admin/memberships',
          };
        }),
        ...recentPayments.map((p) => {
          const resolved = resolveMemberDisplay(p);
          const isRefund = p.status === 'REFUNDED';
          return {
            id: `pay-${p._id}`,
            type: isRefund ? 'PAYMENT_REFUNDED' : 'PAYMENT_RECEIVED',
            title: isRefund
              ? `Refund processed (₹${Number(p.amount || 0).toLocaleString('en-IN')})`
              : `Payment received (₹${Number(p.amount || 0).toLocaleString('en-IN')})`,
            memberName: resolved.memberName,
            description: `${resolved.memberName} • ${p.paymentMethod || 'Payment'}`,
            branchName: p.branchId?.city || p.branchId?.name || 'Main Branch',
            timestamp: p.date,
            route: '/admin/payments',
          };
        }),
        ...recentAttendances.map((a) => {
          const resolved = resolveMemberDisplay(a);
          const isOut = a.eventType === 'CHECK_OUT' || Boolean(a.checkOutTime);
          return {
            id: `att-${a._id}`,
            type: isOut ? 'CHECK_OUT' : 'CHECK_IN',
            title: isOut ? 'Member check-out' : 'Member check-in',
            memberName: resolved.memberName,
            description: `${resolved.memberName} ${isOut ? 'checked out' : 'checked in'}`,
            branchName: a.branchId?.city || a.branchId?.name || 'Main Branch',
            timestamp: a.eventTime || a.checkOutTime || a.checkInTime || a.date,
            route: '/admin/attendance',
          };
        }),
        ...recentDevices.map((d) => {
          const { getDeviceConnectivityInfo } = require('../services/biometricDeviceService');
          const conn = getDeviceConnectivityInfo(d);
          const eff = conn.effectiveStatus;
          return {
            id: `dev-${d._id}`,
            type: 'DEVICE_STATUS',
            title: `Biometric device ${eff === 'ONLINE' ? 'online' : eff.toLowerCase()}`,
            memberName: d.deviceName,
            description: `${d.deviceName} (${eff})`,
            branchName: d.branchId?.city || d.branchId?.name || 'Main Branch',
            timestamp: conn.lastHeartbeatAt || d.updatedAt,
            route: '/admin/biometric',
          };
        }),
      ]
        .filter((a) => a.timestamp)
        .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
        .slice(0, 10);

      const periodCollections = canViewFinance ? financeSummary?.collectedRevenue ?? 0 : null;
      const periodInvoiced = canViewFinance ? financeSummary?.grossRevenue ?? 0 : null;
      const periodRefunds = canViewFinance ? financeSummary?.refunds ?? 0 : null;
      const periodNetCollections = canViewFinance ? financeSummary?.netCollections ?? 0 : null;
      const periodExpenses = canViewFinance ? financeSummary?.totalExpenses ?? 0 : null;
      const periodNetOperatingIncome = canViewFinance ? financeSummary?.netRevenue ?? 0 : null;
      const pendingPaymentsTotal = canViewFinance ? financeSummary?.pendingBalance ?? 0 : null;
      const pendingPaymentsCount = canViewFinance ? financeSummary?.pendingInvoicesCount ?? 0 : null;
      const paymentMethodBreakdown = canViewFinance ? financeSummary?.paymentMethodBreakdown || [] : [];

      let collectionsChangePct = null;
      if (canViewFinance && prevPeriodCollections > 0 && periodCollections !== null) {
        collectionsChangePct = Math.round(((periodCollections - prevPeriodCollections) / prevPeriodCollections) * 100);
      }

      return {
        success: true,
        generatedAt: new Date().toISOString(),
        period: {
          key: rangeWindow.key,
          label: rangeWindow.label,
          startDate: rangeWindow.startStr,
          endDate: rangeWindow.endStr,
          prevLabel: rangeWindow.prevLabel,
        },
        permissions: {
          canViewFinance,
        },
        kpis: {
          totalClients,
          activeProfiles,
          suspendedProfiles,
          activeMembers,
          activeMemberships: activeMembers,
          expiredMemberships,
          membersWithoutMembership,
          frozenMemberships: memDistMap.get('FROZEN') || 0,
          periodNewMembershipsCount,
          periodRenewalsCount,
          todayAttendance: todayUniqueCheckIns,
          todayUniqueCheckIns,
          todayCheckInEvents,
          todayCheckOutEvents,
          todayTotalScanEvents: todayCheckInEvents + todayCheckOutEvents,
          todayEmployeeCheckIns,
          currentlyInside,
          totalTrainers,
          activeTrainers,
          activeEmployees,
          totalBranches: branches.length,
          todayRegistrations,
          periodRegistrations,
          newEnquiries,
          // Financial metrics for selected period
          periodCollections,
          periodInvoiced,
          periodRefunds,
          periodNetCollections,
          periodExpenses,
          periodNetOperatingIncome,
          prevPeriodCollections: canViewFinance ? prevPeriodCollections : null,
          collectionsChangePct,
          pendingPayments: pendingPaymentsCount,
          pendingPaymentsTotal,
          paymentMethodBreakdown,
          // Backward-compatible aliases
          monthlyRevenue: canViewFinance ? financeSummary?.thisMonthCollection ?? 0 : null,
          monthlyExpenses: canViewFinance ? financeSummary?.monthExpenses ?? 0 : null,
          netRevenue: canViewFinance ? financeSummary?.monthNetRevenue ?? 0 : null,
          todayCollection: canViewFinance ? financeSummary?.todayCollection ?? 0 : null,
        },
        charts: {
          revenueChart,
          dailyAttendanceChart,
          peakHoursToday,
          branchComparison,
          membershipDistribution,
        },
        biometricHealth,
        activities,
        alerts: {
          expiringTodayCount,
          expiringTomorrowCount,
          expiring7DaysCount,
          expiredTotalCount: expiredMemberships,
          expiringIn7Days,
          expiredMemberships: expiredMembershipsList,
          pendingPaymentsCount: pendingPaymentsCount || 0,
          pendingPayments: pendingPaymentsAlerts.map((inv) => ({
            _id: inv._id,
            invoiceNumber: inv.invoiceNumber,
            balanceAmount: inv.balanceAmount,
            dueDate: inv.dueDate,
            memberName: inv.clientProfileId?.name || inv.clientId?.name || 'Unnamed Member',
            memberCode: inv.clientProfileId?.clientId || '',
            branchName: inv.branchId?.city || inv.branchId?.name || '',
          })),
        },
      };
    });

    res.status(200).json(payload);
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 2. BRANCH MANAGEMENT
// ==========================================

const getBranches = async (req, res, next) => {
  try {
    const tenantId = getTenantId(req);
    const tenantFilter = getTenantFilter(req);
    const cacheKey = `admin:dashboard:branches:${tenantId || 'GLOBAL'}`;
    const payload = await dashboardCache.getOrSetCached(cacheKey, 30000, async () => {

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const [
      branches,
      clientAgg,
      trainerAgg,
      activeMemAgg,
      revenueAgg,
      attendanceAgg,
    ] = await Promise.all([
      Branch.find(tenantFilter).sort({ createdAt: 1 }).lean(),
      User.aggregate([
        { $match: { ...tenantFilter, role: 'CLIENT' } },
        { $group: { _id: '$branchId', count: { $sum: 1 } } },
      ]),
      User.aggregate([
        { $match: { ...tenantFilter, role: 'TRAINER' } },
        { $group: { _id: '$branchId', count: { $sum: 1 } } },
      ]),
      Membership.aggregate([
        { $match: { ...tenantFilter, status: 'ACTIVE', expiryDate: { $gte: now } } },
        { $group: { _id: '$branchId', count: { $sum: 1 } } },
      ]),
      Payment.aggregate([
        { $match: { ...tenantFilter, status: 'PAID' } },
        { $group: { _id: '$branchId', total: { $sum: { $ifNull: ['$amount', 0] } } } },
      ]),
      Attendance.aggregate([
        { $match: { ...tenantFilter, date: { $gte: todayStart } } },
        { $group: { _id: '$branchId', count: { $sum: 1 } } },
      ]),
    ]);

    const toMap = (rows) => new Map(rows.map((r) => [String(r._id), r.count ?? r.total ?? 0]));
    const clientMap = toMap(clientAgg);
    const trainerMap = toMap(trainerAgg);
    const activeMemMap = toMap(activeMemAgg);
    const revMap = toMap(revenueAgg);
    const attMap = toMap(attendanceAgg);

    const branchesWithStats = branches.map((b) => {
      const idKey = String(b._id);
      return {
        ...b,
        stats: {
          clientCount: clientMap.get(idKey) || 0,
          trainerCount: trainerMap.get(idKey) || 0,
          activeMemberships: activeMemMap.get(idKey) || 0,
          totalRevenue: revMap.get(idKey) || 0,
          todayAttendance: attMap.get(idKey) || 0,
        },
      };
    });

    return {
      success: true,
      branches: branchesWithStats,
    };
    });

    res.status(200).json(payload);
  } catch (err) {
    next(err);
  }
};

const createBranch = async (req, res, next) => {
  try {
    const { name, city, code, address, phone, email, openingHours, facilities } = req.body;

    if (!name || !city) {
      return res.status(400).json({ success: false, message: 'Branch name and city are required' });
    }

    const tenantId = getTenantId(req);
    const tenantFilter = getTenantFilter(req);
    const normalizedCode = String(code || city.slice(0, 3)).trim().toUpperCase();
    const existing = await Branch.findOne({ ...tenantFilter, $or: [
      { branchCode: normalizedCode },
      { code: normalizedCode },
    ] });
    if (existing) {
      return res.status(400).json({ success: false, code: 'DUPLICATE_BRANCH', message: 'A branch with this code already exists in your organization.' });
    }

    const { assertWithinPlanLimit, assertFeatureEntitled, commitReservation, releaseReservedSlot } = require('../services/saasUsageEntitlementService');
    let branchReservationId = null;
    if (tenantId) {
      const branchCount = await Branch.countDocuments({ tenantId, isActive: true });
      if (branchCount >= 1) {
        await assertFeatureEntitled(tenantId, 'MULTI_BRANCH');
      }
      const brRes = await assertWithinPlanLimit(tenantId, 'branches', { increment: true });
      branchReservationId = brRes?.reservationId || null;
    }

    let branch;
    try {
      branch = await Branch.create({
        tenantId,
        name: name.trim(),
        city: city.trim(),
        code: normalizedCode,
        branchCode: normalizedCode,
        address: address ? address.trim() : '',
        phone: phone ? phone.trim() : '',
        email: email ? email.trim() : '',
        openingHours: openingHours ? openingHours.trim() : 'Mon-Sat: 5:30 AM - 9:30 PM',
        facilities: Array.isArray(facilities) ? facilities : ['Fully Air-Conditioned Gym', 'Steam Bath', 'Clean Atmosphere', 'Bike Parking'],
        isActive: true,
      });
      if (branchReservationId) await commitReservation(branchReservationId, tenantId, 'createBranch');
    } catch (createErr) {
      if (branchReservationId) await releaseReservedSlot(tenantId, 'branches', 1, { reservationId: branchReservationId }).catch(() => {});
      throw createErr;
    }

    dashboardCache.invalidateAdminDashboards(branch.tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId: branch.tenantId,
      actor: req.user,
      branchId: branch._id,
      module: 'OPERATIONS',
      action: 'BRANCH_CREATED',
      targetEntity: 'Branch',
      targetId: String(branch._id),
      entityDisplayId: branch.code || '',
      entityName: branch.name || branch.city,
      newState: { name: branch.name, city: branch.city, code: branch.code, isActive: true },
      reason: 'Branch created',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(201).json({ success: true, message: 'Branch created successfully', branch });
  } catch (err) {
    next(err);
  }
};

const updateBranch = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, city, code, address, phone, email, openingHours, facilities, isActive } = req.body;

    const branch = await Branch.findById(id);
    if (!branch) {
      return res.status(404).json({ success: false, message: 'Branch not found' });
    }
    assertSameTenant(req, branch.tenantId, 'Branch');

    if (name) branch.name = name.trim();
    if (city) branch.city = city.trim();
    if (code !== undefined) branch.code = code.trim().toUpperCase();
    if (address !== undefined) branch.address = address.trim();
    if (phone !== undefined) branch.phone = phone.trim();
    if (email !== undefined) branch.email = email.trim();
    if (openingHours !== undefined) branch.openingHours = openingHours.trim();
    if (facilities !== undefined) branch.facilities = Array.isArray(facilities) ? facilities : [facilities];
    if (isActive !== undefined) branch.isActive = Boolean(isActive);

    await branch.save();
    dashboardCache.invalidateAdminDashboards(branch.tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId: branch.tenantId,
      actor: req.user,
      branchId: branch._id,
      module: 'OPERATIONS',
      action: 'BRANCH_UPDATED',
      targetEntity: 'Branch',
      targetId: String(branch._id),
      entityDisplayId: branch.code || '',
      entityName: branch.name || branch.city,
      newState: { name: branch.name, city: branch.city, code: branch.code, isActive: branch.isActive },
      reason: 'Branch updated',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(200).json({ success: true, message: 'Branch updated successfully', branch });
  } catch (err) {
    next(err);
  }
};

const toggleBranchStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const branch = await Branch.findById(id);
    if (!branch) {
      return res.status(404).json({ success: false, message: 'Branch not found' });
    }
    assertSameTenant(req, branch.tenantId, 'Branch');

    if (branch.isActive) {
      const otherActiveCount = await Branch.countDocuments({
        tenantId: branch.tenantId,
        _id: { $ne: branch._id },
        isActive: true,
      });
      if (otherActiveCount === 0) {
        return res.status(400).json({
          success: false,
          message: 'Cannot deactivate the last active branch. At least one branch must remain active.',
        });
      }
    }

    branch.isActive = !branch.isActive;
    await branch.save();
    dashboardCache.invalidateAdminDashboards(branch.tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId: branch.tenantId,
      actor: req.user,
      branchId: branch._id,
      module: 'OPERATIONS',
      action: branch.isActive ? 'BRANCH_ACTIVATED' : 'BRANCH_DEACTIVATED',
      targetEntity: 'Branch',
      targetId: String(branch._id),
      entityDisplayId: branch.code || '',
      entityName: branch.name || branch.city,
      changedFields: ['isActive'],
      previousState: { isActive: !branch.isActive },
      newState: { isActive: branch.isActive },
      reason: `Branch ${branch.isActive ? 'activated' : 'deactivated'}`,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(200).json({
      success: true,
      message: `Branch status set to ${branch.isActive ? 'Active' : 'Inactive'}`,
      branch,
    });
  } catch (err) {
    next(err);
  }
};

const deleteBranch = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid branch ID' });
    }

    const branch = await Branch.findById(id);
    if (!branch) {
      return res.status(404).json({ success: false, message: 'Branch not found' });
    }
    assertSameTenant(req, branch.tenantId, 'Branch');

    const totalBranches = await Branch.countDocuments({ tenantId: branch.tenantId });
    if (totalBranches <= 1) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete the last remaining branch.',
      });
    }

    const Employee = require('../models/Employee');
    const BiometricDevice = require('../models/BiometricDevice');
    const Expense = require('../models/Expense');

    const [
      usersCount,
      clientsCount,
      trainersCount,
      employeesCount,
      membershipsCount,
      paymentsCount,
      invoicesCount,
      attendanceCount,
      devicesCount,
      expensesCount,
    ] = await Promise.all([
      User.countDocuments({ branchId: id }),
      ClientProfile.countDocuments({ branchId: id }),
      TrainerProfile.countDocuments({ branchId: id }),
      Employee.countDocuments({ branchId: id }),
      Membership.countDocuments({ branchId: id }),
      Payment.countDocuments({ branchId: id }),
      Invoice.countDocuments({ branchId: id }),
      Attendance.countDocuments({ branchId: id }),
      BiometricDevice.countDocuments({ branchId: id }),
      Expense.countDocuments({ branchId: id }),
    ]);

    const dependencies = [];
    if (usersCount > 0) dependencies.push(`${usersCount} user(s)`);
    if (clientsCount > 0) dependencies.push(`${clientsCount} client(s)`);
    if (trainersCount > 0) dependencies.push(`${trainersCount} trainer(s)`);
    if (employeesCount > 0) dependencies.push(`${employeesCount} employee(s)`);
    if (membershipsCount > 0) dependencies.push(`${membershipsCount} membership(s)`);
    if (paymentsCount > 0) dependencies.push(`${paymentsCount} payment(s)`);
    if (invoicesCount > 0) dependencies.push(`${invoicesCount} invoice(s)`);
    if (attendanceCount > 0) dependencies.push(`${attendanceCount} attendance record(s)`);
    if (devicesCount > 0) dependencies.push(`${devicesCount} biometric device(s)`);
    if (expensesCount > 0) dependencies.push(`${expensesCount} expense(s)`);

    if (dependencies.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot permanently delete ${branch.city} branch because it has ${dependencies.join(', ')}. Deactivate the branch instead to preserve historical records.`,
      });
    }

    await MembershipPlan.updateMany(
      { tenantId: branch.tenantId },
      { $pull: { branchPricing: { branchId: branch._id } } }
    );
    await Branch.findByIdAndDelete(id);
    dashboardCache.invalidateAdminDashboards(branch.tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId: branch.tenantId,
      actor: req.user,
      branchId: branch._id,
      module: 'OPERATIONS',
      action: 'BRANCH_DELETED',
      targetEntity: 'Branch',
      targetId: String(branch._id),
      entityDisplayId: branch.code || '',
      entityName: branch.name || branch.city,
      previousState: { name: branch.name, city: branch.city, code: branch.code },
      reason: 'Branch deleted permanently',
      severity: 'SENSITIVE',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    return res.status(200).json({
      success: true,
      message: `Branch ${branch.city} deleted permanently`,
      deletedBranchId: id,
    });
  } catch (err) {
    next(err);
  }
};

const getBranchDetails = async (req, res, next) => {
  try {
    const { id } = req.params;
    const branch = await Branch.findById(id);
    if (!branch) {
      return res.status(404).json({ success: false, message: 'Branch not found' });
    }
    assertSameTenant(req, branch.tenantId, 'Branch');

    const now = new Date();
    const clients = await User.find({ role: 'CLIENT', branchId: id }).sort({ createdAt: -1 }).limit(10);
    const trainers = await User.find({ role: 'TRAINER', branchId: id }).populate('branchId');
    const recentPayments = await Payment.find({ branchId: id }).sort({ date: -1 }).limit(10).populate('userId', 'name');
    const recentAttendance = await Attendance.find({ branchId: id }).sort({ date: -1 }).limit(10).populate('userId', 'name');

    const totalClients = await User.countDocuments({ role: 'CLIENT', branchId: id });
    const totalTrainers = trainers.length;
    const [activeMembers, revenueAgg] = await Promise.all([
      Membership.countDocuments({ branchId: id, status: 'ACTIVE', expiryDate: { $gte: now } }),
      Payment.aggregate([
        { $match: { branchId: branch._id, status: 'PAID' } },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
      ]),
    ]);
    const totalRevenue = revenueAgg[0]?.total || 0;

    res.status(200).json({
      success: true,
      branch,
      stats: {
        totalClients,
        totalTrainers,
        activeMembers,
        totalRevenue,
      },
      clients,
      trainers,
      recentPayments,
      recentAttendance,
    });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 3. CLIENT MANAGEMENT
// ==========================================

const getClients = async (req, res, next) => {
  try {
    const {
      branchId,
      membershipStatus,
      accountStatus,
      trainerId,
      biometricStatus,
      registrationSource,
      planName,
      joiningDateFrom,
      joiningDateTo,
      expiryDateFrom,
      expiryDateTo,
    } = req.query;

    const { page, limit, skip, sortBy, sortOrder, search, searchRegex } = parsePagination(req.query, {
      defaultLimit: 25,
      maxLimit: 100,
      allowedSortFields: [
        'createdAt',
        'name',
        'email',
        'status',
        'clientId',
        'expiryDate',
        'lastAttendanceAt',
        'membershipStatus',
        'biometricStatus',
      ],
      defaultSortBy: 'createdAt',
      defaultSortOrder: 'desc',
    });

    const tenantFilter = getTenantFilter(req);
    const tenantMatch = tenantFilter.tenantId
      ? { tenantId: new mongoose.Types.ObjectId(String(tenantFilter.tenantId)) }
      : tenantFilter;

    const baseUserScope = { role: 'CLIENT', isDeleted: { $ne: true }, ...tenantMatch };
    const baseWalkInScope = { userId: null, isDeleted: { $ne: true }, ...tenantMatch };

    if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)) {
      const branchOid = new mongoose.Types.ObjectId(String(branchId));
      baseUserScope.branchId = branchOid;
      baseWalkInScope.branchId = branchOid;
    }

    const userMatch = { ...baseUserScope };
    const walkInMatch = { ...baseWalkInScope };

    let includeUsers = true;
    let includeWalkIns = true;

    if (registrationSource === 'USER') {
      includeWalkIns = false;
    } else if (registrationSource === 'WALKIN') {
      includeUsers = false;
    }

    if (accountStatus && accountStatus !== 'ALL') {
      if (accountStatus === 'NOT_CREATED') {
        includeUsers = false;
      } else {
        userMatch.status = accountStatus;
        includeWalkIns = false;
      }
    }

    if (joiningDateFrom || joiningDateTo) {
      const dateRange = {};
      if (joiningDateFrom) {
        const d = new Date(joiningDateFrom);
        if (!Number.isNaN(d.getTime())) dateRange.$gte = d;
      }
      if (joiningDateTo) {
        const d = new Date(joiningDateTo);
        if (!Number.isNaN(d.getTime())) {
          d.setHours(23, 59, 59, 999);
          dateRange.$lte = d;
        }
      }
      if (Object.keys(dateRange).length > 0) {
        userMatch.createdAt = dateRange;
        walkInMatch.createdAt = dateRange;
      }
    }

    if (searchRegex) {
      const matchedProfiles = await ClientProfile.find({
        ...tenantMatch,
        $or: [{ clientId: searchRegex }, { legacyMemberId: searchRegex }],
        userId: { $ne: null },
      })
        .select('userId')
        .lean();
      const matchedUserIds = matchedProfiles.map((p) => p.userId).filter(Boolean);
      userMatch.$or = [
        { name: searchRegex },
        { email: searchRegex },
        { phone: searchRegex },
        ...(matchedUserIds.length > 0 ? [{ _id: { $in: matchedUserIds } }] : []),
      ];
      walkInMatch.$or = [
        { clientId: searchRegex },
        { legacyMemberId: searchRegex },
        { name: searchRegex },
        { phone: searchRegex },
        { email: searchRegex },
      ];
    }

    // Push trainerId filter into DB before pagination
    if (trainerId && trainerId !== 'ALL') {
      if (trainerId === 'UNASSIGNED') {
        const assignedProfiles = await ClientProfile.find({
          ...tenantMatch,
          userId: { $ne: null },
          trainerId: { $ne: null },
        })
          .select('userId')
          .lean();
        const assignedUserIds = assignedProfiles.map((p) => p.userId).filter(Boolean);
        if (assignedUserIds.length > 0) {
          userMatch._id = { ...(userMatch._id || {}), $nin: assignedUserIds };
        }
        walkInMatch.trainerId = null;
      } else if (mongoose.Types.ObjectId.isValid(trainerId)) {
        const trainerOid = new mongoose.Types.ObjectId(String(trainerId));
        const trainerProfiles = await ClientProfile.find({
          ...tenantMatch,
          trainerId: trainerOid,
        })
          .select('userId _id')
          .lean();
        const tUserIds = trainerProfiles.map((p) => p.userId).filter(Boolean);
        const tWalkInIds = trainerProfiles.filter((p) => !p.userId).map((p) => p._id);
        if (tUserIds.length === 0) includeUsers = false;
        else userMatch._id = { ...(userMatch._id || {}), $in: tUserIds };
        if (tWalkInIds.length === 0) includeWalkIns = false;
        else walkInMatch._id = { $in: tWalkInIds };
      }
    }

    const now = new Date();
    const endOfToday = getKolkataEndOfToday();
    const sevenDaysFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    const intersectUserIds = (ids) => {
      if (!ids || ids.length === 0) {
        includeUsers = false;
        return;
      }
      const existing = userMatch._id?.$in;
      if (existing) {
        const set = new Set(ids.map(String));
        const filtered = existing.filter((id) => set.has(String(id)));
        if (filtered.length === 0) includeUsers = false;
        else userMatch._id = { ...(userMatch._id || {}), $in: filtered };
      } else {
        userMatch._id = { ...(userMatch._id || {}), $in: ids };
      }
    };

    const intersectWalkInIds = (ids) => {
      if (!ids || ids.length === 0) {
        includeWalkIns = false;
        return;
      }
      const existing = walkInMatch._id?.$in;
      if (existing) {
        const set = new Set(ids.map(String));
        const filtered = existing.filter((id) => set.has(String(id)));
        if (filtered.length === 0) includeWalkIns = false;
        else walkInMatch._id = { ...(walkInMatch._id || {}), $in: filtered };
      } else {
        walkInMatch._id = { ...(walkInMatch._id || {}), $in: ids };
      }
    };

    // Push membershipStatus filter into DB before pagination
    if (membershipStatus && membershipStatus !== 'ALL') {
      if (membershipStatus === 'ACTIVE') {
        const activeMems = await Membership.find({
          ...tenantMatch,
          status: 'ACTIVE',
          startDate: { $lte: endOfToday },
          expiryDate: { $gte: now },
        })
          .select('userId clientProfileId')
          .lean();
        intersectUserIds(activeMems.map((m) => m.userId).filter(Boolean));
        intersectWalkInIds(activeMems.map((m) => m.clientProfileId).filter(Boolean));
      } else if (membershipStatus === 'EXPIRING_SOON') {
        const expiringMems = await Membership.find({
          ...tenantMatch,
          status: 'ACTIVE',
          startDate: { $lte: endOfToday },
          expiryDate: { $gte: now, $lte: sevenDaysFromNow },
        })
          .select('userId clientProfileId')
          .lean();
        intersectUserIds(expiringMems.map((m) => m.userId).filter(Boolean));
        intersectWalkInIds(expiringMems.map((m) => m.clientProfileId).filter(Boolean));
      } else if (membershipStatus === 'NO_MEMBERSHIP') {
        const [memUserIds, memProfileIds] = await Promise.all([
          Membership.distinct('userId', { ...tenantMatch, userId: { $ne: null } }),
          Membership.distinct('clientProfileId', { ...tenantMatch, clientProfileId: { $ne: null } }),
        ]);
        if (memUserIds.length > 0) {
          userMatch._id = { ...(userMatch._id || {}), $nin: memUserIds };
        }
        if (memProfileIds.length > 0) {
          walkInMatch._id = { ...(walkInMatch._id || {}), $nin: memProfileIds };
        }
      } else {
        const statusCandidates =
          membershipStatus === 'PENDING' ? ['PENDING', 'PENDING_PAYMENT'] : [membershipStatus];
        const memQuery = { ...tenantMatch };
        if (membershipStatus === 'EXPIRED') {
          memQuery.$or = [{ status: 'EXPIRED' }, { expiryDate: { $lt: now } }];
        } else {
          memQuery.status = { $in: statusCandidates };
        }
        const matchedMems = await Membership.find(memQuery)
          .select('userId clientProfileId')
          .lean();
        intersectUserIds(matchedMems.map((m) => m.userId).filter(Boolean));
        intersectWalkInIds(matchedMems.map((m) => m.clientProfileId).filter(Boolean));
      }
    }

    // Optional planName or expiryDate range filter
    if (planName && planName !== 'ALL' || expiryDateFrom || expiryDateTo) {
      const memExtraQuery = { ...tenantMatch };
      if (planName && planName !== 'ALL') {
        memExtraQuery.planName = new RegExp(`^${escapeRegex(String(planName).trim())}$`, 'i');
      }
      if (expiryDateFrom || expiryDateTo) {
        memExtraQuery.expiryDate = {};
        if (expiryDateFrom) {
          const d = new Date(expiryDateFrom);
          if (!Number.isNaN(d.getTime())) memExtraQuery.expiryDate.$gte = d;
        }
        if (expiryDateTo) {
          const d = new Date(expiryDateTo);
          if (!Number.isNaN(d.getTime())) {
            d.setHours(23, 59, 59, 999);
            memExtraQuery.expiryDate.$lte = d;
          }
        }
      }
      const extraMems = await Membership.find(memExtraQuery).select('userId clientProfileId').lean();
      intersectUserIds(extraMems.map((m) => m.userId).filter(Boolean));
      intersectWalkInIds(extraMems.map((m) => m.clientProfileId).filter(Boolean));
    }

    // Optional biometricStatus filter
    if (biometricStatus && biometricStatus !== 'ALL') {
      const BiometricEnrollment = require('../models/BiometricEnrollment');
      const BiometricUserMapping = require('../models/BiometricUserMapping');
      if (biometricStatus === 'NOT_CONFIGURED') {
        const [enrPids, mapPids] = await Promise.all([
          BiometricEnrollment.distinct('clientProfileId', { ...tenantMatch, clientProfileId: { $ne: null } }),
          BiometricUserMapping.distinct('clientProfileId', { ...tenantMatch, status: 'ACTIVE', clientProfileId: { $ne: null } }),
        ]);
        const configuredSet = [...new Set([...enrPids, ...mapPids].map(String))].map(
          (id) => new mongoose.Types.ObjectId(id)
        );
        if (configuredSet.length > 0) {
          const configuredProfiles = await ClientProfile.find({ _id: { $in: configuredSet } })
            .select('userId')
            .lean();
          const confUserIds = configuredProfiles.map((p) => p.userId).filter(Boolean);
          if (confUserIds.length > 0) {
            userMatch._id = { ...(userMatch._id || {}), $nin: confUserIds };
          }
          walkInMatch._id = { ...(walkInMatch._id || {}), $nin: configuredSet };
        }
      } else {
        let bioQuery = { ...tenantMatch, clientProfileId: { $ne: null } };
        if (biometricStatus === 'ENROLLED') {
          bioQuery.status = 'ENROLLED';
        } else if (biometricStatus === 'SYNC_FAILED') {
          bioQuery.$or = [{ deviceUserSyncStatus: 'FAILED' }, { status: 'FAILED' }];
        } else if (biometricStatus === 'SYNC_PENDING') {
          bioQuery.$or = [
            { deviceUserSyncStatus: { $in: ['PENDING', 'SENT'] } },
            { status: 'PENDING_SYNC' },
          ];
        } else if (biometricStatus === 'ENROLLMENT_REQUIRED') {
          bioQuery.status = {
            $in: ['DEVICE_USER_READY', 'FACE_ENROLLMENT_PENDING', 'AWAITING_PHYSICAL_ENROLLMENT', 'APPROVED'],
          };
        }
        const bioEnrs = await BiometricEnrollment.find(bioQuery).select('clientProfileId userId').lean();
        const bPids = bioEnrs.map((e) => e.clientProfileId).filter(Boolean);
        let bUids = bioEnrs.map((e) => e.userId).filter(Boolean);
        if (bPids.length > 0 && bUids.length === 0) {
          const bProfs = await ClientProfile.find({ _id: { $in: bPids } }).select('userId').lean();
          bUids = bProfs.map((p) => p.userId).filter(Boolean);
        }
        intersectUserIds(bUids);
        intersectWalkInIds(bPids);
      }
    }

    const {
      compareMemberIds,
      compareNullableDates,
      compareStrings,
      getMembershipStatusRank,
      getBiometricStatusRank,
    } = require('../utils/memberSort');
    const BiometricEnrollment = require('../models/BiometricEnrollment');
    const BiometricUserMapping = require('../models/BiometricUserMapping');

    const resolveEffectiveMembership = (combined) => {
      let activeMembership = null;
      for (const m of combined) {
        if (
          m.status === 'ACTIVE' &&
          new Date(m.startDate) <= endOfToday &&
          new Date(m.expiryDate) >= now
        ) {
          if (!activeMembership || new Date(m.expiryDate) > new Date(activeMembership.expiryDate)) {
            activeMembership = m;
          }
        }
      }
      const latestMembership = activeMembership
        ? null
        : [...combined].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null;

      let effectiveStatus = 'NO_MEMBERSHIP';
      let effectiveExpiry = null;
      if (activeMembership) {
        const expMs = new Date(activeMembership.expiryDate).getTime();
        const isExpiringSoon = expMs >= now.getTime() && expMs <= sevenDaysFromNow.getTime();
        effectiveStatus = isExpiringSoon ? 'EXPIRING_SOON' : 'ACTIVE';
        effectiveExpiry = activeMembership.expiryDate;
      } else if (latestMembership) {
        const isCancelled = latestMembership.status === 'CANCELLED';
        const isPending = latestMembership.status === 'PENDING' || latestMembership.status === 'PENDING_PAYMENT';
        const isFrozen = latestMembership.status === 'FROZEN';
        const isExpired =
          !isCancelled &&
          !isPending &&
          !isFrozen &&
          (latestMembership.status === 'EXPIRED' || new Date(latestMembership.expiryDate) < now);
        effectiveStatus = isExpired ? 'EXPIRED' : latestMembership.status;
        effectiveExpiry = latestMembership.expiryDate;
      }
      return { activeMembership, latestMembership, effectiveStatus, effectiveExpiry };
    };

    const resolveBiometricStatus = (enrs = [], mappedDevices = new Set()) => {
      const deviceCount = Math.max(
        mappedDevices.size,
        new Set(enrs.map((e) => String(e.assignedDeviceId || '')).filter(Boolean)).size
      );
      if (enrs.some((e) => e.status === 'ENROLLED')) {
        return { biometricStatus: 'ENROLLED', biometricDeviceCount: deviceCount };
      }
      if (enrs.some((e) => e.deviceUserSyncStatus === 'FAILED' || e.status === 'FAILED')) {
        return { biometricStatus: 'SYNC_FAILED', biometricDeviceCount: deviceCount };
      }
      if (enrs.some((e) => ['PENDING', 'SENT'].includes(e.deviceUserSyncStatus) || e.status === 'PENDING_SYNC')) {
        return { biometricStatus: 'SYNC_PENDING', biometricDeviceCount: deviceCount };
      }
      if (
        mappedDevices.size > 0 ||
        enrs.some((e) =>
          ['DEVICE_USER_READY', 'FACE_ENROLLMENT_PENDING', 'AWAITING_PHYSICAL_ENROLLMENT', 'APPROVED'].includes(e.status)
        )
      ) {
        return { biometricStatus: 'ENROLLMENT_REQUIRED', biometricDeviceCount: deviceCount };
      }
      return { biometricStatus: 'NOT_CONFIGURED', biometricDeviceCount: 0 };
    };

    const CUSTOM_SORT_FIELDS = new Set([
      'clientId',
      'expiryDate',
      'lastAttendanceAt',
      'membershipStatus',
      'biometricStatus',
    ]);
    const useCaseInsensitiveCollation = sortBy === 'name' || sortBy === 'email';
    const sortField = sortBy === 'createdAt' ? 'sortDate' : sortBy;
    let total = 0;
    let pageItems = [];

    if (!includeUsers && !includeWalkIns) {
      total = 0;
      pageItems = [];
    } else if (CUSTOM_SORT_FIELDS.has(sortBy)) {
      const [matchedUsers, matchedWalkIns] = await Promise.all([
        includeUsers
          ? User.find(userMatch).select('name email phone status branchId createdAt').lean()
          : Promise.resolve([]),
        includeWalkIns
          ? ClientProfile.find(walkInMatch)
              .select('clientId name email phone branchId trainerId fitnessGoal experienceLevel age gender address joiningDate createdAt')
              .lean()
          : Promise.resolve([]),
      ]);

      const allMatched = [
        ...matchedUsers.map((u) => ({ ...u, source: 'USER', sortDate: u.createdAt })),
        ...matchedWalkIns.map((p) => ({
          ...p,
          source: 'WALKIN',
          status: 'NOT_CREATED',
          sortDate: p.joiningDate || p.createdAt,
        })),
      ];

      total = allMatched.length;

      if (total > 0) {
        const allUserIds = matchedUsers.map((u) => u._id);
        const userProfiles =
          allUserIds.length > 0
            ? await ClientProfile.find({ ...tenantMatch, userId: { $in: allUserIds } })
                .select('_id userId clientId')
                .lean()
            : [];
        const userProfileByUserId = new Map(userProfiles.map((p) => [String(p.userId), p]));
        const getProfileIdForItem = (item) =>
          item.source === 'USER' ? userProfileByUserId.get(String(item._id))?._id || null : item._id;

        if (sortBy === 'clientId') {
          for (const item of allMatched) {
            item._sortClientId =
              item.source === 'USER'
                ? userProfileByUserId.get(String(item._id))?.clientId || ''
                : item.clientId || '';
          }
          allMatched.sort(
            (a, b) =>
              compareMemberIds(a._sortClientId, b._sortClientId, sortOrder) ||
              compareNullableDates(a.sortDate, b.sortDate, -1) ||
              String(a._id).localeCompare(String(b._id))
          );
        } else if (sortBy === 'expiryDate' || sortBy === 'membershipStatus') {
          const allProfileIds = [
            ...userProfiles.map((p) => p._id),
            ...matchedWalkIns.map((p) => p._id),
          ];
          const allMems = await Membership.find({
            ...tenantMatch,
            $or: [
              ...(allUserIds.length > 0 ? [{ userId: { $in: allUserIds } }] : []),
              ...(allProfileIds.length > 0 ? [{ clientProfileId: { $in: allProfileIds } }] : []),
            ],
          })
            .select('userId clientProfileId status startDate expiryDate createdAt')
            .lean();

          const memsByUser = new Map();
          const memsByProfile = new Map();
          for (const m of allMems) {
            if (m.userId) {
              const k = String(m.userId);
              if (!memsByUser.has(k)) memsByUser.set(k, []);
              memsByUser.get(k).push(m);
            }
            if (m.clientProfileId) {
              const k = String(m.clientProfileId);
              if (!memsByProfile.has(k)) memsByProfile.set(k, []);
              memsByProfile.get(k).push(m);
            }
          }

          for (const item of allMatched) {
            const uId = item.source === 'USER' ? item._id : null;
            const pId = getProfileIdForItem(item);
            const seen = new Set();
            const combined = [];
            for (const m of [
              ...(uId ? memsByUser.get(String(uId)) || [] : []),
              ...(pId ? memsByProfile.get(String(pId)) || [] : []),
            ]) {
              const mid = String(m._id);
              if (!seen.has(mid)) {
                seen.add(mid);
                combined.push(m);
              }
            }
            const { effectiveStatus, effectiveExpiry } = resolveEffectiveMembership(combined);
            item._sortExpiry = effectiveExpiry;
            item._sortMemStatus = effectiveStatus;
          }

          if (sortBy === 'expiryDate') {
            allMatched.sort(
              (a, b) =>
                compareNullableDates(a._sortExpiry, b._sortExpiry, sortOrder) ||
                compareStrings(a.name, b.name, 1) ||
                String(a._id).localeCompare(String(b._id))
            );
          } else {
            allMatched.sort(
              (a, b) =>
                (getMembershipStatusRank(a._sortMemStatus) - getMembershipStatusRank(b._sortMemStatus)) * sortOrder ||
                compareNullableDates(a._sortExpiry, b._sortExpiry, 1) ||
                compareStrings(a.name, b.name, 1) ||
                String(a._id).localeCompare(String(b._id))
            );
          }
        } else if (sortBy === 'lastAttendanceAt') {
          const allProfileIds = [
            ...userProfiles.map((p) => p._id),
            ...matchedWalkIns.map((p) => p._id),
          ];
          const attRows =
            allProfileIds.length > 0
              ? await Attendance.aggregate([
                  { $match: { clientProfileId: { $in: allProfileIds } } },
                  { $group: { _id: '$clientProfileId', lastAttendanceAt: { $max: '$checkInTime' } } },
                ])
              : [];
          const attByPid = new Map(attRows.map((r) => [String(r._id), r.lastAttendanceAt]));
          for (const item of allMatched) {
            const pId = getProfileIdForItem(item);
            item._sortLastAtt = pId ? attByPid.get(String(pId)) || null : null;
          }
          allMatched.sort(
            (a, b) =>
              compareNullableDates(a._sortLastAtt, b._sortLastAtt, sortOrder) ||
              compareStrings(a.name, b.name, 1) ||
              String(a._id).localeCompare(String(b._id))
          );
        } else if (sortBy === 'biometricStatus') {
          const allProfileIds = [
            ...userProfiles.map((p) => p._id),
            ...matchedWalkIns.map((p) => p._id),
          ];
          const [enrs, mappings] =
            allProfileIds.length > 0
              ? await Promise.all([
                  BiometricEnrollment.find({ clientProfileId: { $in: allProfileIds } })
                    .select('clientProfileId assignedDeviceId status deviceUserSyncStatus')
                    .lean(),
                  BiometricUserMapping.find({ clientProfileId: { $in: allProfileIds }, status: 'ACTIVE' })
                    .select('clientProfileId deviceId')
                    .lean(),
                ])
              : [[], []];
          const enrByPid = new Map();
          for (const e of enrs) {
            const k = String(e.clientProfileId);
            if (!enrByPid.has(k)) enrByPid.set(k, []);
            enrByPid.get(k).push(e);
          }
          const mapByPid = new Map();
          for (const m of mappings) {
            const k = String(m.clientProfileId);
            if (!mapByPid.has(k)) mapByPid.set(k, new Set());
            if (m.deviceId) mapByPid.get(k).add(String(m.deviceId));
          }
          for (const item of allMatched) {
            const pId = getProfileIdForItem(item);
            const pidKey = pId ? String(pId) : null;
            const bio = pidKey
              ? resolveBiometricStatus(enrByPid.get(pidKey) || [], mapByPid.get(pidKey) || new Set())
              : { biometricStatus: 'NOT_CONFIGURED' };
            item._sortBioStatus = bio.biometricStatus;
          }
          allMatched.sort(
            (a, b) =>
              (getBiometricStatusRank(a._sortBioStatus) - getBiometricStatusRank(b._sortBioStatus)) * sortOrder ||
              compareStrings(a.name, b.name, 1) ||
              String(a._id).localeCompare(String(b._id))
          );
        }

        pageItems = allMatched.slice(skip, skip + limit);
      }
    } else if (includeUsers && !includeWalkIns) {
      let userQuery = User.find(userMatch)
        .sort({ [sortBy]: sortOrder, _id: sortOrder })
        .skip(skip)
        .limit(limit)
        .select('name email phone status branchId createdAt');
      if (useCaseInsensitiveCollation) {
        userQuery = userQuery.collation({ locale: 'en', strength: 2 });
      }
      const [countRes, users] = await Promise.all([
        User.countDocuments(userMatch),
        userQuery.lean(),
      ]);
      total = countRes;
      pageItems = users.map((u) => ({ ...u, source: 'USER', sortDate: u.createdAt }));
    } else if (!includeUsers && includeWalkIns) {
      const walkInSort = sortBy === 'createdAt' ? 'createdAt' : sortBy;
      let walkInQuery = ClientProfile.find(walkInMatch)
        .sort({ [walkInSort]: sortOrder, _id: sortOrder })
        .skip(skip)
        .limit(limit)
        .select('clientId name email phone branchId trainerId fitnessGoal experienceLevel age gender address joiningDate createdAt');
      if (useCaseInsensitiveCollation) {
        walkInQuery = walkInQuery.collation({ locale: 'en', strength: 2 });
      }
      const [countRes, walkIns] = await Promise.all([
        ClientProfile.countDocuments(walkInMatch),
        walkInQuery.lean(),
      ]);
      total = countRes;
      pageItems = walkIns.map((p) => ({
        ...p,
        source: 'WALKIN',
        status: 'NOT_CREATED',
        sortDate: p.joiningDate || p.createdAt,
      }));
    } else {
      const pipeline = [
        { $match: userMatch },
        {
          $project: {
            source: { $literal: 'USER' },
            name: 1,
            email: 1,
            phone: 1,
            status: 1,
            branchId: 1,
            createdAt: 1,
            sortDate: '$createdAt',
          },
        },
        {
          $unionWith: {
            coll: ClientProfile.collection.name,
            pipeline: [
              { $match: walkInMatch },
              {
                $project: {
                  source: { $literal: 'WALKIN' },
                  name: 1,
                  email: 1,
                  phone: 1,
                  status: { $literal: 'NOT_CREATED' },
                  branchId: 1,
                  createdAt: 1,
                  sortDate: { $ifNull: ['$joiningDate', '$createdAt'] },
                },
              },
            ],
          },
        },
        { $sort: { [sortField]: sortOrder, _id: sortOrder } },
        {
          $facet: {
            metadata: [{ $count: 'total' }],
            items: [{ $skip: skip }, { $limit: limit }],
          },
        },
      ];
      let agg = User.aggregate(pipeline);
      if (useCaseInsensitiveCollation) {
        agg = agg.collation({ locale: 'en', strength: 2 });
      }
      const aggRes = await agg;
      total = aggRes[0]?.metadata?.[0]?.total || 0;
      pageItems = aggRes[0]?.items || [];
    }

    // Hydrate ONLY the <= limit page items
    const pageUserIds = pageItems.filter((i) => i.source === 'USER').map((i) => i._id);
    const pageWalkInIds = pageItems.filter((i) => i.source === 'WALKIN').map((i) => i._id);
    const pageBranchIds = [...new Set(pageItems.map((i) => i.branchId).filter(Boolean).map(String))];

    const [branchesList, pageProfiles] = await Promise.all([
      pageBranchIds.length > 0
        ? Branch.find({ _id: { $in: pageBranchIds } }).select('name city').lean()
        : [],
      pageUserIds.length > 0 || pageWalkInIds.length > 0
        ? ClientProfile.find({
            ...tenantMatch,
            $or: [
              ...(pageUserIds.length > 0 ? [{ userId: { $in: pageUserIds } }] : []),
              ...(pageWalkInIds.length > 0 ? [{ _id: { $in: pageWalkInIds } }] : []),
            ],
          })
            .select('userId clientId fitnessGoal experienceLevel trainerId age gender address joiningDate createdAt')
            .populate('trainerId', 'name email phone status')
            .lean()
        : [],
    ]);

    const branchById = new Map(branchesList.map((b) => [String(b._id), b]));
    const profileByUserId = new Map();
    const profileById = new Map();
    for (const p of pageProfiles) {
      profileById.set(String(p._id), p);
      if (p.userId) profileByUserId.set(String(p.userId), p);
    }

    const allPageProfileIds = pageProfiles.map((p) => p._id);
    const allMemberships =
      pageUserIds.length > 0 || allPageProfileIds.length > 0
        ? await Membership.find({
            ...tenantMatch,
            $or: [
              ...(pageUserIds.length > 0 ? [{ userId: { $in: pageUserIds } }] : []),
              ...(allPageProfileIds.length > 0 ? [{ clientProfileId: { $in: allPageProfileIds } }] : []),
            ],
          })
            .select('userId clientProfileId planName status startDate expiryDate createdAt')
            .sort({ createdAt: -1 })
            .lean()
        : [];

    const membershipsByUserId = new Map();
    const membershipsByProfileId = new Map();
    for (const m of allMemberships) {
      if (m.userId) {
        const k = String(m.userId);
        if (!membershipsByUserId.has(k)) membershipsByUserId.set(k, []);
        membershipsByUserId.get(k).push(m);
      }
      if (m.clientProfileId) {
        const k = String(m.clientProfileId);
        if (!membershipsByProfileId.has(k)) membershipsByProfileId.set(k, []);
        membershipsByProfileId.get(k).push(m);
      }
    }

    const pickMemberships = (uId, pId) => {
      const seenIds = new Set();
      const combined = [];
      for (const m of [
        ...(uId ? membershipsByUserId.get(String(uId)) || [] : []),
        ...(pId ? membershipsByProfileId.get(String(pId)) || [] : []),
      ]) {
        const mid = String(m._id);
        if (!seenIds.has(mid)) {
          seenIds.add(mid);
          combined.push(m);
        }
      }
      return resolveEffectiveMembership(combined);
    };

    const trainerIds = new Set();
    for (const p of pageProfiles) {
      if (p.trainerId?._id && p.trainerId.status === 'ACTIVE') {
        trainerIds.add(String(p.trainerId._id));
      }
    }
    const trainerPhotoMap = new Map();
    if (trainerIds.size > 0) {
      const tProfs = await TrainerProfile.find({ userId: { $in: Array.from(trainerIds) } })
        .select('userId profilePhoto profileImage')
        .lean();
      for (const tp of tProfs) {
        trainerPhotoMap.set(String(tp.userId), serializeTrainerPhoto(tp));
      }
    }

    const [
      pageEnrollments,
      pageMappings,
      pageLastAttendance,
      pageOutstandingInvoices,
      dirStats,
    ] = await Promise.all([
      allPageProfileIds.length > 0
        ? BiometricEnrollment.find({ clientProfileId: { $in: allPageProfileIds } })
            .select('clientProfileId assignedDeviceId status deviceUserSyncStatus')
            .lean()
        : Promise.resolve([]),
      allPageProfileIds.length > 0
        ? BiometricUserMapping.find({ clientProfileId: { $in: allPageProfileIds }, status: 'ACTIVE' })
            .select('clientProfileId deviceId')
            .lean()
        : Promise.resolve([]),
      allPageProfileIds.length > 0
        ? Attendance.aggregate([
            { $match: { clientProfileId: { $in: allPageProfileIds } } },
            { $sort: { checkInTime: -1 } },
            { $group: { _id: '$clientProfileId', lastAttendanceAt: { $first: '$checkInTime' } } },
          ])
        : Promise.resolve([]),
      allPageProfileIds.length > 0
        ? Invoice.aggregate([
            {
              $match: {
                ...tenantMatch,
                clientProfileId: { $in: allPageProfileIds },
                balanceAmount: { $gt: 0 },
                status: { $nin: ['CANCELLED', 'VOID'] },
              },
            },
            { $group: { _id: '$clientProfileId', outstandingAmount: { $sum: '$balanceAmount' } } },
          ])
        : Promise.resolve([]),
      require('../services/memberStatsService').computeOperationalMemberStats({
        tenantId: req.tenantId || null,
        branchId: baseUserScope.branchId || null,
        now,
      }),
    ]);

    const bioEnrByProfile = new Map();
    for (const e of pageEnrollments) {
      const pid = String(e.clientProfileId);
      if (!bioEnrByProfile.has(pid)) bioEnrByProfile.set(pid, []);
      bioEnrByProfile.get(pid).push(e);
    }

    const bioMapDevicesByProfile = new Map();
    for (const m of pageMappings) {
      const pid = String(m.clientProfileId);
      if (!bioMapDevicesByProfile.has(pid)) bioMapDevicesByProfile.set(pid, new Set());
      if (m.deviceId) bioMapDevicesByProfile.get(pid).add(String(m.deviceId));
    }

    const lastAttByProfile = new Map(pageLastAttendance.map((r) => [String(r._id), r.lastAttendanceAt]));
    const outstandingByProfile = new Map(pageOutstandingInvoices.map((r) => [String(r._id), r.outstandingAmount]));

    const computeMemberBioStatus = (pid) => {
      if (!pid) return { biometricStatus: 'NOT_CONFIGURED', biometricDeviceCount: 0 };
      const enrs = bioEnrByProfile.get(String(pid)) || [];
      const mappedDevices = bioMapDevicesByProfile.get(String(pid)) || new Set();
      return resolveBiometricStatus(enrs, mappedDevices);
    };

    // Operational summary from centralized memberStatsService (excludes deleted/orphaned records)

    const pagedClients = pageItems.map((item) => {
      const isUser = item.source === 'USER';
      const profile = isUser
        ? profileByUserId.get(String(item._id)) || null
        : profileById.get(String(item._id)) || item;
      const branch = item.branchId ? branchById.get(String(item.branchId)) || null : null;
      const { activeMembership, latestMembership } = pickMemberships(
        isUser ? item._id : null,
        profile?._id || null
      );

      let membershipPayload = null;
      if (activeMembership) {
        const expMs = new Date(activeMembership.expiryDate).getTime();
        const isExpiringSoon = expMs >= now.getTime() && expMs <= sevenDaysFromNow.getTime();
        membershipPayload = {
          id: activeMembership._id,
          planName: activeMembership.planName,
          status: isExpiringSoon ? 'EXPIRING_SOON' : 'ACTIVE',
          rawStatus: 'ACTIVE',
          startDate: activeMembership.startDate,
          expiryDate: activeMembership.expiryDate,
          isExpired: false,
          isExpiringSoon,
        };
      } else if (latestMembership) {
        const isCancelled = latestMembership.status === 'CANCELLED';
        const isPending = latestMembership.status === 'PENDING' || latestMembership.status === 'PENDING_PAYMENT';
        const isFrozen = latestMembership.status === 'FROZEN';
        const isExpired =
          !isCancelled &&
          !isPending &&
          !isFrozen &&
          (latestMembership.status === 'EXPIRED' || new Date(latestMembership.expiryDate) < now);
        membershipPayload = {
          id: latestMembership._id,
          planName: latestMembership.planName,
          status: isExpired ? 'EXPIRED' : latestMembership.status,
          startDate: latestMembership.startDate,
          expiryDate: latestMembership.expiryDate,
          isExpired,
          isExpiringSoon: false,
        };
      }

      let assignedTrainer =
        profile?.trainerId && profile.trainerId.status === 'ACTIVE'
          ? {
              _id: profile.trainerId._id,
              name: profile.trainerId.name,
              email: profile.trainerId.email,
              phone: profile.trainerId.phone,
            }
          : null;
      if (assignedTrainer) {
        const photoData = trainerPhotoMap.get(String(assignedTrainer._id));
        if (photoData) assignedTrainer = { ...assignedTrainer, ...photoData };
      }

      const bioInfo = computeMemberBioStatus(profile?._id);

      return {
        id: item._id,
        userId: isUser ? item._id : null,
        profileId: profile?._id || null,
        clientId: profile?.clientId || '',
        legacyMemberId: profile?.legacyMemberId || '',
        idReconciliationStatus: profile?.idReconciliationStatus || 'UNIFIED',
        registrationSource: isUser ? 'ONLINE_ACCOUNT' : 'WALK_IN',
        name: item.name,
        email: item.email,
        phone: item.phone,
        ...(isUser ? {} : {
          age: profile?.age ?? null,
          gender: profile?.gender || '',
          address: profile?.address || '',
          accountAccessStatus: 'NOT_CREATED',
        }),
        status: isUser ? item.status : 'NOT_CREATED',
        branch,
        branchId: branch?._id || item.branchId || null,
        createdAt: item.sortDate || item.createdAt,
        joiningDate: profile?.joiningDate || item.createdAt,
        fitnessGoal: profile?.fitnessGoal || 'General Fitness',
        experienceLevel: profile?.experienceLevel || 'Beginner',
        trainer: assignedTrainer,
        hasActiveMembership: Boolean(activeMembership),
        membership: membershipPayload,
        biometricStatus: bioInfo.biometricStatus,
        biometricDeviceCount: bioInfo.biometricDeviceCount,
        lastAttendanceAt: profile?._id ? lastAttByProfile.get(String(profile._id)) || null : null,
        outstandingAmount: profile?._id ? outstandingByProfile.get(String(profile._id)) || 0 : 0,
      };
    });

    const paginationMeta = buildPaginationMeta({ page, limit, total });

    res.status(200).json({
      success: true,
      ...paginationMeta,
      summary: {
        totalMembers: dirStats.totalMembers,
        activeMembers: dirStats.activeMembers,
        expiringSoon: dirStats.expiringSoon,
        expiredMembers: dirStats.expiredMembers,
        noMembership: dirStats.noMembership,
        deletedMembers: dirStats.deletedMembers,
      },
      clients: pagedClients,
    });
  } catch (err) {
    next(err);
  }
};

const getClientDetails = async (req, res, next) => {
  try {
    const { id } = req.params;
    let profileOnly = null;
    let client = await User.findOne({ _id: id, role: 'CLIENT' }).populate('branchId');
    if (!client) profileOnly = await ClientProfile.findOne({ _id: id, userId: null }).populate('branchId').populate('trainerId', 'name email phone');
    if (!client && !profileOnly) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }
    assertSameTenant(req, (client || profileOnly).tenantId, 'Client');

    const profile = profileOnly || await ClientProfile.findOne({ userId: id }).populate('trainerId', 'name email phone');
    let assignedTrainerPhoto = null;
    if (profile?.trainerId?._id) {
      const tProf = await TrainerProfile.findOne({ userId: profile.trainerId._id }).select('profilePhoto profileImage').lean();
      assignedTrainerPhoto = serializeTrainerPhoto(tProf);
    }
    const identityQuery = client
      ? profile
        ? { $or: [{ userId: client._id }, { clientProfileId: profile._id }] }
        : { userId: client._id }
      : { clientProfileId: profile._id };
    const memberships = await Membership.find(identityQuery)
      .sort({ expiryDate: -1, createdAt: -1 })
      .populate('branchId', 'city name')
      .populate('renewedBy', 'name role');
    const payments = await Payment.find(identityQuery).sort({ date: -1 }).populate('branchId', 'city');
    const attendances = client ? await Attendance.find({ userId: id }).sort({ date: -1 }).limit(30).populate('branchId', 'city') : [];
    const workouts = client ? await WorkoutPlan.find({ assignedTo: id }).sort({ createdAt: -1 }) : [];
    const workoutSessions = client ? await WorkoutSession.find({ userId: id }).sort({ date: -1 }).limit(10) : [];
    const progressRecords = client ? await ProgressRecord.find({ userId: id }).sort({ date: -1 }).limit(20) : [];

    const now = new Date();
    const endOfToday = getKolkataEndOfToday();
    // Strictly ACTIVE membership only - never fall back to expired or pending memberships
    const activeMembership = memberships.find(
      (m) => m.status === 'ACTIVE' && new Date(m.startDate) <= endOfToday && new Date(m.expiryDate) >= now
    ) || null;
    const latestMembership = !activeMembership ? memberships[0] || null : null;

    const biometricEnrollmentService = require('../services/biometricEnrollmentService');
    const biometricSummary = await biometricEnrollmentService
      .getClientBiometricSummary({
        clientProfileId: profile?._id || null,
        userId: client?._id || null,
        branchId: client?.branchId?._id || client?.branchId || profile?.branchId?._id || profile?.branchId || null,
        hasActiveMembership: Boolean(activeMembership),
      })
      .catch(() => null);

    res.status(200).json({
      success: true,
      client: {
        id: client?._id || profile._id,
        clientId: profile?.clientId || '',
        name: client?.name || profile.name,
        email: client?.email || profile.email,
        phone: client?.phone || profile.phone,
        status: client?.status || 'NOT_CREATED',
        accountAccessStatus: profile?.accountAccessStatus || 'ACTIVE',
        branch: client?.branchId || profile.branchId,
        createdAt: client?.createdAt || profile.joiningDate,
        whatsappOptIn: Boolean(client?.whatsappOptIn),
        whatsappOptInAt: client?.whatsappOptInAt,
      },
      profile: profile
        ? {
            ...(typeof profile.toObject === 'function' ? profile.toObject() : profile),
            trainerId: profile.trainerId
              ? {
                  ...(typeof profile.trainerId.toObject === 'function' ? profile.trainerId.toObject() : profile.trainerId),
                  ...(assignedTrainerPhoto || {}),
                }
              : null,
          }
        : null,
      activeMembership,
      latestMembership,
      biometricSummary,
      memberships,
      payments,
      attendances,
      workouts,
      workoutSessions,
      progressRecords,
    });
  } catch (err) {
    next(err);
  }
};

const createClient = async (req, res, next) => {
  try {
    const { name, email = '', phone = '', branchId, createLoginAccess = false, fitnessGoal, experienceLevel, trainerId, registrationDate, gender, age, dateOfBirth, address, emergencyContact, notes } = req.body;
    const adminBranch = req.user?.branchId?._id || req.user?.branchId;
    if (adminBranch && branchId && String(adminBranch) !== String(branchId)) {
      return res.status(403).json({ success: false, message: 'Access denied: cannot create client under another branch.' });
    }
    const targetBranchId = adminBranch ? String(adminBranch) : branchId;
    if (!name?.trim() || !targetBranchId || !mongoose.Types.ObjectId.isValid(targetBranchId)) return res.status(400).json({ success: false, message: 'Full name and a valid branch are required.' });
    const normalizedPhone = phone ? normalizeIndianPhone(phone) : null;
    if (phone && !normalizedPhone) return res.status(400).json({ success: false, message: 'Enter a valid Indian phone number or leave it blank.' });
    const cleanEmail = email ? String(email).trim().toLowerCase() : '';
    if (createLoginAccess && !cleanEmail) return res.status(400).json({ success: false, message: 'A valid email is required to create login access and send a secure invitation.' });

    const clientTenantId = requireTenantId(req);
    const tenantFilter = { tenantId: clientTenantId };
    const { assertWithinPlanLimit, assertFeatureEntitled, releaseReservedSlot } = require('../services/saasUsageEntitlementService');

    const hasValidTrainerId = Boolean(trainerId && mongoose.Types.ObjectId.isValid(trainerId));
    const orConditions = [
      ...(normalizedPhone ? [{ phone: normalizedPhone }] : []),
      ...(cleanEmail ? [{ email: cleanEmail }] : []),
    ];

    // Run independent branch, trainer, duplicate, user, and feature-entitlement checks in parallel
    // and reuse branchDoc (eliminates duplicate Branch.findOne round trip).
    const [branchDoc, tUser, duplicate, existingUser] = await Promise.all([
      assertBranchBelongsToTenant(targetBranchId, req, { requireActive: true }),
      hasValidTrainerId
        ? User.findOne({ _id: trainerId, ...tenantFilter, role: 'TRAINER', status: 'ACTIVE' }).select('_id').lean()
        : Promise.resolve(null),
      orConditions.length > 0
        ? ClientProfile.findOne({ ...tenantFilter, $or: orConditions }).populate('userId', 'name email phone')
        : Promise.resolve(null),
      createLoginAccess ? User.findOne({ email: cleanEmail }).select('_id').lean() : Promise.resolve(null),
      createLoginAccess ? assertFeatureEntitled(clientTenantId, 'CLIENT_LOGIN') : Promise.resolve(null),
    ]);

    let validatedTrainerId = null;
    if (hasValidTrainerId) {
      if (!tUser) return res.status(400).json({ success: false, message: 'Selected trainer does not belong to your organization or is inactive.' });
      validatedTrainerId = tUser._id;
    }
    if (duplicate) return res.status(409).json({ success: false, message: 'A matching client profile already exists. Verify the existing client before registering again.', existingClient: { id: duplicate._id, name: duplicate.name || duplicate.userId?.name, phone: duplicate.phone || duplicate.userId?.phone, email: duplicate.email || duplicate.userId?.email } });
    if (existingUser) return res.status(409).json({ success: false, message: 'This email is already linked to an account.' });

    // Creating a ClientProfile without an active Membership consumes 0 active-member slots.
    // Verify the tenant is entitled to CLIENT_MANAGEMENT (active-member quota is enforced atomically on membership activation).
    await assertFeatureEntitled(clientTenantId, 'CLIENT_MANAGEMENT');
    let reservedMemberSlot = false;

    let user = null;
    let rawActivationToken = null;
    let profile = null;
    try {
      if (createLoginAccess) {
        rawActivationToken = generateSecureToken();
        user = await User.create({ tenantId: clientTenantId, name: name.trim(), email: cleanEmail, phone: normalizedPhone || '', branchId: targetBranchId, role: 'CLIENT', status: 'PENDING_ACTIVATION', activationTokenHash: hashToken(rawActivationToken), activationTokenExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), activationSentAt: new Date() });
      }
      const parsedAge = age !== undefined && age !== '' && age !== null ? Number(age) : null;
      profile = await ClientProfile.create({ tenantId: clientTenantId, userId: user?._id || null, name: name.trim(), email: cleanEmail, phone: normalizedPhone || '', branchId: targetBranchId, gender, age: Number.isFinite(parsedAge) ? parsedAge : null, dateOfBirth: dateOfBirth || null, address, emergencyContact, notes, fitnessGoal: fitnessGoal || 'General Fitness', experienceLevel: experienceLevel || 'Beginner', trainerId: validatedTrainerId, joiningDate: registrationDate ? new Date(registrationDate) : new Date(), registrationSource: 'ADMIN_REGISTERED', accountAccessStatus: user ? 'INVITATION_PENDING' : 'NOT_CREATED' });
    } catch (createErr) {
      if (reservedMemberSlot) await releaseReservedSlot(clientTenantId, 'activeMembers');
      throw createErr;
    }

    // Persist biometric consent synchronously (when enabled & agreed) before confirming registration success.
    // Then durably record the enrollment intent in OutboxEvent (backed by BullMQ OUTBOX_EVENTS) so it
    // survives restarts, crashes, deployments, and temporary Redis outages.
    const biometricSyncRequested = Boolean(req.body.biometricEnrollment?.enabled);
    let biometricSyncStatus = 'NOT_REQUESTED';
    if (biometricSyncRequested) {
      const bioConsentAgreed = Boolean(
        req.body.biometricEnrollment.consentAgreed ?? req.body.biometricConsentAgreed ?? true
      );
      if (bioConsentAgreed) {
        const BiometricConsent = require('../models/BiometricConsent');
        await BiometricConsent.findOneAndUpdate(
          { clientProfileId: profile._id, branchId: targetBranchId },
          {
            $setOnInsert: {
              clientProfileId: profile._id,
              userId: user?._id || null,
              branchId: targetBranchId,
              consentGiven: true,
              consentVersion: 'v1.0',
              ipAddress: req.ip || '',
              status: 'GRANTED',
              consentedAt: new Date(),
            },
          },
          { upsert: true, returnDocument: 'after' }
        );
      }
      try {
        const { enqueueOutboxEvent } = require('../services/outboxService');
        const outboxDoc = await enqueueOutboxEvent({
          tenantId: clientTenantId,
          eventType: 'MEMBER_BIOMETRIC_ENROLL',
          entityType: 'ClientProfile',
          entityId: profile._id,
          idempotencyKey: `bio-enroll:${profile._id}:${targetBranchId}`,
          payload: {
            clientProfileId: String(profile._id),
            userId: user?._id ? String(user._id) : null,
            branchId: String(targetBranchId),
            deviceId: req.body.biometricEnrollment.deviceId ? String(req.body.biometricEnrollment.deviceId) : null,
            biometricUserId: req.body.biometricEnrollment.biometricUserId || '',
            consentAgreed: bioConsentAgreed,
            ipAddress: req.ip || '',
            source: 'WALK_IN',
            actorUserId: req.user?._id ? String(req.user._id) : null,
            actorRole: req.user?.role || 'ADMIN',
          },
        });
        biometricSyncStatus = outboxDoc?._id ? 'QUEUED' : 'ENQUEUE_FAILED';
      } catch (enqueueErr) {
        console.error('[MEMBER_REGISTER_OUTBOX] Failed to durably enqueue biometric enrollment:', enqueueErr?.message || enqueueErr);
        biometricSyncStatus = 'ENQUEUE_FAILED';
      }
    }

    const emailConfigured = isEmailConfigured();
    let activationUrl = null;
    if (user && rawActivationToken) {
      activationUrl = `${getFrontendBaseUrl()}/activate-account/${rawActivationToken}`;
      if (emailConfigured) {
        const emailPayload = {
          to: user.email,
          clientName: user.name,
          branchName: branchDoc?.city ? `${branchDoc.city} Branch` : 'Man & Machine',
          activationUrl,
          expiresInHours: 24,
        };
        setImmediate(() => {
          sendClientInvitation(emailPayload).catch((err) => {
            console.error('Background client invitation email failed:', err?.message || err);
          });
        });
      }
    }

    setImmediate(() => {
      const communicationService = require('../services/communicationService');
      communicationService.triggerClientWelcome({ client: profile, branch: { _id: targetBranchId } });
    });

    try {
      const { recordAuditEvent } = require('../services/employeeAuditService');
      await recordAuditEvent({
        tenantId: clientTenantId,
        branchId: targetBranchId,
        actor: req.user,
        module: 'MEMBERS',
        action: 'MEMBER_CREATED',
        targetEntity: 'ClientProfile',
        targetId: String(profile._id),
        entityDisplayId: profile.clientId || '',
        entityName: profile.name || '',
        newState: {
          clientId: profile.clientId || '',
          name: profile.name || '',
          branchId: String(targetBranchId),
          accountAccessStatus: profile.accountAccessStatus,
        },
        reason: 'Member registered',
        ipAddress: req.ip || '',
        userAgent: req.headers['user-agent'] || '',
      }).catch(() => {});
      const dashboardCache = require('../utils/dashboardCache');
      dashboardCache.invalidateAdminDashboards(clientTenantId);
    } catch {}

    res.status(201).json({
      success: true,
      message: !user
        ? 'Walk-in client profile created without login access.'
        : emailConfigured
        ? 'Client profile created and activation invitation queued for email delivery.'
        : 'Client profile created (Pending Activation). Email delivery is not configured — share the manual activation link.',
      client: { id: profile._id, profileId: profile._id, clientId: profile.clientId, userId: user?._id || null, name: profile.name, email: profile.email, phone: profile.phone, age: profile.age, gender: profile.gender, address: profile.address, accountAccessStatus: profile.accountAccessStatus, branchId: targetBranchId, createdAt: profile.createdAt },
      biometricSyncStatus,
      ...(user ? {
        emailConfigured,
        emailDelivered: emailConfigured,
        emailNotice: emailConfigured ? null : 'Email delivery is not configured.',
        manualActivationUrl: emailConfigured ? undefined : activationUrl,
      } : {}),
    });
  } catch (err) {
    next(err);
  }
};

const updateClient = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid client ID.' });
    }
    const tenantFilter = getTenantFilter(req);
    const { name, phone, email, branchId, fitnessGoal, experienceLevel, whatsappOptIn, gender, age, dateOfBirth, address, emergencyContact, notes } = req.body;

    const user = await User.findOne({ _id: id, ...tenantFilter, role: 'CLIENT' });
    const walkInProfile = user ? null : await ClientProfile.findOne({ _id: id, ...tenantFilter, userId: null });
    if (!user && !walkInProfile) return res.status(404).json({ success: false, message: 'Client not found' });

    const existingBranchId = walkInProfile?.branchId || user?.branchId;
    enforceAdminBranchAccess(req.user, existingBranchId);

    if (branchId !== undefined && branchId !== null && branchId !== '') {
      await assertBranchBelongsToTenant(branchId, req, { requireActive: true });
      enforceAdminBranchAccess(req.user, branchId);
    }

    if (user && name) user.name = name.trim();
    if (user && phone) user.phone = phone.trim();
    if (user && email) user.email = email.toLowerCase().trim();
    if (user && branchId && mongoose.Types.ObjectId.isValid(branchId)) user.branchId = branchId;
    if (user && typeof whatsappOptIn === 'boolean') {
      user.whatsappOptIn = whatsappOptIn;
      user.whatsappOptInAt = whatsappOptIn ? new Date() : user.whatsappOptInAt;
      user.whatsappOptOutAt = whatsappOptIn ? null : new Date();
    }
    if (user) await user.save();

    let profile = walkInProfile || await ClientProfile.findOne({ userId: id, ...tenantFilter });
    const auditBeforeProfile = profile
      ? {
          name: profile.name || '',
          phone: profile.phone || '',
          email: profile.email || '',
          branchId: profile.branchId ? String(profile.branchId) : '',
          fitnessGoal: profile.fitnessGoal || '',
          experienceLevel: profile.experienceLevel || '',
          gender: profile.gender || '',
          age: profile.age ?? null,
          dateOfBirth: profile.dateOfBirth ? new Date(profile.dateOfBirth).toISOString().slice(0, 10) : '',
          address: profile.address || '',
          emergencyContact: profile.emergencyContact || '',
          notes: profile.notes || '',
        }
      : null;
    if (profile) {
      if (name) profile.name = name.trim();
      if (phone !== undefined) profile.phone = phone ? String(phone).trim() : '';
      if (email !== undefined) profile.email = email ? String(email).toLowerCase().trim() : '';
      if (fitnessGoal) profile.fitnessGoal = fitnessGoal;
      if (experienceLevel) profile.experienceLevel = experienceLevel;
      if (gender !== undefined) profile.gender = gender;
      if (age !== undefined) {
        const parsedAge = age !== '' && age !== null ? Number(age) : null;
        profile.age = Number.isFinite(parsedAge) ? parsedAge : null;
      }
      if (dateOfBirth !== undefined) profile.dateOfBirth = dateOfBirth ? new Date(dateOfBirth) : null;
      if (address !== undefined) profile.address = address;
      if (emergencyContact !== undefined) profile.emergencyContact = emergencyContact;
      if (notes !== undefined) profile.notes = notes;
      if (branchId && mongoose.Types.ObjectId.isValid(branchId)) profile.branchId = branchId;
      await profile.save();
    }

    if (profile) {
      if (auditBeforeProfile) {
        const auditAfterProfile = {
          name: profile.name || '',
          phone: profile.phone || '',
          email: profile.email || '',
          branchId: profile.branchId ? String(profile.branchId) : '',
          fitnessGoal: profile.fitnessGoal || '',
          experienceLevel: profile.experienceLevel || '',
          gender: profile.gender || '',
          age: profile.age ?? null,
          dateOfBirth: profile.dateOfBirth ? new Date(profile.dateOfBirth).toISOString().slice(0, 10) : '',
          address: profile.address || '',
          emergencyContact: profile.emergencyContact || '',
          notes: profile.notes || '',
        };
        const { recordAuditEvent, computeStateDiff } = require('../services/employeeAuditService');
        const diff = computeStateDiff(auditBeforeProfile, auditAfterProfile);
        if (diff.changedFields.length > 0) {
          await recordAuditEvent({
            tenantId: getTenantId(req) || profile.tenantId || null,
            branchId: profile.branchId || existingBranchId || null,
            actor: req.user,
            module: 'MEMBERS',
            action: diff.changedFields.includes('branchId') ? 'MEMBER_BRANCH_TRANSFERRED' : 'MEMBER_PROFILE_UPDATED',
            targetEntity: 'ClientProfile',
            targetId: String(profile._id),
            entityDisplayId: profile.clientId || '',
            entityName: profile.name || user?.name || '',
            changedFields: diff.changedFields,
            previousState: diff.previousState,
            newState: diff.newState,
            reason: String(req.body.reason || '').trim() || 'Member profile updated',
            ipAddress: req.ip || '',
            userAgent: req.headers['user-agent'] || '',
          }).catch(() => {});
        }
      }
      setImmediate(() => {
        const communicationService = require('../services/communicationService');
        communicationService.triggerClientUpdated({ client: profile, branch: { _id: profile.branchId } });
      });
    }

    res.status(200).json({ success: true, message: 'Client updated successfully', client: user ? user.toSafeObject() : { id: profile._id, name: profile.name, email: profile.email, phone: profile.phone, status: 'NOT_CREATED' } });
  } catch (err) {
    next(err);
  }
};

const createClientLoginAccess = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid client ID.' });
    }
    const tenantId = requireTenantId(req);
    const { assertFeatureEntitled } = require('../services/saasUsageEntitlementService');
    await assertFeatureEntitled(tenantId, 'CLIENT_LOGIN');
    const tenantFilter = { tenantId };
    const profile = await ClientProfile.findOne({ _id: req.params.id, ...tenantFilter });
    if (!profile) return res.status(404).json({ success: false, message: 'Client profile not found.' });
    enforceAdminBranchAccess(req.user, profile.branchId);
    if (profile.userId) return res.status(409).json({ success: false, message: 'Login access already exists for this client.' });
    if (!profile.email) return res.status(400).json({ success: false, message: 'A valid email is required for the current secure activation method.' });
    if (await User.findOne({ email: profile.email })) return res.status(409).json({ success: false, message: 'This email is already linked to an account.' });
    const rawToken = generateSecureToken();

    await runWithOptionalTransaction(async (session) => {
      const opts = session ? { session } : {};
      const [user] = await User.create(
        [
          {
            tenantId,
            name: profile.name,
            email: profile.email,
            phone: profile.phone || '',
            branchId: profile.branchId,
            role: 'CLIENT',
            status: 'PENDING_ACTIVATION',
            activationTokenHash: hashToken(rawToken),
            activationTokenExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            activationSentAt: new Date(),
          },
        ],
        opts
      );

      profile.userId = user._id;
      profile.accountAccessStatus = 'INVITATION_PENDING';
      await profile.save(opts);

      // Safely link walk-in historical records belonging to this profile, tenant & branch without overwriting existing refs
      const branchScope = profile.branchId ? { branchId: profile.branchId } : {};
      await Promise.all([
        Membership.updateMany(
          { ...tenantFilter, clientProfileId: profile._id, userId: null, ...branchScope },
          { $set: { userId: user._id } },
          opts
        ),
        Payment.updateMany(
          { ...tenantFilter, clientProfileId: profile._id, userId: null, ...branchScope },
          { $set: { userId: user._id } },
          opts
        ),
        Invoice.updateMany(
          { ...tenantFilter, clientProfileId: profile._id, clientId: null, ...branchScope },
          { $set: { clientId: user._id } },
          opts
        ),
      ]);

      await syncClientProfileMembership({ userId: user._id, clientProfileId: profile._id, session });
    });

    logSecurityEvent({
      action: 'CLIENT_LOGIN_CREATED',
      actorUserId: req.user._id,
      actorRole: req.user.role,
      tenantId,
      targetEntity: 'ClientProfile',
      targetId: profile._id,
      outcome: 'SUCCESS',
      reason: 'Created invitation-based login access for walk-in client',
      req,
    });

    const activationUrl = `${getFrontendBaseUrl()}/activate-account/${rawToken}`;
    const branchDoc = profile.branchId ? await Branch.findOne({ _id: profile.branchId, ...tenantFilter }).select('city name').lean() : null;
    const emailResult = await sendClientInvitation({
      to: profile.email,
      clientName: profile.name,
      branchName: branchDoc?.city ? `${branchDoc.city} Branch` : 'Man & Machine',
      activationUrl,
      expiresInHours: 24,
    });
    res.status(201).json({
      success: true,
      message: emailResult.delivered
        ? 'Login access created and activation invitation emailed.'
        : 'Login access created. Share the secure, single-use activation link through an approved channel.',
      accountAccessStatus: profile.accountAccessStatus,
      emailConfigured: emailResult.configured,
      emailDelivered: emailResult.delivered,
      emailNotice: emailResult.reason || null,
      manualActivationUrl: emailResult.delivered ? undefined : activationUrl,
    });
  } catch (err) { next(err); }
};

const resendClientInvitation = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid client ID.' });
    }
    const tenantFilter = getTenantFilter(req);
    const profile = await ClientProfile.findOne({ _id: req.params.id, ...tenantFilter }).populate('branchId', 'name city');
    if (!profile) return res.status(404).json({ success: false, message: 'Client profile not found.' });
    enforceAdminBranchAccess(req.user, profile.branchId?._id || profile.branchId);
    if (!profile.userId) {
      return res.status(400).json({ success: false, message: 'Client does not have login access yet. Use Create Login Access instead.' });
    }

    const user = await User.findOne({ _id: profile.userId, ...tenantFilter, role: 'CLIENT' });
    if (!user) return res.status(404).json({ success: false, message: 'Linked user account not found.' });
    if (user.status !== 'PENDING_ACTIVATION') {
      return res.status(400).json({
        success: false,
        message: 'This client has already activated their account. Use Reset Password if they need access recovery.',
      });
    }

    const rawToken = generateSecureToken(32);
    user.activationTokenHash = hashToken(rawToken);
    user.activationTokenExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    user.activationSentAt = new Date();
    user.activationUsedAt = null;
    await user.save({ validateBeforeSave: false });

    const activationUrl = `${getFrontendBaseUrl()}/activate-account/${rawToken}`;
    const emailResult = await sendClientInvitation({
      to: user.email,
      clientName: user.name,
      branchName: profile.branchId?.city ? `${profile.branchId.city} Branch` : 'Man & Machine',
      activationUrl,
      expiresInHours: 24,
    });

    res.status(200).json({
      success: true,
      message: emailResult.delivered
        ? 'A new activation invitation has been emailed. Any previous link is now invalid.'
        : 'New activation link generated (previous link invalidated). Email delivery is not configured — share the manual activation link.',
      emailConfigured: emailResult.configured,
      emailDelivered: emailResult.delivered,
      emailNotice: emailResult.reason || null,
      manualActivationUrl: emailResult.delivered ? undefined : activationUrl,
    });
  } catch (err) {
    next(err);
  }
};

const updateClientStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid client ID.' });
    }
    const tenantFilter = getTenantFilter(req);
    const { status } = req.body;

    if (!['ACTIVE', 'SUSPENDED', 'INACTIVE'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status value' });
    }

    let user = await User.findOne({ _id: id, ...tenantFilter, role: 'CLIENT' });
    let profile = user
      ? await ClientProfile.findOne({ userId: user._id, ...tenantFilter })
      : await ClientProfile.findOne({ _id: id, ...tenantFilter });

    if (!user && profile?.userId) {
      user = await User.findOne({ _id: profile.userId, ...tenantFilter, role: 'CLIENT' });
    }

    if (!user && !profile) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }

    enforceAdminBranchAccess(req.user, profile?.branchId || user?.branchId);

    const prevStatus = profile?.status || user?.status || '';
    if (user) {
      user.status = status;
      if (status === 'SUSPENDED' || status === 'INACTIVE') {
        user.tokenVersion = (user.tokenVersion || 0) + 1;
      }
      await user.save();
    }

    if (profile) {
      profile.status = status;
      await profile.save();
      const { syncBiometricAccessForClient } = require('../services/membershipEligibilityService');
      await syncBiometricAccessForClient(profile, { actorUserId: req.user?._id || null });
    }

    if (prevStatus !== status) {
      const { recordAuditEvent } = require('../services/employeeAuditService');
      await recordAuditEvent({
        tenantId: getTenantId(req),
        branchId: profile?.branchId || user?.branchId || null,
        actor: req.user,
        module: 'MEMBERS',
        action: 'MEMBER_STATUS_CHANGED',
        targetEntity: 'ClientProfile',
        targetId: String(profile?._id || user?._id),
        entityDisplayId: profile?.clientId || '',
        entityName: profile?.name || user?.name || '',
        changedFields: ['status'],
        previousState: { status: prevStatus },
        newState: { status },
        reason: String(req.body.reason || '').trim() || `Member status changed to ${status}`,
        severity: status === 'ACTIVE' ? 'INFO' : 'SENSITIVE',
        ipAddress: req.ip || '',
        userAgent: req.headers['user-agent'] || '',
      }).catch(() => {});
    }

    logSecurityEvent({
      action: status === 'ACTIVE' ? 'CLIENT_ACTIVATED' : 'CLIENT_SUSPENDED',
      actorUserId: req.user._id,
      actorRole: req.user.role,
      tenantId: getTenantId(req),
      targetEntity: 'ClientProfile',
      targetId: profile?._id || user?._id,
      outcome: 'SUCCESS',
      reason: `Client status updated to ${status}`,
      req,
    });

    res.status(200).json({
      success: true,
      message: `Account status updated to ${status}`,
      client: user ? user.toSafeObject() : { _id: profile._id, name: profile.name, status: profile.status },
    });
  } catch (err) {
    next(err);
  }
};

const assignTrainer = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { trainerId } = req.body;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid client ID.' });
    }
    const tenantFilter = getTenantFilter(req);

    // Support both userId (regular clients) and profileId (walk-in clients) within the caller's tenant
    let profile = await ClientProfile.findOne({ userId: id, ...tenantFilter });
    if (!profile) {
      profile = await ClientProfile.findOne({ _id: id, ...tenantFilter });
    }
    if (!profile) {
      return res.status(404).json({ success: false, message: 'Client profile not found' });
    }
    enforceAdminBranchAccess(req.user, profile.branchId);

    let nextTrainerId = null;
    if (trainerId) {
      if (!mongoose.Types.ObjectId.isValid(trainerId)) {
        return res.status(400).json({ success: false, message: 'Invalid trainer ID provided.' });
      }
      const activeTrainer = await User.findOne({
        _id: trainerId,
        ...tenantFilter,
        role: 'TRAINER',
        status: 'ACTIVE',
      });
      if (!activeTrainer) {
        return res.status(400).json({
          success: false,
          message: 'Selected trainer must belong to your gym and have an ACTIVE account.',
        });
      }
      enforceAdminBranchAccess(req.user, activeTrainer.branchId);
      nextTrainerId = activeTrainer._id;
    }

    const oldTrainerId = profile.trainerId;
    profile.trainerId = nextTrainerId;
    if (nextTrainerId) {
      profile.trainingPreference = 'PERSONAL_TRAINER';
    } else {
      profile.trainingPreference = 'SELF_TRAINED';
    }
    await profile.save();

    // Update active clients counts on trainers (tenant-scoped)
    if (oldTrainerId) {
      const countOld = await ClientProfile.countDocuments({ ...tenantFilter, trainerId: oldTrainerId });
      await TrainerProfile.updateOne({ ...tenantFilter, userId: oldTrainerId }, { activeClientsCount: countOld });
    }
    if (profile.trainerId) {
      const countNew = await ClientProfile.countDocuments({ ...tenantFilter, trainerId: profile.trainerId });
      await TrainerProfile.updateOne({ ...tenantFilter, userId: profile.trainerId }, { activeClientsCount: countNew });
    }

    if (profile.trainerId) {
      setImmediate(async () => {
        const communicationService = require('../services/communicationService');
        const tUser = await User.findOne({ _id: profile.trainerId, ...tenantFilter }).select('name phone email').lean();
        const tProf = await TrainerProfile.findOne({ userId: profile.trainerId, ...tenantFilter })
          .select('contactPhone contactEmail')
          .lean();
        if (tUser) {
          communicationService.triggerTrainerAssigned({
            client: profile,
            trainerUser: tUser,
            trainerPhone: tProf?.contactPhone || tUser.phone,
            trainerEmail: tProf?.contactEmail || tUser.email,
          });
        }
      });
    }

    res.status(200).json({
      success: true,
      message: profile.trainerId ? 'Trainer assigned successfully' : 'Trainer unassigned successfully',
      trainerId: profile.trainerId,
    });
  } catch (err) {
    next(err);
  }
};

const changeClientBranch = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { branchId } = req.body;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid client ID.' });
    }
    const tenantFilter = getTenantFilter(req);

    await assertBranchBelongsToTenant(branchId, req, { requireActive: true });
    enforceAdminBranchAccess(req.user, branchId);

    const user = await User.findOne({ _id: id, ...tenantFilter, role: 'CLIENT' });
    const profile = user
      ? await ClientProfile.findOne({ userId: id, ...tenantFilter })
      : await ClientProfile.findOne({ _id: id, ...tenantFilter, userId: null });

    if (!user && !profile) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }
    enforceAdminBranchAccess(req.user, profile?.branchId || user?.branchId);

    const previousBranchId = profile?.branchId || user?.branchId || null;
    if (user) {
      user.branchId = branchId;
      await user.save();
    }

    if (profile) {
      profile.branchId = branchId;
      // Clear trainer assignment if the trainer does not belong to the new branch or tenant
      if (profile.trainerId) {
        const assignedTrainer = await User.findOne({ _id: profile.trainerId, ...tenantFilter }).select('branchId').lean();
        if (!assignedTrainer || String(assignedTrainer.branchId) !== String(branchId)) {
          profile.trainerId = null;
          profile.trainingPreference = 'SELF_TRAINED';
        }
      }
      await profile.save();
    }

    if (String(previousBranchId || '') !== String(branchId)) {
      const { recordAuditEvent } = require('../services/employeeAuditService');
      await recordAuditEvent({
        tenantId: getTenantId(req),
        branchId,
        actor: req.user,
        module: 'MEMBERS',
        action: 'MEMBER_BRANCH_TRANSFERRED',
        targetEntity: 'ClientProfile',
        targetId: String(profile?._id || user?._id),
        entityDisplayId: profile?.clientId || '',
        entityName: profile?.name || user?.name || '',
        changedFields: ['branchId'],
        previousState: { branchId: previousBranchId ? String(previousBranchId) : null },
        newState: { branchId: String(branchId) },
        reason: String(req.body.reason || '').trim() || 'Member transferred to another branch',
        ipAddress: req.ip || '',
        userAgent: req.headers['user-agent'] || '',
      }).catch(() => {});
    }

    res.status(200).json({ success: true, message: 'Client branch changed successfully' });
  } catch (err) {
    next(err);
  }
};

const resetClientPassword = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid client user ID.' });
    }
    const tenantFilter = getTenantFilter(req);
    const { newPassword } = req.body;

    if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ success: false, message: 'Password must be at least 8 characters long' });
    }

    const user = await User.findOne({ _id: id, ...tenantFilter, role: 'CLIENT' });
    if (!user) {
      logSecurityEvent({
        action: 'UNAUTHORIZED_PASSWORD_RESET_ATTEMPT',
        actorUserId: req.user._id,
        actorRole: req.user.role,
        tenantId: getTenantId(req),
        targetEntity: 'User',
        targetId: id,
        outcome: 'DENIED',
        reason: 'Target user not found in tenant CLIENT scope',
        req,
      });
      return res.status(404).json({ success: false, message: 'Client user not found' });
    }

    enforceAdminBranchAccess(req.user, user.branchId);

    user.password = newPassword; // Handled by pre-save hash
    user.tokenVersion = (user.tokenVersion || 0) + 1; // Revoke active sessions on admin password reset
    await user.save();

    logSecurityEvent({
      action: 'CLIENT_PASSWORD_RESET',
      actorUserId: req.user._id,
      actorRole: req.user.role,
      tenantId: getTenantId(req),
      targetEntity: 'User',
      targetId: user._id,
      outcome: 'SUCCESS',
      reason: 'Gym admin reset client password and revoked existing sessions',
      req,
    });

    res.status(200).json({ success: true, message: `Password reset successfully for ${user.name}` });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 4. TRAINER MANAGEMENT
// ==========================================

const getTrainers = async (req, res, next) => {
  try {
    const { branchId, search, page, limit } = req.query;
    const query = { ...getTenantFilter(req), role: 'TRAINER' };

    if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)) {
      if (getTenantId(req)) {
        await assertBranchBelongsToTenant(branchId, req);
      }
      query.branchId = branchId;
    }

    if (search && search.trim()) {
      query.$or = [
        { name: { $regex: search.trim(), $options: 'i' } },
        { email: { $regex: search.trim(), $options: 'i' } },
        { phone: { $regex: search.trim(), $options: 'i' } },
      ];
    }

    const total = await User.countDocuments(query);
    const hasPagination = page !== undefined || limit !== undefined;
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));

    let trainerQuery = User.find(query).sort({ createdAt: -1 }).populate('branchId', 'name city');
    if (hasPagination) {
      trainerQuery = trainerQuery.skip((parsedPage - 1) * parsedLimit).limit(parsedLimit);
    }

    const trainers = await trainerQuery;

    const trainerIds = trainers.map((t) => t._id);
    const [trainerProfiles, clientCountsAgg, workoutCountsAgg] =
      trainerIds.length > 0
        ? await Promise.all([
            TrainerProfile.find({ userId: { $in: trainerIds } }).lean(),
            ClientProfile.aggregate([
              { $match: { trainerId: { $in: trainerIds } } },
              { $group: { _id: '$trainerId', count: { $sum: 1 } } },
            ]),
            WorkoutPlan.aggregate([
              { $match: { trainerId: { $in: trainerIds } } },
              { $group: { _id: '$trainerId', count: { $sum: 1 } } },
            ]),
          ])
        : [[], [], []];

    const profByUserId = new Map(trainerProfiles.map((p) => [String(p.userId), p]));
    const clientCountByTrainer = new Map(clientCountsAgg.map((c) => [String(c._id), c.count]));
    const workoutCountByTrainer = new Map(workoutCountsAgg.map((w) => [String(w._id), w.count]));

    const trainersWithProfiles = trainers.map((t) => {
      const tid = String(t._id);
      const prof = profByUserId.get(tid);
      const clientCount = clientCountByTrainer.get(tid) || 0;
      const assignedWorkoutsCount = workoutCountByTrainer.get(tid) || 0;

      return {
        id: t._id,
        name: t.name,
        email: t.email,
        phone: t.phone,
        status: t.status,
        invitationStatus: typeof t.getInvitationStatus === 'function' ? t.getInvitationStatus() : t.status,
        activationSentAt: t.activationSentAt,
        activationUsedAt: t.activationUsedAt,
        branch: t.branchId,
        specialization: prof?.specialization || '',
        experienceYears: prof?.experienceYears ?? null,
        qualification: prof?.qualification || '',
        ...serializeTrainerPhoto(prof),
        employmentStatus: prof?.employmentStatus || 'FULL_TIME',
        bio: prof?.bio || '',
        assignedClientCount: clientCount,
        assignedWorkoutsCount,
        createdAt: t.createdAt,
      };
    });

    const totalPages = hasPagination ? Math.max(1, Math.ceil(total / parsedLimit)) : 1;

    res.status(200).json({
      success: true,
      count: trainersWithProfiles.length,
      total,
      trainers: trainersWithProfiles,
      pagination: {
        total,
        page: hasPagination ? parsedPage : 1,
        limit: hasPagination ? parsedLimit : total || trainersWithProfiles.length,
        totalPages,
      },
    });
  } catch (err) {
    next(err);
  }
};

const getTrainerDetails = async (req, res, next) => {
  try {
    const { id } = req.params;
    const trainer = await User.findOne({ _id: id, role: 'TRAINER' }).populate('branchId');
    if (!trainer) {
      return res.status(404).json({ success: false, message: 'Trainer not found' });
    }
    assertSameTenant(req, trainer.tenantId, 'Trainer');

    const profile = await TrainerProfile.findOne({ userId: id });
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const attendanceFilter = profile?._id
      ? { $or: [{ userId: id }, { trainerProfileId: profile._id }] }
      : { userId: id };

    const { getStaffBiometricDossierLogs } = require('../services/biometricEnrollmentService');

    const [
      assignedClientsProfiles,
      workoutPlans,
      recentAttendance,
      totalAttendanceCount,
      monthAttendanceCount,
      bioDossier,
    ] = await Promise.all([
      ClientProfile.find({ trainerId: id }).populate('userId', 'name email phone status branchId'),
      WorkoutPlan.find({ trainerId: id }).populate('assignedTo', 'name email'),
      Attendance.find(attendanceFilter)
        .populate('deviceId', 'deviceName model serialNumber')
        .populate('branchId', 'name city')
        .sort({ checkInTime: -1, date: -1 })
        .limit(20)
        .lean(),
      Attendance.countDocuments(attendanceFilter),
      Attendance.countDocuments({ ...attendanceFilter, date: { $gte: monthStart } }),
      getStaffBiometricDossierLogs({
        subjectType: 'TRAINER',
        subjectId: profile?._id || null,
        userId: id,
      }).catch(() => ({ enrollment: null, biometricLogs: [] })),
    ]);

    res.status(200).json({
      success: true,
      trainer: {
        id: trainer._id,
        name: trainer.name,
        email: trainer.email,
        phone: trainer.phone,
        status: trainer.status,
        invitationStatus: typeof trainer.getInvitationStatus === 'function' ? trainer.getInvitationStatus() : trainer.status,
        activationSentAt: trainer.activationSentAt,
        activationUsedAt: trainer.activationUsedAt,
        createdAt: trainer.createdAt,
        branch: trainer.branchId,
        specialization: profile?.specialization || '',
        experienceYears: profile?.experienceYears ?? null,
        qualification: profile?.qualification || '',
        ...serializeTrainerPhoto(profile),
        employmentStatus: profile?.employmentStatus || 'FULL_TIME',
        bio: profile?.bio || '',
        trainerProfileId: profile?._id || null,
        biometricUserId: profile?.biometricUserId || '',
        biometricEnrollmentStatus: profile?.biometricEnrollmentStatus || 'NOT_LINKED',
        biometricVerifiedAt: profile?.biometricVerifiedAt || null,
        biometricError: profile?.biometricError || '',
      },
      assignedClients: assignedClientsProfiles.map((cp) => cp.userId).filter(Boolean),
      workoutPlans,
      attendanceSummary: {
        totalPunches: totalAttendanceCount,
        thisMonthPunches: monthAttendanceCount,
        lastCheckIn: recentAttendance[0]?.checkInTime || null,
      },
      recentAttendance,
      biometricEnrollment: bioDossier.enrollment,
      biometricLogs: bioDossier.biometricLogs,
    });
  } catch (err) {
    next(err);
  }
};

const createTrainer = async (req, res, next) => {
  try {
    const {
      name,
      email,
      phone,
      branchId,
      specialization,
      experienceYears,
      qualification,
      profileImage,
      employmentStatus,
      bio,
    } = req.body;

    if (!name || !name.trim() || name.trim().length < 2 || name.trim().length > 80) {
      return res.status(400).json({
        success: false,
        message: 'Full name must be between 2 and 80 characters.',
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email.trim())) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email address.',
      });
    }

    const rawDigits = String(phone || '').replace(/\D/g, '');
    let normalizedTenDigits = null;
    if (rawDigits.length === 10 && /^[6-9]\d{9}$/.test(rawDigits)) {
      normalizedTenDigits = rawDigits;
    } else if (rawDigits.length === 11 && rawDigits.startsWith('0') && /^0[6-9]\d{9}$/.test(rawDigits)) {
      normalizedTenDigits = rawDigits.slice(1);
    } else if (rawDigits.length === 12 && rawDigits.startsWith('91') && /^91[6-9]\d{9}$/.test(rawDigits)) {
      normalizedTenDigits = rawDigits.slice(2);
    } else if (rawDigits.length === 14 && rawDigits.startsWith('0091') && /^0091[6-9]\d{9}$/.test(rawDigits)) {
      normalizedTenDigits = rawDigits.slice(4);
    }

    if (!phone || !normalizedTenDigits) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9 (e.g. 9876543210 or +91 9876543210).',
      });
    }
    const formattedPhone = `+91 ${normalizedTenDigits.slice(0, 5)} ${normalizedTenDigits.slice(5)}`;

    if (!branchId || !mongoose.Types.ObjectId.isValid(branchId)) {
      return res.status(400).json({
        success: false,
        message: 'Please select a valid gym branch.',
      });
    }

    const branch = await Branch.findOne({ _id: branchId, isActive: true });
    if (!branch) {
      return res.status(404).json({
        success: false,
        message: 'Selected branch was not found or is inactive.',
      });
    }
    assertSameTenant(req, branch.tenantId, 'Branch');

    enforceAdminBranchAccess(req.user, branch._id);

    const normalizedEmail = email.toLowerCase().trim();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email address already exists.',
      });
    }

    // Validate and process uploaded profile photo BEFORE creating User/Profile
    let processedPhoto = null;
    if (req.file && req.file.buffer) {
      processedPhoto = await processTrainerPhotoBuffer(req.file.buffer);
    }

    const trainerTenantId = getTenantId(req) || branch.tenantId || null;
    const { assertWithinPlanLimit, commitReservation, releaseReservedSlot } = require('../services/saasUsageEntitlementService');
    let trainerReservationId = null;
    if (trainerTenantId) {
      const trRes = await assertWithinPlanLimit(trainerTenantId, 'trainers', { increment: true });
      trainerReservationId = trRes?.reservationId || null;
    }

    // Generate cryptographically secure 24-hour single-use activation token
    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    let user;
    try {
      user = await User.create({
        tenantId: trainerTenantId,
        name: name.trim(),
        email: normalizedEmail,
        phone: formattedPhone,
        branchId: branch._id,
        role: 'TRAINER',
        status: 'PENDING_ACTIVATION',
        activationTokenHash: tokenHash,
        activationTokenExpiresAt: expiresAt,
        activationSentAt: new Date(),
      });
      if (trainerReservationId) await commitReservation(trainerReservationId, trainerTenantId, 'createTrainer');
    } catch (userErr) {
      if (trainerReservationId) await releaseReservedSlot(trainerTenantId, 'trainers', 1, { reservationId: trainerReservationId }).catch(() => {});
      throw userErr;
    }

    const allowedEmpStatuses = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'FREELANCE'];
    const normalizedEmpStatus = allowedEmpStatuses.includes(employmentStatus) ? employmentStatus : 'FULL_TIME';

    let savedPhoto = null;
    let createdProfile = null;
    try {
      if (processedPhoto) {
        savedPhoto = await saveProcessedTrainerPhoto(user._id, processedPhoto);
      }

      const existingProfile = await TrainerProfile.findOne({ userId: user._id });
      if (!existingProfile) {
        createdProfile = await TrainerProfile.create({
          tenantId: getTenantId(req) || branch.tenantId || null,
          userId: user._id,
          branchId: branch._id,
          specialization: specialization?.trim() || '',
          experienceYears: experienceYears !== undefined && experienceYears !== '' && Number.isFinite(Number(experienceYears)) && Number(experienceYears) >= 0 ? Number(experienceYears) : null,
          qualification: qualification?.trim() || '',
          profileImage: savedPhoto ? savedPhoto.url : '',
          profilePhoto: savedPhoto || emptyProfilePhoto(),
          employmentStatus: normalizedEmpStatus,
          bio: bio?.trim() || '',
          contactPhone: formattedPhone,
          contactEmail: normalizedEmail,
          activeClientsCount: 0,
        });
      }
    } catch (profErr) {
      if (savedPhoto?.storageKey) {
        await deleteStoredTrainerPhoto(savedPhoto.storageKey);
      }
      await User.findByIdAndDelete(user._id);
      throw profErr;
    }

    const activationUrl = `${getFrontendBaseUrl()}/activate-account/${rawToken}`;
    const emailResult = await sendTrainerInvitation({
      to: user.email,
      trainerName: user.name,
      branchName: `${branch.city} Branch`,
      activationUrl,
      expiresInHours: 24,
    });

    res.status(201).json({
      success: true,
      message: emailResult.delivered
        ? 'Trainer account created and activation invitation emailed.'
        : 'Trainer account created (Pending Activation). Email delivery is not configured — share the manual activation link.',
      trainer: {
        ...user.toSafeObject(),
        ...serializeTrainerPhoto(createdProfile),
      },
      emailConfigured: emailResult.configured,
      emailDelivered: emailResult.delivered,
      emailNotice: emailResult.reason || null,
      manualActivationUrl: emailResult.delivered ? undefined : activationUrl,
    });
  } catch (err) {
    next(err);
  }
};

const updateTrainer = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      name,
      phone,
      branchId,
      specialization,
      experienceYears,
      qualification,
      profileImage,
      employmentStatus,
      bio,
      status,
    } = req.body;

    const user = await User.findOne({ _id: id, ...getTenantFilter(req), role: 'TRAINER' }).select('+password');
    if (!user) return res.status(404).json({ success: false, message: 'Trainer not found' });
    assertSameTenant(req, user.tenantId, 'Trainer');

    enforceAdminBranchAccess(req.user, user.branchId);

    // Process uploaded photo first before mutating records
    let processedPhoto = null;
    if (req.file && req.file.buffer) {
      processedPhoto = await processTrainerPhotoBuffer(req.file.buffer);
    }

    if (name && name.trim()) user.name = name.trim();
    if (phone && phone.trim()) user.phone = phone.trim();

    if (status !== undefined) {
      const allowedStatuses = ['PENDING_ACTIVATION', 'ACTIVE', 'SUSPENDED', 'INACTIVE'];
      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({ success: false, message: 'Invalid trainer status provided.' });
      }
      if (status === 'ACTIVE' && !user.password) {
        return res.status(400).json({
          success: false,
          message: 'Trainer has not completed password setup yet and cannot be activated manually before activation.',
        });
      }
      if (status === 'SUSPENDED' || status === 'INACTIVE') {
        user.tokenVersion = (user.tokenVersion || 0) + 1;
      }
      user.status = status;
    }

    if (branchId && mongoose.Types.ObjectId.isValid(branchId)) user.branchId = branchId;
    await user.save();

    let prof = await TrainerProfile.findOne({ userId: id });
    if (prof) {
      if (specialization !== undefined) prof.specialization = specialization.trim();
      if (experienceYears !== undefined) prof.experienceYears = Number(experienceYears);
      if (qualification !== undefined) prof.qualification = qualification.trim();
      if (employmentStatus && ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'FREELANCE'].includes(employmentStatus)) {
        prof.employmentStatus = employmentStatus;
      }
      if (bio !== undefined) prof.bio = bio.trim();
      if (branchId && mongoose.Types.ObjectId.isValid(branchId)) prof.branchId = branchId;
      if (req.body.isAvailable !== undefined) prof.isAvailable = req.body.isAvailable;
      if (req.body.acceptingClients !== undefined) prof.acceptingClients = req.body.acceptingClients;
      if (req.body.pricing) prof.pricing = { ...prof.pricing, ...req.body.pricing };
      if (req.body.availability) prof.availability = { ...prof.availability, ...req.body.availability };

      const oldStorageKey = prof.profilePhoto?.storageKey || '';
      let newlySavedPhoto = null;
      const shouldRemovePhoto = req.body.removePhoto === true || req.body.removePhoto === 'true';

      if (processedPhoto) {
        newlySavedPhoto = await saveProcessedTrainerPhoto(user._id, processedPhoto);
        prof.profilePhoto = newlySavedPhoto;
        prof.profileImage = newlySavedPhoto.url;
      } else if (shouldRemovePhoto) {
        prof.profilePhoto = emptyProfilePhoto();
        prof.profileImage = '';
      }

      try {
        await prof.save();
      } catch (saveErr) {
        if (newlySavedPhoto?.storageKey) {
          await deleteStoredTrainerPhoto(newlySavedPhoto.storageKey);
        }
        throw saveErr;
      }

      if ((newlySavedPhoto || shouldRemovePhoto) && oldStorageKey) {
        await deleteStoredTrainerPhoto(oldStorageKey);
      }
    }

    res.status(200).json({
      success: true,
      message: 'Trainer updated successfully',
      trainer: {
        ...user.toSafeObject(),
        ...serializeTrainerPhoto(prof),
      },
    });
  } catch (err) {
    next(err);
  }
};

const updateTrainerStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const allowedStatuses = ['ACTIVE', 'SUSPENDED', 'INACTIVE'];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Status must be ACTIVE, SUSPENDED, or INACTIVE.',
      });
    }

    const user = await User.findOne({ _id: id, ...getTenantFilter(req), role: 'TRAINER' }).select('+password');
    if (!user) return res.status(404).json({ success: false, message: 'Trainer not found' });
    assertSameTenant(req, user.tenantId, 'Trainer');

    if (status === 'ACTIVE' && !user.password) {
      return res.status(400).json({
        success: false,
        message: 'Cannot activate before the trainer completes their account activation link.',
      });
    }

    user.status = status;
    if (status === 'SUSPENDED' || status === 'INACTIVE') {
      user.tokenVersion = (user.tokenVersion || 0) + 1; // Revoke active tokens immediately
    }
    await user.save();

    const profile = await TrainerProfile.findOne({ userId: user._id }).lean();
    const { syncStaffDeviceAccess } = require('../services/biometricAccessControlService');
    await syncStaffDeviceAccess({
      subjectType: 'TRAINER',
      subjectId: profile?._id || null,
      userId: user._id,
      name: user.name,
      biometricUserId: profile?.biometricUserId || '',
      assignedDeviceId: profile?.assignedDeviceId || null,
      branchId: user.branchId,
      allowed: status === 'ACTIVE',
      actorUserId: req.user?._id || null,
      reason: status,
    }).catch((err) => {
      console.error('Trainer status biometric sync error:', err.message);
    });

    res.status(200).json({
      success: true,
      message: `Trainer status updated to ${status}.`,
      trainer: user.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
};

const deleteTrainer = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid trainer ID.' });
    }

    const user = await User.findOne({ _id: id, role: 'TRAINER' });
    if (!user) {
      return res.status(404).json({ success: false, message: 'Trainer not found.' });
    }
    assertSameTenant(req, user.tenantId, 'Trainer');

    enforceAdminBranchAccess(req.user, user.branchId);

    const existingProf = await TrainerProfile.findOne({ userId: id }).select('profilePhoto').lean();
    const oldStorageKey = existingProf?.profilePhoto?.storageKey || '';

    await Promise.all([
      ClientProfile.updateMany(
        { trainerId: id },
        { $set: { trainerId: null, trainingPreference: 'SELF_TRAINED' } }
      ),
      Membership.updateMany({ trainerId: id }, { $set: { trainerId: null } }),
      TrainerProfile.deleteMany({ userId: id }),
      TrainingAppointment.deleteMany({ trainerId: id, status: 'SCHEDULED' }),
      TrainerBooking.deleteMany({ trainerId: id, bookingStatus: 'PENDING_PAYMENT' }),
      Notification.deleteMany({ userId: id }),
    ]);

    await User.deleteOne({ _id: id, role: 'TRAINER' });

    if (oldStorageKey) {
      await deleteStoredTrainerPhoto(oldStorageKey);
    }

    res.status(200).json({
      success: true,
      message: 'Trainer account deleted permanently.',
    });
  } catch (err) {
    next(err);
  }
};

const uploadTrainerPhoto = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid trainer ID.' });
    }

    const user = await User.findOne({ _id: id, role: 'TRAINER' });
    if (!user) {
      return res.status(404).json({ success: false, message: 'Trainer not found.' });
    }
    assertSameTenant(req, user.tenantId, 'Trainer');

    enforceAdminBranchAccess(req.user, user.branchId, req.query.branchId || req.body?.branchId);

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ success: false, message: 'Please select a JPG, PNG, or WEBP image file.' });
    }

    const processed = await processTrainerPhotoBuffer(req.file.buffer);
    let profile = await TrainerProfile.findOne({ userId: id });
    if (!profile) {
      profile = new TrainerProfile({
        userId: user._id,
        branchId: user.branchId,
        contactPhone: user.phone,
        contactEmail: user.email,
      });
    }

    const oldStorageKey = profile.profilePhoto?.storageKey || '';
    const savedPhoto = await saveProcessedTrainerPhoto(user._id, processed);

    profile.profilePhoto = savedPhoto;
    profile.profileImage = savedPhoto.url;

    try {
      await profile.save();
    } catch (saveErr) {
      await deleteStoredTrainerPhoto(savedPhoto.storageKey);
      throw saveErr;
    }

    if (oldStorageKey) {
      await deleteStoredTrainerPhoto(oldStorageKey);
    }

    res.status(200).json({
      success: true,
      message: 'Trainer profile photo updated.',
      ...serializeTrainerPhoto(profile),
    });
  } catch (err) {
    next(err);
  }
};

const deleteTrainerPhoto = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid trainer ID.' });
    }

    const user = await User.findOne({ _id: id, role: 'TRAINER' });
    if (!user) {
      return res.status(404).json({ success: false, message: 'Trainer not found.' });
    }
    assertSameTenant(req, user.tenantId, 'Trainer');

    enforceAdminBranchAccess(req.user, user.branchId, req.query.branchId || req.body?.branchId);

    const profile = await TrainerProfile.findOne({ userId: id });
    if (!profile) {
      return res.status(200).json({
        success: true,
        message: 'Trainer profile photo removed.',
        profileImage: '',
        profilePhoto: { url: '', uploadedAt: null },
      });
    }

    const oldStorageKey = profile.profilePhoto?.storageKey || '';
    profile.profilePhoto = emptyProfilePhoto();
    profile.profileImage = '';
    await profile.save();

    if (oldStorageKey) {
      await deleteStoredTrainerPhoto(oldStorageKey);
    }

    res.status(200).json({
      success: true,
      message: 'Trainer profile photo removed.',
      ...serializeTrainerPhoto(profile),
    });
  } catch (err) {
    next(err);
  }
};

const resendTrainerInvitation = async (req, res, next) => {
  try {
    const { id } = req.params;
    const user = await User.findOne({ _id: id, role: 'TRAINER' }).populate('branchId', 'name city');
    if (!user) return res.status(404).json({ success: false, message: 'Trainer not found' });
    assertSameTenant(req, user.tenantId, 'Trainer');

    if (user.status !== 'PENDING_ACTIVATION') {
      return res.status(400).json({
        success: false,
        message: 'This trainer has already completed onboarding activation. Use Reset Password if they need access recovery.',
      });
    }

    // Generate fresh token (automatically invalidating previous activationTokenHash)
    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    user.activationTokenHash = tokenHash;
    user.activationTokenExpiresAt = expiresAt;
    user.activationSentAt = new Date();
    user.activationUsedAt = null;
    await user.save({ validateBeforeSave: false });

    const activationUrl = `${getFrontendBaseUrl()}/activate-account/${rawToken}`;
    const emailResult = await sendTrainerInvitation({
      to: user.email,
      trainerName: user.name,
      branchName: user.branchId?.city ? `${user.branchId.city} Branch` : 'Man & Machine',
      activationUrl,
      expiresInHours: 24,
    });

    res.status(200).json({
      success: true,
      message: emailResult.delivered
        ? 'A new activation invitation has been emailed. Any previous link is now invalid.'
        : 'New activation link generated (previous link invalidated). Email delivery is not configured.',
      emailConfigured: emailResult.configured,
      emailDelivered: emailResult.delivered,
      emailNotice: emailResult.reason || null,
      manualActivationUrl: emailResult.delivered ? undefined : activationUrl,
    });
  } catch (err) {
    next(err);
  }
};

const resetTrainerPassword = async (req, res, next) => {
  try {
    const { id } = req.params;
    const user = await User.findOne({ _id: id, ...getTenantFilter(req), role: 'TRAINER' }).select('+password');
    if (!user) return res.status(404).json({ success: false, message: 'Trainer not found' });
    assertSameTenant(req, user.tenantId, 'Trainer');

    if (user.status === 'PENDING_ACTIVATION') {
      return res.status(400).json({
        success: false,
        message: 'Trainer has not activated their account yet. Use Resend Invitation instead.',
      });
    }

    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

    user.passwordResetTokenHash = tokenHash;
    user.passwordResetTokenExpiresAt = expiresAt;
    user.passwordResetRequestedAt = new Date();
    user.tokenVersion = (user.tokenVersion || 0) + 1; // Revoke active sessions
    await user.save({ validateBeforeSave: false });

    const resetUrl = `${getFrontendBaseUrl()}/reset-password/${rawToken}`;
    const emailResult = await sendPasswordResetEmail({
      to: user.email,
      userName: user.name,
      resetUrl,
      expiresInMinutes: 30,
    });

    res.status(200).json({
      success: true,
      message: emailResult.delivered
        ? 'Secure 30-minute password reset link emailed to the trainer.'
        : 'Secure 30-minute password reset link generated. Email delivery is not configured — share manually.',
      emailConfigured: emailResult.configured,
      emailDelivered: emailResult.delivered,
      emailNotice: emailResult.reason || null,
      manualResetUrl: emailResult.delivered ? undefined : resetUrl,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * @route   GET /api/admin/trainer-bookings
 * @desc    Get all client-to-trainer booking records across branches
 */
const getTrainerBookings = async (req, res, next) => {
  try {
    const { branchId, status } = req.query;
    const { page, limit, skip, sortBy, sortOrder, searchRegex } = parsePagination(req.query, {
      defaultLimit: 25,
      maxLimit: 100,
      allowedSortFields: ['createdAt', 'bookingStatus'],
      defaultSortBy: 'createdAt',
      defaultSortOrder: 'desc',
    });

    const tenantFilter = getTenantFilter(req);
    const query = { ...tenantFilter };

    const branchFilter = {};
    if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)) {
      enforceAdminBranchAccess(req.user, branchId);
      await assertBranchBelongsToTenant(branchId, req);
      branchFilter.branchId = branchId;
    } else if (req.user?.branchId) {
      branchFilter.branchId = req.user.branchId;
    }
    Object.assign(query, branchFilter);
    if (status && status !== 'ALL') {
      query.bookingStatus = status;
    }
    if (searchRegex) {
      const matchedUsers = await User.find({ ...tenantFilter, name: searchRegex })
        .select('_id')
        .lean();
      const userIds = matchedUsers.map((u) => u._id);
      query.$or = [
        { bookingReference: searchRegex },
        { serviceTitle: searchRegex },
        ...(userIds.length > 0 ? [{ clientId: { $in: userIds } }, { trainerId: { $in: userIds } }] : []),
      ];
    }

    const [total, bookings] = await Promise.all([
      TrainerBooking.countDocuments(query),
      TrainerBooking.find(query)
        .sort({ [sortBy]: sortOrder, _id: sortOrder })
        .skip(skip)
        .limit(limit)
        .populate('clientId', 'name email phone avatar')
        .populate('trainerId', 'name email phone avatar')
        .populate('branchId', 'name city')
        .populate('paymentId', 'amount paymentMethod status transactionId')
        .lean(),
    ]);

    const paginationMeta = buildPaginationMeta({ page, limit, total });

    res.status(200).json({
      success: true,
      count: bookings.length,
      ...paginationMeta,
      bookings,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * @route   POST /api/admin/trainer-bookings/:id/confirm-payment
 * @desc    Confirm payment for pending trainer booking and assign coach to client
 */
const confirmTrainerBookingPayment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { paymentMethod = 'CASH' } = req.body;
    const tenantId = requireTenantId(req);

    const booking = await TrainerBooking.findOne({ _id: id, tenantId })
      .populate('clientId', 'name email phone')
      .populate('trainerId', 'name email phone branchId');

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Trainer booking record not found.' });
    }
    enforceAdminBranchAccess(req.user, booking.branchId);

    booking.paymentStatus = 'PAID';
    booking.bookingStatus = 'CONFIRMED';
    booking.paymentMethod = paymentMethod;

    // Update or create Payment record
    let payment = null;
    if (booking.paymentId) {
      payment = await Payment.findOneAndUpdate(
        { _id: booking.paymentId, tenantId },
        { status: 'PAID', paymentMethod, updatedBy: req.user ? req.user._id : null },
        { new: true }
      );
      if (payment?.invoiceId) {
        if (!payment.receiptNumber) {
          payment.receiptNumber = await financeService.generateSequentialNumber({
            kind: 'RECEIPT',
            branchId: booking.branchId,
            tenantId,
            date: new Date(),
          });
          await payment.save();
        }
        await financeService.recalculateInvoiceFromPayments(
          payment.invoiceId,
          req.user ? req.user._id : null,
          'Trainer booking payment confirmed by Admin'
        );
      } else if (payment) {
        await financeService.createInvoiceAndOptionalPayment({
          tenantId,
          clientId: booking.clientId._id,
          branchId: booking.branchId,
          trainerBookingId: booking._id,
          category: 'PERSONAL_TRAINING',
          description: payment.description,
          subtotal: booking.amount,
          totalAmount: booking.amount,
          paymentMethod,
          invoiceDate: new Date(),
          createdBy: req.user ? req.user._id : null,
          existingPayment: payment,
        });
      }
    } else {
      payment = await Payment.create({
        tenantId,
        userId: booking.clientId._id,
        branchId: booking.branchId,
        transactionId: `TXN-${booking.bookingReference}`,
        description: `Coach Booking Confirmed: ${booking.trainerId.name} (${booking.serviceTitle})`,
        amount: booking.amount,
        paymentMethod,
        status: 'PAID',
        date: new Date(),
        createdBy: req.user ? req.user._id : null,
      });
      booking.paymentId = payment._id;
      await financeService.createInvoiceAndOptionalPayment({
        tenantId,
        clientId: booking.clientId._id,
        branchId: booking.branchId,
        trainerBookingId: booking._id,
        category: 'PERSONAL_TRAINING',
        description: payment.description,
        subtotal: booking.amount,
        totalAmount: booking.amount,
        paymentMethod,
        invoiceDate: new Date(),
        createdBy: req.user ? req.user._id : null,
        existingPayment: payment,
      });
    }

    // Assign Trainer to Client Profile
    await ClientProfile.findOneAndUpdate(
      { userId: booking.clientId._id },
      { trainerId: booking.trainerId._id }
    );

    // Create or confirm TrainingAppointment
    if (!booking.appointmentId) {
      const [hStr] = (booking.startTime || '06:00').split(' ');
      let [hour] = hStr.split(':').map(Number);
      if (booking.startTime?.includes('PM') && hour !== 12) hour += 12;
      if (booking.startTime?.includes('AM') && hour === 12) hour = 0;
      const scheduledDateTime = new Date(booking.date);
      scheduledDateTime.setHours(hour, 0, 0, 0);

      const apt = await TrainingAppointment.create({
        trainerId: booking.trainerId._id,
        clientId: booking.clientId._id,
        branchId: booking.branchId,
        scheduledAt: scheduledDateTime,
        durationMinutes: booking.durationMinutes || 60,
        sessionType: 'Personal Training',
        status: 'SCHEDULED',
        notes: `Admin Confirmed Booking (${booking.serviceTitle})`,
      });
      booking.appointmentId = apt._id;
    }

    await booking.save();

    // Send notifications to client and trainer
    await Notification.create({
      userId: booking.clientId._id,
      title: 'Trainer Booking & Payment Confirmed!',
      message: `Your booking with ${booking.trainerId.name} is confirmed. Coach ${booking.trainerId.name} has been assigned to your profile. "My Workouts" is now unlocked!`,
      category: 'PAYMENTS',
    });

    await Notification.create({
      userId: booking.trainerId._id,
      title: 'New Client Assigned!',
      message: `Payment confirmed for ${booking.clientId.name}. They are now assigned to you for ${booking.serviceTitle}.`,
      category: 'TRAINER',
    });

    res.status(200).json({
      success: true,
      message: `Payment confirmed and ${booking.trainerId.name} assigned to ${booking.clientId.name}!`,
      booking,
    });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 5. MEMBERSHIP MANAGEMENT
// ==========================================

// Helper to calculate branch final price
const calculateBranchFinalPrice = (basePrice, joiningFee = 0, discountType = 'NONE', discountValue = 0) => {
  const base = Math.max(0, Number(basePrice) || 0);
  const fee = Math.max(0, Number(joiningFee) || 0);
  const discVal = Math.max(0, Number(discountValue) || 0);

  let discountAmount = 0;
  if (discountType === 'FIXED') {
    discountAmount = Math.min(discVal, base + fee);
  } else if (discountType === 'PERCENTAGE') {
    const pct = Math.min(100, discVal);
    discountAmount = Math.round((base * pct) / 100);
  }

  const final = Math.max(0, base + fee - discountAmount);
  return {
    basePrice: base,
    joiningFee: fee,
    discountType: ['FIXED', 'PERCENTAGE'].includes(discountType) ? discountType : 'NONE',
    discountValue: discVal,
    finalPrice: final,
  };
};

const getMembershipPlans = async (req, res, next) => {
  try {
    const {
      search,
      branchId,
      planType,
      status,
      durationDays,
      billingFrequency,
      category,
      accessType,
      benefit,
      minPrice,
      maxPrice,
      sortBy = 'displayOrder',
      sortOrder = 'asc',
      page = 1,
      limit = 50,
    } = req.query;

    const {
      classifyPlanType,
      formatPlanDurationLabel,
      resolvePlanPricingState,
    } = require('../utils/planClassification');

    const tenantFilter = getTenantFilter(req);
    const baseScopeConditions = [];
    if (tenantFilter.tenantId) {
      baseScopeConditions.push({ tenantId: new mongoose.Types.ObjectId(String(tenantFilter.tenantId)) });
    }
    if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)) {
      const bOid = new mongoose.Types.ObjectId(String(branchId));
      baseScopeConditions.push({
        $or: [
          { branchPricing: { $elemMatch: { branchId: bOid, isAvailable: true } } },
          { branchId: bOid },
          { branchId: null },
        ],
      });
    }

    const { getOrSetDomain } = require('../services/cacheRegistry');
    const tenantCacheKey = tenantFilter.tenantId ? String(tenantFilter.tenantId) : 'GLOBAL';
    const branchCacheScope = branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId) ? String(branchId) : 'ALL';
    const scopeQuery = baseScopeConditions.length > 0 ? { $and: baseScopeConditions } : {};
    const allScopedPlans = await getOrSetDomain(
      'MEMBERSHIP_PLANS',
      { tenantId: tenantCacheKey, branchScope: branchCacheScope, params: { catalog: 'all' } },
      () =>
        MembershipPlan.find(scopeQuery)
          .populate('branchPricing.branchId', 'name city code')
          .lean()
    );

    const enrichPlan = (p) => {
      const effectivePlanType = classifyPlanType(p.durationDays, p.planType);
      const pricingSummary = resolvePlanPricingState(p, branchId);
      const durationLabel = formatPlanDurationLabel(p.durationDays, effectivePlanType, p.sessionCount);
      const effectiveStatus = p.isArchived
        ? 'ARCHIVED'
        : pricingSummary.pricingStatus === 'NEEDS_CONFIGURATION'
          ? 'NEEDS_CONFIGURATION'
          : p.isActive
            ? 'ACTIVE'
            : 'INACTIVE';

      return {
        ...p,
        effectivePlanType,
        durationLabel,
        pricingSummary,
        effectiveStatus,
      };
    };

    const enrichedScoped = allScopedPlans.map(enrichPlan);
    const nonArchivedScoped = enrichedScoped.filter((p) => !p.isArchived);

    const totalPlans = nonArchivedScoped.length;
    const activePlans = nonArchivedScoped.filter((p) => p.isActive && p.effectiveStatus !== 'NEEDS_CONFIGURATION').length;
    const inactivePlans = nonArchivedScoped.filter((p) => !p.isActive).length;
    const needsConfigurationPlans = nonArchivedScoped.filter((p) => p.effectiveStatus === 'NEEDS_CONFIGURATION').length;

    const activeBranchIds = new Set();
    nonArchivedScoped
      .filter((p) => p.isActive)
      .forEach((p) => {
        (p.branchPricing || []).forEach((bp) => {
          if (bp.isAvailable && bp.branchId) {
            activeBranchIds.add(String(bp.branchId._id || bp.branchId));
          }
        });
      });
    const branchesCovered = activeBranchIds.size;

    // Filter in memory over enrichedScoped (plans catalog per gym is bounded, and allows accurate effectivePlanType/pricing filtering)
    let filtered = enrichedScoped.filter((p) => {
      if (status === 'ARCHIVED') {
        if (!p.isArchived) return false;
      } else {
        if (p.isArchived) return false;
        if (status === 'ACTIVE' && (!p.isActive || p.effectiveStatus === 'NEEDS_CONFIGURATION')) return false;
        if (status === 'INACTIVE' && p.isActive) return false;
        if (status === 'NEEDS_CONFIGURATION' && p.effectiveStatus !== 'NEEDS_CONFIGURATION') return false;
      }

      if (search && search.trim()) {
        const term = search.trim().toLowerCase();
        const hay = `${p.name || ''} ${p.code || ''} ${p.description || ''}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }

      if (planType && planType !== 'ALL' && p.effectivePlanType !== planType) return false;
      if (durationDays && durationDays !== 'ALL' && Number(p.durationDays) !== Number(durationDays)) return false;
      if (billingFrequency && billingFrequency !== 'ALL' && (p.billingFrequency || 'ONE_TIME') !== billingFrequency) return false;
      if (category && category !== 'ALL' && String(p.category || 'General').toLowerCase() !== String(category).toLowerCase()) return false;
      if (accessType && accessType !== 'ALL' && (p.accessType || 'SELECTED_BRANCHES') !== accessType) return false;
      if (benefit && benefit !== 'ALL') {
        const benList = (p.benefits || p.features || []).map((b) => String(b).toLowerCase());
        if (!benList.some((b) => b.includes(String(benefit).toLowerCase()))) return false;
      }
      if (minPrice !== undefined && minPrice !== '' && Number.isFinite(Number(minPrice))) {
        const cmp = p.pricingSummary.branchPrice ?? p.pricingSummary.minPrice ?? 0;
        if (cmp < Number(minPrice)) return false;
      }
      if (maxPrice !== undefined && maxPrice !== '' && Number.isFinite(Number(maxPrice))) {
        const cmp = p.pricingSummary.branchPrice ?? p.pricingSummary.maxPrice ?? 0;
        if (cmp > Number(maxPrice)) return false;
      }
      return true;
    });

    const dir = sortOrder === 'desc' ? -1 : 1;
    filtered.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name) * dir;
      if (sortBy === 'durationDays') return (Number(a.durationDays) - Number(b.durationDays)) * dir;
      if (sortBy === 'price') {
        const pa = a.pricingSummary.branchPrice ?? a.pricingSummary.minPrice ?? -1;
        const pb = b.pricingSummary.branchPrice ?? b.pricingSummary.minPrice ?? -1;
        return (pa - pb) * dir;
      }
      if (sortBy === 'status') return a.effectiveStatus.localeCompare(b.effectiveStatus) * dir;
      if (sortBy === 'createdAt') return (new Date(a.createdAt) - new Date(b.createdAt)) * dir;
      return (Number(a.displayOrder || 1) - Number(b.displayOrder || 1)) * dir || (new Date(b.createdAt) - new Date(a.createdAt));
    });

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limitNum));
    const safePage = Math.min(pageNum, totalPages);
    const pagedPlans = filtered.slice((safePage - 1) * limitNum, safePage * limitNum);

    // Batch aggregate active & total memberships per plan (zero N+1!)
    const now = new Date();
    const pagedPlanIds = pagedPlans.map((p) => p._id);
    const pagedPlanNames = pagedPlans.map((p) => p.name);
    const memAgg =
      pagedPlanIds.length > 0
        ? await Membership.aggregate([
            {
              $match: {
                ...(tenantFilter.tenantId ? { tenantId: new mongoose.Types.ObjectId(String(tenantFilter.tenantId)) } : {}),
                ...(branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)
                  ? { branchId: new mongoose.Types.ObjectId(String(branchId)) }
                  : {}),
                $or: [{ planId: { $in: pagedPlanIds } }, { planName: { $in: pagedPlanNames } }],
              },
            },
            {
              $group: {
                _id: { planId: '$planId', planName: '$planName' },
                totalCount: { $sum: 1 },
                activeCount: {
                  $sum: {
                    $cond: [
                      { $and: [{ $eq: ['$status', 'ACTIVE'] }, { $gte: ['$expiryDate', now] }] },
                      1,
                      0,
                    ],
                  },
                },
              },
            },
          ])
        : [];

    const activeByPlanId = new Map();
    const totalByPlanId = new Map();
    const activeByPlanName = new Map();
    const totalByPlanName = new Map();
    for (const row of memAgg) {
      const pid = row._id?.planId ? String(row._id.planId) : '';
      const pname = row._id?.planName ? String(row._id.planName).toLowerCase() : '';
      if (pid) {
        activeByPlanId.set(pid, (activeByPlanId.get(pid) || 0) + (row.activeCount || 0));
        totalByPlanId.set(pid, (totalByPlanId.get(pid) || 0) + (row.totalCount || 0));
      } else if (pname) {
        activeByPlanName.set(pname, (activeByPlanName.get(pname) || 0) + (row.activeCount || 0));
        totalByPlanName.set(pname, (totalByPlanName.get(pname) || 0) + (row.totalCount || 0));
      }
    }

    const plansWithCounts = pagedPlans.map((p) => {
      const pid = String(p._id);
      const pname = String(p.name || '').toLowerCase();
      return {
        ...p,
        activeMembersCount: (activeByPlanId.get(pid) || 0) + (activeByPlanName.get(pname) || 0),
        totalMembershipsCount: (totalByPlanId.get(pid) || 0) + (totalByPlanName.get(pname) || 0),
      };
    });

    res.status(200).json({
      success: true,
      summary: {
        totalPlans,
        activePlans,
        inactivePlans,
        needsConfigurationPlans,
        branchesCovered,
      },
      total,
      page: safePage,
      totalPages,
      plans: plansWithCounts,
    });
  } catch (err) {
    next(err);
  }
};

const getMembershipPlanById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const plan = await MembershipPlan.findById(id).populate('branchPricing.branchId', 'name city code address phone').lean();
    if (!plan) {
      return res.status(404).json({ success: false, message: 'Membership plan not found.' });
    }
    assertSameTenant(req, plan.tenantId, 'Membership plan');

    const { classifyPlanType, formatPlanDurationLabel, resolvePlanPricingState } = require('../utils/planClassification');
    const now = new Date();
    const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const memMatch = {
      ...getTenantFilter(req),
      $or: [{ planId: plan._id }, { planName: plan.name }],
    };

    const [activeMembershipsCount, totalMembershipsCount, upcomingExpirationsCount, revenueAgg] = await Promise.all([
      Membership.countDocuments({ ...memMatch, status: 'ACTIVE', expiryDate: { $gte: now } }),
      Membership.countDocuments(memMatch),
      Membership.countDocuments({ ...memMatch, status: 'ACTIVE', expiryDate: { $gte: now, $lte: in7Days } }),
      Membership.aggregate([
        { $match: memMatch },
        { $group: { _id: null, totalRevenue: { $sum: { $ifNull: ['$pricePaid', '$finalAmount'] } } } },
      ]),
    ]);

    const effectivePlanType = classifyPlanType(plan.durationDays, plan.planType);
    const pricingSummary = resolvePlanPricingState(plan);
    const durationLabel = formatPlanDurationLabel(plan.durationDays, effectivePlanType, plan.sessionCount);

    res.status(200).json({
      success: true,
      plan: {
        ...plan,
        effectivePlanType,
        durationLabel,
        pricingSummary,
      },
      activeMembershipsCount,
      totalMembershipsCount,
      upcomingExpirationsCount,
      revenueTotal: revenueAgg[0]?.totalRevenue || 0,
    });
  } catch (err) {
    next(err);
  }
};

const createMembershipPlan = async (req, res, next) => {
  try {
    const {
      name,
      code,
      description,
      planType,
      billingFrequency = 'ONE_TIME',
      category = 'General',
      durationDays,
      sessionCount = null,
      benefits,
      features,
      branchPricing,
      isFree = false,
      taxRatePercent = 0,
      accessType = 'SELECTED_BRANCHES',
      biometricAccessEligible = true,
      renewalEligible = true,
      visibleToMembers = true,
      isActive = true,
    } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Plan name is required.' });
    }

    const days = parseInt(durationDays, 10);
    if (!days || days < 1) {
      return res.status(400).json({ success: false, message: 'Duration must be a positive number of days.' });
    }

    if (!Array.isArray(branchPricing) || branchPricing.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one branch pricing configuration is required.' });
    }

    const hasAvailable = branchPricing.some((bp) => bp.isAvailable);
    if (!hasAvailable) {
      return res.status(400).json({ success: false, message: 'At least one branch must be enabled for this plan.' });
    }

    for (const bp of branchPricing) {
      if (bp?.branchId) {
        await assertBranchBelongsToTenant(bp.branchId, req);
      }
    }

    const processedPricing = branchPricing.map((bp) => {
      if (isFree) {
        return {
          branchId: bp.branchId,
          isAvailable: Boolean(bp.isAvailable),
          basePrice: 0,
          joiningFee: 0,
          discountType: 'NONE',
          discountValue: 0,
          finalPrice: 0,
        };
      }
      const calc = calculateBranchFinalPrice(bp.basePrice, bp.joiningFee, bp.discountType, bp.discountValue);
      return {
        branchId: bp.branchId,
        isAvailable: Boolean(bp.isAvailable),
        basePrice: calc.basePrice,
        joiningFee: calc.joiningFee,
        discountType: calc.discountType,
        discountValue: calc.discountValue,
        finalPrice: calc.finalPrice,
      };
    });

    const { classifyPlanType, resolvePlanPricingState } = require('../utils/planClassification');
    const resolvedType = classifyPlanType(days, planType);
    const planCode = code ? code.trim().toUpperCase() : '';
    const benefitsList = Array.isArray(benefits) && benefits.length > 0 ? benefits : (Array.isArray(features) ? features : []);

    const draftPlanObj = {
      isFree: Boolean(isFree),
      branchPricing: processedPricing,
      price: processedPricing.find((bp) => bp.isAvailable)?.finalPrice || 0,
    };
    const pricingState = resolvePlanPricingState(draftPlanObj);

    const plan = await MembershipPlan.create({
      tenantId: getTenantId(req) || null,
      name: name.trim(),
      code: planCode,
      description: description ? description.trim() : '',
      planType: resolvedType,
      billingFrequency,
      category: String(category || 'General').trim(),
      sessionCount: sessionCount ? Number(sessionCount) : null,
      durationDays: days,
      durationMonths: Math.max(1, Math.round(days / 30)),
      benefits: benefitsList,
      features: benefitsList,
      branchPricing: processedPricing,
      price: draftPlanObj.price,
      isFree: Boolean(isFree),
      pricingStatus: pricingState.pricingStatus,
      taxRatePercent: Number(taxRatePercent) || 0,
      accessType,
      biometricAccessEligible: Boolean(biometricAccessEligible),
      renewalEligible: Boolean(renewalEligible),
      visibleToMembers: Boolean(visibleToMembers),
      isActive: Boolean(isActive),
      createdBy: req.user ? req.user._id : null,
      updatedBy: req.user ? req.user._id : null,
    });

    const populatedPlan = await MembershipPlan.findById(plan._id).populate('branchPricing.branchId', 'name city code');

    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(plan.tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId: getTenantId(req) || plan.tenantId || null,
      actor: req.user,
      module: 'PLANS',
      action: 'PLAN_CREATED',
      targetEntity: 'MembershipPlan',
      targetId: String(plan._id),
      entityDisplayId: plan.code || '',
      entityName: plan.name || '',
      newState: {
        name: plan.name,
        code: plan.code,
        price: Number(plan.price) || 0,
        durationDays: Number(plan.durationDays) || 0,
        isFree: Boolean(plan.isFree),
        isActive: Boolean(plan.isActive),
      },
      reason: 'Membership plan created',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(201).json({
      success: true,
      message: 'Membership plan created successfully',
      plan: populatedPlan,
    });
  } catch (err) {
    next(err);
  }
};

const updateMembershipPlan = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      name,
      code,
      description,
      planType,
      billingFrequency,
      category,
      sessionCount,
      durationDays,
      benefits,
      features,
      branchPricing,
      isFree,
      taxRatePercent,
      accessType,
      biometricAccessEligible,
      renewalEligible,
      visibleToMembers,
      isActive,
      displayOrder,
    } = req.body;

    const plan = await MembershipPlan.findById(id);
    if (!plan) return res.status(404).json({ success: false, message: 'Membership plan not found.' });
    assertSameTenant(req, plan.tenantId, 'Membership plan');

    const auditBeforePlan = {
      name: plan.name || '',
      code: plan.code || '',
      price: Number(plan.price) || 0,
      durationDays: Number(plan.durationDays) || 0,
      durationMonths: plan.durationMonths ?? null,
      isActive: Boolean(plan.isActive),
      isFree: Boolean(plan.isFree),
      taxRatePercent: Number(plan.taxRatePercent) || 0,
      accessType: plan.accessType || '',
    };

    const { classifyPlanType, resolvePlanPricingState } = require('../utils/planClassification');

    if (name && name.trim()) plan.name = name.trim();
    if (code !== undefined) plan.code = String(code || '').trim().toUpperCase();
    if (description !== undefined) plan.description = String(description || '').trim();
    if (billingFrequency) plan.billingFrequency = billingFrequency;
    if (category !== undefined) plan.category = String(category || 'General').trim();
    if (sessionCount !== undefined) plan.sessionCount = sessionCount ? Number(sessionCount) : null;
    if (durationDays) {
      const days = parseInt(durationDays, 10);
      if (days < 1) return res.status(400).json({ success: false, message: 'Duration must be positive.' });
      plan.durationDays = days;
      plan.durationMonths = Math.max(1, Math.round(days / 30));
    }
    plan.planType = classifyPlanType(plan.durationDays, planType || plan.planType);

    if (isFree !== undefined) plan.isFree = Boolean(isFree);
    if (taxRatePercent !== undefined) plan.taxRatePercent = Math.max(0, Math.min(100, Number(taxRatePercent) || 0));
    if (accessType) plan.accessType = accessType;
    if (biometricAccessEligible !== undefined) plan.biometricAccessEligible = Boolean(biometricAccessEligible);
    if (renewalEligible !== undefined) plan.renewalEligible = Boolean(renewalEligible);
    if (visibleToMembers !== undefined) plan.visibleToMembers = Boolean(visibleToMembers);

    const benefitsList = Array.isArray(benefits) ? benefits : (Array.isArray(features) ? features : null);
    if (benefitsList) {
      plan.benefits = benefitsList;
      plan.features = benefitsList;
    }

    if (Array.isArray(branchPricing) && branchPricing.length > 0) {
      const hasAvailable = branchPricing.some((bp) => bp.isAvailable);
      if (!hasAvailable) {
        return res.status(400).json({ success: false, message: 'At least one branch must remain available.' });
      }
      for (const bp of branchPricing) {
        if (bp?.branchId) {
          await assertBranchBelongsToTenant(bp.branchId, req);
        }
      }
      plan.branchPricing = branchPricing.map((bp) => {
        if (plan.isFree) {
          return {
            branchId: bp.branchId,
            isAvailable: Boolean(bp.isAvailable),
            basePrice: 0,
            joiningFee: 0,
            discountType: 'NONE',
            discountValue: 0,
            finalPrice: 0,
          };
        }
        const calc = calculateBranchFinalPrice(bp.basePrice, bp.joiningFee, bp.discountType, bp.discountValue);
        return {
          branchId: bp.branchId,
          isAvailable: Boolean(bp.isAvailable),
          basePrice: calc.basePrice,
          joiningFee: calc.joiningFee,
          discountType: calc.discountType,
          discountValue: calc.discountValue,
          finalPrice: calc.finalPrice,
        };
      });
      plan.price = plan.branchPricing.find((bp) => bp.isAvailable)?.finalPrice || 0;
    }

    const pricingState = resolvePlanPricingState(plan);
    plan.pricingStatus = pricingState.pricingStatus;

    if (isActive !== undefined) plan.isActive = Boolean(isActive);
    if (displayOrder !== undefined) plan.displayOrder = Number(displayOrder);
    plan.updatedBy = req.user ? req.user._id : null;

    await plan.save();

    const auditAfterPlan = {
      name: plan.name || '',
      code: plan.code || '',
      price: Number(plan.price) || 0,
      durationDays: Number(plan.durationDays) || 0,
      durationMonths: plan.durationMonths ?? null,
      isActive: Boolean(plan.isActive),
      isFree: Boolean(plan.isFree),
      taxRatePercent: Number(plan.taxRatePercent) || 0,
      accessType: plan.accessType || '',
    };
    const { recordAuditEvent, computeStateDiff } = require('../services/employeeAuditService');
    const planDiff = computeStateDiff(auditBeforePlan, auditAfterPlan);
    if (planDiff.changedFields.length > 0) {
      const priceChanged = planDiff.changedFields.includes('price');
      await recordAuditEvent({
        tenantId: getTenantId(req) || plan.tenantId || null,
        actor: req.user,
        module: 'PLANS',
        action: priceChanged ? 'PLAN_PRICE_CHANGED' : 'PLAN_UPDATED',
        targetEntity: 'MembershipPlan',
        targetId: String(plan._id),
        entityDisplayId: plan.code || '',
        entityName: plan.name || '',
        changedFields: planDiff.changedFields,
        previousState: planDiff.previousState,
        newState: planDiff.newState,
        reason: String(req.body.reason || '').trim() || 'Membership plan updated',
        severity: priceChanged ? 'SENSITIVE' : 'INFO',
        ipAddress: req.ip || '',
        userAgent: req.headers['user-agent'] || '',
      }).catch(() => {});
    }

    const populatedPlan = await MembershipPlan.findById(plan._id).populate('branchPricing.branchId', 'name city code');

    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(plan.tenantId);

    res.status(200).json({
      success: true,
      message: 'Membership plan updated successfully. Existing active member agreements remain unchanged.',
      plan: populatedPlan,
    });
  } catch (err) {
    next(err);
  }
};

const toggleMembershipPlanStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const plan = await MembershipPlan.findById(id);
    if (!plan) return res.status(404).json({ success: false, message: 'Plan not found.' });
    assertSameTenant(req, plan.tenantId, 'Membership plan');

    const prevActive = Boolean(plan.isActive);
    if (req.body.isActive !== undefined) {
      plan.isActive = Boolean(req.body.isActive);
    } else {
      plan.isActive = !plan.isActive;
    }
    plan.updatedBy = req.user ? req.user._id : null;
    await plan.save();

    if (prevActive !== Boolean(plan.isActive)) {
      const { recordAuditEvent } = require('../services/employeeAuditService');
      await recordAuditEvent({
        tenantId: getTenantId(req) || plan.tenantId || null,
        actor: req.user,
        module: 'PLANS',
        action: plan.isActive ? 'PLAN_ACTIVATED' : 'PLAN_DEACTIVATED',
        targetEntity: 'MembershipPlan',
        targetId: String(plan._id),
        entityDisplayId: plan.code || '',
        entityName: plan.name || '',
        changedFields: ['isActive'],
        previousState: { isActive: prevActive },
        newState: { isActive: Boolean(plan.isActive) },
        reason: String(req.body.reason || '').trim() || `Plan ${plan.isActive ? 'activated' : 'deactivated'}`,
        ipAddress: req.ip || '',
        userAgent: req.headers['user-agent'] || '',
      }).catch(() => {});
    }

    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(plan.tenantId);

    res.status(200).json({
      success: true,
      message: `Plan ${plan.isActive ? 'activated' : 'deactivated'} successfully`,
      isActive: plan.isActive,
    });
  } catch (err) {
    next(err);
  }
};

const duplicateMembershipPlan = async (req, res, next) => {
  try {
    const { id } = req.params;
    const original = await MembershipPlan.findById(id);
    if (!original) return res.status(404).json({ success: false, message: 'Plan not found.' });
    assertSameTenant(req, original.tenantId, 'Membership plan');

    const copyName = `${original.name} (Copy)`;
    const copyCode = original.code ? `${original.code}-COPY` : 'MM-COPY';

    const clonedPlan = await MembershipPlan.create({
      tenantId: original.tenantId || getTenantId(req) || null,
      name: copyName,
      code: copyCode,
      description: original.description,
      planType: original.planType,
      billingFrequency: original.billingFrequency || 'ONE_TIME',
      category: original.category || 'General',
      sessionCount: original.sessionCount || null,
      durationDays: original.durationDays,
      durationMonths: original.durationMonths,
      benefits: [...(original.benefits || [])],
      features: [...(original.features || [])],
      branchPricing: original.branchPricing.map((bp) => ({
        branchId: bp.branchId,
        isAvailable: bp.isAvailable,
        basePrice: bp.basePrice,
        joiningFee: bp.joiningFee,
        discountType: bp.discountType,
        discountValue: bp.discountValue,
        finalPrice: bp.finalPrice,
      })),
      price: original.price || 0,
      isFree: Boolean(original.isFree),
      pricingStatus: original.pricingStatus || 'CONFIGURED',
      taxRatePercent: original.taxRatePercent || 0,
      accessType: original.accessType || 'SELECTED_BRANCHES',
      biometricAccessEligible: original.biometricAccessEligible !== false,
      renewalEligible: original.renewalEligible !== false,
      visibleToMembers: original.visibleToMembers !== false,
      isActive: true,
      createdBy: req.user ? req.user._id : null,
      updatedBy: req.user ? req.user._id : null,
    });

    const populated = await MembershipPlan.findById(clonedPlan._id).populate('branchPricing.branchId', 'name city code');

    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(clonedPlan.tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId: getTenantId(req) || clonedPlan.tenantId || null,
      actor: req.user,
      module: 'PLANS',
      action: 'PLAN_CREATED',
      targetEntity: 'MembershipPlan',
      targetId: String(clonedPlan._id),
      entityDisplayId: clonedPlan.code || '',
      entityName: clonedPlan.name || '',
      newState: {
        name: clonedPlan.name,
        code: clonedPlan.code,
        price: Number(clonedPlan.price) || 0,
        durationDays: Number(clonedPlan.durationDays) || 0,
        duplicatedFrom: String(original._id),
      },
      reason: `Duplicated from plan ${original.name}`,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(201).json({
      success: true,
      message: 'Plan duplicated successfully',
      plan: populated,
    });
  } catch (err) {
    next(err);
  }
};

const getMembershipPlanDeletePreview = async (req, res, next) => {
  try {
    const { id } = req.params;
    const plan = await MembershipPlan.findById(id).lean();
    if (!plan) return res.status(404).json({ success: false, message: 'Plan not found.' });
    assertSameTenant(req, plan.tenantId, 'Membership plan');

    const tenantFilter = getTenantFilter(req);
    const now = new Date();
    const [activeMembershipsCount, totalMembershipsCount, paymentsCount] = await Promise.all([
      Membership.countDocuments({
        ...tenantFilter,
        $or: [{ planId: id }, { planName: plan.name }],
        status: 'ACTIVE',
        expiryDate: { $gte: now },
      }),
      Membership.countDocuments({
        ...tenantFilter,
        $or: [{ planId: id }, { planName: plan.name }],
      }),
      Payment.countDocuments({
        ...tenantFilter,
        description: new RegExp(escapeRegex(plan.name), 'i'),
      }),
    ]);

    res.status(200).json({
      success: true,
      preview: {
        planId: String(plan._id),
        planName: plan.name,
        activeMembershipsCount,
        totalMembershipsCount,
        paymentsCount,
        canHardDelete: totalMembershipsCount === 0 && paymentsCount === 0,
      },
    });
  } catch (err) {
    next(err);
  }
};

const archiveMembershipPlan = async (req, res, next) => {
  try {
    const { id } = req.params;
    const plan = await MembershipPlan.findById(id);
    if (!plan) return res.status(404).json({ success: false, message: 'Plan not found.' });
    assertSameTenant(req, plan.tenantId, 'Membership plan');

    plan.isArchived = true;
    plan.isActive = false;
    plan.archivedAt = new Date();
    plan.archivedBy = req.user ? req.user._id : null;
    plan.updatedBy = req.user ? req.user._id : null;
    await plan.save();

    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(plan.tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId: getTenantId(req) || plan.tenantId || null,
      actor: req.user,
      module: 'PLANS',
      action: 'PLAN_DEACTIVATED',
      targetEntity: 'MembershipPlan',
      targetId: String(plan._id),
      entityDisplayId: plan.code || '',
      entityName: plan.name || '',
      previousState: { isArchived: false },
      newState: { isArchived: true, isActive: false },
      reason: String(req.body?.reason || '').trim() || 'Membership plan archived',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'Membership plan archived. Existing memberships and historical records remain intact.',
      plan,
    });
  } catch (err) {
    next(err);
  }
};

const deleteMembershipPlan = async (req, res, next) => {
  try {
    const { id } = req.params;
    const plan = await MembershipPlan.findById(id);
    if (!plan) return res.status(404).json({ success: false, message: 'Plan not found.' });
    assertSameTenant(req, plan.tenantId, 'Membership plan');

    const tenantFilter = getTenantFilter(req);
    const totalMembershipsCount = await Membership.countDocuments({
      ...tenantFilter,
      $or: [{ planId: id }, { planName: plan.name }],
    });
    const paymentsCount = await Payment.countDocuments({
      ...tenantFilter,
      description: new RegExp(escapeRegex(plan.name), 'i'),
    });

    if (totalMembershipsCount > 0 || paymentsCount > 0) {
      if (req.query.archiveIfReferenced === 'true') {
        plan.isArchived = true;
        plan.isActive = false;
        plan.archivedAt = new Date();
        plan.archivedBy = req.user ? req.user._id : null;
        await plan.save();
        const dashboardCache = require('../utils/dashboardCache');
        dashboardCache.invalidateAdminDashboards(plan.tenantId);
        const { recordAuditEvent } = require('../services/employeeAuditService');
        await recordAuditEvent({
          tenantId: getTenantId(req) || plan.tenantId || null,
          actor: req.user,
          module: 'PLANS',
          action: 'PLAN_DEACTIVATED',
          targetEntity: 'MembershipPlan',
          targetId: String(plan._id),
          entityDisplayId: plan.code || '',
          entityName: plan.name || '',
          previousState: { isArchived: false },
          newState: { isArchived: true, isActive: false },
          reason: `Archived instead of deleted (${totalMembershipsCount} memberships, ${paymentsCount} payments)`,
          ipAddress: req.ip || '',
          userAgent: req.headers['user-agent'] || '',
        }).catch(() => {});
        return res.status(200).json({
          success: true,
          archived: true,
          message: `Plan archived instead of deleted because it is linked to ${totalMembershipsCount} membership(s) and ${paymentsCount} payment record(s).`,
        });
      }
      return res.status(400).json({
        success: false,
        totalMembershipsCount,
        paymentsCount,
        message: `Cannot permanently delete plan because it is linked to ${totalMembershipsCount} membership(s) and ${paymentsCount} payment record(s). Archive or deactivate the plan instead.`,
      });
    }

    const deletedSnapshot = {
      name: plan.name,
      code: plan.code,
      price: Number(plan.price) || 0,
      durationDays: Number(plan.durationDays) || 0,
      isFree: Boolean(plan.isFree),
    };
    await MembershipPlan.findByIdAndDelete(id);

    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(plan.tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId: getTenantId(req) || plan.tenantId || null,
      actor: req.user,
      module: 'PLANS',
      action: 'PLAN_DELETED',
      targetEntity: 'MembershipPlan',
      targetId: String(plan._id),
      entityDisplayId: plan.code || '',
      entityName: plan.name || '',
      previousState: deletedSnapshot,
      reason: String(req.body?.reason || '').trim() || 'Membership plan deleted permanently',
      severity: 'SENSITIVE',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(200).json({
      success: true,
      archived: false,
      message: 'Membership plan deleted permanently.',
    });
  } catch (err) {
    next(err);
  }
};

const resolveMembershipClientSummary = (m, fallbackProfile = null) => {
  const userObj = m.userId && typeof m.userId === 'object' && m.userId._id ? m.userId : null;
  const profileObj =
    (m.clientProfileId && typeof m.clientProfileId === 'object' && m.clientProfileId._id
      ? m.clientProfileId
      : null) || fallbackProfile;

  const userName = typeof userObj?.name === 'string' ? userObj.name.trim() : '';
  const profileName = typeof profileObj?.name === 'string' ? profileObj.name.trim() : '';
  const userPhone = typeof userObj?.phone === 'string' ? userObj.phone.trim() : '';
  const profilePhone = typeof profileObj?.phone === 'string' ? profileObj.phone.trim() : '';
  const userEmail = typeof userObj?.email === 'string' ? userObj.email.trim() : '';
  const profileEmail = typeof profileObj?.email === 'string' ? profileObj.email.trim() : '';
  const clientId = typeof profileObj?.clientId === 'string' ? profileObj.clientId.trim() : '';

  const hasValidClient = Boolean(userObj || profileObj);
  const resolvedName =
    userName ||
    profileName ||
    (clientId ? `Client ${clientId}` : hasValidClient ? 'Unnamed Client' : 'Member unavailable');

  return {
    _id: profileObj?._id || userObj?._id || null,
    userId: userObj?._id || null,
    clientProfileId: profileObj?._id || null,
    name: resolvedName,
    phone: userPhone || profilePhone || '',
    email: userEmail || profileEmail || '',
    clientId,
    hasValidClient,
  };
};

const resolveMembershipBranchDisplay = (m, fallbackProfile = null) => {
  const b =
    (m.branchId && typeof m.branchId === 'object' && m.branchId._id ? m.branchId : null) ||
    (m.clientProfileId?.branchId && typeof m.clientProfileId.branchId === 'object'
      ? m.clientProfileId.branchId
      : null) ||
    (fallbackProfile?.branchId && typeof fallbackProfile.branchId === 'object'
      ? fallbackProfile.branchId
      : null);
  if (!b) return null;
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const city = typeof b.city === 'string' ? b.city.trim() : '';
  const displayName =
    city && (!name || name.toLowerCase() === 'main branch') ? city : name || city || '';
  return {
    _id: b._id,
    name: name || city,
    city,
    displayName,
    timezone: b.timezone || 'Asia/Kolkata',
  };
};

const buildMembershipStatusFilter = (status, { startOfToday, endOfToday, endOfExpiringSoonWindow }) => {
  const s = String(status || '').toUpperCase().trim();
  const startedOrNull = [
    { startDate: { $lte: endOfToday } },
    { startDate: null },
    { startDate: { $exists: false } },
  ];
  if (!s || s === 'ALL') return null;
  if (s === 'CANCELLED') {
    return { $or: [{ status: 'CANCELLED' }, { 'reversal.isReversed': true }] };
  }
  if (s === 'FROZEN' || s === 'PAUSED') {
    return { status: { $in: ['FROZEN', 'PAUSED'] }, 'reversal.isReversed': { $ne: true } };
  }
  if (s === 'PENDING_PAYMENT' || s === 'PENDING') {
    return {
      status: { $in: ['PENDING_PAYMENT', 'PENDING'] },
      'reversal.isReversed': { $ne: true },
      $or: startedOrNull,
    };
  }
  if (s === 'UPCOMING') {
    return {
      status: { $in: ['ACTIVE', 'PENDING', 'PENDING_PAYMENT'] },
      'reversal.isReversed': { $ne: true },
      startDate: { $gt: endOfToday },
      expiryDate: { $gte: startOfToday },
    };
  }
  if (s === 'EXPIRED') {
    return {
      'reversal.isReversed': { $ne: true },
      status: { $nin: ['CANCELLED', 'FROZEN', 'PAUSED', 'PENDING', 'PENDING_PAYMENT'] },
      expiryDate: { $lt: startOfToday },
    };
  }
  if (s === 'EXPIRING_SOON') {
    return {
      'reversal.isReversed': { $ne: true },
      status: { $in: ['ACTIVE', 'EXPIRED'] },
      $or: startedOrNull,
      expiryDate: { $gte: startOfToday, $lte: endOfExpiringSoonWindow },
    };
  }
  if (s === 'ACTIVE') {
    return {
      'reversal.isReversed': { $ne: true },
      status: { $in: ['ACTIVE', 'EXPIRED'] },
      $or: startedOrNull,
      expiryDate: { $gte: startOfToday },
    };
  }
  return { status: s };
};

const getClientMemberships = async (req, res, next) => {
  try {
    const {
      branchId,
      planId,
      status,
      expiringSoon,
      startDateFrom,
      startDateTo,
      expiryFrom,
      expiryTo,
      paymentStatus,
    } = req.query;
    const { page, limit, skip, sortBy, sortOrder, searchRegex, search } = parsePagination(req.query, {
      defaultLimit: 25,
      maxLimit: 100,
      allowedSortFields: ['expiryDate', 'createdAt', 'startDate', 'status', 'finalAmount', 'planName'],
      defaultSortBy: 'expiryDate',
      defaultSortOrder: 'asc',
    });

    const tenantId = requireTenantId(req);
    const tenantFilter = { tenantId };
    const baseScopeQuery = { ...tenantFilter };

    const adminBranchId = req.user?.branchId?._id || req.user?.branchId || null;
    const tenantWideRoles = ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'PLATFORM_OWNER'];
    const isTenantWide = tenantWideRoles.includes(req.user?.role);

    if (!isTenantWide && adminBranchId) {
      if (branchId && branchId !== 'ALL' && branchId !== 'all' && String(branchId) !== String(adminBranchId)) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: cannot access memberships for another branch.',
        });
      }
      baseScopeQuery.branchId = adminBranchId;
    } else if (branchId && branchId !== 'ALL' && branchId !== 'all' && mongoose.Types.ObjectId.isValid(branchId)) {
      baseScopeQuery.branchId = branchId;
    }

    let branchTz = 'Asia/Kolkata';
    if (baseScopeQuery.branchId) {
      const b = await Branch.findById(baseScopeQuery.branchId).select('timezone').lean();
      branchTz = resolveTimezone(b);
    }
    const now = new Date();
    const boundaries = getTodayBoundariesInTz(branchTz, now);

    const { getOperationalMemberScope } = require('../services/memberStatsService');
    const memMemberScope = await getOperationalMemberScope({
      tenantId: req.tenantId || null,
      branchId: baseScopeQuery.branchId || null,
    });
    if (memMemberScope.validUserIds.length > 0 || memMemberScope.validProfileIds.length > 0) {
      baseScopeQuery.$or = [
        ...(memMemberScope.validUserIds.length > 0 ? [{ userId: { $in: memMemberScope.validUserIds } }] : []),
        ...(memMemberScope.validProfileIds.length > 0 ? [{ clientProfileId: { $in: memMemberScope.validProfileIds } }] : []),
      ];
    } else {
      baseScopeQuery._id = null;
    }

    const andConditions = [baseScopeQuery];

    if (planId && planId !== 'ALL' && mongoose.Types.ObjectId.isValid(planId)) {
      andConditions.push({ planId });
    }

    if (expiringSoon === '7') {
      andConditions.push(buildMembershipStatusFilter('EXPIRING_SOON', boundaries));
    } else if (expiringSoon === '30') {
      const in30Days = endOfDayInTz(addDaysToDateStr(boundaries.todayDateStr, 30), branchTz);
      andConditions.push({
        'reversal.isReversed': { $ne: true },
        status: { $in: ['ACTIVE', 'EXPIRED'] },
        startDate: { $lte: boundaries.endOfToday },
        expiryDate: { $gte: boundaries.startOfToday, $lte: in30Days },
      });
    } else if (status && status !== 'ALL') {
      const statusCond = buildMembershipStatusFilter(status, boundaries);
      if (statusCond) andConditions.push(statusCond);
    }

    if (startDateFrom || startDateTo) {
      const startRange = {};
      if (startDateFrom) startRange.$gte = startOfDayInTz(String(startDateFrom).slice(0, 10), branchTz);
      if (startDateTo) startRange.$lte = endOfDayInTz(String(startDateTo).slice(0, 10), branchTz);
      andConditions.push({ startDate: startRange });
    }

    if (expiryFrom || expiryTo) {
      const expRange = {};
      if (expiryFrom) expRange.$gte = startOfDayInTz(String(expiryFrom).slice(0, 10), branchTz);
      if (expiryTo) expRange.$lte = endOfDayInTz(String(expiryTo).slice(0, 10), branchTz);
      andConditions.push({ expiryDate: expRange });
    }

    if (paymentStatus && paymentStatus !== 'ALL') {
      const ps = String(paymentStatus).toUpperCase().trim();
      if (ps === 'FREE') {
        andConditions.push({ $or: [{ isFree: true }, { feeStatus: 'FREE' }, { paymentStatus: 'FREE' }] });
      } else if (ps === 'NOT_RECORDED') {
        andConditions.push({ $or: [{ feeStatus: 'NOT_RECORDED' }, { feeNotRecorded: true }, { paymentStatus: 'NOT_RECORDED' }] });
      } else if (ps === 'PARTIAL' || ps === 'PARTIALLY_PAID') {
        andConditions.push({ paymentStatus: { $in: ['PARTIAL', 'PARTIALLY_PAID'] } });
      } else if (ps === 'PAID') {
        andConditions.push({
          paymentStatus: 'PAID',
          feeStatus: { $nin: ['FREE', 'NOT_RECORDED'] },
          isFree: { $ne: true },
          feeNotRecorded: { $ne: true },
        });
      } else if (ps === 'UNPAID') {
        andConditions.push({ paymentStatus: { $in: ['UNPAID', 'PENDING_APPROVAL'] } });
      }
    }

    if (searchRegex) {
      const [matchedUsers, matchedProfiles] = await Promise.all([
        User.find({
          ...tenantFilter,
          role: 'CLIENT',
          $or: [{ name: searchRegex }, { email: searchRegex }, { phone: searchRegex }],
        })
          .select('_id')
          .lean(),
        ClientProfile.find({
          ...tenantFilter,
          $or: [{ clientId: searchRegex }, { name: searchRegex }, { email: searchRegex }, { phone: searchRegex }],
        })
          .select('_id')
          .lean(),
      ]);
      const uIds = matchedUsers.map((u) => u._id);
      const pIds = matchedProfiles.map((p) => p._id);
      const searchOr = [
        { planName: searchRegex },
        { invoiceNumber: searchRegex },
        ...(uIds.length > 0 ? [{ userId: { $in: uIds } }] : []),
        ...(pIds.length > 0 ? [{ clientProfileId: { $in: pIds } }] : []),
      ];
      if (search && mongoose.Types.ObjectId.isValid(search.trim())) {
        searchOr.push({ _id: new mongoose.Types.ObjectId(search.trim()) });
      }
      andConditions.push({ $or: searchOr });
    }

    const query = andConditions.length === 1 ? andConditions[0] : { $and: andConditions };

    const [
      total,
      rawMemberships,
      totalMembershipsCount,
      activeMembershipsCount,
      expiringSoonMembershipsCount,
      expiredMembershipsCount,
      frozenMembershipsCount,
      upcomingMembershipsCount,
    ] = await Promise.all([
      Membership.countDocuments(query),
      Membership.find(query)
        .sort({ [sortBy]: sortOrder, _id: sortOrder })
        .skip(skip)
        .limit(limit)
        .populate('userId', 'name email phone status')
        .populate({
          path: 'clientProfileId',
          select: 'clientId name email phone accountAccessStatus branchId',
          populate: { path: 'branchId', select: 'name city timezone' },
        })
        .populate('branchId', 'name city timezone')
        .populate('planId', 'name isFree planType')
        .lean(),
      Membership.countDocuments(baseScopeQuery),
      Membership.countDocuments({ ...baseScopeQuery, ...buildMembershipStatusFilter('ACTIVE', boundaries) }),
      Membership.countDocuments({ ...baseScopeQuery, ...buildMembershipStatusFilter('EXPIRING_SOON', boundaries) }),
      Membership.countDocuments({ ...baseScopeQuery, ...buildMembershipStatusFilter('EXPIRED', boundaries) }),
      Membership.countDocuments({ ...baseScopeQuery, ...buildMembershipStatusFilter('FROZEN', boundaries) }),
      Membership.countDocuments({ ...baseScopeQuery, ...buildMembershipStatusFilter('UPCOMING', boundaries) }),
    ]);

    const membershipIds = rawMemberships.map((m) => m._id);
    const pagePayments = membershipIds.length
      ? await Payment.find({ tenantId, membershipId: { $in: membershipIds } }).lean()
      : [];
    const paymentsByMembership = new Map();
    for (const p of pagePayments) {
      const key = String(p.membershipId);
      if (!paymentsByMembership.has(key)) paymentsByMembership.set(key, []);
      paymentsByMembership.get(key).push(p);
    }

    // Batch-load biometric access summary once per unique (client, branch) pair to avoid N+1
    const bioKeys = new Map();
    for (const m of rawMemberships) {
      const cId = m.clientProfileId?._id || m.clientProfileId || m.userId?._id || m.userId;
      const bId = m.branchId?._id || m.branchId;
      if (!cId) continue;
      const key = `${String(cId)}:${String(bId || '')}`;
      if (!bioKeys.has(key)) {
        bioKeys.set(key, { clientId: cId, branchId: bId || null });
      }
    }

    const bioSummaryMap = new Map();
    await Promise.all(
      Array.from(bioKeys.entries()).map(async ([key, { clientId, branchId: bId }]) => {
        try {
          const summary = await getMemberBiometricAccessSummary({ tenantId, clientId, branchId: bId });
          bioSummaryMap.set(key, summary);
        } catch (_err) {
          bioSummaryMap.set(key, null);
        }
      })
    );

    // Batch-lookup ClientProfile for legacy memberships that only have userId populated
    const missingProfileUserIds = Array.from(
      new Set(
        rawMemberships
          .filter((m) => !m.clientProfileId && m.userId?._id)
          .map((m) => String(m.userId._id))
      )
    );
    const fallbackProfilesByUserId = new Map();
    if (missingProfileUserIds.length > 0) {
      const profiles = await ClientProfile.find({
        tenantId,
        userId: { $in: missingProfileUserIds },
      })
        .populate('branchId', 'name city timezone')
        .select('userId clientId name email phone branchId accountAccessStatus')
        .lean();
      for (const p of profiles) {
        if (p.userId) fallbackProfilesByUserId.set(String(p.userId), p);
      }
    }

    const memberships = rawMemberships.map((m) => {
      const fallbackProfile = !m.clientProfileId && m.userId?._id
        ? fallbackProfilesByUserId.get(String(m.userId._id)) || null
        : null;
      const resolvedBranch = resolveMembershipBranchDisplay(m, fallbackProfile);
      const tz = resolveTimezone(resolvedBranch || m.branchId || branchTz);
      const validity = evaluateMembershipValidity(m, { timezone: tz, now });
      const financials = resolveMembershipFinancials(m, paymentsByMembership.get(String(m._id)) || []);
      const cId =
        m.clientProfileId?._id ||
        fallbackProfile?._id ||
        m.clientProfileId ||
        m.userId?._id ||
        m.userId;
      const bId = resolvedBranch?._id || m.branchId?._id || m.branchId;
      const bioKey = cId ? `${String(cId)}:${String(bId || '')}` : null;
      return {
        ...m,
        branchId: resolvedBranch || m.branchId,
        branchName: resolvedBranch?.displayName || null,
        clientSummary: resolveMembershipClientSummary(m, fallbackProfile),
        validity,
        effectiveStatus: validity.effectiveStatus,
        isValidToday: validity.isValidToday,
        daysRemaining: validity.daysRemaining,
        expiryLabel: validity.expiryLabel,
        financials,
        biometricSummary: bioKey ? bioSummaryMap.get(bioKey) || null : null,
      };
    });

    const paginationMeta = buildPaginationMeta({ page, limit, total });

    res.status(200).json({
      success: true,
      count: memberships.length,
      ...paginationMeta,
      summary: {
        totalMemberships: totalMembershipsCount,
        activeMemberships: activeMembershipsCount,
        expiringSoonMemberships: expiringSoonMembershipsCount,
        expiredMemberships: expiredMembershipsCount,
        frozenMemberships: frozenMembershipsCount,
        upcomingMemberships: upcomingMembershipsCount,
      },
      memberships,
    });
  } catch (err) {
    next(err);
  }
};

const getClientMembershipById = async (req, res, next) => {
  try {
    const tenantId = requireTenantId(req);
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid membership ID.' });
    }

    const membership = await Membership.findOne({ _id: id, tenantId })
      .populate('userId', 'name email phone status')
      .populate({
        path: 'clientProfileId',
        select: 'clientId name email phone accountAccessStatus branchId',
        populate: { path: 'branchId', select: 'name city timezone' },
      })
      .populate('branchId', 'name city timezone')
      .populate('planId', 'name isFree planType durationDays durationMonths')
      .populate('assignedBy', 'name role')
      .populate('renewedBy', 'name role')
      .populate('trainerId', 'name')
      .lean();

    if (!membership) {
      return res.status(404).json({ success: false, message: 'Membership record not found.' });
    }

    let fallbackProfile = null;
    if (!membership.clientProfileId && membership.userId?._id) {
      fallbackProfile = await ClientProfile.findOne({
        tenantId,
        userId: membership.userId._id,
      })
        .populate('branchId', 'name city timezone')
        .select('userId clientId name email phone branchId accountAccessStatus')
        .lean();
    }

    const resolvedBranch = resolveMembershipBranchDisplay(membership, fallbackProfile);
    const targetBranchId = resolvedBranch?._id || membership.branchId?._id || membership.branchId;
    enforceAdminBranchAccess(req.user, targetBranchId);

    const clientLookupId =
      membership.clientProfileId?._id ||
      fallbackProfile?._id ||
      membership.clientProfileId ||
      membership.userId?._id ||
      membership.userId;

    const [payments, invoices, biometricSummary] = await Promise.all([
      Payment.find({ tenantId, membershipId: membership._id }).sort({ date: -1, createdAt: -1 }).lean(),
      Invoice.find({ tenantId, membershipId: membership._id }).sort({ invoiceDate: -1 }).lean(),
      getMemberBiometricAccessSummary({
        tenantId,
        clientId: clientLookupId,
        branchId: targetBranchId,
      }).catch(() => null),
    ]);

    const tz = resolveTimezone(resolvedBranch || membership.branchId);
    const validity = evaluateMembershipValidity(membership, { timezone: tz });
    const financials = resolveMembershipFinancials(membership, payments);

    res.status(200).json({
      success: true,
      membership: {
        ...membership,
        branchId: resolvedBranch || membership.branchId,
        branchName: resolvedBranch?.displayName || null,
        clientSummary: resolveMembershipClientSummary(membership, fallbackProfile),
        validity,
        effectiveStatus: validity.effectiveStatus,
        isValidToday: validity.isValidToday,
        daysRemaining: validity.daysRemaining,
        expiryLabel: validity.expiryLabel,
        financials,
        biometricSummary,
      },
      payments,
      invoices,
      extensionHistory: membership.extensionHistory || [],
      freezeHistory: membership.freezeHistory || [],
    });
  } catch (err) {
    next(err);
  }
};

const createClientMembership = async (req, res, next) => {
  try {
    const {
      userId,
      clientProfileId,
      branchId,
      planId,
      planName,
      durationDays,
      durationMonths,
      amount,
      startDate,
    } = req.body;

    if ((!userId && !clientProfileId) || (!planId && !planName)) {
      return res.status(400).json({ success: false, message: 'Client and membership plan are required.' });
    }

    const targetLockKey = `admin-mem:${clientProfileId || userId}`;
    if (!acquireUserPurchaseLock(targetLockKey)) {
      return res.status(409).json({ success: false, message: 'Membership assignment already in progress for this client.' });
    }

    try {
      const tenantId = requireTenantId(req);
      const idempotencyKey = String(req.headers['idempotency-key'] || req.body.idempotencyKey || '').trim();
      if (idempotencyKey) {
        const existingByKey = await Membership.findOne({ tenantId, idempotencyKey }).lean();
        if (existingByKey) {
          return res.status(200).json({
            success: true,
            deduplicated: true,
            message: 'Membership already created for this request.',
            membership: existingByKey,
          });
        }
      }

      const tenantFilter = { tenantId };
      // Fetch profile, user, and optional branch/plan in parallel to cut sequential round trips
      const [profile, initialUser, prefetchedBranch, prefetchedPlan] = await Promise.all([
        clientProfileId
          ? ClientProfile.findOne({ _id: clientProfileId, ...tenantFilter })
          : ClientProfile.findOne({ userId, ...tenantFilter }),
        userId ? User.findOne({ _id: userId, ...tenantFilter, role: 'CLIENT' }) : Promise.resolve(null),
        branchId && mongoose.Types.ObjectId.isValid(branchId)
          ? assertBranchBelongsToTenant(branchId, req, { requireActive: true })
          : Promise.resolve(null),
        planId
          ? MembershipPlan.findOne({ _id: planId, ...tenantFilter })
          : planName
            ? MembershipPlan.findOne({ name: planName, ...tenantFilter })
            : Promise.resolve(null),
      ]);
      const user = initialUser || (
        profile?.userId
          ? await User.findOne({ _id: profile.userId, ...tenantFilter, role: 'CLIENT' })
          : null
      );
      if (!profile && !user) return res.status(404).json({ success: false, message: 'Client not found.' });
      enforceAdminBranchAccess(req.user, profile?.branchId || user?.branchId);

      // Prevent accidental duplicate double-submit for same plan within 2 minutes
      if (planId) {
        const twoMinsAgo = new Date(Date.now() - 2 * 60 * 1000);
        const dupOr = [];
        if (user?._id) dupOr.push({ userId: user._id });
        if (profile?._id) dupOr.push({ clientProfileId: profile._id });
        if (dupOr.length > 0) {
          const recentSame = await Membership.findOne({
            $or: dupOr,
            planId,
            createdAt: { $gte: twoMinsAgo },
            status: { $in: ['ACTIVE', 'PENDING', 'PENDING_PAYMENT'] },
          }).select('_id').lean();
          if (recentSame) {
            return res.status(409).json({
              success: false,
              message: 'A membership for this plan was just assigned to this client. Please refresh to view it.',
              existingMembershipId: recentSame._id,
            });
          }
        }
      }

    const targetBranchId = branchId || profile?.branchId || user?.branchId;
    if (!targetBranchId) {
      return res.status(400).json({ success: false, message: 'Client must be associated with a valid gym branch.' });
    }
    const branchDoc = prefetchedBranch || await assertBranchBelongsToTenant(targetBranchId, req, { requireActive: true });
    enforceAdminBranchAccess(req.user, targetBranchId);
    const branchTz = resolveTimezone(branchDoc);

    const plan = prefetchedPlan;

    let snapshot = {
      planId: plan ? plan._id : null,
      planName: plan ? plan.name : planName.trim(),
      branchId: targetBranchId,
      durationDays: 30,
      durationMonths: 1,
      basePrice: 0,
      joiningFee: 0,
      discountType: 'NONE',
      discountValue: 0,
      finalAmount: Number(amount) || 0,
    };

    if (plan) {
      if (plan.isArchived || !plan.isActive) {
        return res.status(400).json({
          success: false,
          message: 'This membership plan is inactive or archived and cannot be assigned for new purchases.',
        });
      }
      const { resolvePlanPricingState } = require('../utils/planClassification');
      const pricingState = resolvePlanPricingState(plan, targetBranchId);
      const hasExplicitAmount = amount !== undefined && amount !== null && amount !== '' && Number(amount) > 0;
      if (pricingState.pricingStatus === 'NEEDS_CONFIGURATION' && !hasExplicitAmount) {
        return res.status(400).json({
          success: false,
          message: 'This membership plan requires pricing configuration before it can be sold.',
        });
      }
      const pricing = resolveMembershipPlanPricing({
        plan,
        branchId: targetBranchId,
        customAmount: amount,
        allowCustomAmount: true,
      });
      snapshot.basePrice = pricing.basePrice;
      snapshot.joiningFee = pricing.joiningFee;
      snapshot.discountType = pricing.discountType;
      snapshot.discountValue = pricing.discountValue;
      snapshot.finalAmount = pricing.finalPrice;
      snapshot.durationDays = durationDays && Number(durationDays) > 0
        ? Number(durationDays)
        : pricing.durationDays;
      snapshot.durationMonths = durationMonths && Number(durationMonths) > 0
        ? Number(durationMonths)
        : pricing.durationMonths;
    } else {
      snapshot.basePrice = Number(amount) || 0;
      if (durationDays) snapshot.durationDays = Number(durationDays);
      if (durationMonths) snapshot.durationMonths = Number(durationMonths);
    }

    // Calculate timezone-aware start & expiry dates (valid through end of expiry day in gym timezone)
    const startDateStr = startDate
      ? getDatePartsInTz(new Date(startDate), branchTz).dateStr
      : getDatePartsInTz(new Date(), branchTz).dateStr;
    const sDate = startOfDayInTz(startDateStr, branchTz);
    const hasCustomDays = durationDays && Number(durationDays) > 0 && (!plan || Number(durationDays) !== Number(plan.durationDays));
    const expiryDateStr =
      plan && !hasCustomDays
        ? calculateExpiryDateStr({ startDateStr, plan })
        : addDaysToDateStr(startDateStr, Math.max(1, Number(snapshot.durationDays || 30)) - 1);
    const expDate = endOfDayInTz(expiryDateStr, branchTz);

    const normalizedMethod = String(req.body.paymentMethod || 'CASH').toUpperCase().trim();
    const isDeferredPayment = req.body.paymentStatus === 'PENDING' || req.body.paymentStatus === 'PENDING_PAYMENT';
    const initialPaid = req.body.paidAmount !== undefined
      ? Number(req.body.paidAmount)
      : isDeferredPayment
      ? 0
      : snapshot.finalAmount;
    const clampedInitialPaid = Math.min(snapshot.finalAmount, Math.max(0, Number(initialPaid) || 0));
    const allowAccessWithBalance = req.body.allowAccessWithBalance === true;
    const memStatus =
      snapshot.finalAmount === 0 || clampedInitialPaid >= snapshot.finalAmount || allowAccessWithBalance
        ? 'ACTIVE'
        : 'PENDING_PAYMENT';

    let discountAmt = 0;
    if (snapshot.discountType === 'FIXED') discountAmt = snapshot.discountValue || 0;
    else if (snapshot.discountType === 'PERCENTAGE') {
      discountAmt = ((snapshot.basePrice + snapshot.joiningFee) * (snapshot.discountValue || 0)) / 100;
    }
    const isFreePlan = Boolean(plan?.isFree) || (snapshot.basePrice === 0 && snapshot.joiningFee === 0 && discountAmt === 0 && snapshot.finalAmount === 0);
    const computedFeeStatus = isFreePlan
      ? 'FREE'
      : snapshot.finalAmount === 0 && discountAmt > 0
      ? 'DISCOUNTED_ZERO'
      : 'RECORDED';
    const computedOutstanding = Math.max(0, snapshot.finalAmount - clampedInitialPaid);
    const computedPaymentStatus = isFreePlan
      ? 'FREE'
      : clampedInitialPaid >= snapshot.finalAmount
      ? 'PAID'
      : clampedInitialPaid > 0
      ? 'PARTIAL'
      : 'UNPAID';

    // Atomic SaaS active-member quota reservation when activating a membership for a member without an existing active slot
    let reservedMemSlot = false;
    if (memStatus === 'ACTIVE') {
      const existingActiveMem = await Membership.exists({
        tenantId,
        status: 'ACTIVE',
        expiryDate: { $gt: new Date() },
        'reversal.isReversed': { $ne: true },
        ...(profile?._id ? { clientProfileId: profile._id } : { userId: user?._id }),
      });
      if (!existingActiveMem) {
        const memRes = await assertWithinPlanLimit(tenantId, 'activeMembers', { increment: true });
        reservedMemSlot = memRes?.reservationId || true;
      }
    }

    let membership;
    try {
      membership = await Membership.create({
        tenantId,
        userId: user?._id || null,
        clientProfileId: profile?._id || null,
        branchId: targetBranchId,
        planId: snapshot.planId,
        planName: snapshot.planName,
        status: memStatus,
        startDate: sDate,
        expiryDate: expDate,
        durationDays: snapshot.durationDays,
        durationMonths: snapshot.durationMonths,
        basePrice: snapshot.basePrice,
        joiningFee: snapshot.joiningFee,
        discountType: snapshot.discountType,
        discountValue: snapshot.discountValue,
        discountAmount: discountAmt,
        finalAmount: snapshot.finalAmount,
        amount: snapshot.finalAmount,
        paidAmount: clampedInitialPaid,
        outstandingAmount: computedOutstanding,
        paymentStatus: computedPaymentStatus,
        feeStatus: computedFeeStatus,
        isFree: isFreePlan,
        feeNotRecorded: false,
        ...(idempotencyKey ? { idempotencyKey } : {}),
        paymentMethod: normalizedMethod,
        assignedBy: req.user ? req.user._id : null,
      });
      if (typeof reservedMemSlot === 'string') {
        const { commitReservation } = require('../services/saasUsageEntitlementService');
        await commitReservation(reservedMemSlot, tenantId, 'assignMembership');
      }
    } catch (memCreateErr) {
      if (reservedMemSlot) {
        await releaseReservedSlot(
          tenantId,
          'activeMembers',
          1,
          typeof reservedMemSlot === 'string' ? { reservationId: reservedMemSlot } : {}
        ).catch(() => {});
      }
      throw memCreateErr;
    }

    let generatedInvoice = null;
    let generatedPayment = null;
    if (snapshot.finalAmount > 0) {
      let discountAmt = 0;
      if (snapshot.discountType === 'FIXED') discountAmt = snapshot.discountValue || 0;
      else if (snapshot.discountType === 'PERCENTAGE') {
        discountAmt = ((snapshot.basePrice + snapshot.joiningFee) * (snapshot.discountValue || 0)) / 100;
      }
      // For walk-in clients without a User account, clientId will be null — Invoice.clientId is now optional
      const finRes = await financeService.createInvoiceAndOptionalPayment({
        clientId: user?._id || null,
        clientProfileId: profile?._id || null,
        branchId: targetBranchId,
        membershipId: membership._id,
        category: 'MEMBERSHIP_PURCHASE',
        description: `Membership Assignment: ${snapshot.planName}`,
        subtotal: snapshot.basePrice || snapshot.finalAmount,
        joiningFee: snapshot.joiningFee || 0,
        discount: discountAmt,
        totalAmount: snapshot.finalAmount,
        paidAmount: clampedInitialPaid,
        paymentMethod: normalizedMethod,
        referenceNumber: req.body.referenceNumber || '',
        invoiceDate: sDate,
        createdBy: req.user ? req.user._id : null,
        pendingApproval: false,
        pendingAmount: 0,
      });
      generatedInvoice = finRes.invoice;
      generatedPayment = finRes.payment || null;
      if (finRes.invoice) {
        membership.invoiceId = finRes.invoice._id;
        membership.invoiceNumber = finRes.invoice.invoiceNumber || '';
      }
      if (finRes.payment) {
        membership.paymentId = finRes.payment._id;
      }
      if (finRes.invoice || finRes.payment) {
        await membership.save();
      }
    }

    const syncedMembership = await syncClientProfileMembership({ userId: user?._id || null, clientProfileId: profile?._id || null });
    const bioTargetId = syncedMembership?.profile?._id || profile?._id || user?._id;
    const shouldQueueBio = Boolean(bioTargetId || (membership.status === 'ACTIVE' && profile?._id));
    let biometricSyncStatus = shouldQueueBio ? 'ENQUEUE_FAILED' : 'NOT_REQUESTED';

    // Durably record biometric access sync & enrollment intents in OutboxEvent (backed by BullMQ OUTBOX_EVENTS).
    // Only report QUEUED after durable persistence succeeds. Workers always read the latest membership state.
    if (shouldQueueBio) {
      const { enqueueOutboxEvent } = require('../services/outboxService');
      const outboxTasks = [];
      if (bioTargetId) {
        outboxTasks.push(
          enqueueOutboxEvent({
            tenantId,
            eventType: 'MEMBER_BIOMETRIC_ACCESS_SYNC',
            entityType: 'ClientProfile',
            entityId: bioTargetId,
            idempotencyKey: `bio-access:${membership._id}:${bioTargetId}`,
            payload: {
              clientId: String(bioTargetId),
              branchId: String(targetBranchId),
              membershipId: String(membership._id),
              reason: 'MEMBERSHIP_ASSIGNED',
              triggeredBy: req.user?._id ? String(req.user._id) : null,
            },
          })
        );
      }
      if (membership.status === 'ACTIVE' && profile?._id) {
        outboxTasks.push(
          enqueueOutboxEvent({
            tenantId,
            eventType: 'MEMBER_BIOMETRIC_ENROLL',
            entityType: 'ClientProfile',
            entityId: profile._id,
            idempotencyKey: `bio-enroll-mem:${membership._id}:${profile._id}`,
            payload: {
              clientProfileId: String(profile._id),
              userId: user?._id ? String(user._id) : null,
              branchId: String(targetBranchId),
              deviceId: req.body.biometricDeviceId ? String(req.body.biometricDeviceId) : null,
              biometricUserId: req.body.biometricUserId || '',
              consentAgreed: Boolean(req.body.biometricConsentAgreed),
              ipAddress: req.ip || '',
              source: 'WALK_IN',
              actorUserId: req.user?._id ? String(req.user._id) : null,
              actorRole: req.user?.role || 'ADMIN',
            },
          })
        );
      }
      try {
        const results = await Promise.all(outboxTasks);
        biometricSyncStatus = results.every((r) => Boolean(r?._id)) ? 'QUEUED' : 'ENQUEUE_FAILED';
      } catch (enqueueErr) {
        console.error('[MEMBERSHIP_BIO_OUTBOX] Failed to durably enqueue biometric sync:', enqueueErr?.message || enqueueErr);
        biometricSyncStatus = 'ENQUEUE_FAILED';
      }
    }

    setImmediate(() => {
      const communicationService = require('../services/communicationService');
      const targetClient = profile || (user ? { _id: user._id, name: user.name, phone: user.phone, email: user.email, branchId: targetBranchId } : null);
      if (targetClient && membership.status === 'ACTIVE') {
        communicationService.triggerMembershipStatusChange({
          client: targetClient,
          membership,
          branch: { _id: targetBranchId },
          status: 'ACTIVE',
          actionRef: `create:${membership._id}`,
        });
      }
      if (targetClient && generatedPayment && generatedPayment.status === 'PAID') {
        communicationService.triggerMembershipPayment({
          client: targetClient,
          payment: generatedPayment,
          membership,
          branch: { _id: targetBranchId },
        });
      }
    });

    res.status(201).json({
      success: true,
      message:
        normalizedMethod === 'CASH' && generatedPayment?.status === 'PAID'
          ? 'Cash payment confirmed and membership assigned successfully'
          : 'Membership assigned successfully',
      membership,
      invoice: generatedInvoice,
      payment: generatedPayment,
      ...(shouldQueueBio ? { biometricSyncStatus } : {}),
    });
    } finally {
      releaseUserPurchaseLock(`admin-mem:${clientProfileId || userId}`);
    }
  } catch (err) {
    next(err);
  }
};

const getMembershipRenewalContext = async (req, res, next) => {
  try {
    const tenantId = requireTenantId(req);
    const membershipRenewalService = require('../services/membershipRenewalService');
    const context = await membershipRenewalService.getRenewalContext({
      tenantId,
      actorUser: req.user,
      clientProfileId: req.query.clientProfileId || null,
      userId: req.query.userId || null,
      membershipId: req.query.membershipId || null,
    });
    res.status(200).json({ success: true, ...context });
  } catch (err) {
    next(err);
  }
};

const previewMembershipRenewal = async (req, res, next) => {
  try {
    const tenantId = requireTenantId(req);
    const membershipRenewalService = require('../services/membershipRenewalService');
    const context = await membershipRenewalService.getRenewalContext({
      tenantId,
      actorUser: req.user,
      clientProfileId: req.body.clientProfileId || null,
      userId: req.body.userId || null,
      membershipId: req.body.membershipId || null,
    });
    const preview = membershipRenewalService.validateAndComputeRenewal({
      context,
      actorUser: req.user,
      ...req.body,
    });
    res.status(200).json({ success: true, preview });
  } catch (err) {
    next(err);
  }
};

const renewClientMembership = async (req, res, next) => {
  try {
    const tenantId = requireTenantId(req);
    const membershipRenewalService = require('../services/membershipRenewalService');
    const idempotencyKey =
      req.headers['idempotency-key'] ||
      req.body.idempotencyKey ||
      `renew:${req.body.clientProfileId || req.body.userId || req.body.membershipId}:${Date.now()}`;
    const result = await membershipRenewalService.executeMembershipRenewal({
      tenantId,
      actorUser: req.user,
      idempotencyKey,
      payload: req.body,
    });
    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(tenantId);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

const extendClientMembership = async (req, res, next) => {
  try {
    const tenantId = requireTenantId(req);
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid membership ID.' });
    }

    const days = Number(req.body.additionalDays);
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      return res.status(400).json({ success: false, message: 'additionalDays must be an integer between 1 and 3650.' });
    }

    const membership = await Membership.findOne({ _id: id, tenantId });
    if (!membership) {
      return res.status(404).json({ success: false, message: 'Membership record not found.' });
    }
    enforceAdminBranchAccess(req.user, membership.branchId);

    if (membership.status === 'CANCELLED' || membership.reversal?.isReversed) {
      return res.status(400).json({ success: false, message: 'Cannot extend a cancelled membership.' });
    }

    const branch = await Branch.findById(membership.branchId).select('timezone').lean();
    const branchTz = resolveTimezone(branch);
    const now = new Date();
    const validity = evaluateMembershipValidity(membership, { timezone: branchTz, now });

    const previousExpiryDate = membership.expiryDate;
    const newExpDateStr = validity.isValidToday && validity.expiryDateStr
      ? addDaysToDateStr(validity.expiryDateStr, days)
      : addDaysToDateStr(validity.todayDateStr, days - 1);
    const newExpiryDate = endOfDayInTz(newExpDateStr, branchTz);

    membership.expiryDate = newExpiryDate;
    membership.durationDays = Number(membership.durationDays || 0) + days;
    if (membership.status === 'EXPIRED') {
      membership.status = 'ACTIVE';
    }

    const charge = Math.max(0, Number(req.body.additionalCharge) || 0);
    const isComplimentary = req.body.isComplimentary !== undefined ? Boolean(req.body.isComplimentary) : charge === 0;
    const reason = String(req.body.reason || '').trim();

    let generatedInvoice = null;
    let generatedPayment = null;
    // Never create fake payments or invoices for complimentary extensions
    if (!isComplimentary && charge > 0) {
      const normalizedMethod = String(req.body.paymentMethod || membership.paymentMethod || 'UPI').toUpperCase().trim();
      const paidNow =
        req.body.paidAmount !== undefined ? Math.min(charge, Math.max(0, Number(req.body.paidAmount) || 0)) : charge;

      const finRes = await financeService.createInvoiceAndOptionalPayment({
        clientId: membership.userId || null,
        clientProfileId: membership.clientProfileId || null,
        branchId: membership.branchId,
        membershipId: membership._id,
        category: 'MEMBERSHIP_RENEWAL',
        description: `Membership Extension (+${days} days): ${membership.planName}${reason ? ` (${reason})` : ''}`,
        subtotal: charge,
        totalAmount: charge,
        paidAmount: paidNow,
        paymentMethod: normalizedMethod,
        invoiceDate: now,
        createdBy: req.user ? req.user._id : null,
      });
      generatedInvoice = finRes.invoice || null;
      generatedPayment = finRes.payment || null;

      if (!membership.feeNotRecorded && membership.feeStatus !== 'NOT_RECORDED') {
        const nextFinal = (Number(membership.finalAmount ?? membership.amount) || 0) + charge;
        const nextPaid = (Number(membership.paidAmount) || 0) + paidNow;
        membership.finalAmount = nextFinal;
        membership.amount = nextFinal;
        membership.paidAmount = nextPaid;
        membership.outstandingAmount = Math.max(0, nextFinal - nextPaid);
        membership.isFree = false;
        membership.feeStatus = 'RECORDED';
        membership.paymentStatus =
          membership.outstandingAmount <= 0 ? 'PAID' : nextPaid > 0 ? 'PARTIAL' : 'UNPAID';
      }
    }

    membership.extensionHistory.push({
      previousExpiryDate,
      newExpiryDate,
      daysAdded: days,
      reason,
      isComplimentary,
      additionalCharge: isComplimentary ? 0 : charge,
      extendedBy: req.user ? req.user._id : null,
      extendedAt: now,
    });

    await membership.save();

    const synced = await syncClientProfileMembership({
      userId: membership.userId,
      clientProfileId: membership.clientProfileId,
    });
    const bioClientId = synced?.profile?._id || membership.clientProfileId || membership.userId;
    if (bioClientId) {
      await syncMemberBiometricAccessOnMembershipChange({
        tenantId,
        clientId: bioClientId,
        branchId: membership.branchId,
        reason: 'MEMBERSHIP_EXTENDED',
        triggeredBy: req.user?._id || null,
      }).catch(() => {});
    }

    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId,
      actor: req.user,
      branchId: membership.branchId,
      module: 'MEMBERSHIP_EXTENSIONS',
      action: isComplimentary ? 'MEMBERSHIP_COMPLIMENTARY_EXTENSION' : 'MEMBERSHIP_EXTENDED',
      targetEntity: 'Membership',
      targetId: String(membership._id),
      entityName: membership.planName || '',
      changedFields: ['expiryDate', 'durationDays'],
      previousState: { expiryDate: previousExpiryDate },
      newState: {
        expiryDate: newExpiryDate,
        daysAdded: days,
        isComplimentary,
        additionalCharge: isComplimentary ? 0 : charge,
      },
      reason: reason || `Membership extended by ${days} day(s)`,
      severity: 'SENSITIVE',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(200).json({
      success: true,
      message: `Membership extended by ${days} day(s).`,
      membership,
      ...(generatedInvoice ? { invoice: generatedInvoice } : {}),
      ...(generatedPayment ? { payment: generatedPayment } : {}),
    });
  } catch (err) {
    next(err);
  }
};

const freezeClientMembership = async (req, res, next) => {
  try {
    const tenantId = requireTenantId(req);
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid membership ID.' });
    }

    const membership = await Membership.findOne({ _id: id, tenantId });
    if (!membership) {
      return res.status(404).json({ success: false, message: 'Membership record not found.' });
    }
    enforceAdminBranchAccess(req.user, membership.branchId);

    if (membership.status === 'CANCELLED' || membership.reversal?.isReversed) {
      return res.status(400).json({ success: false, message: 'Cannot freeze a cancelled membership.' });
    }
    if (membership.status === 'FROZEN' || membership.status === 'PAUSED') {
      return res.status(400).json({ success: false, message: 'Membership is already frozen.' });
    }

    const now = new Date();
    const reason = String(req.body.reason || '').trim();

    membership.status = 'FROZEN';
    membership.freezeHistory.push({
      action: 'FREEZE',
      frozenAt: now,
      resumedAt: null,
      reason,
      daysFrozen: 0,
      performedBy: req.user ? req.user._id : null,
    });

    await membership.save();

    const synced = await syncClientProfileMembership({
      userId: membership.userId,
      clientProfileId: membership.clientProfileId,
    });
    const bioClientId = synced?.profile?._id || membership.clientProfileId || membership.userId;
    if (bioClientId) {
      await syncMemberBiometricAccessOnMembershipChange({
        tenantId,
        clientId: bioClientId,
        branchId: membership.branchId,
        reason: 'MEMBERSHIP_FROZEN',
        triggeredBy: req.user?._id || null,
      }).catch(() => {});
    }

    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId,
      actor: req.user,
      branchId: membership.branchId,
      module: 'MEMBERSHIPS',
      action: 'MEMBERSHIP_FROZEN',
      targetEntity: 'Membership',
      targetId: String(membership._id),
      entityName: membership.planName || '',
      changedFields: ['status'],
      newState: { status: 'FROZEN', reason },
      reason: reason || 'Membership frozen',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'Membership frozen successfully.',
      membership,
    });
  } catch (err) {
    next(err);
  }
};

const resumeClientMembership = async (req, res, next) => {
  try {
    const tenantId = requireTenantId(req);
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid membership ID.' });
    }

    const membership = await Membership.findOne({ _id: id, tenantId });
    if (!membership) {
      return res.status(404).json({ success: false, message: 'Membership record not found.' });
    }
    enforceAdminBranchAccess(req.user, membership.branchId);

    if (membership.status !== 'FROZEN' && membership.status !== 'PAUSED') {
      return res.status(400).json({ success: false, message: 'Only a frozen or paused membership can be resumed.' });
    }

    // Check activeMembers quota if member does not already hold another active non-expired slot
    const existingOtherActive = await Membership.exists({
      tenantId,
      _id: { $ne: membership._id },
      status: 'ACTIVE',
      expiryDate: { $gt: new Date() },
      'reversal.isReversed': { $ne: true },
      ...(membership.clientProfileId
        ? { clientProfileId: membership.clientProfileId }
        : { userId: membership.userId }),
    });
    let reservedResumeSlot = false;
    if (!existingOtherActive) {
      const resumeRes = await assertWithinPlanLimit(tenantId, 'activeMembers', { increment: true });
      reservedResumeSlot = resumeRes?.reservationId || true;
    }

    const branch = await Branch.findById(membership.branchId).select('timezone').lean();
    const branchTz = resolveTimezone(branch);
    const now = new Date();
    const reason = String(req.body.reason || '').trim();
    const extendByFrozenDays = req.body.extendByFrozenDays !== false;

    const lastFreeze = [...(membership.freezeHistory || [])]
      .reverse()
      .find((entry) => entry.action === 'FREEZE' && !entry.resumedAt);

    let daysFrozen = 0;
    if (lastFreeze?.frozenAt) {
      const frozenStr = getDatePartsInTz(lastFreeze.frozenAt, branchTz).dateStr;
      const todayStr = getDatePartsInTz(now, branchTz).dateStr;
      daysFrozen = Math.max(0, daysBetweenDateStrs(frozenStr, todayStr));
      lastFreeze.resumedAt = now;
      lastFreeze.daysFrozen = daysFrozen;
    }

    if (extendByFrozenDays && daysFrozen > 0 && membership.expiryDate) {
      const expStr = getDatePartsInTz(membership.expiryDate, branchTz).dateStr;
      const extendedStr = addDaysToDateStr(expStr, daysFrozen);
      membership.expiryDate = endOfDayInTz(extendedStr, branchTz);
      membership.durationDays = Number(membership.durationDays || 0) + daysFrozen;
    }

    membership.status = 'ACTIVE';
    membership.freezeHistory.push({
      action: 'RESUME',
      frozenAt: lastFreeze?.frozenAt || null,
      resumedAt: now,
      reason,
      daysFrozen,
      extendedExpiryDate: membership.expiryDate,
      performedBy: req.user ? req.user._id : null,
    });

    try {
      await membership.save();
      if (typeof reservedResumeSlot === 'string') {
        const { commitReservation } = require('../services/saasUsageEntitlementService');
        await commitReservation(reservedResumeSlot, tenantId, 'resumeMembership');
      }
    } catch (saveErr) {
      if (reservedResumeSlot) {
        await releaseReservedSlot(
          tenantId,
          'activeMembers',
          1,
          typeof reservedResumeSlot === 'string' ? { reservationId: reservedResumeSlot } : {}
        ).catch(() => {});
      }
      throw saveErr;
    }

    const synced = await syncClientProfileMembership({
      userId: membership.userId,
      clientProfileId: membership.clientProfileId,
    });
    const bioClientId = synced?.profile?._id || membership.clientProfileId || membership.userId;
    if (bioClientId) {
      await syncMemberBiometricAccessOnMembershipChange({
        tenantId,
        clientId: bioClientId,
        branchId: membership.branchId,
        reason: 'MEMBERSHIP_RESUMED',
        triggeredBy: req.user?._id || null,
      }).catch(() => {});
    }

    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId,
      actor: req.user,
      branchId: membership.branchId,
      module: 'MEMBERSHIPS',
      action: 'MEMBERSHIP_UNFROZEN',
      targetEntity: 'Membership',
      targetId: String(membership._id),
      entityName: membership.planName || '',
      changedFields: ['status', 'expiryDate'],
      newState: { status: 'ACTIVE', daysFrozen, expiryDate: membership.expiryDate },
      reason: reason || 'Membership resumed',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'Membership resumed successfully.',
      daysFrozen,
      membership,
    });
  } catch (err) {
    next(err);
  }
};

const recordMembershipPayment = async (req, res, next) => {
  try {
    const tenantId = requireTenantId(req);
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid membership ID.' });
    }

    const payAmount = Number(req.body.amount);
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Payment amount must be greater than zero.' });
    }

    const membership = await Membership.findOne({ _id: id, tenantId });
    if (!membership) {
      return res.status(404).json({ success: false, message: 'Membership record not found.' });
    }
    enforceAdminBranchAccess(req.user, membership.branchId);

    const paymentMethod = String(req.body.paymentMethod || membership.paymentMethod || 'UPI').toUpperCase().trim();
    const paymentDate = req.body.paymentDate ? new Date(req.body.paymentDate) : new Date();
    const referenceNumber = String(req.body.referenceNumber || '').trim();
    const notes = String(req.body.notes || '').trim();

    let payment = null;
    let invoice = null;

    if (membership.invoiceId) {
      const recRes = await financeService.recordPaymentOnInvoice(membership.invoiceId, {
        amount: payAmount,
        paymentMethod,
        paymentDate,
        referenceNumber,
        notes,
        createdBy: req.user ? req.user._id : null,
      });
      payment = recRes.payment || null;
      invoice = recRes.invoice || null;
    } else {
      const agreed = Number(membership.finalAmount ?? membership.amount) || payAmount;
      const finRes = await financeService.createInvoiceAndOptionalPayment({
        clientId: membership.userId || null,
        clientProfileId: membership.clientProfileId || null,
        branchId: membership.branchId,
        membershipId: membership._id,
        category: 'MEMBERSHIP_PURCHASE',
        description: `Membership Payment: ${membership.planName}`,
        subtotal: agreed,
        totalAmount: agreed,
        paidAmount: Math.min(agreed, payAmount),
        paymentMethod,
        invoiceDate: paymentDate,
        createdBy: req.user ? req.user._id : null,
      });
      invoice = finRes.invoice || null;
      payment = finRes.payment || null;
      if (invoice) {
        membership.invoiceId = invoice._id;
        membership.invoiceNumber = invoice.invoiceNumber || '';
      }
      if (payment) {
        membership.paymentId = payment._id;
      }
    }

    const allPayments = await Payment.find({ tenantId, membershipId: membership._id }).lean();
    const financials = resolveMembershipFinancials(membership.toObject(), allPayments);

    membership.paidAmount = financials.amountPaid;
    if (financials.outstandingAmount !== null) {
      membership.outstandingAmount = financials.outstandingAmount;
    }
    if (financials.paymentStatus !== 'NOT_RECORDED') {
      membership.paymentStatus = financials.paymentStatus;
    }
    if (membership.status === 'PENDING_PAYMENT' && (financials.outstandingAmount === 0 || financials.paymentStatus === 'PAID')) {
      membership.status = 'ACTIVE';
    }

    await membership.save();

    const synced = await syncClientProfileMembership({
      userId: membership.userId,
      clientProfileId: membership.clientProfileId,
    });
    const bioClientId = synced?.profile?._id || membership.clientProfileId || membership.userId;
    if (bioClientId) {
      await syncMemberBiometricAccessOnMembershipChange({
        tenantId,
        clientId: bioClientId,
        branchId: membership.branchId,
        reason: 'MEMBERSHIP_PAYMENT_RECORDED',
        triggeredBy: req.user?._id || null,
      }).catch(() => {});
    }

    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId,
      actor: req.user,
      branchId: membership.branchId,
      module: 'FINANCE',
      action: 'PAYMENT_COLLECTED',
      targetEntity: 'Membership',
      targetId: String(membership._id),
      entityName: membership.planName || '',
      newState: {
        amount: payAmount,
        paymentMethod,
        referenceNumber,
        paymentStatus: membership.paymentStatus,
        outstandingAmount: membership.outstandingAmount,
      },
      reason: notes || 'Membership payment recorded',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'Membership payment recorded successfully.',
      membership,
      financials,
      payment,
      invoice,
    });
  } catch (err) {
    next(err);
  }
};

const sendMembershipReminder = async (req, res, next) => {
  try {
    const tenantId = requireTenantId(req);
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid membership ID.' });
    }

    const membership = await Membership.findOne({ _id: id, tenantId });
    if (!membership) {
      return res.status(404).json({ success: false, message: 'Membership record not found.' });
    }
    enforceAdminBranchAccess(req.user, membership.branchId);

    const [client, branch] = await Promise.all([
      membership.clientProfileId
        ? ClientProfile.findOne({ _id: membership.clientProfileId, tenantId }).lean()
        : ClientProfile.findOne({ userId: membership.userId, tenantId }).lean(),
      Branch.findById(membership.branchId).lean(),
    ]);

    const now = new Date();
    membership.lastReminderSentAt = now;
    await membership.save();

    if (client) {
      setImmediate(() => {
        const communicationService = require('../services/communicationService');
        communicationService.triggerMembershipStatusChange({
          client,
          membership,
          branch,
          status: 'EXPIRING_SOON',
          actionRef: `manual-reminder:${membership._id}:${now.getTime()}`,
        });
      });
    }

    res.status(200).json({
      success: true,
      message: 'Renewal reminder queued successfully.',
      lastReminderSentAt: now,
    });
  } catch (err) {
    next(err);
  }
};

const updateClientMembershipStatus = async (req, res, next) => {
  try {
    const tenantId = requireTenantId(req);
    const { id } = req.params;
    const { action, extensionMonths, newExpiryDate } = req.body;

    const membership = await Membership.findOne({ _id: id, tenantId });
    if (!membership) return res.status(404).json({ success: false, message: 'Membership record not found' });
    enforceAdminBranchAccess(req.user, membership.branchId);

    if (action === 'RENEW') {
      const currentExpiry = new Date(membership.expiryDate);
      const baseDate = currentExpiry > new Date() ? currentExpiry : new Date();
      const addMonths = extensionMonths ? Number(extensionMonths) : membership.durationMonths || 1;
      baseDate.setMonth(baseDate.getMonth() + addMonths);

      membership.expiryDate = baseDate;
      membership.status = 'ACTIVE';
      membership.renewalRequested = false;

      const renewAmount =
        req.body.amount !== undefined
          ? Number(req.body.amount)
          : Number(membership.finalAmount || membership.amount || 0);
      if (renewAmount > 0 && req.body.createInvoice !== false) {
        const renewPaid =
          req.body.paymentStatus === 'PENDING'
            ? 0
            : req.body.paidAmount !== undefined
            ? Number(req.body.paidAmount)
            : renewAmount;
        await financeService.createInvoiceAndOptionalPayment({
          clientId: membership.userId,
          clientProfileId: membership.clientProfileId || null,
          branchId: membership.branchId,
          membershipId: membership._id,
          category: 'MEMBERSHIP_RENEWAL',
          description: `Membership Renewal: ${membership.planName}`,
          subtotal: renewAmount,
          totalAmount: renewAmount,
          paidAmount: Math.min(renewAmount, Math.max(0, renewPaid)),
          paymentMethod: req.body.paymentMethod || membership.paymentMethod || 'CASH',
          invoiceDate: new Date(),
          createdBy: req.user ? req.user._id : null,
        });
      }
    } else if (action === 'EXTEND') {
      const prevExpiry = membership.expiryDate;
      if (newExpiryDate) {
        membership.expiryDate = new Date(newExpiryDate);
      } else if (extensionMonths) {
        const d = new Date(membership.expiryDate);
        d.setMonth(d.getMonth() + Number(extensionMonths));
        membership.expiryDate = d;
      }
      membership.status = 'ACTIVE';
      membership.extensionHistory.push({
        previousExpiryDate: prevExpiry,
        newExpiryDate: membership.expiryDate,
        daysAdded: prevExpiry && membership.expiryDate
          ? Math.max(0, Math.round((new Date(membership.expiryDate) - new Date(prevExpiry)) / (24 * 60 * 60 * 1000)))
          : 0,
        reason: String(req.body.reason || '').trim(),
        isComplimentary: true,
        extendedBy: req.user ? req.user._id : null,
        extendedAt: new Date(),
      });
    } else if (action === 'PAUSE' || action === 'FREEZE') {
      membership.status = action === 'FREEZE' ? 'FROZEN' : 'PAUSED';
      membership.freezeHistory.push({
        action: 'FREEZE',
        frozenAt: new Date(),
        reason: String(req.body.reason || '').trim(),
        performedBy: req.user ? req.user._id : null,
      });
    } else if (action === 'RESUME') {
      membership.status = 'ACTIVE';
      membership.freezeHistory.push({
        action: 'RESUME',
        resumedAt: new Date(),
        reason: String(req.body.reason || '').trim(),
        performedBy: req.user ? req.user._id : null,
      });
    } else if (action === 'CANCEL') {
      membership.status = 'CANCELLED';
    }

    await membership.save();
    const synced = await syncClientProfileMembership({
      userId: membership.userId,
      clientProfileId: membership.clientProfileId,
    });
    const bioClientId = synced?.profile?._id || membership.clientProfileId || membership.userId;
    if (bioClientId) {
      await syncMemberBiometricAccessOnMembershipChange({
        tenantId,
        clientId: bioClientId,
        branchId: membership.branchId,
        reason: `MEMBERSHIP_${String(action || 'UPDATED').toUpperCase()}`,
        triggeredBy: req.user?._id || null,
      }).catch(() => {});
    }
    setImmediate(async () => {
      const communicationService = require('../services/communicationService');
      const client = membership.clientProfileId
        ? await ClientProfile.findById(membership.clientProfileId).lean()
        : await ClientProfile.findOne({ userId: membership.userId }).lean();
      if (client) {
        const mappedStatus = action === 'EXTEND' && req.body.giftDays ? 'GIFT_DAYS' : action === 'EXTEND' ? 'UPDATED' : membership.status;
        communicationService.triggerMembershipStatusChange({ client, membership, status: mappedStatus });
      }
    });

    res.status(200).json({ success: true, message: `Membership action ${action} completed successfully`, membership });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 6. ATTENDANCE MANAGEMENT
// ==========================================

const getAttendanceOverview = async (req, res, next) => {
  try {
    const adminBranch = req.user?.branchId?._id || req.user?.branchId || null;
    const requestedBranchId = req.query.branchId;
    if (
      adminBranch &&
      requestedBranchId &&
      requestedBranchId !== 'ALL' &&
      requestedBranchId !== 'all' &&
      String(requestedBranchId) !== String(adminBranch)
    ) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: cannot view attendance for another branch.',
      });
    }

    const effectiveBranchId = adminBranch ? String(adminBranch) : requestedBranchId;
    const tenantId = requireTenantId(req);
    const attendanceManagementService = require('../services/attendanceManagementService');
    const data = await attendanceManagementService.getAttendanceOverviewData({
      tenantId,
      effectiveBranchId,
      queryParams: req.query,
    });

    res.status(200).json({
      success: true,
      ...data,
    });
  } catch (err) {
    next(err);
  }
};

const getAttendanceSessions = async (req, res, next) => {
  try {
    const adminBranch = req.user?.branchId?._id || req.user?.branchId || null;
    const requestedBranchId = req.query.branchId;
    if (
      adminBranch &&
      requestedBranchId &&
      requestedBranchId !== 'ALL' &&
      requestedBranchId !== 'all' &&
      String(requestedBranchId) !== String(adminBranch)
    ) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: cannot view attendance sessions for another branch.',
      });
    }

    const effectiveBranchId = adminBranch ? String(adminBranch) : requestedBranchId;
    const tenantId = requireTenantId(req);
    const attendanceManagementService = require('../services/attendanceManagementService');
    const data = await attendanceManagementService.getAttendanceSessionsData({
      tenantId,
      effectiveBranchId,
      queryParams: req.query,
    });

    res.status(200).json({
      success: true,
      ...data,
    });
  } catch (err) {
    next(err);
  }
};

const exportAttendanceCsv = async (req, res, next) => {
  try {
    const adminBranch = req.user?.branchId?._id || req.user?.branchId || null;
    const requestedBranchId = req.query.branchId;
    if (
      adminBranch &&
      requestedBranchId &&
      requestedBranchId !== 'ALL' &&
      requestedBranchId !== 'all' &&
      String(requestedBranchId) !== String(adminBranch)
    ) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: cannot export attendance for another branch.',
      });
    }

    const effectiveBranchId = adminBranch ? String(adminBranch) : requestedBranchId;
    const tenantId = requireTenantId(req);
    const attendanceManagementService = require('../services/attendanceManagementService');
    const { csv, filename } = await attendanceManagementService.exportAttendanceCsvData({
      tenantId,
      effectiveBranchId,
      queryParams: req.query,
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
};

const reconcileUnmappedAttendance = async (req, res, next) => {
  try {
    const tenantId = requireTenantId(req);
    const adminBranchId = req.user?.branchId?._id || req.user?.branchId || null;
    const { targetType, targetId } = req.body;
    const attendanceManagementService = require('../services/attendanceManagementService');
    const result = await attendanceManagementService.reconcileUnmappedAttendance({
      attendanceId: req.params.id,
      targetType,
      targetId,
      adminUser: req.user,
      tenantId,
      adminBranchId,
    });

    res.status(200).json({
      success: true,
      message: `Mapped ${result.updatedCount} unmapped attendance event(s) successfully.`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const getAttendanceEvents = async (req, res, next) => {
  try {
    const adminBranch = req.user?.branchId?._id || req.user?.branchId || null;
    const requestedBranchId = req.query.branchId;
    if (
      adminBranch &&
      requestedBranchId &&
      requestedBranchId !== 'ALL' &&
      requestedBranchId !== 'all' &&
      String(requestedBranchId) !== String(adminBranch)
    ) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: cannot view attendance events for another branch.',
      });
    }

    const effectiveBranchId = adminBranch ? String(adminBranch) : requestedBranchId;
    const { date, memberId, eventType } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));

    const query = { ...getTenantFilter(req) };
    if (effectiveBranchId && effectiveBranchId !== 'ALL' && mongoose.Types.ObjectId.isValid(effectiveBranchId)) {
      query.branchId = effectiveBranchId;
    }
    if (memberId) {
      if (!mongoose.Types.ObjectId.isValid(memberId)) {
        return res.status(400).json({ success: false, message: 'Invalid memberId parameter.' });
      }
      query.$or = [{ clientProfileId: memberId }, { userId: memberId }, { employeeId: memberId }];
    }
    if (eventType) {
      const upper = String(eventType).toUpperCase();
      if (!['CHECK_IN', 'CHECK_OUT'].includes(upper)) {
        return res.status(400).json({ success: false, message: 'Invalid eventType filter.' });
      }
      query.eventType = upper;
    }
    if (date) {
      const targetDateStr = financeService.getKolkataParts(new Date(date)).dateStr;
      const { start: startOfDay, end: endOfDay } = financeService.getKolkataDayRange(targetDateStr);
      query.date = { $gte: startOfDay, $lte: endOfDay };
    }

    const [docs, total] = await Promise.all([
      Attendance.find(query)
        .sort({ checkInTime: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select('userId clientProfileId employeeId subjectType branchId deviceId devicePurpose deviceSerialNumber eventType eventTime checkInTime attendanceStatus accessDecision source')
        .populate('userId', 'name')
        .populate('clientProfileId', 'clientId name')
        .populate('employeeId', 'employeeId fullName')
        .populate('deviceId', 'deviceName serialNumber devicePurpose')
        .populate('branchId', 'name city')
        .lean(),
      Attendance.countDocuments(query),
    ]);

    const events = docs.map((d) => ({
      eventId: String(d._id),
      memberId: String(d.clientProfileId?._id || d.employeeId?._id || d.userId?._id || ''),
      memberName:
        d.clientProfileId?.name ||
        d.employeeId?.fullName ||
        d.userId?.name ||
        'Unmapped User',
      memberCode: d.clientProfileId?.clientId || d.employeeId?.employeeId || '',
      subjectType: d.subjectType || 'CLIENT',
      branchId: String(d.branchId?._id || d.branchId || ''),
      branchName: d.branchId?.city || d.branchId?.name || '',
      deviceId: d.deviceId?._id ? String(d.deviceId._id) : null,
      deviceName: d.deviceId?.deviceName || (d.source === 'BIOMETRIC_ADMS' ? 'Biometric Device' : 'Manual'),
      devicePurpose: d.devicePurpose || d.deviceId?.devicePurpose || 'N/A',
      eventType: d.eventType || 'CHECK_IN',
      eventTime: d.eventTime || d.checkInTime,
      attendanceStatus: d.attendanceStatus,
      accessDecision: d.accessDecision,
    }));

    res.status(200).json({
      success: true,
      page,
      limit,
      total,
      events,
    });
  } catch (err) {
    next(err);
  }
};

const recordAttendance = async (req, res, next) => {
  try {
    const {
      userId,
      clientProfileId,
      employeeId,
      trainerProfileId,
      branchId,
      date,
      checkInTime,
      eventType = 'CHECK_IN',
      method = 'MANUAL',
      notes = '',
      clientRequestId,
    } = req.body;

    if (!userId && !clientProfileId && !employeeId && !trainerProfileId) {
      return res.status(400).json({ success: false, message: 'Member, Trainer, or Employee ID is required' });
    }

    const tenantId = requireTenantId(req);
    const tenantFilter = { tenantId };

    // Idempotency guard against double-clicks or API retries
    if (clientRequestId && typeof clientRequestId === 'string') {
      const existing = await Attendance.findOne({ tenantId, clientRequestId: clientRequestId.trim() });
      if (existing) {
        return res.status(200).json({
          success: true,
          deduplicated: true,
          message: 'Attendance already recorded for this submission.',
          record: existing,
        });
      }
    }

    const Employee = require('../models/Employee');
    const Tenant = require('../models/Tenant');
    const [employee, trainer, tenantDoc] = await Promise.all([
      employeeId ? Employee.findOne({ _id: employeeId, ...tenantFilter }) : null,
      trainerProfileId ? TrainerProfile.findOne({ _id: trainerProfileId, ...tenantFilter }).populate('userId', 'name phone email') : null,
      Tenant.findById(tenantId).select('timezone').lean(),
    ]);
    const tz = resolveTimezone(tenantDoc?.timezone);

    let user = !employee && !trainer && userId ? await User.findOne({ _id: userId, ...tenantFilter }) : null;
    let profile = !employee && !trainer
      ? (clientProfileId
          ? await ClientProfile.findOne({ _id: clientProfileId, ...tenantFilter })
          : (!user && userId ? await ClientProfile.findOne({ _id: userId, ...tenantFilter }) : await ClientProfile.findOne({ userId, ...tenantFilter })))
      : null;

    if (!employee && !trainer && !user && !profile) {
      return res.status(404).json({ success: false, message: 'Member, trainer, or employee not found' });
    }

    if (!user && profile?.userId) {
      user = await User.findOne({ _id: profile.userId, ...tenantFilter });
    } else if (!user && trainer?.userId) {
      user = trainer.userId;
    }

    const subjectName = employee?.fullName || trainer?.userId?.name || user?.name || profile?.name || 'Member';
    const targetBranchId = branchId || employee?.branchId || trainer?.branchId || user?.branchId || profile?.branchId;
    if (targetBranchId) {
      await assertBranchBelongsToTenant(targetBranchId, req);
    }

    const eventTs = checkInTime ? new Date(checkInTime) : new Date();
    if (Number.isNaN(eventTs.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid checkInTime value.' });
    }
    const attDate = date ? new Date(date) : eventTs;
    if (Number.isNaN(attDate.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid date value.' });
    }
    const { dateStr } = getDatePartsInTz(attDate, tz);
    const startOfDay = startOfDayInTz(dateStr, tz);

    const subjectType = employee ? 'EMPLOYEE' : trainer ? 'TRAINER' : 'CLIENT';

    // Multiple legitimate punches per day are allowed (no 1-check-in-per-day restriction).
    const record = await Attendance.create({
      tenantId,
      userId: user?._id || null,
      clientProfileId: profile?._id || null,
      employeeId: employee?._id || null,
      trainerProfileId: trainer?._id || null,
      subjectType,
      branchId: targetBranchId,
      date: startOfDay,
      checkInTime: eventTs,
      eventTime: eventTs,
      eventType: ['CHECK_IN', 'CHECK_OUT', 'UNKNOWN'].includes(eventType) ? eventType : 'CHECK_IN',
      method: ['STAFF_CHECKIN', 'QR_SCAN', 'MANUAL', 'BIOMETRIC'].includes(method) ? method : 'MANUAL',
      source: 'ADMIN_MANUAL',
      verificationMethod: 'MANUAL',
      notes: String(notes || '').trim(),
      recordedBy: req.user?._id || null,
      ...(clientRequestId ? { clientRequestId: String(clientRequestId).trim() } : {}),
    });

    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateOnAttendance(tenantId);

    try {
      const { recordAuditEvent } = require('../services/employeeAuditService');
      await recordAuditEvent({
        req,
        action: 'ATTENDANCE_MANUAL_UPDATE',
        module: 'BIOMETRIC_ATTENDANCE',
        targetEntity: 'Attendance',
        targetId: record._id,
        branchId: record.branchId,
        targetName: subjectName,
        newValues: {
          subjectType: record.subjectType,
          eventType: record.eventType,
          checkInTime: record.checkInTime,
          method: record.method,
          source: record.source,
          notes: record.notes,
        },
        reason: record.notes || 'Manual attendance entry',
      });
    } catch (_) {
      // non-blocking audit write
    }

    if (profile) {
      setImmediate(() => {
        const communicationService = require('../services/communicationService');
        communicationService.triggerManualAttendance({ client: profile, attendance: record });
      });
    }

    const { emitAttendanceUpdated } = require('../services/socketService');
    emitAttendanceUpdated({
      attendanceId: String(record._id),
      branchId: String(record.branchId),
      subjectType: record.subjectType,
      employeeId: employee ? String(employee._id) : null,
      trainerProfileId: trainer ? String(trainer._id) : null,
      clientProfileId: profile ? String(profile._id) : null,
      subjectName,
      eventType: record.eventType,
      checkInTime: record.checkInTime,
      attendanceStatus: record.attendanceStatus,
      deviceName: 'Manual Entry',
    });

    res.status(201).json({
      success: true,
      message: `${eventType === 'CHECK_OUT' ? 'Check-out' : 'Check-in'} recorded for ${subjectName}`,
      record,
    });
  } catch (err) {
    next(err);
  }
};

const correctAttendanceRecord = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { checkInTime, checkOutTime, eventType, reason = '', action } = req.body;
    const tenantFilter = getTenantFilter(req);

    const record = await Attendance.findOne({ _id: id, ...tenantFilter });
    if (!record) return res.status(404).json({ success: false, message: 'Record not found' });
    if (record.branchId) {
      await assertBranchBelongsToTenant(record.branchId, req);
    }

    const dashboardCache = require('../utils/dashboardCache');

    if (action === 'DELETE') {
      const deletedSnapshot = {
        subjectType: record.subjectType,
        eventType: record.eventType,
        checkInTime: record.checkInTime,
        checkOutTime: record.checkOutTime,
        source: record.source,
        biometricUserId: record.biometricUserId,
      };
      await Attendance.deleteOne({ _id: id, ...tenantFilter });
      dashboardCache.invalidateOnAttendance(record.tenantId || tenantFilter.tenantId);

      try {
        const { recordAuditEvent } = require('../services/employeeAuditService');
        await recordAuditEvent({
          req,
          action: 'ATTENDANCE_DELETED',
          module: 'BIOMETRIC_ATTENDANCE',
          targetEntity: 'Attendance',
          targetId: record._id,
          branchId: record.branchId,
          previousValues: deletedSnapshot,
          reason: String(reason || '').trim() || 'Admin deleted attendance record',
        });
      } catch (_) {
        // non-blocking audit write
      }

      return res.status(200).json({ success: true, message: 'Attendance record deleted' });
    }

    // Preserve original raw event snapshot on first correction
    if (!record.originalEventSnapshot || !record.originalEventSnapshot.capturedAt) {
      record.originalEventSnapshot = {
        eventType: record.eventType || 'CHECK_IN',
        checkInTime: record.checkInTime || null,
        eventTime: record.eventTime || record.checkInTime || null,
        capturedAt: new Date(),
      };
    }

    const auditEntry = {
      correctedBy: req.user?._id || null,
      correctedAt: new Date(),
      reason: String(reason || '').trim() || 'Admin manual correction',
      previousEventType: record.eventType || 'CHECK_IN',
      newEventType: eventType && ['CHECK_IN', 'CHECK_OUT', 'UNKNOWN'].includes(eventType) ? eventType : (record.eventType || 'CHECK_IN'),
      previousCheckInTime: record.checkInTime || null,
      newCheckInTime: checkInTime ? new Date(checkInTime) : (record.checkInTime || null),
      previousCheckOutTime: record.checkOutTime || null,
      newCheckOutTime: checkOutTime ? new Date(checkOutTime) : (record.checkOutTime || null),
    };

    if (checkInTime) {
      const nextTs = new Date(checkInTime);
      if (Number.isNaN(nextTs.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid checkInTime value.' });
      }
      record.checkInTime = nextTs;
      record.eventTime = nextTs;
    }
    if (checkOutTime) {
      const nextOutTs = new Date(checkOutTime);
      if (Number.isNaN(nextOutTs.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid checkOutTime value.' });
      }
      record.checkOutTime = nextOutTs;
    }
    if (eventType && ['CHECK_IN', 'CHECK_OUT', 'UNKNOWN'].includes(eventType)) {
      record.eventType = eventType;
    }
    record.correctionHistory = record.correctionHistory || [];
    record.correctionHistory.push(auditEntry);
    await record.save();

    dashboardCache.invalidateOnAttendance(record.tenantId || tenantFilter.tenantId);

    try {
      const { recordAuditEvent } = require('../services/employeeAuditService');
      await recordAuditEvent({
        req,
        action: 'ATTENDANCE_MANUAL_UPDATE',
        module: 'BIOMETRIC_ATTENDANCE',
        targetEntity: 'Attendance',
        targetId: record._id,
        branchId: record.branchId,
        previousValues: {
          eventType: auditEntry.previousEventType,
          checkInTime: auditEntry.previousCheckInTime,
          checkOutTime: auditEntry.previousCheckOutTime,
        },
        newValues: {
          eventType: record.eventType,
          checkInTime: record.checkInTime,
          checkOutTime: record.checkOutTime,
        },
        reason: auditEntry.reason,
      });
    } catch (_) {
      // non-blocking audit write
    }

    res.status(200).json({ success: true, message: 'Attendance record updated with audit trail', record });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 7. WORKOUT MANAGEMENT
// ==========================================

const getExercises = async (req, res, next) => {
  try {
    const { search, category, muscleGroup } = req.query;
    const query = { isActive: true };

    if (category && category !== 'ALL') query.category = category;
    if (muscleGroup && muscleGroup !== 'ALL') query.muscleGroup = muscleGroup;
    if (search && search.trim()) {
      const escapedSearch = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.name = { $regex: escapedSearch, $options: 'i' };
    }

    let exercises = await Exercise.find(query).sort({ muscleGroup: 1, name: 1 });

    // Seed default exercise library if empty
    if (exercises.length === 0 && !search && !category && !muscleGroup) {
      const defaultLibrary = [
        { name: 'Barbell Flat Bench Press', category: 'STRENGTH', muscleGroup: 'Chest', equipment: 'Barbell', instructions: 'Retract scapulae, touch mid-chest, drive up with leg drive.', difficulty: 'INTERMEDIATE', defaultSets: 4, defaultReps: '6-8' },
        { name: 'Incline Dumbbell Press', category: 'HYPERTROPHY', muscleGroup: 'Chest', equipment: 'Dumbbell', instructions: '30-degree incline, deep stretch at bottom, smooth lockout.', difficulty: 'INTERMEDIATE', defaultSets: 3, defaultReps: '8-10' },
        { name: 'Conventional Barbell Deadlift', category: 'STRENGTH', muscleGroup: 'Back', equipment: 'Barbell', instructions: 'Brace core, pull slack from bar, drive floor away.', difficulty: 'ADVANCED', defaultSets: 3, defaultReps: '5' },
        { name: 'Barbell Bent-Over Row', category: 'STRENGTH', muscleGroup: 'Back', equipment: 'Barbell', instructions: 'Hinge at hips, pull barbell to lower ribcage, keep spine neutral.', difficulty: 'INTERMEDIATE', defaultSets: 4, defaultReps: '8-10' },
        { name: 'Barbell Back Squat', category: 'STRENGTH', muscleGroup: 'Legs (Quads/Hamstrings)', equipment: 'Barbell', instructions: 'Break at knees and hips together, hit parallel or below, drive upward.', difficulty: 'ADVANCED', defaultSets: 4, defaultReps: '5-8' },
        { name: 'Leg Press', category: 'HYPERTROPHY', muscleGroup: 'Legs (Quads/Hamstrings)', equipment: 'Machine', instructions: 'Feet shoulder-width on platform, control eccentric, avoid knee locking.', difficulty: 'BEGINNER', defaultSets: 3, defaultReps: '10-12' },
        { name: 'Standing Overhead Barbell Press', category: 'STRENGTH', muscleGroup: 'Shoulders', equipment: 'Barbell', instructions: 'Squeeze glutes, press vertically clearing chin, lock overhead.', difficulty: 'ADVANCED', defaultSets: 4, defaultReps: '6-8' },
        { name: 'Lateral Dumbbell Raises', category: 'HYPERTROPHY', muscleGroup: 'Shoulders', equipment: 'Dumbbell', instructions: 'Slight torso lean, raise through scapular plane to shoulder height.', difficulty: 'BEGINNER', defaultSets: 4, defaultReps: '12-15' },
        { name: 'Barbell Biceps Curl', category: 'HYPERTROPHY', muscleGroup: 'Biceps', equipment: 'Barbell', instructions: 'Keep elbows tucked, curl without swinging, control eccentric descent.', difficulty: 'BEGINNER', defaultSets: 3, defaultReps: '10-12' },
        { name: 'Triceps Cable Pushdowns', category: 'HYPERTROPHY', muscleGroup: 'Triceps', equipment: 'Cable', instructions: 'Lock upper arms at sides, extend forearms downwards, squeeze at bottom.', difficulty: 'BEGINNER', defaultSets: 3, defaultReps: '12' },
        { name: 'Hanging Leg Raises', category: 'CORE', muscleGroup: 'Core/Abs', equipment: 'Bodyweight', instructions: 'Hang from pull-up bar, raise legs to 90 degrees or chest without swinging.', difficulty: 'INTERMEDIATE', defaultSets: 3, defaultReps: '12-15' },
      ];
      exercises = await Exercise.insertMany(defaultLibrary);
    }

    res.status(200).json({ success: true, count: exercises.length, exercises });
  } catch (err) {
    next(err);
  }
};

const createExercise = async (req, res, next) => {
  try {
    const { name, category, muscleGroup, equipment, instructions, difficulty, defaultSets, defaultReps } = req.body;

    if (!name) return res.status(400).json({ success: false, message: 'Exercise name is required' });

    const escapedName = name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const existing = await Exercise.findOne({ name: { $regex: new RegExp(`^${escapedName}$`, 'i') } });
    if (existing) {
      return res.status(400).json({ success: false, message: 'An exercise with this name already exists' });
    }

    const ex = await Exercise.create({
      name: name.trim(),
      category: category || 'STRENGTH',
      muscleGroup: muscleGroup || 'Full Body',
      equipment: equipment || 'Barbell',
      instructions: instructions || '',
      difficulty: difficulty || 'INTERMEDIATE',
      defaultSets: Number(defaultSets) || 3,
      defaultReps: defaultReps || '8-12',
    });

    res.status(201).json({ success: true, message: 'Exercise added to library', exercise: ex });
  } catch (err) {
    next(err);
  }
};

const getWorkoutTemplates = async (req, res, next) => {
  try {
    const tenantFilter = getTenantFilter(req);
    const templates = await WorkoutPlan.find({ ...tenantFilter, isTemplate: true }).sort({ createdAt: -1 });
    const assignedPlans = await WorkoutPlan.find({ ...tenantFilter, isTemplate: { $ne: true } })
      .sort({ createdAt: -1 })
      .limit(30)
      .populate('assignedTo', 'name email phone')
      .populate('trainerId', 'name');

    res.status(200).json({ success: true, templates, assignedPlans });
  } catch (err) {
    next(err);
  }
};

const createWorkoutTemplate = async (req, res, next) => {
  try {
    const tenantId = requireTenantId(req);
    const { title, description, goal, schedule, exercises, isTemplate = true, mode = 'TRAINER_MANAGED', assignedTo, branchId } = req.body;

    if (!title) return res.status(400).json({ success: false, message: 'Workout title is required' });

    let validatedAssignedTo = null;
    if (assignedTo && mongoose.Types.ObjectId.isValid(assignedTo)) {
      const targetClient = await User.findOne({ _id: assignedTo, tenantId, role: 'CLIENT' }).select('_id').lean();
      if (!targetClient) {
        return res.status(404).json({ success: false, message: 'Assigned client not found in your organization.' });
      }
      validatedAssignedTo = targetClient._id;
    }

    let validatedBranchId = null;
    if (branchId && mongoose.Types.ObjectId.isValid(branchId)) {
      const branch = await assertBranchBelongsToTenant(branchId, req);
      validatedBranchId = branch._id;
    }

    const plan = await WorkoutPlan.create({
      tenantId,
      title: title.trim(),
      description: description || '',
      goal: goal || 'Muscle Building',
      schedule: schedule || [],
      exercises: exercises || [],
      isTemplate: Boolean(isTemplate),
      mode,
      assignedTo: validatedAssignedTo,
      branchId: validatedBranchId,
      isActive: true,
    });

    res.status(201).json({ success: true, message: 'Workout plan created successfully', plan });
  } catch (err) {
    next(err);
  }
};

const assignWorkoutToClient = async (req, res, next) => {
  try {
    const { clientId, templateId, customTitle, exercises, schedule, mode = 'TRAINER_MANAGED' } = req.body;

    if (!clientId) return res.status(400).json({ success: false, message: 'Target client is required' });

    const tenantFilter = getTenantFilter(req);
    const client = await User.findOne({ _id: clientId, ...tenantFilter, role: 'CLIENT' });
    if (!client) return res.status(404).json({ success: false, message: 'Client not found' });

    let planData = {
      title: customTitle || 'Prescribed Training Routine',
      description: 'Custom training routine prepared by Gym Management.',
      goal: 'Muscle Building',
      schedule: schedule || [],
      exercises: exercises || [],
      mode,
    };

    if (templateId) {
      const template = await WorkoutPlan.findOne({ _id: templateId, ...tenantFilter });
      if (template) {
        planData.title = customTitle || template.title;
        planData.description = template.description;
        planData.goal = template.goal;
        planData.schedule = template.schedule;
        planData.exercises = template.exercises;
      }
    }

    // Deactivate previous active plans for this client
    await WorkoutPlan.updateMany({ ...tenantFilter, assignedTo: clientId }, { isActive: false });

    const assignedPlan = await WorkoutPlan.create({
      ...planData,
      assignedTo: clientId,
      branchId: client.branchId,
      trainerId: req.user._id,
      isTemplate: false,
      isActive: true,
    });

    setImmediate(async () => {
      const communicationService = require('../services/communicationService');
      const cp = await ClientProfile.findOne({ userId: client._id }).lean();
      communicationService.triggerWorkoutAssigned({
        client: cp || { _id: client._id, name: client.name, phone: client.phone, email: client.email, branchId: client.branchId },
        workoutPlanName: assignedPlan.title || assignedPlan.name,
        trainerName: req.user?.name || 'Coach',
      });
    });

    res.status(201).json({ success: true, message: `Workout routine assigned to ${client.name}`, plan: assignedPlan });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 8. PAYMENTS & FINANCE
// ==========================================

const getFinancialOverview = async (req, res, next) => {
  try {
    const { branchId } = req.query;
    const tenantFilter = getTenantFilter(req);
    const rawBranchFilter = getBranchFilter(branchId);
    const aggTenantFilter = tenantFilter.tenantId
      ? { tenantId: new mongoose.Types.ObjectId(String(tenantFilter.tenantId)) }
      : tenantFilter;
    const aggScopeFilter = {
      ...aggTenantFilter,
      ...(rawBranchFilter.branchId ? { branchId: new mongoose.Types.ObjectId(String(rawBranchFilter.branchId)) } : {}),
    };

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);

    const [paymentStats, branches] = await Promise.all([
      Payment.aggregate([
        { $match: aggTenantFilter },
        { $project: { branchId: 1, status: 1, date: 1, amount: 1 } },
        {
          $facet: {
            todayCollections: [
              { $match: { ...aggScopeFilter, status: 'PAID', date: { $gte: startOfToday } } },
              { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
            ],
            thisMonthCollections: [
              { $match: { ...aggScopeFilter, status: 'PAID', date: { $gte: startOfMonth } } },
              { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
            ],
            lastMonthCollections: [
              { $match: { ...aggScopeFilter, status: 'PAID', date: { $gte: startOfLastMonth, $lte: endOfLastMonth } } },
              { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
            ],
            outstandingTotal: [
              { $match: { ...aggScopeFilter, status: 'PENDING' } },
              { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
            ],
            refundsTotal: [
              { $match: { ...aggScopeFilter, status: 'REFUNDED' } },
              { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
            ],
            branchRev: [
              { $match: { status: 'PAID', date: { $gte: startOfMonth } } },
              { $group: { _id: '$branchId', total: { $sum: { $ifNull: ['$amount', 0] } } } },
            ],
          },
        },
      ]),
      Branch.find(tenantFilter).select('name city').lean(),
    ]);

    const facets = paymentStats[0] || {};
    const revByBranch = new Map((facets.branchRev || []).map((r) => [String(r._id), r.total || 0]));
    const branchBreakdown = branches.map((b) => ({
      branchId: b._id,
      city: b.city,
      name: b.name,
      revenue: revByBranch.get(String(b._id)) || 0,
    }));

    res.status(200).json({
      success: true,
      summary: {
        todayCollections: facets.todayCollections?.[0]?.total || 0,
        thisMonthCollections: facets.thisMonthCollections?.[0]?.total || 0,
        lastMonthCollections: facets.lastMonthCollections?.[0]?.total || 0,
        outstandingTotal: facets.outstandingTotal?.[0]?.total || 0,
        refundsTotal: facets.refundsTotal?.[0]?.total || 0,
        branchBreakdown,
      },
    });
  } catch (err) {
    next(err);
  }
};

const getPayments = async (req, res, next) => {
  try {
    const { branchId, status, startDate, endDate } = req.query;
    const { page, limit, skip, sortBy, sortOrder, searchRegex } = parsePagination(req.query, {
      defaultLimit: 25,
      maxLimit: 100,
      allowedSortFields: ['date', 'amount', 'createdAt'],
      defaultSortBy: 'date',
      defaultSortOrder: 'desc',
    });

    const tenantFilter = getTenantFilter(req);
    const query = { ...tenantFilter };

    const branchFilter = {};
    if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)) {
      enforceAdminBranchAccess(req.user, branchId);
      await assertBranchBelongsToTenant(branchId, req);
      branchFilter.branchId = branchId;
    } else if (req.user?.branchId) {
      branchFilter.branchId = req.user.branchId;
    }
    Object.assign(query, branchFilter);

    if (status && status !== 'ALL') {
      query.status = status;
    }

    if (startDate || endDate) {
      query.date = {};
      if (startDate) query.date.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        query.date.$lte = end;
      }
    }

    if (searchRegex) {
      const matchingUsers = await User.find({ ...tenantFilter, name: searchRegex })
        .select('_id')
        .lean();
      const userIds = matchingUsers.map((u) => u._id);

      query.$or = [
        { transactionId: searchRegex },
        { description: searchRegex },
        { receiptNumber: searchRegex },
        ...(userIds.length > 0 ? [{ userId: { $in: userIds } }] : []),
      ];
    }

    const [total, payments] = await Promise.all([
      Payment.countDocuments(query),
      Payment.find(query)
        .sort({ [sortBy]: sortOrder, _id: sortOrder })
        .skip(skip)
        .limit(limit)
        .select('userId clientProfileId branchId invoiceId membershipId transactionId receiptNumber referenceNumber amount paymentMethod status description date createdAt')
        .populate('userId', 'name email phone')
        .populate('branchId', 'name city')
        .lean(),
    ]);

    const paginationMeta = buildPaginationMeta({ page, limit, total });

    res.status(200).json({
      success: true,
      ...paginationMeta,
      payments,
    });
  } catch (err) {
    next(err);
  }
};

const recordOfflinePayment = async (req, res, next) => {
  try {
    const { userId, branchId, amount, paymentMethod = 'CASH', description, date } = req.body;

    if (!userId || !amount || !description) {
      return res.status(400).json({ success: false, message: 'User ID, amount, and description are required' });
    }
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Payment amount must be a positive number.' });
    }

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ success: false, message: 'Client not found' });
    assertSameTenant(req, user.tenantId, 'Client');
    const resolvedBranchId = branchId || user.branchId;
    if (getTenantId(req)) {
      await assertBranchBelongsToTenant(resolvedBranchId, req);
    }

    const txId = `MM-TXN-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 1000)}`;

    const receiptNumber = await financeService.generateSequentialNumber({
      kind: 'RECEIPT',
      branchId: resolvedBranchId,
      date: date ? new Date(date) : new Date(),
    });

    const payment = await Payment.create({
      tenantId: getTenantId(req) || user.tenantId || null,
      userId,
      branchId: resolvedBranchId,
      transactionId: txId,
      receiptNumber,
      amount: Number(amount),
      description: description.trim(),
      paymentMethod,
      status: 'PAID',
      date: date ? new Date(date) : new Date(),
      createdBy: req.user ? req.user._id : null,
    });

    const { invoice } = await financeService.createInvoiceAndOptionalPayment({
      clientId: userId,
      branchId: branchId || user.branchId,
      category: req.body.category || 'OTHER_SERVICE',
      description: description.trim(),
      subtotal: Number(amount),
      totalAmount: Number(amount),
      paymentMethod,
      invoiceDate: payment.date,
      createdBy: req.user ? req.user._id : null,
      existingPayment: payment,
    });

    // Notify after both the payment and its source-of-truth invoice have been committed.
    setImmediate(() => notificationService.queuePaymentConfirmation({
      client: user, invoice, payment, triggeredBy: req.user?._id,
    }).catch((error) => console.error('WhatsApp offline-payment notification could not be queued:', error.message)));

    setImmediate(async () => {
      const communicationService = require('../services/communicationService');
      const cp = await ClientProfile.findOne({ userId: user._id }).lean();
      communicationService.triggerMembershipPayment({
        client: cp || { _id: user._id, name: user.name, phone: user.phone, email: user.email, branchId: user.branchId },
        payment,
        branch: { _id: payment.branchId },
      });
    });

    dashboardCache.invalidateAdminDashboards(payment.tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId: payment.tenantId,
      actor: req.user,
      branchId: payment.branchId,
      module: 'FINANCE',
      action: 'PAYMENT_COLLECTED',
      targetEntity: 'Payment',
      targetId: String(payment._id),
      entityDisplayId: payment.receiptNumber || payment.transactionId || '',
      entityName: user.name || '',
      newState: {
        amount: payment.amount,
        paymentMethod: payment.paymentMethod,
        status: payment.status,
        description: payment.description,
      },
      reason: payment.description || 'Offline payment recorded',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(201).json({
      success: true,
      message: 'Offline payment recorded successfully',
      payment,
      invoice,
    });
  } catch (err) {
    next(err);
  }
};

const updatePaymentStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['PAID', 'PENDING', 'FAILED', 'REFUNDED'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid payment status' });
    }

    const payment = await Payment.findById(id);
    if (!payment) return res.status(404).json({ success: false, message: 'Payment record not found' });
    assertSameTenant(req, payment.tenantId, 'Payment');

    if (payment.status === 'PENDING_APPROVAL') {
      return res.status(400).json({
        success: false,
        message: 'Legacy pending cash payments must be reconciled via the Pending Cash Reconciliation page.',
      });
    }

    const oldStatus = payment.status;
    payment.status = status;
    payment.updatedBy = req.user ? req.user._id : null;
    if (status === 'REFUNDED') {
      payment.refundedAmount = payment.amount;
      payment.refundedAt = new Date();
      payment.refundedBy = req.user ? req.user._id : null;
    } else if (status === 'PAID' && !payment.receiptNumber) {
      payment.receiptNumber = await financeService.generateSequentialNumber({
        kind: 'RECEIPT',
        branchId: payment.branchId,
        date: payment.date || new Date(),
      });
    }
    payment.auditLogs.push({
      action: 'STATUS_UPDATED',
      oldStatus,
      newStatus: status,
      oldAmount: payment.amount,
      newAmount: payment.amount,
      reason: req.body.reason || `Updated by Admin`,
      userId: req.user ? req.user._id : null,
      timestamp: new Date(),
    });
    await payment.save();

    if (payment.invoiceId) {
      await financeService.recalculateInvoiceFromPayments(
        payment.invoiceId,
        req.user ? req.user._id : null,
        `Payment ${payment.transactionId} status updated to ${status}`
      );
    }

    dashboardCache.invalidateAdminDashboards(payment.tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId: payment.tenantId,
      actor: req.user,
      branchId: payment.branchId,
      module: 'FINANCE',
      action: status === 'REFUNDED' ? 'PAYMENT_REFUNDED' : 'PAYMENT_ADJUSTED',
      targetEntity: 'Payment',
      targetId: String(payment._id),
      entityDisplayId: payment.receiptNumber || payment.transactionId || '',
      changedFields: ['status'],
      previousState: { status: oldStatus, amount: payment.amount },
      newState: { status: payment.status, amount: payment.amount },
      reason: req.body.reason || `Payment status updated to ${status}`,
      severity: 'SENSITIVE',
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(200).json({ success: true, message: `Payment status updated to ${status}`, payment });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 9. REPORTS & ANALYTICS
// ==========================================

const getReportsData = async (req, res, next) => {
  try {
    const { reportType, branchId, startDate, endDate } = req.query;
    const tenantFilter = getTenantFilter(req);
    const aggTenantFilter = tenantFilter.tenantId
      ? { tenantId: new mongoose.Types.ObjectId(String(tenantFilter.tenantId)) }
      : tenantFilter;
    const branchFilter = { ...tenantFilter, ...getBranchFilter(branchId) };
    const dateFilter = getDateRangeFilter('custom', startDate, endDate, 'createdAt');
    const paymentDateFilter = getDateRangeFilter('custom', startDate, endDate, 'date');

    let reportData = [];
    const now = new Date();

    switch (reportType) {
      case 'CLIENT_REGISTRATION':
        reportData = await User.find({ role: 'CLIENT', ...branchFilter, ...dateFilter })
          .sort({ createdAt: -1 })
          .select('name email phone status branchId createdAt')
          .populate('branchId', 'name city')
          .lean();
        break;

      case 'ACTIVE_MEMBERSHIP':
        reportData = await Membership.find({ ...branchFilter, status: 'ACTIVE', expiryDate: { $gte: now } })
          .sort({ expiryDate: 1 })
          .select('userId clientProfileId branchId planName status startDate expiryDate finalAmount')
          .populate('userId', 'name phone email')
          .populate('branchId', 'name city')
          .lean();
        break;

      case 'EXPIRED_MEMBERSHIP':
        reportData = await Membership.find({ ...branchFilter, $or: [{ status: 'EXPIRED' }, { expiryDate: { $lt: now } }] })
          .sort({ expiryDate: -1 })
          .select('userId clientProfileId branchId planName status startDate expiryDate finalAmount')
          .populate('userId', 'name phone email')
          .populate('branchId', 'name city')
          .lean();
        break;

      case 'BRANCH_PERFORMANCE': {
        const [allBranches, userCounts, activeMemCounts, revSums] = await Promise.all([
          Branch.find(tenantFilter).select('name city').lean(),
          User.aggregate([
            { $match: { ...aggTenantFilter, role: { $in: ['CLIENT', 'TRAINER'] } } },
            { $group: { _id: { branchId: '$branchId', role: '$role' }, count: { $sum: 1 } } },
          ]),
          Membership.aggregate([
            { $match: { ...aggTenantFilter, status: 'ACTIVE', expiryDate: { $gte: now } } },
            { $group: { _id: '$branchId', count: { $sum: 1 } } },
          ]),
          Payment.aggregate([
            { $match: { ...aggTenantFilter, status: 'PAID' } },
            { $group: { _id: '$branchId', total: { $sum: { $ifNull: ['$amount', 0] } } } },
          ]),
        ]);
        const clientMap = new Map();
        const trainerMap = new Map();
        for (const u of userCounts) {
          const bid = String(u._id.branchId);
          if (u._id.role === 'CLIENT') clientMap.set(bid, u.count);
          else if (u._id.role === 'TRAINER') trainerMap.set(bid, u.count);
        }
        const activeMap = new Map(activeMemCounts.map((m) => [String(m._id), m.count]));
        const revMap = new Map(revSums.map((p) => [String(p._id), p.total || 0]));
        reportData = allBranches.map((b) => {
          const bid = String(b._id);
          return {
            branch: b.city,
            name: b.name,
            totalClients: clientMap.get(bid) || 0,
            totalTrainers: trainerMap.get(bid) || 0,
            activeMemberships: activeMap.get(bid) || 0,
            totalRevenue: revMap.get(bid) || 0,
          };
        });
        break;
      }

      case 'ATTENDANCE_REPORT':
        reportData = await Attendance.find({ ...branchFilter, ...paymentDateFilter })
          .sort({ date: -1 })
          .select('userId clientProfileId branchId date checkInTime eventType accessDecision')
          .populate('userId', 'name phone')
          .populate('branchId', 'city')
          .lean();
        break;

      case 'MONTHLY_REVENUE':
      case 'PAYMENT_COLLECTION':
        reportData = await Payment.find({ ...branchFilter, ...paymentDateFilter })
          .sort({ date: -1 })
          .select('userId branchId amount paymentMethod status date transactionId receiptNumber')
          .populate('userId', 'name phone')
          .populate('branchId', 'city')
          .lean();
        break;

      case 'TRAINER_PERFORMANCE': {
        const trainers = await User.find({ role: 'TRAINER', ...branchFilter })
          .select('name email phone status branchId')
          .populate('branchId', 'city')
          .lean();
        const trainerIds = trainers.map((t) => t._id);
        const [clientCountsAgg, workoutCountsAgg] =
          trainerIds.length > 0
            ? await Promise.all([
                ClientProfile.aggregate([
                  { $match: { ...aggTenantFilter, trainerId: { $in: trainerIds } } },
                  { $group: { _id: '$trainerId', count: { $sum: 1 } } },
                ]),
                WorkoutPlan.aggregate([
                  { $match: { ...aggTenantFilter, trainerId: { $in: trainerIds } } },
                  { $group: { _id: '$trainerId', count: { $sum: 1 } } },
                ]),
              ])
            : [[], []];
        const cMap = new Map(clientCountsAgg.map((c) => [String(c._id), c.count]));
        const wMap = new Map(workoutCountsAgg.map((w) => [String(w._id), w.count]));
        reportData = trainers.map((t) => ({
          trainerName: t.name,
          branch: t.branchId?.city || 'HQ',
          email: t.email,
          phone: t.phone,
          assignedClients: cMap.get(String(t._id)) || 0,
          workoutsCreated: wMap.get(String(t._id)) || 0,
          status: t.status,
        }));
        break;
      }

      case 'CLIENT_RETENTION':
        const totalRegistered = await User.countDocuments({ role: 'CLIENT', ...branchFilter });
        const withActiveMembership = await Membership.countDocuments({ ...branchFilter, status: 'ACTIVE', expiryDate: { $gte: now } });
        const retentionRate = totalRegistered > 0 ? ((withActiveMembership / totalRegistered) * 100).toFixed(1) : 0;
        reportData = [
          { metric: 'Total Registered Clients', value: totalRegistered },
          { metric: 'Currently Active Members', value: withActiveMembership },
          { metric: 'Retention Rate', value: `${retentionRate}%` },
        ];
        break;

      default:
        reportData = [];
    }

    res.status(200).json({
      success: true,
      reportType,
      count: Array.isArray(reportData) ? reportData.length : 0,
      data: reportData,
    });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 10. NOTIFICATIONS & ANNOUNCEMENTS
// ==========================================

const getAnnouncements = async (req, res, next) => {
  try {
    const tenantFilter = getTenantFilter(req);
    const announcements = await Notification.find({ ...tenantFilter, category: 'ANNOUNCEMENT' })
      .sort({ createdAt: -1 })
      .limit(50)
      .populate('userId', 'name email');

    // Aggregate unique announcement messages
    const grouped = [];
    const seen = new Set();

    for (const a of announcements) {
      const key = `${a.title}-${a.message}`;
      if (!seen.has(key)) {
        seen.add(key);
        grouped.push({
          id: a._id,
          title: a.title,
          message: a.message,
          createdAt: a.createdAt,
        });
      }
    }

    res.status(200).json({ success: true, count: grouped.length, announcements: grouped });
  } catch (err) {
    next(err);
  }
};

const createAnnouncement = async (req, res, next) => {
  try {
    const tenantId = requireTenantId(req);
    const { title, message, branchId } = req.body;

    if (!title?.trim() || !message?.trim()) {
      return res.status(400).json({ success: false, message: 'Title and message are required' });
    }

    const cleanTitle = title.trim();
    const cleanMessage = message.trim();
    const hasBranchFilter = branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId);

    let scopedBranchId = null;
    if (hasBranchFilter) {
      enforceAdminBranchAccess(req.user, branchId);
      const validatedBranch = await assertBranchBelongsToTenant(branchId, req);
      scopedBranchId = validatedBranch._id;
    } else if (req.user?.branchId) {
      scopedBranchId = req.user.branchId;
    }

    const userQuery = { tenantId, role: 'CLIENT', isDeleted: { $ne: true }, ...(scopedBranchId ? { branchId: scopedBranchId } : {}) };
    const profileQuery = { tenantId, isDeleted: { $ne: true }, ...(scopedBranchId ? { branchId: scopedBranchId } : {}), email: { $exists: true, $ne: '' } };

    const [clients, profilesWithEmail, branchDoc] = await Promise.all([
      User.find(userQuery).select('_id name email').lean(),
      ClientProfile.find(profileQuery).select('name email').lean(),
      scopedBranchId ? Branch.findOne({ _id: scopedBranchId, tenantId }).select('city name').lean() : Promise.resolve(null),
    ]);

    if (clients.length === 0 && profilesWithEmail.length === 0) {
      return res.status(400).json({ success: false, message: 'No clients found matching the target audience.' });
    }

    if (clients.length > 0) {
      const notificationsToInsert = clients.map((c) => ({
        tenantId,
        userId: c._id,
        title: cleanTitle,
        message: cleanMessage,
        category: 'ANNOUNCEMENT',
        isRead: false,
      }));
      await Notification.insertMany(notificationsToInsert);
    }

    const emailMap = new Map();
    for (const c of clients) {
      const em = String(c.email || '').trim().toLowerCase();
      if (em && em.includes('@') && !emailMap.has(em)) {
        emailMap.set(em, { to: em, recipientName: c.name || 'Member' });
      }
    }
    for (const p of profilesWithEmail) {
      const em = String(p.email || '').trim().toLowerCase();
      if (em && em.includes('@') && !emailMap.has(em)) {
        emailMap.set(em, { to: em, recipientName: p.name || 'Member' });
      }
    }

    const emailRecipients = Array.from(emailMap.values());
    const emailConfigured = isEmailConfigured();
    let emailEntitled = false;
    if (emailConfigured && emailRecipients.length > 0) {
      try {
        await assertFeatureEntitled(tenantId, 'EMAIL_NOTIFICATIONS');
        emailEntitled = true;
      } catch {
        emailEntitled = false;
      }
    }
    const branchLabel = branchDoc?.city ? `${branchDoc.city} Branch` : 'All Branches';

    if (emailConfigured && emailEntitled && emailRecipients.length > 0) {
      setImmediate(async () => {
        const batchSize = 5;
        for (let i = 0; i < emailRecipients.length; i += batchSize) {
          const batch = emailRecipients.slice(i, i + batchSize);
          await Promise.allSettled(
            batch.map((r) =>
              sendAnnouncementEmail({
                to: r.to,
                recipientName: r.recipientName,
                title: cleanTitle,
                message: cleanMessage,
                branchName: branchLabel,
                tenantId,
              })
            )
          );
        }
      });
    }

    res.status(201).json({
      success: true,
      message:
        emailConfigured && emailEntitled && emailRecipients.length > 0
          ? `Announcement broadcast to ${clients.length} athlete notification(s) and queued via email for ${emailRecipients.length} recipient(s).`
          : `Announcement broadcast to ${clients.length} athlete notification(s).${emailConfigured ? '' : ' (Email delivery is not configured.)'}`,
      recipientCount: clients.length,
      emailRecipientCount: emailEntitled ? emailRecipients.length : 0,
      emailConfigured,
    });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 11. ENQUIRIES & LEAD MANAGEMENT
// ==========================================

const getEnquiries = async (req, res, next) => {
  try {
    const { branchId, status } = req.query;
    const { page, limit, skip, sortBy, sortOrder, searchRegex } = parsePagination(req.query, {
      defaultLimit: 25,
      maxLimit: 100,
      allowedSortFields: ['createdAt', 'followUpDate', 'name', 'status'],
      defaultSortBy: 'createdAt',
      defaultSortOrder: 'desc',
    });

    const query = { ...getTenantFilter(req) };

    const branchFilter = {};
    if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)) {
      enforceAdminBranchAccess(req.user, branchId);
      await assertBranchBelongsToTenant(branchId, req);
      branchFilter.branchId = branchId;
    } else if (req.user?.branchId) {
      branchFilter.branchId = req.user.branchId;
    }
    Object.assign(query, branchFilter);

    if (status && status !== 'ALL') {
      query.status = status;
    }

    if (searchRegex) {
      query.$or = [
        { name: searchRegex },
        { phone: searchRegex },
        { email: searchRegex },
      ];
    }

    const [total, enquiries] = await Promise.all([
      Enquiry.countDocuments(query),
      Enquiry.find(query)
        .sort({ [sortBy]: sortOrder, _id: sortOrder })
        .skip(skip)
        .limit(limit)
        .populate('branchId', 'name city')
        .populate('convertedUserId', 'name email')
        .lean(),
    ]);

    const paginationMeta = buildPaginationMeta({ page, limit, total });

    res.status(200).json({
      success: true,
      count: enquiries.length,
      ...paginationMeta,
      enquiries,
    });
  } catch (err) {
    next(err);
  }
};

const createEnquiry = async (req, res, next) => {
  try {
    const { name, phone, email, branchId, fitnessGoal, source, followUpDate, notes } = req.body;

    if (!name || !phone || !branchId) {
      return res.status(400).json({ success: false, message: 'Name, phone, and interested branch are required' });
    }

    const createEnquiryTenantId = requireTenantId(req);
    await assertBranchBelongsToTenant(branchId, req);
    enforceAdminBranchAccess(req.user, branchId);

    const enquiry = await Enquiry.create({
      tenantId: createEnquiryTenantId,
      name: name.trim(),
      phone: phone.trim(),
      email: email ? email.toLowerCase().trim() : '',
      branchId,
      fitnessGoal: fitnessGoal || 'General Fitness',
      source: source || 'WEBSITE',
      followUpDate: followUpDate ? new Date(followUpDate) : null,
      notes: notes || '',
      status: 'NEW',
    });

    res.status(201).json({ success: true, message: 'Enquiry created successfully', enquiry });
  } catch (err) {
    next(err);
  }
};

const updateEnquiry = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, phone, email, branchId, fitnessGoal, status, followUpDate, notes } = req.body;
    const tenantId = requireTenantId(req);

    const enquiry = await Enquiry.findOne({ _id: id, tenantId });
    if (!enquiry) return res.status(404).json({ success: false, message: 'Enquiry not found' });
    enforceAdminBranchAccess(req.user, enquiry.branchId);

    if (branchId) {
      await assertBranchBelongsToTenant(branchId, req);
      enforceAdminBranchAccess(req.user, branchId);
      enquiry.branchId = branchId;
    }
    if (name) enquiry.name = name.trim();
    if (phone) enquiry.phone = phone.trim();
    if (email !== undefined) enquiry.email = email.toLowerCase().trim();
    if (fitnessGoal) enquiry.fitnessGoal = fitnessGoal;
    if (status) enquiry.status = status;
    if (followUpDate !== undefined) enquiry.followUpDate = followUpDate ? new Date(followUpDate) : null;
    if (notes !== undefined) enquiry.notes = notes;

    await enquiry.save();
    res.status(200).json({ success: true, message: 'Enquiry updated successfully', enquiry });
  } catch (err) {
    next(err);
  }
};

const convertEnquiryToClient = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { password } = req.body || {};
    const tenantId = requireTenantId(req);
    const tenantFilter = { tenantId };

    const enquiry = await Enquiry.findOne({ _id: id, ...tenantFilter });
    if (!enquiry) return res.status(404).json({ success: false, message: 'Enquiry not found' });
    enforceAdminBranchAccess(req.user, enquiry.branchId);

    if (enquiry.status === 'CONVERTED' && enquiry.convertedUserId) {
      return res.status(400).json({ success: false, message: 'This enquiry has already been converted to a client.' });
    }

    const userEmail = (enquiry.email || `client_${String(enquiry.phone || '').slice(-6)}@manandmachine.com`).toLowerCase().trim();
    const existing = await User.findOne({ email: userEmail });

    let clientUser = existing;
    if (!clientUser) {
      await assertFeatureEntitled(tenantId, 'CLIENT_LOGIN');
      await assertWithinPlanLimit(tenantId, 'activeMembers', { increment: false });
      if (password !== undefined) {
        const { assertPasswordMatchesPolicy } = require('../utils/passwordPolicy');
        await assertPasswordMatchesPolicy(String(password));
      }
      const useInvite = !password;
      const rawToken = useInvite ? generateSecureToken(32) : null;
      clientUser = await User.create({
        tenantId,
        name: enquiry.name,
        email: userEmail,
        phone: enquiry.phone,
        ...(useInvite ? {} : { password: String(password) }),
        branchId: enquiry.branchId,
        role: 'CLIENT',
        status: useInvite ? 'PENDING_ACTIVATION' : 'ACTIVE',
        ...(useInvite
          ? {
              activationTokenHash: hashToken(rawToken),
              activationTokenExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
              activationSentAt: new Date(),
            }
          : {}),
      });

      await ClientProfile.create({
        tenantId,
        userId: clientUser._id,
        name: enquiry.name,
        phone: enquiry.phone,
        email: userEmail,
        branchId: enquiry.branchId,
        accountAccessStatus: useInvite ? 'INVITATION_PENDING' : 'ACTIVE',
        fitnessGoal: enquiry.fitnessGoal || 'General Fitness',
        experienceLevel: 'Beginner',
      });
    } else {
      assertSameTenant(req, clientUser.tenantId, 'Client');
    }

    enquiry.status = 'CONVERTED';
    enquiry.convertedUserId = clientUser._id;
    await enquiry.save();

    res.status(200).json({
      success: true,
      message: `Enquiry converted successfully to Client Account (${clientUser.email})`,
      client: clientUser.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 12. SETTINGS
// ==========================================

const getSettings = async (req, res, next) => {
  try {
    const admin = req.user;
    const branches = await Branch.find(getTenantFilter(req));

    res.status(200).json({
      success: true,
      admin: {
        id: admin._id,
        name: admin.name,
        email: admin.email,
        phone: admin.phone,
        role: admin.role,
      },
      branchesCount: branches.length,
      system: {
        platformName: 'Man & Machine Fitness Gym Platform',
        version: '2.0.1',
        environment: process.env.NODE_ENV || 'development',
      },
    });
  } catch (err) {
    next(err);
  }
};

const changeAdminPassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const admin = await User.findById(req.user._id).select('+password');

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Current and new password are required' });
    }

    const isMatch = await admin.matchPassword(currentPassword);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Current password does not match records.' });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ success: false, message: 'New password must be at least 8 characters long.' });
    }

    admin.password = newPassword;
    admin.tokenVersion = (admin.tokenVersion || 0) + 1;
    await admin.save();

    const { recordSecurityActivity } = require('../utils/sessionTracking');
    recordSecurityActivity({
      userId: admin._id,
      tenantId: admin.tenantId || null,
      eventType: 'PASSWORD_CHANGED',
      summary: 'Updated account password',
      req,
    }).catch(() => {});

    res.status(200).json({ success: true, message: 'Admin password updated successfully.' });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// NEW: INVOICE PAYMENT RECORDING & CLIENT INVOICES
// ==========================================

/**
 * @route   POST /api/admin/invoices/:id/record-payment
 * @desc    Record a partial or full payment against an existing invoice
 */
const recordInvoicePayment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { amount, paymentMethod = 'CASH', paymentDate, referenceNumber = '', notes = '' } = req.body;

    if (!amount || !Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      return res.status(400).json({ success: false, message: 'Payment amount must be greater than zero.' });
    }

    const Invoice = require('../models/Invoice');
    const { executeIdempotentOperation } = require('../utils/idempotency');
    const { logFinancialAudit } = require('../utils/financialAudit');
    const { enqueueOutboxEvent } = require('../services/outboxService');
    const tenantId = requireTenantId(req);
    const idempotencyKey = req.headers['idempotency-key'] || req.body?.idempotencyKey || '';

    const invoice = await Invoice.findOne({ _id: id, ...getTenantFilter(req) });
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Invoice not found.' });
    }

    const { replayed, result } = await executeIdempotentOperation({
      tenantId,
      operationType: 'RECORD_INVOICE_PAYMENT',
      idempotencyKey,
      actorUserId: req.user?._id || null,
      payload: { invoiceId: String(id), amount: Number(amount), paymentMethod },
      handler: async () => {
        const { invoice: updatedInvoice, payment } = await financeService.recordPaymentOnInvoice(id, {
          amount: Number(amount),
          paymentMethod,
          paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
          referenceNumber,
          notes,
          createdBy: req.user ? req.user._id : null,
        });

        await logFinancialAudit({
          actorUserId: req.user?._id || null,
          tenantId,
          branchId: updatedInvoice.branchId,
          action: 'RECORD_INVOICE_PAYMENT',
          targetModel: 'Payment',
          targetId: payment?._id,
          newStatus: payment?.status,
          newAmount: Number(amount),
          reason: `Payment recorded on invoice ${updatedInvoice.invoiceNumber}`,
        });

        if (payment?._id) {
          await enqueueOutboxEvent({
            tenantId,
            eventType: 'PAYMENT_CONFIRMED',
            entityType: 'Payment',
            entityId: payment._id,
            idempotencyKey: `pay:${payment._id}`,
            payload: { invoiceId: String(updatedInvoice._id), amount: Number(amount) },
          }).catch(() => {});
        }

        return { updatedInvoice, payment };
      },
    });

    const { updatedInvoice, payment } = result;

    // If invoice is now fully paid and linked to a membership, activate it
    if (updatedInvoice.status === 'PAID' && updatedInvoice.membershipId) {
      const mem = await Membership.findById(updatedInvoice.membershipId);
      if (mem && mem.status === 'PENDING_PAYMENT') {
        mem.status = 'ACTIVE';
        await mem.save();
        const syncedCash = await syncClientProfileMembership({ userId: mem.userId, clientProfileId: mem.clientProfileId });
        if (syncedCash?.profile) {
          const { syncBiometricAccessForClient } = require('../services/membershipEligibilityService');
          await syncBiometricAccessForClient(syncedCash.profile, { actorUserId: req.user?._id || null }).catch(() => {});
        }
      }
    }

    setImmediate(async () => {
      const communicationService = require('../services/communicationService');
      const cp = updatedInvoice.clientProfileId
        ? await ClientProfile.findById(updatedInvoice.clientProfileId).lean()
        : updatedInvoice.clientId
          ? await ClientProfile.findOne({ userId: updatedInvoice.clientId }).lean()
          : null;
      if (cp && payment && payment.status === 'PAID') {
        communicationService.triggerMembershipPayment({
          client: cp,
          payment,
          branch: { _id: updatedInvoice.branchId },
        });
      }
    });

    dashboardCache.invalidateAdminDashboards(tenantId);

    const { recordAuditEvent } = require('../services/employeeAuditService');
    await recordAuditEvent({
      tenantId,
      actor: req.user,
      branchId: updatedInvoice.branchId,
      module: 'FINANCE',
      action: 'PAYMENT_COLLECTED',
      targetEntity: 'Payment',
      targetId: String(payment?._id || updatedInvoice._id),
      entityDisplayId: payment?.receiptNumber || updatedInvoice.invoiceNumber || '',
      newState: {
        amount: Number(amount),
        paymentMethod,
        invoiceNumber: updatedInvoice.invoiceNumber,
        invoiceStatus: updatedInvoice.status,
      },
      reason: notes || `Payment recorded on invoice ${updatedInvoice.invoiceNumber}`,
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    }).catch(() => {});

    res.status(201).json({
      success: true,
      message: `Payment of ₹${amount} recorded successfully.`,
      invoice: updatedInvoice,
      payment,
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
};

/**
 * @route   GET /api/admin/clients/:id/invoices
 * @desc    Get all invoices for a client (by userId or clientProfileId)
 */
const getClientInvoices = async (req, res, next) => {
  try {
    const { id } = req.params;
    const Invoice = require('../models/Invoice');

    // id may be a userId or clientProfileId (strictly tenant-scoped)
    const query = {
      ...getTenantFilter(req),
      $or: [
        { clientId: mongoose.Types.ObjectId.isValid(id) ? id : null },
        { clientProfileId: mongoose.Types.ObjectId.isValid(id) ? id : null },
      ],
    };

    const invoices = await Invoice.find(query)
      .sort({ invoiceDate: -1 })
      .populate('branchId', 'city name')
      .populate('membershipId', 'planName status startDate expiryDate')
      .lean();

    res.status(200).json({
      success: true,
      count: invoices.length,
      invoices,
    });
  } catch (err) {
    next(err);
  }
};

const bulkAssignTrainer = async (req, res, next) => {
  try {
    const { memberIds = [], trainerId = null } = req.body || {};
    if (!Array.isArray(memberIds) || memberIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Select at least one member.' });
    }
    const tenantFilter = getTenantFilter(req);
    const validIds = memberIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));
    if (validIds.length === 0) {
      return res.status(400).json({ success: false, message: 'No valid member identifiers provided.' });
    }

    let resolvedTrainerId = null;
    if (trainerId && trainerId !== 'UNASSIGNED') {
      if (!mongoose.Types.ObjectId.isValid(trainerId)) {
        return res.status(400).json({ success: false, message: 'Invalid trainer identifier.' });
      }
      const trainer = await User.findOne({ _id: trainerId, role: 'TRAINER', ...tenantFilter }).select('_id name').lean();
      if (!trainer) {
        return res.status(404).json({ success: false, message: 'Trainer not found in this gym.' });
      }
      resolvedTrainerId = trainer._id;
    }

    const result = await ClientProfile.updateMany(
      {
        ...tenantFilter,
        $or: [{ _id: { $in: validIds } }, { userId: { $in: validIds } }],
      },
      { $set: { trainerId: resolvedTrainerId } }
    );

    res.status(200).json({
      success: true,
      updatedCount: result?.modifiedCount || 0,
      message: resolvedTrainerId
        ? `Assigned trainer to ${result?.modifiedCount || 0} member(s).`
        : `Unassigned trainer from ${result?.modifiedCount || 0} member(s).`,
    });
  } catch (err) {
    next(err);
  }
};

const bulkArchiveMembers = async (req, res, next) => {
  try {
    const { memberIds = [] } = req.body || {};
    if (!Array.isArray(memberIds) || memberIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Select at least one member.' });
    }
    const tenantFilter = getTenantFilter(req);
    const validIds = memberIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));
    if (validIds.length === 0) {
      return res.status(400).json({ success: false, message: 'No valid member identifiers provided.' });
    }

    const profiles = await ClientProfile.find({
      ...tenantFilter,
      $or: [{ _id: { $in: validIds } }, { userId: { $in: validIds } }],
    })
      .select('_id userId')
      .lean();

    const userIdsToArchive = [
      ...new Set([
        ...validIds.map(String),
        ...profiles.map((p) => p.userId).filter(Boolean).map(String),
      ]),
    ].map((id) => new mongoose.Types.ObjectId(id));

    const [userRes, profileRes] = await Promise.all([
      User.updateMany(
        { _id: { $in: userIdsToArchive }, role: 'CLIENT', ...tenantFilter },
        { $set: { status: 'INACTIVE' } }
      ),
      ClientProfile.updateMany(
        { _id: { $in: profiles.map((p) => p._id) }, ...tenantFilter },
        { $set: { status: 'INACTIVE' } }
      ),
    ]);

    await logSecurityEvent({
      actorUserId: req.user?._id,
      tenantId: getTenantId(req),
      action: 'BULK_ARCHIVE_MEMBERS',
      details: { requestedCount: validIds.length, archivedUsers: userRes?.modifiedCount || 0 },
    }).catch(() => {});

    res.status(200).json({
      success: true,
      archivedCount: Math.max(userRes?.modifiedCount || 0, profileRes?.modifiedCount || 0),
      message: `Archived ${Math.max(userRes?.modifiedCount || 0, profileRes?.modifiedCount || 0)} member(s). Historical attendance and payment records remain intact.`,
    });
  } catch (err) {
    next(err);
  }
};

const bulkSyncBiometricMembers = async (req, res, next) => {
  try {
    const { memberIds = [], deviceIds = [] } = req.body || {};
    if (!Array.isArray(memberIds) || memberIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Select at least one member.' });
    }
    if (!Array.isArray(deviceIds) || deviceIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Select at least one biometric device.' });
    }

    const tenantFilter = getTenantFilter(req);
    const BiometricDevice = require('../models/BiometricDevice');
    const BiometricEnrollment = require('../models/BiometricEnrollment');
    const BiometricUserMapping = require('../models/BiometricUserMapping');
    const biometricDeviceSyncService = require('../services/biometricDeviceSyncService');

    const validMemberIds = memberIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));
    const validDeviceIds = deviceIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));

    const [profiles, devices] = await Promise.all([
      ClientProfile.find({
        ...tenantFilter,
        $or: [{ _id: { $in: validMemberIds } }, { userId: { $in: validMemberIds } }],
      }).lean(),
      BiometricDevice.find({
        ...tenantFilter,
        _id: { $in: validDeviceIds },
        isActive: true,
        isDeleted: { $ne: true },
        status: { $nin: ['DISABLED', 'REPLACED', 'DELETED'] },
      }),
    ]);

    if (devices.length === 0) {
      return res.status(400).json({ success: false, message: 'No eligible active biometric devices selected.' });
    }

    let queued = 0;
    let completed = 0;
    let failed = 0;
    let skipped = 0;
    const results = [];

    for (const profile of profiles) {
      const bioId = String(profile.clientId || '').trim();
      if (!bioId) {
        skipped += 1;
        results.push({ profileId: String(profile._id), name: profile.name, status: 'SKIPPED', reason: 'Missing unified member ID' });
        continue;
      }

      for (const device of devices) {
        if (String(device.branchId) !== String(profile.branchId)) {
          skipped += 1;
          results.push({ profileId: String(profile._id), deviceId: String(device._id), name: profile.name, status: 'SKIPPED', reason: 'Branch mismatch' });
          continue;
        }

        const existingMap = await BiometricUserMapping.findOne({ deviceId: device._id, biometricUserId: bioId }).lean();
        if (existingMap && String(existingMap.clientProfileId || '') !== String(profile._id)) {
          failed += 1;
          results.push({ profileId: String(profile._id), deviceId: String(device._id), name: profile.name, status: 'FAILED', reason: `PIN ${bioId} mapped to another member` });
          continue;
        }

        let enrollment = await BiometricEnrollment.findOne({
          clientProfileId: profile._id,
          assignedDeviceId: device._id,
        });
        if (!enrollment) {
          enrollment = await BiometricEnrollment.create({
            tenantId: profile.tenantId || null,
            subjectType: 'CLIENT',
            clientProfileId: profile._id,
            userId: profile.userId || null,
            branchId: profile.branchId,
            assignedDeviceId: device._id,
            biometricUserId: bioId,
            status: 'DEVICE_USER_READY',
            mappingType: 'UNIFIED',
          });
        }

        try {
          const syncRes = await biometricDeviceSyncService.syncEnrollmentDeviceUser({
            enrollment,
            device,
            clientProfile: profile,
            adminUser: req.user,
          });
          if (syncRes?.queued) queued += 1;
          else completed += 1;
          results.push({ profileId: String(profile._id), deviceId: String(device._id), name: profile.name, status: syncRes?.queued ? 'QUEUED' : 'COMPLETED' });
        } catch (syncErr) {
          failed += 1;
          results.push({ profileId: String(profile._id), deviceId: String(device._id), name: profile.name, status: 'FAILED', reason: syncErr.message });
        }
      }
    }

    res.status(200).json({
      success: true,
      queued,
      completed,
      failed,
      skipped,
      results,
      message: `Biometric sync finished: ${queued} queued, ${completed} completed, ${failed} failed, ${skipped} skipped.`,
    });
  } catch (err) {
    next(err);
  }
};

const bulkSendReminders = async (req, res, next) => {
  try {
    const { memberIds = [] } = req.body || {};
    if (!Array.isArray(memberIds) || memberIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Select at least one member.' });
    }
    const tenantFilter = getTenantFilter(req);
    const validIds = memberIds.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));

    const profiles = await ClientProfile.find({
      ...tenantFilter,
      $or: [{ _id: { $in: validIds } }, { userId: { $in: validIds } }],
    })
      .select('_id userId name branchId tenantId')
      .lean();

    let sent = 0;
    let skipped = 0;
    for (const p of profiles) {
      if (!p.userId) {
        skipped += 1;
        continue;
      }
      await Notification.create({
        tenantId: p.tenantId || null,
        userId: p.userId,
        branchId: p.branchId,
        title: 'Membership Renewal Reminder',
        message: `Hi ${p.name}, please renew or review your gym membership at the front desk or in the GymOS app.`,
        type: 'MEMBERSHIP_REMINDER',
      }).catch(() => {});
      sent += 1;
    }

    res.status(200).json({
      success: true,
      sent,
      skipped,
      message: `Sent ${sent} membership reminder(s)${skipped ? ` (${skipped} walk-in profile(s) without online account skipped)` : ''}.`,
    });
  } catch (err) {
    next(err);
  }
};

const previewMemberDeletion = async (req, res, next) => {
  try {
    const memberDeletionService = require('../services/memberDeletionService');
    const tenantId = requireTenantId(req);
    const { memberIds = [], selectAllMatching = false, filters = {} } = req.body || {};
    const preview = await memberDeletionService.getMemberDeletionPreview({
      tenantId,
      adminUser: req.user,
      memberIds,
      selectAllMatching: Boolean(selectAllMatching),
      filters,
    });
    res.status(200).json({ success: true, ...preview });
  } catch (err) {
    next(err);
  }
};

const deleteSingleMember = async (req, res, next) => {
  try {
    const memberDeletionService = require('../services/memberDeletionService');
    const tenantId = requireTenantId(req);
    const { reason = '' } = req.body || {};
    const result = await memberDeletionService.softDeleteMembers({
      tenantId,
      adminUser: req.user,
      memberIds: [req.params.id],
      reason,
    });
    if (result.deletedCount === 0 && result.skippedCount === 0) {
      return res.status(404).json({ success: false, message: 'Member not found.' });
    }
    dashboardCache.invalidateAdminDashboards(tenantId);
    res.status(200).json({
      success: true,
      message:
        result.deletedCount > 0
          ? 'Member deleted safely. Access revoked and biometric cleanup queued.'
          : 'Member was already deleted.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const bulkDeleteMembers = async (req, res, next) => {
  try {
    const bulkMemberDeletionJobService = require('../services/bulkMemberDeletionJobService');
    const tenantId = requireTenantId(req);
    const { memberIds = [], selectAllMatching = false, filters = {}, reason = '' } = req.body || {};
    const result = await bulkMemberDeletionJobService.enqueueBulkDeletionJob({
      tenantId,
      adminUser: req.user,
      operation: 'SOFT_DELETE',
      memberIds,
      selectAllMatching: Boolean(selectAllMatching),
      filters,
      reason,
    });
    res.status(result.empty ? 200 : 202).json({
      success: true,
      async: !result.empty,
      jobId: result.job?.jobId || null,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const getDeletedMembersList = async (req, res, next) => {
  try {
    const memberDeletionService = require('../services/memberDeletionService');
    const tenantId = requireTenantId(req);
    const data = await memberDeletionService.getDeletedMembers({
      tenantId,
      adminUser: req.user,
      query: req.query || {},
    });
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const restoreDeletedMember = async (req, res, next) => {
  try {
    const memberDeletionService = require('../services/memberDeletionService');
    const tenantId = requireTenantId(req);
    const { reason = '' } = req.body || {};
    const restored = await memberDeletionService.restoreMember({
      tenantId,
      adminUser: req.user,
      memberId: req.params.id,
      reason,
    });
    dashboardCache.invalidateAdminDashboards(tenantId);
    res.status(200).json({
      success: true,
      message: restored.biometricReenrollmentRequired
        ? 'Member restored. Original Member ID preserved. Biometric re-enrollment may be required.'
        : 'Member restored with original Member ID preserved.',
      member: restored,
    });
  } catch (err) {
    next(err);
  }
};

const retryMemberBiometricDeletion = async (req, res, next) => {
  try {
    const memberDeletionService = require('../services/memberDeletionService');
    const tenantId = requireTenantId(req);
    const result = await memberDeletionService.retryBiometricDeletion({
      tenantId,
      adminUser: req.user,
      memberId: req.params.id,
    });
    res.status(200).json({
      success: true,
      message:
        result.retriedCount > 0
          ? `Re-queued ${result.retriedCount} biometric deletion command(s).`
          : 'No failed biometric deletion commands to retry.',
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const permanentDeleteMemberHandler = async (req, res, next) => {
  try {
    const memberDeletionService = require('../services/memberDeletionService');
    const tenantId = requireTenantId(req);
    const { confirmationText = '', reason = '' } = req.body || {};
    const result = await memberDeletionService.permanentDeleteMember({
      tenantId,
      adminUser: req.user,
      memberId: req.params.id,
      confirmationText,
      reason,
    });
    dashboardCache.invalidateAdminDashboards(tenantId);
    res.status(200).json({
      success: true,
      message: `Member #${result.clientId} permanently deleted.`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const bulkRestoreDeletedMembers = async (req, res, next) => {
  try {
    const memberDeletionService = require('../services/memberDeletionService');
    const tenantId = requireTenantId(req);
    const { memberIds = [], selectAllMatching = false, filters = {}, reason = '' } = req.body || {};
    const result = await memberDeletionService.bulkRestoreMembers({
      tenantId,
      adminUser: req.user,
      memberIds,
      selectAllMatching: Boolean(selectAllMatching),
      filters,
      reason,
    });
    dashboardCache.invalidateAdminDashboards(tenantId);
    res.status(200).json({
      success: true,
      message: `${result.restoredCount} member(s) restored${
        result.conflictCount ? ` (${result.conflictCount} with biometric PIN conflict requiring re-enrollment)` : ''
      }${result.failedCount ? `, ${result.failedCount} failed` : ''}.`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const bulkPermanentDeleteMembersHandler = async (req, res, next) => {
  try {
    const bulkMemberDeletionJobService = require('../services/bulkMemberDeletionJobService');
    const tenantId = requireTenantId(req);
    const {
      memberIds = [],
      selectAllMatching = false,
      filters = {},
      confirmationText = '',
      expectedCount = null,
      reason = '',
    } = req.body || {};
    const result = await bulkMemberDeletionJobService.enqueueBulkDeletionJob({
      tenantId,
      adminUser: req.user,
      operation: 'PERMANENT_DELETE',
      memberIds,
      selectAllMatching: Boolean(selectAllMatching),
      filters,
      confirmationText,
      expectedCount,
      reason,
    });
    res.status(result.empty ? 200 : 202).json({
      success: true,
      async: !result.empty,
      jobId: result.job?.jobId || null,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

const getActiveBulkDeletionJobHandler = async (req, res, next) => {
  try {
    const bulkMemberDeletionJobService = require('../services/bulkMemberDeletionJobService');
    const tenantId = requireTenantId(req);
    const operation = req.query?.operation ? String(req.query.operation).toUpperCase() : null;
    const job = await bulkMemberDeletionJobService.getActiveBulkDeletionJob({ tenantId, operation });
    res.status(200).json({ success: true, job });
  } catch (err) {
    next(err);
  }
};

const getBulkDeletionJobStatusHandler = async (req, res, next) => {
  try {
    const bulkMemberDeletionJobService = require('../services/bulkMemberDeletionJobService');
    const tenantId = requireTenantId(req);
    const job = await bulkMemberDeletionJobService.getBulkDeletionJobStatus({
      jobId: req.params.jobId,
      tenantId,
    });
    res.status(200).json({ success: true, job });
  } catch (err) {
    next(err);
  }
};

const sanitizeSidebarLayoutPayload = (raw) => {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    const err = new Error('Invalid sidebar preferences payload.');
    err.statusCode = 400;
    throw err;
  }
  const cleanIdList = (arr, max = 100) =>
    Array.isArray(arr)
      ? Array.from(
          new Set(
            arr
              .map((v) => String(v || '').trim())
              .filter((v) => /^[a-z0-9_-]{1,64}$/i.test(v))
          )
        ).slice(0, max)
      : [];

  const groups = {};
  if (raw.groups && typeof raw.groups === 'object' && !Array.isArray(raw.groups)) {
    for (const [gId, items] of Object.entries(raw.groups)) {
      const cleanGroupId = String(gId || '').trim();
      if (!/^[a-z0-9_-]{1,64}$/i.test(cleanGroupId)) continue;
      groups[cleanGroupId] = cleanIdList(items, 100);
    }
  }

  return {
    version: 1,
    pinnedIds: cleanIdList(raw.pinnedIds, 50),
    hiddenIds: cleanIdList(raw.hiddenIds, 100),
    collapsedGroupIds: cleanIdList(raw.collapsedGroupIds, 30),
    expandedMenuIds: cleanIdList(raw.expandedMenuIds, 30),
    groupOrder: cleanIdList(raw.groupOrder, 30),
    groups,
    updatedAt: new Date().toISOString(),
  };
};

const getSidebarPreferences = async (req, res, next) => {
  try {
    const User = require('../models/User');
    const Tenant = require('../models/Tenant');
    const tenantId = requireTenantId(req);

    const [userDoc, tenantDoc] = await Promise.all([
      User.findById(req.user._id).select('preferences role customRole').lean(),
      Tenant.findById(tenantId).select('sidebarDefaultPreferences').lean(),
    ]);

    const role = String(userDoc?.role || req.user?.role || '').toUpperCase();
    const canManageGymDefault = ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'SUPER_ADMIN'].includes(role);

    res.status(200).json({
      success: true,
      personal: userDoc?.preferences?.sidebarPreferences || null,
      gymDefault: tenantDoc?.sidebarDefaultPreferences || null,
      canManageGymDefault,
    });
  } catch (err) {
    next(err);
  }
};

const updatePersonalSidebarPreferences = async (req, res, next) => {
  try {
    const User = require('../models/User');
    const sanitized = sanitizeSidebarLayoutPayload(req.body?.layout ?? null);
    const updated = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { 'preferences.sidebarPreferences': sanitized } },
      { returnDocument: 'after' }
    ).select('preferences');

    res.status(200).json({
      success: true,
      personal: updated?.preferences?.sidebarPreferences || null,
      message: sanitized
        ? 'Personal sidebar layout saved.'
        : 'Personal sidebar reset to gym default.',
    });
  } catch (err) {
    next(err);
  }
};

const updateGymDefaultSidebarPreferences = async (req, res, next) => {
  try {
    const Tenant = require('../models/Tenant');
    const tenantId = requireTenantId(req);
    const role = String(req.user?.role || '').toUpperCase();
    if (!['GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'SUPER_ADMIN'].includes(role)) {
      const err = new Error('Forbidden: only gym owners or administrators can update the gym-wide default sidebar.');
      err.statusCode = 403;
      throw err;
    }
    const sanitized = sanitizeSidebarLayoutPayload(req.body?.layout ?? null);
    const updated = await Tenant.findByIdAndUpdate(
      tenantId,
      { $set: { sidebarDefaultPreferences: sanitized } },
      { returnDocument: 'after' }
    ).select('sidebarDefaultPreferences');

    res.status(200).json({
      success: true,
      gymDefault: updated?.sidebarDefaultPreferences || null,
      message: sanitized
        ? 'Gym-wide default sidebar layout saved.'
        : 'Gym-wide default sidebar reset to standard GymOS layout.',
    });
  } catch (err) {
    next(err);
  }
};

const retryFailedBulkDeletionHandler = async (req, res, next) => {
  try {
    const bulkMemberDeletionJobService = require('../services/bulkMemberDeletionJobService');
    const tenantId = requireTenantId(req);
    const result = await bulkMemberDeletionJobService.retryFailedBulkDeletionRecords({
      jobId: req.params.jobId,
      tenantId,
      adminUser: req.user,
    });
    res.status(result.empty ? 200 : 202).json({
      success: true,
      async: !result.empty,
      jobId: result.job?.jobId || null,
      ...result,
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getDashboardOverview,
  getBranches,
  createBranch,
  updateBranch,
  toggleBranchStatus,
  deleteBranch,
  getBranchDetails,
  getClients,
  getClientDetails,
  createClient,
  createClientLoginAccess,
  resendClientInvitation,
  updateClient,
  updateClientStatus,
  assignTrainer,
  changeClientBranch,
  resetClientPassword,
  getTrainers,
  getTrainerDetails,
  createTrainer,
  updateTrainer,
  uploadTrainerPhoto,
  deleteTrainerPhoto,
  updateTrainerStatus,
  deleteTrainer,
  resendTrainerInvitation,
  resetTrainerPassword,
  getTrainerBookings,
  confirmTrainerBookingPayment,
  getMembershipPlans,
  getMembershipPlanById,
  createMembershipPlan,
  updateMembershipPlan,
  toggleMembershipPlanStatus,
  duplicateMembershipPlan,
  archiveMembershipPlan,
  getMembershipPlanDeletePreview,
  deleteMembershipPlan,
  getClientMemberships,
  getClientMembershipById,
  createClientMembership,
  extendClientMembership,
  freezeClientMembership,
  resumeClientMembership,
  recordMembershipPayment,
  sendMembershipReminder,
  getMembershipRenewalContext,
  previewMembershipRenewal,
  renewClientMembership,
  updateClientMembershipStatus,
  getAttendanceOverview,
  getAttendanceEvents,
  getAttendanceSessions,
  exportAttendanceCsv,
  reconcileUnmappedAttendance,
  recordAttendance,
  correctAttendanceRecord,
  getExercises,
  createExercise,
  getWorkoutTemplates,
  createWorkoutTemplate,
  assignWorkoutToClient,
  getFinancialOverview,
  getPayments,
  recordOfflinePayment,
  updatePaymentStatus,
  getReportsData,
  getAnnouncements,
  createAnnouncement,
  getEnquiries,
  createEnquiry,
  updateEnquiry,
  convertEnquiryToClient,
  getSettings,
  changeAdminPassword,
  recordInvoicePayment,
  getClientInvoices,
  bulkAssignTrainer,
  bulkArchiveMembers,
  bulkSyncBiometricMembers,
  bulkSendReminders,
  previewMemberDeletion,
  deleteSingleMember,
  bulkDeleteMembers,
  getDeletedMembersList,
  restoreDeletedMember,
  bulkRestoreDeletedMembers,
  retryMemberBiometricDeletion,
  permanentDeleteMemberHandler,
  bulkPermanentDeleteMembersHandler,
  getActiveBulkDeletionJobHandler,
  getBulkDeletionJobStatusHandler,
  retryFailedBulkDeletionHandler,
  getSidebarPreferences,
  updatePersonalSidebarPreferences,
  updateGymDefaultSidebarPreferences,
};
