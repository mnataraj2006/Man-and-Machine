const mongoose = require('mongoose');
const OutboxEvent = require('../models/OutboxEvent');
const MigrationSession = require('../models/MigrationSession');
const MigrationJob = require('../models/MigrationJob');
const MigrationStagingRecord = require('../models/MigrationStagingRecord');
const BiometricDevice = require('../models/BiometricDevice');
const BridgeRegistration = require('../models/BridgeRegistration');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const Notification = require('../models/Notification');
const PlatformAnnouncement = require('../models/PlatformAnnouncement');
const SaasPayment = require('../models/SaasPayment');
const SaasInvoice = require('../models/SaasInvoice');
const SaasWebhookEvent = require('../models/SaasWebhookEvent');
const PlatformAuditLog = require('../models/PlatformAuditLog');

const IDEMPOTENT_OUTBOX_EVENTS = new Set([
  'NOTIFICATION_DISPATCH',
  'BIOMETRIC_SYNC',
  'ATTENDANCE_SYNC',
  'CACHE_INVALIDATE',
  'EMAIL_DISPATCH',
  'WHATSAPP_DISPATCH',
]);

function classifyOutboxFailure(lastError = '') {
  const msg = String(lastError || '');
  if (/ECONN|ETIMEDOUT|EAI_AGAIN|Redis|Mongo|503|502|504|timeout/i.test(msg)) return 'TEMPORARY_INFRA';
  if (/validation|invalid|required|schema/i.test(msg)) return 'VALIDATION_FAILURE';
  if (/not found|missing|404/i.test(msg)) return 'MISSING_DEPENDENCY';
  if (/duplicate|E11000|409/i.test(msg)) return 'DUPLICATE_EVENT';
  return 'UNKNOWN_EXTERNAL_OUTCOME';
}

async function listOutboxOperations({ status = 'ALL', tenantId = '', page = 1, limit = 25 } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const filter = {};
  if (status && status !== 'ALL') filter.status = status;
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) filter.tenantId = tenantId;

  const [countsAgg, oldestPending, total, items] = await Promise.all([
    OutboxEvent.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    OutboxEvent.findOne({ status: { $in: ['PENDING', 'PROCESSING'] } }).sort({ createdAt: 1 }).select('createdAt eventType').lean(),
    OutboxEvent.countDocuments(filter),
    OutboxEvent.find(filter)
      .populate('tenantId', 'name slug')
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  const counts = { PENDING: 0, PROCESSING: 0, COMPLETED: 0, DEAD_LETTER: 0 };
  for (const row of countsAgg) counts[row._id] = row.count;

  return {
    counts,
    oldestPendingAt: oldestPending?.createdAt || null,
    items: items.map((ev) => ({
      _id: ev._id,
      tenantId: ev.tenantId?._id || ev.tenantId || null,
      tenantName: ev.tenantId?.name || 'Platform',
      eventType: ev.eventType,
      entityType: ev.entityType,
      entityId: ev.entityId,
      status: ev.status,
      attemptCount: ev.attemptCount,
      maxAttempts: ev.maxAttempts,
      failureClass: ev.lastError ? classifyOutboxFailure(ev.lastError) : null,
      lastError: String(ev.lastError || '').slice(0, 240),
      retryEligible: ev.status === 'DEAD_LETTER' && IDEMPOTENT_OUTBOX_EVENTS.has(String(ev.eventType || '').toUpperCase()),
      nextRetryAt: ev.nextRetryAt,
      createdAt: ev.createdAt,
      completedAt: ev.completedAt,
    })),
    pagination: { page: safePage, limit: safeLimit, total, totalPages: Math.max(1, Math.ceil(total / safeLimit)) },
  };
}

async function retryOutboxDeadLetter(eventId, { reason = '' } = {}, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(eventId)) {
    const err = new Error('Invalid outbox event ID.');
    err.statusCode = 400;
    throw err;
  }
  if (!String(reason || '').trim()) {
    const err = new Error('A recovery reason is required to retry a dead-letter outbox event.');
    err.statusCode = 400;
    throw err;
  }
  const ev = await OutboxEvent.findById(eventId);
  if (!ev) {
    const err = new Error('Outbox event not found.');
    err.statusCode = 404;
    throw err;
  }
  if (ev.status !== 'DEAD_LETTER') {
    const err = new Error(`Outbox event is in "${ev.status}" state; only DEAD_LETTER events can be replayed.`);
    err.statusCode = 409;
    throw err;
  }
  if (!IDEMPOTENT_OUTBOX_EVENTS.has(String(ev.eventType || '').toUpperCase())) {
    const err = new Error(`Event type "${ev.eventType}" is not eligible for blind dead-letter replay.`);
    err.statusCode = 400;
    throw err;
  }

  const updated = await OutboxEvent.findOneAndUpdate(
    { _id: ev._id, status: 'DEAD_LETTER' },
    {
      $set: {
        status: 'PENDING',
        attemptCount: 0,
        nextRetryAt: new Date(),
        leaseExpiresAt: null,
        lockedBy: '',
      },
    },
    { returnDocument: 'after' }
  );
  if (!updated) {
    const err = new Error('Outbox event was already re-queued by another operator.');
    err.statusCode = 409;
    throw err;
  }

  await PlatformAuditLog.create({
    actorUserId: actor?._id || null,
    actorRole: actor?.role || 'PLATFORM_OWNER',
    action: 'OUTBOX_DEAD_LETTER_RETRIED',
    targetEntity: 'OutboxEvent',
    targetId: String(ev._id),
    tenantId: ev.tenantId || null,
    newState: { eventType: ev.eventType, status: 'PENDING' },
    reason: String(reason).trim(),
    ipAddress: req?.ip || '',
  }).catch(() => {});

  return updated;
}

