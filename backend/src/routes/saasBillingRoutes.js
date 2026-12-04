const express = require('express');
const router = express.Router();
const saasBillingController = require('../controllers/saasBillingController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { requirePlatformPermission } = require('../utils/platformPermissions');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

// Public SaaS Payment Webhook (authenticated via HMAC signature on rawBody)
router.post('/webhook', saasBillingController.handlePaymentWebhook);

// Publicly viewable SaaS plans & paid gym registration flow
const publicRegLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  keyPrefix: 'public-gym-reg',
  message: 'Too many registration requests. Please try again shortly.',
});

router.get('/plans', saasBillingController.getPublicPlans);
router.post('/public/register/quote', publicRegLimiter, saasBillingController.getPublicRegistrationQuote);
router.post('/public/register/initiate', publicRegLimiter, saasBillingController.initiatePublicRegistration);
router.post('/public/register/verify', publicRegLimiter, saasBillingController.verifyPublicRegistrationPayment);
router.post('/public/register/sandbox-complete', publicRegLimiter, saasBillingController.completeSandboxPublicRegistration);
router.post('/public/register/cancel', publicRegLimiter, saasBillingController.cancelPublicRegistrationPayment);

// Authenticated routes
router.use(protect);
router.use(
  createRateLimiter({
    windowMs: 60 * 1000,
    max: 120,
    keyPrefix: 'saas-billing',
    message: 'Too many billing requests. Please slow down.',
  })
);

// Tenant Owner Billing Portal (ADMIN only)
router.get('/overview', authorize('ADMIN'), saasBillingController.getBillingOverview);
router.post('/trial/start', authorize('ADMIN'), saasBillingController.startTrial);
router.post('/checkout/order', authorize('ADMIN'), saasBillingController.createCheckoutOrder);
router.post('/checkout/verify', authorize('ADMIN'), saasBillingController.verifyCheckoutPayment);
router.post('/plan-change', authorize('ADMIN'), saasBillingController.requestPlanChange);
router.post('/cancel', authorize('ADMIN'), saasBillingController.cancelMySubscription);
router.get('/invoices/:id', authorize('ADMIN'), saasBillingController.getInvoice);
router.get('/invoices/:id/download', authorize('ADMIN'), saasBillingController.downloadInvoice);

// Platform Administration (Platform RBAC)
router.get('/platform/analytics', requirePlatformPermission('VIEW_BILLING'), saasBillingController.getPlatformAnalytics);
router.get('/platform/tenants', requirePlatformPermission('MANAGE_TENANTS'), saasBillingController.listPlatformTenants);
router.get('/platform/plans', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.listAllPlans);
router.post('/platform/plans/validate-features', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.validateFeatures);
router.get('/platform/plans/:id', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.getPlanDetails);
router.get('/platform/plans/:id/versions', requirePlatformPermission('MANAGE_PLANS'), saasBillingController.getPlanVersions);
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
