const express = require('express');
const router = express.Router();
const saasBillingController = require('../controllers/saasBillingController');
const { protect, authorize, authorizeTenantAdminPortal } = require('../middleware/authMiddleware');
const { requirePlatformPermission } = require('../utils/platformPermissions');
const { requireTenantPermission } = require('../utils/tenantPermissions');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

// Public SaaS Payment Webhook (authenticated via HMAC signature on rawBody)
router.post('/webhook', saasBillingController.handlePaymentWebhook);

// Publicly viewable SaaS plans & paid gym registration flow
const publicRegLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 60,
  keyPrefix: 'public-gym-reg',
  message: 'Too many registration requests. Please try again shortly.',
});

const sandboxCompleteLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 500 : 15,
  keyPrefix: 'public-sandbox-complete',
  message: 'Too many sandbox payment attempts. Please try again later.',
});

router.get('/plans', saasBillingController.getPublicPlans);
router.post('/public/register/quote', publicRegLimiter, saasBillingController.getPublicRegistrationQuote);
router.post('/public/register/initiate', publicRegLimiter, saasBillingController.initiatePublicRegistration);
router.post('/public/register/verify', publicRegLimiter, saasBillingController.verifyPublicRegistrationPayment);
router.post('/public/register/sandbox-complete', sandboxCompleteLimiter, saasBillingController.completeSandboxPublicRegistration);
router.post('/public/register/cancel', publicRegLimiter, saasBillingController.cancelPublicRegistrationPayment);

// Authenticated routes
router.use(protect);
router.use(
  createRateLimiter({
    windowMs: 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 1000 : 120,
    keyPrefix: 'saas-billing',
    message: 'Too many billing requests. Please slow down.',
  })
);

// Tenant Owner Billing Portal (ADMIN only)
const requireBillingManage = [
  authorizeTenantAdminPortal('GYM_OWNER', 'GYM_ADMIN', 'ADMIN'),
  requireTenantPermission('subscription.manage'),
];

router.get('/overview', ...requireBillingManage, saasBillingController.getBillingOverview);
router.post('/trial/start', ...requireBillingManage, saasBillingController.startTrial);
router.post('/checkout/order', ...requireBillingManage, saasBillingController.createCheckoutOrder);
router.post('/checkout/verify', ...requireBillingManage, saasBillingController.verifyCheckoutPayment);
router.post('/checkout/sandbox-complete', ...requireBillingManage, saasBillingController.completeSandboxPayment);
router.post('/plan-change/preview', ...requireBillingManage, saasBillingController.previewPlanChange);
router.post('/plan-change', ...requireBillingManage, saasBillingController.requestPlanChange);
router.post('/withdraw-scheduled', ...requireBillingManage, saasBillingController.withdrawScheduledChanges);
router.put('/profile', ...requireBillingManage, saasBillingController.updateBillingProfile);
router.post('/cancel', ...requireBillingManage, saasBillingController.cancelMySubscription);
router.get('/invoices/:id', ...requireBillingManage, saasBillingController.getInvoice);
router.get('/invoices/:id/download', ...requireBillingManage, saasBillingController.downloadInvoice);

// Platform Administration (Platform RBAC)
router.get('/platform/analytics', requirePlatformPermission('VIEW_BILLING'), saasBillingController.getPlatformAnalytics);
router.get('/platform/tenants', requirePlatformPermission('MANAGE_TENANTS'), saasBillingController.listPlatformTenants);
router.get('/platform/plans', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.listAllPlans);
router.post('/platform/plans/validate-features', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.validateFeatures);
router.get('/platform/plans/:id', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.getPlanDetails);
router.get('/platform/plans/:id/versions', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.getPlanVersions);
router.post('/platform/plans/:id/versions/:version/restore', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.restorePlanVersion);
router.post('/platform/plans', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.createPlan);
router.put('/platform/plans/:id', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.updatePlan);
router.post('/platform/plans/:id/duplicate', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.duplicatePlan);
router.post('/platform/plans/:id/preview-changes', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.previewPlanChanges);
router.patch('/platform/plans/:id/status', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.updatePlanStatus);
router.delete('/platform/plans/:id', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.deletePlan);
router.post('/platform/tenants/:tenantId/assign-plan', requirePlatformPermission('MANAGE_SUBSCRIPTIONS'), saasBillingController.assignPlan);
router.post('/platform/subscriptions/:id/extend-trial', requirePlatformPermission('MANAGE_SUBSCRIPTIONS'), saasBillingController.extendTrial);
router.post('/platform/subscriptions/:id/suspend', requirePlatformPermission('MANAGE_SUBSCRIPTIONS'), saasBillingController.suspendSubscription);
router.post('/platform/subscriptions/:id/reactivate', requirePlatformPermission('MANAGE_SUBSCRIPTIONS'), saasBillingController.reactivateSubscription);
router.post('/platform/payments/:id/refund', requirePlatformPermission('MANAGE_REFUNDS'), saasBillingController.refundPayment);
router.get('/platform/config', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), saasBillingController.getPlatformBillingConfig);
router.put('/platform/config', requirePlatformPermission('MANAGE_PLATFORM_SETTINGS'), saasBillingController.updatePlatformBillingConfig);

module.exports = router;