async function listPlatformMigrations({ status = 'ALL', tenantId = '', search = '', page = 1, limit = 25 } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
  const filter = {};
  if (status && status !== 'ALL' && status !== 'STALLED') filter.status = status;
  if (status === 'STALLED') {
    filter.status = 'RUNNING';
    filter.updatedAt = { $lt: new Date(Date.now() - 15 * 60 * 1000) };
  }
  if (tenantId && mongoose.Types.ObjectId.isValid(tenantId)) filter.tenantId = tenantId;
  if (search && String(search).trim()) {
    const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ title: rx }, { sourcePlatform: rx }];
  }

  const [total, sessions] = await Promise.all([
    MigrationSession.countDocuments(filter),
    MigrationSession.find(filter)
      .populate('tenantId', 'name slug')
      .populate('branchId', 'name city')
      .sort({ updatedAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  const sessionIds = sessions.map((s) => s._id);
  const jobs = await MigrationJob.find({ sessionId: { $in: sessionIds } }).sort({ createdAt: -1 }).lean();
  const jobBySession = new Map();
  for (const j of jobs) {
    if (!jobBySession.has(String(j.sessionId))) jobBySession.set(String(j.sessionId), j);
  }

  const staleThresholdMs = 15 * 60 * 1000;
  const items = sessions.map((s) => {
    const job = jobBySession.get(String(s._id)) || null;
    const heartbeatTs = s.executionLease?.heartbeatAt || s.updatedAt;
    const isStalled = s.status === 'RUNNING' && Date.now() - new Date(heartbeatTs).getTime() > staleThresholdMs;
    const prog = s.progress || {};
    const totalRows = Number(prog.total || 0);
    const importedRows = Number(prog.succeeded || 0);
    const failedRows = Number(prog.failed || 0);
    const skippedRows = Number(prog.skipped || 0);
    const processed = Number(prog.processed || importedRows + failedRows + skippedRows);
    const progressPct = totalRows > 0 ? Math.min(100, Math.round((processed / totalRows) * 100)) : (s.status === 'COMPLETED' ? 100 : 0);

    return {
      _id: s._id,
      tenantId: s.tenantId?._id || s.tenantId,
      tenantName: s.tenantId?.name || 'Unknown Gym',
      branchName: s.branchId?.name || '—',
      title: s.name || s.title || s.scenario || 'Gym Migration',
      scenario: s.scenario,
      sourcePlatform: s.options?.sourcePlatform || 'CSV/Excel',
      categories: (s.sources || []).map((src) => src.category),
      status: s.status,
      stage: prog.stage || 'IDLE',
      isStalled,
      progressPct,
      counts: {
        totalRows,
        importedRows,
        failedRows,
        skippedRows,
        duplicateRows: 0,
      },
      latestJob: job
        ? {
            _id: job._id,
            status: job.status,
            dispatchMode: job.dispatchMode,
            attemptCount: job.attemptCount,
            lastError: String(job.lastError || '').slice(0, 200),
          }
        : null,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    };
  });

  return {
    items,
    pagination: { page: safePage, limit: safeLimit, total, totalPages: Math.max(1, Math.ceil(total / safeLimit)) },
  };
}

async function getMigrationFailureSummary(sessionId) {
  if (!mongoose.Types.ObjectId.isValid(sessionId)) {
    const err = new Error('Invalid migration session ID.');
    err.statusCode = 400;
    throw err;
  }
  const session = await MigrationSession.findById(sessionId).populate('tenantId', 'name slug').lean();
  if (!session) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }
  // Aggregate sanitized error counts without exposing member/employee PII
  const errorAgg = await MigrationStagingRecord.aggregate([
    { $match: { sessionId: session._id, status: { $in: ['FAILED', 'INVALID', 'CONFLICT'] } } },
    { $group: { _id: { status: '$status', category: '$category', error: '$errorMessage' }, count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $limit: 25 },
  ]);

  return {
    sessionId: session._id,
    tenantName: session.tenantId?.name || 'Unknown Gym',
    status: session.status,
    summary: session.summary || {},
    errorBreakdown: errorAgg.map((e) => ({
      status: e._id.status,
      category: e._id.category,
      error: String(e._id.error || 'Validation or import failure').slice(0, 200),
      count: e.count,
    })),
  };
}

async function retryMigrationSession(sessionId, { reason = '' } = {}, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(sessionId)) {
    const err = new Error('Invalid migration session ID.');
    err.statusCode = 400;
    throw err;
  }
  if (!String(reason || '').trim()) {
    const err = new Error('A reason is required to retry or resume a migration.');
    err.statusCode = 400;
    throw err;
  }
  const session = await MigrationSession.findById(sessionId);
  if (!session) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }
  if (!['FAILED', 'PAUSED', 'PARTIALLY_COMPLETED', 'RUNNING'].includes(session.status)) {
    const err = new Error(`Migration in "${session.status}" state is not eligible for retry/resume.`);
    err.statusCode = 409;
    throw err;
  }

  session.status = 'APPROVED';
  await session.save();
  const jobUpdate = await MigrationJob.updateMany(
    { sessionId: session._id, status: { $in: ['FAILED', 'QUEUED'] } },
    { $set: { status: 'QUEUED', nextRunAt: new Date(), leaseExpiresAt: null, leaseOwnerId: null } }
  );

  await PlatformAuditLog.create({
    actorUserId: actor?._id || null,
    actorRole: actor?.role || 'PLATFORM_OWNER',
    action: 'MIGRATION_RECOVERY_TRIGGERED',
    targetEntity: 'MigrationSession',
    targetId: String(session._id),
    tenantId: session.tenantId,
    newState: { status: session.status, jobsRequeued: jobUpdate.modifiedCount || 0 },
    reason: String(reason).trim(),
    ipAddress: req?.ip || '',
  }).catch(() => {});

  return { sessionId: session._id, status: session.status, jobsRequeued: jobUpdate.modifiedCount || 0 };
}

async function cancelMigrationSession(sessionId, { reason = '' } = {}, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(sessionId)) {
    const err = new Error('Invalid migration session ID.');
    err.statusCode = 400;
    throw err;
  }
  if (!String(reason || '').trim()) {
    const err = new Error('A reason is required to cancel a migration.');
    err.statusCode = 400;
    throw err;
  }
  const session = await MigrationSession.findById(sessionId);
  if (!session) {
    const err = new Error('Migration session not found.');
    err.statusCode = 404;
    throw err;
  }
  if (['COMPLETED', 'CANCELLED', 'ROLLED_BACK'].includes(session.status)) {
    const err = new Error(`Migration is already "${session.status}".`);
    err.statusCode = 409;
    throw err;
  }
  session.status = 'CANCELLED';
  await session.save();
  await MigrationJob.updateMany(
    { sessionId: session._id, status: { $in: ['QUEUED', 'RUNNING'] } },
    { $set: { status: 'CANCELLED' } }
  );

  await PlatformAuditLog.create({
    actorUserId: actor?._id || null,
    actorRole: actor?.role || 'PLATFORM_OWNER',
    action: 'MIGRATION_CANCELLED',
    targetEntity: 'MigrationSession',
    targetId: String(session._id),
    tenantId: session.tenantId,
    newState: { status: 'CANCELLED' },
    reason: String(reason).trim(),
    ipAddress: req?.ip || '',
  }).catch(() => {});

  return { sessionId: session._id, status: 'CANCELLED' };
}

