const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const { requirePlatformPermission } = require('../utils/platformPermissions');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');
const p4 = require('../services/platformPhase4Service');

router.use(protect);
router.use(
  createRateLimiter({
    windowMs: 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 1000 : 120,
    keyPrefix: 'platform-phase4',
    message: 'Too many biometric fleet requests.',
  })
);

// 4A — Fleet Overview
router.get('/fleet/overview', requirePlatformPermission('VIEW_DEVICES'), async (req, res, next) => {
  try {
    const data = await p4.getFleetOverview();
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

// 4B — GymOS Connect Fleet & Association Governance (PO-50)
router.get('/connect/overview', requirePlatformPermission('VIEW_DEVICES'), async (req, res, next) => {
  try {
    const data = await p4.getConnectFleetOverview({
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 50,
    });
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

// 4C — Enrollment Reconciliation (privacy-preserving)
router.get('/enrollments/reconciliation', requirePlatformPermission('VIEW_DEVICES'), async (req, res, next) => {
  try {
    const data = await p4.getEnrollmentReconciliation({
      tenantId: req.query.tenantId || null,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 50,
    });
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

// 4D — Centralized Migration Monitoring & Tenant Storage (PO-14)
router.get('/migrations', requirePlatformPermission('VIEW_DASHBOARD'), async (req, res, next) => {
  try {
    const data = await p4.listPlatformMigrations({
      tenantId: req.query.tenantId || null,
      status: req.query.status || null,
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 25,
    });
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

router.get('/tenants/:tenantId/storage', requirePlatformPermission('VIEW_TENANTS'), async (req, res, next) => {
  try {
    const data = await p4.getTenantStorageAndLifecycleSummary(req.params.tenantId);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

// 4E — Device Incidents Summary & Acknowledgment
router.get('/incidents', requirePlatformPermission('VIEW_DEVICES'), async (req, res, next) => {
  try {
    const data = await p4.getDeviceIncidentsSummary();
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

router.post('/incidents/:incidentId/acknowledge', requirePlatformPermission('MANAGE_DEVICES'), async (req, res, next) => {
  try {
    const data = await p4.acknowledgeDeviceIncident({
      incidentId: req.params.incidentId,
      reason: req.body?.reason || 'Acknowledged via Device Fleet',
      actorUser: req.user,
      req,
    });
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
