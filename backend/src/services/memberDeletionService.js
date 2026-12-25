const mongoose = require('mongoose');
const crypto = require('crypto');
const ClientProfile = require('../models/ClientProfile');
const User = require('../models/User');
const Membership = require('../models/Membership');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Attendance = require('../models/Attendance');
const Branch = require('../models/Branch');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const PlatformAuditLog = require('../models/PlatformAuditLog');

const STRICT_PIN_RE = /^[1-9]\d{0,8}$/;
const ONLINE_WINDOW_MS = 2 * 60 * 1000;

function computeDeviceEffectiveStatus(device) {
  if (!device || device.isActive === false || device.status === 'INACTIVE') return 'INACTIVE';
  if (device.lastSeenAt && Date.now() - new Date(device.lastSeenAt).getTime() <= ONLINE_WINDOW_MS) {
    return 'ONLINE';
  }
  return 'OFFLINE';
}

function deviceSupportsRemoteDelete(device) {
  if (!device) return false;
  if (device.supportsRemoteEnrollment === true) return true;
  if (device.capabilities?.supportsRemoteUserSync === true) return true;
  return device.supportsRemoteEnrollment !== false;
}

function getAdminBranchId(adminUser) {
  const b = adminUser?.branchId?._id || adminUser?.branchId || null;
  return b ? String(b) : null;
}

