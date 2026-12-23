const express = require('express');
const router = express.Router();
const platformController = require('../controllers/platformController');
const { protect } = require('../middleware/authMiddleware');
const { requirePlatformPermission } = require('../utils/platformPermissions');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');
const { ACTION_RISK_REGISTRY, issueStepUpToken, requireStepUp } = require('../services/stepUpAuthService');

const platformLoginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 25,
  keyPrefix: 'platform-login',
  message: 'Too many platform login attempts.',
});

// Dedicated Platform Login & Public Branding
router.post('/auth/login', platformLoginLimiter, platformController.login);
router.get('/branding/public', platformController.getPublicBranding);

// Protected Platform Control Center Routes
router.use(protect);
router.use(
  createRateLimiter({
    windowMs: 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 1000 : 150,
    keyPrefix: 'platform-api',
    message: 'Too many platform control center requests.',
  })
);

router.get('/auth/me', requirePlatformPermission(null), platformController.getMe);
router.post(
  '/auth/step-up',
  requirePlatformPermission(null),
  createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 500 : 15,
    keyPrefix: 'platform-step-up',
    message: 'Too many step-up verification attempts. Please wait before retrying.',
  }),
  async (req, res, next) => {
    try {
      const { action, targetId = '', mfaCode = '', recoveryCode = '', password = '' } = req.body || {};
      const result = await issueStepUpToken({
        userId: req.user._id,
        sessionId: req.user?.sessionId || req.headers['x-session-id'] || '',
        action,
        targetId,
        mfaCode,
        recoveryCode,
        password,
        req,
      });
      res.status(200).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  }
);
router.get('/security/action-risk-registry', requirePlatformPermission('VIEW_DASHBOARD'), (req, res) => {
  res.status(200).json({ success: true, actions: ACTION_RISK_REGISTRY });
});
router.get('/dashboard', requirePlatformPermission('VIEW_DASHBOARD'), platformController.getDashboard);
router.get('/dashboard/export-csv', requirePlatformPermission('EXPORT_REVENUE'), platformController.exportDashboardCsv);
router.get('/features', requirePlatformPermission('VIEW_DASHBOARD'), platformController.getFeatureCatalog);
router.put('/features/plan-matrix', requirePlatformPermission('MANAGE_PLANS'), platformController.bulkUpdatePlanMatrix);
router.get('/features/gyms', requirePlatformPermission('VIEW_DASHBOARD'), platformController.searchOverrideGyms);
router.get('/features/gyms/:tenantId', requirePlatformPermission('VIEW_DASHBOARD'), platformController.getTenantFeatureOverrides);
router.put('/features/gyms/:tenantId/overrides', requirePlatformPermission('MANAGE_SUBSCRIPTIONS'), requireStepUp('TENANT_FEATURE_OVERRIDE'), platformController.updateTenantFeatureOverride);
router.get('/features/:key', requirePlatformPermission('VIEW_DASHBOARD'), platformController.getFeatureDetail);
router.put('/features/:key', requirePlatformPermission('MANAGE_PLANS'), platformController.updateFeature);
router.patch('/features/:key/status', requirePlatformPermission('MANAGE_PLANS'), requireStepUp('FEATURE_STATUS_CHANGE'), platformController.updateFeatureStatus);

// Tenant Management
router.get('/tenants', requirePlatformPermission('MANAGE_TENANTS'), platformController.listTenants);
router.get('/tenants/export-csv', requirePlatformPermission('MANAGE_TENANTS'), platformController.exportTenantsCsv);
router.post('/tenants', requirePlatformPermission('MANAGE_TENANTS'), platformController.createTenant);
router.get('/tenants/:tenantId', requirePlatformPermission('MANAGE_TENANTS'), platformController.getTenantDetails);
router.put('/tenants/:tenantId', requirePlatformPermission('MANAGE_TENANTS'), platformController.updateTenant);
router.patch('/tenants/:tenantId/status', requirePlatformPermission('MANAGE_TENANTS'), requireStepUp('TENANT_STATUS_CHANGE'), platformController.updateTenantStatus);
router.post('/tenants/:tenantId/restore', requirePlatformPermission('MANAGE_TENANTS'), requireStepUp('TENANT_RESTORE'), platformController.restoreTenant);
router.post('/tenants/:tenantId/complete-onboarding', requirePlatformPermission('MANAGE_TENANTS'), platformController.completeTenantOnboarding);
router.post('/tenants/:tenantId/resend-invitation', requirePlatformPermission('MANAGE_TENANTS'), platformController.resendTenantInvitation);

