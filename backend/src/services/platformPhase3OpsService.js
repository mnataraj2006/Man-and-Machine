const crypto = require('crypto');
const { QUEUE_NAMES, QUEUE_POLICIES } = require('../jobs/queueConfig');
const { getQueue, getQueueHealthMetrics, submitJob } = require('../jobs/queueRegistry');
const { RECURRING_SCHEDULES } = require('../jobs/schedulers/registerSchedulers');
const OutboxEvent = require('../models/OutboxEvent');
const EmailLog = require('../models/EmailLog');
const DunningNotification = require('../models/DunningNotification');
const SaasPayment = require('../models/SaasPayment');
const SaasInvoice = require('../models/SaasInvoice');
const SaasSubscription = require('../models/SaasSubscription');
const { SaasCouponRedemption } = require('../models/SaasCoupon');
const TenantExportJob = require('../models/TenantExportJob');
const InvoiceMaintenancePreview = require('../models/InvoiceMaintenancePreview');
const { recordDurablePlatformAudit } = require('./durablePlatformAuditService');
const { expireOldTenantExports } = require('./tenantExportPipeline');
const { executeDunningRun } = require('./platformPhase2Service');

// Risk classification for BullMQ queues
const QUEUE_RISK_MAP = {
  [QUEUE_NAMES.SMS_SCHEDULER]: { risk: 'ROUTINE', canRoutinePause: true, description: 'Recurring SMS/notification scheduler pass' },
  [QUEUE_NAMES.NOTIFICATIONS]: { risk: 'ROUTINE', canRoutinePause: true, description: 'Async Email/WhatsApp/SMS delivery queue' },
  [QUEUE_NAMES.BIOMETRIC_RETRY]: { risk: 'BIOMETRIC', canRoutinePause: false, description: 'Physical access & biometric retry sync' },
  [QUEUE_NAMES.MEMBERSHIP_EXPIRY]: { risk: 'BUSINESS_CRITICAL', canRoutinePause: false, description: 'Member validity expiry sweep' },
  [QUEUE_NAMES.SAAS_RENEWAL]: { risk: 'FINANCIAL', canRoutinePause: false, description: 'SaaS subscription lifecycle & renewal sweep' },
  [QUEUE_NAMES.OUTBOX_EVENTS]: { risk: 'OUTBOX', canRoutinePause: false, description: 'Durable transactional outbox relay' },
  [QUEUE_NAMES.MAINTENANCE]: { risk: 'ROUTINE', canRoutinePause: true, description: 'Maintenance, cleanup & export tasks' },
  [QUEUE_NAMES.MIGRATION]: { risk: 'ROUTINE', canRoutinePause: true, description: 'Member/payment migration batches' },
};

// ============================================================================
// PO-40 — BULLMQ QUEUE MANAGEMENT & FAILED-JOB RECOVERY
// ============================================================================
async function listQueuesOverview() {
  const health = await getQueueHealthMetrics();
  const registry = Object.values(QUEUE_NAMES).map((name) => {
    const policy = QUEUE_POLICIES[name] || {};
    const riskMeta = QUEUE_RISK_MAP[name] || { risk: 'ROUTINE', canRoutinePause: true, description: '' };
    const runtime = health.queues?.[name] || {};
    return {
      name,
      group: policy.group || 'default',
      risk: riskMeta.risk,
      description: riskMeta.description,
      canRoutinePause: riskMeta.canRoutinePause,
      concurrency: policy.concurrency || 1,
      maxAttempts: policy.attempts || 3,
      ...runtime,
    };
  });
  return {
    queueRedisEnabled: health.enabled,
    mode: health.mode,
    healthy: health.healthy,
    degradedReasons: health.degradedReasons || [],
    runtimeStats: health.runtimeStats || {},
    queues: registry,
  };
}