function buildTenantFilter(tenantId) {
  if (!tenantId) return {};
  return {
    tenantId: mongoose.Types.ObjectId.isValid(String(tenantId))
      ? new mongoose.Types.ObjectId(String(tenantId))
      : tenantId,
  };
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function resolveTargetProfiles({
  tenantId,
  adminUser,
  memberIds = [],
  selectAllMatching = false,
  filters = {},
}) {
  const tenantFilter = buildTenantFilter(tenantId);
  const adminBranch = getAdminBranchId(adminUser);

  if (selectAllMatching) {
    const query = { ...tenantFilter, isDeleted: { $ne: true } };
    if (adminBranch) {
      query.branchId = new mongoose.Types.ObjectId(adminBranch);
    } else if (filters.branchId && filters.branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(filters.branchId)) {
      query.branchId = new mongoose.Types.ObjectId(filters.branchId);
    }

    if (filters.accountStatus && filters.accountStatus !== 'ALL') {
      query.status = String(filters.accountStatus).toUpperCase();
    }
    if (filters.trainerId && filters.trainerId !== 'ALL' && mongoose.Types.ObjectId.isValid(filters.trainerId)) {
      query.trainerId = new mongoose.Types.ObjectId(filters.trainerId);
    }
    if (filters.search && String(filters.search).trim()) {
      const rx = new RegExp(escapeRegex(String(filters.search).trim()), 'i');
      query.$or = [{ name: rx }, { clientId: rx }, { phone: rx }, { email: rx }];
    }

    let profiles = await ClientProfile.find(query).lean();

    if (filters.membershipStatus && filters.membershipStatus !== 'ALL') {
      const mStatus = String(filters.membershipStatus).toUpperCase();
      const profileIds = profiles.map((p) => p._id);
      const userIds = profiles.map((p) => p.userId).filter(Boolean);
      const mems = await Membership.find({
        ...tenantFilter,
        $or: [{ clientProfileId: { $in: profileIds } }, { userId: { $in: userIds } }],
      })
        .select('clientProfileId userId status expiryDate')
        .lean();

      const now = new Date();
      const soon = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      const byOwner = new Map();
      for (const m of mems) {
        const keys = [m.clientProfileId && String(m.clientProfileId), m.userId && String(m.userId)].filter(Boolean);
        for (const k of keys) {
          if (!byOwner.has(k)) byOwner.set(k, []);
          byOwner.get(k).push(m);
        }
      }

      profiles = profiles.filter((p) => {
        const list = [
          ...(byOwner.get(String(p._id)) || []),
          ...(p.userId ? byOwner.get(String(p.userId)) || [] : []),
        ];
        if (mStatus === 'NO_MEMBERSHIP') return list.length === 0;
        if (mStatus === 'ACTIVE') return list.some((m) => m.status === 'ACTIVE' && new Date(m.expiryDate) >= now);
        if (mStatus === 'EXPIRING_SOON') {
          return list.some((m) => m.status === 'ACTIVE' && new Date(m.expiryDate) >= now && new Date(m.expiryDate) <= soon);
        }
        if (mStatus === 'EXPIRED') return list.some((m) => m.status === 'EXPIRED' || (m.status === 'ACTIVE' && new Date(m.expiryDate) < now));
        if (mStatus === 'FROZEN' || mStatus === 'PAUSED') return list.some((m) => ['FROZEN', 'PAUSED'].includes(m.status));
        return true;
      });
    }

    return profiles;
  }

  const validIds = (Array.isArray(memberIds) ? memberIds : [])
    .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    .map((id) => new mongoose.Types.ObjectId(String(id)));

  if (validIds.length === 0) {
    const err = new Error('Select at least one valid member.');
    err.statusCode = 400;
    throw err;
  }

  const profiles = await ClientProfile.find({
    ...tenantFilter,
    $or: [{ _id: { $in: validIds } }, { userId: { $in: validIds } }],
  }).lean();

  if (adminBranch) {
    const unauthorized = profiles.some((p) => p.branchId && String(p.branchId) !== adminBranch);
    if (unauthorized) {
      const err = new Error('Forbidden: cannot delete members belonging to another branch.');
      err.statusCode = 403;
      throw err;
    }
  }

  return profiles;
}

async function computeMemberDeletionDetails(profiles, tenantId) {
  if (!profiles.length) {
    return {
      membersSummary: [],
      associatedDevices: [],
      totalOutstandingBalance: 0,
      activeMembershipsCount: 0,
      enrolledBiometricCount: 0,
    };
  }

  const tenantFilter = buildTenantFilter(tenantId);
  const profileIds = profiles.map((p) => p._id);
  const userIds = profiles.map((p) => p.userId).filter(Boolean);
  const branchIds = [...new Set(profiles.map((p) => p.branchId).filter(Boolean).map(String))];
  const clientPins = profiles.map((p) => p.clientId).filter((c) => STRICT_PIN_RE.test(String(c || '')));

  const [branches, memberships, invoices, enrollments, mappings] = await Promise.all([
    Branch.find({ _id: { $in: branchIds } }).select('name city').lean(),
    Membership.find({
      ...tenantFilter,
      $or: [{ clientProfileId: { $in: profileIds } }, { userId: { $in: userIds } }],
    })
      .select('clientProfileId userId status expiryDate planName outstandingAmount')
      .lean(),
    Invoice.find({
      ...tenantFilter,
      status: { $nin: ['CANCELLED', 'REFUNDED', 'PAID'] },
      balanceAmount: { $gt: 0 },
      $or: [{ clientProfileId: { $in: profileIds } }, { clientId: { $in: userIds } }],
    })
      .select('clientProfileId clientId balanceAmount')
      .lean(),
    BiometricEnrollment.find({
      ...tenantFilter,
      $or: [
        { clientProfileId: { $in: profileIds } },
        { userId: { $in: userIds } },
        ...(clientPins.length ? [{ biometricUserId: { $in: clientPins } }] : []),
      ],
    })
      .select('clientProfileId userId assignedDeviceId biometricUserId status faceEnrollmentStatus fingerprintEnrollmentStatus')
      .lean(),
    BiometricUserMapping.find({
      ...tenantFilter,
      $or: [
        { userId: { $in: [...profileIds, ...userIds] } },
        ...(clientPins.length ? [{ biometricUserId: { $in: clientPins } }] : []),
      ],
    })
      .select('userId deviceId biometricUserId status')
      .lean(),
  ]);

  const branchMap = new Map(branches.map((b) => [String(b._id), b.name || b.city || 'Branch']));
  const deviceIds = [
    ...new Set([
      ...enrollments.map((e) => e.assignedDeviceId).filter(Boolean).map(String),
      ...mappings.map((m) => m.deviceId).filter(Boolean).map(String),
    ]),
  ];

  const devices = deviceIds.length
    ? await BiometricDevice.find({ _id: { $in: deviceIds }, isDeleted: { $ne: true } })
        .select('deviceName serialNumber devicePurpose isActive status lastSeenAt supportsRemoteEnrollment capabilities')
        .lean()
    : [];
  const deviceMap = new Map(
    devices.map((d) => [
      String(d._id),
      {
        deviceId: String(d._id),
        deviceName: d.deviceName,
        serialNumber: d.serialNumber,
        devicePurpose: d.devicePurpose || 'CHECK_IN',
        effectiveStatus: computeDeviceEffectiveStatus(d),
        supportsRemoteUserSync: deviceSupportsRemoteDelete(d),
      },
    ])
  );

  let totalOutstandingBalance = 0;
  let activeMembershipsCount = 0;
  let enrolledBiometricCount = 0;

  const membersSummary = profiles.map((p) => {
    const pId = String(p._id);
    const uId = p.userId ? String(p.userId) : null;
    const myMems = memberships.filter(
      (m) => String(m.clientProfileId || '') === pId || (uId && String(m.userId || '') === uId)
    );
    const activeMem = myMems.find((m) => ['ACTIVE', 'FROZEN', 'PAUSED', 'UPCOMING'].includes(m.status));
    if (activeMem) activeMembershipsCount += 1;

    const invBal = invoices
      .filter((inv) => String(inv.clientProfileId || '') === pId || (uId && String(inv.clientId || '') === uId))
      .reduce((sum, inv) => sum + Number(inv.balanceAmount || 0), 0);
    const memBal = myMems.reduce((sum, m) => sum + Number(m.outstandingAmount || 0), 0);
    const outstandingBalance = Math.max(invBal, memBal);
    totalOutstandingBalance += outstandingBalance;

    const myEnrollments = enrollments.filter(
      (e) =>
        String(e.clientProfileId || '') === pId ||
        (uId && String(e.userId || '') === uId) ||
        (p.clientId && e.biometricUserId === p.clientId)
    );
    const myMappings = mappings.filter(
      (m) =>
        String(m.userId || '') === pId ||
        (uId && String(m.userId || '') === uId) ||
        (p.clientId && m.biometricUserId === p.clientId)
    );
    const hasBio =
      myEnrollments.some((e) => e.status !== 'REVOKED' && e.status !== 'NOT_STARTED') ||
      myMappings.some((m) => m.status === 'ACTIVE');
    if (hasBio) enrolledBiometricCount += 1;

    const myDeviceIds = [
      ...new Set([
        ...myEnrollments.map((e) => e.assignedDeviceId).filter(Boolean).map(String),
        ...myMappings.map((m) => m.deviceId).filter(Boolean).map(String),
      ]),
    ];

    return {
      id: pId,
      name: p.name || 'Unnamed Member',
      clientId: p.clientId || '',
      branchName: branchMap.get(String(p.branchId || '')) || 'Branch',
      membershipStatus: activeMem ? activeMem.status : myMems[0]?.status || 'NONE',
      outstandingBalance,
      hasBiometricEnrollment: hasBio,
      associatedDevices: myDeviceIds.map((id) => deviceMap.get(id)).filter(Boolean),
    };
  });

  return {
    membersSummary,
    associatedDevices: Array.from(deviceMap.values()),
    totalOutstandingBalance,
    activeMembershipsCount,
    enrolledBiometricCount,
  };
}

async function getMemberDeletionPreview({
  tenantId,
  adminUser,
  memberIds = [],
  selectAllMatching = false,
  filters = {},
}) {
  const profiles = await resolveTargetProfiles({
    tenantId,
    adminUser,
    memberIds,
    selectAllMatching,
    filters,
  });

  const eligible = profiles.filter((p) => !p.isDeleted);
  const alreadyDeletedCount = profiles.length - eligible.length;
  const details = await computeMemberDeletionDetails(eligible, tenantId);

  return {
    totalSelected: profiles.length,
    eligibleCount: eligible.length,
    alreadyDeletedCount,
    ...details,
  };
}

async function queueBiometricCleanupForMember({ profile, tenantId, adminUser, now }) {
  const tenantFilter = buildTenantFilter(tenantId);
  const pId = profile._id;
  const uId = profile.userId || null;
  const pin = STRICT_PIN_RE.test(String(profile.clientId || '')) ? String(profile.clientId).trim() : '';

  const [enrollments, mappings] = await Promise.all([
    BiometricEnrollment.find({
      ...tenantFilter,
      $or: [
        { clientProfileId: pId },
        ...(uId ? [{ userId: uId }] : []),
        ...(pin ? [{ biometricUserId: pin }] : []),
      ],
    }).lean(),
    BiometricUserMapping.find({
      ...tenantFilter,
      $or: [
        { clientProfileId: pId },
        { userId: pId },
        ...(uId ? [{ userId: uId }] : []),
        ...(pin ? [{ biometricUserId: pin }] : []),
      ],
    }).lean(),
  ]);

  if (!enrollments.length && !mappings.length) {
    return {
      biometricRemovalStatus: 'NONE',
      summary: { devices: [], queuedCommands: 0, unsupportedDevices: 0 },
    };
  }

  // Revoke enrollments & mark mappings inactive (preserving PIN reservation until device ack)
  await Promise.all([
    BiometricEnrollment.updateMany(
      { _id: { $in: enrollments.map((e) => e._id) } },
      {
        $set: {
          status: 'REVOKED',
          accessControlStatus: 'DENIED',
          accessSyncStatus: 'QUEUED',
          lastAccessSyncAt: now,
        },
      }
    ),
    BiometricUserMapping.updateMany(
      { _id: { $in: mappings.map((m) => m._id) } },
      { $set: { status: 'INACTIVE' } }
    ),
  ]);

  const deviceIds = [
    ...new Set([
      ...enrollments.map((e) => e.assignedDeviceId).filter(Boolean).map(String),
      ...mappings.map((m) => m.deviceId).filter(Boolean).map(String),
    ]),
  ];

  const devices = deviceIds.length
    ? await BiometricDevice.find({ _id: { $in: deviceIds }, isDeleted: { $ne: true } }).lean()
    : [];

  if (!devices.length || !pin) {
    return {
      biometricRemovalStatus: 'NONE',
      summary: { devices: [], queuedCommands: 0, unsupportedDevices: 0 },
    };
  }

  const deviceResults = [];
  let queuedCommands = 0;
  let unsupportedDevices = 0;

  for (const dev of devices) {
    const effStatus = computeDeviceEffectiveStatus(dev);
    if (!deviceSupportsRemoteDelete(dev)) {
      unsupportedDevices += 1;
      deviceResults.push({
        deviceId: String(dev._id),
        deviceName: dev.deviceName,
        serialNumber: dev.serialNumber,
        deviceStatus: effStatus,
        commandStatus: 'UNSUPPORTED_HARDWARE',
        message: 'Hardware does not support remote user deletion via ADMS.',
      });
      continue;
    }

    const commandId = `DEL-${pin}-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const commandPayload = `DATA DELETE USERINFO PIN=${pin}`;
    await BiometricDeviceCommand.create({
      tenantId: dev.tenantId || tenantId || null,
      deviceId: dev._id,
      branchId: dev.branchId,
      commandId,
      commandType: 'DATA_DELETE_USERINFO',
      commandPayload,
      targetPin: pin,
      accessControlAction: 'DELETE_USER',
      status: 'PENDING',
      createdBy: adminUser?._id || null,
    });
    queuedCommands += 1;
    deviceResults.push({
      deviceId: String(dev._id),
      deviceName: dev.deviceName,
      serialNumber: dev.serialNumber,
      deviceStatus: effStatus,
      commandId,
      commandStatus: 'PENDING',
      message:
        effStatus === 'OFFLINE'
          ? 'Device offline — deletion queued for delivery on reconnect.'
          : 'Deletion command queued for ADMS delivery.',
    });
  }

  const biometricRemovalStatus =
    queuedCommands > 0
      ? 'PENDING'
      : unsupportedDevices > 0
        ? 'UNSUPPORTED_HARDWARE'
        : 'NONE';

  return {
    biometricRemovalStatus,
    summary: {
      pin,
      devices: deviceResults,
      queuedCommands,
      unsupportedDevices,
    },
  };
}

async function softDeleteSingleProfile({
  profile,
  tenantId,
  adminUser,
  reason = '',
  isBulk = false,
  now = new Date(),
}) {
  if (profile.isDeleted) {
    return {
      id: String(profile._id),
      clientId: profile.clientId,
      name: profile.name,
      status: 'SKIPPED',
      reason: 'Already deleted',
    };
  }

  const cleanReason = String(reason || '').trim() || 'Deleted by administrator';
  const tenantFilter = buildTenantFilter(tenantId);

  const bioCleanup = await queueBiometricCleanupForMember({
    profile,
    tenantId,
    adminUser,
    now,
  });

  // Soft-delete ClientProfile (preserving clientId, historical references, and audit metadata)
  await ClientProfile.updateOne(
    { _id: profile._id, ...tenantFilter },
    {
      $set: {
        isDeleted: true,
        deletedAt: now,
        deletedBy: adminUser?._id || null,
        deletionReason: cleanReason,
        preDeletionStatus: profile.status || 'ACTIVE',
        status: 'INACTIVE',
        trainerId: null,
        biometricRemovalStatus: bioCleanup.biometricRemovalStatus,
        biometricRemovalUpdatedAt: now,
        biometricRemovalSummary: bioCleanup.summary,
      },
    }
  );

  // Disable login & revoke active JWTs if linked User exists
  if (profile.userId) {
    await User.updateOne(
      { _id: profile.userId, role: 'CLIENT', ...tenantFilter },
      {
        $set: {
          isDeleted: true,
          deletedAt: now,
          status: 'INACTIVE',
        },
        $inc: { tokenVersion: 1 },
      }
    );
  }

  // Cancel active/frozen/upcoming/pending memberships; preserve historical payments, invoices & attendance
  await Membership.updateMany(
    {
      ...tenantFilter,
      $or: [
        { clientProfileId: profile._id },
        ...(profile.userId ? [{ userId: profile.userId }] : []),
      ],
      status: { $in: ['ACTIVE', 'PENDING_PAYMENT', 'FROZEN', 'PAUSED', 'UPCOMING'] },
    },
    {
      $set: {
        status: 'CANCELLED',
        renewalRequested: false,
        cancelledAt: now,
        cancellationReason: `Member deleted: ${cleanReason}`,
      },
    }
  );

  const { recordAuditEvent } = require('./employeeAuditService');
  await recordAuditEvent({
    actor: adminUser,
    actorUserId: adminUser?._id || null,
    actorRole: adminUser?.role || 'ADMIN',
    action: isBulk ? 'MEMBER_BULK_DELETE' : 'MEMBER_DELETE',
    module: 'MEMBER_DELETION',
    targetEntity: 'ClientProfile',
    targetId: String(profile._id),
    entityDisplayId: profile.clientId || '',
    entityName: profile.name || '',
    tenantId: tenantId || profile.tenantId || null,
    branchId: profile.branchId || null,
    changedFields: ['isDeleted', 'status'],
    previousState: {
      clientId: profile.clientId,
      name: profile.name || '',
      branchId: profile.branchId ? String(profile.branchId) : null,
      status: profile.status,
      isDeleted: false,
    },
    newState: {
      clientId: profile.clientId,
      name: profile.name || '',
      branchId: profile.branchId ? String(profile.branchId) : null,
      isDeleted: true,
      biometricRemovalStatus: bioCleanup.biometricRemovalStatus,
      queuedCommands: bioCleanup.summary?.queuedCommands || 0,
      operationType: isBulk ? 'BULK' : 'INDIVIDUAL',
      result: 'SUCCESS',
    },
    reason: cleanReason,
    severity: isBulk ? 'CRITICAL' : 'SENSITIVE',
  });

  try {
    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(tenantId || profile.tenantId || null);
  } catch {}

  return {
    id: String(profile._id),
    clientId: profile.clientId,
    name: profile.name,
    status: 'DELETED',
    biometricRemovalStatus: bioCleanup.biometricRemovalStatus,
  };
}

async function softDeleteMembers({
  tenantId,
  adminUser,
  memberIds = [],
  selectAllMatching = false,
  filters = {},
  reason = '',
}) {
  const profiles = await resolveTargetProfiles({
    tenantId,
    adminUser,
    memberIds,
    selectAllMatching,
    filters,
  });

  if (profiles.length === 0) {
    return {
      deletedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      results: [],
    };
  }

  const now = new Date();
  const isBulk = profiles.length > 1 || selectAllMatching;

  let deletedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const results = [];

  for (const profile of profiles) {
    try {
      const outcome = await softDeleteSingleProfile({
        profile,
        tenantId,
        adminUser,
        reason,
        isBulk,
        now,
      });
      if (outcome.status === 'SKIPPED') {
        skippedCount += 1;
      } else {
        deletedCount += 1;
      }
      results.push(outcome);
    } catch (err) {
      failedCount += 1;
      results.push({
        id: String(profile._id),
        clientId: profile.clientId,
        name: profile.name,
        status: 'FAILED',
        error: err.message || 'Deletion failed',
      });
    }
  }

  return {
    deletedCount,
    skippedCount,
    failedCount,
    results,
  };
}

async function getDeletedMembers({ tenantId, adminUser, query = {} }) {
  const tenantFilter = buildTenantFilter(tenantId);
  const adminBranch = getAdminBranchId(adminUser);

  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
  const skip = (page - 1) * limit;

  const filter = { ...tenantFilter, isDeleted: true };
  if (adminBranch) {
    filter.branchId = new mongoose.Types.ObjectId(adminBranch);
  } else if (query.branchId && query.branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(query.branchId)) {
    filter.branchId = new mongoose.Types.ObjectId(query.branchId);
  }

  if (query.deletedFrom || query.deletedTo) {
    filter.deletedAt = {};
    if (query.deletedFrom) filter.deletedAt.$gte = new Date(query.deletedFrom);
    if (query.deletedTo) {
      const end = new Date(query.deletedTo);
      end.setHours(23, 59, 59, 999);
      filter.deletedAt.$lte = end;
    }
  }

  if (query.search && String(query.search).trim()) {
    const rx = new RegExp(escapeRegex(String(query.search).trim()), 'i');
    filter.$or = [{ name: rx }, { clientId: rx }, { phone: rx }, { email: rx }];
  }

  const allowedDeletedSortFields = ['deletedAt', 'name', 'clientId', 'createdAt'];
  const sortBy = allowedDeletedSortFields.includes(String(query.sortBy))
    ? String(query.sortBy)
    : 'deletedAt';
  const sortOrder = String(query.sortOrder).toLowerCase() === 'asc' ? 1 : -1;

  let items;
  let total;

  if (sortBy === 'clientId') {
    const { compareMemberIds, compareNullableDates } = require('../utils/memberSort');
    const allMatched = await ClientProfile.find(filter)
      .select('_id clientId deletedAt')
      .lean();
    total = allMatched.length;
    allMatched.sort(
      (a, b) =>
        compareMemberIds(a.clientId, b.clientId, sortOrder) ||
        compareNullableDates(a.deletedAt, b.deletedAt, -1) ||
        String(a._id).localeCompare(String(b._id))
    );
    const pageIds = allMatched.slice(skip, skip + limit).map((d) => d._id);
    const pageDocs =
      pageIds.length > 0
        ? await ClientProfile.find({ _id: { $in: pageIds } })
            .populate('branchId', 'name city')
            .populate('deletedBy', 'name email role')
            .lean()
        : [];
    const byId = new Map(pageDocs.map((d) => [String(d._id), d]));
    items = pageIds.map((id) => byId.get(String(id))).filter(Boolean);
  } else {
    let findQuery = ClientProfile.find(filter)
      .populate('branchId', 'name city')
      .populate('deletedBy', 'name email role')
      .sort({ [sortBy]: sortOrder, _id: sortOrder })
      .skip(skip)
      .limit(limit);
    if (sortBy === 'name') {
      findQuery = findQuery.collation({ locale: 'en', strength: 2 });
    }
    [items, total] = await Promise.all([
      findQuery.lean(),
      ClientProfile.countDocuments(filter),
    ]);
  }

  const pins = items.map((i) => i.clientId).filter((c) => STRICT_PIN_RE.test(String(c || '')));
  const cmds = pins.length
    ? await BiometricDeviceCommand.find({
        ...tenantFilter,
        targetPin: { $in: pins },
        accessControlAction: 'DELETE_USER',
      })
        .select('targetPin status deviceId commandId error completedAt')
        .sort({ createdAt: -1 })
        .lean()
    : [];

  const cmdsByPin = new Map();
  for (const c of cmds) {
    if (!cmdsByPin.has(c.targetPin)) cmdsByPin.set(c.targetPin, []);
    cmdsByPin.get(c.targetPin).push(c);
  }

  const members = items.map((m) => {
    const pinCmds = m.clientId ? cmdsByPin.get(m.clientId) || [] : [];
    const hasFailed = pinCmds.some((c) => c.status === 'FAILED');
    const hasSent = pinCmds.some((c) => c.status === 'SENT');
    const hasPending = pinCmds.some((c) => c.status === 'PENDING');
    const hasAck = pinCmds.some((c) => c.status === 'ACKNOWLEDGED' || c.status === 'COMPLETED');
    const liveBioStatus =
      pinCmds.length === 0
        ? m.biometricRemovalStatus || 'NONE'
        : hasFailed
          ? 'FAILED'
          : hasSent
            ? 'REMOVING'
            : hasPending
              ? (hasAck ? 'PARTIAL' : 'PENDING')
              : hasAck
                ? 'ACKNOWLEDGED'
                : m.biometricRemovalStatus || 'NONE';

    return {
      id: String(m._id),
      clientId: m.clientId || '',
      name: m.name || 'Unnamed Member',
      phone: m.phone || '',
      email: m.email || '',
      branch: m.branchId ? { _id: m.branchId._id, name: m.branchId.name, city: m.branchId.city } : null,
      deletedAt: m.deletedAt,
      createdAt: m.createdAt,
      deletedBy: m.deletedBy ? { _id: m.deletedBy._id, name: m.deletedBy.name, email: m.deletedBy.email } : null,
      deletionReason: m.deletionReason || '',
      biometricRemovalStatus: liveBioStatus,
      biometricRemovalSummary: m.biometricRemovalSummary || null,
      canRetryBiometricRemoval: hasFailed,
    };
  });

  return {
    members,
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

async function restoreMember({ tenantId, adminUser, memberId, reason = '' }) {
  if (!mongoose.Types.ObjectId.isValid(String(memberId))) {
    const err = new Error('Invalid member ID.');
    err.statusCode = 400;
    throw err;
  }

  const tenantFilter = buildTenantFilter(tenantId);
  const adminBranch = getAdminBranchId(adminUser);

  const profile = await ClientProfile.findOne({
    ...tenantFilter,
    $or: [{ _id: memberId }, { userId: memberId }],
  });

  if (!profile) {
    const err = new Error('Member not found.');
    err.statusCode = 404;
    throw err;
  }
  if (adminBranch && profile.branchId && String(profile.branchId) !== adminBranch) {
    const err = new Error('Forbidden: cannot restore a member from another branch.');
    err.statusCode = 403;
    throw err;
  }
  if (!profile.isDeleted) {
    const err = new Error('Member is not deleted.');
    err.statusCode = 400;
    throw err;
  }

  const restoredStatus = profile.preDeletionStatus && profile.preDeletionStatus !== 'INACTIVE'
    ? profile.preDeletionStatus
    : 'ACTIVE';
  const biometricReenrollmentRequired = ['PENDING', 'PARTIAL', 'ACKNOWLEDGED', 'VERIFIED', 'FAILED'].includes(
    profile.biometricRemovalStatus
  );

  // Prevent restoring into a duplicate active Member ID conflict
  if (profile.clientId) {
    const dupProfile = await ClientProfile.exists({
      ...tenantFilter,
      clientId: profile.clientId,
      isDeleted: { $ne: true },
      _id: { $ne: profile._id },
    });
    if (dupProfile) {
      const err = new Error(`Cannot restore member: Member ID ${profile.clientId} is already assigned to another active member.`);
      err.statusCode = 409;
      throw err;
    }
  }

  profile.isDeleted = false;
  profile.deletedAt = null;
  profile.deletedBy = null;
  profile.deletionReason = '';
  profile.status = restoredStatus;
  profile.preDeletionStatus = '';
  await profile.save();

  if (profile.clientId) {
    const { isValidNumericMemberId } = require('./memberIdService');
    if (isValidNumericMemberId(profile.clientId)) {
      const IdentityReservation = require('../models/IdentityReservation');
      await IdentityReservation.findOneAndUpdate(
        { ...tenantFilter, numericId: profile.clientId },
        {
          $set: {
            tenantId: tenantId || profile.tenantId || null,
            numericId: profile.clientId,
            numericValue: parseInt(profile.clientId, 10),
            subjectType: 'CLIENT',
            status: 'COMMITTED',
            targetId: profile._id,
            quarantineReason: '',
            quarantinedAt: null,
          },
        },
        { upsert: true }
      ).catch(() => {});
    }
  }

  if (profile.userId) {
    await User.updateOne(
      { _id: profile.userId, role: 'CLIENT', ...tenantFilter },
      { $set: { isDeleted: false, deletedAt: null, status: restoredStatus === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE' } }
    );
  }

  const { recordAuditEvent } = require('./employeeAuditService');
  await recordAuditEvent({
    actor: adminUser,
    actorUserId: adminUser?._id || null,
    actorRole: adminUser?.role || 'ADMIN',
    action: 'MEMBER_RESTORE',
    module: 'MEMBER_DELETION',
    targetEntity: 'ClientProfile',
    targetId: String(profile._id),
    entityDisplayId: profile.clientId || '',
    entityName: profile.name || '',
    tenantId: tenantId || profile.tenantId || null,
    branchId: profile.branchId || null,
    changedFields: ['isDeleted', 'status'],
    previousState: { isDeleted: true, clientId: profile.clientId, name: profile.name || '', branchId: profile.branchId ? String(profile.branchId) : null },
    newState: {
      isDeleted: false,
      clientId: profile.clientId,
      name: profile.name || '',
      branchId: profile.branchId ? String(profile.branchId) : null,
      status: restoredStatus,
      biometricReenrollmentRequired,
      result: 'SUCCESS',
    },
    reason: String(reason || '').trim() || 'Restored by administrator',
    severity: 'INFO',
  });

  try {
    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(tenantId || profile.tenantId || null);
  } catch {}

  return {
    id: String(profile._id),
    clientId: profile.clientId,
    name: profile.name,
    status: profile.status,
    biometricReenrollmentRequired,
  };
}

async function retryBiometricDeletion({ tenantId, adminUser, memberId }) {
  if (!mongoose.Types.ObjectId.isValid(String(memberId))) {
    const err = new Error('Invalid member ID.');
    err.statusCode = 400;
    throw err;
  }
  const tenantFilter = buildTenantFilter(tenantId);
  const adminBranch = getAdminBranchId(adminUser);
  const profile = await ClientProfile.findOne({ ...tenantFilter, _id: memberId, isDeleted: true }).lean();
  if (!profile) {
    const err = new Error('Deleted member not found.');
    err.statusCode = 404;
    throw err;
  }
  if (adminBranch && profile.branchId && String(profile.branchId) !== adminBranch) {
    const err = new Error('Forbidden: cannot manage biometric commands for another branch.');
    err.statusCode = 403;
    throw err;
  }
  if (!STRICT_PIN_RE.test(String(profile.clientId || ''))) {
    return { retriedCount: 0, biometricRemovalStatus: 'NONE' };
  }

  const failedCmds = await BiometricDeviceCommand.find({
    ...tenantFilter,
    targetPin: profile.clientId,
    accessControlAction: 'DELETE_USER',
    status: 'FAILED',
  }).lean();

  let retriedCount = 0;
  for (const fc of failedCmds) {
    const commandId = `DEL-${profile.clientId}-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    await BiometricDeviceCommand.create({
      tenantId: fc.tenantId || tenantId || null,
      deviceId: fc.deviceId,
      branchId: fc.branchId,
      commandId,
      commandType: 'DATA_DELETE_USERINFO',
      commandPayload: `DATA DELETE USERINFO PIN=${profile.clientId}`,
      targetPin: profile.clientId,
      accessControlAction: 'DELETE_USER',
      status: 'PENDING',
      createdBy: adminUser?._id || null,
    });
    retriedCount += 1;
  }

  if (retriedCount > 0) {
    await ClientProfile.updateOne(
      { _id: profile._id },
      { $set: { biometricRemovalStatus: 'PENDING', biometricRemovalUpdatedAt: new Date() } }
    );
  }

  return { retriedCount, biometricRemovalStatus: retriedCount > 0 ? 'PENDING' : profile.biometricRemovalStatus };
}

async function resolveDeletedTargetProfiles({
  tenantId,
  adminUser,
  memberIds = [],
  selectAllMatching = false,
  filters = {},
}) {
  const tenantFilter = buildTenantFilter(tenantId);
  const adminBranch = getAdminBranchId(adminUser);

  if (selectAllMatching) {
    const query = { ...tenantFilter, isDeleted: true };
    if (adminBranch) {
      query.branchId = new mongoose.Types.ObjectId(adminBranch);
    } else if (filters.branchId && filters.branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(filters.branchId)) {
      query.branchId = new mongoose.Types.ObjectId(filters.branchId);
    }

    if (filters.deletedFrom || filters.deletedTo) {
      query.deletedAt = {};
      if (filters.deletedFrom) query.deletedAt.$gte = new Date(filters.deletedFrom);
      if (filters.deletedTo) {
        const end = new Date(filters.deletedTo);
        end.setHours(23, 59, 59, 999);
        query.deletedAt.$lte = end;
      }
    }

    if (filters.search && String(filters.search).trim()) {
      const rx = new RegExp(escapeRegex(String(filters.search).trim()), 'i');
      query.$or = [{ name: rx }, { clientId: rx }, { phone: rx }, { email: rx }];
    }

    return ClientProfile.find(query).lean();
  }

  const validIds = (Array.isArray(memberIds) ? memberIds : [])
    .filter((id) => mongoose.Types.ObjectId.isValid(String(id)))
    .map((id) => new mongoose.Types.ObjectId(String(id)));

  if (validIds.length === 0) {
    const err = new Error('Select at least one valid deleted member.');
    err.statusCode = 400;
    throw err;
  }

  // Only match soft-deleted members; check if any active IDs were passed to return an explicit error
  const allMatched = await ClientProfile.find({
    ...tenantFilter,
    $or: [{ _id: { $in: validIds } }, { userId: { $in: validIds } }],
  }).lean();

  if (adminBranch) {
    const unauthorized = allMatched.some((p) => p.branchId && String(p.branchId) !== adminBranch);
    if (unauthorized) {
      const err = new Error('Forbidden: cannot operate on deleted members belonging to another branch.');
      err.statusCode = 403;
      throw err;
    }
  }

  const nonDeleted = allMatched.filter((p) => !p.isDeleted);
  if (nonDeleted.length > 0) {
    const err = new Error(
      `Permanent deletion is only allowed for already soft-deleted members (${nonDeleted.length} active member(s) were included).`
    );
    err.statusCode = 400;
    throw err;
  }

  return allMatched.filter((p) => p.isDeleted);
}

async function restoreSingleProfile({ profile, tenantId, adminUser, reason = '', isBulk = false }) {
  const tenantFilter = buildTenantFilter(tenantId);
  const restoredStatus =
    profile.preDeletionStatus && profile.preDeletionStatus !== 'INACTIVE'
      ? profile.preDeletionStatus
      : 'ACTIVE';
  const biometricReenrollmentRequired = ['PENDING', 'REMOVING', 'PARTIAL', 'ACKNOWLEDGED', 'VERIFIED', 'FAILED'].includes(
    profile.biometricRemovalStatus
  );

  // Detect if clientId / PIN was reassigned while this member was deleted
  let pinConflict = false;
  if (profile.clientId) {
    const [dupProfile, activeMapping] = await Promise.all([
      ClientProfile.exists({
        ...tenantFilter,
        clientId: profile.clientId,
        isDeleted: { $ne: true },
        _id: { $ne: profile._id },
      }),
      BiometricUserMapping.exists({
        ...tenantFilter,
        biometricUserId: profile.clientId,
        status: 'ACTIVE',
        userId: { $nin: [profile._id, profile.userId].filter(Boolean) },
      }),
    ]);
    pinConflict = Boolean(dupProfile || activeMapping);
  }

  await ClientProfile.updateOne(
    { _id: profile._id, ...tenantFilter },
    {
      $set: {
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
        deletionReason: '',
        status: restoredStatus,
        preDeletionStatus: '',
      },
    }
  );

  if (profile.clientId && !pinConflict) {
    const { isValidNumericMemberId } = require('./memberIdService');
    if (isValidNumericMemberId(profile.clientId)) {
      const IdentityReservation = require('../models/IdentityReservation');
      await IdentityReservation.findOneAndUpdate(
        { ...tenantFilter, numericId: profile.clientId },
        {
          $set: {
            tenantId: tenantId || profile.tenantId || null,
            numericId: profile.clientId,
            numericValue: parseInt(profile.clientId, 10),
            subjectType: 'CLIENT',
            status: 'COMMITTED',
            targetId: profile._id,
            quarantineReason: '',
            quarantinedAt: null,
          },
        },
        { upsert: true }
      ).catch(() => {});
    }
  }

  if (profile.userId) {
    await User.updateOne(
      { _id: profile.userId, role: 'CLIENT', ...tenantFilter },
      { $set: { isDeleted: false, deletedAt: null, status: restoredStatus === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE' } }
    );
  }

  const { recordAuditEvent } = require('./employeeAuditService');
  await recordAuditEvent({
    actor: adminUser,
    actorUserId: adminUser?._id || null,
    actorRole: adminUser?.role || 'ADMIN',
    action: isBulk ? 'MEMBER_BULK_RESTORE' : 'MEMBER_RESTORE',
    module: 'MEMBER_DELETION',
    targetEntity: 'ClientProfile',
    targetId: String(profile._id),
    entityDisplayId: profile.clientId || '',
    entityName: profile.name || '',
    tenantId: tenantId || profile.tenantId || null,
    branchId: profile.branchId || null,
    changedFields: ['isDeleted', 'status'],
    previousState: { isDeleted: true, clientId: profile.clientId, name: profile.name || '', branchId: profile.branchId ? String(profile.branchId) : null },
    newState: {
      isDeleted: false,
      clientId: profile.clientId,
      name: profile.name || '',
      branchId: profile.branchId ? String(profile.branchId) : null,
      status: restoredStatus,
      biometricReenrollmentRequired: biometricReenrollmentRequired || pinConflict,
      pinConflict,
      result: 'SUCCESS',
    },
    reason: String(reason || '').trim() || 'Restored by administrator',
    severity: 'INFO',
  });

  return {
    id: String(profile._id),
    clientId: profile.clientId,
    name: profile.name,
    status: restoredStatus,
    biometricReenrollmentRequired: biometricReenrollmentRequired || pinConflict,
    pinConflict,
  };
}

async function bulkRestoreMembers({
  tenantId,
  adminUser,
  memberIds = [],
  selectAllMatching = false,
  filters = {},
  reason = '',
}) {
  const profiles = await resolveDeletedTargetProfiles({
    tenantId,
    adminUser,
    memberIds,
    selectAllMatching,
    filters,
  });

  if (profiles.length === 0) {
    return { restoredCount: 0, skippedCount: 0, failedCount: 0, conflictCount: 0, results: [] };
  }

  let restoredCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let conflictCount = 0;
  const results = [];

  for (const profile of profiles) {
    if (!profile.isDeleted) {
      skippedCount += 1;
      results.push({ id: String(profile._id), clientId: profile.clientId, name: profile.name, status: 'SKIPPED', reason: 'Not deleted' });
      continue;
    }
    try {
      const out = await restoreSingleProfile({ profile, tenantId, adminUser, reason, isBulk: true });
      restoredCount += 1;
      if (out.pinConflict) conflictCount += 1;
      results.push({ ...out, status: 'RESTORED' });
    } catch (err) {
      failedCount += 1;
      results.push({
        id: String(profile._id),
        clientId: profile.clientId,
        name: profile.name,
        status: 'FAILED',
        error: err.message || 'Restore failed',
      });
    }
  }

  return { restoredCount, skippedCount, failedCount, conflictCount, results };
}

async function executeSafePermanentDeleteForProfile({ profile, tenantId, adminUser, reason = '', isBulk = false }) {
  const tenantFilter = buildTenantFilter(tenantId);
  const now = new Date();
  const ownerIdList = [profile._id, ...(profile.userId ? [profile.userId] : [])];

  // Ensure pending device cleanup commands complete before removing profile/mapping
  const pendingBioCount = profile.clientId
    ? await BiometricDeviceCommand.countDocuments({
        ...tenantFilter,
        targetPin: profile.clientId,
        accessControlAction: 'DELETE_USER',
        status: { $in: ['PENDING', 'SENT'] },
      })
    : 0;

  if (pendingBioCount > 0) {
    return {
      status: 'SKIPPED_PENDING_BIOMETRIC',
      id: String(profile._id),
      clientId: profile.clientId,
      name: profile.name,
      reason: 'Biometric device deletion command is still pending acknowledgement.',
    };
  }

  const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
  const BiometricConsent = require('../models/BiometricConsent');
  const Notification = require('../models/Notification');

  // 1. Ensure no non-terminal membership remains active/upcoming for this permanently deleted member
  await Membership.updateMany(
    {
      ...tenantFilter,
      $or: [
        { clientProfileId: profile._id },
        ...(profile.userId ? [{ userId: profile.userId }] : []),
      ],
      status: { $in: ['ACTIVE', 'PENDING_PAYMENT', 'FROZEN', 'PAUSED', 'UPCOMING'] },
    },
    {
      $set: {
        status: 'CANCELLED',
        renewalRequested: false,
        cancelledAt: now,
        cancellationReason: 'Member permanently deleted',
      },
    }
  );

  // 2. Clean up operational biometric & notification records (prevent ghost users or delayed re-creation)
  await Promise.all([
    BiometricEnrollment.deleteMany({
      ...tenantFilter,
      $or: [{ clientProfileId: profile._id }, ...(profile.userId ? [{ userId: profile.userId }] : [])],
    }),
    BiometricUserMapping.deleteMany({
      ...tenantFilter,
      $or: [
        { clientProfileId: profile._id },
        { userId: { $in: ownerIdList } },
      ],
    }),
    BiometricDeviceSyncJob.deleteMany({
      ...tenantFilter,
      $or: [
        { clientProfileId: profile._id },
        ...(profile.userId ? [{ userId: profile.userId }] : []),
      ],
      status: { $in: ['PENDING', 'SENT', 'FAILED'] },
    }),
    BiometricDeviceCommand.updateMany(
      {
        ...tenantFilter,
        ...(profile.clientId ? { targetPin: profile.clientId } : { _id: null }),
        accessControlAction: { $ne: 'DELETE_USER' },
        status: { $in: ['PENDING', 'SENT'] },
      },
      { $set: { status: 'CANCELLED' } }
    ),
    BiometricConsent.deleteMany({
      ...tenantFilter,
      employeeId: null,
      $or: [{ clientProfileId: profile._id }, ...(profile.userId ? [{ userId: profile.userId }] : [])],
    }),
    profile.userId ? Notification.deleteMany({ userId: profile.userId }) : Promise.resolve(),
  ]);

  // 3. Permanently retire identity reservations owned by this profile (never delete or reuse IDs)
  const IdentityReservation = require('../models/IdentityReservation');
  const {
    isValidNumericMemberId,
    releaseMemberIdForReuse,
    quarantineMemberId,
    getBlockingBiometricDeleteCommands,
  } = require('./memberIdService');
  await IdentityReservation.updateMany(
    {
      ...tenantFilter,
      $or: [
        { targetId: profile._id },
        ...(profile.biometricUserId && profile.biometricUserId !== profile.clientId
          ? [{ numericId: profile.biometricUserId, status: { $in: ['RESERVED', 'COMMITTED'] } }]
          : []),
      ],
    },
    {
      $set: {
        status: 'RETIRED',
        targetId: null,
        sessionId: null,
      },
    }
  );

  // 4. Delete member profile & client User account (Payment, Invoice, Attendance, PlatformAuditLog preserved)
  await ClientProfile.deleteOne({ _id: profile._id, ...tenantFilter });
  if (profile.userId) {
    await User.deleteOne({ _id: profile.userId, role: 'CLIENT', ...tenantFilter });
  }

  let idReuseStatus = 'NOT_APPLICABLE';
  const idsToFinalize = [...new Set([profile.clientId, profile.biometricUserId].filter((v) => v && isValidNumericMemberId(v)))];
  for (const idToFinalize of idsToFinalize) {
    const bioCheck = await getBlockingBiometricDeleteCommands({
      tenantId: tenantId || profile.tenantId || null,
      targetPin: idToFinalize,
    }).catch(() => ({ blocked: false, reason: '' }));
    const bioIncomplete =
      bioCheck.blocked ||
      ['UNSUPPORTED_HARDWARE'].includes(String(profile.biometricRemovalStatus || '').toUpperCase());
    if (bioIncomplete && idToFinalize === profile.clientId) {
      await quarantineMemberId({
        tenantId: tenantId || profile.tenantId || null,
        numericId: idToFinalize,
        reason: bioCheck.reason || `Biometric cleanup status was ${profile.biometricRemovalStatus} at permanent deletion.`,
      }).catch(() => {});
      idReuseStatus = 'QUARANTINED';
    } else {
      const rel = await releaseMemberIdForReuse({
        tenantId: tenantId || profile.tenantId || null,
        numericId: idToFinalize,
        quarantineOnBlocked: true,
      }).catch(() => ({ retired: false, quarantined: false }));
      if (idToFinalize === profile.clientId) {
        idReuseStatus = rel.retired ? 'RETIRED' : rel.quarantined ? 'QUARANTINED' : 'HELD';
      }
    }
  }

  const { recordAuditEvent } = require('./employeeAuditService');
  await recordAuditEvent({
    actor: adminUser,
    actorUserId: adminUser?._id || null,
    actorRole: adminUser?.role || 'ADMIN',
    action: isBulk ? 'MEMBER_BULK_PERMANENT_DELETE' : 'MEMBER_PERMANENT_DELETE',
    module: 'MEMBER_DELETION',
    targetEntity: 'ClientProfile',
    targetId: String(profile._id),
    entityDisplayId: profile.clientId || '',
    entityName: profile.name || '',
    tenantId: tenantId || profile.tenantId || null,
    branchId: profile.branchId || null,
    changedFields: ['permanentlyDeleted'],
    previousState: {
      clientId: profile.clientId,
      branchId: profile.branchId ? String(profile.branchId) : null,
      name: profile.name,
    },
    newState: {
      permanentlyDeleted: true,
      clientId: profile.clientId,
      branchId: profile.branchId ? String(profile.branchId) : null,
      name: profile.name,
      idReuseStatus,
      historicalRecordsPreserved: true,
    },
    reason: String(reason || '').trim() || 'Permanent deletion by authorized administrator',
    severity: 'CRITICAL',
  });

  try {
    const dashboardCache = require('../utils/dashboardCache');
    dashboardCache.invalidateAdminDashboards(tenantId || profile.tenantId || null);
  } catch {}

  return {
    status: 'DELETED',
    id: String(profile._id),
    clientId: profile.clientId,
    idReuseStatus,
    name: profile.name,
  };
}

async function permanentDeleteMember({ tenantId, adminUser, memberId, confirmationText, reason = '' }) {
  if (!['SUPER_ADMIN', 'ADMIN', 'GYM_OWNER', 'GYM_ADMIN'].includes(String(adminUser?.role || '').toUpperCase())) {
    const err = new Error('Forbidden: only authorized administrators can perform permanent deletion.');
    err.statusCode = 403;
    throw err;
  }
  if (String(confirmationText || '').trim() !== 'PERMANENTLY DELETE') {
    const err = new Error('Type "PERMANENTLY DELETE" to confirm permanent deletion.');
    err.statusCode = 400;
    throw err;
  }
  if (!mongoose.Types.ObjectId.isValid(String(memberId))) {
    const err = new Error('Invalid member ID.');
    err.statusCode = 400;
    throw err;
  }

  const tenantFilter = buildTenantFilter(tenantId);
  const adminBranch = getAdminBranchId(adminUser);
  const profile = await ClientProfile.findOne({ ...tenantFilter, _id: memberId, isDeleted: true }).lean();
  if (!profile) {
    const err = new Error('Deleted member not found. Soft-delete the member first.');
    err.statusCode = 404;
    throw err;
  }
  if (adminBranch && profile.branchId && String(profile.branchId) !== adminBranch) {
    const err = new Error('Forbidden: cannot permanently delete a member from another branch.');
    err.statusCode = 403;
    throw err;
  }

  const outcome = await executeSafePermanentDeleteForProfile({
    profile,
    tenantId,
    adminUser,
    reason,
    isBulk: false,
  });

  if (outcome.status === 'SKIPPED_PENDING_BIOMETRIC') {
    const err = new Error(
      'Permanent deletion blocked: biometric device deletion commands are still pending acknowledgement.'
    );
    err.statusCode = 409;
    throw err;
  }

  return { permanentlyDeleted: true, clientId: profile.clientId };
}

async function bulkPermanentDeleteMembers({
  tenantId,
  adminUser,
  memberIds = [],
  selectAllMatching = false,
  filters = {},
  confirmationText = '',
  expectedCount = null,
  reason = '',
}) {
  if (!['SUPER_ADMIN', 'ADMIN', 'GYM_OWNER', 'GYM_ADMIN'].includes(String(adminUser?.role || '').toUpperCase())) {
    const err = new Error('Forbidden: only authorized administrators can perform permanent deletion.');
    err.statusCode = 403;
    throw err;
  }

  const profiles = await resolveDeletedTargetProfiles({
    tenantId,
    adminUser,
    memberIds,
    selectAllMatching,
    filters,
  });

  if (profiles.length === 0) {
    return {
      deletedCount: 0,
      skippedCount: 0,
      pendingBiometricCount: 0,
      failedCount: 0,
      results: [],
    };
  }

  const approvedCount = expectedCount !== null && expectedCount !== undefined ? Number(expectedCount) : profiles.length;
  if (profiles.length !== approvedCount) {
    const err = new Error(
      `Selection changed (${profiles.length} found vs ${approvedCount} confirmed). Please review and confirm again.`
    );
    err.statusCode = 409;
    throw err;
  }

  const requiredPhrase = `DELETE ${approvedCount} MEMBERS`;
  if (String(confirmationText || '').trim() !== requiredPhrase) {
    const err = new Error(`Type "${requiredPhrase}" to confirm permanent deletion.`);
    err.statusCode = 400;
    throw err;
  }

  let deletedCount = 0;
  let skippedCount = 0;
  let pendingBiometricCount = 0;
  let failedCount = 0;
  const results = [];

  // Process in safe chunks of 50
  const CHUNK_SIZE = 50;
  for (let i = 0; i < profiles.length; i += CHUNK_SIZE) {
    const chunk = profiles.slice(i, i + CHUNK_SIZE);
    for (const profile of chunk) {
      try {
        const outcome = await executeSafePermanentDeleteForProfile({
          profile,
          tenantId,
          adminUser,
          reason,
          isBulk: true,
        });
        if (outcome.status === 'DELETED') {
          deletedCount += 1;
        } else if (outcome.status === 'SKIPPED_PENDING_BIOMETRIC') {
          skippedCount += 1;
          pendingBiometricCount += 1;
        } else {
          skippedCount += 1;
        }
        results.push(outcome);
      } catch (err) {
        failedCount += 1;
        results.push({
          status: 'FAILED',
          id: String(profile._id),
          clientId: profile.clientId,
          name: profile.name,
          error: err.message || 'Permanent deletion failed',
        });
      }
    }
  }

  if (deletedCount > 0) {
    const { reconcileTenantIdPool } = require('./memberIdService');
    await reconcileTenantIdPool({ tenantId }).catch(() => {});
  }

  return {
    deletedCount,
    skippedCount,
    pendingBiometricCount,
    failedCount,
    results,
  };
}

module.exports = {
  getMemberDeletionPreview,
  softDeleteMembers,
  softDeleteSingleProfile,
  resolveTargetProfiles,
  resolveDeletedTargetProfiles,
  executeSafePermanentDeleteForProfile,
  getDeletedMembers,
  restoreMember,
  bulkRestoreMembers,
  retryBiometricDeletion,
  permanentDeleteMember,
  bulkPermanentDeleteMembers,
};
