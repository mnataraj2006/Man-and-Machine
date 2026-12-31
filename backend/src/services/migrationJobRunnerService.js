const os = require('node:os');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const MigrationJob = require('../models/MigrationJob');
const MigrationSession = require('../models/MigrationSession');
const { executeMigrationSession } = require('./migrationExecutionService');
const { QUEUE_NAMES, submitJob } = require('../jobs/queueRegistry');
const { getQueueConfig, getProducerConnection } = require('../jobs/queueRedis');
const { getActiveTenantContext, runWithSystemTenantContext } = require('../utils/tenantContext');

const WORKER_INSTANCE_ID = `mig-worker:${os.hostname()}:${process.pid}:${crypto.randomBytes(4).toString('hex')}`;
const JOB_LEASE_MS = 120000;
const FALLBACK_POLL_MS = Math.max(5000, Number(process.env.MIGRATION_FALLBACK_POLL_MS) || 30000);

let fallbackTimer = null;
let activeInProcessRuns = 0;

function getMigrationExecutionAvailability() {
  if (mongoose.connection.readyState !== 1) {
    return {
      available: false,
      mode: 'UNAVAILABLE',
      userMessage: 'Background migration service is temporarily unavailable. Please try again in a few moments.',
    };
  }
  const qCfg = getQueueConfig();
  const producer = qCfg.queueRedisEnabled ? getProducerConnection() : null;
  const redisReady = Boolean(producer && producer.status === 'ready');
  return {
    available: true,
    mode: redisReady ? 'BULLMQ' : 'MONGODB_FALLBACK',
    redisReady,
  };
}

/**
 * Enqueues a migration job into the authoritative MongoDB MigrationJob state,
 * dispatches via BullMQ when Redis is ready, or falls back to the persistent MongoDB worker.
 */
async function enqueueMigrationJob({ sessionId, tenantId, actorUserId = null, batchSize = 200, autoStartFallback = true }) {
  const existingActive = await MigrationJob.findOne({
    sessionId,
    tenantId,
    status: { $in: ['QUEUED', 'RUNNING'] },
  }).lean();

  if (existingActive) {
    return {
      alreadyQueued: true,
      queuedVia: existingActive.dispatchMode,
      job: existingActive,
    };
  }

  let jobDoc;
  try {
    jobDoc = await MigrationJob.create({
      tenantId,
      sessionId,
      actorUserId: actorUserId || null,
      batchSize: Number(batchSize) || 200,
      status: 'QUEUED',
      dispatchMode: 'MONGODB_FALLBACK',
      nextRunAt: new Date(),
    });
  } catch (err) {
    if (err?.code === 11000) {
      const concurrent = await MigrationJob.findOne({
        sessionId,
        tenantId,
        status: { $in: ['QUEUED', 'RUNNING'] },
      }).lean();
      return {
        alreadyQueued: true,
        queuedVia: concurrent?.dispatchMode || 'MONGODB_FALLBACK',
        job: concurrent,
      };
    }
    throw err;
  }

  const qCfg = getQueueConfig();
  const producer = qCfg.queueRedisEnabled ? getProducerConnection() : null;

  if (qCfg.mode === 'bullmq' && qCfg.queueRedisEnabled && producer && producer.status === 'ready') {
    try {
      const bullJob = await submitJob(
        QUEUE_NAMES.MIGRATION,
        `migrate:${sessionId}`,
        {
          schemaVersion: 1,
          migrationJobId: String(jobDoc._id),
          sessionId: String(sessionId),
          tenantId: String(tenantId),
          actorUserId: actorUserId ? String(actorUserId) : null,
          batchSize: jobDoc.batchSize,
        },
        { jobId: `migration:${sessionId}:${jobDoc._id}` }
      );
      await MigrationJob.updateOne(
        { _id: jobDoc._id },
        { $set: { dispatchMode: 'BULLMQ', bullmqJobId: String(bullJob?.id || '') } }
      );
      return {
        alreadyQueued: false,
        queuedVia: 'BULLMQ',
        job: jobDoc,
      };
    } catch {
      // Fall through cleanly to MongoDB persistent fallback
    }
  }

  await MigrationJob.updateOne(
    { _id: jobDoc._id },
    { $set: { dispatchMode: 'MONGODB_FALLBACK' } }
  );
  if (autoStartFallback) {
    triggerFallbackWorkerPass();
  }

  return {
    alreadyQueued: false,
    queuedVia: 'MONGODB_FALLBACK',
    job: jobDoc,
  };
}

