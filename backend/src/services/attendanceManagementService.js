const mongoose = require('mongoose');
const Attendance = require('../models/Attendance');
const Tenant = require('../models/Tenant');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const TrainerProfile = require('../models/TrainerProfile');
const User = require('../models/User');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const biometricDeviceService = require('./biometricDeviceService');
const { evaluateClientMembershipEligibility } = require('./membershipEligibilityService');
const {
  resolveTimezone,
  getDatePartsInTz,
  startOfDayInTz,
  endOfDayInTz,
} = require('./membershipValidityService');
const { summarizeDailyPunches } = require('../utils/attendanceSummary');

const VALID_TABS = new Set(['ALL', 'MEMBERS', 'STAFF', 'UNMAPPED']);
const VALID_EVENT_TYPES = new Set(['CHECK_IN', 'CHECK_OUT', 'UNKNOWN']);
const VALID_SOURCES = new Set(['BIOMETRIC_ADMS', 'ADMIN_MANUAL', 'QR']);
const VALID_SUBJECT_TYPES = new Set(['CLIENT', 'EMPLOYEE', 'TRAINER']);
const VALID_CORRECTION_STATUSES = new Set(['ORIGINAL', 'CORRECTED', 'MANUAL']);

const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const sanitizeCsvCell = (value) => {
  const raw = value === null || value === undefined ? '' : String(value);
  const needsPrefix = /^[=+\-@\t\r]/.test(raw);
  const safe = needsPrefix ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
};

const resolveTenantTimezone = async (tenantId) => {
  if (!tenantId || !mongoose.Types.ObjectId.isValid(tenantId)) {
    return resolveTimezone();
  }
  const tenant = await Tenant.findById(tenantId).select('timezone').lean();
  return resolveTimezone(tenant?.timezone);
};

const resolveDateRange = ({ date, startDate, endDate, tz }) => {
  const todayStr = getDatePartsInTz(new Date(), tz).dateStr;
  if (startDate || endDate) {
    const sStr = startDate
      ? getDatePartsInTz(new Date(startDate), tz).dateStr
      : todayStr;
    const eStr = endDate
      ? getDatePartsInTz(new Date(endDate), tz).dateStr
      : sStr;
    const orderedStart = sStr <= eStr ? sStr : eStr;
    const orderedEnd = sStr <= eStr ? eStr : sStr;
    return {
      selectedDate: orderedStart,
      startDateStr: orderedStart,
      endDateStr: orderedEnd,
      rangeStart: startOfDayInTz(orderedStart, tz),
      rangeEnd: endOfDayInTz(orderedEnd, tz),
    };
  }

  const targetDateStr = date
    ? getDatePartsInTz(new Date(date), tz).dateStr
    : todayStr;
  return {
    selectedDate: targetDateStr,
    startDateStr: targetDateStr,
    endDateStr: targetDateStr,
    rangeStart: startOfDayInTz(targetDateStr, tz),
    rangeEnd: endOfDayInTz(targetDateStr, tz),
  };
};

const buildSearchOrFilter = async ({ search, tenantId }) => {
  const trimmed = String(search || '').trim();
  if (!trimmed) return null;

  const rx = new RegExp(escapeRegex(trimmed), 'i');
  const tenantFilter = tenantId ? { tenantId } : {};

  const [matchingClients, matchingEmployees, matchingUsers] = await Promise.all([
    ClientProfile.find({
      ...tenantFilter,
      $or: [{ name: rx }, { clientId: rx }, { phone: rx }],
    })
      .select('_id')
      .limit(200)
      .lean(),
    Employee.find({
      ...tenantFilter,
      $or: [{ fullName: rx }, { employeeId: rx }, { phone: rx }],
    })
      .select('_id')
      .limit(200)
      .lean(),
    User.find({
      ...tenantFilter,
      $or: [{ name: rx }, { phone: rx }],
    })
      .select('_id')
      .limit(200)
      .lean(),
  ]);

  const userIds = matchingUsers.map((u) => u._id);
  const matchingTrainers = userIds.length
    ? await TrainerProfile.find({ ...tenantFilter, userId: { $in: userIds } })
        .select('_id')
        .limit(200)
        .lean()
    : [];

  const orClauses = [{ biometricUserId: rx }];
  if (matchingClients.length) {
    orClauses.push({ clientProfileId: { $in: matchingClients.map((c) => c._id) } });
  }
  if (matchingEmployees.length) {
    orClauses.push({ employeeId: { $in: matchingEmployees.map((e) => e._id) } });
  }
  if (userIds.length) {
    orClauses.push({ userId: { $in: userIds } });
  }
  if (matchingTrainers.length) {
    orClauses.push({ trainerProfileId: { $in: matchingTrainers.map((t) => t._id) } });
  }

  return orClauses;
};

