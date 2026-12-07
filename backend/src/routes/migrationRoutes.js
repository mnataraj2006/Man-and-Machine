const express = require('express');
const multer = require('multer');
const { protect, adminOnly } = require('../middleware/authMiddleware');
const migrationController = require('../controllers/migrationController');
const { MAX_FILE_BYTES } = require('../services/migrationParserService');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
});

router.use(protect);
router.use(adminOnly);

router.get('/overview', migrationController.getOverview);
router.get('/templates/:category', migrationController.downloadTemplate);
router.get('/presets', migrationController.listPresets);

router.get('/devices/capabilities', migrationController.listDeviceCapabilities);
router.post('/devices/:deviceId/discover', migrationController.requestDeviceDiscovery);
router.get('/devices/:deviceId/discovered-users', migrationController.getDeviceDiscoveredUsers);

router.post('/sessions', migrationController.createSession);
router.get('/sessions/:id', migrationController.getSession);
router.post('/sessions/:id/upload', upload.single('file'), migrationController.uploadSourceFile);
router.post('/sessions/:id/device-users', migrationController.importDeviceUsersToSession);
router.put('/sessions/:id/config', migrationController.updateMappingsAndConfig);
router.get('/sessions/:id/staging', migrationController.listStagingRecords);
router.post('/sessions/:id/staging/:recordId/resolve', migrationController.resolveConflict);
router.post('/sessions/:id/preview', migrationController.generatePreview);
router.post('/sessions/:id/approve', migrationController.approveSession);
router.post('/sessions/:id/execute', migrationController.executeSession);
router.post('/sessions/:id/pause', migrationController.pauseSession);
router.post('/sessions/:id/cancel', migrationController.cancelSession);
router.get('/sessions/:id/rollback/preview', migrationController.previewRollback);
router.post('/sessions/:id/rollback', migrationController.executeRollback);
router.put('/sessions/:id/cutover', migrationController.updateCutoverChecklist);

module.exports = router;
