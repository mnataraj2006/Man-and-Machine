const crypto = require('crypto');
const { Queue, Worker, QueueEvents, UnrecoverableError } = require('bullmq');
const {
  getQueueConfig,
  getProducerConnection,
  getWorkerConnection,
  closeQueueConnections,
} = require('./queueRedis');
const { QUEUE_NAMES, QUEUE_POLICIES, validateJobPayload, classifyJobError } = require('./queueConfig');

const queues = new Map();
const workers = new Map();
const queueEventsMap = new Map();
const processors = new Map();

const runtimeStats = {
  submitted: 0,
  completed: 0,
  failed: 0,
  unrecoverable: 0,
  stalled: 0,
  workerRestarts: 0,
  totalDurationMs: 0,
};

function getQueue(queueName) {
  if (!Object.values(QUEUE_NAMES).includes(queueName)) {
    throw new Error(`Unknown queue name: ${queueName}`);
  }
  if (queues.has(queueName)) return queues.get(queueName);
  const conn = getProducerConnection();
  if (!conn) return null;
  const cfg = getQueueConfig();
  const policy = QUEUE_POLICIES[queueName];
  const q = new Queue(queueName, {
    connection: conn,
    prefix: cfg.prefix,
    defaultJobOptions: {
      attempts: policy.attempts,
      backoff: policy.backoff,
      removeOnComplete: policy.removeOnComplete,
      removeOnFail: policy.removeOnFail,
    },
  });
  queues.set(queueName, q);
  return q;
}

function registerProcessor(queueName, handler) {
  processors.set(queueName, handler);
}

async function submitJob(queueName, jobName, payload = {}, opts = {}) {
  const queue = getQueue(queueName);
  if (!queue) {
    const err = new Error(`Queue "${queueName}" is unavailable (Queue Redis disabled or disconnected).`);
    err.code = 'QUEUE_UNAVAILABLE';
    throw err;
  }
  const safePayload = validateJobPayload(jobName, {
    correlationId: payload.correlationId || crypto.randomBytes(6).toString('hex'),
    ...payload,
  });
  const job = await queue.add(jobName, safePayload, opts);
  runtimeStats.submitted += 1;
  return job;
}

function startWorkers({ groups = null } = {}) {
  const cfg = getQueueConfig();
  if (!cfg.queueRedisEnabled || !cfg.workersEnabled) return [];
  const conn = getWorkerConnection();
  if (!conn) return [];

  const started = [];
  for (const [queueName, handler] of processors.entries()) {
    const policy = QUEUE_POLICIES[queueName];
    if (Array.isArray(groups) && !groups.includes(policy.group)) continue;
    if (workers.has(queueName)) continue;

    const worker = new Worker(
      queueName,
      async (job) => {
        const startedAt = Date.now();
        try {
          const result = await handler(job);
          runtimeStats.completed += 1;
          runtimeStats.totalDurationMs += Date.now() - startedAt;
          return result;
        } catch (err) {
          const cls = classifyJobError(err);
          if (!cls.retryable) {
            runtimeStats.unrecoverable += 1;
            throw new UnrecoverableError(err.message || 'Unrecoverable job failure');
          }
          throw err;
        }
      },
      {
        connection: conn,
        prefix: cfg.prefix,
        concurrency: policy.concurrency,
        lockDuration: policy.lockDuration,
        ...(policy.limiter ? { limiter: policy.limiter } : {}),
      }
    );

    worker.on('failed', () => {
      runtimeStats.failed += 1;
    });
    worker.on('stalled', () => {
      runtimeStats.stalled += 1;
    });
    worker.on('error', (err) => {
      console.error(`[BullMQ Worker:${queueName}] error:`, err?.message || err);
    });

    workers.set(queueName, worker);
    started.push(queueName);

    if (!queueEventsMap.has(queueName)) {
      const qe = new QueueEvents(queueName, { connection: conn, prefix: cfg.prefix });
      qe.on('error', () => {});
      queueEventsMap.set(queueName, qe);
    }
  }
  return started;
}

