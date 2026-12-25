const mongoose = require('mongoose');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const IdentityReservation = require('../models/IdentityReservation');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const TrainerProfile = require('../models/TrainerProfile');
const { recordAuditEvent } = require('./employeeAuditService');
const { reconcileStalePinOwnership } = require('./memberIdService');

const ACTIVE_DEVICE_FILTER = {
  isDeleted: { $ne: true },
  status: { $nin: ['DELETED', 'REPLACED', 'DISABLED'] },
};

function classifyCommandSource(cmd) {
  const meta = cmd?.metadata || {};
  const src = String(meta.source || meta.origin || meta.reason || '').toUpperCase();
  const action = String(cmd?.accessControlAction || '').toUpperCase();

  if (src.includes('MIGRAT') || meta.migrationSessionId) {
    return cmd?.subjectType === 'EMPLOYEE' ? 'EMPLOYEE_MIGRATION' : 'MEMBER_MIGRATION';
  }
  if (action === 'DELETE_USER' || src.includes('DELET')) {
    return 'DELETION';
  }
  if (src.includes('RENEW')) {
    return 'RENEWAL';
  }
  if (src.includes('ENROLL') || src.includes('REGIST')) {
    return 'REGISTRATION';
  }
  if (action === 'REVOKE_ACCESS' || action === 'RESTORE_ACCESS' || src.includes('ACCESS')) {
    return 'ACCESS_SYNC';
  }
  return 'MANUAL';
}

function classifyBatchKey(cmd) {
  const src = classifyCommandSource(cmd);
  switch (src) {
    case 'DELETION':
      return 'BULK_DELETION';
    case 'MEMBER_MIGRATION':
      return 'MEMBER_MIGRATION';
    case 'EMPLOYEE_MIGRATION':
      return 'EMPLOYEE_MIGRATION';
    case 'ACCESS_SYNC':
    case 'RENEWAL':
      return 'ACCESS_SYNC';
    case 'REGISTRATION':
      return 'ENROLLMENT';
    default:
      return 'MANUAL';
  }
}

const BATCH_LABELS = {
  BULK_DELETION: 'Bulk Member / Staff Deletion',
  MEMBER_MIGRATION: 'Member Migration Sync',
  EMPLOYEE_MIGRATION: 'Employee Migration Sync',
  ACCESS_SYNC: 'Access Group Synchronization',
  ENROLLMENT: 'Biometric Enrollment',
  MANUAL: 'Manual Device Operations',
};

function buildScopeFilter(tenantId, branchId = null, deviceId = null) {
  const filter = {};
  if (tenantId) filter.tenantId = tenantId;
  if (branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)) {
    filter.branchId = new mongoose.Types.ObjectId(branchId);
  }
  if (deviceId && deviceId !== 'ALL' && mongoose.Types.ObjectId.isValid(deviceId)) {
    filter.deviceId = new mongoose.Types.ObjectId(deviceId);
  }
  return filter;
}

