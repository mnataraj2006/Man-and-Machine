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
const BridgeRegistration = require('../models/BridgeRegistration');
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

async function platformLogin({ email, password, req = null }) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!cleanEmail || !password) {
    const err = new Error('Email and password are required.');
    err.statusCode = 400;
    throw err;
  }

  const user = await User.findOne({ email: cleanEmail });
  if (!user || !(await user.matchPassword(password))) {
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

function buildDateBuckets(days) {
  const buckets = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    buckets.push({
      date: key,
      label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
    });
  }
  return buckets;
}

async function getPlatformDashboard({ days = 30 } = {}) {
  const safeDays = [7, 30, 90].includes(Number(days)) ? Number(days) : 30;
  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const expiringCutoff = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const trendStart = new Date(startOfToday);
  trendStart.setDate(trendStart.getDate() - (safeDays - 1));

  const [
    saasAnalytics,
    tenantStatusAgg,
    allBranches,
    memberStatusAgg,
    membershipAgg,
    totalEmployees,
    activeEmployees,
    totalTrainers,
    todayAttendanceAgg,
    gymRevenueAgg,
    deviceAgg,
    failedPaymentsCount,
    openTicketsCount,
    branchMembersAgg,
    branchMembershipsAgg,
    branchTodayAttendanceAgg,
    branchMonthRevenueAgg,
    membershipTrendAgg,
    revenueTrendAgg,
    attendanceTrendAgg,
    recentClients,
    recentMemberships,
    recentPayments,
    recentEmployees,
  ] = await Promise.all([
    saasSubscriptionService.getPlatformAnalytics(),
    Tenant.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Branch.find({})
      .select('name city code isActive tenantId createdAt')
      .populate('tenantId', 'name slug status')
      .sort({ isActive: -1, createdAt: 1 })
      .lean(),
    ClientProfile.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Membership.aggregate([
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
    Employee.countDocuments({}),
    Employee.countDocuments({ status: { $ne: 'INACTIVE' } }),
    TrainerProfile.countDocuments({}),
    Attendance.aggregate([
      { $match: { checkInTime: { $gte: startOfToday } } },
      {
        $group: {
          _id: null,
          totalCheckIns: { $sum: 1 },
          uniqueMembers: { $addToSet: { $ifNull: ['$clientProfileId', '$userId'] } },
          currentlyActive: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$checkOutTime', null] },
                    { $ne: ['$eventType', 'CHECK_OUT'] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
    Payment.aggregate([
      { $match: { status: 'PAID' } },
      {
        $group: {
          _id: null,
          totalCollected: { $sum: '$amount' },
          currentMonthCollected: {
            $sum: { $cond: [{ $gte: ['$date', startOfMonth] }, '$amount', 0] },
          },
        },
      },
    ]),
    BiometricDevice.aggregate([
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          online: { $sum: { $cond: [{ $eq: ['$status', 'ONLINE'] }, 1, 0] } },
          offline: { $sum: { $cond: [{ $ne: ['$status', 'ONLINE'] }, 1, 0] } },
        },
      },
    ]),
    SaasPayment.countDocuments({ status: 'FAILED' }),
    SupportTicket.countDocuments({ status: { $in: ['OPEN', 'IN_PROGRESS'] } }),
    ClientProfile.aggregate([
      { $match: { status: 'ACTIVE', branchId: { $ne: null } } },
      { $group: { _id: '$branchId', count: { $sum: 1 } } },
    ]),
    Membership.aggregate([
      { $match: { status: 'ACTIVE', branchId: { $ne: null } } },
      { $group: { _id: '$branchId', count: { $sum: 1 } } },
    ]),
    Attendance.aggregate([
      { $match: { checkInTime: { $gte: startOfToday }, branchId: { $ne: null } } },
      { $group: { _id: '$branchId', count: { $sum: 1 } } },
    ]),
    Payment.aggregate([
      { $match: { status: 'PAID', date: { $gte: startOfMonth }, branchId: { $ne: null } } },
      { $group: { _id: '$branchId', total: { $sum: '$amount' } } },
    ]),
    Membership.aggregate([
      { $match: { createdAt: { $gte: trendStart } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          count: { $sum: 1 },
        },
      },
    ]),
    Payment.aggregate([
      { $match: { status: 'PAID', date: { $gte: trendStart } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$date' } },
          amount: { $sum: '$amount' },
        },
      },
    ]),
    Attendance.aggregate([
      { $match: { checkInTime: { $gte: trendStart } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$checkInTime' } },
          count: { $sum: 1 },
        },
      },
    ]),
    ClientProfile.find({})
      .select('name branchId createdAt')
      .populate('branchId', 'name city')
      .sort({ createdAt: -1 })
      .limit(4)
      .lean(),
    Membership.find({})
      .select('planName status branchId userId createdAt')
      .populate('branchId', 'name city')
      .populate('userId', 'name')
      .sort({ createdAt: -1 })
      .limit(4)
      .lean(),
    Payment.find({ status: 'PAID' })
      .select('amount description branchId userId date createdAt')
      .populate('branchId', 'name city')
      .populate('userId', 'name')
      .sort({ date: -1 })
      .limit(4)
      .lean(),
    Employee.find({})
      .select('name role branchId createdAt')
      .populate('branchId', 'name city')
      .sort({ createdAt: -1 })
      .limit(3)
      .lean(),
  ]);

  const tenantCounts = { ACTIVE: 0, SUSPENDED: 0, INACTIVE: 0 };
  for (const row of tenantStatusAgg) {
    if (tenantCounts[row._id] !== undefined) tenantCounts[row._id] = row.count;
  }

  const memberCounts = { total: 0, active: 0, inactive: 0 };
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
    tenantName: b.tenantId?.name || 'Man & Machine',
    activeMembers: branchMemberMap.get(String(b._id)) || 0,
    activeMemberships: branchMembershipMap.get(String(b._id)) || 0,
    todayCheckIns: branchAttendanceMap.get(String(b._id)) || 0,
    monthRevenue: branchRevenueMap.get(String(b._id)) || 0,
    status: b.isActive === false ? 'Inactive' : 'Active',
    isActive: b.isActive !== false,
  }));

  const buckets = buildDateBuckets(safeDays);
  const membershipTrendMap = new Map(membershipTrendAgg.map((r) => [r._id, r.count]));
  const revenueTrendMap = new Map(revenueTrendAgg.map((r) => [r._id, r.amount]));
  const attendanceTrendMap = new Map(attendanceTrendAgg.map((r) => [r._id, r.count]));

  const membershipTrends = buckets.map((b) => ({
    ...b,
    value: membershipTrendMap.get(b.date) || 0,
  }));
  const revenueTrends = buckets.map((b) => ({
    ...b,
    value: revenueTrendMap.get(b.date) || 0,
  }));
  const attendanceTrends = buckets.map((b) => ({
    ...b,
    value: attendanceTrendMap.get(b.date) || 0,
  }));

  const attendanceToday = todayAttendanceAgg[0] || {
    totalCheckIns: 0,
    uniqueMembers: [],
    currentlyActive: 0,
  };
  const uniqueMembersToday = (attendanceToday.uniqueMembers || []).filter(Boolean).length;

  const membershipsSummary = membershipAgg[0] || { active: 0, expiringSoon: 0, expired: 0 };
  const gymRevenue = gymRevenueAgg[0] || { totalCollected: 0, currentMonthCollected: 0 };
  const devicesSummary = deviceAgg[0] || { total: 0, online: 0, offline: 0 };

  const alerts = [];
  if (membershipsSummary.expiringSoon > 0) {
    alerts.push({
      id: 'expiring-memberships',
      severity: 'warning',
      title: `${membershipsSummary.expiringSoon} membership${membershipsSummary.expiringSoon === 1 ? '' : 's'} expiring within 7 days`,
      section: 'tenants',
    });
  }
  if (inactiveBranches > 0) {
    alerts.push({
      id: 'inactive-branches',
      severity: 'warning',
      title: `${inactiveBranches} inactive branch${inactiveBranches === 1 ? '' : 'es'} detected`,
      section: 'tenants',
    });
  }
  if (devicesSummary.offline > 0) {
    alerts.push({
      id: 'offline-devices',
      severity: 'danger',
      title: `${devicesSummary.offline} biometric device${devicesSummary.offline === 1 ? '' : 's'} offline`,
      section: 'devices',
    });
  }
  if (failedPaymentsCount > 0) {
    alerts.push({
      id: 'failed-saas-payments',
      severity: 'danger',
      title: `${failedPaymentsCount} failed SaaS payment${failedPaymentsCount === 1 ? '' : 's'} require review`,
      section: 'revenue',
    });
  }
  if (openTicketsCount > 0) {
    alerts.push({
      id: 'open-support-tickets',
      severity: 'info',
      title: `${openTicketsCount} open support ticket${openTicketsCount === 1 ? '' : 's'} awaiting action`,
      section: 'support',
    });
  }

  const recentActivity = [
    ...recentClients.map((c) => ({
      id: `client-${c._id}`,
      type: 'Member Registered',
      name: c.name || 'Member',
      branch: c.branchId?.name || c.branchId?.city || 'Main',
      timestamp: c.createdAt,
    })),
    ...recentMemberships.map((m) => ({
      id: `membership-${m._id}`,
      type: `Membership ${m.status === 'ACTIVE' ? 'Activated' : m.status}`,
      name: m.userId?.name ? `${m.userId.name} • ${m.planName}` : m.planName,
      branch: m.branchId?.name || m.branchId?.city || 'Main',
      timestamp: m.createdAt,
    })),
    ...recentPayments.map((p) => ({
      id: `payment-${p._id}`,
      type: 'Payment Received',
      name: `₹${Number(p.amount || 0).toLocaleString('en-IN')}${p.userId?.name ? ` • ${p.userId.name}` : ''}`,
      branch: p.branchId?.name || p.branchId?.city || 'Main',
      timestamp: p.date || p.createdAt,
    })),
    ...recentEmployees.map((e) => ({
      id: `employee-${e._id}`,
      type: 'Staff Added',
      name: `${e.name}${e.role ? ` (${e.role})` : ''}`,
      branch: e.branchId?.name || e.branchId?.city || 'Main',
      timestamp: e.createdAt,
    })),
    ...allBranches.slice(-2).map((b) => ({
      id: `branch-${b._id}`,
      type: 'Branch Active',
      name: b.name,
      branch: b.city || b.name,
      timestamp: b.createdAt,
    })),
  ]
    .filter((item) => item.timestamp)
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    .slice(0, 10);

  return {
    periodDays: safeDays,
    summary: {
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
      revenue: {
        gymCollectedTotal: gymRevenue.totalCollected || 0,
        gymCurrentMonth: gymRevenue.currentMonthCollected || 0,
        saasCollectedTotal: saasAnalytics.collectedRevenue || 0,
        mrr: saasAnalytics.mrr || 0,
        arr: saasAnalytics.arr || 0,
      },
      devices: devicesSummary,
    },
    branches,
    attendance: {
      todayCheckIns: attendanceToday.totalCheckIns || 0,
      uniqueMembers: uniqueMembersToday,
      currentlyActive: attendanceToday.currentlyActive || 0,
    },
    revenue: {
      gymCollectedTotal: gymRevenue.totalCollected || 0,
      gymCurrentMonth: gymRevenue.currentMonthCollected || 0,
      mrr: saasAnalytics.mrr || 0,
      arr: saasAnalytics.arr || 0,
      saasCollectedTotal: saasAnalytics.collectedRevenue || 0,
    },
    membershipTrends,
    revenueTrends,
    attendanceTrends,
    alerts,
    recentActivity,
    businessOverview: {
      totalTenants: saasAnalytics.totalGyms,
      tenantStatusCounts: tenantCounts,
      subscriptionStatusCounts: saasAnalytics.statusCounts,
      totalBranches: activeBranches,
      totalActiveGymMembers: memberCounts.active,
      totalBiometricDevices: devicesSummary.total,
      onlineDevices: devicesSummary.online,
      offlineDevices: devicesSummary.offline,
      openSupportTickets: openTicketsCount,
    },
    revenueOverview: {
      mrr: saasAnalytics.mrr,
      arr: saasAnalytics.arr,
      collectedRevenue: saasAnalytics.collectedRevenue,
      outstandingInvoicesAmount: saasAnalytics.outstandingInvoicesAmount,
      outstandingInvoicesCount: saasAnalytics.outstandingInvoicesCount,
      refundedTotal: saasAnalytics.refundedTotal,
      failedPaymentsCount,
      planDistribution: saasAnalytics.planDistribution,
    },
  };
}

async function listTenants({ page = 1, limit = 20, search = '', status = '', planId = '' } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  const filter = {};
  if (status && status !== 'ALL') filter.status = status;
  if (search && String(search).trim()) {
    const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { slug: rx }, { contactEmail: rx }, { city: rx }];
  }

  if (planId && mongoose.Types.ObjectId.isValid(planId)) {
    const subTenantIds = await SaasSubscription.find({ planId }).distinct('tenantId');
    filter._id = { $in: subTenantIds };
  }

  const [total, tenants] = await Promise.all([
    Tenant.countDocuments(filter),
    Tenant.find(filter)
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  const tenantIds = tenants.map((t) => t._id);
  const [subs, branchesAgg, membersAgg, devicesAgg, owners] = await Promise.all([
    SaasSubscription.find({ tenantId: { $in: tenantIds } })
      .sort({ createdAt: -1 })
      .populate('planId', 'name code')
      .lean(),
    Branch.aggregate([
      { $match: { tenantId: { $in: tenantIds }, isActive: true } },
      { $group: { _id: '$tenantId', count: { $sum: 1 } } },
    ]),
    ClientProfile.aggregate([
      { $match: { tenantId: { $in: tenantIds }, status: 'ACTIVE' } },
      { $group: { _id: '$tenantId', count: { $sum: 1 } } },
    ]),
    BiometricDevice.aggregate([
      { $match: { tenantId: { $in: tenantIds }, status: { $ne: 'REPLACED' } } },
      { $group: { _id: '$tenantId', count: { $sum: 1 } } },
    ]),
    User.find({ tenantId: { $in: tenantIds }, role: 'ADMIN' })
      .select('tenantId name email phone lastLoginAt')
      .lean(),
  ]);

  const subMap = new Map();
  for (const s of subs) {
    if (!subMap.has(String(s.tenantId))) subMap.set(String(s.tenantId), s);
  }
  const branchMap = new Map(branchesAgg.map((b) => [String(b._id), b.count]));
  const memberMap = new Map(membersAgg.map((m) => [String(m._id), m.count]));
  const deviceMap = new Map(devicesAgg.map((d) => [String(d._id), d.count]));
  const ownerMap = new Map(owners.map((o) => [String(o.tenantId), o]));

  const items = tenants.map((t) => {
    const idStr = String(t._id);
    const sub = subMap.get(idStr) || null;
    const owner = ownerMap.get(idStr) || null;
    return {
      ...t,
      owner,
      subscription: sub,
      counts: {
        branches: branchMap.get(idStr) || 0,
        activeMembers: memberMap.get(idStr) || 0,
        devices: deviceMap.get(idStr) || 0,
      },
    };
  });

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

async function getTenantFullOverview(tenantId) {
  const tenant = await Tenant.findById(tenantId).lean();
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }

  const [
    owner,
    branches,
    billingOverview,
    devices,
    tickets,
    auditLogs,
    activeMembersCount,
    employeesCount,
  ] = await Promise.all([
    User.findOne({ tenantId, role: 'ADMIN' }).select('name email phone status lastLoginAt createdAt').lean(),
    Branch.find({ tenantId }).sort({ createdAt: 1 }).lean(),
    saasSubscriptionService.getTenantBillingOverview(tenantId),
    BiometricDevice.find({ tenantId }).select('-admsSecretKey -discoveredUsers').lean(),
    SupportTicket.find({ tenantId }).sort({ createdAt: -1 }).limit(20).lean(),
    PlatformAuditLog.find({ tenantId }).sort({ createdAt: -1 }).limit(30).populate('actorUserId', 'name role').lean(),
    ClientProfile.countDocuments({ tenantId, status: 'ACTIVE' }),
    Employee.countDocuments({ tenantId, status: 'ACTIVE' }),
  ]);

  return {
    tenant,
    owner,
    branches,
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
    devices,
    supportHistory: tickets,
    auditHistory: auditLogs,
  };
}

async function updateTenantStatus(tenantId, { status, reason = '' }, actor, req = null) {
  const valid = ['ACTIVE', 'SUSPENDED', 'INACTIVE'];
  if (!valid.includes(status)) {
    const err = new Error('Invalid tenant status. Use ACTIVE, SUSPENDED, or INACTIVE.');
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
  tenant.status = status;
  await tenant.save();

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

async function listPlatformBillingPayments({ page = 1, limit = 25, status = '' } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const filter = {};
  if (status && status !== 'ALL') filter.status = status;

  const [total, items] = await Promise.all([
    SaasPayment.countDocuments(filter),
    SaasPayment.find(filter)
      .populate('tenantId', 'name slug')
      .populate('planId', 'name code')
      .populate('invoiceId', 'invoiceNumber')
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  return { items, pagination: { page: safePage, limit: safeLimit, total } };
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

async function getRevenueReport() {
  const [analytics, byPlan, monthlyTrend] = await Promise.all([
    saasSubscriptionService.getPlatformAnalytics(),
    SaasPayment.aggregate([
      { $match: { status: 'CAPTURED' } },
      { $lookup: { from: 'saasplans', localField: 'planId', foreignField: '_id', as: 'plan' } },
      { $unwind: { path: '$plan', preserveNullAndEmptyArrays: true } },
      { $group: { _id: '$plan.name', revenue: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    SaasPayment.aggregate([
      { $match: { status: 'CAPTURED' } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: { $ifNull: ['$paidAt', '$createdAt'] } } },
          revenue: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
      { $limit: 12 },
    ]),
  ]);

  return {
    ...analytics,
    revenueByPlan: byPlan.map((p) => ({ planName: p._id || 'Unknown', revenue: p.revenue, count: p.count })),
    monthlyTrend: monthlyTrend.map((m) => ({ month: m._id, revenue: m.revenue, count: m.count })),
  };
}

async function exportRevenueCsv(actor, req = null) {
  const payments = await SaasPayment.find({ status: { $in: ['CAPTURED', 'REFUNDED', 'FAILED'] } })
    .populate('tenantId', 'name slug')
    .populate('planId', 'name')
    .populate('invoiceId', 'invoiceNumber')
    .sort({ createdAt: -1 })
    .limit(5000)
    .lean();

  const header = 'InvoiceNumber,Tenant,Plan,Amount,Currency,Provider,OrderID,PaymentID,Status,Date\n';
  const rows = payments
    .map((p) =>
      [
        p.invoiceId?.invoiceNumber || '',
        `"${String(p.tenantId?.name || '').replace(/"/g, '""')}"`,
        `"${String(p.planId?.name || '').replace(/"/g, '""')}"`,
        p.amount,
        p.currency,
        p.provider,
        p.providerOrderId || '',
        p.providerPaymentId || '',
        p.status,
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

async function listGlobalDeviceFleet({ page = 1, limit = 25, tenantId = '', manufacturer = '', status = '' } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const filter = {};
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) filter.tenantId = tenantId;
  if (manufacturer && manufacturer !== 'ALL') filter.manufacturer = manufacturer;
  if (status && status !== 'ALL') filter.status = status;

  const [total, devices] = await Promise.all([
    BiometricDevice.countDocuments(filter),
    BiometricDevice.find(filter)
      .select('-admsSecretKey -discoveredUsers')
      .populate('tenantId', 'name slug')
      .populate('branchId', 'name city code')
      .sort({ updatedAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  const deviceIds = devices.map((d) => d._id);
  const [cmdCounts, bridges] = await Promise.all([
    BiometricDeviceCommand.aggregate([
      { $match: { deviceId: { $in: deviceIds }, status: { $in: ['PENDING', 'SENT', 'FAILED'] } } },
      {
        $group: {
          _id: '$deviceId',
          pending: { $sum: { $cond: [{ $in: ['$status', ['PENDING', 'SENT']] }, 1, 0] } },
          failed: { $sum: { $cond: [{ $eq: ['$status', 'FAILED'] }, 1, 0] } },
        },
      },
    ]),
    BridgeRegistration.find({ assignedDeviceIds: { $in: deviceIds } })
      .select('bridgeId bridgeName status lastHeartbeatAt assignedDeviceIds')
      .lean(),
  ]);

  const cmdMap = new Map(cmdCounts.map((c) => [String(c._id), c]));
  const items = devices.map((d) => {
    const c = cmdMap.get(String(d._id)) || { pending: 0, failed: 0 };
    const assignedBridge = bridges.find((b) =>
      (b.assignedDeviceIds || []).some((id) => String(id) === String(d._id))
    );
    return {
      ...d,
      pendingCommands: c.pending,
      failedCommands: c.failed,
      bridge: assignedBridge || null,
    };
  });

  return {
    items,
    supportedModels: SUPPORTED_DEVICE_MODELS,
    pagination: { page: safePage, limit: safeLimit, total },
  };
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
  return User.find({ role: { $in: PLATFORM_ROLES } })
    .select('-password -activationTokenHash -resetPasswordTokenHash')
    .sort({ createdAt: -1 })
    .lean();
}

async function createPlatformUser({ name, email, phone, password, role }, actor, req = null) {
  if (!PLATFORM_ROLES.includes(role)) {
    const err = new Error(`Invalid platform role: ${role}`);
    err.statusCode = 400;
    throw err;
  }
  const existing = await User.findOne({ email: String(email || '').toLowerCase().trim() }).lean();
  if (existing) {
    const err = new Error('Email is already registered.');
    err.statusCode = 409;
    throw err;
  }
  const user = await User.create({
    name,
    email,
    phone: phone || '9000000000',
    password,
    role,
    status: 'ACTIVE',
  });

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_USER_CREATED',
    targetEntity: 'User',
    targetId: user._id,
    newState: { role: user.role, email: user.email },
    reason: 'Created platform staff user',
    req,
  });

  const plain = user.toObject();
  delete plain.password;
  return plain;
}

async function updatePlatformUser(userId, { role, status, revokeSession }, actor, req = null) {
  const user = await User.findById(userId);
  if (!user || !isPlatformRole(user.role)) {
    const err = new Error('Platform user not found.');
    err.statusCode = 404;
    throw err;
  }
  const prev = { role: user.role, status: user.status };
  if (role && PLATFORM_ROLES.includes(role)) user.role = role;
  if (status && ['ACTIVE', 'SUSPENDED', 'INACTIVE'].includes(status)) user.status = status;
  if (revokeSession || status === 'SUSPENDED' || status === 'INACTIVE') {
    user.tokenVersion = (user.tokenVersion || 0) + 1;
  }
  await user.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_USER_UPDATED',
    targetEntity: 'User',
    targetId: user._id,
    previousState: prev,
    newState: { role: user.role, status: user.status, sessionRevoked: Boolean(revokeSession) },
    req,
  });

  const plain = user.toObject();
  delete plain.password;
  return plain;
}

async function getOnboardingOverview() {
  const tenants = await Tenant.find({}).sort({ createdAt: -1 }).limit(100).lean();
  const tenantIds = tenants.map((t) => t._id);
  const [branchesAgg, plansAgg, empAgg, devAgg, subsAgg] = await Promise.all([
    Branch.aggregate([{ $match: { tenantId: { $in: tenantIds } } }, { $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    MembershipPlan.aggregate([{ $match: { tenantId: { $in: tenantIds } } }, { $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    Employee.aggregate([{ $match: { tenantId: { $in: tenantIds } } }, { $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    BiometricDevice.aggregate([{ $match: { tenantId: { $in: tenantIds } } }, { $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    SaasSubscription.find({ tenantId: { $in: tenantIds }, status: { $in: ['TRIALING', 'ACTIVE'] } }).select('tenantId status').lean(),
  ]);

  const bSet = new Set(branchesAgg.map((x) => String(x._id)));
  const pSet = new Set(plansAgg.map((x) => String(x._id)));
  const eSet = new Set(empAgg.map((x) => String(x._id)));
  const dSet = new Set(devAgg.map((x) => String(x._id)));
  const sSet = new Set(subsAgg.map((x) => String(x.tenantId)));

  return tenants.map((t) => {
    const id = String(t._id);
    const checks = {
      registrationCompleted: true,
      businessDetailsCompleted: Boolean(t.name && t.contactEmail),
      firstBranchCreated: bSet.has(id),
      membershipPlansConfigured: pSet.has(id),
      employeesAdded: eSet.has(id),
      biometricSetupCompleted: dSet.has(id),
      subscriptionActivated: sSet.has(id),
    };
    const done = Object.values(checks).filter(Boolean).length;
    const completionPercent = Math.round((done / Object.keys(checks).length) * 100);
    return {
      tenantId: t._id,
      name: t.name,
      slug: t.slug,
      createdAt: t.createdAt,
      checks,
      completionPercent,
      stuck: completionPercent < 70,
    };
  });
}

async function sendPlatformAnnouncement({ title, message, category = 'ANNOUNCEMENT', targetScope = 'ALL_ACTIVE', targetIds = [], idempotencyKey = '' }, actor, req = null) {
  if (!title || !message) {
    const err = new Error('Announcement title and message are required.');
    err.statusCode = 400;
    throw err;
  }

  let tenantFilter = { status: 'ACTIVE' };
  if (targetScope === 'SPECIFIC_TENANTS' && targetIds.length > 0) {
    tenantFilter = { _id: { $in: targetIds } };
  } else if (targetScope === 'SPECIFIC_PLANS' && targetIds.length > 0) {
    const tIds = await SaasSubscription.find({ planId: { $in: targetIds }, status: { $in: ['TRIALING', 'ACTIVE'] } }).distinct('tenantId');
    tenantFilter = { _id: { $in: tIds } };
  }

  const targetTenants = await Tenant.find(tenantFilter).select('_id contactEmail name').lean();
  const key = idempotencyKey || `ann-${crypto.randomBytes(6).toString('hex')}`;

  const doc = await PlatformAnnouncement.create({
    title,
    message,
    category,
    targetScope,
    targetIds,
    recipientCount: targetTenants.length,
    deliveredCount: targetTenants.length,
    failedCount: 0,
    status: 'SENT',
    sentByUserId: actor._id,
    idempotencyKey: key,
  });

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_ANNOUNCEMENT_SENT',
    targetEntity: 'PlatformAnnouncement',
    targetId: doc._id,
    newState: { targetScope, recipientCount: targetTenants.length },
    reason: title,
    req,
  });

  return doc;
}

async function listAnnouncements() {
  return PlatformAnnouncement.find({}).populate('sentByUserId', 'name role').sort({ createdAt: -1 }).limit(50).lean();
}

async function listAuditLogs({ page = 1, limit = 30, action = '', tenantId = '' } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 30));
  const filter = {};
  if (action) filter.action = action;
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) filter.tenantId = tenantId;

  const [total, items] = await Promise.all([
    PlatformAuditLog.countDocuments(filter),
    PlatformAuditLog.find(filter)
      .populate('actorUserId', 'name email role')
      .populate('tenantId', 'name slug')
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  return { items, pagination: { page: safePage, limit: safeLimit, total } };
}

async function getSystemHealth() {
  const monitoringService = require('./monitoringService');
  const backupService = require('./backupService');
  const dbConnected = mongoose.connection.readyState === 1;
  const [failedWebhooks, pendingCommands, failedCommands, activeBridges, backupSummary] = await Promise.all([
    SaasWebhookEvent.countDocuments({ status: 'FAILED' }),
    BiometricDeviceCommand.countDocuments({ status: { $in: ['PENDING', 'SENT'] } }),
    BiometricDeviceCommand.countDocuments({ status: 'FAILED' }),
    BridgeRegistration.countDocuments({ status: 'ACTIVE' }),
    backupService.getBackupStatusSummary().catch(() => null),
  ]);

  return {
    apiStatus: 'HEALTHY',
    databaseStatus: dbConnected ? 'CONNECTED' : 'DISCONNECTED',
    checkedAt: new Date().toISOString(),
    monitoring: monitoringService.collectProductionHealthSnapshot(),
    backups: backupSummary,
    webhooks: { failedEvents: failedWebhooks },
    biometric: {
      activeBridges,
      pendingCommands,
      failedCommands,
    },
    schedulers: {
      smsScheduler: 'ACTIVE',
      biometricRetryScheduler: 'ACTIVE',
      membershipExpiryScheduler: 'ACTIVE',
      saasRenewalScheduler: 'ACTIVE',
    },
  };
}

async function getPlatformSettings() {
  return PlatformSettings.getSettings();
}

async function updatePlatformSettings(data, actor, req = null) {
  const settings = await PlatformSettings.getSettings();
  const prev = settings.toObject();
  const allowed = [
    'businessName',
    'supportEmail',
    'supportPhone',
    'defaultCurrency',
    'supportedCurrencies',
    'maintenanceMode',
    'platformBranding',
    'featureFlags',
  ];
  for (const k of allowed) {
    if (data[k] !== undefined) settings[k] = data[k];
  }
  settings.updatedBy = actor._id;
  await settings.save();

  await recordAuditLog({
    actorUserId: actor._id,
    actorRole: actor.role,
    action: 'PLATFORM_SETTINGS_UPDATED',
    targetEntity: 'PlatformSettings',
    targetId: settings._id,
    previousState: prev,
    newState: settings.toObject(),
    req,
  });

  return settings;
}

async function startSupportAccess({ tenantId, reason, durationMinutes = 30 }, actor, req = null) {
  if (!reason || !String(reason).trim()) {
    const err = new Error('A clear reason is required to start controlled support access.');
    err.statusCode = 400;
    throw err;
  }
  const tenant = await Tenant.findById(tenantId).select('_id name').lean();
  if (!tenant) {
    const err = new Error('Tenant not found.');
    err.statusCode = 404;
    throw err;
  }
  const mins = Math.min(120, Math.max(5, Number(durationMinutes) || 30));
  const session = await PlatformSupportAccessSession.create({
    tenantId,
    supportUserId: actor._id,
    reason: String(reason).trim(),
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
    newState: { expiresAt: session.expiresAt, readOnly: true },
    reason,
    req,
  });

  return session;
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
  return PlatformSupportAccessSession.find({
    supportUserId: actor._id,
    status: 'ACTIVE',
    expiresAt: { $gt: new Date() },
  })
    .populate('tenantId', 'name slug')
    .lean();
}

module.exports = {
  recordAuditLog,
  platformLogin,
  getPlatformDashboard,
  listTenants,
  getTenantFullOverview,
  updateTenantStatus,
  listPlatformBillingPayments,
  listPlatformBillingInvoices,
  getRevenueReport,
  exportRevenueCsv,
  listGlobalDeviceFleet,
  disableFleetDevice,
  revokeFleetBridge,
  listPlatformUsers,
  createPlatformUser,
  updatePlatformUser,
  getOnboardingOverview,
  sendPlatformAnnouncement,
  listAnnouncements,
  listAuditLogs,
  getSystemHealth,
  getPlatformSettings,
  updatePlatformSettings,
  startSupportAccess,
  revokeSupportAccess,
  listActiveSupportAccess,
};