async function pauseQueue({ queueName, reason = '', actorUser, req = null }) {
  const riskMeta = QUEUE_RISK_MAP[queueName];
  if (!riskMeta) {
    const err = new Error(`Unknown queue: ${queueName}`);
    err.statusCode = 404;
    throw err;
  }
  if (!riskMeta.canRoutinePause) {
    const err = new Error(`Queue "${queueName}" (${riskMeta.risk}) is protected from routine pause.`);
    err.statusCode = 403;
    throw err;
  }
  const q = getQueue(queueName);
  if (!q) {
    const err = new Error(`Queue "${queueName}" is currently unavailable (Redis disabled or disconnected).`);
    err.statusCode = 503;
    throw err;
  }
  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'QUEUE_OPS',
    action: 'QUEUE_PAUSE_INTENT',
    targetEntity: 'BullMQQueue',
    targetId: queueName,
    newState: { intendedAction: 'PAUSE' },
    reason,
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });
  await q.pause();
  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'QUEUE_OPS',
    action: 'QUEUE_PAUSED',
    targetEntity: 'BullMQQueue',
    targetId: queueName,
    newState: { paused: true, note: 'Waiting jobs stopped starting; active jobs continue processing.' },
    reason,
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });
  return { queueName, paused: true, activeJobsBehavior: 'CONTINUE_RUNNING' };
}

async function resumeQueue({ queueName, reason = '', actorUser, req = null }) {
  if (!QUEUE_RISK_MAP[queueName]) {
    const err = new Error(`Unknown queue: ${queueName}`);
    err.statusCode = 404;
    throw err;
  }
  const q = getQueue(queueName);
  if (!q) {
    const err = new Error(`Queue "${queueName}" is currently unavailable (Redis disabled or disconnected).`);
    err.statusCode = 503;
    throw err;
  }
  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'QUEUE_OPS',
    action: 'QUEUE_RESUME_INTENT',
    targetEntity: 'BullMQQueue',
    targetId: queueName,
    newState: { intendedAction: 'RESUME' },
    reason,
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });
  await q.resume();
  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'QUEUE_OPS',
    action: 'QUEUE_RESUMED',
    targetEntity: 'BullMQQueue',
    targetId: queueName,
    newState: { paused: false },
    reason,
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });
  return { queueName, paused: false };
}

async function listFailedJobs({ queueName = null, limit = 50 } = {}) {
  const targetQueues = queueName ? [queueName] : Object.values(QUEUE_NAMES);
  const items = [];
  for (const name of targetQueues) {
    const q = getQueue(name);
    if (!q) continue;
    const failed = await q.getFailed(0, Math.min(limit, 50) - 1).catch(() => []);
    for (const job of failed) {
      const risk = QUEUE_RISK_MAP[name]?.risk || 'ROUTINE';
      items.push({
        queueName: name,
        jobId: String(job.id),
        jobName: job.name,
        risk,
        attemptsMade: job.attemptsMade || 0,
        failedReason: String(job.failedReason || 'Unknown failure').slice(0, 300),
        timestamp: job.timestamp ? new Date(job.timestamp).toISOString() : null,
        finishedOn: job.finishedOn ? new Date(job.finishedOn).toISOString() : null,
        correlationId: job.data?.correlationId || '',
        tenantId: job.data?.tenantId ? String(job.data.tenantId) : null,
        retryEligible: risk !== 'FINANCIAL',
      });
    }
  }
  return { total: items.length, failedJobs: items.slice(0, limit) };
}

const SAFE_RETRYABLE_OPERATIONS = new Set([
  'TENANT_EXPORT',
  'TENANT_EXPORT_EXPIRY',
  'SCHEDULED_SMS_PASS',
  'RENEWAL_REMINDER',
  'RETRY_SWEEP',
  'FINANCIAL_RECONCILIATION_SCAN',
]);