// Central Billing & Revenue
router.get('/billing/payments', requirePlatformPermission('VIEW_BILLING'), platformController.listPayments);
router.get('/billing/invoices', requirePlatformPermission('VIEW_BILLING'), platformController.listInvoices);
router.get('/billing/invoices/:id/download', requirePlatformPermission('VIEW_BILLING'), platformController.downloadPlatformInvoice);
router.get('/billing/revenue-report', requirePlatformPermission('VIEW_BILLING'), platformController.getRevenueReport);
router.get('/billing/export-csv', requirePlatformPermission('EXPORT_REVENUE'), platformController.exportRevenueCsv);

// Global Biometric Fleet
router.get('/devices', requirePlatformPermission('VIEW_DEVICE_FLEET'), platformController.listDeviceFleet);
router.get('/devices/:id', requirePlatformPermission('VIEW_DEVICE_FLEET'), platformController.getDeviceDetail);
router.post('/devices/:id/commands', requirePlatformPermission('MANAGE_DEVICE_FLEET'), platformController.queueDeviceCommand);
router.post('/devices/:id/enable', requirePlatformPermission('MANAGE_DEVICE_FLEET'), platformController.enableDevice);
router.post('/devices/:id/disable', requirePlatformPermission('MANAGE_DEVICE_FLEET'), requireStepUp('DEVICE_DISABLE'), platformController.disableDevice);
router.post('/commands/:id/retry', requirePlatformPermission('MANAGE_DEVICE_FLEET'), requireStepUp('FAILED_JOB_RETRY'), platformController.retryDeviceCommand);
router.post('/bridges/:id/revoke', requirePlatformPermission('MANAGE_DEVICE_FLEET'), requireStepUp('BRIDGE_CREDENTIAL_REVOKE'), platformController.revokeBridge);

// Support Tickets
router.get('/support/tickets', requirePlatformPermission('MANAGE_SUPPORT'), platformController.listSupportTickets);
router.post('/support/tickets', requirePlatformPermission('MANAGE_SUPPORT'), platformController.createSupportTicket);
router.post('/support/tickets/:id/reply', requirePlatformPermission('MANAGE_SUPPORT'), platformController.replySupportTicket);
router.patch('/support/tickets/:id', requirePlatformPermission('MANAGE_SUPPORT'), platformController.updateSupportTicket);

// Controlled Support Access
router.post('/support-access/start', requirePlatformPermission('SUPPORT_ACCESS'), platformController.startSupportAccess);
router.post('/support-access/:id/revoke', requirePlatformPermission('SUPPORT_ACCESS'), platformController.revokeSupportAccess);
router.get('/support-access/active', requirePlatformPermission('SUPPORT_ACCESS'), platformController.listActiveSupportAccess);
router.get('/support-access/:id/snapshot', requirePlatformPermission('SUPPORT_ACCESS'), platformController.getSupportAccessSnapshot);

// Platform Users & Session / MFA Governance
router.get('/users', requirePlatformPermission('MANAGE_PLATFORM_USERS'), platformController.listPlatformUsers);
router.post('/users', requirePlatformPermission('MANAGE_PLATFORM_USERS'), requireStepUp('PLATFORM_USER_PRIVILEGE_CHANGE'), platformController.createPlatformUser);
router.patch('/users/:id', requirePlatformPermission('MANAGE_PLATFORM_USERS'), requireStepUp('PLATFORM_USER_PRIVILEGE_CHANGE'), platformController.updatePlatformUser);
router.get('/users/:id/sessions', requirePlatformPermission('MANAGE_PLATFORM_USERS'), platformController.listUserSessions);
router.post('/users/:id/revoke-sessions', requirePlatformPermission('MANAGE_PLATFORM_USERS'), requireStepUp('SESSION_REVOKE'), platformController.revokeUserSessions);
router.post('/users/:id/reset-mfa', requirePlatformPermission('MANAGE_PLATFORM_USERS'), requireStepUp('PLATFORM_USER_MFA_RESET'), platformController.resetUserMfa);
router.post('/tenants/:tenantId/users/:id/revoke-sessions', requirePlatformPermission('MANAGE_TENANTS'), requireStepUp('SESSION_REVOKE'), platformController.revokeUserSessions);

// Onboarding Overview
router.get('/onboarding', requirePlatformPermission('VIEW_DASHBOARD'), platformController.getOnboardingOverview);
router.post('/onboarding/:id/retry', requirePlatformPermission('MANAGE_TENANTS'), platformController.retryOnboarding);