const buildAttendanceQuery = async ({
  tenantId,
  effectiveBranchId,
  tz,
  date,
  startDate,
  endDate,
  memberId,
  eventType,
  tab,
  source,
  deviceId,
  subjectType,
  correctionStatus,
  search,
}) => {
  const range = resolveDateRange({ date, startDate, endDate, tz });
  const baseQuery = {
    ...(tenantId ? { tenantId: new mongoose.Types.ObjectId(String(tenantId)) } : {}),
    date: { $gte: range.rangeStart, $lte: range.rangeEnd },
  };

  if (effectiveBranchId && effectiveBranchId !== 'ALL' && mongoose.Types.ObjectId.isValid(effectiveBranchId)) {
    baseQuery.branchId = new mongoose.Types.ObjectId(String(effectiveBranchId));
  }

  const filteredQuery = { ...baseQuery };
  const andConditions = [];

  if (memberId && mongoose.Types.ObjectId.isValid(memberId)) {
    const mObjId = new mongoose.Types.ObjectId(String(memberId));
    andConditions.push({
      $or: [
        { clientProfileId: mObjId },
        { userId: mObjId },
        { employeeId: mObjId },
        { trainerProfileId: mObjId },
      ],
    });
  }

  const normTab = String(tab || 'ALL').toUpperCase();
  if (VALID_TABS.has(normTab) && normTab !== 'ALL') {
    if (normTab === 'MEMBERS') {
      andConditions.push({ subjectType: 'CLIENT', attendanceStatus: { $ne: 'UNMAPPED_USER' } });
    } else if (normTab === 'STAFF') {
      andConditions.push({
        subjectType: { $in: ['EMPLOYEE', 'TRAINER'] },
        attendanceStatus: { $ne: 'UNMAPPED_USER' },
      });
    } else if (normTab === 'UNMAPPED') {
      andConditions.push({
        $or: [{ attendanceStatus: 'UNMAPPED_USER' }, { subjectType: 'UNKNOWN' }],
      });
    }
  }

  const normEvent = String(eventType || '').toUpperCase();
  if (VALID_EVENT_TYPES.has(normEvent)) {
    filteredQuery.eventType = normEvent;
  }

  const normSource = String(source || '').toUpperCase();
  if (VALID_SOURCES.has(normSource)) {
    filteredQuery.source = normSource;
  }

  if (deviceId && deviceId !== 'ALL' && mongoose.Types.ObjectId.isValid(deviceId)) {
    filteredQuery.deviceId = new mongoose.Types.ObjectId(String(deviceId));
  }

  const normSubj = String(subjectType || '').toUpperCase();
  if (VALID_SUBJECT_TYPES.has(normSubj) && normTab === 'ALL') {
    filteredQuery.subjectType = normSubj;
  }

  const normCorr = String(correctionStatus || '').toUpperCase();
  if (VALID_CORRECTION_STATUSES.has(normCorr)) {
    if (normCorr === 'CORRECTED') {
      andConditions.push({ 'correctionHistory.0': { $exists: true } });
    } else if (normCorr === 'MANUAL') {
      andConditions.push({ source: 'ADMIN_MANUAL' });
    } else if (normCorr === 'ORIGINAL') {
      andConditions.push({
        source: { $ne: 'ADMIN_MANUAL' },
        'correctionHistory.0': { $exists: false },
      });
    }
  }

  if (search && String(search).trim()) {
    const searchOr = await buildSearchOrFilter({ search, tenantId });
    if (searchOr && searchOr.length) {
      andConditions.push({ $or: searchOr });
    }
  }

  if (andConditions.length > 0) {
    filteredQuery.$and = andConditions;
  }

  return { baseQuery, filteredQuery, range };
};

