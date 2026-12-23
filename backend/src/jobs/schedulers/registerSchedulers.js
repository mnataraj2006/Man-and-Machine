const { QUEUE_NAMES, getQueue } = require('../queueRegistry');
const { getQueueConfig } = require('../queueRedis');

const RECURRING_SCHEDULES = [
  {
    schedulerId: 'sched-sms-pass',
    queueName: QUEUE_NAMES.SMS_SCHEDULER,
    jobName: 'run-scheduled-sms-pass',
    everyMs: 60 * 1000,
    data: { schemaVersion: 1, operation: 'SCHEDULED_SMS_PASS' },
  },
  {
    schedulerId: 'sched-biometric-retry',
    queueName: QUEUE_NAMES.BIOMETRIC_RETRY,
    jobName: 'run-biometric-retry-sweep',
    everyMs: 60 * 1000,
    data: { schemaVersion: 1, operation: 'RETRY_SWEEP', limit: 10 },
  },
  {
    schedulerId: 'sched-membership-expiry',
    queueName: QUEUE_NAMES.MEMBERSHIP_EXPIRY,
    jobName: 'run-membership-expiry-sweep',
    everyMs: 5 * 60 * 1000,
    data: { schemaVersion: 1, operation: 'MEMBERSHIP_EXPIRY_SWEEP' },
  },
  {
    schedulerId: 'sched-saas-renewal',
    queueName: QUEUE_NAMES.SAAS_RENEWAL,
    jobName: 'run-saas-lifecycle-sweep',
    everyMs: 60 * 60 * 1000,
    data: { schemaVersion: 1, operation: 'SAAS_LIFECYCLE_SWEEP' },
  },
  {
    schedulerId: 'sched-outbox-relay',
    queueName: QUEUE_NAMES.OUTBOX_EVENTS,
    jobName: 'relay-pending-outbox-events',
    everyMs: 30 * 1000,
    data: { schemaVersion: 1, operation: 'RELAY_PENDING_OUTBOX', limit: 20 },
  },
  {
    schedulerId: 'sched-tenant-export-expiry',
    queueName: QUEUE_NAMES.MAINTENANCE,
    jobName: 'run-tenant-export-expiry',
    everyMs: 60 * 60 * 1000,
    data: { schemaVersion: 1, operation: 'TENANT_EXPORT_EXPIRY' },
  },
  {
    schedulerId: 'sched-tenant-export-recovery',
    queueName: QUEUE_NAMES.MAINTENANCE,
    jobName: 'run-tenant-export-recovery',
    everyMs: 10 * 60 * 1000,
    data: { schemaVersion: 1, operation: 'TENANT_EXPORT_RECOVERY' },
  },
  {
    schedulerId: 'sched-dunning-follow-up',
    queueName: QUEUE_NAMES.MAINTENANCE,
    jobName: 'run-dunning-follow-up',
    everyMs: 24 * 60 * 60 * 1000,
    data: { schemaVersion: 1, operation: 'DUNNING_FOLLOW_UP', dryRun: false },
  },
  {
    schedulerId: 'sched-financial-recon-scan',
    queueName: QUEUE_NAMES.MAINTENANCE,
    jobName: 'run-financial-recon-scan',
    everyMs: 24 * 60 * 60 * 1000,
    data: { schemaVersion: 1, operation: 'FINANCIAL_RECONCILIATION_SCAN' },
  },
];

async function registerDistributedSchedulers() {
  const cfg = getQueueConfig();
  if (cfg.mode !== 'bullmq' || !cfg.queueRedisEnabled || !cfg.schedulersEnabled) {
    return {
      ok: cfg.mode !== 'bullmq',
      registered: [],
      missingQueues: [],
      failedSchedulers: [],
      skipped: true,
      reason: `mode=${cfg.mode}, schedulersEnabled=${cfg.schedulersEnabled}`,
    };
  }

  const registered = [];
  const missingQueues = [];
  const failedSchedulers = [];

  for (const sched of RECURRING_SCHEDULES) {
    const queue = getQueue(sched.queueName);
    if (!queue) {
      missingQueues.push({ schedulerId: sched.schedulerId, queueName: sched.queueName });
      continue;
    }
    try {
      await queue.upsertJobScheduler(
        sched.schedulerId,
        { every: sched.everyMs },
        {
          name: sched.jobName,
          data: sched.data,
        }
      );
      registered.push({
        schedulerId: sched.schedulerId,
        queueName: sched.queueName,
        everyMs: sched.everyMs,
      });
    } catch (err) {
      failedSchedulers.push({
        schedulerId: sched.schedulerId,
        queueName: sched.queueName,
        error: err?.message || 'Unknown scheduler registration error',
      });
    }
  }

  const ok = missingQueues.length === 0 && failedSchedulers.length === 0;
  if (!ok) {
    console.error('[bullmq-scheduler] Incomplete scheduler registration:', {
      missingQueues,
      failedSchedulers,
    });
  }

  return { ok, registered, missingQueues, failedSchedulers, skipped: false };
}

module.exports = {
  RECURRING_SCHEDULES,
  registerDistributedSchedulers,
};