async function retryEligibleFailedJob({ queueName, jobId, reason = '', actorUser, req = null }) {
  const riskMeta = QUEUE_RISK_MAP[queueName];
  if (!riskMeta) {
    const err = new Error(`Unknown queue: ${queueName}`);
    err.statusCode = 404;
    throw err;
  }
  if (riskMeta.risk === 'FINANCIAL') {
    const err = new Error(`Financial queue "${queueName}" cannot be blindly retried; use reconciliation instead.`);
    err.statusCode = 403;
    throw err;
  }
  const q = getQueue(queueName);
  if (!q) {
    const err = new Error(`Queue "${queueName}" is unavailable.`);
    err.statusCode = 503;
    throw err;
  }
  const job = await q.getJob(jobId);
  if (!job) {
    const err = new Error(`Job ${jobId} not found in queue ${queueName}.`);
    err.statusCode = 404;
    throw err;
  }
  const op = String(job.data?.operation || job.name || '').toUpperCase();
  if (!SAFE_RETRYABLE_OPERATIONS.has(op)) {
    const err = new Error(`Operation "${op || 'UNKNOWN'}" is not allowlisted for routine blind retry.`);
    err.statusCode = 403;
    throw err;
  }
  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'QUEUE_OPS',
    action: 'FAILED_JOB_RETRY_INTENT',
    targetEntity: 'BullMQJob',
    targetId: `${queueName}:${jobId}`,
    newState: { operation: op },
    reason,
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });
  await job.retry();
  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'QUEUE_OPS',
    action: 'FAILED_JOB_RETRIED',
    targetEntity: 'BullMQJob',
    targetId: `${queueName}:${jobId}`,
    newState: { operation: op, retried: true },
    reason,
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });
  return { queueName, jobId, operation: op, retried: true };
}

// ============================================================================
// PO-41 — SCHEDULED TASK REGISTRY & SAFE MANUAL EXECUTION
// ============================================================================
const EXTRA_SCHEDULED_TASKS = [
  {
    taskId: 'tenant-export-expiry',
    name: 'Tenant Export Expiry Cleanup',
    description: 'Marks expired encrypted tenant export archives as EXPIRED.',
    schedule: 'Hourly',
    everyMs: 60 * 60 * 1000,
    timezone: 'UTC',
    manualSupported: true,
    dryRunSupported: false,
  },
  {
    taskId: 'dunning-follow-up',
    name: 'SaaS Failed-Payment Follow-Up (Dunning)',
    description: 'Evaluates PAST_DUE/GRACE_PERIOD live subscriptions and dispatches eligible reminders.',
    schedule: 'Daily',
    everyMs: 24 * 60 * 60 * 1000,
    timezone: 'UTC',
    manualSupported: true,
    dryRunSupported: true,
  },
  {
    taskId: 'financial-reconciliation-scan',
    name: 'Financial Reconciliation Scan',
    description: 'Read-only scan for payment, invoice, coupon, and subscription discrepancies.',
    schedule: 'Daily',
    everyMs: 24 * 60 * 60 * 1000,
    timezone: 'UTC',
    manualSupported: true,
    dryRunSupported: true,
  },
];

function listScheduledTasks() {
  const fromBull = RECURRING_SCHEDULES.map((s) => ({
    taskId: s.schedulerId,
    name: s.jobName,
    description: `BullMQ recurring schedule on queue ${s.queueName}`,
    queueName: s.queueName,
    schedule: `Every ${Math.round(s.everyMs / 1000)}s`,
    everyMs: s.everyMs,
    timezone: 'UTC',
    enabled: true,
    manualSupported: false,
    dryRunSupported: false,
  }));
  const extras = EXTRA_SCHEDULED_TASKS.map((t) => ({ ...t, enabled: true }));
  return { tasks: [...fromBull, ...extras] };
}

async function runAllowlistedScheduledTask({ taskId, dryRun = false, actorUser, req = null }) {
  let result;
  if (taskId === 'tenant-export-expiry') {
    result = await expireOldTenantExports();
  } else if (taskId === 'dunning-follow-up') {
    result = await executeDunningRun({ dryRun: Boolean(dryRun), actorUser, req });
  } else if (taskId === 'financial-reconciliation-scan') {
    result = await runFinancialReconciliation();
  } else {
    const err = new Error(`Scheduled task "${taskId}" does not support manual execution.`);
    err.statusCode = 400;
    throw err;
  }

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'SCHEDULED_TASKS',
    action: 'SCHEDULED_TASK_EXECUTED',
    targetEntity: 'ScheduledTask',
    targetId: taskId,
    newState: { dryRun: Boolean(dryRun) },
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });
  return { taskId, dryRun: Boolean(dryRun), result };
}

