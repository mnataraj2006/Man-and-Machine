const saasSubscriptionService = require('../services/saasSubscriptionService');
const entitlementService = require('../services/saasUsageEntitlementService');
const publicGymRegistrationService = require('../services/publicGymRegistrationService');
const SaasBillingConfig = require('../models/SaasBillingConfig');

const getTenantIdFromReq = (req) => req.tenantId || req.user?.tenantId?._id || req.user?.tenantId || null;

// ─── Tenant Owner Billing Portal ─────────────────────────────────────────────

const getBillingOverview = async (req, res, next) => {
  try {
    const tenantId = getTenantIdFromReq(req);
    const data = await saasSubscriptionService.getTenantBillingOverview(tenantId);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const getPublicPlans = async (req, res, next) => {
  try {
    const paymentGateway = require('../services/saasPaymentGatewayService');
    const [plans, registry] = await Promise.all([
      saasSubscriptionService.listPlans({ publicOnly: true }),
      entitlementService.getFeatureRegistryList(),
    ]);
    const featureCatalog = registry
      .filter((f) => f.supportedByCode !== false && f.isActive !== false)
      .map((f) => ({
        key: f.key,
        displayName: f.displayName,
        description: f.description,
        category: f.category,
        configType: f.configType,
        dependsOn: f.dependsOn || [],
      }));
    res.status(200).json({
      success: true,
      plans,
      featureCatalog,
      paymentConfig: {
        mode: paymentGateway.getPaymentMode(),
        provider: paymentGateway.getConfiguredProvider(),
        sandboxTestingEnabled: paymentGateway.isSandboxPaymentsAllowed(),
      },
    });
  } catch (err) {
    next(err);
  }
};

const startTrial = async (req, res, next) => {
  try {
    const tenantId = getTenantIdFromReq(req);
    const subscription = await saasSubscriptionService.startTrialForTenant(
      tenantId,
      req.body?.planId || req.body?.planCode || null,
      { actorUserId: req.user?._id || null }
    );
    res.status(201).json({ success: true, subscription });
  } catch (err) {
    next(err);
  }
};

const createCheckoutOrder = async (req, res, next) => {
  try {
    const tenantId = getTenantIdFromReq(req);
    const result = await saasSubscriptionService.createBillingCheckoutOrder(
      tenantId,
      { planId: req.body?.planId, billingInterval: req.body?.billingInterval },
      req.user
    );
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const verifyCheckoutPayment = async (req, res, next) => {
  try {
    const tenantId = getTenantIdFromReq(req);
    const result = await saasSubscriptionService.verifyAndCapturePayment(
      tenantId,
      {
        orderId: req.body?.orderId,
        paymentId: req.body?.paymentId,
        signature: req.body?.signature,
      },
      req.user
    );
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const requestPlanChange = async (req, res, next) => {
  try {
    const tenantId = getTenantIdFromReq(req);
    const result = await saasSubscriptionService.requestPlanChange(
      tenantId,
      {
        targetPlanId: req.body?.targetPlanId,
        billingInterval: req.body?.billingInterval,
        mode: req.body?.mode,
      },
      req.user
    );
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const cancelMySubscription = async (req, res, next) => {
  try {
    const tenantId = getTenantIdFromReq(req);
    const subscription = await saasSubscriptionService.cancelSubscription(
      tenantId,
      { immediate: Boolean(req.body?.immediate), reason: req.body?.reason || '' },
      req.user
    );
    res.status(200).json({ success: true, subscription });
  } catch (err) {
    next(err);
  }
};

const getInvoice = async (req, res, next) => {
  try {
    const tenantId = getTenantIdFromReq(req);
    const invoice = await saasSubscriptionService.getTenantInvoiceById(tenantId, req.params.id);
    res.status(200).json({ success: true, invoice });
  } catch (err) {
    next(err);
  }
};

const downloadInvoice = async (req, res, next) => {
  try {
    const tenantId = getTenantIdFromReq(req);
    const inv = await saasSubscriptionService.getTenantInvoiceById(tenantId, req.params.id);
    const isSandboxInvoice = Boolean(inv.isTestInvoice || inv.environment === 'SANDBOX');
    const sandboxBanner = isSandboxInvoice
      ? `<div style="background:#FEF3F2;border:1px solid #FECDCA;color:#B42318;padding:10px 14px;border-radius:6px;margin-bottom:16px;font-weight:600;">SANDBOX TEST RECEIPT — NO REAL PAYMENT WAS CHARGED. NOT A VALID TAX INVOICE.</div>`
      : '';
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${inv.invoiceNumber}</title>
<style>body{font-family:sans-serif;max-width:760px;margin:40px auto;color:#111}h1{margin:0}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{border-bottom:1px solid #ddd;padding:10px;text-align:left}.right{text-align:right}</style></head>
<body>${sandboxBanner}<h1>${inv.sellerInfo?.legalName || 'Man & Machine Fitness SaaS'}</h1>
<p>Invoice: <strong>${inv.invoiceNumber}</strong> | Status: <strong>${inv.status}</strong>${isSandboxInvoice ? ' (SANDBOX TEST)' : ''} | Date: ${new Date(inv.issuedAt).toDateString()}</p>
<p>Billed To: <strong>${inv.customerInfo?.name || ''}</strong> (${inv.customerInfo?.email || ''}) ${inv.customerInfo?.gstin ? `| GSTIN: ${inv.customerInfo.gstin}` : ''}</p>
<table><thead><tr><th>Description</th><th>Interval</th><th class="right">Amount</th></tr></thead>
<tbody><tr><td>${inv.planName} SaaS Subscription</td><td>${inv.billingInterval}</td><td class="right">${inv.currency} ${inv.subtotal}</td></tr>
<tr><td colspan="2">Discount</td><td class="right">-${inv.currency} ${inv.discountAmount}</td></tr>
<tr><td colspan="2">GST (${inv.taxConfig?.gstEnabled ? `${inv.taxConfig.gstRatePercent}%` : 'Exempt'})</td><td class="right">${inv.currency} ${(inv.taxConfig?.cgstAmount || 0) + (inv.taxConfig?.sgstAmount || 0) + (inv.taxConfig?.igstAmount || 0)}</td></tr>
<tr><td colspan="2"><strong>Total</strong></td><td class="right"><strong>${inv.currency} ${inv.totalAmount}</strong></td></tr></tbody></table>
</body></html>`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${inv.invoiceNumber}.html"`);
    res.status(200).send(html);
  } catch (err) {
    next(err);
  }
};

// ─── Public Payment Webhook ──────────────────────────────────────────────────

const handlePaymentWebhook = async (req, res, next) => {
  try {
    const signature = req.headers['x-razorpay-signature'] || req.headers['x-saas-webhook-signature'] || '';
    const rawBody = req.rawBody || JSON.stringify(req.body || {});
    const result = await saasSubscriptionService.processWebhook({
      rawBody,
      signature,
      payload: req.body,
      provider: req.headers['x-razorpay-signature'] ? 'RAZORPAY' : 'SANDBOX',
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

// ─── Platform Administration ─────────────────────────────────────────────────

const getPlatformAnalytics = async (req, res, next) => {
  try {
    const analytics = await saasSubscriptionService.getPlatformAnalytics();
    res.status(200).json({ success: true, ...analytics });
  } catch (err) {
    next(err);
  }
};

const listPlatformTenants = async (req, res, next) => {
  try {
    const tenants = await saasSubscriptionService.listPlatformTenantsWithSubscriptions();
    res.status(200).json({ success: true, tenants });
  } catch (err) {
    next(err);
  }
};

const listAllPlans = async (req, res, next) => {
  try {
    const plans = await saasSubscriptionService.listPlans({ publicOnly: false, includeUsage: true });
    const activePlans = plans.filter((p) => p.status === 'PUBLISHED').length;
    const mostUsedPlan = plans.reduce(
      (best, curr) =>
        (curr.usage?.activeSubscriptions || 0) > (best?.usage?.activeSubscriptions || 0) ? curr : best,
      null
    );
    const totalActiveSubscriptions = plans.reduce((sum, p) => sum + (p.usage?.activeSubscriptions || 0), 0);
    res.status(200).json({
      success: true,
      plans,
      summary: {
        totalPlans: plans.length,
        activePlans,
        inactivePlans: plans.length - activePlans,
        mostUsedPlan: mostUsedPlan ? { _id: mostUsedPlan._id, name: mostUsedPlan.name, count: mostUsedPlan.usage?.activeSubscriptions || 0 } : null,
        totalActiveSubscriptions,
      },
    });
  } catch (err) {
    next(err);
  }
};

const getPlanDetails = async (req, res, next) => {
  try {
    const data = await saasSubscriptionService.getPlanDetails(req.params.id);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const createPlan = async (req, res, next) => {
  try {
    const plan = await saasSubscriptionService.createPlan(req.body || {}, req.user);
    res.status(201).json({ success: true, plan });
  } catch (err) {
    next(err);
  }
};

const updatePlan = async (req, res, next) => {
  try {
    const plan = await saasSubscriptionService.updatePlan(req.params.id, req.body || {}, req.user);
    res.status(200).json({ success: true, plan });
  } catch (err) {
    next(err);
  }
};

const duplicatePlan = async (req, res, next) => {
  try {
    const plan = await saasSubscriptionService.duplicatePlan(req.params.id, req.body || {}, req.user);
    res.status(201).json({ success: true, plan });
  } catch (err) {
    next(err);
  }
};

const previewPlanChanges = async (req, res, next) => {
  try {
    const preview = await saasSubscriptionService.previewPlanChanges(req.params.id, req.body || {});
    res.status(200).json({ success: true, preview });
  } catch (err) {
    next(err);
  }
};

const getPlanVersions = async (req, res, next) => {
  try {
    const data = await saasSubscriptionService.getPlanVersions(req.params.id);
    res.status(200).json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
};

const restorePlanVersion = async (req, res, next) => {
  try {
    const plan = await saasSubscriptionService.restorePlanVersion(req.params.id, req.params.version, req.user);
    res.status(200).json({ success: true, plan });
  } catch (err) {
    next(err);
  }
};

const validateFeatures = async (req, res, next) => {
  try {
    const registry = await entitlementService.getFeatureRegistryList();
    const validation = entitlementService.validateFeatureCombination(req.body?.enabledFeatures || [], registry);
    res.status(200).json({ success: true, validation });
  } catch (err) {
    next(err);
  }
};

const updatePlanStatus = async (req, res, next) => {
  try {
    const plan = await saasSubscriptionService.updatePlanStatus(req.params.id, req.body || {}, req.user);
    res.status(200).json({ success: true, plan });
  } catch (err) {
    next(err);
  }
};

const deletePlan = async (req, res, next) => {
  try {
    const result = await saasSubscriptionService.deletePlan(req.params.id, req.user);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const assignPlan = async (req, res, next) => {
  try {
    const subscription = await saasSubscriptionService.assignPlanToTenant(
      req.params.tenantId,
      req.body || {},
      req.user
    );
    res.status(200).json({ success: true, subscription });
  } catch (err) {
    next(err);
  }
};

const extendTrial = async (req, res, next) => {
  try {
    const subscription = await saasSubscriptionService.extendTrial(
      req.params.id,
      req.body?.extraDays,
      req.body?.reason,
      req.user
    );
    res.status(200).json({ success: true, subscription });
  } catch (err) {
    next(err);
  }
};

const suspendSubscription = async (req, res, next) => {
  try {
    const subscription = await saasSubscriptionService.suspendSubscription(
      req.params.id,
      req.body?.reason || 'Suspended by platform admin',
      req.user
    );
    res.status(200).json({ success: true, subscription });
  } catch (err) {
    next(err);
  }
};

const reactivateSubscription = async (req, res, next) => {
  try {
    const subscription = await saasSubscriptionService.reactivateSubscription(
      req.params.id,
      req.body?.reason || 'Reactivated by platform admin',
      req.user
    );
    res.status(200).json({ success: true, subscription });
  } catch (err) {
    next(err);
  }
};

const refundPayment = async (req, res, next) => {
  try {
    const payment = await saasSubscriptionService.processRefund(
      req.params.id,
      { amount: req.body?.amount, reason: req.body?.reason },
      req.user
    );
    res.status(200).json({ success: true, payment });
  } catch (err) {
    next(err);
  }
};

const getPlatformBillingConfig = async (req, res, next) => {
  try {
    const config = await SaasBillingConfig.getConfig();
    res.status(200).json({ success: true, config });
  } catch (err) {
    next(err);
  }
};

const updatePlatformBillingConfig = async (req, res, next) => {
  try {
    const config = await SaasBillingConfig.getConfig();
    const allowed = [
      'defaultTrialDays',
      'defaultGracePeriodDays',
      'retentionDaysAfterCancel',
      'billingTimezone',
      'billingEmail',
      'sellerInfo',
      'taxConfig',
    ];
    for (const k of allowed) {
      if (req.body?.[k] !== undefined) config[k] = req.body[k];
    }
    await config.save();
    res.status(200).json({ success: true, config });
  } catch (err) {
    next(err);
  }
};

// ─── Public Paid Gym Registration Flow ───────────────────────────────────────

const getPublicRegistrationQuote = async (req, res, next) => {
  try {
    const quote = await publicGymRegistrationService.calculateRegistrationQuote({
      planId: req.body?.planId || req.query?.planId,
      planCode: req.body?.planCode || req.query?.planCode,
      billingInterval: req.body?.billingInterval || req.query?.billingInterval || 'MONTHLY',
      couponCode: req.body?.couponCode || req.query?.couponCode || '',
    });
    res.status(200).json({ success: true, ...quote });
  } catch (err) {
    next(err);
  }
};

const initiatePublicRegistration = async (req, res, next) => {
  try {
    const sandboxAccessKey = req.body?.sandboxAccessKey || req.headers['x-sandbox-test-key'] || '';
    const result = await publicGymRegistrationService.initiatePublicRegistration({
      ...(req.body || {}),
      sandboxAccessKey,
    });
    res.status(result.alreadyCompleted ? 200 : 201).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const verifyPublicRegistrationPayment = async (req, res, next) => {
  try {
    const result = await publicGymRegistrationService.verifyAndCompleteRegistration({
      orderId: req.body?.orderId,
      paymentId: req.body?.paymentId,
      signature: req.body?.signature,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const completeSandboxPublicRegistration = async (req, res, next) => {
  try {
    const sandboxAccessKey = req.body?.sandboxAccessKey || req.headers['x-sandbox-test-key'] || '';
    const result = await publicGymRegistrationService.completeSandboxRegistration({
      orderId: req.body?.orderId,
      sandboxAccessKey,
      actorUser: req.user || null,
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const cancelPublicRegistrationPayment = async (req, res, next) => {
  try {
    const reg = await publicGymRegistrationService.markRegistrationPaymentStatus({
      orderId: req.body?.orderId,
      status: req.body?.status === 'FAILED' ? 'FAILED' : 'CANCELLED',
      reason: req.body?.reason || '',
    });
    res.status(200).json({ success: true, status: reg?.status || 'CANCELLED' });
  } catch (err) {
    next(err);
  }
};

const previewPlanChange = async (req, res, next) => {
  try {
    const tenantId = getTenantIdFromReq(req);
    const preview = await saasSubscriptionService.previewPlanChange(tenantId, {
      targetPlanId: req.body?.targetPlanId,
      billingInterval: req.body?.billingInterval,
    });
    res.status(200).json({ success: true, preview });
  } catch (err) {
    next(err);
  }
};

const withdrawScheduledChanges = async (req, res, next) => {
  try {
    const tenantId = getTenantIdFromReq(req);
    const subscription = await saasSubscriptionService.withdrawScheduledChanges(tenantId, req.user);
    res.status(200).json({ success: true, subscription });
  } catch (err) {
    next(err);
  }
};

const completeSandboxPayment = async (req, res, next) => {
  try {
    const tenantId = getTenantIdFromReq(req);
    const result = await saasSubscriptionService.completeSandboxPayment(
      tenantId,
      { orderId: req.body?.orderId },
      req.user
    );
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
};

const updateBillingProfile = async (req, res, next) => {
  try {
    const tenantId = getTenantIdFromReq(req);
    const billingProfile = await saasSubscriptionService.updateBillingProfile(tenantId, req.body, req.user);
    res.status(200).json({ success: true, billingProfile });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getBillingOverview,
  getPublicPlans,
  getPublicRegistrationQuote,
  initiatePublicRegistration,
  verifyPublicRegistrationPayment,
  completeSandboxPublicRegistration,
  cancelPublicRegistrationPayment,
  startTrial,
  createCheckoutOrder,
  verifyCheckoutPayment,
  requestPlanChange,
  previewPlanChange,
  withdrawScheduledChanges,
  completeSandboxPayment,
  updateBillingProfile,
  cancelMySubscription,
  getInvoice,
  downloadInvoice,
  handlePaymentWebhook,
  getPlatformAnalytics,
  listPlatformTenants,
  listAllPlans,
  getPlanDetails,
  createPlan,
  updatePlan,
  duplicatePlan,
  previewPlanChanges,
  getPlanVersions,
  restorePlanVersion,
  validateFeatures,
  updatePlanStatus,
  deletePlan,
  assignPlan,
  extendTrial,
  suspendSubscription,
  reactivateSubscription,
  refundPayment,
  getPlatformBillingConfig,
  updatePlatformBillingConfig,
};
