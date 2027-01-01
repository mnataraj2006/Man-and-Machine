const mongoose = require('mongoose');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const Membership = require('../models/Membership');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const Attendance = require('../models/Attendance');
const Enquiry = require('../models/Enquiry');
const Notification = require('../models/Notification');

const IST_TIMEZONE = 'Asia/Kolkata';

function getKolkataDateParts(date = new Date()) {
  const dateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  const [year, month, day] = dateStr.split('-').map(Number);
  return { year, month, day, dateStr };
}

function getDateWindows() {
  const now = new Date();
  const { year, month, dateStr } = getKolkataDateParts(now);

  const startOfToday = new Date(`${dateStr}T00:00:00+05:30`);
  const endOfToday = new Date(`${dateStr}T23:59:59.999+05:30`);

  // Monday-based week start in IST
  const dayOfWeek = new Date(`${dateStr}T12:00:00+05:30`).getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const weekStartBase = new Date(startOfToday.getTime() - diffToMonday * 86400000);
  const weekEndBase = new Date(weekStartBase.getTime() + 6 * 86400000);
  const startOfWeekStr = getKolkataDateParts(weekStartBase).dateStr;
  const endOfWeekStr = getKolkataDateParts(weekEndBase).dateStr;
  const startOfWeek = new Date(`${startOfWeekStr}T00:00:00+05:30`);
  const endOfWeek = new Date(`${endOfWeekStr}T23:59:59.999+05:30`);

  const mStr = String(month).padStart(2, '0');
  const startOfMonth = new Date(`${year}-${mStr}-01T00:00:00+05:30`);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const endOfMonth = new Date(
    new Date(`${nextYear}-${String(nextMonth).padStart(2, '0')}-01T00:00:00+05:30`).getTime() - 1
  );

  return {
    now,
    startOfToday,
    endOfToday,
    startOfWeek,
    endOfWeek,
    startOfMonth,
    endOfMonth,
  };
}

function buildScopeMatch(tenantId, branchId) {
  const match = {};
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) {
    match.tenantId = new mongoose.Types.ObjectId(tenantId);
  }
  if (branchId && branchId !== 'ALL' && branchId !== 'all' && mongoose.Types.ObjectId.isValid(branchId)) {
    match.branchId = new mongoose.Types.ObjectId(branchId);
  }
  return match;
}

function getMonthDayWindowSet(daysBefore) {
  const days = Math.max(0, Math.min(365, Number(daysBefore) || 0));
  const today = new Date();
  const pairs = [];
  for (let i = 0; i <= days; i += 1) {
    const d = new Date(today.getTime() + i * 86400000);
    const { month, day } = getKolkataDateParts(d);
    pairs.push({ month, day });
  }
  return pairs;
}

/**
 * Computes ONLY the requested/enabled KPIs and reminder lists using grouped
 * MongoDB aggregations so disabled widgets incur zero database overhead.
 */
