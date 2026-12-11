const mongoose = require('mongoose');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const Membership = require('../models/Membership');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const RefundRecord = require('../models/RefundRecord');
const Attendance = require('../models/Attendance');
const TrainerProfile = require('../models/TrainerProfile');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
const BiometricDeviceLog = require('../models/BiometricDeviceLog');
const MigrationRecord = require('../models/MigrationRecord');
const Tenant = require('../models/Tenant');
const { assertSameTenant } = require('../utils/tenantContext');
const { getDeviceConnectivityInfo } = require('../services/biometricDeviceService');
const biometricEnrollmentService = require('../services/biometricEnrollmentService');

async function resolveMemberIdentity(req, id) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    const err = new Error('Invalid member ID.');
    err.statusCode = 400;
    throw err;
  }

  let user = await User.findOne({ _id: id, role: 'CLIENT' }).populate('branchId', 'name city code').lean();
  let profile = null;

  if (user) {
    profile = await ClientProfile.findOne({ userId: user._id })
      .populate('branchId', 'name city code')
      .populate('trainerId', 'name email phone')
      .lean();
  } else {
    profile = await ClientProfile.findById(id)
      .populate('branchId', 'name city code')
      .populate('trainerId', 'name email phone')
      .lean();
    if (profile?.userId) {
      user = await User.findOne({ _id: profile.userId, role: 'CLIENT' })
        .populate('branchId', 'name city code')
        .lean();
    }
  }

  if (!user && !profile) {
    const err = new Error('Member not found.');
    err.statusCode = 404;
    throw err;
  }

  const tenantId = (user || profile).tenantId;
  assertSameTenant(req, tenantId, 'Member');

  const branchId = profile?.branchId?._id || profile?.branchId || user?.branchId?._id || user?.branchId || null;
  const adminBranch = req.user?.branchId?._id || req.user?.branchId;
  if (adminBranch && branchId && String(adminBranch) !== String(branchId)) {
    const err = new Error('Access denied: member belongs to another branch.');
    err.statusCode = 403;
    throw err;
  }

  const orClauses = [];
  if (user?._id) orClauses.push({ userId: user._id });
  if (profile?._id) orClauses.push({ clientProfileId: profile._id });
  const identityQuery = orClauses.length === 1 ? orClauses[0] : { $or: orClauses };

  const tenant = tenantId ? await Tenant.findById(tenantId).select('name config.timezone config.currencySymbol').lean() : null;
  const timezone = tenant?.config?.timezone || 'Asia/Kolkata';

  return { user, profile, tenantId, branchId, identityQuery, timezone, tenant };
}

function getDateKeyInTz(dateInput, tz = 'Asia/Kolkata') {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return y && m && day ? `${y}-${m}-${day}` : '';
}

function computeMembershipStatusSummary(memberships = []) {
  const now = new Date();
  const active =
    memberships.find((m) => m.status === 'ACTIVE' && new Date(m.expiryDate) >= now) || null;
  const frozen = !active ? memberships.find((m) => m.status === 'FROZEN') || null : null;
  const current = active || frozen || memberships[0] || null;
  let derivedStatus = 'NO_MEMBERSHIP';
  if (active) derivedStatus = 'ACTIVE';
  else if (frozen) derivedStatus = 'FROZEN';
  else if (current) {
    if (current.status === 'CANCELLED') derivedStatus = 'CANCELLED';
    else derivedStatus = 'EXPIRED';
  }
  const remainingDays =
    active && active.expiryDate
      ? Math.max(0, Math.ceil((new Date(active.expiryDate).getTime() - now.getTime()) / (24 * 3600 * 1000)))
      : 0;

  return { activeMembership: active, currentMembership: current, derivedStatus, remainingDays };
}

/**
 * GET /api/admin/clients/:id/profile-360
 */
