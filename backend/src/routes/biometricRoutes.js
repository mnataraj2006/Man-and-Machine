const express = require('express');
const router = express.Router();
const biometricController = require('../controllers/biometricController');
const accessControllerController = require('../controllers/accessControllerController');
const bridgeController = require('../controllers/bridgeController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { requirePlatformPermission } = require('../utils/platformPermissions');
const { requireFeature } = require('../services/saasUsageEntitlementService');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

router.use(
  createRateLimiter({
    windowMs: 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 1000 : 120,
    keyPrefix: 'bio-admin',
    message: 'Too many biometric management requests. Please slow down.',
  })
);

// Platform-level fleet health (no biometric templates or credentials exposed)
router.get('/platform/fleet', protect, requirePlatformPermission('VIEW_DEVICE_FLEET'), bridgeController.getPlatformFleet);

router.use(protect, authorize('GYM_OWNER', 'GYM_ADMIN', 'ADMIN'), requireFeature('BIOMETRIC_INTEGRATION'));

// Supported device catalog & setup guides
router.get('/supported-models', biometricController.getSupportedModels);
router.get('/setup-guide', biometricController.getSetupGuide);
router.get('/setup-context', biometricController.getSetupContext);
router.get('/pending-devices', biometricController.listPendingDevices);
router.post('/pending-devices/:id/dismiss', biometricController.dismissPendingDevice);
router.post('/devices/register-assisted', biometricController.registerDeviceAssisted);
router.post('/devices/:id/verify-setup', biometricController.verifyDeviceSetup);

// Bridge Registration, Pairing & GymOS Connect Release
router.get('/gymos-connect/release', bridgeController.getGymOsConnectRelease);
router.get('/gymos-connect/download', bridgeController.downloadGymOsConnectInstaller);
router.get('/gymos-connect/manual', bridgeController.downloadGymOsConnectManual);
router.get('/gymos-connect/quick-start', bridgeController.downloadGymOsConnectQuickStart);
router.get('/bridges/pairing-codes', bridgeController.listPairingCodes);
router.post('/bridges/pairing-codes', bridgeController.createPairingCode);
router.post('/bridges/pairing-codes/:id/cancel', bridgeController.cancelPairingCode);
router.get('/bridges', bridgeController.listBridges);
router.post('/bridges', bridgeController.registerBridge);
router.post('/bridges/:id/replace', bridgeController.startReplaceBridge);
router.post('/bridges/:id/rotate', bridgeController.rotateCredential);
router.post('/bridges/:id/revoke', bridgeController.revokeBridge);
router.put('/bridges/:id/reassign', bridgeController.reassignBridge);
router.get('/bridges/:id/installer-bundle', bridgeController.getInstallerBundle);

router.get('/devices', biometricController.getDevices);
router.post('/devices', biometricController.registerDevice);
router.get('/devices/:id', biometricController.getDeviceDetails);
router.get('/devices/:id/health', biometricController.getDeviceHealth);
router.patch('/devices/:id/onboarding', biometricController.saveOnboardingStep);
router.post('/devices/:id/activate', biometricController.activateDevice);
router.put('/devices/:id', biometricController.updateDevice);
router.get('/devices/:id/delete-preview', biometricController.getDeviceDeletePreview);
router.delete('/devices/:id', biometricController.deleteDevice);
router.get('/devices/:id/replace-preview', biometricController.getDeviceReplacePreview);
router.post('/devices/:id/replace', biometricController.replaceDevice);
router.get('/devices/:id/mappings', biometricController.getDeviceMappings);
router.post('/devices/:id/mappings/reconcile', biometricController.reconcileDeviceMappings);
router.get('/devices/:id/logs', biometricController.getDeviceLogs);
router.patch('/devices/:id/toggle', biometricController.toggleDevice);
router.post('/devices/:id/test-connection', biometricController.testConnection);
router.post('/devices/:id/sync', biometricController.syncDevice);

router.post('/mappings', biometricController.mapUser);
router.delete('/mappings/:id', biometricController.unmapUser);

router.get('/attendance', biometricController.getAttendance);
router.get('/clients/:clientId/logs', biometricController.getClientBiometricLogs);

// Enrollment & Migration endpoints
router.get('/enrollments/overview', biometricController.getEnrollmentOverview);
router.get('/enrollments', biometricController.listEnrollments);
router.get('/enrollments/:id', biometricController.getEnrollmentDetails);
router.post('/enrollments/manual', biometricController.completeManualEnrollment);
router.post('/enrollments/physical-request', biometricController.initiatePhysicalEnrollment);
router.post('/enrollments/:id/manual-complete', biometricController.completeManualEnrollment);
router.post('/enrollments/:id/confirm-face', biometricController.confirmPhysicalFaceEnrollment);
router.post('/enrollments/:id/remote-enroll', biometricController.initiateRemoteEnrollment);
router.post('/enrollments/remote-enroll', biometricController.initiateRemoteEnrollment);
router.post('/enrollments/:id/approve', biometricController.approveEnrollment);
router.post('/enrollments/:id/reject', biometricController.rejectEnrollment);
router.post('/enrollments/:id/retry-sync', biometricController.retryEnrollmentSync);
router.post('/enrollments/verify', biometricController.verifyEnrollmentStatus);
router.post('/enrollments/verify-bulk', biometricController.bulkVerifyEnrollmentStatus);
router.post('/enrollments/staff/start', biometricController.startStaffEnrollment);
router.post('/enrollments/staff/cancel', biometricController.cancelStaffEnrollment);
router.get('/enrollments/staff/:subjectType/:subjectId', biometricController.getStaffBiometricStatus);
router.post('/migration/analyze', biometricController.analyzeMigration);
router.get('/migration/preview', biometricController.getMigrationPreview);
router.post('/migration/bulk-map', biometricController.bulkMapMigration);

router.get('/devices/:id/commands', biometricController.getDeviceCommands);
router.post('/devices/:id/commands', biometricController.queueDeviceCommand);
router.post('/devices/:id/reconcile-queue', biometricController.reconcileDeviceQueue);
router.post('/commands/:commandId/cancel', biometricController.cancelDeviceCommand);

// Real-Time Biometric Command Center (remote monitoring, queue optimization & quarantine management)
router.get('/command-center/overview', biometricController.getCommandCenterOverviewHandler);
router.get('/command-center/commands', biometricController.listCommandCenterCommandsHandler);
router.get('/command-center/commands/:id', biometricController.getCommandCenterDetailHandler);
router.get('/command-center/quarantine', biometricController.listCommandCenterQuarantineHandler);
router.get('/command-center/optimize-preview', biometricController.previewCommandCenterOptimizationHandler);
router.post('/command-center/reconcile-queue', biometricController.reconcileCommandCenterQueueHandler);
router.post('/command-center/commands/retry', biometricController.retryCommandCenterCommandsHandler);
router.post('/command-center/commands/cancel', biometricController.cancelCommandCenterCommandsHandler);
router.post('/command-center/quarantine/reconcile', biometricController.reconcileCommandCenterQuarantineHandler);
router.get('/command-center/quarantine/inventory-preview', biometricController.previewInventoryQuarantineHandler);
router.post('/command-center/quarantine/inventory-reconcile', biometricController.applyInventoryQuarantineHandler);
router.post('/command-center/devices/:id/queue-state', biometricController.setCommandCenterQueuePausedHandler);
router.post('/command-center/devices/:id/users/action', biometricController.executeCommandCenterDeviceUsersActionHandler);
router.get('/command-center/devices/:id/full-sync/preview', biometricController.previewCommandCenterFullSyncHandler);
router.post('/command-center/devices/:id/full-sync/apply', biometricController.applyCommandCenterFullSyncHandler);
router.post('/command-center/devices/:id/resolve-conflict', biometricController.resolveCommandCenterIdentityConflictHandler);
router.get('/failed-deletions', biometricController.listFailedEmployeeDeletionsHandler);
router.post('/failed-deletions/retry', biometricController.retryFailedEmployeeDeletionsHandler);
router.get('/devices/:id/users', biometricController.getReconciledDeviceUsersHandler);
router.post('/devices/:id/users/fetch', biometricController.fetchFreshDeviceUsersHandler);
router.post('/devices/:id/users/delete', biometricController.deletePhysicalDeviceUsersHandler);
router.get('/devices/:id/access-sync', biometricController.getDeviceAccessSyncStatus);
router.post('/devices/:id/access-sync/reconcile', biometricController.reconcileDeviceAccess);
router.post('/devices/:id/verify-hardware-relay', biometricController.verifyHardwareRelay);

// Universal Physical Access Controllers
router.get('/access-controllers', accessControllerController.listControllers);
router.post('/access-controllers', accessControllerController.registerController);
router.put('/access-controllers/:id', accessControllerController.updateController);
router.patch('/access-controllers/:id/toggle', accessControllerController.toggleController);
router.post('/access-controllers/:id/test-connection', accessControllerController.testControllerConnection);
router.post('/access-controllers/:id/authorize', accessControllerController.authorizeControllerAccess);
router.get('/access-controllers/:id/events', accessControllerController.listControllerEvents);

module.exports = router;
