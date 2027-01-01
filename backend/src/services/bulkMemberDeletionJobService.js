const os = require('node:os');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const BulkMemberDeletionJob = require('../models/BulkMemberDeletionJob');
const ClientProfile = require('../models/ClientProfile');
const memberDeletionService = require('./memberDeletionService');
const dashboardCache = require('../utils/dashboardCache');
const { QUEUE_NAMES, submitJob } = require('../jobs/queueRegistry');
const { getQueueConfig, getProducerConnection } = require('../jobs/queueRedis');
const { getActiveTenantContext, runWithSystemTenantContext, runWithPlatformContext } = require('../utils/tenantContext');

const WORKER_INSTANCE_ID = `bulk-del:${os.hostname()}:${process.pid}:${crypto.randomBytes(4).toString('hex')}`;
const BATCH_SIZE = 25;
const LEASE_DURATION_MS = 120000;
const FALLBACK_POLL_MS = Math.max(5000, Number(process.env.BULK_DELETE_FALLBACK_POLL_MS) || 30000);

let fallbackTimer = null;
let activeInProcessRuns = 0;

function formatJobDto(job) {
  if (!job) return null;
  return {
    jobId: String(job._id),
    operation: job.operation,
    status: job.status,
    dispatchMode: job.dispatchMode,
    total: job.total || 0,
    processed: job.processed || 0,
    succeeded: job.succeeded || 0,
    skipped: job.skipped || 0,
    pendingBiometricCount: job.pendingBiometricCount || 0,
    failed: job.failed || 0,
    percentage: job.percentage || 0,
    failedRecords: job.failedRecords || [],
    errorMessage: job.errorMessage || '',
    startedAt: job.startedAt || null,
    completedAt: job.completedAt || null,
    createdAt: job.createdAt || null,
    updatedAt: job.updatedAt || null,
  };
}