// ============================================================================
// DURABLE OUTBOX VISIBILITY
// ============================================================================
async function getOutboxOverview() {
  const [countsAgg, oldestPending, deadLetters] = await Promise.all([
    OutboxEvent.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    OutboxEvent.findOne({ status: 'PENDING' }).sort({ createdAt: 1 }).select('createdAt eventType').lean(),
    OutboxEvent.find({ status: 'DEAD_LETTER' })
      .sort({ updatedAt: -1 })
      .limit(25)
      .select('eventType entityType tenantId attemptCount lastError updatedAt')
      .lean(),
  ]);
  const counts = { PENDING: 0, PROCESSING: 0, COMPLETED: 0, DEAD_LETTER: 0 };
  for (const row of countsAgg) {
    if (counts[row._id] !== undefined) counts[row._id] = row.count;
  }
  return {
    counts,
    oldestPendingAt: oldestPending?.createdAt || null,
    oldestPendingAgeMs: oldestPending?.createdAt ? Math.max(0, Date.now() - new Date(oldestPending.createdAt).getTime()) : 0,
    deadLetters,
  };
}

// ============================================================================
// PO-33 — COMMUNICATION OPERATIONS VISIBILITY
// ============================================================================
async function getCommunicationOverview() {
  const [dunningAgg, emailAgg, recentFailedDunning] = await Promise.all([
    DunningNotification.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    EmailLog.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]).catch(() => []),
    DunningNotification.find({ status: { $in: ['FAILED', 'PROVIDER_NOT_CONFIGURED'] } })
      .populate('tenantId', 'name slug')
      .sort({ createdAt: -1 })
      .limit(25)
      .lean(),
  ]);
  const toMap = (rows) => Object.fromEntries((rows || []).map((r) => [r._id || 'UNKNOWN', r.count]));
  return {
    dunning: toMap(dunningAgg),
    email: toMap(emailAgg),
    recentIssues: recentFailedDunning,
  };
}

// ============================================================================
// ASYNC TENANT EXPORT ENQUEUE (PHASE 2 DEFERRED -> PHASE 3)
// ============================================================================
async function enqueueTenantExportBackground(exportId, { forceNewJobId = false } = {}) {
  try {
    const jobId = forceNewJobId
      ? `tenant-export-${exportId}-${Date.now()}`
      : `tenant-export-${exportId}`;
    const job = await submitJob(
      QUEUE_NAMES.MAINTENANCE,
      'TENANT_EXPORT',
      { operation: 'TENANT_EXPORT', exportId },
      { jobId }
    );
    await TenantExportJob.updateOne(
      { exportId, status: { $in: ['PENDING', 'FAILED'] } },
      { $set: { status: 'QUEUED', bullJobId: String(job.id) } }
    );
    return { queued: true, jobId: String(job.id) };
  } catch (err) {
    return { queued: false, reason: err.message };
  }
}

