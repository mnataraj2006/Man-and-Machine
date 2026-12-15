const os = require('os');
const mongoose = require('mongoose');
const SchedulerHeartbeat = require('../models/SchedulerHeartbeat');

const REGISTERED_SCHEDULERS = [
  {
    schedulerKey: 'smsScheduler',
    displayName: 'SMS & Notification Scheduler',
    expectedIntervalMs: 60 * 1000,
    staleThresholdMs: 3 * 60 * 1000,
  },
  {
    schedulerKey: 'biometricRetryScheduler',
    displayName: 'Biometric Retry Scheduler',
    expectedIntervalMs: 60 * 1000,
    staleThresholdMs: 3 * 60 * 1000,
  },
  {
    schedulerKey: 'membershipExpiryScheduler',
    displayName: 'Membership Expiry Scheduler',
    expectedIntervalMs: 5 * 60 * 1000,
    staleThresholdMs: 15 * 60 * 1000,
  },
  {
    schedulerKey: 'saasRenewalScheduler',
    displayName: 'SaaS Renewal & Lifecycle Scheduler',
    expectedIntervalMs: 60 * 60 * 1000,
    staleThresholdMs: 90 * 60 * 1000,
  },
  {
    schedulerKey: 'outboxWorker',
    displayName: 'Durable Outbox Worker',
    expectedIntervalMs: 30 * 1000,
    staleThresholdMs: 2 * 60 * 1000,
  },
  {
    schedulerKey: 'platformMonitoringScheduler',
    displayName: 'Platform Monitoring & Alert Scheduler',
    expectedIntervalMs: 60 * 1000,
    staleThresholdMs: 3 * 60 * 1000,
  },
];

const SCHEDULER_META_MAP = new Map(REGISTERED_SCHEDULERS.map((s) => [s.schedulerKey, s]));

function getInstanceId() {
  return process.env.HOSTNAME || process.env.RENDER_INSTANCE_ID || `${os.hostname()}:${process.pid}`;
}

function getExecutionMode() {
  return String(process.env.BG_MODE || process.env.QUEUE_MODE || 'legacy').toLowerCase() === 'bullmq'
    ? 'bullmq'
    : 'legacy';
}

async function recordSchedulerHeartbeat(schedulerKey, { durationMs = null, error = null } = {}) {
  if (mongoose.connection.readyState !== 1) return null;
  const meta = SCHEDULER_META_MAP.get(schedulerKey) || {
    schedulerKey,
    displayName: schedulerKey,
    expectedIntervalMs: 60000,
    staleThresholdMs: 180000,
  };
  const now = new Date();
  const update = {
    $set: {
      displayName: meta.displayName,
      mode: getExecutionMode(),
      instanceId: getInstanceId(),
      pid: process.pid,
      expectedIntervalMs: meta.expectedIntervalMs,
      staleThresholdMs: meta.staleThresholdMs,
      lastHeartbeatAt: now,
      lastExecutionAt: now,
      ...(durationMs !== null ? { lastDurationMs: Math.round(durationMs) } : {}),
    },
    $inc: { runCount: 1 },
  };

  if (error) {
    update.$set.lastFailureAt = now;
    update.$set.lastError = String(error?.message || error || 'Execution failed').slice(0, 300);
    update.$inc.failureCount = 1;
  } else {
    update.$set.lastSuccessAt = now;
    update.$set.lastError = '';
  }

  return SchedulerHeartbeat.findOneAndUpdate({ schedulerKey }, update, {
    upsert: true,
    returnDocument: 'after',
  }).catch(() => null);
}

async function trackSchedulerRun(schedulerKey, fn) {
  const startedAt = Date.now();
  try {
    const result = await fn();
    await recordSchedulerHeartbeat(schedulerKey, { durationMs: Date.now() - startedAt });
    return result;
  } catch (err) {
    await recordSchedulerHeartbeat(schedulerKey, { durationMs: Date.now() - startedAt, error: err });
    throw err;
  }
}

function evaluateSchedulerStatus(doc, now = new Date()) {
  if (!doc || !doc.lastHeartbeatAt) {
    return 'OFFLINE';
  }
  const ageMs = now.getTime() - new Date(doc.lastHeartbeatAt).getTime();
  const threshold = Number(doc.staleThresholdMs) || 180000;
  if (ageMs > threshold) {
    return 'STALE';
  }
  if (
    doc.lastFailureAt &&
    (!doc.lastSuccessAt || new Date(doc.lastFailureAt).getTime() > new Date(doc.lastSuccessAt).getTime())
  ) {
    return 'DEGRADED';
  }
  return 'HEALTHY';
}

async function getAllSchedulerHealth() {
  if (mongoose.connection.readyState !== 1) {
    return REGISTERED_SCHEDULERS.map((meta) => ({
      ...meta,
      status: 'UNAVAILABLE',
      reason: 'Database disconnected',
      lastHeartbeatAt: null,
      lastExecutionAt: null,
      lastSuccessAt: null,
      lastFailureAt: null,
      lastError: '',
      nextExpectedAt: null,
    }));
  }

  const docs = await SchedulerHeartbeat.find({}).lean();
  const byKey = new Map(docs.map((d) => [d.schedulerKey, d]));
  const now = new Date();

  return REGISTERED_SCHEDULERS.map((meta) => {
    const doc = byKey.get(meta.schedulerKey) || null;
    const status = evaluateSchedulerStatus(doc, now);
    const nextExpectedAt =
      doc?.lastExecutionAt && meta.expectedIntervalMs
        ? new Date(new Date(doc.lastExecutionAt).getTime() + meta.expectedIntervalMs).toISOString()
        : null;

    return {
      schedulerKey: meta.schedulerKey,
      displayName: meta.displayName,
      mode: doc?.mode || getExecutionMode(),
      instanceId: doc?.instanceId || null,
      expectedIntervalMs: meta.expectedIntervalMs,
      staleThresholdMs: meta.staleThresholdMs,
      status,
      lastHeartbeatAt: doc?.lastHeartbeatAt || null,
      lastExecutionAt: doc?.lastExecutionAt || null,
      lastSuccessAt: doc?.lastSuccessAt || null,
      lastFailureAt: doc?.lastFailureAt || null,
      lastError: doc?.lastError || '',
      lastDurationMs: doc?.lastDurationMs ?? null,
      runCount: doc?.runCount ?? 0,
      failureCount: doc?.failureCount ?? 0,
      nextExpectedAt,
      reason:
        status === 'OFFLINE'
          ? 'No heartbeat recorded yet (worker/scheduler may not be running).'
          : status === 'STALE'
          ? `Last heartbeat exceeded ${Math.round(meta.staleThresholdMs / 1000)}s threshold.`
          : status === 'DEGRADED'
          ? doc?.lastError || 'Most recent execution failed.'
          : '',
    };
  });
}

module.exports = {
  REGISTERED_SCHEDULERS,
  recordSchedulerHeartbeat,
  trackSchedulerRun,
  evaluateSchedulerStatus,
  getAllSchedulerHealth,
};