async function getCommandCenterOverview({ tenantId, branchId = null }) {
  const scope = buildScopeFilter(tenantId, branchId);
  const deviceScope = {
    ...(tenantId ? { tenantId } : {}),
    ...(branchId && branchId !== 'ALL' && mongoose.Types.ObjectId.isValid(branchId)
      ? { branchId: new mongoose.Types.ObjectId(branchId) }
      : {}),
    isDeleted: { $ne: true },
  };

  const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000);
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

  const [
    statusAgg,
    recentCompletedCount,
    quarantinedCount,
    devices,
    dispatchedCommands,
    recentCommandsForBatches,
    perDeviceAgg,
    ackLatencyAgg,
    oldestPendingDoc,
  ] = await Promise.all([
    BiometricDeviceCommand.aggregate([
      { $match: scope },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    BiometricDeviceCommand.countDocuments({
      ...scope,
      status: { $in: ['ACKNOWLEDGED', 'COMPLETED'] },
      $or: [
        { acknowledgedAt: { $gte: fifteenMinAgo } },
        { completedAt: { $gte: fifteenMinAgo } },
      ],
    }),
    IdentityReservation.countDocuments({
      ...(tenantId ? { tenantId } : {}),
      status: 'QUARANTINED',
    }),
    BiometricDevice.find(deviceScope)
      .select('deviceName name serialNumber status connectivityState lastSeenAt lastHeartbeatAt lastSyncedAt branchId isActive commandQueuePaused commandQueuePausedAt')
      .sort({ deviceName: 1, name: 1 })
      .lean(),
    BiometricDeviceCommand.find({ ...scope, status: 'SENT' })
      .select('commandId commandType accessControlAction targetPin deviceId sentAt createdAt retryCount subjectType metadata')
      .sort({ sentAt: -1 })
      .limit(25)
      .lean(),
    BiometricDeviceCommand.find(scope)
      .select('status accessControlAction subjectType metadata createdAt')
      .sort({ createdAt: -1 })
      .limit(2500)
      .lean(),
    BiometricDeviceCommand.aggregate([
      { $match: { ...scope, status: { $in: ['PENDING', 'SENT', 'FAILED'] } } },
      { $group: { _id: { deviceId: '$deviceId', status: '$status' }, count: { $sum: 1 } } },
    ]),
    BiometricDeviceCommand.aggregate([
      {
        $match: {
          ...scope,
          sentAt: { $ne: null },
          acknowledgedAt: { $gte: oneHourAgo },
        },
      },
      {
        $project: {
          diffMs: { $subtract: ['$acknowledgedAt', '$sentAt'] },
        },
      },
      { $match: { diffMs: { $gte: 0, $lte: 86400000 } } },
      { $group: { _id: null, avgMs: { $avg: '$diffMs' } } },
    ]),
    BiometricDeviceCommand.findOne({ ...scope, status: 'PENDING' })
      .select('createdAt')
      .sort({ createdAt: 1 })
      .lean(),
  ]);

  const counts = {
    total: 0,
    pending: 0,
    sent: 0,
    acknowledged: 0,
    completed: 0,
    failed: 0,
    expired: 0,
    cancelled: 0,
    superseded: 0,
    quarantinedIds: quarantinedCount,
  };

  for (const row of statusAgg) {
    const key = String(row._id || '').toLowerCase();
    const c = Number(row.count || 0);
    counts.total += c;
    if (key in counts) counts[key] = c;
  }

  const remaining = counts.pending + counts.sent;
  const activeWorkloadDenom = Math.max(0, counts.total - counts.cancelled - counts.superseded);
  const succeededTotal = counts.acknowledged + counts.completed;
  const failedTotal = counts.failed + counts.expired;
  // Never count failed/expired/cancelled commands as successful progress
  const progressPct = activeWorkloadDenom > 0
    ? Math.min(100, Math.round((succeededTotal / activeWorkloadDenom) * 100))
    : 100;
  const processedPct = activeWorkloadDenom > 0
    ? Math.min(100, Math.round(((succeededTotal + failedTotal) / activeWorkloadDenom) * 100))
    : 100;

  // Measured real throughput (last 15 minutes). Never fabricate ETA when throughput is 0.
  const commandsPerMinute = recentCompletedCount > 0
    ? Math.round((recentCompletedCount / 15) * 10) / 10
    : 0;
  const estimatedRemainingMinutes = remaining > 0 && commandsPerMinute > 0
    ? Math.ceil(remaining / commandsPerMinute)
    : null;
  const avgAckSeconds = ackLatencyAgg?.[0]?.avgMs != null
    ? Math.round((ackLatencyAgg[0].avgMs / 1000) * 10) / 10
    : null;
  const oldestPendingMinutes = oldestPendingDoc?.createdAt
    ? Math.max(0, Math.round((Date.now() - new Date(oldestPendingDoc.createdAt).getTime()) / 60000))
    : null;

  // Map per-device queue counts
  const devStats = new Map();
  for (const row of perDeviceAgg) {
    const id = String(row._id.deviceId);
    if (!devStats.has(id)) devStats.set(id, { pending: 0, sent: 0, failed: 0 });
    const st = String(row._id.status || '').toLowerCase();
    if (st in devStats.get(id)) devStats.get(id)[st] = row.count;
  }

  const STALE_HEARTBEAT_MS = 3 * 60 * 1000;
  const nowMs = Date.now();
  const deviceMap = new Map();
  const deviceSummaries = devices.map((d) => {
    const id = String(d._id);
    const label = d.deviceName || d.name || d.serialNumber || id;
    deviceMap.set(id, { name: label, serialNumber: d.serialNumber || '' });
    const ds = devStats.get(id) || { pending: 0, sent: 0, failed: 0 };
    const lastHb = d.lastHeartbeatAt || d.lastSeenAt || null;
    const hbAgeMs = lastHb ? nowMs - new Date(lastHb).getTime() : Infinity;
    const heartbeatStale = !lastHb || hbAgeMs > STALE_HEARTBEAT_MS;
    const rawStatus = String(d.status || 'OFFLINE').toUpperCase();
    const effectiveStatus = rawStatus === 'ONLINE' && heartbeatStale ? 'OFFLINE' : rawStatus;
    return {
      _id: id,
      name: label,
      serialNumber: d.serialNumber || '',
      status: effectiveStatus,
      rawStatus,
      heartbeatStale,
      connectivityState: effectiveStatus === 'ONLINE' ? 'ONLINE' : (d.connectivityState === 'ONLINE' ? 'OFFLINE' : (d.connectivityState || 'OFFLINE')),
      lastHeartbeatAt: lastHb,
      lastSyncedAt: d.lastSyncedAt || null,
      commandQueuePaused: Boolean(d.commandQueuePaused),
      commandQueuePausedAt: d.commandQueuePausedAt || null,
      pending: ds.pending,
      sent: ds.sent,
      failed: ds.failed,
    };
  });

  // Group recent commands into identifiable operation batches
  const batchMap = new Map();
  for (const cmd of recentCommandsForBatches) {
    const bKey = classifyBatchKey(cmd);
    if (!batchMap.has(bKey)) {
      batchMap.set(bKey, {
        key: bKey,
        label: BATCH_LABELS[bKey] || bKey,
        total: 0,
        pending: 0,
        sent: 0,
        succeeded: 0,
        failed: 0,
        cancelled: 0,
      });
    }
    const b = batchMap.get(bKey);
    b.total += 1;
    const st = String(cmd.status || '').toUpperCase();
    if (st === 'PENDING') b.pending += 1;
    else if (st === 'SENT') b.sent += 1;
    else if (st === 'ACKNOWLEDGED' || st === 'COMPLETED') b.succeeded += 1;
    else if (st === 'FAILED' || st === 'EXPIRED') b.failed += 1;
    else if (st === 'CANCELLED' || st === 'SUPERSEDED') b.cancelled += 1;
  }

  const batches = [...batchMap.values()].map((b) => {
    const rem = b.pending + b.sent;
    const done = b.succeeded + b.failed + b.cancelled;
    return {
      ...b,
      remaining: rem,
      progressPct: b.total > 0 ? Math.min(100, Math.round((done / b.total) * 100)) : 100,
      estimatedRemainingMinutes: rem > 0 && commandsPerMinute > 0 ? Math.ceil(rem / commandsPerMinute) : null,
    };
  });

  return {
    counts,
    progressPct,
    processedPct,
    remaining,
    throughput: {
      recentCompleted15m: recentCompletedCount,
      commandsPerMinute,
      estimatedRemainingMinutes,
      avgAckSeconds,
      oldestPendingMinutes,
    },
    devices: deviceSummaries,
    dispatched: dispatchedCommands.map((c) => {
      const dm = deviceMap.get(String(c.deviceId)) || { name: 'Unknown Device', serialNumber: '' };
      return {
        _id: c._id,
        commandId: c.commandId,
        commandType: c.commandType,
        accessControlAction: c.accessControlAction || '',
        targetPin: c.targetPin || '',
        deviceId: c.deviceId,
        deviceName: dm.name,
        serialNumber: dm.serialNumber,
        sentAt: c.sentAt,
        createdAt: c.createdAt,
        retryCount: c.retryCount || 0,
        status: 'SENT',
        acknowledgementStatus: 'AWAITING_DEVICE_ACK',
      };
    }),
    batches,
    generatedAt: new Date().toISOString(),
  };
}

async function listCommands({
  tenantId,
  branchId = null,
  deviceId = null,
  status = 'ALL',
  source = 'ALL',
  queueScope = 'ALL',
  search = '',
  page = 1,
  limit = 25,
}) {
  const filter = buildScopeFilter(tenantId, branchId, deviceId);
  if (status && status !== 'ALL') {
    filter.status = String(status).toUpperCase();
  } else if (queueScope === 'ACTIVE') {
    filter.status = { $in: ['PENDING', 'SENT', 'FAILED'] };
  } else if (queueScope === 'HISTORICAL') {
    filter.status = { $in: ['ACKNOWLEDGED', 'COMPLETED', 'EXPIRED', 'CANCELLED', 'SUPERSEDED'] };
  }
  if (search && String(search).trim()) {
    const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { commandId: rx },
      { targetPin: rx },
      { error: rx },
      { 'metadata.memberName': rx },
      { 'metadata.employeeName': rx },
    ];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(limit) || 25));
  const skip = (pageNum - 1) * pageSize;

  const [rows, total] = await Promise.all([
    BiometricDeviceCommand.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),
    BiometricDeviceCommand.countDocuments(filter),
  ]);

  // Batch-enrich devices and member/employee names (zero N+1)
  const devIds = [...new Set(rows.map((r) => r.deviceId).filter(Boolean).map((id) => String(id)))];
  const pins = [...new Set(rows.map((r) => String(r.targetPin || '').trim()).filter(Boolean))];

  const [devices, clients, employees] = await Promise.all([
    devIds.length > 0
      ? BiometricDevice.find({ _id: { $in: devIds } }).select('deviceName name serialNumber status').lean()
      : [],
    pins.length > 0
      ? ClientProfile.find({
          ...(tenantId ? { tenantId } : {}),
          $or: [{ clientId: { $in: pins } }, { biometricUserId: { $in: pins } }],
          isDeleted: { $ne: true },
        }).select('name clientId biometricUserId').lean()
      : [],
    pins.length > 0
      ? Employee.find({
          ...(tenantId ? { tenantId } : {}),
          biometricUserId: { $in: pins },
          isDeleted: { $ne: true },
        }).select('fullName name biometricUserId').lean()
      : [],
  ]);

  const devMap = new Map(devices.map((d) => [String(d._id), d]));
  const nameByPin = new Map();
  for (const c of clients) {
    if (c.clientId) nameByPin.set(String(c.clientId), c.name);
    if (c.biometricUserId) nameByPin.set(String(c.biometricUserId), c.name);
  }
  for (const e of employees) {
    if (e.biometricUserId) nameByPin.set(String(e.biometricUserId), e.fullName || e.name);
  }

  let commands = rows.map((r) => {
    const dev = devMap.get(String(r.deviceId));
    const cmdSource = classifyCommandSource(r);
    const meta = r.metadata || {};
    const personName =
      meta.memberName ||
      meta.employeeName ||
      nameByPin.get(String(r.targetPin || '').trim()) ||
      '';
    return {
      _id: r._id,
      commandId: r.commandId,
      commandType: r.commandType,
      accessControlAction: r.accessControlAction || '',
      subjectType: r.subjectType || '',
      targetPin: r.targetPin || '',
      personName,
      deviceId: r.deviceId,
      deviceName: dev ? (dev.deviceName || dev.name || dev.serialNumber) : 'Deleted Device',
      deviceStatus: dev?.status || 'DELETED',
      serialNumber: dev?.serialNumber || '',
      source: cmdSource,
      batch: classifyBatchKey(r),
      status: r.status,
      retryCount: r.retryCount || 0,
      maxRetries: r.maxRetries ?? 3,
      error: r.error || '',
      response: r.response || '',
      supersededByCommandId: r.supersededByCommandId || '',
      permissionVersion: r.permissionVersion ?? null,
      desiredAccessGroup: r.desiredAccessGroup ?? null,
      createdAt: r.createdAt,
      sentAt: r.sentAt,
      acknowledgedAt: r.acknowledgedAt,
      completedAt: r.completedAt,
      acknowledgementState:
        r.status === 'SENT'
          ? 'AWAITING_DEVICE_ACK'
          : r.status === 'ACKNOWLEDGED' || r.status === 'COMPLETED'
            ? 'ACKNOWLEDGED'
            : r.status === 'PENDING'
              ? 'QUEUED'
              : r.status,
    };
  });

  if (source && source !== 'ALL') {
    const targetSrc = String(source).toUpperCase();
    commands = commands.filter((c) => c.source === targetSrc || c.batch === targetSrc);
  }

  return {
    commands,
    total,
    page: pageNum,
    limit: pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

async function getCommandDetail({ tenantId, id }) {
  const filter = mongoose.Types.ObjectId.isValid(id)
    ? { _id: id, ...(tenantId ? { tenantId } : {}) }
    : { commandId: id, ...(tenantId ? { tenantId } : {}) };

  const cmd = await BiometricDeviceCommand.findOne(filter).lean();
  if (!cmd) {
    const err = new Error('Command not found.');
    err.statusCode = 404;
    throw err;
  }

  const [dev, related] = await Promise.all([
    BiometricDevice.findById(cmd.deviceId).select('deviceName name serialNumber status').lean(),
    cmd.targetPin
      ? BiometricDeviceCommand.find({
          ...(tenantId ? { tenantId } : {}),
          deviceId: cmd.deviceId,
          targetPin: cmd.targetPin,
          _id: { $ne: cmd._id },
        })
          .select('commandId commandType accessControlAction status createdAt sentAt acknowledgedAt error')
          .sort({ createdAt: -1 })
          .limit(10)
          .lean()
      : [],
  ]);

  const timeline = [];
  if (cmd.createdAt) timeline.push({ event: 'QUEUED', at: cmd.createdAt, detail: `Command created (${cmd.commandType})` });
  if (cmd.sentAt) timeline.push({ event: 'SENT', at: cmd.sentAt, detail: 'Dispatched to device / GymOS Connect' });
  if (cmd.acknowledgedAt) timeline.push({ event: 'ACKNOWLEDGED', at: cmd.acknowledgedAt, detail: cmd.response || 'Device acknowledged command' });
  if (cmd.completedAt) timeline.push({ event: 'COMPLETED', at: cmd.completedAt, detail: 'Lifecycle completed' });
  if (cmd.status === 'FAILED') timeline.push({ event: 'FAILED', at: cmd.updatedAt || cmd.createdAt, detail: cmd.error || 'Execution failed' });
  if (cmd.status === 'CANCELLED') timeline.push({ event: 'CANCELLED', at: cmd.updatedAt || cmd.createdAt, detail: cmd.error || 'Cancelled by administrator or queue optimizer' });
  if (cmd.status === 'SUPERSEDED') timeline.push({ event: 'SUPERSEDED', at: cmd.updatedAt || cmd.createdAt, detail: `Superseded by ${cmd.supersededByCommandId || 'newer command'}` });

  return {
    command: {
      ...cmd,
      source: classifyCommandSource(cmd),
      deviceName: dev ? (dev.deviceName || dev.name || dev.serialNumber) : 'Deleted Device',
      serialNumber: dev?.serialNumber || '',
    },
    timeline,
    relatedCommands: related,
  };
}

async function listQuarantinedIdentities({ tenantId }) {
  const resvDocs = await IdentityReservation.find({
    ...(tenantId ? { tenantId } : {}),
    status: 'QUARANTINED',
  })
    .sort({ quarantinedAt: -1, createdAt: -1 })
    .lean();

  if (resvDocs.length === 0) return { items: [], total: 0, obsoleteCount: 0, blockedCount: 0 };

  const pins = resvDocs.map((r) => String(r.numericId || '').trim()).filter(Boolean);
  const [cmdDocs, liveClients, liveEmps, liveTrainers] = await Promise.all([
    BiometricDeviceCommand.find({
      ...(tenantId ? { tenantId } : {}),
      targetPin: { $in: pins },
      accessControlAction: 'DELETE_USER',
      status: { $in: ['PENDING', 'SENT', 'FAILED'] },
    })
      .select('commandId deviceId targetPin status error createdAt sentAt')
      .sort({ createdAt: -1 })
      .lean(),
    ClientProfile.find({
      ...(tenantId ? { tenantId } : {}),
      $or: [{ clientId: { $in: pins } }, { biometricUserId: { $in: pins } }],
      isDeleted: { $ne: true },
    }).select('_id name clientId biometricUserId').lean(),
    Employee.find({
      ...(tenantId ? { tenantId } : {}),
      biometricUserId: { $in: pins },
      isDeleted: { $ne: true },
      status: { $ne: 'DELETED' },
    }).select('_id fullName name biometricUserId').lean(),
    TrainerProfile.find({
      ...(tenantId ? { tenantId } : {}),
      biometricUserId: { $in: pins },
    }).select('_id biometricUserId').lean(),
  ]);

  const devIds = [...new Set(cmdDocs.map((c) => c.deviceId).filter(Boolean).map((id) => String(id)))];
  const devices = devIds.length > 0
    ? await BiometricDevice.find({ _id: { $in: devIds } }).select('deviceName name serialNumber status isDeleted').lean()
    : [];
  const devMap = new Map(devices.map((d) => [String(d._id), d]));

  const liveOwnerByPin = new Map();
  for (const c of liveClients) {
    if (c.clientId) liveOwnerByPin.set(String(c.clientId), { type: 'CLIENT', id: c._id, name: c.name });
    if (c.biometricUserId) liveOwnerByPin.set(String(c.biometricUserId), { type: 'CLIENT', id: c._id, name: c.name });
  }
  for (const e of liveEmps) {
    if (e.biometricUserId) liveOwnerByPin.set(String(e.biometricUserId), { type: 'EMPLOYEE', id: e._id, name: e.fullName || e.name });
  }
  for (const t of liveTrainers) {
    if (t.biometricUserId) liveOwnerByPin.set(String(t.biometricUserId), { type: 'TRAINER', id: t._id, name: 'Trainer' });
  }

  const cmdsByPin = new Map();
  for (const c of cmdDocs) {
    const pin = String(c.targetPin || '').trim();
    const dev = devMap.get(String(c.deviceId));
    const deviceActive = Boolean(dev && !dev.isDeleted && !['DELETED', 'REPLACED', 'DISABLED'].includes(dev.status));
    if (!cmdsByPin.has(pin)) cmdsByPin.set(pin, []);
    cmdsByPin.get(pin).push({
      _id: c._id,
      commandId: c.commandId,
      deviceId: c.deviceId,
      deviceName: dev ? (dev.deviceName || dev.name || dev.serialNumber) : 'Deleted Device',
      deviceActive,
      status: c.status,
      error: c.error || '',
      createdAt: c.createdAt,
      sentAt: c.sentAt,
    });
  }

  let obsoleteCount = 0;
  let blockedCount = 0;
  const items = resvDocs.map((r) => {
    const pin = String(r.numericId || '').trim();
    const allCmds = cmdsByPin.get(pin) || [];
    const activeBlockingCommands = allCmds.filter((c) => c.deviceActive);
    const liveOwner = liveOwnerByPin.get(pin) || null;
    const isObsolete = !liveOwner && activeBlockingCommands.length === 0;
    if (isObsolete) obsoleteCount += 1;
    else blockedCount += 1;
    return {
      _id: r._id,
      numericId: pin,
      subjectType: r.subjectType || 'CLIENT',
      status: r.status,
      quarantineReason: r.quarantineReason || '',
      quarantinedAt: r.quarantinedAt || r.updatedAt,
      liveOwner,
      blockingCommands: activeBlockingCommands,
      orphanedCommands: allCmds.filter((c) => !c.deviceActive),
      isObsolete,
      recommendedAction: isObsolete
        ? 'RETIRE_OBSOLETE'
        : liveOwner
          ? 'RESOLVE_LIVE_OWNER'
          : 'VERIFY_DEVICE_CLEANUP',
    };
  });

  return { items, total: items.length, obsoleteCount, blockedCount };
}

/**
 * Single authoritative classifier shared identically by Preview Optimization
 * and Apply Safe Optimization. Zero DB writes.
 */
async function classifyQueueForOptimization({ tenantId, branchId = null, deviceId = null }) {
  const scope = buildScopeFilter(tenantId, branchId, deviceId);
  const [commands, devices, quarantinedDocs] = await Promise.all([
    BiometricDeviceCommand.find({
      ...scope,
      status: { $in: ['PENDING', 'SENT', 'FAILED'] },
    })
      .select('_id deviceId commandId commandType accessControlAction targetPin status createdAt sentAt error')
      .sort({ createdAt: -1 })
      .lean(),
    BiometricDevice.find({ ...(tenantId ? { tenantId } : {}) })
      .select('_id status isDeleted')
      .lean(),
    IdentityReservation.find({ ...(tenantId ? { tenantId } : {}), status: 'QUARANTINED' })
      .select('numericId')
      .lean(),
  ]);

  const activeDeviceSet = new Set(
    devices
      .filter((d) => !d.isDeleted && !['DELETED', 'REPLACED', 'DISABLED'].includes(d.status))
      .map((d) => String(d._id))
  );
  const quarantinedPinSet = new Set(quarantinedDocs.map((q) => String(q.numericId || '').trim()).filter(Boolean));

  const pins = [...new Set(commands.map((c) => String(c.targetPin || '').trim()).filter(Boolean))];
  const [liveClients, liveEmps] = await Promise.all([
    pins.length > 0
      ? ClientProfile.find({
          ...(tenantId ? { tenantId } : {}),
          $or: [{ clientId: { $in: pins } }, { biometricUserId: { $in: pins } }],
          isDeleted: { $ne: true },
        }).select('clientId biometricUserId updatedAt').lean()
      : [],
    pins.length > 0
      ? Employee.find({
          ...(tenantId ? { tenantId } : {}),
          biometricUserId: { $in: pins },
          isDeleted: { $ne: true },
          status: { $ne: 'DELETED' },
        }).select('biometricUserId updatedAt').lean()
      : [],
  ]);

  const livePinUpdatedAt = new Map();
  for (const c of liveClients) {
    const ts = new Date(c.updatedAt || 0).getTime();
    if (c.clientId) livePinUpdatedAt.set(String(c.clientId), Math.max(livePinUpdatedAt.get(String(c.clientId)) || 0, ts));
    if (c.biometricUserId) livePinUpdatedAt.set(String(c.biometricUserId), Math.max(livePinUpdatedAt.get(String(c.biometricUserId)) || 0, ts));
  }
  for (const e of liveEmps) {
    const ts = new Date(e.updatedAt || 0).getTime();
    if (e.biometricUserId) livePinUpdatedAt.set(String(e.biometricUserId), Math.max(livePinUpdatedAt.get(String(e.biometricUserId)) || 0, ts));
  }

  // Pass 1: Identify newest valid PENDING command per {deviceId, targetPin, commandType}
  const latestPendingByKey = new Map();
  for (const cmd of commands) {
    if (cmd.status !== 'PENDING') continue;
    if (!activeDeviceSet.has(String(cmd.deviceId))) continue;
    const pin = String(cmd.targetPin || '').trim();
    if (!pin) continue;
    const action = String(cmd.accessControlAction || cmd.commandType || '').toUpperCase();
    const liveTs = livePinUpdatedAt.get(pin) || 0;
    const cmdTs = new Date(cmd.createdAt || 0).getTime();
    if (action === 'DELETE_USER' && liveTs && liveTs > cmdTs) continue;
    const key = `${String(cmd.deviceId)}|${pin}|${cmd.commandType}`;
    if (!latestPendingByKey.has(key)) {
      latestPendingByKey.set(key, cmd);
    }
  }

  const classification = {
    necessary: 0,
    obsolete: 0,
    duplicate: 0,
    superseded: 0,
    conflicting: 0,
    awaitingDeviceVerification: 0,
    safeToRetry: 0,
  };
  const actions = {
    cancelObsolete: [],     // { _id, commandId, status, pin, reason }
    supersedeDuplicate: [], // { _id, commandId, supersededByCommandId, pin, reason }
    supersedeFailed: [],    // { _id, commandId, supersededByCommandId, pin, reason }
    conflicting: [],        // { commandId, pin, reason }
  };
  const quarantinedIdsInSuperseded = new Set();

  // Pass 2: Classify every PENDING, SENT, and FAILED command identically for preview & apply
  for (const cmd of commands) {
    const devActive = activeDeviceSet.has(String(cmd.deviceId));
    const pin = String(cmd.targetPin || '').trim();
    const action = String(cmd.accessControlAction || cmd.commandType || '').toUpperCase();
    const key = `${String(cmd.deviceId)}|${pin}|${cmd.commandType}`;

    if (cmd.status === 'SENT') {
      classification.awaitingDeviceVerification += 1;
      continue;
    }

    if (!devActive) {
      classification.obsolete += 1;
      actions.cancelObsolete.push({
        _id: cmd._id,
        commandId: cmd.commandId,
        status: cmd.status,
        pin,
        reason: 'Target device deleted, replaced, or disabled.',
      });
      continue;
    }

    if (cmd.status === 'PENDING') {
      const liveTs = pin ? livePinUpdatedAt.get(pin) : 0;
      const cmdTs = new Date(cmd.createdAt || 0).getTime();
      if (action === 'DELETE_USER' && liveTs && liveTs > cmdTs) {
        classification.obsolete += 1;
        actions.cancelObsolete.push({
          _id: cmd._id,
          commandId: cmd.commandId,
          status: 'PENDING',
          pin,
          reason: 'Restored/active identity exists after deletion command was queued.',
        });
        continue;
      }
      const winner = pin ? latestPendingByKey.get(key) : null;
      if (winner && String(winner._id) !== String(cmd._id)) {
        classification.duplicate += 1;
        actions.supersedeDuplicate.push({
          _id: cmd._id,
          commandId: cmd.commandId,
          supersededByCommandId: winner.commandId,
          pin,
          reason: `Superseded by newer queued command ${winner.commandId}.`,
        });
      } else {
        classification.necessary += 1;
      }
    } else if (cmd.status === 'FAILED') {
      const winner = pin ? latestPendingByKey.get(key) : null;
      if (winner) {
        classification.superseded += 1;
        if (quarantinedPinSet.has(pin)) quarantinedIdsInSuperseded.add(pin);
        actions.supersedeFailed.push({
          _id: cmd._id,
          commandId: cmd.commandId,
          supersededByCommandId: winner.commandId,
          pin,
          reason: `Superseded by newer pending command ${winner.commandId} for the same device, PIN, and command type.`,
        });
      } else if (action === 'DELETE_USER' && pin && livePinUpdatedAt.has(pin)) {
        classification.conflicting += 1;
        actions.conflicting.push({
          commandId: cmd.commandId,
          pin,
          reason: 'Failed DELETE_USER conflicts with currently live identity.',
        });
      } else {
        classification.safeToRetry += 1;
      }
    }
  }

  return {
    totalInspected: commands.length,
    classification,
    willRetain: classification.necessary + classification.awaitingDeviceVerification + classification.safeToRetry,
    willCancelOrSupersede: classification.obsolete + classification.duplicate + classification.superseded,
    requiresInvestigation: classification.conflicting,
    quarantinedIdsInSuperseded: [...quarantinedIdsInSuperseded],
    actions,
    samples: {
      obsolete: actions.cancelObsolete.slice(0, 10).map(({ commandId, pin, reason }) => ({ commandId, pin, reason })),
      duplicate: actions.supersedeDuplicate.slice(0, 10).map(({ commandId, pin, reason }) => ({ commandId, pin, reason })),
      superseded: actions.supersedeFailed.slice(0, 10).map(({ commandId, pin, reason }) => ({ commandId, pin, reason })),
      conflicting: actions.conflicting.slice(0, 10),
    },
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Applies the exact same classification produced by Preview Optimization.
 * Never deletes command history, never modifies ACKNOWLEDGED/COMPLETED/SENT commands,
 * and never auto-cancels conflicting DELETE_USER commands.
 */
async function reconcileQueueSafely({ tenantId, branchId = null, deviceId = null, actorUserId = null }) {
  const plan = await classifyQueueForOptimization({ tenantId, branchId, deviceId });
  const ops = [];

  for (const item of plan.actions.cancelObsolete) {
    ops.push({
      updateOne: {
        filter: { _id: item._id, status: item.status },
        update: { $set: { status: 'CANCELLED', error: item.reason } },
      },
    });
  }
  for (const item of plan.actions.supersedeDuplicate) {
    ops.push({
      updateOne: {
        filter: { _id: item._id, status: 'PENDING' },
        update: {
          $set: {
            status: 'SUPERSEDED',
            supersededByCommandId: item.supersededByCommandId,
            error: item.reason,
          },
        },
      },
    });
  }
  for (const item of plan.actions.supersedeFailed) {
    ops.push({
      updateOne: {
        filter: { _id: item._id, status: 'FAILED' },
        update: {
          $set: {
            status: 'SUPERSEDED',
            supersededByCommandId: item.supersededByCommandId,
            error: item.reason,
          },
        },
      },
    });
  }

  let modifiedCount = 0;
  if (ops.length > 0) {
    const res = await BiometricDeviceCommand.bulkWrite(ops, { ordered: false });
    modifiedCount = res.modifiedCount || 0;
  }

  const cancelledStaleDeletes = plan.actions.cancelObsolete.length;
  const supersededDuplicates = plan.actions.supersedeDuplicate.length;
  const supersededFailed = plan.actions.supersedeFailed.length;
  const sentAwaitingAck = plan.classification.awaitingDeviceVerification;

  await recordAuditEvent({
    actorUserId,
    action: 'BIOMETRIC_QUEUE_RECONCILED',
    module: 'BIOMETRIC_COMMAND_CENTER',
    targetEntity: 'BiometricDeviceCommand',
    tenantId,
    newState: {
      cancelledStaleDeletes,
      supersededDuplicates,
      supersededFailed,
      modifiedCount,
      sentAwaitingAck,
      quarantinedIdsInSupersededCount: plan.quarantinedIdsInSuperseded.length,
    },
  }).catch(() => {});

  return {
    cancelledStaleDeletes,
    supersededDuplicates,
    supersededFailed,
    modifiedCount,
    sentAwaitingAck,
    quarantinedIdsInSuperseded: plan.quarantinedIdsInSuperseded,
  };
}

async function retryFailedCommands({ tenantId, branchId = null, deviceId = null, commandIds = [], actorUserId = null }) {
  const scope = buildScopeFilter(tenantId, branchId, deviceId);
  const filter = {
    ...scope,
    status: 'FAILED',
  };
  if (Array.isArray(commandIds) && commandIds.length > 0) {
    filter._id = { $in: commandIds.filter((id) => mongoose.Types.ObjectId.isValid(id)) };
  }

  const candidates = await BiometricDeviceCommand.find(filter).select('_id deviceId retryCount maxRetries').lean();
  if (candidates.length === 0) return { retriedCount: 0, skippedDeletedDevice: 0 };

  const devIds = [...new Set(candidates.map((c) => String(c.deviceId)))];
  const liveDevices = await BiometricDevice.find({ _id: { $in: devIds }, ...ACTIVE_DEVICE_FILTER }).select('_id').lean();
  const liveSet = new Set(liveDevices.map((d) => String(d._id)));

  const eligibleIds = [];
  let skippedDeletedDevice = 0;
  for (const c of candidates) {
    if (!liveSet.has(String(c.deviceId))) {
      skippedDeletedDevice += 1;
      continue;
    }
    eligibleIds.push(c._id);
  }

  if (eligibleIds.length > 0) {
    await BiometricDeviceCommand.updateMany(
      { _id: { $in: eligibleIds }, status: 'FAILED' },
      {
        $set: { status: 'PENDING', error: '', sentAt: null },
        $inc: { retryCount: 1 },
      }
    );
  }

  await recordAuditEvent({
    actorUserId,
    action: 'BIOMETRIC_COMMANDS_RETRIED',
    module: 'BIOMETRIC_COMMAND_CENTER',
    targetEntity: 'BiometricDeviceCommand',
    tenantId,
    newState: { retriedCount: eligibleIds.length, skippedDeletedDevice },
  }).catch(() => {});

  return { retriedCount: eligibleIds.length, skippedDeletedDevice };
}

async function cancelPendingCommands({ tenantId, branchId = null, commandIds = [], actorUserId = null }) {
  if (!Array.isArray(commandIds) || commandIds.length === 0) {
    return { cancelledCount: 0, skippedNonPending: 0 };
  }
  const validIds = commandIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
  const scope = buildScopeFilter(tenantId, branchId);

  const [updRes, totalMatched] = await Promise.all([
    BiometricDeviceCommand.updateMany(
      { ...scope, _id: { $in: validIds }, status: 'PENDING' },
      { $set: { status: 'CANCELLED', error: 'Cancelled remotely via Biometric Command Center.' } }
    ),
    BiometricDeviceCommand.countDocuments({ ...scope, _id: { $in: validIds } }),
  ]);

  const cancelledCount = updRes.modifiedCount || 0;
  const skippedNonPending = Math.max(0, totalMatched - cancelledCount);

  await recordAuditEvent({
    actorUserId,
    action: 'BIOMETRIC_COMMANDS_CANCELLED',
    module: 'BIOMETRIC_COMMAND_CENTER',
    targetEntity: 'BiometricDeviceCommand',
    tenantId,
    newState: { cancelledCount, skippedNonPending },
  }).catch(() => {});

  return { cancelledCount, skippedNonPending };
}

async function reconcileQuarantinedIds({ tenantId, numericIds = [], actorUserId = null }) {
  const filter = {
    ...(tenantId ? { tenantId } : {}),
    status: 'QUARANTINED',
  };
  if (Array.isArray(numericIds) && numericIds.length > 0) {
    filter.numericId = { $in: numericIds.map((v) => String(v).trim()).filter(Boolean) };
  }
  const docs = await IdentityReservation.find(filter).select('numericId').lean();

  let retiredCount = 0;
  let stillBlockedCount = 0;
  for (const d of docs) {
    const res = await reconcileStalePinOwnership({ tenantId, candidateId: d.numericId });
    if (res?.releasedReservations > 0) retiredCount += res.releasedReservations;
    else stillBlockedCount += 1;
  }

  await recordAuditEvent({
    actorUserId,
    action: 'BIOMETRIC_QUARANTINE_RECONCILED',
    module: 'BIOMETRIC_COMMAND_CENTER',
    targetEntity: 'IdentityReservation',
    tenantId,
    newState: { inspected: docs.length, retiredCount, stillBlockedCount },
  }).catch(() => {});

  return { inspected: docs.length, retiredCount, stillBlockedCount };
}

async function setDeviceQueuePaused({ tenantId, deviceId, paused, actorUserId = null }) {
  if (!mongoose.Types.ObjectId.isValid(deviceId)) {
    const err = new Error('Invalid device ID.');
    err.statusCode = 400;
    throw err;
  }
  const filter = { _id: deviceId, isDeleted: { $ne: true }, ...(tenantId ? { tenantId } : {}) };
  const isPaused = Boolean(paused);
  const updated = await BiometricDevice.findOneAndUpdate(
    filter,
    {
      $set: {
        commandQueuePaused: isPaused,
        commandQueuePausedAt: isPaused ? new Date() : null,
        commandQueuePausedBy: isPaused ? actorUserId : null,
      },
    },
    { returnDocument: 'after' }
  ).select('_id deviceName name commandQueuePaused commandQueuePausedAt').lean();

  if (!updated) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }

  await recordAuditEvent({
    actorUserId,
    action: isPaused ? 'BIOMETRIC_QUEUE_PAUSED' : 'BIOMETRIC_QUEUE_RESUMED',
    module: 'BIOMETRIC_COMMAND_CENTER',
    targetEntity: 'BiometricDevice',
    targetId: String(updated._id),
    tenantId,
    newState: { commandQueuePaused: isPaused },
  }).catch(() => {});

  return { device: updated };
}

async function previewQueueOptimization({ tenantId, branchId = null, deviceId = null }) {
  const { actions, ...summary } = await classifyQueueForOptimization({ tenantId, branchId, deviceId });
  return summary;
}

/**
 * Queues durable biometric commands for selected physical device PINs:
 * GRANT_ACCESS (group 1, VALID), REVOKE_ACCESS (group 2, INVALID, preserves fingerprints),
 * SYNC_USER, or RETRY_FAILED. Respects tenant/branch isolation and audit logging.
 */
async function executeDeviceUsersAction({
  tenantId,
  deviceId,
  action,
  pins = [],
  actorUserId = null,
}) {
  if (!mongoose.Types.ObjectId.isValid(deviceId)) {
    const err = new Error('Invalid device ID.');
    err.statusCode = 400;
    throw err;
  }
  const cleanAction = String(action || '').toUpperCase();
  const cleanPins = [...new Set((Array.isArray(pins) ? pins : []).map((p) => String(p).trim()).filter(Boolean))];
  if (cleanPins.length === 0) {
    return { queuedCount: 0, skippedCount: 0, message: 'No PINs selected.' };
  }

  const device = await BiometricDevice.findOne({
    _id: deviceId,
    isDeleted: { $ne: true },
    ...(tenantId ? { tenantId } : {}),
  }).lean();
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }

  if (cleanAction === 'RETRY_FAILED') {
    const candidates = await BiometricDeviceCommand.find({
      ...(tenantId ? { tenantId } : {}),
      deviceId: device._id,
      targetPin: { $in: cleanPins },
      status: 'FAILED',
    }).select('_id').lean();
    if (candidates.length === 0) {
      return { queuedCount: 0, skippedCount: cleanPins.length, message: 'No failed commands found for selected PIN(s).' };
    }
    const upd = await BiometricDeviceCommand.updateMany(
      { _id: { $in: candidates.map((c) => c._id) }, status: 'FAILED' },
      { $set: { status: 'PENDING', error: '', sentAt: null }, $inc: { retryCount: 1 } }
    );
    await recordAuditEvent({
      actorUserId,
      action: 'BIOMETRIC_DEVICE_USERS_RETRY_FAILED',
      module: 'BIOMETRIC_COMMAND_CENTER',
      targetEntity: 'BiometricDeviceCommand',
      targetId: String(device._id),
      tenantId,
      newState: { pins: cleanPins.length, retried: upd.modifiedCount || 0 },
    }).catch(() => {});
    return { queuedCount: upd.modifiedCount || 0, skippedCount: 0, message: `Re-queued ${upd.modifiedCount || 0} failed command(s).` };
  }

  if (!['GRANT_ACCESS', 'REVOKE_ACCESS', 'SYNC_USER'].includes(cleanAction)) {
    const err = new Error(`Unsupported device user action: ${cleanAction}`);
    err.statusCode = 400;
    throw err;
  }

  // Load current member/employee names so device user info stays accurate & fingerprints untouched
  const [clients, employees] = await Promise.all([
    ClientProfile.find({
      ...(tenantId ? { tenantId } : {}),
      $or: [{ clientId: { $in: cleanPins } }, { biometricUserId: { $in: cleanPins } }],
      isDeleted: { $ne: true },
    }).select('name clientId biometricUserId').lean(),
    Employee.find({
      ...(tenantId ? { tenantId } : {}),
      biometricUserId: { $in: cleanPins },
      isDeleted: { $ne: true },
      status: { $ne: 'DELETED' },
    }).select('fullName name biometricUserId').lean(),
  ]);

  const ownerByPin = new Map();
  for (const c of clients) {
    if (c.clientId) ownerByPin.set(String(c.clientId), { name: c.name, subjectType: 'CLIENT' });
    if (c.biometricUserId) ownerByPin.set(String(c.biometricUserId), { name: c.name, subjectType: 'CLIENT' });
  }
  for (const e of employees) {
    if (e.biometricUserId) ownerByPin.set(String(e.biometricUserId), { name: e.fullName || e.name, subjectType: 'EMPLOYEE' });
  }

  const desiredGroup = cleanAction === 'REVOKE_ACCESS' ? 2 : 1;
  const acAction = cleanAction === 'GRANT_ACCESS' ? 'RESTORE_ACCESS' : cleanAction === 'REVOKE_ACCESS' ? 'REVOKE_ACCESS' : 'USER_SYNC';
  const nowTs = Date.now();
  let queuedCount = 0;
  let skippedCount = 0;

  const discoveredByPin = new Map(
    (device.discoveredUsers || []).map((u) => [String(u.biometricUserId || '').trim(), u])
  );
  const namesShareToken = (a, b) => {
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t.length >= 2);
    const ta = norm(a);
    const tb = norm(b);
    if (ta.length === 0 || tb.length === 0) return true;
    const ca = ta.join('');
    const cb = tb.join('');
    if (ca.includes(cb) || cb.includes(ca)) return true;
    const setB = new Set(tb);
    return ta.some((t) => setB.has(t));
  };

  for (const pin of cleanPins) {
    const owner = ownerByPin.get(pin);
    const devUser = discoveredByPin.get(pin);
    if (
      (cleanAction === 'GRANT_ACCESS' || cleanAction === 'SYNC_USER') &&
      owner?.name &&
      devUser?.name &&
      !namesShareToken(devUser.name, owner.name)
    ) {
      skippedCount += 1;
      continue;
    }
    const safeName = String(owner?.name || `User ${pin}`).replace(/[\t\r\n]/g, ' ').trim().slice(0, 48);
    // Supersede any existing PENDING DATA_UPDATE_USERINFO for the same {deviceId, pin}
    await BiometricDeviceCommand.updateMany(
      { deviceId: device._id, targetPin: pin, status: 'PENDING', commandType: 'DATA_UPDATE_USERINFO' },
      { $set: { status: 'SUPERSEDED', error: `Superseded by ${cleanAction} from Command Center.` } }
    );
    const payload = `PIN=${pin}\tName=${safeName}\tGrp=${desiredGroup}`;
    const cmdId = `CC-${cleanAction.slice(0, 3)}-${pin}-${nowTs}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      await BiometricDeviceCommand.create({
        tenantId: device.tenantId || tenantId || null,
        deviceId: device._id,
        branchId: device.branchId,
        commandId: cmdId,
        commandType: 'DATA_UPDATE_USERINFO',
        commandPayload: payload,
        targetPin: pin,
        subjectType: owner?.subjectType || '',
        accessControlAction: acAction,
        desiredAccessGroup: desiredGroup,
        status: 'PENDING',
        metadata: {
          source: 'MANUAL',
          memberName: safeName,
          action: cleanAction,
          preservesFingerprints: true,
        },
        createdBy: actorUserId,
      });
      queuedCount += 1;
    } catch {
      skippedCount += 1;
    }
  }

  await recordAuditEvent({
    actorUserId,
    action: `BIOMETRIC_DEVICE_USERS_${cleanAction}`,
    module: 'BIOMETRIC_COMMAND_CENTER',
    targetEntity: 'BiometricDeviceCommand',
    targetId: String(device._id),
    tenantId,
    newState: { action: cleanAction, queuedCount, skippedCount },
  }).catch(() => {});

  return {
    queuedCount,
    skippedCount,
    message: `Queued ${queuedCount} ${cleanAction.replace(/_/g, ' ').toLowerCase()} command(s)${skippedCount ? ` (${skippedCount} skipped)` : ''}. Fingerprints preserved.`,
  };
}

const INVENTORY_FRESHNESS_MAX_HOURS = 24;

/**
 * Compares every QUARANTINED IdentityReservation against verified physical device
 * inventory (discoveredUsers) and live GymOS owners. Zero DB writes.
 * Never classifies a PIN as SAFE_TO_RELEASE unless ALL active devices have a
 * verified inventory fetched within the last 24h and the PIN is absent from ALL.
 */
async function evaluateInventoryBasedQuarantine({ tenantId, numericIds = [] }) {
  const resvFilter = {
    ...(tenantId ? { tenantId } : {}),
    status: 'QUARANTINED',
  };
  if (Array.isArray(numericIds) && numericIds.length > 0) {
    resvFilter.numericId = { $in: numericIds.map((v) => String(v).trim()).filter(Boolean) };
  }

  const [quarantinedDocs, activeDevices] = await Promise.all([
    IdentityReservation.find(resvFilter).select('_id numericId quarantineReason quarantinedAt').lean(),
    BiometricDevice.find({ ...(tenantId ? { tenantId } : {}), ...ACTIVE_DEVICE_FILTER })
      .select('_id deviceName name serialNumber userCount discoveredUsers lastInventoryFetchedAt status')
      .lean(),
  ]);

  const nowMs = Date.now();
  const maxAgeMs = INVENTORY_FRESHNESS_MAX_HOURS * 60 * 60 * 1000;
  const deviceInventoryStatus = activeDevices.map((d) => {
    const fetchedAt = d.lastInventoryFetchedAt ? new Date(d.lastInventoryFetchedAt).getTime() : 0;
    const isFresh = Boolean(fetchedAt && (nowMs - fetchedAt) <= maxAgeMs);
    const pinSet = new Set((d.discoveredUsers || []).map((u) => String(u.biometricUserId || '').trim()).filter(Boolean));
    const reportedUserCount = Number(d.userCount || 0);
    const receivedUserCount = pinSet.size;
    // Complete only when received inventory covers device-reported userCount (when known)
    const isComplete = reportedUserCount > 0
      ? receivedUserCount >= reportedUserCount
      : isFresh && receivedUserCount > 0;
    const verificationStatus =
      receivedUserCount === 0
        ? 'UNVERIFIED'
        : !isFresh
          ? 'STALE'
          : reportedUserCount > 0 && receivedUserCount < reportedUserCount
            ? 'PARTIAL_INVENTORY'
            : 'VERIFIED_COMPLETE';
    return {
      deviceId: String(d._id),
      deviceName: d.deviceName || d.name || d.serialNumber,
      lastInventoryFetchedAt: d.lastInventoryFetchedAt || null,
      reportedUserCount,
      receivedUserCount,
      userCount: receivedUserCount,
      isFresh,
      isComplete,
      verificationStatus,
      pinSet,
    };
  });

  const allInventoriesFresh = activeDevices.length > 0 && deviceInventoryStatus.every((d) => d.isFresh);
  const allInventoriesComplete = activeDevices.length > 0 && deviceInventoryStatus.every((d) => d.isFresh && d.isComplete);
  const pins = quarantinedDocs.map((q) => String(q.numericId || '').trim()).filter(Boolean);

  const [liveClients, liveEmps, liveTrainers, deleteCmds] = await Promise.all([
    pins.length > 0
      ? ClientProfile.find({
          ...(tenantId ? { tenantId } : {}),
          $or: [{ clientId: { $in: pins } }, { biometricUserId: { $in: pins } }],
          isDeleted: { $ne: true },
        }).select('_id name clientId biometricUserId').lean()
      : [],
    pins.length > 0
      ? Employee.find({
          ...(tenantId ? { tenantId } : {}),
          biometricUserId: { $in: pins },
          isDeleted: { $ne: true },
          status: { $ne: 'DELETED' },
        }).select('_id fullName name biometricUserId').lean()
      : [],
    pins.length > 0
      ? TrainerProfile.find({
          ...(tenantId ? { tenantId } : {}),
          biometricUserId: { $in: pins },
        }).select('_id biometricUserId').lean()
      : [],
    pins.length > 0
      ? BiometricDeviceCommand.find({
          ...(tenantId ? { tenantId } : {}),
          targetPin: { $in: pins },
          accessControlAction: 'DELETE_USER',
          status: { $in: ['PENDING', 'SENT', 'FAILED'] },
        }).select('_id commandId deviceId targetPin status').lean()
      : [],
  ]);

  const liveOwnerByPin = new Map();
  for (const c of liveClients) {
    if (c.clientId) liveOwnerByPin.set(String(c.clientId), `${c.name} (CLIENT)`);
    if (c.biometricUserId) liveOwnerByPin.set(String(c.biometricUserId), `${c.name} (CLIENT)`);
  }
  for (const e of liveEmps) {
    if (e.biometricUserId) liveOwnerByPin.set(String(e.biometricUserId), `${e.fullName || e.name} (EMPLOYEE)`);
  }
  for (const t of liveTrainers) {
    if (t.biometricUserId) liveOwnerByPin.set(String(t.biometricUserId), 'Trainer (TRAINER)');
  }

  const cmdsByPin = new Map();
  for (const c of deleteCmds) {
    const p = String(c.targetPin || '').trim();
    if (!cmdsByPin.has(p)) cmdsByPin.set(p, []);
    cmdsByPin.get(p).push(c);
  }

  const safeToRelease = [];
  const retained = [];

  for (const q of quarantinedDocs) {
    const pin = String(q.numericId || '').trim();
    const liveOwner = liveOwnerByPin.get(pin) || null;
    const presentOnDevices = deviceInventoryStatus.filter((d) => d.pinSet.has(pin)).map((d) => d.deviceName);
    const cmds = cmdsByPin.get(pin) || [];
    const hasSentDelete = cmds.some((c) => c.status === 'SENT');

    if (liveOwner) {
      retained.push({ numericId: pin, reason: `Live owner exists: ${liveOwner}` });
    } else if (!allInventoriesFresh) {
      retained.push({ numericId: pin, reason: 'Physical device inventory is missing or older than 24h.' });
    } else if (!allInventoriesComplete) {
      const partial = deviceInventoryStatus
        .filter((d) => !d.isComplete)
        .map((d) => `${d.deviceName}: ${d.receivedUserCount}/${d.reportedUserCount || '?'}`)
        .join(', ');
      retained.push({ numericId: pin, reason: `Incomplete physical device inventory (${partial}). Release blocked until complete.` });
    } else if (presentOnDevices.length > 0) {
      retained.push({ numericId: pin, reason: `Still present on physical device(s): ${presentOnDevices.join(', ')}` });
    } else if (hasSentDelete) {
      retained.push({ numericId: pin, reason: 'A DELETE_USER command is currently SENT awaiting device acknowledgement.' });
    } else {
      safeToRelease.push({
        _id: q._id,
        numericId: pin,
        cancelCommandIds: cmds.map((c) => c._id),
        reason: 'Absent from all verified active device inventories with no live GymOS owner.',
      });
    }
  }

  return {
    totalQuarantined: quarantinedDocs.length,
    allInventoriesFresh,
    allInventoriesComplete,
    devices: deviceInventoryStatus.map(({ pinSet, ...rest }) => rest),
    safeToReleaseCount: safeToRelease.length,
    retainedCount: retained.length,
    safeToRelease: safeToRelease.map(({ numericId, cancelCommandIds, reason }) => ({
      numericId,
      staleDeleteCommands: cancelCommandIds.length,
      reason,
    })),
    retained,
    _internal: { safeToRelease },
  };
}

async function previewInventoryBasedQuarantineReconciliation({ tenantId, numericIds = [] }) {
  const { _internal, ...publicSummary } = await evaluateInventoryBasedQuarantine({ tenantId, numericIds });
  return publicSummary;
}

async function applyInventoryBasedQuarantineReconciliation({ tenantId, numericIds = [], actorUserId = null }) {
  const evaluation = await evaluateInventoryBasedQuarantine({ tenantId, numericIds });
  const toRelease = evaluation._internal.safeToRelease;
  if (toRelease.length === 0) {
    return {
      releasedCount: 0,
      cancelledCommandsCount: 0,
      retainedCount: evaluation.retainedCount,
      allInventoriesFresh: evaluation.allInventoriesFresh,
      message: evaluation.allInventoriesFresh
        ? 'No quarantined IDs are eligible for safe release.'
        : 'Skipped release: one or more active devices lack a fresh verified inventory (< 24h).',
    };
  }

  const resvIds = toRelease.map((r) => r._id);
  const cmdIds = toRelease.flatMap((r) => r.cancelCommandIds);

  const [cmdRes, resvRes] = await Promise.all([
    cmdIds.length > 0
      ? BiometricDeviceCommand.updateMany(
          { _id: { $in: cmdIds }, status: { $in: ['PENDING', 'FAILED'] } },
          {
            $set: {
              status: 'CANCELLED',
              error: 'Cancelled via inventory-based quarantine reconciliation: PIN confirmed absent from all verified active device inventories.',
            },
          }
        )
      : Promise.resolve({ modifiedCount: 0 }),
    IdentityReservation.updateMany(
      { _id: { $in: resvIds }, status: 'QUARANTINED' },
      {
        $set: {
          status: 'RETIRED',
          targetId: null,
          sessionId: null,
          quarantineReason: '',
          quarantinedAt: null,
        },
      }
    ),
  ]);

  const releasedCount = resvRes.modifiedCount || 0;
  const cancelledCommandsCount = cmdRes.modifiedCount || 0;

  await recordAuditEvent({
    actorUserId,
    action: 'BIOMETRIC_QUARANTINE_INVENTORY_RECONCILED',
    module: 'BIOMETRIC_COMMAND_CENTER',
    targetEntity: 'IdentityReservation',
    tenantId,
    newState: { releasedCount, cancelledCommandsCount, retainedCount: evaluation.retainedCount },
  }).catch(() => {});

  return {
    releasedCount,
    cancelledCommandsCount,
    retainedCount: evaluation.retainedCount,
    allInventoriesFresh: evaluation.allInventoriesFresh,
    message: `Released ${releasedCount} obsolete quarantine(s) and cancelled ${cancelledCommandsCount} stale delete command(s). ${evaluation.retainedCount} retained.`,
  };
}

module.exports = {
  getCommandCenterOverview,
  listCommands,
  getCommandDetail,
  listQuarantinedIdentities,
  previewQueueOptimization,
  reconcileQueueSafely,
  retryFailedCommands,
  cancelPendingCommands,
  reconcileQuarantinedIds,
  previewInventoryBasedQuarantineReconciliation,
  applyInventoryBasedQuarantineReconciliation,
  setDeviceQueuePaused,
  executeDeviceUsersAction,
};