// ============================================================================
// PO-45 — READ-ONLY FINANCIAL RECONCILIATION (NEVER MUTATES RECORDS)
// ============================================================================
async function runFinancialReconciliation({ environment = null } = {}) {
  const envFilter = environment && ['LIVE', 'SANDBOX'].includes(environment.toUpperCase())
    ? { environment: environment.toUpperCase() }
    : {};

  const [payments, invoices, redemptions] = await Promise.all([
    SaasPayment.find(envFilter).select('tenantId subscriptionId orderId paymentId amount environment status createdAt').lean(),
    SaasInvoice.find(envFilter).select('tenantId subscriptionId invoiceNumber subtotal discountAmount taxAmount totalAmount environment status createdAt').lean(),
    SaasCouponRedemption.find({ status: 'REDEEMED' }).select('tenantId couponCode invoiceId originalAmount discountAmount finalAmount').lean(),
  ]);

  const findings = [];
  const paymentById = new Map();
  const seenPaymentIds = new Set();

  for (const p of payments) {
    if (p.paymentId) {
      if (seenPaymentIds.has(p.paymentId)) {
        findings.push({
          type: 'DUPLICATE_PAYMENT_ID',
          severity: 'HIGH',
          environment: p.environment || 'UNKNOWN',
          tenantId: p.tenantId ? String(p.tenantId) : null,
          reference: p.paymentId,
          expected: 'Unique paymentId',
          actual: 'Duplicate SaasPayment record',
          suggestedResolution: 'Verify gateway record and mark duplicate carefully.',
        });
      }
      seenPaymentIds.add(p.paymentId);
      paymentById.set(p.paymentId, p);
    }
  }

  for (const inv of invoices) {
    const expectedTotal = Math.max(0, Number(inv.subtotal || 0) - Number(inv.discountAmount || 0) + Number(inv.taxAmount || 0));
    if (Math.abs(expectedTotal - Number(inv.totalAmount || 0)) > 1) {
      findings.push({
        type: 'INVOICE_TOTAL_MISMATCH',
        severity: 'MEDIUM',
        environment: inv.environment || 'UNKNOWN',
        tenantId: inv.tenantId ? String(inv.tenantId) : null,
        reference: inv.invoiceNumber,
        expected: expectedTotal,
        actual: Number(inv.totalAmount || 0),
        suggestedResolution: 'Review invoice subtotal, discount, and tax snapshot.',
      });
    }
  }

  const invoiceIds = new Set(invoices.map((i) => String(i._id)));
  for (const red of redemptions) {
    if (red.invoiceId && !invoiceIds.has(String(red.invoiceId))) {
      // Check across ALL environments to avoid false missing-invoice flags during filtered scans
      const existsElsewhere = envFilter.environment
        ? await SaasInvoice.exists({ _id: red.invoiceId })
        : false;
      if (!existsElsewhere) {
        findings.push({
          type: 'COUPON_MISSING_INVOICE',
          severity: 'LOW',
          environment: envFilter.environment || 'ALL',
          tenantId: red.tenantId ? String(red.tenantId) : null,
          reference: red.couponCode,
          expected: `Invoice ${String(red.invoiceId)} exists`,
          actual: 'Referenced invoice not found',
          suggestedResolution: 'Verify invoice archive or linked registration record.',
        });
      }
    }
  }

  return {
    readOnly: true,
    checkedAt: new Date().toISOString(),
    environmentFilter: envFilter.environment || 'ALL',
    inspected: {
      payments: payments.length,
      invoices: invoices.length,
      redeemedCoupons: redemptions.length,
    },
    discrepancyCount: findings.length,
    findings,
  };
}

// ============================================================================
// PO-21 — REFUND RECONCILIATION (READ-ONLY SAFETY CHECK)
// ============================================================================
async function getRefundReconciliation() {
  const refunds = await SaasPayment.find({
    status: { $in: ['REFUNDED', 'PARTIALLY_REFUNDED', 'REFUND_PENDING'] },
  })
    .populate('tenantId', 'name slug')
    .sort({ updatedAt: -1 })
    .limit(100)
    .lean();

  return {
    readOnly: true,
    checkedAt: new Date().toISOString(),
    total: refunds.length,
    items: refunds.map((r) => ({
      paymentId: r.paymentId || '',
      orderId: r.orderId || '',
      tenantName: r.tenantId?.name || 'Gym',
      amount: r.amount,
      status: r.status,
      environment: r.environment || 'UNKNOWN',
      updatedAt: r.updatedAt,
    })),
  };
}