/**
 * Atomically claims a MigrationJob (either a specific job by ID from BullMQ, or the next due/expired job in MongoDB).
 * Prevents duplicate execution between BullMQ and MongoDB fallback workers.
 */
async function claimAndExecuteMigrationJob({ migrationJobId = null, sessionId = null, ownerId = WORKER_INSTANCE_ID } = {}) {
  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + JOB_LEASE_MS);

  const filter = {
    ...(migrationJobId ? { _id: migrationJobId } : {}),
    ...(sessionId ? { sessionId } : {}),
    $or: [
      { status: 'QUEUED', nextRunAt: { $lte: now } },
      { status: 'RUNNING', leaseExpiresAt: { $lt: now } }, // Recover interrupted/crashed worker job
    ],
  };

  const claimed = await MigrationJob.findOneAndUpdate(
    filter,
    {
      $set: {
        status: 'RUNNING',
        leaseOwnerId: ownerId,
        leaseExpiresAt,
        startedAt: now,
      },
      $inc: {
        attemptCount: 1,
        fencingToken: 1,
      },
    },
    { sort: { nextRunAt: 1, createdAt: 1 }, returnDocument: 'after' }
  );

  if (!claimed) {
    return { claimed: false };
  }

  // Heartbeat lease extension while executeMigrationSession runs
  const leaseTimer = setInterval(() => {
    MigrationJob.updateOne(
      { _id: claimed._id, leaseOwnerId: ownerId, fencingToken: claimed.fencingToken, status: 'RUNNING' },
      { $set: { leaseExpiresAt: new Date(Date.now() + JOB_LEASE_MS) } }
    ).catch(() => {});
  }, 30000);
  if (typeof leaseTimer.unref === 'function') leaseTimer.unref();

  try {
    // Revalidate SaaS subscription and MIGRATION_CENTER entitlement at execution time (never trust stale enqueue state)
    if (claimed.tenantId) {
      const entitlementService = require('./saasUsageEntitlementService');
      const ent = await entitlementService.getTenantEntitlements(claimed.tenantId, { bypassCache: true });
      if (!ent.isEntitled) {
        const subErr = new Error(`Subscription is ${ent.status}; migration execution blocked.`);
        subErr.statusCode = 403;
        throw subErr;
      }
      if (!ent.isLegacyUnassigned && !ent.features.includes('MIGRATION_CENTER')) {
        const featErr = new Error('MIGRATION_CENTER feature is no longer enabled on your plan.');
        featErr.statusCode = 403;
        throw featErr;
      }
    }

    const runExecution = () =>
      executeMigrationSession({
        sessionId: claimed.sessionId,
        tenantId: claimed.tenantId,
        actorUserId: claimed.actorUserId,
        batchSize: claimed.batchSize || 200,
      });
    const result = !getActiveTenantContext() && claimed.tenantId
      ? await runWithSystemTenantContext(claimed.tenantId, 'migration-fallback-job', runExecution)
      : await runExecution();

    const finalJobStatus = result?.status === 'CANCELLED' ? 'CANCELLED' : 'COMPLETED';
    await MigrationJob.updateOne(
      { _id: claimed._id, fencingToken: claimed.fencingToken },
      {
        $set: {
          status: finalJobStatus,
          completedAt: new Date(),
          leaseOwnerId: null,
          leaseExpiresAt: null,
          lastError: '',
        },
      }
    );
    return { claimed: true, status: finalJobStatus, session: result };
  } catch (err) {
    const retryable = Number(err?.statusCode || 0) !== 400 && Number(err?.statusCode || 0) !== 404;
    if (retryable && claimed.attemptCount < claimed.maxAttempts) {
      const backoffMs = Math.min(60000, 5000 * Math.pow(2, claimed.attemptCount - 1));
      await MigrationJob.updateOne(
        { _id: claimed._id, fencingToken: claimed.fencingToken },
        {
          $set: {
            status: 'QUEUED',
            nextRunAt: new Date(Date.now() + backoffMs),
            leaseOwnerId: null,
            leaseExpiresAt: null,
            lastError: String(err?.message || 'Execution error').slice(0, 500),
          },
        }
      );
      return { claimed: true, status: 'RETRY_SCHEDULED', error: err.message };
    }

    await MigrationJob.updateOne(
      { _id: claimed._id, fencingToken: claimed.fencingToken },
      {
        $set: {
          status: 'FAILED',
          completedAt: new Date(),
          leaseOwnerId: null,
          leaseExpiresAt: null,
          lastError: String(err?.message || 'Execution failed').slice(0, 500),
        },
      }
    );
    await MigrationSession.updateOne(
      { _id: claimed.sessionId, tenantId: claimed.tenantId, status: 'RUNNING' },
      { $set: { status: 'FAILED', 'progress.stage': 'FAILED' } }
    ).catch(() => {});
    return { claimed: true, status: 'FAILED', error: err.message };
  } finally {
    clearInterval(leaseTimer);
  }
}

