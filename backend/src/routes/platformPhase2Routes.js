const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const { requirePlatformPermission } = require('../utils/platformPermissions');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');
const { requireStepUp } = require('../services/stepUpAuthService');
const p2 = require('../services/platformPhase2Service');

router.use(protect);
router.use(
  createRateLimiter({
    windowMs: 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 1000 : 120,
    keyPrefix: 'platform-phase2',
    message: 'Too many platform control requests.',
  })
);

// PO-11 — Gym Ownership Transfer
router.get('/ownership-transfers', requirePlatformPermission('MANAGE_TENANTS'), async (req, res, next) => {
  try {
    const transfers = await p2.listOwnershipTransfers({
      tenantId: req.query.tenantId || null,
      status: req.query.status || null,
    });
    res.status(200).json({ success: true, transfers });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/tenants/:tenantId/ownership-transfers',
  requirePlatformPermission('MANAGE_TENANTS'),
  requireStepUp('OWNERSHIP_TRANSFER_INITIATE'),
  async (req, res, next) => {
    try {
      const transfer = await p2.initiateOwnershipTransfer({
        tenantId: req.params.tenantId,
        ...req.body,
        actorUser: req.user,
        req,
      });
      res.status(201).json({ success: true, transfer });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/ownership-transfers/:id/cancel',
  requirePlatformPermission('MANAGE_TENANTS'),
  async (req, res, next) => {
    try {
      const transfer = await p2.cancelOwnershipTransfer({
        transferId: req.params.id,
        reason: req.body?.reason,
        actorUser: req.user,
        req,
      });
      res.status(200).json({ success: true, transfer });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/ownership-transfers/:id/execute',
  requirePlatformPermission('MANAGE_TENANTS'),
  requireStepUp('OWNERSHIP_TRANSFER_EXECUTE'),
  async (req, res, next) => {
    try {
      const transfer = await p2.executeOwnershipTransfer({
        transferId: req.params.id,
        reason: req.body?.reason,
        actorUser: req.user,
        req,
      });
      res.status(200).json({ success: true, transfer });
    } catch (err) {
      next(err);
    }
  }
);

// PO-12 — Controlled Customer Offboarding
router.get('/offboardings', requirePlatformPermission('MANAGE_TENANTS'), async (req, res, next) => {
  try {
    const offboardings = await p2.listOffboardings({
      tenantId: req.query.tenantId || null,
      stage: req.query.stage || null,
    });
    res.status(200).json({ success: true, offboardings });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/tenants/:tenantId/offboardings',
  requirePlatformPermission('MANAGE_TENANTS'),
  requireStepUp('OFFBOARDING_INITIATE'),
  async (req, res, next) => {
    try {
      const offboarding = await p2.initiateOffboarding({
        tenantId: req.params.tenantId,
        ...req.body,
        actorUser: req.user,
        req,
      });
      res.status(201).json({ success: true, offboarding });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/offboardings/:id/stage',
  requirePlatformPermission('MANAGE_TENANTS'),
  requireStepUp('OFFBOARDING_EXECUTE'),
  async (req, res, next) => {
    try {
      const offboarding = await p2.advanceOffboardingStage({
        offboardingId: req.params.id,
        nextStage: req.body?.nextStage,
        note: req.body?.note,
        actorUser: req.user,
        req,
      });
      res.status(200).json({ success: true, offboarding });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/offboardings/:id/retention-hold',
  requirePlatformPermission('MANAGE_TENANTS'),
  async (req, res, next) => {
    try {
      const offboarding = await p2.toggleRetentionHold({
        offboardingId: req.params.id,
        hold: req.body?.hold,
        reason: req.body?.reason,
        actorUser: req.user,
        req,
      });
      res.status(200).json({ success: true, offboarding });
    } catch (err) {
      next(err);
    }
  }
);

// PO-13 — Authorized Full-Tenant Data Export
router.get('/exports', requirePlatformPermission('MANAGE_TENANTS'), async (req, res, next) => {
  try {
    const jobs = await p2.listTenantExportJobs({ tenantId: req.query.tenantId || null });
    res.status(200).json({
      success: true,
      jobs,
      exportableDatasets: p2.EXPORTABLE_DATASETS,
      excludedCategories: p2.EXCLUDED_EXPORT_FIELDS,
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/tenants/:tenantId/exports',
  requirePlatformPermission('MANAGE_TENANTS'),
  requireStepUp('TENANT_DATA_EXPORT'),
  async (req, res, next) => {
    try {
      const job = await p2.createTenantExportJob({
        tenantId: req.params.tenantId,
        datasets: req.body?.datasets,
        format: req.body?.format,
        purpose: req.body?.purpose,
        actorUser: req.user,
        req,
      });
      res.status(201).json({ success: true, job });
    } catch (err) {
      next(err);
    }
  }
);

// PO-23 — SaaS Discount & Coupon Management
router.get('/coupons', requirePlatformPermission('MANAGE_PLANS'), async (req, res, next) => {
  try {
    const coupons = await p2.listCoupons({ status: req.query.status || null });
    res.status(200).json({ success: true, coupons });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/coupons',
  requirePlatformPermission('MANAGE_PLANS'),
  requireStepUp('COUPON_HIGH_IMPACT_CHANGE'),
  async (req, res, next) => {
    try {
      const coupon = await p2.createCoupon({ payload: req.body, actorUser: req.user, req });
      res.status(201).json({ success: true, coupon });
    } catch (err) {
      next(err);
    }
  }
);

router.post('/coupons/quote', requirePlatformPermission('VIEW_BILLING'), async (req, res, next) => {
  try {
    const quote = await p2.validateAndQuoteCoupon(req.body || {});
    res.status(200).json({ success: true, quote });
  } catch (err) {
    next(err);
  }
});

router.get('/coupons/:id/redemptions', requirePlatformPermission('VIEW_BILLING'), async (req, res, next) => {
  try {
    const redemptions = await p2.listCouponRedemptions(req.params.id);
    res.status(200).json({ success: true, redemptions });
  } catch (err) {
    next(err);
  }
});

// PO-24 — Customer Churn Analytics & Failed-Payment Follow-Up
router.get('/analytics/churn', requirePlatformPermission('VIEW_BILLING'), async (req, res, next) => {
  try {
    const analytics = await p2.getChurnAnalytics({ months: Number(req.query.months) || 6 });
    res.status(200).json({ success: true, analytics });
  } catch (err) {
    next(err);
  }
});

router.get('/dunning/follow-ups', requirePlatformPermission('VIEW_BILLING'), async (req, res, next) => {
  try {
    const data = await p2.listFailedPaymentFollowUps();
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

router.get('/dunning/policy', requirePlatformPermission('VIEW_BILLING'), async (req, res, next) => {
  try {
    const policy = await p2.getDunningPolicy();
    res.status(200).json({ success: true, policy });
  } catch (err) {
    next(err);
  }
});

router.put(
  '/dunning/policy',
  requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'),
  requireStepUp('DUNNING_POLICY_UPDATE'),
  async (req, res, next) => {
    try {
      const policy = await p2.updateDunningPolicy({ payload: req.body, actorUser: req.user, req });
      res.status(200).json({ success: true, policy });
    } catch (err) {
      next(err);
    }
  }
);

// PO-30 — Feature Configuration History & Rollback
router.get('/features/history', requirePlatformPermission('VIEW_DASHBOARD'), async (req, res, next) => {
  try {
    const versions = await p2.listFeatureConfigVersions({
      featureKey: req.query.featureKey || null,
      tenantId: req.query.tenantId || null,
    });
    res.status(200).json({ success: true, versions });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/features/history/:versionNumber/rollback',
  requirePlatformPermission('MANAGE_PLANS'),
  requireStepUp('FEATURE_CONFIG_ROLLBACK'),
  async (req, res, next) => {
    try {
      const version = await p2.rollbackFeatureConfigVersion({
        versionNumber: req.params.versionNumber,
        reason: req.body?.reason,
        actorUser: req.user,
        req,
      });
      res.status(200).json({ success: true, version });
    } catch (err) {
      next(err);
    }
  }
);

module.exports = router;