const getMemberProfile360 = async (req, res, next) => {
  try {
    const { user, profile, tenantId, branchId, identityQuery, timezone, tenant } = await resolveMemberIdentity(
      req,
      req.params.id
    );

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);

    const bioOr = [];
    if (profile?._id) bioOr.push({ clientProfileId: profile._id });
    if (user?._id) bioOr.push({ userId: user._id });

    const [
      memberships,
      verifiedPayments,
      invoices,
      attendancesRecent,
      monthVisits,
      lastMonthVisits,
      totalVisits,
      trainerProf,
      biometricSummary,
      latestMapping,
      latestMigration,
      latestEnrollment,
    ] = await Promise.all([
      Membership.find({ ...identityQuery, tenantId })
        .sort({ expiryDate: -1, createdAt: -1 })
        .populate('branchId', 'name city code')
        .populate('planId', 'name durationDays price')
        .populate('renewedBy', 'name role')
        .lean(),
      Payment.find({ ...identityQuery, tenantId, status: { $in: ['PAID', 'COMPLETED', 'SUCCESS'] } })
        .sort({ date: -1, createdAt: -1 })
        .select('amount date paymentMethod receiptNumber membershipId isImported')
        .lean(),
      Invoice.find({ ...identityQuery, tenantId, status: { $in: ['UNPAID', 'PARTIAL', 'PARTIALLY_PAID', 'PENDING'] } })
        .select('totalAmount amountPaid balanceDue status membershipId')
        .lean(),
      Attendance.find({ ...identityQuery, tenantId })
        .sort({ checkInTime: -1, date: -1 })
        .limit(5)
        .populate('branchId', 'name city')
        .populate('deviceId', 'deviceName model')
        .lean(),
      Attendance.countDocuments({
        ...identityQuery,
        tenantId,
        $or: [{ checkInTime: { $gte: monthStart } }, { date: { $gte: monthStart } }],
      }),
      Attendance.countDocuments({
        ...identityQuery,
        tenantId,
        $or: [
          { checkInTime: { $gte: lastMonthStart, $lte: lastMonthEnd } },
          { date: { $gte: lastMonthStart, $lte: lastMonthEnd } },
        ],
      }),
      Attendance.countDocuments({ ...identityQuery, tenantId }),
      profile?.trainerId?._id
        ? TrainerProfile.findOne({ userId: profile.trainerId._id }).select('profilePhoto profileImage').lean()
        : null,
      biometricEnrollmentService
        .getClientBiometricSummary({
          clientProfileId: profile?._id || null,
          userId: user?._id || null,
          branchId,
          hasActiveMembership: true,
        })
        .catch(() => null),
      bioOr.length > 0
        ? BiometricUserMapping.findOne({ $or: bioOr, tenantId }).sort({ updatedAt: -1 }).lean()
        : null,
      profile?._id
        ? MigrationRecord.findOne({ tenantId, createdEntityId: profile._id }).sort({ createdAt: -1 }).lean()
        : null,
      bioOr.length > 0
        ? BiometricEnrollment.findOne({ $or: bioOr, tenantId }).select('biometricUserId status accessState accessSyncStatus history').sort({ updatedAt: -1 }).lean()
        : null,
    ]);

    const { activeMembership, currentMembership, derivedStatus, remainingDays } =
      computeMembershipStatusSummary(memberships);

    const lastPayment = verifiedPayments[0] || null;
    const totalVerifiedPayments = verifiedPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const verifiedPaymentsCount = verifiedPayments.length;
    const paidMembershipIds = new Set(verifiedPayments.map((p) => String(p.membershipId || '')).filter(Boolean));

    const importedPaymentsTotal = memberships.reduce((sum, ms) => {
      if (paidMembershipIds.has(String(ms._id))) return sum;
      if (ms.feeStatus === 'NOT_RECORDED' || ms.feeNotRecorded) return sum;
      if (Number(ms.amountPaid || 0) > 0 && (ms.isImported || ms.feeStatus === 'RECORDED')) {
        return sum + Number(ms.amountPaid || 0);
      }
      return sum;
    }, 0);

    const invoiceMembershipIds = new Set(invoices.map((i) => String(i.membershipId || '')).filter(Boolean));
    let outstandingDues = invoices.reduce((acc, inv) => {
      const due =
        inv.balanceDue !== undefined && inv.balanceDue !== null
          ? Number(inv.balanceDue)
          : Math.max(0, Number(inv.totalAmount || 0) - Number(inv.amountPaid || 0));
      return acc + due;
    }, 0);

    for (const ms of memberships) {
      if (invoiceMembershipIds.has(String(ms._id)) || ms.status === 'CANCELLED') continue;
      if (['NOT_RECORDED', 'FREE', 'DISCOUNTED_ZERO'].includes(ms.feeStatus) || ms.feeNotRecorded) continue;
      const totalAmt = Number(ms.totalAmount ?? ms.amount ?? 0);
      const paidAmt = Number(ms.amountPaid ?? 0);
      if (totalAmt > paidAmt) {
        outstandingDues += totalAmt - paidAmt;
      }
    }

    const hasNotRecordedFees = memberships.some((ms) => ms.feeStatus === 'NOT_RECORDED' || ms.feeNotRecorded);
    const paymentHistoryState =
      verifiedPaymentsCount > 0
        ? 'VERIFIED_PAYMENTS'
        : importedPaymentsTotal > 0
        ? 'IMPORTED_ONLY'
        : hasNotRecordedFees
        ? 'UNAVAILABLE'
        : 'NO_PAYMENTS';

    const resolvedBiometricPin =
      String(
        biometricSummary?.biometricUserId ||
          latestMapping?.biometricUserId ||
          latestEnrollment?.biometricUserId ||
          latestMigration?.biometricPin ||
          ''
      ).trim();

    let biometricSyncStatus = 'NOT_CONFIGURED';
    if (biometricSummary?.displayStatus && biometricSummary.displayStatus !== 'NOT_ENROLLED') {
      biometricSyncStatus = biometricSummary.displayStatus;
    } else if (latestMapping) {
      biometricSyncStatus = latestMapping.status === 'ACTIVE' ? 'DEVICE_USER_MAPPED' : latestMapping.status;
    } else if (resolvedBiometricPin) {
      biometricSyncStatus = 'PENDING_SYNC';
    }

    const lastCheckIn = attendancesRecent[0]?.checkInTime || attendancesRecent[0]?.date || null;
    const daysSinceLastVisit = lastCheckIn
      ? Math.max(0, Math.floor((now.getTime() - new Date(lastCheckIn).getTime()) / (24 * 3600 * 1000)))
      : null;

    // Build meaningful chronological recent activity (up to 8 items)
    const recentActivity = [];
    if (latestMigration) {
      recentActivity.push({
        type: 'MIGRATION',
        title: `Imported via migration${latestMigration.originalId ? ` (ID ${latestMigration.originalId})` : ''}`,
        timestamp: latestMigration.createdAt,
      });
    } else if (profile?.joiningDate || user?.createdAt) {
      recentActivity.push({
        type: 'PROFILE',
        title: 'Member registered',
        timestamp: profile?.joiningDate || user?.createdAt,
      });
    }
    for (const a of attendancesRecent.slice(0, 3)) {
      recentActivity.push({
        type: 'ATTENDANCE',
        title: `Checked in${a.branchId?.name ? ` at ${a.branchId.name}` : ''}`,
        timestamp: a.checkInTime || a.date,
      });
    }
    if (lastPayment) {
      recentActivity.push({
        type: 'PAYMENT',
        title: `Payment of ${tenant?.config?.currencySymbol || '₹'}${Number(lastPayment.amount || 0).toLocaleString('en-IN')} (${lastPayment.paymentMethod || 'Payment'})`,
        timestamp: lastPayment.date || lastPayment.createdAt,
      });
    }
    for (const ms of memberships.slice(0, 3)) {
      recentActivity.push({
        type: 'MEMBERSHIP',
        title: `${ms.planName || 'Membership'} (${ms.status})`,
        timestamp: ms.updatedAt || ms.startDate || ms.createdAt,
      });
    }
    for (const h of (latestEnrollment?.history || []).slice(-2)) {
      recentActivity.push({
        type: 'BIOMETRIC',
        title: String(h.action || 'Biometric update').replace(/_/g, ' '),
        timestamp: h.timestamp,
      });
    }
    recentActivity.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    res.status(200).json({
      success: true,
      timezone,
      currencySymbol: tenant?.config?.currencySymbol || '₹',
      member: {
        id: String(user?._id || profile._id),
        userId: user?._id ? String(user._id) : null,
        profileId: profile?._id ? String(profile._id) : null,
        clientId: profile?.clientId || '',
        legacyMemberId: profile?.legacyMemberId || '',
        name: user?.name || profile?.name || '',
        email: user?.email || profile?.email || '',
        phone: user?.phone || profile?.phone || '',
        profilePhoto: profile?.profilePhoto || user?.profilePhoto || '',
        gender: profile?.gender || '',
        dateOfBirth: profile?.dateOfBirth || null,
        age: profile?.age ?? null,
        address: profile?.address || '',
        emergencyContact: profile?.emergencyContact || '',
        fitnessGoal: profile?.fitnessGoal || '',
        experienceLevel: profile?.experienceLevel || '',
        joiningDate: profile?.joiningDate || user?.createdAt || null,
        registrationSource: profile?.registrationSource || (user ? 'PORTAL' : 'WALK_IN'),
        branch: profile?.branchId || user?.branchId || null,
        trainer: profile?.trainerId
          ? {
              ...profile.trainerId,
              profilePhoto: trainerProf?.profilePhoto || trainerProf?.profileImage || '',
            }
          : null,
        portalStatus: user?.status || 'NOT_CREATED',
        accountAccessStatus: profile?.accountAccessStatus || 'ACTIVE',
        biometricUserId: resolvedBiometricPin,
        isDeleted: Boolean(profile?.isDeleted || user?.isDeleted),
        notes: profile?.notes || '',
      },
      summary: {
        membershipStatus: derivedStatus,
        planName: currentMembership?.planName || null,
        startDate: currentMembership?.startDate || null,
        expiryDate: currentMembership?.expiryDate || null,
        remainingDays,
        lastCheckIn,
        daysSinceLastVisit,
        visitsThisMonth: monthVisits,
        visitsLastMonth: lastMonthVisits,
        totalVisits,
        lastPaymentDate: lastPayment?.date || null,
        lastPaymentAmount: lastPayment?.amount ?? null,
        totalVerifiedPayments,
        verifiedPaymentsCount,
        importedPaymentsTotal,
        paymentHistoryState,
        outstandingDues,
        biometricSyncStatus,
      },
      activeMembership,
      currentMembership,
      memberships,
      biometricSummary,
      recentActivity: recentActivity.slice(0, 8),
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/admin/clients/:id/attendance-360
 */
const getMemberAttendance360 = async (req, res, next) => {
  try {
    const { tenantId, identityQuery, timezone } = await resolveMemberIdentity(req, req.params.id);
    const { range = 'this_month', startDate, endDate, branchId, source, calendarMonth } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const skip = (page - 1) * limit;

    const now = new Date();
    const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    const last30Start = new Date(now.getTime() - 30 * 24 * 3600 * 1000);

    // Build summary across all member attendance (bounded projection)
    const allSummaryRows = await Attendance.find({ ...identityQuery, tenantId })
      .select('checkInTime checkOutTime date')
      .sort({ checkInTime: -1, date: -1 })
      .limit(2000)
      .lean();

    let visitsThisMonth = 0;
    let visitsLastMonth = 0;
    let visitsLast30Days = 0;
    let durationSumMin = 0;
    let durationCount = 0;

    for (const r of allSummaryRows) {
      const ts = new Date(r.checkInTime || r.date);
      if (Number.isNaN(ts.getTime())) continue;
      if (ts >= thisMonthStart) visitsThisMonth++;
      if (ts >= lastMonthStart && ts <= lastMonthEnd) visitsLastMonth++;
      if (ts >= last30Start) visitsLast30Days++;
      if (r.checkInTime && r.checkOutTime) {
        const mins = (new Date(r.checkOutTime).getTime() - new Date(r.checkInTime).getTime()) / 60000;
        if (mins > 0 && mins <= 720) {
          durationSumMin += mins;
          durationCount++;
        }
      }
    }

    const latestRec = allSummaryRows[0] || null;
    const lastCheckIn = latestRec ? latestRec.checkInTime || latestRec.date : null;
    const lastCheckOut = latestRec?.checkOutTime || null;
    const daysSinceLastVisit = lastCheckIn
      ? Math.max(0, Math.floor((now.getTime() - new Date(lastCheckIn).getTime()) / (24 * 3600 * 1000)))
      : null;

    let avgVisitsPerWeek = null;
    if (allSummaryRows.length > 0) {
      const oldest = new Date(allSummaryRows[allSummaryRows.length - 1].checkInTime || allSummaryRows[allSummaryRows.length - 1].date);
      const weeks = Math.max(1, (now.getTime() - oldest.getTime()) / (7 * 24 * 3600 * 1000));
      avgVisitsPerWeek = Number((allSummaryRows.length / weeks).toFixed(1));
    }

    const avgDurationMinutes = durationCount > 0 ? Math.round(durationSumMin / durationCount) : null;

    // Calendar month days map
    const calTarget = /^\d{4}-\d{2}$/.test(String(calendarMonth || ''))
      ? String(calendarMonth)
      : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const [calY, calM] = calTarget.split('-').map(Number);
    const calStart = new Date(calY, calM - 1, 1);
    const calEnd = new Date(calY, calM, 0, 23, 59, 59, 999);
    const calRows = await Attendance.find({
      ...identityQuery,
      tenantId,
      $or: [
        { checkInTime: { $gte: calStart, $lte: calEnd } },
        { date: { $gte: calStart, $lte: calEnd } },
      ],
    })
      .select('checkInTime checkOutTime date')
      .lean();

    const calendarDays = {};
    for (const r of calRows) {
      const key = getDateKeyInTz(r.checkInTime || r.date, timezone);
      if (!key) continue;
      if (!calendarDays[key]) calendarDays[key] = { count: 0, incomplete: false };
      calendarDays[key].count++;
      if (!r.checkOutTime) calendarDays[key].incomplete = true;
    }

    // Filtered table query
    const tableFilter = { ...identityQuery, tenantId };
    let rangeStart = null;
    let rangeEnd = null;
    if (range === 'this_month') rangeStart = thisMonthStart;
    else if (range === 'last_month') {
      rangeStart = lastMonthStart;
      rangeEnd = lastMonthEnd;
    } else if (range === 'last_30_days') rangeStart = last30Start;
    else if (range === 'custom') {
      if (startDate) rangeStart = new Date(startDate);
      if (endDate) {
        rangeEnd = new Date(endDate);
        rangeEnd.setHours(23, 59, 59, 999);
      }
    }

    if (rangeStart || rangeEnd) {
      const dateCond = {};
      if (rangeStart) dateCond.$gte = rangeStart;
      if (rangeEnd) dateCond.$lte = rangeEnd;
      tableFilter.$and = [
        ...(tableFilter.$and || []),
        { $or: [{ checkInTime: dateCond }, { date: dateCond }] },
      ];
    }
    if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)) {
      tableFilter.branchId = new mongoose.Types.ObjectId(branchId);
    }
    if (source && source !== 'ALL') {
      tableFilter.source = source;
    }

    const [total, records] = await Promise.all([
      Attendance.countDocuments(tableFilter),
      Attendance.find(tableFilter)
        .sort({ checkInTime: -1, date: -1 })
        .skip(skip)
        .limit(limit)
        .populate('branchId', 'name city')
        .populate('deviceId', 'deviceName model')
        .lean(),
    ]);

    res.status(200).json({
      success: true,
      timezone,
      summary: {
        lastCheckIn,
        lastCheckOut,
        visitsThisMonth,
        visitsLastMonth,
        visitsLast30Days,
        totalVisits: allSummaryRows.length,
        daysSinceLastVisit,
        avgVisitsPerWeek,
        avgDurationMinutes,
      },
      calendarMonth: calTarget,
      calendarDays,
      records,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/admin/clients/:id/payments-360
 */
const getMemberPayments360 = async (req, res, next) => {
  try {
    const { tenantId, identityQuery, tenant } = await resolveMemberIdentity(req, req.params.id);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const skip = (page - 1) * limit;

    const filter = { ...identityQuery, tenantId };
    if (req.query.status && req.query.status !== 'ALL') filter.status = req.query.status;
    if (req.query.method && req.query.method !== 'ALL') filter.paymentMethod = req.query.method;

    const [total, payments, invoices, refunds, verifiedAgg, lastPaid] = await Promise.all([
      Payment.countDocuments(filter),
      Payment.find(filter)
        .sort({ date: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('branchId', 'name city')
        .populate('membershipId', 'planName')
        .populate('invoiceId', 'invoiceNumber totalAmount amountPaid balanceDue status')
        .populate('recordedBy', 'name')
        .lean(),
      Invoice.find({ ...identityQuery, tenantId })
        .sort({ createdAt: -1 })
        .limit(20)
        .select('invoiceNumber totalAmount amountPaid balanceDue status issuedAt dueDate')
        .lean(),
      RefundRecord.find({ ...identityQuery, tenantId })
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
      Payment.aggregate([
        { $match: { ...identityQuery, tenantId, status: { $in: ['PAID', 'COMPLETED', 'SUCCESS'] } } },
        { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
      ]),
      Payment.findOne({ ...identityQuery, tenantId, status: { $in: ['PAID', 'COMPLETED', 'SUCCESS'] } })
        .sort({ date: -1, createdAt: -1 })
        .select('amount date paymentMethod')
        .lean(),
    ]);

    const outstandingDues = invoices
      .filter((i) => ['UNPAID', 'PARTIAL', 'PARTIALLY_PAID', 'PENDING'].includes(i.status))
      .reduce((sum, i) => {
        const due =
          i.balanceDue !== undefined && i.balanceDue !== null
            ? Number(i.balanceDue)
            : Math.max(0, Number(i.totalAmount || 0) - Number(i.amountPaid || 0));
        return sum + due;
      }, 0);

    res.status(200).json({
      success: true,
      currencySymbol: tenant?.config?.currencySymbol || '₹',
      summary: {
        lastPaymentDate: lastPaid?.date || null,
        lastPaymentAmount: lastPaid?.amount ?? null,
        totalVerifiedPayments: verifiedAgg?.[0]?.total ?? 0,
        verifiedPaymentsCount: verifiedAgg?.[0]?.count ?? 0,
        outstandingDues,
        refundsTotal: refunds.reduce((s, r) => s + Number(r.amount || 0), 0),
      },
      payments,
      invoices,
      refunds,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/admin/clients/:id/biometrics-360
 */
const getMemberBiometrics360 = async (req, res, next) => {
  try {
    const { user, profile, tenantId, branchId } = await resolveMemberIdentity(req, req.params.id);
    const orIds = [];
    if (profile?._id) orIds.push({ clientProfileId: profile._id });
    if (user?._id) orIds.push({ userId: user._id });

    const [enrollments, mappings, syncJobs, logs] = await Promise.all([
      BiometricEnrollment.find({ ...(orIds.length ? { $or: orIds } : {}), tenantId })
        .select('-fingerprintTemplates -faceTemplates')
        .populate('assignedDeviceId', 'deviceName model serialNumber branchId status isActive lastSeenAt lastDeviceHeartbeatAt heartbeatTimeoutSeconds')
        .lean(),
      BiometricUserMapping.find({ ...(orIds.length ? { $or: orIds } : {}), tenantId })
        .populate('deviceId', 'deviceName model serialNumber branchId status isActive lastSeenAt lastDeviceHeartbeatAt heartbeatTimeoutSeconds')
        .lean(),
      BiometricDeviceSyncJob.find({ ...(orIds.length ? { $or: orIds } : {}), tenantId })
        .sort({ updatedAt: -1 })
        .limit(15)
        .lean(),
      BiometricDeviceLog.find({ ...(orIds.length ? { $or: orIds } : {}), tenantId })
        .sort({ createdAt: -1 })
        .limit(20)
        .populate('deviceId', 'deviceName')
        .lean(),
    ]);

    // Build per-device view using authoritative connectivity service
    const deviceMap = new Map();
    for (const m of mappings) {
      if (!m.deviceId?._id) continue;
      const devId = String(m.deviceId._id);
      const conn = getDeviceConnectivityInfo(m.deviceId);
      deviceMap.set(devId, {
        deviceId: devId,
        deviceName: m.deviceId.deviceName,
        model: m.deviceId.model,
        serialNumber: m.deviceId.serialNumber,
        branchId: m.deviceId.branchId,
        connectivity: conn,
        biometricPin: m.biometricUserId || profile?.biometricUserId || '',
        mappingStatus: m.status,
        enrollment: null,
        latestJob: syncJobs.find((j) => String(j.deviceId) === devId) || null,
      });
    }
    for (const enr of enrollments) {
      const devId = enr.assignedDeviceId?._id ? String(enr.assignedDeviceId._id) : null;
      if (!devId) continue;
      const conn = getDeviceConnectivityInfo(enr.assignedDeviceId);
      const existing = deviceMap.get(devId) || {
        deviceId: devId,
        deviceName: enr.assignedDeviceId.deviceName,
        model: enr.assignedDeviceId.model,
        serialNumber: enr.assignedDeviceId.serialNumber,
        branchId: enr.assignedDeviceId.branchId,
        connectivity: conn,
        biometricPin: enr.biometricUserId || profile?.biometricUserId || '',
        mappingStatus: 'UNKNOWN',
        latestJob: syncJobs.find((j) => String(j.deviceId) === devId) || null,
      };
      existing.enrollment = {
        id: String(enr._id),
        status: enr.status,
        fingerprintEnrolled: Boolean(enr.fingerprintEnrolled),
        faceEnrolled: Boolean(enr.faceEnrolled),
        accessState: enr.accessState || 'UNKNOWN',
        accessSyncStatus: enr.accessSyncStatus || 'UNKNOWN',
        accessSyncError: enr.accessSyncError || '',
        lastSyncedAt: enr.lastSyncedAt || null,
        enrolledAt: enr.enrolledAt || null,
      };
      deviceMap.set(devId, existing);
    }

    const biometricSummary = await biometricEnrollmentService
      .getClientBiometricSummary({
        clientProfileId: profile?._id || null,
        userId: user?._id || null,
        branchId,
        hasActiveMembership: true,
      })
      .catch(() => null);

    res.status(200).json({
      success: true,
      biometricPin: profile?.biometricUserId || biometricSummary?.biometricUserId || '',
      biometricSummary,
      devices: Array.from(deviceMap.values()),
      logs,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/admin/clients/:id/activity-360
 */
const getMemberActivity360 = async (req, res, next) => {
  try {
    const { user, profile, tenantId, identityQuery } = await resolveMemberIdentity(req, req.params.id);
    const { category = 'ALL', startDate, endDate } = req.query;

    const orIds = [];
    if (profile?._id) orIds.push({ clientProfileId: profile._id });
    if (user?._id) orIds.push({ userId: user._id });

    const [memberships, payments, refunds, attendances, enrollments, migrationRefs] = await Promise.all([
      Membership.find({ ...identityQuery, tenantId })
        .populate('renewedBy', 'name')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      Payment.find({ ...identityQuery, tenantId })
        .populate('recordedBy', 'name')
        .sort({ date: -1 })
        .limit(50)
        .lean(),
      RefundRecord.find({ ...identityQuery, tenantId }).sort({ createdAt: -1 }).limit(20).lean(),
      Attendance.find({ ...identityQuery, tenantId })
        .populate('branchId', 'name')
        .sort({ checkInTime: -1, date: -1 })
        .limit(30)
        .lean(),
      BiometricEnrollment.find({ ...(orIds.length ? { $or: orIds } : {}), tenantId })
        .select('history')
        .lean(),
      profile?._id
        ? MigrationRecord.find({ tenantId, createdEntityId: profile._id }).sort({ createdAt: -1 }).limit(10).lean()
        : [],
    ]);

    const events = [];

    if (profile?.joiningDate || user?.createdAt) {
      events.push({
        id: 'reg',
        category: 'PROFILE',
        type: 'MEMBER_REGISTERED',
        title: 'Member registered',
        detail: `Source: ${profile?.registrationSource || (user ? 'Portal' : 'Walk-in')}`,
        actor: null,
        timestamp: profile?.joiningDate || user?.createdAt,
      });
    }

    for (const mig of migrationRefs) {
      events.push({
        id: `mig-${mig._id}`,
        category: 'MIGRATION',
        type: 'MIGRATION',
        title: `Imported via Migration (${mig.status || 'IMPORTED'})`,
        detail: mig.originalId ? `Original ID: ${mig.originalId}` : '',
        actor: null,
        timestamp: mig.createdAt,
      });
    }

    for (const ms of memberships) {
      events.push({
        id: `ms-${ms._id}`,
        category: 'MEMBERSHIP',
        type: `MEMBERSHIP_${ms.status}`,
        title: `Membership: ${ms.planName || 'Plan'} (${ms.status})`,
        detail: `Start ${new Date(ms.startDate).toLocaleDateString('en-IN')} – Expiry ${new Date(ms.expiryDate).toLocaleDateString('en-IN')}`,
        actor: ms.renewedBy?.name || null,
        timestamp: ms.createdAt,
      });
      for (const fh of ms.freezeHistory || []) {
        events.push({
          id: `fh-${ms._id}-${fh.timestamp}`,
          category: 'MEMBERSHIP',
          type: `MEMBERSHIP_${fh.action || 'FREEZE'}`,
          title: `Membership ${String(fh.action || 'freeze').toLowerCase()}`,
          detail: fh.reason || '',
          actor: null,
          timestamp: fh.timestamp || ms.updatedAt,
        });
      }
    }

    for (const p of payments) {
      events.push({
        id: `pay-${p._id}`,
        category: 'PAYMENT',
        type: `PAYMENT_${p.status}`,
        title: `Payment ₹${Number(p.amount || 0).toLocaleString('en-IN')} (${p.paymentMethod || 'Payment'})`,
        detail: p.receiptNumber ? `Receipt ${p.receiptNumber}` : p.status,
        actor: p.recordedBy?.name || null,
        timestamp: p.date || p.createdAt,
      });
    }

    for (const r of refunds) {
      events.push({
        id: `ref-${r._id}`,
        category: 'PAYMENT',
        type: 'REFUND',
        title: `Refund ₹${Number(r.amount || 0).toLocaleString('en-IN')}`,
        detail: r.reason || '',
        actor: null,
        timestamp: r.createdAt,
      });
    }

    for (const a of attendances) {
      events.push({
        id: `att-${a._id}`,
        category: 'ATTENDANCE',
        type: 'CHECK_IN',
        title: `Attendance check-in${a.branchId?.name ? ` at ${a.branchId.name}` : ''}`,
        detail: a.source ? `Source: ${a.source}` : '',
        actor: null,
        timestamp: a.checkInTime || a.date,
      });
    }

    for (const enr of enrollments) {
      for (const h of enr.history || []) {
        events.push({
          id: `bio-${enr._id}-${h.timestamp}`,
          category: 'BIOMETRIC',
          type: h.action || 'BIOMETRIC_EVENT',
          title: String(h.action || 'Biometric update').replace(/_/g, ' '),
          detail: h.note || '',
          actor: null,
          timestamp: h.timestamp,
        });
      }
    }

    const startMs = startDate ? new Date(startDate).getTime() : null;
    const endMs = endDate ? new Date(endDate).setHours(23, 59, 59, 999) : null;

    const filtered = events
      .filter((ev) => {
        if (!ev.timestamp) return false;
        if (category !== 'ALL' && ev.category !== category) return false;
        const ts = new Date(ev.timestamp).getTime();
        if (startMs && ts < startMs) return false;
        if (endMs && ts > endMs) return false;
        return true;
      })
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    res.status(200).json({
      success: true,
      events: filtered.slice(0, 150),
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getMemberProfile360,
  getMemberAttendance360,
  getMemberPayments360,
  getMemberBiometrics360,
  getMemberActivity360,
};
