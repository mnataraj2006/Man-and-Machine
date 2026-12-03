const express = require('express');
const router = express.Router();
const platformController = require('../controllers/platformController');
const { protect } = require('../middleware/authMiddleware');
const { requirePlatformPermission } = require('../utils/platformPermissions');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const platformLoginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  keyPrefix: 'platform-login',
  message: 'Too many platform login attempts.',
});

// Dedicated Platform Login
router.post('/auth/login', platformLoginLimiter, platformController.login);

// Protected Platform Control Center Routes
router.use(protect);
router.use(
  createRateLimiter({
    windowMs: 60 * 1000,
    max: 150,
    keyPrefix: 'platform-api',
    message: 'Too many platform control center requests.',
  })
);

router.get('/auth/me', requirePlatformPermission(null), platformController.getMe);
router.get('/dashboard', requirePlatformPermission('VIEW_DASHBOARD'), platformController.getDashboard);
router.get('/features', requirePlatformPermission('VIEW_DASHBOARD'), platformController.getFeatureCatalog);

// Tenant Management
router.get('/tenants', requirePlatformPermission('MANAGE_TENANTS'), platformController.listTenants);
router.get('/tenants/:tenantId', requirePlatformPermission('MANAGE_TENANTS'), platformController.getTenantDetails);
router.patch('/tenants/:tenantId/status', requirePlatformPermission('MANAGE_TENANTS'), platformController.updateTenantStatus);

// Central Billing & Revenue
router.get('/billing/payments', requirePlatformPermission('VIEW_BILLING'), platformController.listPayments);
router.get('/billing/invoices', requirePlatformPermission('VIEW_BILLING'), platformController.listInvoices);
router.get('/billing/revenue-report', requirePlatformPermission('VIEW_BILLING'), platformController.getRevenueReport);
router.get('/billing/export-csv', requirePlatformPermission('EXPORT_REVENUE'), platformController.exportRevenueCsv);

// Global Biometric Fleet
router.get('/devices', requirePlatformPermission('VIEW_DEVICE_FLEET'), platformController.listDeviceFleet);
router.post('/devices/:id/disable', requirePlatformPermission('MANAGE_DEVICE_FLEET'), platformController.disableDevice);
router.post('/bridges/:id/revoke', requirePlatformPermission('MANAGE_DEVICE_FLEET'), platformController.revokeBridge);

// Support Tickets
router.get('/support/tickets', requirePlatformPermission('MANAGE_SUPPORT'), platformController.listSupportTickets);
router.post('/support/tickets/:id/reply', requirePlatformPermission('MANAGE_SUPPORT'), platformController.replySupportTicket);
router.patch('/support/tickets/:id', requirePlatformPermission('MANAGE_SUPPORT'), platformController.updateSupportTicket);

// Controlled Support Access
router.post('/support-access/start', requirePlatformPermission('SUPPORT_ACCESS'), platformController.startSupportAccess);
router.post('/support-access/:id/revoke', requirePlatformPermission('SUPPORT_ACCESS'), platformController.revokeSupportAccess);
router.get('/support-access/active', requirePlatformPermission('SUPPORT_ACCESS'), platformController.listActiveSupportAccess);

// Platform Users
router.get('/users', requirePlatformPermission('MANAGE_PLATFORM_USERS'), platformController.listPlatformUsers);
router.post('/users', requirePlatformPermission('MANAGE_PLATFORM_USERS'), platformController.createPlatformUser);
router.patch('/users/:id', requirePlatformPermission('MANAGE_PLATFORM_USERS'), platformController.updatePlatformUser);

// Onboarding Overview
router.get('/onboarding', requirePlatformPermission('VIEW_DASHBOARD'), platformController.getOnboardingOverview);

// Announcements
router.get('/announcements', requirePlatformPermission('SEND_ANNOUNCEMENTS'), platformController.listAnnouncements);
router.post('/announcements', requirePlatformPermission('SEND_ANNOUNCEMENTS'), platformController.sendAnnouncement);

// Audit Logs & System Health & Backups & Settings
router.get('/audit-logs', requirePlatformPermission('VIEW_AUDIT_LOGS'), platformController.listAuditLogs);
router.get('/health', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.getSystemHealth);
router.get('/backups', requirePlatformPermission('VIEW_SYSTEM_HEALTH'), platformController.getBackupStatus);
router.post('/backups/run', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.runBackupNow);
router.get('/settings', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.getPlatformSettings);
router.put('/settings', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), platformController.updatePlatformSettings);

module.exports = router;