// Announcements
router.get('/announcements', requirePlatformPermission('SEND_ANNOUNCEMENTS'), platformController.listAnnouncements);
router.post('/announcements', requirePlatformPermission('SEND_ANNOUNCEMENTS'), platformController.sendAnnouncement);
router.put('/announcements/:id', requirePlatformPermission('SEND_ANNOUNCEMENTS'), platformController.updateAnnouncement);
router.post('/announcements/:id/publish', requirePlatformPermission('SEND_ANNOUNCEMENTS'), platformController.publishAnnouncement);
router.post('/announcements/:id/cancel', requirePlatformPermission('SEND_ANNOUNCEMENTS'), platformController.cancelAnnouncement);
router.post('/announcements/:id/duplicate', requirePlatformPermission('SEND_ANNOUNCEMENTS'), platformController.duplicateAnnouncement);
router.post('/announcements/:id/archive', requirePlatformPermission('SEND_ANNOUNCEMENTS'), platformController.archiveAnnouncement);
router.post('/announcements/:id/restore', requirePlatformPermission('SEND_ANNOUNCEMENTS'), platformController.restoreAnnouncement);
router.delete('/announcements/:id', requirePlatformPermission('SEND_ANNOUNCEMENTS'), platformController.deleteAnnouncement);

// Audit Logs, Security Activity, Retention, System Health, Backups & Settings
router.get('/audit-logs', requirePlatformPermission('VIEW_AUDIT_LOGS'), platformController.listAuditLogs);
router.get('/audit-logs/export-csv', requirePlatformPermission('VIEW_AUDIT_LOGS'), platformController.exportAuditLogsCsv);
router.get('/security-activity', requirePlatformPermission('VIEW_AUDIT_LOGS'), platformController.listSecurityActivity);
router.get('/security-activity/export-csv', requirePlatformPermission('VIEW_AUDIT_LOGS'), platformController.exportSecurityActivityCsv);
router.get('/retention', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.getRetentionPlan);
router.post('/retention/dry-run', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.runRetentionDryRun);
router.post('/retention/run', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), requireStepUp('RETENTION_EXECUTE'), platformController.executeRetentionCleanup);
router.get('/health', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.getSystemHealth);
router.get('/queues/health', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.getQueuesHealth);
router.get('/queues/:queueName/failed', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.listQueueFailedJobs);
router.post('/queues/:queueName/failed/retry-bulk', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.retryQueueFailedJobsBulk);
router.post('/queues/:queueName/failed/:jobId/retry', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.retryQueueFailedJob);

// Phase 4: Historical Metrics, Outbox, Migrations, Diagnostics, Comms, Webhooks, Alerts & Incidents
router.get('/metrics/history', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.getHistoricalMetrics);
router.get('/outbox', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.listOutboxOperations);
router.post('/outbox/:id/retry', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.retryOutboxDeadLetter);
router.get('/migrations', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.listPlatformMigrations);
router.get('/migrations/:id/failures', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.getMigrationFailureSummary);
router.post('/migrations/:id/retry', requirePlatformPermission('MANAGE_TENANTS'), platformController.retryMigrationSession);
router.post('/migrations/:id/cancel', requirePlatformPermission('MANAGE_TENANTS'), platformController.cancelMigrationSession);
router.get('/devices/:id/diagnostics', requirePlatformPermission('VIEW_DEVICE_FLEET'), platformController.getDeviceDiagnostics);
router.get('/communications/health', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.getCommunicationHealth);
router.get('/billing/webhook-health', requirePlatformPermission('VIEW_BILLING'), platformController.getPaymentWebhookHealth);
router.post('/billing/payments/:id/reconcile-refund', requirePlatformPermission('MANAGE_REFUNDS'), requireStepUp('REFUND_RECONCILE'), platformController.reconcilePendingRefund);
router.post('/billing/webhooks/:id/replay', requirePlatformPermission('MANAGE_REFUNDS'), requireStepUp('WEBHOOK_REPLAY'), platformController.replayFailedWebhook);
router.get('/alerts', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.listOperationalAlerts);
router.post('/alerts/:id/acknowledge', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.acknowledgeOperationalAlert);
router.get('/incidents', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.listOperationalIncidents);
router.post('/incidents', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.createOperationalIncident);
router.patch('/incidents/:id', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.updateOperationalIncident);
router.post('/maintenance/legacy-invoice-sync', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), requireStepUp('LEGACY_INVOICE_MAINTENANCE'), platformController.runLegacyInvoiceMaintenance);
router.get('/backups', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.getBackupStatus);
router.post('/backups/run', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.runBackupNow);
router.post('/backups/:backupId/verify-restore', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), requireStepUp('BACKUP_RESTORE_VERIFY'), platformController.verifyBackupRestore);
router.get('/settings', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.getPlatformSettings);
router.put('/settings', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), requireStepUp('PLATFORM_SETTINGS_UPDATE'), platformController.updatePlatformSettings);
router.post('/settings/test-integration', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.testPlatformIntegration);
router.get('/settings/history', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.getPlatformSettingsHistory);
router.get('/settings/payment-config', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.getPaymentConfiguration);
router.post('/settings/sandbox-testers', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.manageSandboxTesters);

module.exports = router;
