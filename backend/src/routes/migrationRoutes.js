const express = require('express');
const multer = require('multer');
const { protect, authorize } = require('../middleware/authMiddleware');
const entitlementService = require('../services/saasUsageEntitlementService');
const migrationController = require('../controllers/migrationController');
const { MAX_FILE_BYTES, MAX_FILES_PER_UPLOAD } = require('../services/migrationParserService');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const migrationHeavyLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 30,
  keyPrefix: 'migration-heavy',
  message: 'Too many migration upload or execution requests. Please wait a few minutes.',
  keyGenerator: (req, ip) => (req.tenantId ? `${req.tenantId}:${req.user?._id || ip}` : ip),
});

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
});

const multiUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: MAX_FILES_PER_UPLOAD },
});

const requireMigrationEntitlement = async (req, res, next) => {
  try {
    const tenantId = req.tenantId || req.user?.tenantId?._id || req.user?.tenantId || null;
    if (!tenantId) {
      return res.status(403).json({
        success: false,
        code: 'MISSING_TENANT_CONTEXT',
        message: 'Forbidden: valid gym tenant context is required for Migration Center.',
      });
    }
    const ent = await entitlementService.getTenantEntitlements(tenantId);
    if (!ent.isEntitled) {
      return res.status(403).json({ success: false, code: 'SUBSCRIPTION_SUSPENDED', message: 'Subscription is not active.' });
    }
    const allowed = ent.isLegacyUnassigned || ent.features.includes('MIGRATION_CENTER');
    if (!allowed) {
      return res.status(403).json({ success: false, code: 'FEATURE_NOT_ENTITLED', message: 'Migration Center is not enabled on your plan.' });
    }
    return next();
  } catch (err) {
    return next(err);
  }
};

router.use(protect);
router.use(authorize('GYM_OWNER', 'GYM_ADMIN', 'ADMIN'));
router.use(requireMigrationEntitlement);

router.get('/overview', migrationController.getOverview);
router.get('/branches-and-devices', migrationController.getBranchesAndDevices);
router.get('/reconcile-legacy-ids/preview', migrationController.previewLegacyIdRecoveryHandler);
router.post('/reconcile-legacy-ids/apply', migrationController.applyLegacyIdRecoveryHandler);
router.get('/reconcile-employee-pins/preview', migrationController.previewEmployeePinRecoveryHandler);
router.post('/reconcile-employee-pins/apply', migrationController.applyEmployeePinRecoveryHandler);
router.get('/stale-references/diagnose', migrationController.diagnoseStaleReferences);
router.post('/stale-references/repair', migrationController.repairStaleReferences);
router.get('/templates/:category', migrationController.downloadTemplate);
router.get('/field-definitions/:category', migrationController.getFieldDefinitions);
router.get('/presets', migrationController.listPresets);
router.post('/presets', migrationController.savePreset);

router.get('/devices/capabilities', migrationController.listDeviceCapabilities);
router.post('/devices/:deviceId/discover', migrationController.requestDeviceDiscovery);
router.get('/devices/:deviceId/discovered-users', migrationController.getDeviceDiscoveredUsers);

router.post('/sessions', migrationController.createSession);
router.get('/sessions/:id', migrationController.getSession);
router.post('/sessions/:id/upload', migrationHeavyLimiter, upload.single('file'), migrationController.uploadSourceFile);
router.post('/sessions/:id/uploads', migrationHeavyLimiter, multiUpload.array('files', MAX_FILES_PER_UPLOAD), migrationController.uploadMultipleSourceFiles);
router.patch('/sessions/:id/sources/:sourceId/category', migrationController.updateSourceCategory);
router.delete('/sessions/:id/sources/:sourceId', migrationController.removeSourceFile);
router.post('/sessions/:id/restage', migrationController.restageSession);
router.get('/sessions/:id/plans', migrationController.getSessionPlans);
router.get('/sessions/:id/member-search', migrationController.searchSessionMembers);
router.get('/sessions/:id/staff-options', migrationController.getSessionStaffOptions);
router.get('/sessions/:id/errors.csv', migrationController.downloadErrorReport);
router.post('/sessions/:id/device-users', migrationController.importDeviceUsersToSession);
router.put('/sessions/:id/config', migrationController.updateMappingsAndConfig);
router.get('/sessions/:id/staging', migrationController.listStagingRecords);
router.get('/sessions/:id/member-preview', migrationController.getMemberCentricPreview);
router.get('/sessions/:id/staging/:recordId/detail', migrationController.getConflictDetail);
router.post('/sessions/:id/staging/:recordId/validate-identifier', migrationController.validateConflictIdentifier);
router.post('/sessions/:id/staging/:recordId/resolve', migrationController.resolveConflict);
router.post('/sessions/:id/staging/:recordId/undo', migrationController.undoConflictResolution);
router.post('/sessions/:id/staging/bulk-resolve', migrationController.bulkResolveConflicts);
router.post('/sessions/:id/preview', migrationController.generatePreview);
router.post('/sessions/:id/approve', migrationController.approveSession);
router.post('/sessions/:id/execute', migrationHeavyLimiter, migrationController.executeSession);
router.get('/sessions/:id/biometric-sync', migrationController.getBiometricSyncStatus);
router.get('/sessions/:id/biometric-sync/records', migrationController.listBiometricSyncRecords);
router.post('/sessions/:id/biometric-sync/retry', migrationController.retryBiometricSync);
router.get('/sessions/:id/failed-records', migrationController.listFailedRecords);
router.patch('/sessions/:id/failed-records/:recordId', migrationController.updateAndResolveFailedRecord);
router.post('/sessions/:id/retry-failed-imports', migrationController.retryFailedImports);
router.post('/sessions/:id/recover-staff', migrationController.recoverStaffMigration);
router.get('/sessions/:id/reconcile-source', migrationController.reconcileSourceToDatabase);
router.post('/sessions/:id/recover-missing-members', migrationController.recoverMissingMembers);
router.post('/sessions/:id/pause', migrationController.pauseSession);
router.post('/sessions/:id/cancel', migrationController.cancelSession);
router.delete('/sessions/:id', migrationController.deleteDraftSession);
router.get('/sessions/:id/rollback/preview', migrationController.previewRollback);
router.post('/sessions/:id/rollback', migrationController.executeRollback);
router.put('/sessions/:id/cutover', migrationController.updateCutoverChecklist);

module.exports = router;