const normalizeAttendanceRecord = (obj) => {
  const emp = obj.employeeId && typeof obj.employeeId === 'object' ? obj.employeeId : null;
  const trainer = obj.trainerProfileId && typeof obj.trainerProfileId === 'object' ? obj.trainerProfileId : null;
  const trainerUser = trainer?.userId && typeof trainer.userId === 'object' ? trainer.userId : null;
  const client = obj.clientProfileId && typeof obj.clientProfileId === 'object' ? obj.clientProfileId : null;
  const user = obj.userId && typeof obj.userId === 'object' ? obj.userId : null;

  const isUnmapped = obj.attendanceStatus === 'UNMAPPED_USER' || obj.subjectType === 'UNKNOWN';

  // Preserve legacy userId fallback shape for backward compatibility
  if (!obj.userId && emp) {
    obj.userId = {
      _id: emp._id,
      name: `${emp.fullName} (${emp.employeeId})`,
      phone: emp.phone,
      email: emp.email,
    };
  } else if (!obj.userId && client) {
    obj.userId = client;
  }

  const personName = isUnmapped
    ? null
    : emp?.fullName || trainerUser?.name || client?.name || user?.name || null;

  const personCode =
    emp?.employeeId ||
    client?.clientId ||
    (trainer ? 'Trainer' : null) ||
    null;

  const personPhone = emp?.phone || trainerUser?.phone || trainer?.contactPhone || client?.phone || user?.phone || '';

  // Never use biometric enrollment images as profile photos
  const personPhoto =
    client?.profilePhoto?.url ||
    emp?.photoUrl ||
    trainer?.profilePhoto?.url ||
    trainer?.profileImage ||
    user?.profilePhoto?.url ||
    '';

  const personType = isUnmapped
    ? 'UNMAPPED'
    : obj.subjectType || (emp ? 'EMPLOYEE' : trainer ? 'TRAINER' : 'CLIENT');

  const isCorrected = Array.isArray(obj.correctionHistory) && obj.correctionHistory.length > 0;
  const recordStatus = isUnmapped
    ? 'UNMAPPED'
    : isCorrected
      ? 'CORRECTED'
      : obj.source === 'ADMIN_MANUAL'
        ? 'MANUAL'
        : 'ORIGINAL';

  return {
    ...obj,
    personName,
    personCode,
    personPhone,
    personPhoto,
    personType,
    isUnmapped,
    isCorrected,
    recordStatus,
    branchName: obj.branchId?.city || obj.branchId?.name || '',
    deviceName: obj.deviceId?.deviceName || '',
  };
};