async function getQueueHealthMetrics() {
  const cfg = getQueueConfig();
  const perQueue = {};
  if (!cfg.queueRedisEnabled) {
    return {
      enabled: false,
      healthy: cfg.mode !== 'bullmq',
      mode: cfg.mode,
      degradedReasons: cfg.mode === 'bullmq' ? ['QUEUE_REDIS_DISABLED'] : [],
      queues: perQueue,
      runtimeStats,
    };
  }

  const degradedReasons = [];
  let totalDistributedWorkers = 0;

  for (const name of Object.values(QUEUE_NAMES)) {
    const q = getQueue(name);
    if (!q) {
      perQueue[name] = { error: 'Queue client unavailable', workerActive: false, distributedWorkerCount: 0, healthy: false };
      degradedReasons.push(`queue_unavailable:${name}`);
      continue;
    }
    try {
      const [counts, waitingJobs, rawDistributedWorkers] = await Promise.all([
        q.getJobCounts('waiting', 'active', 'delayed', 'completed', 'failed', 'paused'),
        q.getWaiting(0, 0),
        typeof q.getWorkers === 'function' ? q.getWorkers().catch(() => []) : Promise.resolve([]),
      ]);
      const oldest = waitingJobs[0];
      const oldestAgeMs = oldest?.timestamp ? Math.max(0, Date.now() - oldest.timestamp) : 0;
      const distributedWorkers = Array.isArray(rawDistributedWorkers) ? rawDistributedWorkers : [];
      const distributedWorkerCount = distributedWorkers.length;
      const localWorkerActive = workers.has(name);
      // Avoid double-counting local worker when BullMQ's getWorkers() already lists it
      const localWorkerId = localWorkerActive ? workers.get(name)?.id : null;
      const uniqueWorkerIds = new Set(
        distributedWorkers.map((w) => String(w?.id || w?.name || '')).filter(Boolean)
      );
      if (localWorkerActive && localWorkerId) {
        uniqueWorkerIds.add(String(localWorkerId));
      }
      const uniqueWorkerCount =
        uniqueWorkerIds.size > 0
          ? uniqueWorkerIds.size
          : distributedWorkerCount > 0
            ? distributedWorkerCount
            : localWorkerActive
              ? 1
              : 0;
      const remoteWorkerCount = localWorkerActive
        ? Math.max(0, uniqueWorkerCount - 1)
        : uniqueWorkerCount;
      totalDistributedWorkers += uniqueWorkerCount;
      perQueue[name] = {
        ...counts,
        oldestPendingAgeMs: oldestAgeMs,
        workerActive: uniqueWorkerCount > 0,
        localWorkerActive,
        remoteWorkerCount,
        distributedWorkerCount: uniqueWorkerCount,
        uniqueWorkerCount,
        healthy: true,
      };
    } catch (err) {
      perQueue[name] = {
        error: err?.message || 'Unavailable',
        workerActive: workers.has(name),
        distributedWorkerCount: 0,
        healthy: false,
      };
      degradedReasons.push(`queue_error:${name}`);
    }
  }

  if (cfg.mode === 'bullmq' && totalDistributedWorkers === 0) {
    degradedReasons.push('NO_ACTIVE_DISTRIBUTED_WORKERS');
  }

  try {
    const { getQueueRedisHealth } = require('./queueRedis');
    const qRedis = await getQueueRedisHealth();
    if (qRedis?.evictionSafe === false) {
      degradedReasons.push(`UNSAFE_EVICTION_POLICY:${qRedis.evictionPolicy || 'unknown'}`);
    }
  } catch {
    // non-fatal
  }

  return {
    enabled: true,
    healthy: degradedReasons.length === 0,
    degradedReasons,
    mode: cfg.mode,
    processRole: cfg.processRole,
    prefix: cfg.prefix,
    totalDistributedWorkers,
    queues: perQueue,
    runtimeStats: {
      ...runtimeStats,
      avgDurationMs:
        runtimeStats.completed > 0 ? Number((runtimeStats.totalDurationMs / runtimeStats.completed).toFixed(2)) : 0,
    },
  };
}

// Only truly idempotent DB-guarded queues are eligible for blind bulk manual retry.
// NOTIFICATIONS is intentionally excluded from bulk retry because external SMS/WhatsApp/Email
// delivery can duplicate if a worker crashes between provider API acceptance and job completion.
// MIGRATION is intentionally excluded to prevent duplicate entity creation.
const IDEMPOTENT_RETRY_QUEUES = new Set([
  QUEUE_NAMES.BIOMETRIC_RETRY,
  QUEUE_NAMES.OUTBOX_EVENTS,
]);

// Fail fast at module load if any queue constant is undefined or unknown
const VALID_QUEUE_NAME_SET = new Set(Object.values(QUEUE_NAMES));
for (const qName of IDEMPOTENT_RETRY_QUEUES) {
  if (!qName || !VALID_QUEUE_NAME_SET.has(qName)) {
    throw new Error(`[queueRegistry] Invalid or undefined queue name in IDEMPOTENT_RETRY_QUEUES: ${String(qName)}`);
  }
}