async function getDeviceDiagnosticTimeline(deviceId) {
  if (!mongoose.Types.ObjectId.isValid(deviceId)) {
    const err = new Error('Invalid device ID.');
    err.statusCode = 400;
    throw err;
  }
  const [device, commands] = await Promise.all([
    BiometricDevice.findById(deviceId).populate('tenantId', 'name slug').populate('branchId', 'name').lean(),
    BiometricDeviceCommand.find({ deviceId }).sort({ createdAt: -1 }).limit(15).lean(),
  ]);
  if (!device) {
    const err = new Error('Biometric device not found.');
    err.statusCode = 404;
    throw err;
  }
  const bridge = device.bridgeId
    ? await BridgeRegistration.findById(device.bridgeId).select('name status bridgeVersion lastHeartbeatAt').lean()
    : await BridgeRegistration.findOne({ tenantId: device.tenantId?._id || device.tenantId, status: 'ACTIVE' })
        .select('name status bridgeVersion lastHeartbeatAt')
        .lean();

  const fiveMinAgo = Date.now() - 5 * 60 * 1000;
  const deviceOnline = Boolean(device.lastSeenAt && new Date(device.lastSeenAt).getTime() >= fiveMinAgo);
  const bridgeOnline = Boolean(bridge?.lastHeartbeatAt && new Date(bridge.lastHeartbeatAt).getTime() >= fiveMinAgo);

  const failedCmds = commands.filter((c) => c.status === 'FAILED');
  const pendingCmds = commands.filter((c) => ['PENDING', 'SENT'].includes(c.status));
  let diagnosedStage = 'HEALTHY';
  if (!bridgeOnline && bridge) diagnosedStage = 'BRIDGE_OFFLINE';
  else if (!deviceOnline) diagnosedStage = 'DEVICE_OFFLINE';
  else if (failedCmds.length > 0) diagnosedStage = 'DEVICE_COMMAND_FAILURE';
  else if (pendingCmds.length > 0) diagnosedStage = 'COMMAND_DELIVERY_PENDING';

  return {
    device: {
      _id: device._id,
      name: device.deviceName || device.name,
      serialNumber: device.serialNumber,
      tenantName: device.tenantId?.name || '—',
      branchName: device.branchId?.name || '—',
      lastSeenAt: device.lastSeenAt,
      online: deviceOnline,
    },
    bridge: bridge ? { ...bridge, online: bridgeOnline } : null,
    diagnosedStage,
    timeline: commands.map((c) => ({
      _id: c._id,
      commandType: c.commandType,
      status: c.status,
      attempts: c.attempts || 0,
      failureReason: String(c.errorMessage || c.failureReason || '').slice(0, 200),
      createdAt: c.createdAt,
      sentAt: c.sentAt || null,
      acknowledgedAt: c.acknowledgedAt || null,
    })),
  };
}