async function enqueueBulkDeletionJob({
  tenantId,
  adminUser,
  operation = 'SOFT_DELETE',
  memberIds = [],
  selectAllMatching = false,
  filters = {},
  confirmationText = '',
  expectedCount = null,
  reason = '',
}) {
  if (mongoose.connection.readyState !== 1) {
    const err = new Error('Background deletion service is temporarily unavailable (database disconnected). Please try again shortly.');
    err.statusCode = 503;
    throw err;
  }

  if (operation === 'PERMANENT_DELETE') {
    const role = String(adminUser?.role || '').toUpperCase();
    if (!['SUPER_ADMIN', 'ADMIN', 'GYM_OWNER', 'GYM_ADMIN'].includes(role)) {
      const err = new Error('Forbidden: only authorized administrators can perform permanent deletion.');
      err.statusCode = 403;
      throw err;
    }
  }

  const existingActive = await BulkMemberDeletionJob.findOne({
    tenantId,
    operation,
    status: { $in: ['QUEUED', 'RUNNING'] },
  })
    .sort({ createdAt: -1 })
    .lean();

  if (existingActive) {
    return {
      alreadyRunning: true,
      job: formatJobDto(existingActive),
      message: 'A bulk deletion operation is already in progress.',
    };
  }

  const profiles =
    operation === 'PERMANENT_DELETE'
      ? await memberDeletionService.resolveDeletedTargetProfiles({
          tenantId,
          adminUser,
          memberIds,
          selectAllMatching: Boolean(selectAllMatching),
          filters,
        })
      : await memberDeletionService.resolveTargetProfiles({
          tenantId,
          adminUser,
          memberIds,
          selectAllMatching: Boolean(selectAllMatching),
          filters,
        });

  if (operation === 'PERMANENT_DELETE' && profiles.length > 0) {
    const approvedCount =
      expectedCount !== null && expectedCount !== undefined
        ? Number(expectedCount)
        : profiles.length;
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
  }

  if (profiles.length === 0) {
    return {
      alreadyRunning: false,
      empty: true,
      job: {
        jobId: null,
        operation,
        status: 'COMPLETED',
        total: 0,
        processed: 0,
        succeeded: 0,
        skipped: 0,
        pendingBiometricCount: 0,
        failed: 0,
        percentage: 100,
        failedRecords: [],
      },
      message: 'No eligible members matched the selection.',
    };
  }

  const jobDoc = await BulkMemberDeletionJob.create({
    tenantId,
    branchId: adminUser?.branchId?._id || adminUser?.branchId || null,
    actorUserId: adminUser?._id || null,
    actorRole: adminUser?.role || 'ADMIN',
    operation,
    status: 'QUEUED',
    dispatchMode: 'MONGODB_FALLBACK',
    memberIds: profiles.map((p) => p._id),
    reason: String(reason || '').trim(),
    total: profiles.length,
    processed: 0,
    succeeded: 0,
    skipped: 0,
    pendingBiometricCount: 0,
    failed: 0,
    percentage: 0,
    nextRunAt: new Date(),
  });

  const qCfg = getQueueConfig();
  const producer = qCfg.queueRedisEnabled ? getProducerConnection() : null;

  if (qCfg.mode === 'bullmq' && qCfg.queueRedisEnabled && producer && producer.status === 'ready') {
    try {
      const bullJob = await submitJob(
        QUEUE_NAMES.MAINTENANCE,
        `bulk-delete:${jobDoc._id}`,
        {
          schemaVersion: 1,
          operation: 'BULK_MEMBER_DELETION',
          bulkDeletionJobId: String(jobDoc._id),
          tenantId: String(tenantId),
        },
        { jobId: `bulk-del:${tenantId}:${jobDoc._id}` }
      );
      await BulkMemberDeletionJob.updateOne(
        { _id: jobDoc._id },
        { $set: { dispatchMode: 'BULLMQ', bullmqJobId: String(bullJob?.id || '') } }
      );
      jobDoc.dispatchMode = 'BULLMQ';
      return {
        alreadyRunning: false,
        job: formatJobDto(jobDoc),
        message: 'Deletion started successfully.',
      };
    } catch {
      // Fall through cleanly to MongoDB persistent fallback worker
    }
  }

  triggerFallbackWorkerPass();
  return {
    alreadyRunning: false,
    job: formatJobDto(jobDoc),
    message: 'Deletion started successfully.',
  };
}

async function claimAndProcessJob(jobId, ownerId = WORKER_INSTANCE_ID) {
  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + LEASE_DURATION_MS);

  const query = {
    $or: [
      { status: 'QUEUED', nextRunAt: { $lte: now } },
      { status: 'RUNNING', leaseExpiresAt: { $lt: now } },
    ],
  };
  if (jobId) query._id = jobId;

  const job = await runWithPlatformContext({ role: 'PLATFORM_OWNER', _id: null }, () =>
    BulkMemberDeletionJob.findOneAndUpdate(
      query,
      {
        $inc: { fencingToken: 1 },
        $set: {
          status: 'RUNNING',
          leaseOwnerId: ownerId,
          leaseExpiresAt,
          startedAt: now,
        },
      },
      { sort: { createdAt: 1 }, returnDocument: 'after' }
    )
  );

  if (!job) return { claimed: false };

  if (!getActiveTenantContext() && job.tenantId) {
    return runWithSystemTenantContext(job.tenantId, 'bulk-member-deletion-fallback', () =>
      executeClaimedDeletionJob(job, ownerId)
    );
  }
  return executeClaimedDeletionJob(job, ownerId);
}