async function getHealthSummary() {
  const cfg = getQueueConfig();
  if (!cfg.queueRedisEnabled || cfg.mode !== 'bullmq') {
    return {
      enabled: cfg.queueRedisEnabled,
      mode: cfg.mode,
      processRole: cfg.processRole,
      healthy: cfg.mode !== 'bullmq',
      status: cfg.mode === 'bullmq' ? 'UNAVAILABLE' : 'DISABLED',
      uniqueActiveWorkers: 0,
    };
  }
  const metrics = await getQueueHealthMetrics();
  return {
    enabled: metrics.enabled,
    mode: metrics.mode,
    processRole: metrics.processRole,
    healthy: metrics.healthy,
    status: metrics.healthy ? 'HEALTHY' : 'DEGRADED',
    uniqueActiveWorkers: metrics.totalDistributedWorkers || 0,
    degradedReasons: metrics.degradedReasons || [],
  };
}

async function listFailedJobs(queueName, limit = 25) {
  const q = getQueue(queueName);
  if (!q) return [];
  const failed = await q.getFailed(0, Math.max(0, limit - 1));
  return failed.map((j) => ({
    id: j.id,
    name: j.name,
    queue: queueName,
    category: QUEUE_POLICIES[queueName]?.group || 'GENERAL',
    tenantId: j.data?.tenantId || null,
    correlationId: j.data?.correlationId || null,
    attemptsMade: j.attemptsMade,
    retryEligible: IDEMPOTENT_RETRY_QUEUES.has(queueName) && (j.attemptsMade || 0) < 10,
    failedReason: String(j.failedReason || '').slice(0, 300),
    timestamp: j.timestamp ? new Date(j.timestamp).toISOString() : null,
    finishedOn: j.finishedOn ? new Date(j.finishedOn).toISOString() : null,
  }));
}

async function retryFailedJob(queueName, jobId) {
  const q = getQueue(queueName);
  if (!q) throw new Error('Queue unavailable');
  const job = await q.getJob(jobId);
  if (!job) throw new Error('Failed job not found');
  const state = await job.getState();
  if (state !== 'failed') {
    const err = new Error(`Job ${jobId} is in "${state}" state and cannot be retried.`);
    err.statusCode = 409;
    throw err;
  }
  if ((job.attemptsMade || 0) >= 10) {
    const err = new Error('Job exceeded maximum manual retry safety cap (10 attempts).');
    err.statusCode = 400;
    throw err;
  }
  await job.retry();
  return { retried: true, id: job.id, queue: queueName };
}

async function retryFailedJobsBulk(queueName, jobIds = [], { maxBatch = 10 } = {}) {
  if (!IDEMPOTENT_RETRY_QUEUES.has(queueName)) {
    const err = new Error(`Bulk retry is blocked for non-idempotent queue "${queueName}".`);
    err.statusCode = 400;
    throw err;
  }
  const q = getQueue(queueName);
  if (!q) throw new Error('Queue unavailable');
  const safeIds = Array.isArray(jobIds) ? jobIds.slice(0, Math.min(10, maxBatch)) : [];
  const retried = [];
  const skipped = [];
  for (const id of safeIds) {
    try {
      const res = await retryFailedJob(queueName, id);
      retried.push(res.id);
    } catch (e) {
      skipped.push({ id, reason: e.message });
    }
  }
  return { queue: queueName, retriedCount: retried.length, retried, skipped };
}

async function shutdownQueuesAndWorkers() {
  const workerList = Array.from(workers.values());
  workers.clear();
  await Promise.allSettled(workerList.map((w) => w.close()));

  const qeList = Array.from(queueEventsMap.values());
  queueEventsMap.clear();
  await Promise.allSettled(qeList.map((qe) => qe.close()));

  const qList = Array.from(queues.values());
  queues.clear();
  await Promise.allSettled(qList.map((q) => q.close()));

  await closeQueueConnections();
}

module.exports = {
  QUEUE_NAMES,
  getQueue,
  registerProcessor,
  submitJob,
  startWorkers,
  getQueueHealthMetrics,
  getHealthSummary,
  IDEMPOTENT_RETRY_QUEUES,
  listFailedJobs,
  retryFailedJob,
  retryFailedJobsBulk,
  shutdownQueuesAndWorkers,
};
