const express = require('express');
const router = express.Router();
const smsController = require('../controllers/smsController');
const { requireTenantPermission } = require('../utils/tenantPermissions');
const { requireFeature } = require('../services/saasUsageEntitlementService');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const commsActionLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 20,
  keyPrefix: 'comms-action',
  message: 'Too many communication test or scheduler requests. Please wait a minute.',
  keyGenerator: (req, ip) => (req.user?._id ? String(req.user._id) : ip),
});

// Protected by protect + authorizeTenantAdminPortal in adminRoutes.js
router.get('/settings', requireTenantPermission('settings.manage'), smsController.getSmsSettings);
router.put('/settings', requireTenantPermission('settings.manage'), smsController.updateSmsSettings);
router.get('/templates', requireTenantPermission('settings.manage'), smsController.listSmsTemplates);
router.put('/templates/:key', requireTenantPermission('settings.manage'), smsController.updateSmsTemplate);
router.get('/logs', requireTenantPermission('settings.manage'), smsController.listSmsLogs);
router.post('/scheduler/run', requireTenantPermission('settings.manage'), commsActionLimiter, smsController.runScheduledPassNow);
router.post('/dlr', requireTenantPermission('settings.manage'), smsController.handleDeliveryReceipt);
router.post('/test', requireFeature('SMS_NOTIFICATIONS'), requireTenantPermission('settings.manage'), commsActionLimiter, smsController.sendTestSms);

// Email Templates, Logs, SMTP Test & Delivery Receipts
router.get('/email/templates', requireTenantPermission('settings.manage'), smsController.listEmailTemplates);
router.put('/email/templates/:key', requireTenantPermission('settings.manage'), smsController.updateEmailTemplate);
router.post('/email/templates/:key/preview', requireTenantPermission('settings.manage'), smsController.previewEmailTemplate);
router.get('/email/logs', requireTenantPermission('settings.manage'), smsController.listEmailLogs);
router.get('/email/logs/:id', requireTenantPermission('settings.manage'), smsController.getEmailLogById);
router.post('/email/test-connection', requireTenantPermission('settings.manage'), commsActionLimiter, smsController.testSmtpConnection);
router.post('/email/send-test', requireFeature('EMAIL_NOTIFICATIONS'), requireTenantPermission('settings.manage'), commsActionLimiter, smsController.sendTestEmail);
router.post('/email/dlr', requireTenantPermission('settings.manage'), smsController.handleEmailDeliveryReceipt);

module.exports = router;
