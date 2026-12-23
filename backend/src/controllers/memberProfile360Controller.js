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
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricDeviceLog = require('../models/BiometricDeviceLog');
const MigrationRecord = require('../models/MigrationRecord');
const Tenant = require('../models/Tenant');
const { assertSameTenant } = require('../utils/tenantContext');
const { getDeviceConnectivityInfo } = require('../services/biometricDeviceService');
const biometricEnrollmentService = require('../services/biometricEnrollmentService');
const biometricDeviceSyncService = require('../services/biometricDeviceSyncService');
const biometricAccessControlService = require('../services/biometricAccessControlService');
const { evaluateClientMembershipEligibility } = require('../services/membershipEligibilityService');
const { computeMemberBillingSummary, VERIFIED_PAYMENT_STATUSES } = require('../services/membershipFinancialService');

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

  const invoiceOrClauses = [];
  if (user?._id) invoiceOrClauses.push({ clientId: user._id });
  if (profile?._id) invoiceOrClauses.push({ clientProfileId: profile._id });
  const invoiceIdentityQuery = invoiceOrClauses.length === 1 ? invoiceOrClauses[0] : { $or: invoiceOrClauses };

  const tenant = tenantId ? await Tenant.findById(tenantId).select('name config.timezone config.currencySymbol').lean() : null;
  const timezone = tenant?.config?.timezone || 'Asia/Kolkata';

  return { user, profile, tenantId, branchId, identityQuery, invoiceIdentityQuery, timezone, tenant };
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
    const { user, profile, tenantId, branchId, identityQuery, invoiceIdentityQuery, timezone, tenant } = await resolveMemberIdentity(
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
      allPayments,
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
        .populate('planId', 'name durationDays price isFree')
        .populate('renewedBy', 'name role')
        .lean(),
      Payment.find({ ...identityQuery, tenantId })
        .sort({ date: -1, createdAt: -1 })
        .select('amount refundedAmount status date createdAt paymentMethod receiptNumber membershipId invoiceId sourceOrigin')
        .lean(),
      Invoice.find({ ...invoiceIdentityQuery, tenantId })
        .select('totalAmount discount paidAmount refundedAmount balanceAmount status membershipId invoiceDate dueDate')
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

    const refundOr = [];
    const paymentIds = allPayments.map((p) => p._id).filter(Boolean);
    const invoiceIds = invoices.map((i) => i._id).filter(Boolean);
    const membershipIds = memberships.map((m) => m._id).filter(Boolean);
    if (paymentIds.length > 0) refundOr.push({ paymentId: { $in: paymentIds } });
    if (invoiceIds.length > 0) refundOr.push({ invoiceId: { $in: invoiceIds } });
    if (membershipIds.length > 0) refundOr.push({ membershipId: { $in: membershipIds } });
    const refunds =
      refundOr.length > 0
        ? await RefundRecord.find({ tenantId, $or: refundOr })
            .select('paymentId invoiceId membershipId requestedAmount settledAmount status reason createdAt')
            .lean()
        : [];

    const billing = computeMemberBillingSummary({
      memberships,
      invoices,
      payments: allPayments,
      refunds,
    });

    const lastPayment = allPayments.find((p) => VERIFIED_PAYMENT_STATUSES.includes(String(p.status || '').toUpperCase())) || null;
    const {
      totalVerifiedPayments,
      verifiedPaymentsCount,
      importedPaymentsTotal,
      outstandingDues,
      advanceCredit,
      refundsTotal,
      pendingPaymentsTotal,
      pendingPaymentsCount,
      paymentHistoryState,
    } = billing;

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
        lastPaymentDate: billing.lastPaymentDate,
        lastPaymentAmount: billing.lastPaymentAmount,
        lastPaymentGrossAmount: billing.lastPaymentGrossAmount,
        totalVerifiedPayments,
        verifiedPaymentsCount,
        pendingPaymentsTotal,
        pendingPaymentsCount,
        importedPaymentsTotal,
        paymentHistoryState,
        outstandingDues,
        advanceCredit,
        refundsTotal,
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
    const { tenantId, user, profile, identityQuery, invoiceIdentityQuery, tenant } = await resolveMemberIdentity(req, req.params.id);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const skip = (page - 1) * limit;

    const filter = { ...identityQuery, tenantId };
    if (req.query.status && req.query.status !== 'ALL') filter.status = req.query.status;
    if (req.query.method && req.query.method !== 'ALL') filter.paymentMethod = req.query.method;

    const [total, paymentsRaw, allPaymentsForSummary, memberships, invoices] = await Promise.all([
      Payment.countDocuments(filter),
      Payment.find(filter)
        .sort({ date: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('branchId', 'name city code address phone email')
        .populate('membershipId', 'planName startDate expiryDate durationDays basePrice discountAmount finalAmount amount paidAmount')
        .populate('invoiceId', 'invoiceNumber subtotal joiningFee discount additionalCharges taxRate taxAmount totalAmount paidAmount refundedAmount balanceAmount status invoiceDate dueDate')
        .populate('createdBy', 'name')
        .populate('approvedBy', 'name')
        .lean(),
      Payment.find({ ...identityQuery, tenantId })
        .sort({ date: -1, createdAt: -1 })
        .select('amount refundedAmount status date createdAt paymentMethod receiptNumber membershipId invoiceId sourceOrigin')
        .lean(),
      Membership.find({ ...identityQuery, tenantId })
        .select('planName status basePrice joiningFee discountAmount finalAmount amount paidAmount outstandingAmount feeStatus isFree feeNotRecorded pricingSnapshot sourceOrigin')
        .lean(),
      Invoice.find({ ...invoiceIdentityQuery, tenantId })
        .sort({ invoiceDate: -1, createdAt: -1 })
        .limit(50)
        .select('invoiceNumber membershipId totalAmount discount paidAmount refundedAmount balanceAmount status invoiceDate dueDate')
        .lean(),
    ]);

    const refundOr = [];
    const paymentIds = allPaymentsForSummary.map((p) => p._id).filter(Boolean);
    const invoiceIds = invoices.map((i) => i._id).filter(Boolean);
    const membershipIds = memberships.map((m) => m._id).filter(Boolean);
    if (paymentIds.length > 0) refundOr.push({ paymentId: { $in: paymentIds } });
    if (invoiceIds.length > 0) refundOr.push({ invoiceId: { $in: invoiceIds } });
    if (membershipIds.length > 0) refundOr.push({ membershipId: { $in: membershipIds } });

    const refunds =
      refundOr.length > 0
        ? await RefundRecord.find({ tenantId, $or: refundOr })
            .sort({ createdAt: -1 })
            .limit(50)
            .populate('requestedBy', 'name')
            .populate('approvedBy', 'name')
            .lean()
        : [];

    const summary = computeMemberBillingSummary({
      memberships,
      invoices,
      payments: allPaymentsForSummary,
      refunds,
    });

    // Attach normalized recordedByName from createdBy/approvedBy without mutating schema or breaking historical docs
    const payments = paymentsRaw.map((p) => {
      const actor = p.createdBy || p.approvedBy || null;
      return {
        ...p,
        recordedByName: actor?.name || (p.sourceOrigin === 'MIGRATED' ? 'Migration' : 'System'),
      };
    });

    res.status(200).json({
      success: true,
      currencySymbol: tenant?.config?.currencySymbol || '₹',
      member: {
        name: user?.name || profile?.name || 'Member',
        clientId: profile?.clientId || '',
        phone: user?.phone || profile?.phone || '',
      },
      summary,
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

    const [enrollments, mappings, syncJobs, commands, logs, eligibility] = await Promise.all([
      BiometricEnrollment.find({ ...(orIds.length ? { $or: orIds } : {}), tenantId })
        .select('-fingerprintTemplates -faceTemplates')
        .populate('assignedDeviceId', 'deviceName model serialNumber branchId status isActive lastSeenAt lastDeviceHeartbeatAt heartbeatTimeoutSeconds accessControlSyncEnabled')
        .lean(),
      BiometricUserMapping.find({ ...(orIds.length ? { $or: orIds } : {}), tenantId })
        .populate('deviceId', 'deviceName model serialNumber branchId status isActive lastSeenAt lastDeviceHeartbeatAt heartbeatTimeoutSeconds accessControlSyncEnabled')
        .lean(),
      BiometricDeviceSyncJob.find({ ...(orIds.length ? { $or: orIds } : {}), tenantId })
        .sort({ updatedAt: -1 })
        .limit(20)
        .lean(),
      BiometricDeviceCommand.find({ ...(orIds.length ? { $or: orIds } : {}), tenantId })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean(),
      BiometricDeviceLog.find({ ...(orIds.length ? { $or: orIds } : {}), tenantId })
        .sort({ createdAt: -1 })
        .limit(20)
        .populate('deviceId', 'deviceName')
        .lean(),
      profile ? evaluateClientMembershipEligibility(profile).catch(() => null) : Promise.resolve(null),
    ]);

    const biometricSummary = await biometricEnrollmentService
      .getClientBiometricSummary({
        clientProfileId: profile?._id || null,
        userId: user?._id || null,
        branchId,
        hasActiveMembership: Boolean(eligibility?.eligible),
      })
      .catch(() => null);

    // Collect distinct non-empty PINs across enrollments and mappings to detect conflicts
    const distinctPins = new Set();
    for (const enr of enrollments) {
      if (enr.biometricUserId && String(enr.biometricUserId).trim()) {
        distinctPins.add(String(enr.biometricUserId).trim());
      }
    }
    for (const m of mappings) {
      if (m.biometricUserId && String(m.biometricUserId).trim()) {
        distinctPins.add(String(m.biometricUserId).trim());
      }
    }
    const pinConflict = distinctPins.size > 1;
    const resolvedBiometricPin =
      biometricSummary?.biometricUserId ||
      mappings.find((m) => m.biometricUserId)?.biometricUserId ||
      enrollments.find((e) => e.biometricUserId)?.biometricUserId ||
      profile?.clientId ||
      '';

    const deriveUserSyncStatus = ({ conn, latestUserCmd, latestJob, mappingStatus, lastSyncedAt }) => {
      if (latestUserCmd) {
        if (latestUserCmd.status === 'ACKNOWLEDGED') return 'SYNCHRONIZED';
        if (latestUserCmd.status === 'SENT') return 'IN_PROGRESS';
        if (latestUserCmd.status === 'PENDING') {
          return conn?.isOnline ? 'QUEUED' : 'AWAITING_DEVICE';
        }
        if (['FAILED', 'EXPIRED'].includes(latestUserCmd.status)) return 'FAILED';
      }
      if (latestJob) {
        if (latestJob.status === 'ACKNOWLEDGED' || latestJob.status === 'COMPLETED') return 'SYNCHRONIZED';
        if (latestJob.status === 'FAILED') return 'FAILED';
        if (['PENDING', 'IN_PROGRESS', 'QUEUED'].includes(latestJob.status)) return 'QUEUED';
      }
      if (lastSyncedAt) return 'SYNCHRONIZED';
      if (mappingStatus === 'ACTIVE') return 'MAPPING_ONLY';
      return 'NOT_SYNCED';
    };

    const formatEnrollmentModalities = (enr, conn) => {
      if (!enr) {
        return {
          fpStatus: conn?.isOnline ? 'NOT_VERIFIED' : 'DEVICE_OFFLINE',
          faceStatus: conn?.isOnline ? 'NOT_VERIFIED' : 'DEVICE_OFFLINE',
        };
      }
      const fpRaw = enr.fingerprintEnrollmentStatus || (enr.fingerprintEnrolled ? 'ENROLLED' : 'UNKNOWN');
      const faceRaw = enr.faceEnrollmentStatus || (enr.faceEnrolled ? 'ENROLLED' : 'UNKNOWN');
      const verRaw = enr.existingEnrollmentVerificationStatus || '';
      const mapState = (raw) => {
        if (raw === 'ENROLLED') return 'ENROLLED';
        if (raw === 'NOT_ENROLLED') {
          return verRaw === 'VERIFIED' || enr.lastVerifiedAt ? 'NOT_ENROLLED_CONFIRMED' : 'NOT_VERIFIED';
        }
        if (verRaw === 'AWAITING_VERIFICATION_SCAN' || verRaw === 'PENDING' || verRaw === 'QUEUED') return 'VERIFICATION_PENDING';
        if (!conn?.isOnline && conn?.connectivityState === 'OFFLINE') return 'DEVICE_OFFLINE';
        return 'NOT_VERIFIED';
      };
      return {
        fpStatus: mapState(fpRaw),
        faceStatus: mapState(faceRaw),
      };
    };

    // Build per-device view using authoritative connectivity service
    const deviceMap = new Map();
    for (const m of mappings) {
      if (!m.deviceId?._id) continue;
      const devId = String(m.deviceId._id);
      const conn = getDeviceConnectivityInfo(m.deviceId);
      const devCmds = commands.filter((c) => String(c.deviceId) === devId);
      const latestUserCmd = devCmds.find((c) => ['DATA_UPDATE_USERINFO', 'SYNC_USER'].includes(c.commandType)) || devCmds[0] || null;
      const latestJob = syncJobs.find((j) => String(j.deviceId) === devId) || null;
      deviceMap.set(devId, {
        deviceId: devId,
        deviceName: m.deviceId.deviceName,
        model: m.deviceId.model,
        serialNumber: m.deviceId.serialNumber,
        branchId: m.deviceId.branchId,
        accessControlSyncEnabled: Boolean(m.deviceId.accessControlSyncEnabled),
        connectivity: conn,
        biometricPin: m.biometricUserId || resolvedBiometricPin,
        mappingStatus: m.status,
        userSyncStatus: deriveUserSyncStatus({ conn, latestUserCmd, latestJob, mappingStatus: m.status, lastSyncedAt: m.lastSyncedAt || null }),
        desiredAccessState: eligibility ? (eligibility.eligible ? 'GRANTED' : 'DENIED') : 'UNKNOWN',
        latestCommand: latestUserCmd
          ? {
              commandId: latestUserCmd.commandId,
              commandType: latestUserCmd.commandType,
              status: latestUserCmd.status,
              retryCount: latestUserCmd.retryCount || 0,
              queuedAt: latestUserCmd.createdAt,
              sentAt: latestUserCmd.sentAt || null,
              acknowledgedAt: latestUserCmd.acknowledgedAt || null,
              deviceResponse: latestUserCmd.deviceResponse || '',
              failureReason: latestUserCmd.failureReason || '',
            }
          : null,
        enrollment: null,
        latestJob,
      });
    }
    for (const enr of enrollments) {
      const devId = enr.assignedDeviceId?._id ? String(enr.assignedDeviceId._id) : null;
      if (!devId) continue;
      const conn = getDeviceConnectivityInfo(enr.assignedDeviceId);
      const devCmds = commands.filter((c) => String(c.deviceId) === devId);
      const latestUserCmd = devCmds.find((c) => ['DATA_UPDATE_USERINFO', 'SYNC_USER'].includes(c.commandType)) || devCmds[0] || null;
      const latestAccessCmd = devCmds.find((c) => String(c._id) === String(enr.lastAccessCommandId || '')) || devCmds.find((c) => ['GRANT_ACCESS', 'REVOKE_ACCESS', 'DATA_UPDATE_USERINFO'].includes(c.commandType)) || null;
      const latestJob = syncJobs.find((j) => String(j.deviceId) === devId) || null;
      const existing = deviceMap.get(devId) || {
        deviceId: devId,
        deviceName: enr.assignedDeviceId.deviceName,
        model: enr.assignedDeviceId.model,
        serialNumber: enr.assignedDeviceId.serialNumber,
        branchId: enr.assignedDeviceId.branchId,
        accessControlSyncEnabled: Boolean(enr.assignedDeviceId.accessControlSyncEnabled),
        connectivity: conn,
        biometricPin: enr.biometricUserId || resolvedBiometricPin,
        mappingStatus: 'UNMAPPED',
        desiredAccessState: eligibility ? (eligibility.eligible ? 'GRANTED' : 'DENIED') : 'UNKNOWN',
        latestJob,
      };
      const mods = formatEnrollmentModalities(enr, conn);
      existing.biometricPin = enr.biometricUserId || existing.biometricPin || resolvedBiometricPin;
      existing.userSyncStatus = deriveUserSyncStatus({
        conn,
        latestUserCmd,
        latestJob,
        mappingStatus: existing.mappingStatus,
        lastSyncedAt: enr.lastSyncedAt || null,
      });
      existing.latestCommand = (latestAccessCmd || latestUserCmd)
        ? {
            commandId: (latestAccessCmd || latestUserCmd).commandId,
            commandType: (latestAccessCmd || latestUserCmd).commandType,
            status: (latestAccessCmd || latestUserCmd).status,
            retryCount: (latestAccessCmd || latestUserCmd).retryCount || 0,
            queuedAt: (latestAccessCmd || latestUserCmd).createdAt,
            sentAt: (latestAccessCmd || latestUserCmd).sentAt || null,
            acknowledgedAt: (latestAccessCmd || latestUserCmd).acknowledgedAt || null,
            deviceResponse: (latestAccessCmd || latestUserCmd).deviceResponse || '',
            failureReason: (latestAccessCmd || latestUserCmd).failureReason || '',
          }
        : null;
      existing.enrollment = {
        id: String(enr._id),
        status: enr.status,
        fingerprintStatus: mods.fpStatus,
        faceStatus: mods.faceStatus,
        fingerprintEnrolled: mods.fpStatus === 'ENROLLED',
        faceEnrolled: mods.faceStatus === 'ENROLLED',
        verificationStatus: enr.existingEnrollmentVerificationStatus || enr.deviceEnrollmentStatus || 'NOT_VERIFIED',
        lastVerifiedAt: enr.lastVerifiedAt || null,
        consentStatus: enr.consentStatus || 'PENDING',
        accessState: enr.accessState || 'UNKNOWN',
        accessSyncStatus: enr.accessSyncStatus || 'UNKNOWN',
        accessSyncError: enr.accessSyncError || '',
        lastSyncedAt: enr.lastSyncedAt || enr.lastAccessSyncedAt || null,
        enrolledAt: enr.enrolledAt || null,
      };
      deviceMap.set(devId, existing);
    }

    res.status(200).json({
      success: true,
      biometricPin: resolvedBiometricPin,
      pinConflict,
      conflictingPins: Array.from(distinctPins),
      membershipEligibility: eligibility
        ? {
            eligible: Boolean(eligibility.eligible),
            reason: eligibility.reason || '',
            desiredAccessState: eligibility.eligible ? 'GRANTED' : 'DENIED',
          }
        : null,
      biometricSummary,
      devices: Array.from(deviceMap.values()),
      logs,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/admin/clients/:id/biometric-sync
 * Synchronizes an individual member across their associated biometric devices (or branch devices if unassigned),
 * preserving their original biometric PIN and applying membership access control rules.
 */
const syncMemberBiometrics360 = async (req, res, next) => {
  try {
    const { profile, tenantId } = await resolveMemberIdentity(req, req.params.id);
    if (!profile) {
      return res.status(404).json({ success: false, message: 'Member profile not found.' });
    }

    const [enrollments, mappings] = await Promise.all([
      BiometricEnrollment.find({ clientProfileId: profile._id, tenantId }),
      BiometricUserMapping.find({ clientProfileId: profile._id, tenantId }).lean(),
    ]);

    const distinctPins = new Set();
    for (const enr of enrollments) {
      if (enr.biometricUserId && String(enr.biometricUserId).trim()) {
        distinctPins.add(String(enr.biometricUserId).trim());
      }
    }
    for (const m of mappings) {
      if (m.biometricUserId && String(m.biometricUserId).trim()) {
        distinctPins.add(String(m.biometricUserId).trim());
      }
    }
    if (distinctPins.size > 1) {
      return res.status(409).json({
        success: false,
        code: 'BIOMETRIC_PIN_CONFLICT',
        conflictingPins: Array.from(distinctPins),
        message: `Conflicting biometric PINs detected (${Array.from(distinctPins).join(', ')}). Resolve the PIN conflict before synchronizing.`,
      });
    }

    const bioPin =
      Array.from(distinctPins)[0] ||
      String(profile.clientId || '').trim();
    if (!bioPin) {
      return res.status(400).json({
        success: false,
        message: 'Member does not have an assigned biometric PIN or member ID.',
      });
    }

    const requestedDeviceIds = Array.isArray(req.body?.deviceIds)
      ? req.body.deviceIds.filter((id) => mongoose.Types.ObjectId.isValid(id))
      : [];

    const associatedDeviceIds = new Set([
      ...enrollments.map((e) => String(e.assignedDeviceId || '')).filter(Boolean),
      ...mappings.map((m) => String(m.deviceId || '')).filter(Boolean),
    ]);

    let targetDevices = [];
    if (requestedDeviceIds.length > 0) {
      targetDevices = await BiometricDevice.find({
        _id: { $in: requestedDeviceIds },
        tenantId,
        isActive: true,
        isDeleted: { $ne: true },
        status: { $nin: ['DISABLED', 'REPLACED', 'DELETED'] },
      });
    } else if (associatedDeviceIds.size > 0) {
      targetDevices = await BiometricDevice.find({
        _id: { $in: Array.from(associatedDeviceIds) },
        tenantId,
        isActive: true,
        isDeleted: { $ne: true },
        status: { $nin: ['DISABLED', 'REPLACED', 'DELETED'] },
      });
    } else {
      targetDevices = await BiometricDevice.find({
        tenantId,
        branchId: profile.branchId,
        isActive: true,
        isDeleted: { $ne: true },
        status: { $nin: ['DISABLED', 'REPLACED', 'DELETED'] },
      });
    }

    if (targetDevices.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No active biometric devices are assigned or available in this member\'s branch.',
      });
    }

    let queued = 0;
    let completed = 0;
    let failed = 0;
    const results = [];

    for (const device of targetDevices) {
      const existingMap = await BiometricUserMapping.findOne({
        deviceId: device._id,
        biometricUserId: bioPin,
      }).lean();
      if (existingMap && String(existingMap.clientProfileId || '') !== String(profile._id)) {
        failed += 1;
        results.push({
          deviceId: String(device._id),
          deviceName: device.deviceName,
          status: 'FAILED',
          reason: `Biometric PIN ${bioPin} is already mapped to another member on ${device.deviceName}.`,
        });
        continue;
      }

      let enrollment = enrollments.find((e) => String(e.assignedDeviceId) === String(device._id));
      if (!enrollment) {
        enrollment = await BiometricEnrollment.create({
          tenantId,
          subjectType: 'CLIENT',
          clientProfileId: profile._id,
          userId: profile.userId || null,
          branchId: profile.branchId,
          assignedDeviceId: device._id,
          biometricUserId: bioPin,
          status: 'DEVICE_USER_READY',
          mappingType: bioPin === String(profile.clientId || '').trim() ? 'UNIFIED' : 'LEGACY_RETAINED',
          consentStatus: 'PENDING',
        });
      }

      try {
        const syncRes = await biometricDeviceSyncService.syncEnrollmentDeviceUser({
          enrollment,
          device,
          clientProfile: profile,
          adminUser: req.user,
        });
        const isFailed = syncRes?.job?.status === 'FAILED';
        const isQueued =
          !isFailed &&
          Boolean(
            syncRes?.queued ||
            syncRes?.job?.status === 'PENDING' ||
            syncRes?.job?.responseStatus === 'COMMAND_QUEUED'
          );
        if (isFailed) failed += 1;
        else if (isQueued) queued += 1;
        else completed += 1;
        results.push({
          deviceId: String(device._id),
          deviceName: device.deviceName,
          status: isFailed ? 'FAILED' : isQueued ? 'QUEUED' : 'COMPLETED',
          commandId: syncRes?.commandId || syncRes?.job?.commandId || null,
          reason: isFailed ? syncRes?.job?.failureReason || 'Device synchronization failed.' : undefined,
        });
      } catch (syncErr) {
        failed += 1;
        results.push({
          deviceId: String(device._id),
          deviceName: device.deviceName,
          status: 'FAILED',
          reason: syncErr.message,
        });
      }
    }

    // Apply membership access control rules (respects eligibility, consent, and device capabilities)
    const accessSync = await biometricAccessControlService
      .syncDeviceUserAccess(profile, {
        actorUserId: req.user?._id || null,
        reason: 'MANUAL_MEMBER_PROFILE_SYNC',
      })
      .catch((err) => ({ ok: false, error: err.message }));

    res.status(200).json({
      success: true,
      biometricPin: bioPin,
      queued,
      completed,
      failed,
      results,
      accessSync,
      message: `Member synchronization processed for ${targetDevices.length} device(s): ${queued} queued, ${completed} completed, ${failed} failed.`,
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

    const [memberships, payments, attendances, enrollments, migrationRefs] = await Promise.all([
      Membership.find({ ...identityQuery, tenantId })
        .populate('renewedBy', 'name')
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      Payment.find({ ...identityQuery, tenantId })
        .populate('createdBy', 'name')
        .populate('approvedBy', 'name')
        .sort({ date: -1 })
        .limit(50)
        .lean(),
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

    const refundOr = [];
    const paymentIds = payments.map((p) => p._id).filter(Boolean);
    const membershipIds = memberships.map((m) => m._id).filter(Boolean);
    if (paymentIds.length > 0) refundOr.push({ paymentId: { $in: paymentIds } });
    if (membershipIds.length > 0) refundOr.push({ membershipId: { $in: membershipIds } });
    const refunds =
      refundOr.length > 0
        ? await RefundRecord.find({ tenantId, $or: refundOr })
            .populate('requestedBy', 'name')
            .sort({ createdAt: -1 })
            .limit(20)
            .lean()
        : [];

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
        actor: p.createdBy?.name || p.approvedBy?.name || null,
        timestamp: p.date || p.createdAt,
      });
    }

    for (const r of refunds) {
      const refAmt = Number(r.settledAmount || r.requestedAmount || 0);
      events.push({
        id: `ref-${r._id}`,
        category: 'PAYMENT',
        type: 'REFUND',
        title: `Refund ₹${refAmt.toLocaleString('en-IN')}`,
        detail: r.reason || r.status || '',
        actor: r.requestedBy?.name || null,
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
  syncMemberBiometrics360,
  getMemberActivity360,
};
