const os = require('os');
const crypto = require('crypto');
const mongoose = require('mongoose');
const SchedulerLock = require('../models/SchedulerLock');
const OutboxEvent = require('../models/OutboxEvent');
const monitoringService = require('./monitoringService');
const incidentAlertService = require('./incidentAlertService');
const schedulerHeartbeatService = require('./schedulerHeartbeatService');
const backupService = require('./backupService');
const redisManager = require('../config/redis');
const { getQueueHealthMetrics } = require('../jobs/queueRegistry');

const INSTANCE_ID = `${os.hostname()}-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
const LOCK_KEY = 'PLATFORM_MONITORING_SWEEP';
const INTERVAL_MS = Math.max(15000, Number(process.env.PLATFORM_MONITORING_INTERVAL_MS) || 60000);

let monitorTimer = null;
let isRunningCycle = false;

async function runMonitoringCycle() {
  if (isRunningCycle) return { skipped: true, reason: 'IN_PROCESS_LOCK' };
  if (mongoose.connection.readyState !== 1) return { skipped: true, reason: 'DB_NOT_CONNECTED' };

  isRunningCycle = true;
  let lockAcquired = false;
  const cycleStart = Date.now();
  try {
    const lock = await SchedulerLock.acquireLock(LOCK_KEY, INSTANCE_ID, 55000);
    if (!lock) {
      return { skipped: true, reason: 'DISTRIBUTED_LOCK_HELD' };
    }
    lockAcquired = true;

    let dbPingMs = null;
    let dbError = null;
    try {
      const t0 = process.hrtime.bigint();
      await mongoose.connection.db.admin().ping();
      dbPingMs = Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 100) / 100;
    } catch (e) {
      dbError = e?.message || 'MongoDB ping failed';
    }

    const [outboxPending, outboxDeadLetter, redisHealth, queueHealth, backupSummary] = await Promise.all([
      OutboxEvent.countDocuments({ status: { $in: ['PENDING', 'PROCESSING'] } }).catch(() => 0),
      OutboxEvent.countDocuments({ status: 'DEAD_LETTER' }).catch(() => 0),
      redisManager.getHealthSummary().catch(() => ({ status: 'UNAVAILABLE', enabled: false })),
      getQueueHealthMetrics().catch(() => ({ totals: { waiting: 0, failed: 0 } })),
      backupService.getBackupStatusSummary().catch(() => null),
    ]);

    const bucket = await monitoringService.flushMetricBucket({
      dbPingMs,
      redisPingMs: redisHealth?.lastLatencyMs ?? null,
      queueWaiting: queueHealth?.totals?.waiting || 0,
      queueFailed: queueHealth?.totals?.failed || 0,
      outboxPending,
      outboxDeadLetter,
    });

    const alerts = await incidentAlertService.evaluateOperationalAlerts({
      database: { status: dbError ? 'UNHEALTHY' : 'HEALTHY', error: dbError },
      outbox: { pending: outboxPending, deadLetter: outboxDeadLetter },
      backups: backupSummary,
    });

    await schedulerHeartbeatService.recordSchedulerHeartbeat('platformMonitoringScheduler', {
      durationMs: Date.now() - cycleStart,
    }).catch(() => {});

    return { skipped: false, bucketId: bucket?._id || null, alertsEvaluated: alerts.length };
  } catch (err) {
    await schedulerHeartbeatService.recordSchedulerHeartbeat('platformMonitoringScheduler', {
      durationMs: Date.now() - cycleStart,
      error: err,
    }).catch(() => {});
    return { skipped: false, error: err?.message };
  } finally {
    if (lockAcquired) {
      await SchedulerLock.releaseLock(LOCK_KEY, INSTANCE_ID).catch(() => {});
    }
    isRunningCycle = false;
  }
}

function startPlatformMonitoringScheduler() {
  if (monitorTimer || process.env.NODE_ENV === 'test') return;
  monitorTimer = setInterval(() => {
    runMonitoringCycle().catch(() => {});
  }, INTERVAL_MS);
  if (typeof monitorTimer.unref === 'function') monitorTimer.unref();
}

function stopPlatformMonitoringScheduler() {
  if (monitorTimer) {
    clearInterval(monitorTimer);
    monitorTimer = null;
  }
}

module.exports = {
  runMonitoringCycle,
  startPlatformMonitoringScheduler,
  stopPlatformMonitoringScheduler,
};