// ============================================================================
// PO-44 — DRY-RUN INVOICE MAINTENANCE PREVIEW & GUARDED EXECUTION
// ============================================================================
async function previewInvoiceMaintenance({ environment = 'ALL', actorUser = null } = {}) {
  const envUpper = ['LIVE', 'SANDBOX'].includes(String(environment || '').toUpperCase())
    ? String(environment).toUpperCase()
    : 'ALL';
  const filter = envUpper === 'ALL' ? {} : { environment: envUpper };
  const invoices = await SaasInvoice.find(filter)
    .select('invoiceNumber environment subtotal discountAmount taxAmount totalAmount status')
    .lean();
  const candidates = [];
  for (const inv of invoices) {
    const expected = Math.max(0, Number(inv.subtotal || 0) - Number(inv.discountAmount || 0) + Number(inv.taxAmount || 0));
    if (Math.abs(expected - Number(inv.totalAmount || 0)) > 1) {
      candidates.push({
        invoiceId: String(inv._id),
        invoiceNumber: inv.invoiceNumber,
        environment: inv.environment || 'UNKNOWN',
        currentTotal: Number(inv.totalAmount || 0),
        expectedTotal: expected,
        action: 'MANUAL_FINANCE_REVIEW_REQUIRED',
      });
    }
  }
  const previewHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(candidates))
    .digest('hex');
  const doc = await InvoiceMaintenancePreview.create({
    previewId: `invprev_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    previewHash,
    createdBy: actorUser?._id || null,
    environment: envUpper,
    inspectedCount: invoices.length,
    affectedCount: candidates.length,
    unchangedCount: invoices.length - candidates.length,
    candidates,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });
  return {
    previewId: doc.previewId,
    previewHash: doc.previewHash,
    environment: doc.environment,
    inspectedCount: doc.inspectedCount,
    affectedCount: doc.affectedCount,
    unchangedCount: doc.unchangedCount,
    candidates: doc.candidates,
    expiresAt: doc.expiresAt.toISOString(),
  };
}

async function executeInvoiceMaintenance({ previewId, previewHash, reason = '', actorUser, req = null }) {
  if (!String(reason || '').trim()) {
    const err = new Error('Operator reason is required for invoice maintenance.');
    err.statusCode = 400;
    throw err;
  }
  // Atomically consume durable preview — operator-bound to prevent cross-operator replay
  const consumed = await InvoiceMaintenancePreview.findOneAndUpdate(
    {
      previewId,
      previewHash,
      createdBy: actorUser._id,
      consumedAt: null,
      expiresAt: { $gt: new Date() },
    },
    { $set: { consumedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!consumed) {
    const err = new Error('Invoice maintenance preview is missing, expired, already used, not owned by this operator, or stale. Generate a fresh dry-run preview.');
    err.statusCode = 409;
    throw err;
  }

  // Revalidate live invoice data against the preview hash before acknowledging
  const liveFilter = consumed.environment === 'ALL' ? {} : { environment: consumed.environment };
  const liveInvoices = await SaasInvoice.find(liveFilter)
    .select('invoiceNumber environment subtotal discountAmount taxAmount totalAmount status')
    .lean();
  const liveCandidates = [];
  for (const inv of liveInvoices) {
    const expected = Math.max(0, Number(inv.subtotal || 0) - Number(inv.discountAmount || 0) + Number(inv.taxAmount || 0));
    if (Math.abs(expected - Number(inv.totalAmount || 0)) > 1) {
      liveCandidates.push({
        invoiceId: String(inv._id),
        invoiceNumber: inv.invoiceNumber,
        environment: inv.environment || 'UNKNOWN',
        currentTotal: Number(inv.totalAmount || 0),
        expectedTotal: expected,
        action: 'MANUAL_FINANCE_REVIEW_REQUIRED',
      });
    }
  }
  const liveHash = crypto.createHash('sha256').update(JSON.stringify(liveCandidates)).digest('hex');
  if (liveHash !== consumed.previewHash) {
    const err = new Error('Underlying invoice data changed since preview generation. Generate a fresh dry-run preview.');
    err.statusCode = 409;
    throw err;
  }

  await recordDurablePlatformAudit({
    actorUserId: actorUser._id,
    actorName: actorUser.name,
    actorRole: actorUser.role,
    module: 'INVOICE_MAINTENANCE',
    action: 'INVOICE_MAINTENANCE_ACKNOWLEDGED',
    targetEntity: 'SaasInvoice',
    targetId: previewId,
    newState: { inspectedCount: consumed.inspectedCount, affectedCount: consumed.affectedCount, environment: consumed.environment },
    reason,
    severity: 'CRITICAL',
    stepUpVerified: Boolean(req?.stepUpVerified),
    req,
  });

  return {
    executed: true,
    previewId,
    note: 'Historical financial amounts were preserved unchanged; affected invoices flagged for finance review.',
    affectedCount: consumed.affectedCount,
  };
}

module.exports = {
  listQueuesOverview,
  pauseQueue,
  resumeQueue,
  listFailedJobs,
  retryEligibleFailedJob,
  listScheduledTasks,
  runAllowlistedScheduledTask,
  getOutboxOverview,
  getCommunicationOverview,
  enqueueTenantExportBackground,
  runFinancialReconciliation,
  getRefundReconciliation,
  previewInvoiceMaintenance,
  executeInvoiceMaintenance,
};
