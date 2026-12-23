const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const { requirePlatformPermission } = require('../utils/platformPermissions');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');
const { requireStepUp } = require('../services/stepUpAuthService');
const providers = require('../services/infrastructureProvidersService');
const ops = require('../services/platformPhase3OpsService');

router.use(protect);
router.use(
  createRateLimiter({
    windowMs: 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 1000 : 120,
    keyPrefix: 'platform-phase3',
    message: 'Too many infrastructure operations requests.',
  })
);

// 3A — Unified Infrastructure Provider Monitoring (Read-Only)
router.get('/providers', requirePlatformPermission('VIEW_DASHBOARD'), async (req, res, next) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const data = await providers.getAllProvidersStatus({ forceRefresh });
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

router.get('/providers/:name', requirePlatformPermission('VIEW_DASHBOARD'), async (req, res, next) => {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const name = String(req.params.name || '').toLowerCase();
    let provider;
    if (name === 'render') provider = await providers.getRenderStatus({ forceRefresh });
    else if (name === 'vercel') provider = await providers.getVercelStatus({ forceRefresh });
    else if (name === 'mongodb') provider = await providers.getMongoDbStatus({ forceRefresh });
    else if (name === 'redis') provider = await providers.getRedisStatus({ forceRefresh });
    else return res.status(404).json({ success: false, message: 'Unknown provider.' });
    res.status(200).json({ success: true, provider });
  } catch (err) {
    next(err);
  }
});

// 3B — BullMQ Queue Management & Failed-Job Recovery
router.get('/queues', requirePlatformPermission('VIEW_DASHBOARD'), async (req, res, next) => {
  try {
    const data = await ops.listQueuesOverview();
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/queues/:name/pause',
  requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'),
  requireStepUp('QUEUE_PAUSE_RESUME'),
  async (req, res, next) => {
    try {
      const result = await ops.pauseQueue({
        queueName: req.params.name,
        reason: req.body?.reason,
        actorUser: req.user,
        req,
      });
      res.status(200).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/queues/:name/resume',
  requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'),
  requireStepUp('QUEUE_PAUSE_RESUME'),
  async (req, res, next) => {
    try {
      const result = await ops.resumeQueue({
        queueName: req.params.name,
        reason: req.body?.reason,
        actorUser: req.user,
        req,
      });
      res.status(200).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/jobs/failed', requirePlatformPermission('VIEW_DASHBOARD'), async (req, res, next) => {
  try {
    const data = await ops.listFailedJobs({
      queueName: req.query.queueName || null,
      limit: Number(req.query.limit) || 50,
    });
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/queues/:name/jobs/:jobId/retry',
  requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'),
  requireStepUp('FAILED_JOB_RETRY'),
  async (req, res, next) => {
    try {
      const result = await ops.retryEligibleFailedJob({
        queueName: req.params.name,
        jobId: req.params.jobId,
        reason: req.body?.reason,
        actorUser: req.user,
        req,
      });
      res.status(200).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

// 3B — Scheduled Tasks & Durable Outbox
router.get('/scheduled-tasks', requirePlatformPermission('VIEW_DASHBOARD'), (req, res) => {
  res.status(200).json({ success: true, ...ops.listScheduledTasks() });
});

router.post(
  '/scheduled-tasks/:taskId/run',
  requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'),
  requireStepUp('SCHEDULED_TASK_RUN'),
  async (req, res, next) => {
    try {
      const data = await ops.runAllowlistedScheduledTask({
        taskId: req.params.taskId,
        dryRun: Boolean(req.body?.dryRun),
        actorUser: req.user,
        req,
      });
      res.status(200).json({ success: true, ...data });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/outbox', requirePlatformPermission('VIEW_DASHBOARD'), async (req, res, next) => {
  try {
    const data = await ops.getOutboxOverview();
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

// 3C — Communication Operations & Async Exports
router.get('/communications', requirePlatformPermission('VIEW_DASHBOARD'), async (req, res, next) => {
  try {
    const data = await ops.getCommunicationOverview();
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

// 3D — Financial Reconciliation, Refund Reconciliation & Dry-Run Invoice Maintenance
router.get('/finance/reconciliation', requirePlatformPermission('VIEW_BILLING'), async (req, res, next) => {
  try {
    const data = await ops.runFinancialReconciliation({ environment: req.query.environment || null });
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

router.get('/finance/refunds/reconciliation', requirePlatformPermission('VIEW_BILLING'), async (req, res, next) => {
  try {
    const data = await ops.getRefundReconciliation();
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

router.post('/finance/invoices/maintenance/preview', requirePlatformPermission('VIEW_BILLING'), async (req, res, next) => {
  try {
    const preview = await ops.previewInvoiceMaintenance({
      environment: req.body?.environment || 'ALL',
      actorUser: req.user,
    });
    res.status(200).json({ success: true, preview });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/finance/invoices/maintenance/execute',
  requirePlatformPermission('MANAGE_REFUNDS'),
  requireStepUp('INVOICE_MAINTENANCE_EXECUTE'),
  async (req, res, next) => {
    try {
      const result = await ops.executeInvoiceMaintenance({
        previewId: req.body?.previewId,
        previewHash: req.body?.previewHash,
        reason: req.body?.reason,
        actorUser: req.user,
        req,
      });
      res.status(200).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);

module.exports = router;