async function executeClaimedDeletionJob(job, ownerId) {
  const adminUser = {
    _id: job.actorUserId || null,
    role: job.actorRole || 'ADMIN',
    branchId: job.branchId || null,
  };

  try {
    const allIds = job.memberIds || [];
    const startOffset = Number(job.processed || 0);
    let processed = startOffset;
    let succeeded = Number(job.succeeded || 0);
    let skipped = Number(job.skipped || 0);
    let pendingBiometricCount = Number(job.pendingBiometricCount || 0);
    let failed = Number(job.failed || 0);
    const failedRecords = Array.isArray(job.failedRecords) ? [...job.failedRecords] : [];

    for (let i = startOffset; i < allIds.length; i += BATCH_SIZE) {
      const chunkIds = allIds.slice(i, i + BATCH_SIZE);
      const profiles = await ClientProfile.find({
        _id: { $in: chunkIds },
        tenantId: job.tenantId,
      }).lean();
      const profileById = new Map(profiles.map((p) => [String(p._id), p]));
      const nowBatch = new Date();

      for (const targetId of chunkIds) {
        const profile = profileById.get(String(targetId));
        processed += 1;
        if (!profile) {
          skipped += 1;
          continue;
        }

        try {
          if (job.operation === 'PERMANENT_DELETE') {
            const outcome = await memberDeletionService.executeSafePermanentDeleteForProfile({
              profile,
              tenantId: job.tenantId,
              adminUser,
              reason: job.reason,
              isBulk: true,
            });
            if (outcome.status === 'DELETED') {
              succeeded += 1;
            } else if (outcome.status === 'SKIPPED_PENDING_BIOMETRIC') {
              skipped += 1;
              pendingBiometricCount += 1;
              failedRecords.push({
                id: String(profile._id),
                clientId: profile.clientId || '',
                name: profile.name || '',
                reason: outcome.reason || 'Pending biometric device deletion command.',
                retryEligible: true,
              });
            } else {
              skipped += 1;
            }
          } else {
            const outcome = await memberDeletionService.softDeleteSingleProfile({
              profile,
              tenantId: job.tenantId,
              adminUser,
              reason: job.reason,
              isBulk: true,
              now: nowBatch,
            });
            if (outcome.status === 'SKIPPED') {
              skipped += 1;
            } else {
              succeeded += 1;
            }
          }
        } catch (rowErr) {
          failed += 1;
          failedRecords.push({
            id: String(profile._id),
            clientId: profile.clientId || '',
            name: profile.name || '',
            reason: rowErr.message || 'Deletion failed',
            retryEligible: true,
          });
        }
      }

      const percentage = job.total > 0 ? Math.min(100, Math.round((processed / job.total) * 100)) : 100;
      await BulkMemberDeletionJob.updateOne(
        { _id: job._id, leaseOwnerId: ownerId, fencingToken: job.fencingToken },
        {
          $set: {
            processed,
            succeeded,
            skipped,
            pendingBiometricCount,
            failed,
            percentage,
            failedRecords: failedRecords.slice(0, 500),
            leaseExpiresAt: new Date(Date.now() + LEASE_DURATION_MS),
          },
        }
      );

      // Yield to event loop between batches so unrelated API requests stay responsive
      await new Promise((resolve) => setImmediate(resolve));
    }

    const finalStatus =
      failed > 0
        ? succeeded > 0
          ? 'PARTIAL_FAILURE'
          : 'FAILED'
        : 'COMPLETED';

    const finalized = await BulkMemberDeletionJob.findOneAndUpdate(
      { _id: job._id, leaseOwnerId: ownerId, fencingToken: job.fencingToken },
      {
        $set: {
          status: finalStatus,
          processed,
          succeeded,
          skipped,
          pendingBiometricCount,
          failed,
          percentage: 100,
          failedRecords: failedRecords.slice(0, 500),
          completedAt: new Date(),
          leaseOwnerId: null,
          leaseExpiresAt: null,
        },
      },
      { returnDocument: 'after' }
    ).lean();

    if (job.operation === 'PERMANENT_DELETE' && succeeded > 0) {
      const { reconcileTenantIdPool } = require('./memberIdService');
      await reconcileTenantIdPool({ tenantId: job.tenantId }).catch(() => {});
    }

    dashboardCache.invalidateAdminDashboards(job.tenantId);

    return { claimed: true, job: formatJobDto(finalized) };
  } catch (err) {
    await BulkMemberDeletionJob.updateOne(
      { _id: job._id, leaseOwnerId: ownerId, fencingToken: job.fencingToken },
      {
        $set: {
          status: 'FAILED',
          errorMessage: err.message || 'Bulk deletion job failed.',
          completedAt: new Date(),
          leaseOwnerId: null,
          leaseExpiresAt: null,
        },
      }
    );
    dashboardCache.invalidateAdminDashboards(job.tenantId);
    return { claimed: true, error: err.message };
  }
}