const getAttendanceOverviewData = async ({
  tenantId,
  effectiveBranchId,
  queryParams,
}) => {
  const tz = await resolveTenantTimezone(tenantId);
  const {
    date,
    startDate,
    endDate,
    month,
    year,
    memberId,
    eventType,
    tab = 'ALL',
    source,
    deviceId,
    subjectType,
    correctionStatus,
    search,
    page: rawPage,
    limit: rawLimit,
  } = queryParams;

  const hasPagination = rawPage !== undefined || rawLimit !== undefined;
  const page = Math.max(1, parseInt(rawPage, 10) || 1);
  const limit = hasPagination
    ? Math.min(100, Math.max(1, parseInt(rawLimit, 10) || 25))
    : 500;

  const { baseQuery, filteredQuery, range } = await buildAttendanceQuery({
    tenantId,
    effectiveBranchId,
    tz,
    date,
    startDate,
    endDate,
    memberId,
    eventType,
    tab,
    source,
    deviceId,
    subjectType,
    correctionStatus,
    search,
  });

  // Monthly stats in gym timezone
  const targetParts = getDatePartsInTz(range.rangeStart, tz);
  const selYear = year ? parseInt(year, 10) : targetParts.year;
  const selMonth = month !== undefined && month !== '' ? parseInt(month, 10) + 1 : targetParts.month;
  const monthStartStr = `${selYear}-${String(selMonth).padStart(2, '0')}-01`;
  const lastDayOfMonth = new Date(Date.UTC(selYear, selMonth, 0)).getUTCDate();
  const monthEndStr = `${selYear}-${String(selMonth).padStart(2, '0')}-${String(lastDayOfMonth).padStart(2, '0')}`;
  const monthStart = startOfDayInTz(monthStartStr, tz);
  const monthEnd = endOfDayInTz(monthEndStr, tz);

  const monthQuery = {
    ...(tenantId ? { tenantId: new mongoose.Types.ObjectId(String(tenantId)) } : {}),
    ...(effectiveBranchId && effectiveBranchId !== 'ALL' && mongoose.Types.ObjectId.isValid(effectiveBranchId)
      ? { branchId: new mongoose.Types.ObjectId(String(effectiveBranchId)) }
      : {}),
    date: { $gte: monthStart, $lte: monthEnd },
  };

  const [rawRecords, totalCount, aggResult, monthCount, devicesOverview] = await Promise.all([
    Attendance.find(filteredQuery)
      .sort({ checkInTime: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('userId', 'name phone email profilePhoto role')
      .populate('clientProfileId', 'clientId name phone email profilePhoto currentMembershipId')
      .populate('employeeId', 'employeeId fullName phone email department designation photoUrl')
      .populate({
        path: 'trainerProfileId',
        select: 'userId specialization profilePhoto profileImage contactPhone',
        populate: { path: 'userId', select: 'name phone email profilePhoto' },
      })
      .populate('deviceId', 'deviceName model serialNumber devicePurpose')
      .populate('recordedBy', 'name email')
      .populate('correctionHistory.correctedBy', 'name email')
      .populate('mappingHistory.mappedBy', 'name email')
      .populate('branchId', 'name city code')
      .lean(),
    Attendance.countDocuments(filteredQuery),
    Attendance.aggregate([
      { $match: baseQuery },
      {
        $group: {
          _id: null,
          totalEvents: { $sum: 1 },
          checkIns: { $sum: { $cond: [{ $eq: ['$eventType', 'CHECK_IN'] }, 1, 0] } },
          checkOuts: { $sum: { $cond: [{ $eq: ['$eventType', 'CHECK_OUT'] }, 1, 0] } },
          unmappedCount: {
            $sum: {
              $cond: [
                {
                  $or: [
                    { $eq: ['$attendanceStatus', 'UNMAPPED_USER'] },
                    { $eq: ['$subjectType', 'UNKNOWN'] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          membersCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$subjectType', 'CLIENT'] },
                    { $ne: ['$attendanceStatus', 'UNMAPPED_USER'] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          staffCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $in: ['$subjectType', ['EMPLOYEE', 'TRAINER']] },
                    { $ne: ['$attendanceStatus', 'UNMAPPED_USER'] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          memberIds: {
            $addToSet: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$subjectType', 'CLIENT'] },
                    { $ne: ['$attendanceStatus', 'UNMAPPED_USER'] },
                  ],
                },
                { $ifNull: ['$clientProfileId', '$userId'] },
                '$$REMOVE',
              ],
            },
          },
          staffIds: {
            $addToSet: {
              $cond: [
                {
                  $and: [
                    { $in: ['$subjectType', ['EMPLOYEE', 'TRAINER']] },
                    { $ne: ['$attendanceStatus', 'UNMAPPED_USER'] },
                  ],
                },
                { $ifNull: ['$employeeId', { $ifNull: ['$trainerProfileId', '$userId'] }] },
                '$$REMOVE',
              ],
            },
          },
        },
      },
    ]),
    Attendance.countDocuments(monthQuery),
    biometricDeviceService
      .getDevicesOverview({
        tenantId,
        branchId: effectiveBranchId && effectiveBranchId !== 'ALL' ? effectiveBranchId : undefined,
      })
      .catch(() => ({ branchAvailability: [], bridge: null, devices: [] })),
  ]);

  const records = rawRecords.map(normalizeAttendanceRecord);
  const dailySummaries = summarizeDailyPunches(records);
  const agg = aggResult[0] || {
    totalEvents: 0,
    checkIns: 0,
    checkOuts: 0,
    unmappedCount: 0,
    membersCount: 0,
    staffCount: 0,
    memberIds: [],
    staffIds: [],
  };

  const uniqueMembers = (agg.memberIds || []).filter(Boolean).length;
  const uniqueStaff = (agg.staffIds || []).filter(Boolean).length;

  return {
    selectedDate: range.selectedDate,
    startDate: range.startDateStr,
    endDate: range.endDateStr,
    timezone: tz,
    count: records.length,
    records,
    dailySummaries,
    monthTotal: monthCount,
    summary: {
      totalEvents: agg.totalEvents,
      checkIns: agg.checkIns,
      checkOuts: agg.checkOuts,
      uniqueMembers,
      uniqueStaff,
      unmappedCount: agg.unmappedCount,
      monthTotal: monthCount,
      tabCounts: {
        all: agg.totalEvents,
        members: agg.membersCount,
        staff: agg.staffCount,
        unmapped: agg.unmappedCount,
      },
    },
    pagination: {
      page,
      limit,
      total: totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    },
    branchDeviceAvailability: devicesOverview.branchAvailability || [],
    bridgeStatus: devicesOverview.bridge || null,
    devices: (devicesOverview.devices || []).map((d) => ({
      _id: d._id,
      deviceName: d.deviceName,
      serialNumber: d.serialNumber,
      devicePurpose: d.devicePurpose || 'CHECK_IN',
      branchId: d.branchId?._id || d.branchId,
      branchName: d.branchId?.city || d.branchId?.name || '',
      effectiveStatus: d.effectiveStatus,
      operationalStatus: d.operationalStatus,
      lastSeenAt: d.lastSeenAt || d.lastDeviceHeartbeatAt || null,
      lastAdmsError: d.lastAdmsError || '',
      pendingCommandCount: d.pendingCommandCount || 0,
      isActive: d.isActive,
    })),
  };
};

const getAttendanceSessionsData = async ({ tenantId, effectiveBranchId, queryParams }) => {
  const tz = await resolveTenantTimezone(tenantId);
  const { date, startDate, endDate, tab = 'ALL', search, deviceId } = queryParams;

  const { filteredQuery, range } = await buildAttendanceQuery({
    tenantId,
    effectiveBranchId,
    tz,
    date,
    startDate,
    endDate,
    tab,
    deviceId,
    search,
  });

  const rawRecords = await Attendance.find(filteredQuery)
    .sort({ checkInTime: 1 })
    .limit(2000)
    .populate('userId', 'name phone email')
    .populate('clientProfileId', 'clientId name phone email')
    .populate('employeeId', 'employeeId fullName phone email department designation')
    .populate({
      path: 'trainerProfileId',
      select: 'userId specialization contactPhone',
      populate: { path: 'userId', select: 'name phone email' },
    })
    .populate('deviceId', 'deviceName model serialNumber devicePurpose')
    .populate('branchId', 'name city code')
    .lean();

  const normalized = rawRecords.map(normalizeAttendanceRecord);
  const summaries = summarizeDailyPunches(normalized);

  return {
    selectedDate: range.selectedDate,
    startDate: range.startDateStr,
    endDate: range.endDateStr,
    timezone: tz,
    summaries,
  };
};

const exportAttendanceCsvData = async ({ tenantId, effectiveBranchId, queryParams }) => {
  const tz = await resolveTenantTimezone(tenantId);
  const {
    date,
    startDate,
    endDate,
    memberId,
    eventType,
    tab = 'ALL',
    source,
    deviceId,
    subjectType,
    correctionStatus,
    search,
  } = queryParams;

  const { filteredQuery, range } = await buildAttendanceQuery({
    tenantId,
    effectiveBranchId,
    tz,
    date,
    startDate,
    endDate,
    memberId,
    eventType,
    tab,
    source,
    deviceId,
    subjectType,
    correctionStatus,
    search,
  });

  const rawRecords = await Attendance.find(filteredQuery)
    .sort({ checkInTime: -1 })
    .limit(20000)
    .populate('userId', 'name phone')
    .populate('clientProfileId', 'clientId name phone')
    .populate('employeeId', 'employeeId fullName phone')
    .populate({
      path: 'trainerProfileId',
      select: 'userId',
      populate: { path: 'userId', select: 'name phone' },
    })
    .populate('deviceId', 'deviceName')
    .populate('branchId', 'name city')
    .lean();

  const headers = [
    'Name',
    'ID',
    'Person Type',
    'Branch',
    'Attendance Date',
    'Attendance Time',
    'Event Direction',
    'Attendance Method',
    'Device',
    'Record Status',
  ];

  const rows = [headers.map(sanitizeCsvCell).join(',')];

  for (const raw of rawRecords) {
    const rec = normalizeAttendanceRecord(raw);
    const ts = rec.eventTime || rec.checkInTime;
    const d = ts ? new Date(ts) : null;
    const dateStr =
      d && !Number.isNaN(d.getTime())
        ? d.toLocaleDateString('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            timeZone: tz,
          })
        : '';
    const timeStr =
      d && !Number.isNaN(d.getTime())
        ? d.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
            timeZone: tz,
          })
        : '';

    const methodLabel =
      rec.source === 'ADMIN_MANUAL'
        ? 'Manual'
        : rec.source === 'QR'
          ? 'QR Scan'
          : rec.verificationMethod && !['UNKNOWN', 'MANUAL'].includes(rec.verificationMethod)
            ? `Biometric (${rec.verificationMethod})`
            : 'Biometric';

    const statusLabel =
      rec.recordStatus === 'CORRECTED'
        ? 'Corrected'
        : rec.recordStatus === 'MANUAL'
          ? 'Manually Recorded'
          : rec.recordStatus === 'UNMAPPED'
            ? 'Unmapped'
            : 'Original';

    const vals = [
      rec.personName || (rec.biometricUserId ? `Unmapped (${rec.biometricUserId})` : 'Unmapped'),
      rec.personCode || rec.biometricUserId || '',
      rec.personType === 'CLIENT'
        ? 'Member'
        : rec.personType === 'EMPLOYEE'
          ? 'Employee'
          : rec.personType === 'TRAINER'
            ? 'Trainer'
            : 'Unmapped',
      rec.branchName || '',
      dateStr,
      timeStr,
      rec.eventType === 'CHECK_OUT' ? 'Check-out' : rec.eventType === 'CHECK_IN' ? 'Check-in' : 'Unknown',
      methodLabel,
      rec.deviceName || (rec.source === 'ADMIN_MANUAL' ? 'Manual Entry' : ''),
      statusLabel,
    ];
    rows.push(vals.map(sanitizeCsvCell).join(','));
  }

  const filename =
    range.startDateStr === range.endDateStr
      ? `attendance_${range.startDateStr}.csv`
      : `attendance_${range.startDateStr}_to_${range.endDateStr}.csv`;

  return { csv: rows.join('\n'), filename, count: rawRecords.length };
};

const reconcileUnmappedAttendance = async ({
  attendanceId,
  targetType,
  targetId,
  adminUser,
  tenantId,
  adminBranchId,
}) => {
  if (!mongoose.Types.ObjectId.isValid(attendanceId)) {
    const err = new Error('Invalid attendance record ID.');
    err.statusCode = 400;
    throw err;
  }
  if (!['CLIENT', 'EMPLOYEE', 'TRAINER'].includes(targetType)) {
    const err = new Error('targetType must be CLIENT, EMPLOYEE, or TRAINER.');
    err.statusCode = 400;
    throw err;
  }
  if (!targetId || !mongoose.Types.ObjectId.isValid(targetId)) {
    const err = new Error('A valid target person ID is required.');
    err.statusCode = 400;
    throw err;
  }

  const attendance = await Attendance.findOne({ _id: attendanceId, tenantId });
  if (!attendance) {
    const err = new Error('Attendance record not found.');
    err.statusCode = 404;
    throw err;
  }

  if (adminBranchId && String(attendance.branchId) !== String(adminBranchId)) {
    const err = new Error('Forbidden: cannot reconcile attendance from another branch.');
    err.statusCode = 403;
    throw err;
  }

  let clientProfile = null;
  let employee = null;
  let trainerProfile = null;
  let linkedUserId = null;
  let targetBranchId = null;

  if (targetType === 'CLIENT') {
    clientProfile = await ClientProfile.findOne({ _id: targetId, tenantId });
    if (!clientProfile) {
      const err = new Error('Selected member profile not found.');
      err.statusCode = 404;
      throw err;
    }
    if (clientProfile.isDeleted) {
      const err = new Error('Cannot record attendance for a deleted member.');
      err.statusCode = 400;
      throw err;
    }
    linkedUserId = clientProfile.userId || null;
    targetBranchId = clientProfile.branchId;
  } else if (targetType === 'EMPLOYEE') {
    employee = await Employee.findOne({ _id: targetId, tenantId });
    if (!employee) {
      const err = new Error('Selected employee not found.');
      err.statusCode = 404;
      throw err;
    }
    linkedUserId = employee.userId || null;
    targetBranchId = employee.branchId;
  } else if (targetType === 'TRAINER') {
    trainerProfile = await TrainerProfile.findOne({ _id: targetId, tenantId });
    if (!trainerProfile) {
      const err = new Error('Selected trainer profile not found.');
      err.statusCode = 404;
      throw err;
    }
    linkedUserId = trainerProfile.userId || null;
    targetBranchId = trainerProfile.branchId;
  }

  if (targetBranchId && String(targetBranchId) !== String(attendance.branchId)) {
    const err = new Error('Branch mismatch: selected person belongs to a different branch than the attendance event.');
    err.statusCode = 409;
    throw err;
  }

  const bioId = String(attendance.biometricUserId || '').trim();
  if (attendance.deviceId && bioId) {
    const existingMapping = await BiometricUserMapping.findOne({
      deviceId: attendance.deviceId,
      biometricUserId: bioId,
    });
    if (existingMapping && existingMapping.status === 'ACTIVE') {
      const sameTarget =
        (targetType === 'CLIENT' && String(existingMapping.clientProfileId || '') === String(clientProfile._id)) ||
        (targetType === 'EMPLOYEE' && String(existingMapping.employeeId || '') === String(employee._id)) ||
        (targetType === 'TRAINER' && String(existingMapping.trainerProfileId || '') === String(trainerProfile._id));

      if (!sameTarget) {
        const err = new Error(`Biometric ID ${bioId} on this device is already mapped to another person.`);
        err.statusCode = 409;
        throw err;
      }
    }

    await BiometricUserMapping.findOneAndUpdate(
      { deviceId: attendance.deviceId, biometricUserId: bioId },
      {
        $set: {
          tenantId,
          deviceId: attendance.deviceId,
          branchId: attendance.branchId,
          biometricUserId: bioId,
          subjectType: targetType,
          clientProfileId: clientProfile ? clientProfile._id : null,
          employeeId: employee ? employee._id : null,
          trainerProfileId: trainerProfile ? trainerProfile._id : null,
          userId: linkedUserId,
          status: 'ACTIVE',
          source: 'ADMIN_MANUAL',
          mappedBy: adminUser?._id || null,
          mappedAt: new Date(),
        },
      },
      { upsert: true, returnDocument: 'after' }
    );
  }

  let resolvedAttendanceStatus = 'SUCCESS';
  let resolvedMembershipStatus = 'N/A';
  if (clientProfile) {
    const elig = await evaluateClientMembershipEligibility(clientProfile._id, {
      tenantId,
      atDate: attendance.eventTime || attendance.checkInTime || new Date(),
    }).catch(() => null);
    if (elig) {
      resolvedMembershipStatus = elig.membershipStatus || 'NO_MEMBERSHIP';
      if (elig.eligibilityStatus === 'EXPIRED') resolvedAttendanceStatus = 'FLAGGED_EXPIRED';
      else if (elig.eligibilityStatus === 'FROZEN') resolvedAttendanceStatus = 'FLAGGED_FROZEN';
      else if (elig.eligibilityStatus === 'SUSPENDED') resolvedAttendanceStatus = 'FLAGGED_SUSPENDED';
      else if (elig.eligibilityStatus === 'CANCELLED') resolvedAttendanceStatus = 'FLAGGED_CANCELLED';
      else if (elig.eligibilityStatus === 'NO_MEMBERSHIP') resolvedAttendanceStatus = 'FLAGGED_NO_MEMBERSHIP';
    }
  }

  const matchFilter =
    attendance.deviceId && bioId
      ? {
          tenantId,
          deviceId: attendance.deviceId,
          biometricUserId: bioId,
          $or: [{ attendanceStatus: 'UNMAPPED_USER' }, { subjectType: 'UNKNOWN' }],
        }
      : { _id: attendance._id, tenantId };

  const auditEntry = {
    mappedBy: adminUser?._id || null,
    mappedAt: new Date(),
    biometricUserId: bioId,
    subjectType: targetType,
    subjectId: clientProfile?._id || employee?._id || trainerProfile?._id,
    note: `Reconciled unmapped biometric ID ${bioId || '(none)'} to ${targetType}`,
  };

  const updateRes = await Attendance.updateMany(matchFilter, {
    $set: {
      subjectType: targetType,
      clientProfileId: clientProfile ? clientProfile._id : null,
      employeeId: employee ? employee._id : null,
      trainerProfileId: trainerProfile ? trainerProfile._id : null,
      userId: linkedUserId,
      attendanceStatus: resolvedAttendanceStatus,
      membershipStatusAtEvent: resolvedMembershipStatus,
    },
    $push: { mappingHistory: auditEntry },
  });

  const updated = await Attendance.findById(attendance._id)
    .populate('userId', 'name phone email')
    .populate('clientProfileId', 'clientId name phone email')
    .populate('employeeId', 'employeeId fullName phone email')
    .populate({
      path: 'trainerProfileId',
      select: 'userId specialization',
      populate: { path: 'userId', select: 'name phone email' },
    })
    .populate('deviceId', 'deviceName serialNumber devicePurpose')
    .populate('branchId', 'name city')
    .lean();

  const dashboardCache = require('../utils/dashboardCache');
  dashboardCache.invalidateOnAttendance(tenantId);

  try {
    const { recordAuditEvent } = require('./employeeAuditService');
    await recordAuditEvent({
      actor: adminUser,
      tenantId,
      branchId: attendance.branchId,
      action: 'ATTENDANCE_UNMAPPED_RECONCILED',
      module: 'BIOMETRIC_ATTENDANCE',
      targetEntity: 'Attendance',
      targetId: attendance._id,
      newValues: {
        biometricUserId: bioId,
        subjectType: targetType,
        targetId: clientProfile?._id || employee?._id || trainerProfile?._id,
        updatedCount: updateRes.modifiedCount || 1,
      },
      reason: auditEntry.note,
    });
  } catch (_) {
    // non-blocking audit write
  }

  return {
    updatedCount: updateRes.modifiedCount || 1,
    record: normalizeAttendanceRecord(updated),
  };
};

module.exports = {
  getAttendanceOverviewData,
  getAttendanceSessionsData,
  exportAttendanceCsvData,
  reconcileUnmappedAttendance,
  sanitizeCsvCell,
  normalizeAttendanceRecord,
};