async function computeConfiguredMetrics({ tenantId = null, branchId = null, enabledKpis = [], reminderConfig = {} }) {
  const kpiSet = new Set(enabledKpis);
  const branchMatch = buildScopeMatch(tenantId, branchId);
  const w = getDateWindows();

  const needsMembershipAgg = [
    'todayMembershipCount',
    'weekMembershipCount',
    'monthMembershipCount',
    'activeMemberCount',
    'inactiveMemberCount',
    'membershipExpiryCount',
    'todayPlanExpiry',
    'weekPlanExpiry',
    'monthPlanExpiry',
  ].some((k) => kpiSet.has(k));

  const needsClientProfileCount = [
    'totalMemberCount',
    'inactiveMemberCount',
  ].some((k) => kpiSet.has(k));

  const needsUserAgg = kpiSet.has('activeStaffCount');

  const needsInvoiceAgg = [
    'todayNewMembershipCount',
    'weekNewMembershipCount',
    'monthNewMembershipCount',
    'todayRenewalMembershipCount',
    'weekRenewalMembershipCount',
    'monthRenewalMembershipCount',
    'todayPendingCollection',
    'weekPendingCollection',
    'monthPendingCollection',
    'pendingBalance',
  ].some((k) => kpiSet.has(k));

  const needsPaymentAgg = [
    'todayCollection',
    'weekCollection',
    'monthCollection',
    'todayCollectionCount',
    'weekCollectionCount',
    'monthCollectionCount',
  ].some((k) => kpiSet.has(k));

  const needsAttendanceAgg = ['presentMemberCount', 'presentStaffCount'].some((k) => kpiSet.has(k));

  const needsEnquiryAgg = [
    'todayLeadCount',
    'weekLeadCount',
    'monthLeadCount',
    'leadReminderCount',
  ].some((k) => kpiSet.has(k));

  const needsEmployeeCount = kpiSet.has('activeStaffCount');

  const tasks = {};

  if (needsMembershipAgg) {
    const facets = {};
    if (kpiSet.has('todayMembershipCount')) {
      facets.todayMembershipCount = [
        { $match: { createdAt: { $gte: w.startOfToday, $lte: w.endOfToday } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('weekMembershipCount')) {
      facets.weekMembershipCount = [
        { $match: { createdAt: { $gte: w.startOfWeek, $lte: w.endOfWeek } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('monthMembershipCount')) {
      facets.monthMembershipCount = [
        { $match: { createdAt: { $gte: w.startOfMonth, $lte: w.endOfMonth } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('activeMemberCount') || kpiSet.has('inactiveMemberCount') || kpiSet.has('membershipExpiryCount')) {
      facets.activeMemberUsers = [
        {
          $match: {
            $or: [{ clientProfileId: { $ne: null } }, { userId: { $ne: null } }],
            status: 'ACTIVE',
            'reversal.isReversed': { $ne: true },
            startDate: { $lte: w.endOfToday },
            expiryDate: { $gte: w.now },
          },
        },
        { $group: { _id: { $ifNull: ['$clientProfileId', '$userId'] } } },
      ];
    }
    if (kpiSet.has('membershipExpiryCount')) {
      facets.expiredUsers = [
        {
          $match: {
            'reversal.isReversed': { $ne: true },
            status: { $nin: ['CANCELLED', 'FROZEN', 'PAUSED'] },
            $and: [
              { $or: [{ clientProfileId: { $ne: null } }, { userId: { $ne: null } }] },
              { $or: [{ status: 'EXPIRED' }, { expiryDate: { $lt: w.now } }] },
            ],
          },
        },
        { $group: { _id: { $ifNull: ['$clientProfileId', '$userId'] } } },
      ];
    }
    if (kpiSet.has('todayPlanExpiry')) {
      facets.todayPlanExpiry = [
        { $match: { status: 'ACTIVE', expiryDate: { $gte: w.startOfToday, $lte: w.endOfToday } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('weekPlanExpiry')) {
      facets.weekPlanExpiry = [
        { $match: { status: 'ACTIVE', expiryDate: { $gte: w.startOfWeek, $lte: w.endOfWeek } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('monthPlanExpiry')) {
      facets.monthPlanExpiry = [
        { $match: { status: 'ACTIVE', expiryDate: { $gte: w.startOfMonth, $lte: w.endOfMonth } } },
        { $count: 'count' },
      ];
    }

    const { getOperationalMemberScope } = require('./memberStatsService');
    const metricMemberScope = await getOperationalMemberScope({
      tenantId: branchMatch?.tenantId || null,
      branchId: branchMatch?.branchId || null,
    });
    const metricOwnerMatch =
      metricMemberScope.validUserIds.length > 0 || metricMemberScope.validProfileIds.length > 0
        ? {
            $or: [
              ...(metricMemberScope.validUserIds.length > 0 ? [{ userId: { $in: metricMemberScope.validUserIds } }] : []),
              ...(metricMemberScope.validProfileIds.length > 0 ? [{ clientProfileId: { $in: metricMemberScope.validProfileIds } }] : []),
            ],
          }
        : { _id: null };

    tasks.membership = Membership.aggregate([
      { $match: { ...branchMatch, ...metricOwnerMatch } },
      { $project: { clientProfileId: 1, userId: 1, status: 1, startDate: 1, expiryDate: 1, createdAt: 1 } },
      { $facet: facets },
    ]);
  }

  if (needsClientProfileCount) {
    tasks.totalClientProfiles = ClientProfile.countDocuments({ ...branchMatch, isDeleted: { $ne: true } });
  }

  if (needsUserAgg) {
    const facets = {};
    if (kpiSet.has('activeStaffCount')) {
      facets.activeTrainers = [{ $match: { role: 'TRAINER', status: 'ACTIVE' } }, { $count: 'count' }];
    }
    tasks.users = User.aggregate([
      { $match: { ...branchMatch, role: 'TRAINER' } },
      { $project: { role: 1, status: 1 } },
      { $facet: facets },
    ]);
  }

  if (needsEmployeeCount) {
    tasks.activeEmployees = Employee.countDocuments({ ...branchMatch, employmentStatus: 'ACTIVE' });
  }

  if (needsInvoiceAgg) {
    const facets = {};
    if (kpiSet.has('todayNewMembershipCount')) {
      facets.todayNewMembershipCount = [
        { $match: { category: 'MEMBERSHIP_PURCHASE', createdAt: { $gte: w.startOfToday, $lte: w.endOfToday } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('weekNewMembershipCount')) {
      facets.weekNewMembershipCount = [
        { $match: { category: 'MEMBERSHIP_PURCHASE', createdAt: { $gte: w.startOfWeek, $lte: w.endOfWeek } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('monthNewMembershipCount')) {
      facets.monthNewMembershipCount = [
        { $match: { category: 'MEMBERSHIP_PURCHASE', createdAt: { $gte: w.startOfMonth, $lte: w.endOfMonth } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('todayRenewalMembershipCount')) {
      facets.todayRenewalMembershipCount = [
        { $match: { category: 'MEMBERSHIP_RENEWAL', createdAt: { $gte: w.startOfToday, $lte: w.endOfToday } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('weekRenewalMembershipCount')) {
      facets.weekRenewalMembershipCount = [
        { $match: { category: 'MEMBERSHIP_RENEWAL', createdAt: { $gte: w.startOfWeek, $lte: w.endOfWeek } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('monthRenewalMembershipCount')) {
      facets.monthRenewalMembershipCount = [
        { $match: { category: 'MEMBERSHIP_RENEWAL', createdAt: { $gte: w.startOfMonth, $lte: w.endOfMonth } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('todayPendingCollection')) {
      facets.todayPendingCollection = [
        {
          $match: {
            status: { $in: ['PENDING', 'PARTIALLY_PAID'] },
            createdAt: { $gte: w.startOfToday, $lte: w.endOfToday },
          },
        },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$balanceAmount', 0] } } } },
      ];
    }
    if (kpiSet.has('weekPendingCollection')) {
      facets.weekPendingCollection = [
        {
          $match: {
            status: { $in: ['PENDING', 'PARTIALLY_PAID'] },
            createdAt: { $gte: w.startOfWeek, $lte: w.endOfWeek },
          },
        },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$balanceAmount', 0] } } } },
      ];
    }
    if (kpiSet.has('monthPendingCollection')) {
      facets.monthPendingCollection = [
        {
          $match: {
            status: { $in: ['PENDING', 'PARTIALLY_PAID'] },
            createdAt: { $gte: w.startOfMonth, $lte: w.endOfMonth },
          },
        },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$balanceAmount', 0] } } } },
      ];
    }
    if (kpiSet.has('pendingBalance')) {
      facets.pendingBalance = [
        { $match: { status: { $in: ['PENDING', 'PARTIALLY_PAID'] } } },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$balanceAmount', 0] } } } },
      ];
    }

    tasks.invoices = Invoice.aggregate([
      { $match: branchMatch },
      { $project: { category: 1, status: 1, balanceAmount: 1, createdAt: 1 } },
      { $facet: facets },
    ]);
  }

  if (needsPaymentAgg) {
    const facets = {};
    if (kpiSet.has('todayCollection') || kpiSet.has('todayCollectionCount')) {
      facets.today = [
        { $match: { status: 'PAID', date: { $gte: w.startOfToday, $lte: w.endOfToday } } },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } }, count: { $sum: 1 } } },
      ];
    }
    if (kpiSet.has('weekCollection') || kpiSet.has('weekCollectionCount')) {
      facets.week = [
        { $match: { status: 'PAID', date: { $gte: w.startOfWeek, $lte: w.endOfWeek } } },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } }, count: { $sum: 1 } } },
      ];
    }
    if (kpiSet.has('monthCollection') || kpiSet.has('monthCollectionCount')) {
      facets.month = [
        { $match: { status: 'PAID', date: { $gte: w.startOfMonth, $lte: w.endOfMonth } } },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } }, count: { $sum: 1 } } },
      ];
    }

    tasks.payments = Payment.aggregate([
      { $match: { ...branchMatch, status: 'PAID', date: { $gte: w.startOfMonth } } },
      { $project: { amount: 1, date: 1, status: 1 } },
      { $facet: facets },
    ]);
  }

  if (needsAttendanceAgg) {
    const facets = {};
    if (kpiSet.has('presentMemberCount')) {
      facets.presentMemberCount = [
        {
          $match: {
            $and: [
              { $or: [{ subjectType: 'CLIENT' }, { subjectType: { $exists: false } }] },
              { $or: [{ eventType: 'CHECK_IN' }, { eventType: { $exists: false } }, { eventType: 'UNKNOWN' }] },
            ],
          },
        },
        { $group: { _id: { $ifNull: ['$clientProfileId', { $ifNull: ['$userId', '$_id'] }] } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('presentStaffCount')) {
      facets.presentStaffCount = [
        { $match: { subjectType: { $in: ['EMPLOYEE', 'TRAINER'] } } },
        { $group: { _id: { $ifNull: ['$employeeId', { $ifNull: ['$trainerProfileId', { $ifNull: ['$userId', '$_id'] }] }] } } },
        { $count: 'count' },
      ];
    }
    tasks.attendance = Attendance.aggregate([
      { $match: { ...branchMatch, date: { $gte: w.startOfToday, $lte: w.endOfToday } } },
      { $project: { subjectType: 1, eventType: 1, clientProfileId: 1, userId: 1, employeeId: 1, trainerProfileId: 1 } },
      { $facet: facets },
    ]);
  }

  if (needsEnquiryAgg) {
    const facets = {};
    if (kpiSet.has('todayLeadCount')) {
      facets.todayLeadCount = [
        { $match: { createdAt: { $gte: w.startOfToday, $lte: w.endOfToday } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('weekLeadCount')) {
      facets.weekLeadCount = [
        { $match: { createdAt: { $gte: w.startOfWeek, $lte: w.endOfWeek } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('monthLeadCount')) {
      facets.monthLeadCount = [
        { $match: { createdAt: { $gte: w.startOfMonth, $lte: w.endOfMonth } } },
        { $count: 'count' },
      ];
    }
    if (kpiSet.has('leadReminderCount')) {
      facets.leadReminderCount = [
        {
          $match: {
            status: { $in: ['NEW', 'CONTACTED', 'VISIT_SCHEDULED'] },
            $or: [{ followUpDate: { $lte: w.endOfToday } }, { followUpDate: null }],
          },
        },
        { $count: 'count' },
      ];
    }

    tasks.enquiries = Enquiry.aggregate([
      { $match: branchMatch },
      { $project: { status: 1, followUpDate: 1, createdAt: 1 } },
      { $facet: facets },
    ]);
  }

  // Reminder Lists (only query enabled lists, bounded by limit)
  const reminderTasks = {};
  const rCfg = reminderConfig || {};

  if (rCfg.membershipExpiry?.enabled) {
    const limit = rCfg.membershipExpiry.limit || 10;
    const until = new Date(w.now.getTime() + (rCfg.membershipExpiry.daysBefore ?? 10) * 86400000);
    reminderTasks.membershipExpiry = Membership.find({
      ...branchMatch,
      status: 'ACTIVE',
      expiryDate: { $gte: w.startOfToday, $lte: until },
    })
      .sort({ expiryDate: 1 })
      .limit(limit)
      .select('userId clientProfileId branchId expiryDate planName status')
      .populate('userId', 'name phone email')
      .populate('clientProfileId', 'name clientId legacyMemberId phone email')
      .populate('branchId', 'city name')
      .lean();
  }

  if (rCfg.membershipExpiry7?.enabled) {
    const limit = rCfg.membershipExpiry7.limit || 10;
    const until = new Date(w.now.getTime() + (rCfg.membershipExpiry7.daysBefore ?? 7) * 86400000);
    reminderTasks.membershipExpiry7 = Membership.find({
      ...branchMatch,
      status: 'ACTIVE',
      expiryDate: { $gte: w.startOfToday, $lte: until },
    })
      .sort({ expiryDate: 1 })
      .limit(limit)
      .select('userId clientProfileId branchId expiryDate planName status')
      .populate('userId', 'name phone email')
      .populate('clientProfileId', 'name clientId legacyMemberId phone email')
      .populate('branchId', 'city name')
      .lean();
  }

  if (rCfg.pendingBalanceReminder?.enabled) {
    const limit = rCfg.pendingBalanceReminder.limit || 10;
    const until = new Date(w.endOfToday.getTime() + (rCfg.pendingBalanceReminder.daysBefore ?? 10) * 86400000);
    reminderTasks.pendingBalanceReminder = Invoice.find({
      ...branchMatch,
      status: { $in: ['PENDING', 'PARTIALLY_PAID'] },
      balanceAmount: { $gt: 0 },
      $or: [{ dueDate: { $gte: w.startOfToday, $lte: until } }, { dueDate: null }],
    })
      .sort({ dueDate: 1, createdAt: -1 })
      .limit(limit)
      .select('invoiceNumber clientId clientProfileId branchId balanceAmount totalAmount dueDate category description')
      .populate('clientId', 'name phone')
      .populate('clientProfileId', 'name phone')
      .populate('branchId', 'city')
      .lean();
  }

  if (rCfg.pendingBalanceOverdue?.enabled) {
    const limit = rCfg.pendingBalanceOverdue.limit || 10;
    const daysAfter = rCfg.pendingBalanceOverdue.daysAfter ?? 10;
    const overdueQuery = {
      ...branchMatch,
      status: { $in: ['PENDING', 'PARTIALLY_PAID'] },
      balanceAmount: { $gt: 0 },
      dueDate: { $lt: w.startOfToday },
    };
    if (daysAfter > 0) {
      overdueQuery.dueDate.$gte = new Date(w.startOfToday.getTime() - daysAfter * 86400000);
    }
    reminderTasks.pendingBalanceOverdue = Invoice.find(overdueQuery)
      .sort({ dueDate: -1 })
      .limit(limit)
      .select('invoiceNumber clientId clientProfileId branchId balanceAmount totalAmount dueDate category description')
      .populate('clientId', 'name phone')
      .populate('clientProfileId', 'name phone')
      .populate('branchId', 'city')
      .lean();
  }

  if (rCfg.storePendingBalanceUpcomingReminder?.enabled) {
    const limit = rCfg.storePendingBalanceUpcomingReminder.limit || 10;
    const until = new Date(
      w.endOfToday.getTime() + (rCfg.storePendingBalanceUpcomingReminder.daysBefore ?? 10) * 86400000
    );
    reminderTasks.storePendingBalanceUpcomingReminder = Invoice.find({
      ...branchMatch,
      category: 'OTHER_SERVICE',
      status: { $in: ['PENDING', 'PARTIALLY_PAID'] },
      balanceAmount: { $gt: 0 },
      $or: [{ dueDate: { $gte: w.startOfToday, $lte: until } }, { dueDate: null }],
    })
      .sort({ dueDate: 1, createdAt: -1 })
      .limit(limit)
      .select('invoiceNumber clientId clientProfileId branchId balanceAmount totalAmount dueDate description')
      .populate('clientId', 'name phone')
      .populate('clientProfileId', 'name phone')
      .populate('branchId', 'city')
      .lean();
  }

  if (rCfg.storePendingBalanceOverdueReminder?.enabled) {
    const limit = rCfg.storePendingBalanceOverdueReminder.limit || 10;
    const daysAfter = rCfg.storePendingBalanceOverdueReminder.daysAfter ?? 10;
    const storeOverdueQuery = {
      ...branchMatch,
      category: 'OTHER_SERVICE',
      status: { $in: ['PENDING', 'PARTIALLY_PAID'] },
      balanceAmount: { $gt: 0 },
      dueDate: { $lt: w.startOfToday },
    };
    if (daysAfter > 0) {
      storeOverdueQuery.dueDate.$gte = new Date(w.startOfToday.getTime() - daysAfter * 86400000);
    }
    reminderTasks.storePendingBalanceOverdueReminder = Invoice.find(storeOverdueQuery)
      .sort({ dueDate: -1 })
      .limit(limit)
      .select('invoiceNumber clientId clientProfileId branchId balanceAmount totalAmount dueDate description')
      .populate('clientId', 'name phone')
      .populate('clientProfileId', 'name phone')
      .populate('branchId', 'city')
      .lean();
  }

  if (rCfg.memberBirthday?.enabled) {
    const limit = rCfg.memberBirthday.limit || 10;
    const pairs = getMonthDayWindowSet(rCfg.memberBirthday.daysBefore ?? 1);
    reminderTasks.memberBirthday = ClientProfile.aggregate([
      { $match: { ...branchMatch, status: 'ACTIVE', dateOfBirth: { $ne: null } } },
      {
        $addFields: {
          dobMonth: { $month: { date: '$dateOfBirth', timezone: IST_TIMEZONE } },
          dobDay: { $dayOfMonth: { date: '$dateOfBirth', timezone: IST_TIMEZONE } },
        },
      },
      {
        $match: {
          $or: pairs.map((p) => ({ dobMonth: p.month, dobDay: p.day })),
        },
      },
      { $limit: limit },
      { $project: { name: 1, phone: 1, dateOfBirth: 1, branchId: 1 } },
    ]);
  }

  if (rCfg.memberAnniversary?.enabled) {
    const limit = rCfg.memberAnniversary.limit || 10;
    const pairs = getMonthDayWindowSet(rCfg.memberAnniversary.daysBefore ?? 1);
    reminderTasks.memberAnniversary = ClientProfile.aggregate([
      {
        $match: {
          ...branchMatch,
          status: 'ACTIVE',
          joiningDate: { $ne: null, $lt: w.startOfToday },
        },
      },
      {
        $addFields: {
          joinMonth: { $month: { date: '$joiningDate', timezone: IST_TIMEZONE } },
          joinDay: { $dayOfMonth: { date: '$joiningDate', timezone: IST_TIMEZONE } },
        },
      },
      {
        $match: {
          $or: pairs.map((p) => ({ joinMonth: p.month, joinDay: p.day })),
        },
      },
      { $limit: limit },
      { $project: { name: 1, phone: 1, joiningDate: 1, branchId: 1 } },
    ]);
  }

  if (rCfg.memberReminder?.enabled) {
    const limit = rCfg.memberReminder.limit || 10;
    const since = new Date(w.startOfToday.getTime() - Math.max(1, rCfg.memberReminder.daysBefore ?? 1) * 86400000);
    reminderTasks.memberReminder = Notification.find({
      ...(branchMatch.tenantId ? { tenantId: branchMatch.tenantId } : {}),
      category: { $in: ['MEMBERSHIP', 'PAYMENT', 'PAYMENTS', 'TRAINER'] },
      createdAt: { $gte: since },
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('title message category userId createdAt')
      .populate('userId', 'name phone')
      .lean();
  }

  if (rCfg.generalReminder?.enabled) {
    const limit = rCfg.generalReminder.limit || 10;
    const since = new Date(w.startOfToday.getTime() - Math.max(1, rCfg.generalReminder.daysBefore ?? 1) * 86400000);
    reminderTasks.generalReminder = Notification.find({
      ...(branchMatch.tenantId ? { tenantId: branchMatch.tenantId } : {}),
      category: { $in: ['ANNOUNCEMENT', 'SYSTEM'] },
      createdAt: { $gte: since },
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('title message category createdAt')
      .lean();
  }

  if (rCfg.leadReminder?.enabled) {
    const limit = rCfg.leadReminder.limit || 10;
    const until = new Date(w.endOfToday.getTime() + (rCfg.leadReminder.daysBefore ?? 10) * 86400000);
    reminderTasks.leadReminder = Enquiry.find({
      ...branchMatch,
      status: { $in: ['NEW', 'CONTACTED', 'VISIT_SCHEDULED'] },
      $or: [{ followUpDate: { $lte: until } }, { followUpDate: null }],
    })
      .sort({ followUpDate: 1, createdAt: -1 })
      .limit(limit)
      .select('name phone status followUpDate fitnessGoal branchId createdAt')
      .populate('branchId', 'city')
      .lean();
  }

  const allEntries = [...Object.entries(tasks), ...Object.entries(reminderTasks)];
  const resolvedValues = await Promise.all(allEntries.map(([, p]) => p));
  const results = {};
  allEntries.forEach(([key], idx) => {
    results[key] = resolvedValues[idx];
  });

  // Extract requested KPI values
  const values = {};
  const mFacet = results.membership?.[0] || {};
  const uFacet = results.users?.[0] || {};
  const iFacet = results.invoices?.[0] || {};
  const pFacet = results.payments?.[0] || {};
  const aFacet = results.attendance?.[0] || {};
  const eFacet = results.enquiries?.[0] || {};

  const activeUserIds = (mFacet.activeMemberUsers || []).map((x) => x._id).filter(Boolean);
  const activeUserSet = new Set(activeUserIds.map((id) => String(id)));
  const totalClients = results.totalClientProfiles || 0;

  if (kpiSet.has('todayMembershipCount')) values.todayMembershipCount = mFacet.todayMembershipCount?.[0]?.count || 0;
  if (kpiSet.has('weekMembershipCount')) values.weekMembershipCount = mFacet.weekMembershipCount?.[0]?.count || 0;
  if (kpiSet.has('monthMembershipCount')) values.monthMembershipCount = mFacet.monthMembershipCount?.[0]?.count || 0;

  if (kpiSet.has('todayNewMembershipCount')) values.todayNewMembershipCount = iFacet.todayNewMembershipCount?.[0]?.count || 0;
  if (kpiSet.has('weekNewMembershipCount')) values.weekNewMembershipCount = iFacet.weekNewMembershipCount?.[0]?.count || 0;
  if (kpiSet.has('monthNewMembershipCount')) values.monthNewMembershipCount = iFacet.monthNewMembershipCount?.[0]?.count || 0;

  if (kpiSet.has('todayRenewalMembershipCount')) values.todayRenewalMembershipCount = iFacet.todayRenewalMembershipCount?.[0]?.count || 0;
  if (kpiSet.has('weekRenewalMembershipCount')) values.weekRenewalMembershipCount = iFacet.weekRenewalMembershipCount?.[0]?.count || 0;
  if (kpiSet.has('monthRenewalMembershipCount')) values.monthRenewalMembershipCount = iFacet.monthRenewalMembershipCount?.[0]?.count || 0;

  if (kpiSet.has('activeMemberCount')) values.activeMemberCount = activeUserIds.length;
  if (kpiSet.has('inactiveMemberCount')) values.inactiveMemberCount = Math.max(0, totalClients - activeUserIds.length);
  if (kpiSet.has('presentMemberCount')) values.presentMemberCount = aFacet.presentMemberCount?.[0]?.count || 0;
  if (kpiSet.has('totalMemberCount')) values.totalMemberCount = totalClients;
  if (kpiSet.has('membershipExpiryCount')) {
    const expiredIds = (mFacet.expiredUsers || []).map((x) => x._id).filter(Boolean);
    values.membershipExpiryCount = expiredIds.filter((id) => !activeUserSet.has(String(id))).length;
  }
  if (kpiSet.has('todayPlanExpiry')) values.todayPlanExpiry = mFacet.todayPlanExpiry?.[0]?.count || 0;
  if (kpiSet.has('weekPlanExpiry')) values.weekPlanExpiry = mFacet.weekPlanExpiry?.[0]?.count || 0;
  if (kpiSet.has('monthPlanExpiry')) values.monthPlanExpiry = mFacet.monthPlanExpiry?.[0]?.count || 0;

  if (kpiSet.has('todayCollection')) values.todayCollection = pFacet.today?.[0]?.total || 0;
  if (kpiSet.has('weekCollection')) values.weekCollection = pFacet.week?.[0]?.total || 0;
  if (kpiSet.has('monthCollection')) values.monthCollection = pFacet.month?.[0]?.total || 0;
  if (kpiSet.has('todayCollectionCount')) values.todayCollectionCount = pFacet.today?.[0]?.count || 0;
  if (kpiSet.has('weekCollectionCount')) values.weekCollectionCount = pFacet.week?.[0]?.count || 0;
  if (kpiSet.has('monthCollectionCount')) values.monthCollectionCount = pFacet.month?.[0]?.count || 0;

  if (kpiSet.has('todayPendingCollection')) values.todayPendingCollection = iFacet.todayPendingCollection?.[0]?.total || 0;
  if (kpiSet.has('weekPendingCollection')) values.weekPendingCollection = iFacet.weekPendingCollection?.[0]?.total || 0;
  if (kpiSet.has('monthPendingCollection')) values.monthPendingCollection = iFacet.monthPendingCollection?.[0]?.total || 0;
  if (kpiSet.has('pendingBalance')) values.pendingBalance = iFacet.pendingBalance?.[0]?.total || 0;

  if (kpiSet.has('todayLeadCount')) values.todayLeadCount = eFacet.todayLeadCount?.[0]?.count || 0;
  if (kpiSet.has('weekLeadCount')) values.weekLeadCount = eFacet.weekLeadCount?.[0]?.count || 0;
  if (kpiSet.has('monthLeadCount')) values.monthLeadCount = eFacet.monthLeadCount?.[0]?.count || 0;
  if (kpiSet.has('leadReminderCount')) values.leadReminderCount = eFacet.leadReminderCount?.[0]?.count || 0;

  if (kpiSet.has('presentStaffCount')) values.presentStaffCount = aFacet.presentStaffCount?.[0]?.count || 0;
  if (kpiSet.has('activeStaffCount')) {
    const activeTrainers = uFacet.activeTrainers?.[0]?.count || 0;
    const activeEmployees = results.activeEmployees || 0;
    values.activeStaffCount = activeTrainers + activeEmployees;
  }

  // Extract reminder lists
  const reminders = {};
  for (const key of Object.keys(reminderTasks)) {
    reminders[key] = results[key] || [];
  }

  return { values, reminders };
}

module.exports = {
  computeConfiguredMetrics,
};