function triggerFallbackWorkerPass() {
  if (activeInProcessRuns >= 2) return;
  setImmediate(async () => {
    if (activeInProcessRuns >= 2) return;
    activeInProcessRuns += 1;
    try {
      let keepGoing = true;
      while (keepGoing) {
        const res = await claimAndProcessJob(null, WORKER_INSTANCE_ID);
        keepGoing = Boolean(res?.claimed);
      }
    } catch {
      // logged/persisted on job doc
    } finally {
      activeInProcessRuns -= 1;
    }
  });
}

function startBulkDeletionFallbackScheduler() {
  if (fallbackTimer) return;
  fallbackTimer = setInterval(async () => {
    if (mongoose.connection.readyState !== 1) return;
    try {
      const pending = await runWithPlatformContext({ role: 'PLATFORM_OWNER', _id: null }, () =>
        BulkMemberDeletionJob.exists({
          $or: [
            { status: 'QUEUED', nextRunAt: { $lte: new Date() } },
            { status: 'RUNNING', leaseExpiresAt: { $lt: new Date() } },
          ],
        })
      );
      if (pending) triggerFallbackWorkerPass();
    } catch {
      // ignore transient DB errors
    }
  }, FALLBACK_POLL_MS);
  if (typeof fallbackTimer.unref === 'function') fallbackTimer.unref();
}

async function getBulkDeletionJobStatus({ jobId, tenantId }) {
  if (!mongoose.Types.ObjectId.isValid(jobId)) {
    const err = new Error('Invalid bulk deletion job ID.');
    err.statusCode = 400;
    throw err;
  }
  const job = await BulkMemberDeletionJob.findOne({ _id: jobId, tenantId }).lean();
  if (!job) {
    const err = new Error('Bulk deletion job not found.');
    err.statusCode = 404;
    throw err;
  }
  return formatJobDto(job);
}

async function getActiveBulkDeletionJob({ tenantId, operation = null }) {
  const filter = { tenantId, status: { $in: ['QUEUED', 'RUNNING'] } };
  if (operation) filter.operation = operation;
  const job = await BulkMemberDeletionJob.findOne(filter).sort({ createdAt: -1 }).lean();
  return formatJobDto(job);
}

async function retryFailedBulkDeletionRecords({ jobId, tenantId, adminUser }) {
  const prevJob = await BulkMemberDeletionJob.findOne({ _id: jobId, tenantId }).lean();
  if (!prevJob) {
    const err = new Error('Bulk deletion job not found.');
    err.statusCode = 404;
    throw err;
  }
  const retryIds = (prevJob.failedRecords || [])
    .filter((r) => r.retryEligible !== false && mongoose.Types.ObjectId.isValid(r.id))
    .map((r) => new mongoose.Types.ObjectId(r.id));

  if (retryIds.length === 0) {
    return {
      alreadyRunning: false,
      empty: true,
      job: formatJobDto(prevJob),
      message: 'No eligible failed records to retry.',
    };
  }

  return enqueueBulkDeletionJob({
    tenantId,
    adminUser,
    operation: prevJob.operation,
    memberIds: retryIds,
    selectAllMatching: false,
    expectedCount: retryIds.length,
    confirmationText: prevJob.operation === 'PERMANENT_DELETE' ? `DELETE ${retryIds.length} MEMBERS` : '',
    reason: prevJob.reason,
  });
}

module.exports = {
  enqueueBulkDeletionJob,
  claimAndProcessJob,
  getBulkDeletionJobStatus,
  getActiveBulkDeletionJob,
  retryFailedBulkDeletionRecords,
  startBulkDeletionFallbackScheduler,
};