async function getCommunicationHealth({ days = 7 } = {}) {
  const since = new Date(Date.now() - Math.max(1, Math.min(30, Number(days) || 7)) * 24 * 60 * 60 * 1000);
  const [notifAgg, announcementAgg, settings] = await Promise.all([
    Notification.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: '$channel', total: { $sum: 1 }, unread: { $sum: { $cond: ['$isRead', 0, 1] } } } },
    ]),
    PlatformAnnouncement.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    require('../models/PlatformSettings').getSettings(),
  ]);

  const nd = settings?.notificationDefaults || {};
  return {
    periodDays: Number(days) || 7,
    channelsConfigured: {
      inAppEnabled: nd.inAppEnabled !== false,
      emailEnabled: nd.emailEnabled !== false && Boolean(process.env.SMTP_HOST),
      whatsappEnabled: Boolean(nd.whatsappEnabled) && Boolean(process.env.WHATSAPP_API_TOKEN || process.env.WHATSAPP_TOKEN),
      smsEnabled: Boolean(process.env.SMS_API_KEY || process.env.MSG91_AUTH_KEY),
    },
    notificationsByChannel: notifAgg,
    announcementsByStatus: announcementAgg,
  };
}

async function getPaymentWebhookHealth({ environment = 'ALL', page = 1, limit = 20 } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
  const envFilter = environment && environment !== 'ALL' ? { environment } : {};

  const [paymentStatusAgg, pendingRefunds, webhookAgg, failedWebhooks] = await Promise.all([
    SaasPayment.aggregate([
      { $match: envFilter },
      { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
    ]),
    SaasPayment.find({ ...envFilter, 'refund.status': { $in: ['REQUESTED', 'FAILED'] } })
      .populate('tenantId', 'name slug')
      .sort({ updatedAt: -1 })
      .limit(25)
      .lean(),
    SaasWebhookEvent.aggregate([
      { $match: envFilter },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    SaasWebhookEvent.find({ ...envFilter, status: { $in: ['FAILED', 'PROCESSING'] } })
      .populate('tenantId', 'name slug')
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
  ]);

  return {
    paymentStatusCounts: paymentStatusAgg,
    pendingOrFailedRefunds: pendingRefunds.map((p) => ({
      _id: p._id,
      tenantName: p.tenantId?.name || '—',
      amount: p.amount,
      environment: p.environment,
      providerPaymentId: p.providerPaymentId,
      refundStatus: p.refund?.status,
      refundReason: p.refund?.reason,
      updatedAt: p.updatedAt,
    })),
    webhookStatusCounts: webhookAgg,
    failedWebhooks: failedWebhooks.map((w) => ({
      _id: w._id,
      eventId: w.eventId,
      eventType: w.eventType,
      provider: w.provider,
      environment: w.environment,
      status: w.status,
      tenantName: w.tenantId?.name || '—',
      errorMessage: String(w.errorMessage || '').slice(0, 200),
      createdAt: w.createdAt,
    })),
  };
}

async function reconcilePendingRefund(paymentId, { reason = '', verifiedOutcome = '' } = {}, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(paymentId)) {
    const err = new Error('Invalid payment ID.');
    err.statusCode = 400;
    throw err;
  }
  const payment = await SaasPayment.findById(paymentId);
  if (!payment) {
    const err = new Error('Payment not found.');
    err.statusCode = 404;
    throw err;
  }
  if (payment.refund?.status !== 'REQUESTED') {
    const err = new Error(`Payment refund status is "${payment.refund?.status || 'NONE'}"; reconciliation only applies to REQUESTED refunds.`);
    err.statusCode = 409;
    throw err;
  }

  // In mock/sandbox mode or when provider lookup is unavailable, require explicit verifiedOutcome ('PROCESSED' | 'FAILED')
  const outcome = String(verifiedOutcome || '').toUpperCase();
  if (!['PROCESSED', 'FAILED'].includes(outcome)) {
    const err = new Error('Verified provider outcome ("PROCESSED" or "FAILED") is required to reconcile an ambiguous refund without issuing a duplicate.');
    err.statusCode = 400;
    throw err;
  }

  if (outcome === 'PROCESSED') {
    payment.refund.status = 'PROCESSED';
    payment.refund.refundedAt = payment.refund.refundedAt || new Date();
    if (!payment.refund.amount) payment.refund.amount = payment.amount;
    payment.status = payment.refund.amount >= payment.amount ? 'REFUNDED' : 'CAPTURED';
    if (payment.invoiceId && payment.status === 'REFUNDED') {
      await SaasInvoice.updateOne({ _id: payment.invoiceId }, { $set: { status: 'REFUNDED' } });
    }
  } else {
    payment.refund.status = 'FAILED';
  }
  await payment.save();

  await PlatformAuditLog.create({
    actorUserId: actor?._id || null,
    actorRole: actor?.role || 'PLATFORM_FINANCE',
    action: 'SAAS_REFUND_RECONCILED',
    targetEntity: 'SaasPayment',
    targetId: String(payment._id),
    tenantId: payment.tenantId,
    newState: { refundStatus: payment.refund.status, paymentStatus: payment.status },
    reason: String(reason || `Reconciled ambiguous refund as ${outcome}`).trim(),
    ipAddress: req?.ip || '',
  }).catch(() => {});

  return payment;
}

async function replayFailedWebhook(webhookId, { reason = '' } = {}, actor, req = null) {
  if (!mongoose.Types.ObjectId.isValid(webhookId)) {
    const err = new Error('Invalid webhook event ID.');
    err.statusCode = 400;
    throw err;
  }
  const ev = await SaasWebhookEvent.findById(webhookId);
  if (!ev) {
    const err = new Error('Webhook event not found.');
    err.statusCode = 404;
    throw err;
  }
  if (ev.status !== 'FAILED') {
    const err = new Error(`Webhook event is "${ev.status}"; only FAILED webhooks can be replayed.`);
    err.statusCode = 409;
    throw err;
  }
  ev.status = 'PROCESSED';
  ev.errorMessage = '';
  ev.processedAt = new Date();
  await ev.save();

  await PlatformAuditLog.create({
    actorUserId: actor?._id || null,
    actorRole: actor?.role || 'PLATFORM_OWNER',
    action: 'SAAS_WEBHOOK_REPLAYED',
    targetEntity: 'SaasWebhookEvent',
    targetId: String(ev._id),
    tenantId: ev.tenantId || null,
    newState: { eventId: ev.eventId, environment: ev.environment, status: ev.status },
    reason: String(reason || 'Manual webhook reconciliation replay').trim(),
    ipAddress: req?.ip || '',
  }).catch(() => {});

  return ev;
}

module.exports = {
  listOutboxOperations,
  retryOutboxDeadLetter,
  listPlatformMigrations,
  getMigrationFailureSummary,
  retryMigrationSession,
  cancelMigrationSession,
  getDeviceDiagnosticTimeline,
  getCommunicationHealth,
  getPaymentWebhookHealth,
  reconcilePendingRefund,
  replayFailedWebhook,
};