async function processNextFallbackJob() {
  if (mongoose.connection.readyState !== 1) return null;
  if (activeInProcessRuns >= 1) return null;

  const qCfg = getQueueConfig();
  const producer = qCfg.queueRedisEnabled ? getProducerConnection() : null;
  const redisReady = Boolean(producer && producer.status === 'ready');
  const now = new Date();

  // Claim MongoDB fallback jobs, expired leases, or BullMQ jobs left pending if Redis is currently down
  const candidate = await MigrationJob.findOne({
    $and: [
      {
        $or: [
          { status: 'QUEUED', nextRunAt: { $lte: now } },
          { status: 'RUNNING', leaseExpiresAt: { $lt: now } },
        ],
      },
      {
        $or: [
          { dispatchMode: 'MONGODB_FALLBACK' },
          ...(!redisReady ? [{ dispatchMode: 'BULLMQ' }] : []),
          { status: 'RUNNING', leaseExpiresAt: { $lt: now } },
        ],
      },
    ],
  })
    .sort({ nextRunAt: 1, createdAt: 1 })
    .select('_id')
    .lean();

  if (!candidate) return null;

  activeInProcessRuns += 1;
  try {
    return await claimAndExecuteMigrationJob({ migrationJobId: candidate._id });
  } finally {
    activeInProcessRuns -= 1;
  }
}

function triggerFallbackWorkerPass() {
  setImmediate(() => {
    processNextFallbackJob().catch((err) => {
      console.error('[MigrationFallbackWorker] error:', err?.message || err);
    });
  });
}

function startMigrationFallbackWorker(autoStartFallback = true) {
  if (fallbackTimer) return;
  fallbackTimer = setInterval(() => {
    processNextFallbackJob().catch((err) => {
      console.error('[MigrationFallbackWorker] sweep error:', err?.message || err);
    });
  }, FALLBACK_POLL_MS);
  if (typeof fallbackTimer.unref === 'function') fallbackTimer.unref();
  // Recover any interrupted jobs immediately on startup
  if (autoStartFallback) {
    triggerFallbackWorkerPass();
  }
}

function stopMigrationFallbackWorker() {
  if (fallbackTimer) {
    clearInterval(fallbackTimer);
    fallbackTimer = null;
  }
}

module.exports = {
  getMigrationExecutionAvailability,
  enqueueMigrationJob,
  claimAndExecuteMigrationJob,
  processNextFallbackJob,
  triggerFallbackWorkerPass,
  startMigrationFallbackWorker,
  stopMigrationFallbackWorker,
};
