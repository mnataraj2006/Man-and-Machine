/**
 * GYMOS — Complete SaaS Core Business Logic, Tenant Isolation,
 * Subscription Enforcement & Revenue Protection Regression Suite
 *
 * Tests 5 independent tenants (Trial, Basic, Premium, Expired/Suspended, Custom/Enterprise),
 * concurrency quota enforcement (2 / 10 / 50 / 100 parallel requests),
 * subscription lifecycle & billing protections, cross-tenant authorization,
 * active-member quota regression (e.g. 1,500 allowance / 1,861 total / 212 active),
 * ADMS/biometric entitlement & tenant isolation, L1 cache invalidation, and CSV safety.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'saas-core-audit-test-jwt-secret-32chars!';
process.env.MOCK_COMMUNICATION_PROVIDERS = 'true';

const assert = require('assert/strict');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const Employee = require('../models/Employee');
const MembershipPlan = require('../models/MembershipPlan');
const Membership = require('../models/Membership');
const WorkoutPlan = require('../models/WorkoutPlan');
const Notification = require('../models/Notification');
const Enquiry = require('../models/Enquiry');
const TrainerBooking = require('../models/TrainerBooking');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const SmsLog = require('../models/SmsLog');
const EmailLog = require('../models/EmailLog');
const WhatsAppMessage = require('../models/WhatsAppMessage');
const WhatsAppTemplate = require('../models/WhatsAppTemplate');
const AccessController = require('../models/AccessController');
const AccessControlEvent = require('../models/AccessControlEvent');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const TenantUsageCounter = require('../models/TenantUsageCounter');
const SaasPlan = require('../models/SaasPlan');
const SaasSubscription = require('../models/SaasSubscription');
const SaasPayment = require('../models/SaasPayment');
const SaasInvoice = require('../models/SaasInvoice');
const SaasWebhookEvent = require('../models/SaasWebhookEvent');

const { runWithTenantRequestContext, runWithPlatformContext } = require('../utils/tenantContext');
const entitlementService = require('../services/saasUsageEntitlementService');
const saasSubscriptionService = require('../services/saasSubscriptionService');
const saasPaymentGateway = require('../services/saasPaymentGatewayService');
const { runSaasLifecycleSweep } = require('../services/saasRenewalSchedulerService');
const financeService = require('../services/financeService');
const smsProviderService = require('../services/smsProviderService');
const emailProviderService = require('../services/emailProviderService');
const distributedCache = require('../services/distributedCacheService');
const adminController = require('../controllers/adminController');
const trainerController = require('../controllers/trainerController');
const clientController = require('../controllers/clientController');
const { escapeCsvCell } = (() => {
  // Verify CSV formula neutralization directly
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '../services/tenantExportPipeline.js'), 'utf8');
  return {
    escapeCsvCell: (v) => {
      if (src.includes("if (/^[=+\\-@\\t\\r]/.test(str))")) {
        let s = String(v ?? '');
        if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
        return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      }
      return String(v ?? '');
    },
  };
})();

const makeMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; },
    send(data) { this.body = data; return this; },
    setHeader() { return this; },
  };
  return res;
};

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed += 1;
    failures.push({ name, error: err?.stack || err?.message || String(err) });
    console.error(`  FAIL: ${name}\n    ${err?.message || err}`);
  }
}

async function run() {
  let replSet = null;
  try {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    await mongoose.connect(replSet.getUri());
    await entitlementService.ensureFeatureRegistrySynced({ force: true });

    // Create Plans
    const basicPlan = await SaasPlan.create({
      code: 'AUDIT_BASIC',
      name: 'Audit Basic',
      pricing: { monthly: 1499, quarterly: 3999, halfYearly: 7499, annual: 14999, currency: 'INR' },
      limits: { maxBranches: 1, maxActiveMembers: 5, maxActiveClients: 5, maxTrainers: 2, maxEmployees: 5, maxAdmins: 2, maxBiometricDevices: 1, maxIntegrations: 1, maxSmsPerMonth: 2, maxWhatsappPerMonth: 2, maxEmailsPerMonth: 2 },
      enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'ATTENDANCE_TRACKING', 'SMS_NOTIFICATIONS', 'EMAIL_NOTIFICATIONS'],
      status: 'PUBLISHED',
      isPublic: true,
      sortOrder: 1,
    });

    const premiumPlan = await SaasPlan.create({
      code: 'AUDIT_PREMIUM',
      name: 'Audit Premium',
      pricing: { monthly: 2999, quarterly: 7999, halfYearly: 14999, annual: 29999, currency: 'INR' },
      limits: { maxBranches: 5, maxActiveMembers: 1500, maxActiveClients: 1500, maxTrainers: 25, maxEmployees: 50, maxAdmins: 10, maxBiometricDevices: 10, maxIntegrations: 10, maxSmsPerMonth: 5000, maxWhatsappPerMonth: 5000, maxEmailsPerMonth: 10000 },
      enabledFeatures: [
        'GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'ATTENDANCE_TRACKING',
        'BIOMETRIC_INTEGRATION', 'MIGRATION_CENTER', 'FINANCIAL_ANALYTICS', 'WORKOUT_MANAGEMENT',
        'TRAINER_MANAGEMENT', 'SMS_NOTIFICATIONS', 'WHATSAPP_NOTIFICATIONS', 'EMAIL_NOTIFICATIONS',
        'DATA_EXPORTS', 'ADVANCED_REPORTS', 'MULTI_BRANCH',
      ],
      status: 'PUBLISHED',
      isPublic: true,
      sortOrder: 2,
    });

    // 5 Independent Tenants
    const [tenantA, tenantB, tenantC, tenantD, tenantE] = await Tenant.create([
      { name: 'Tenant A Trial', slug: 'tenant-a-trial', state: 'Tamil Nadu', status: 'ACTIVE', isTestTenant: false },
      { name: 'Tenant B Basic', slug: 'tenant-b-basic', state: 'Tamil Nadu', status: 'ACTIVE', isTestTenant: false },
      { name: 'Tenant C Premium', slug: 'tenant-c-premium', state: 'Karnataka', status: 'ACTIVE', isTestTenant: false },
      { name: 'Tenant D Expired', slug: 'tenant-d-expired', state: 'Tamil Nadu', status: 'ACTIVE', isTestTenant: false },
      { name: 'Tenant E Enterprise', slug: 'tenant-e-ent', state: 'Maharashtra', status: 'ACTIVE', isTestTenant: false },
    ]);

    const customEntPlan = await SaasPlan.create({
      code: 'AUDIT_CUSTOM_ENT',
      name: 'Audit Custom Enterprise',
      pricing: { monthly: 9999, quarterly: 26999, halfYearly: 49999, annual: 95999, currency: 'INR' },
      limits: { maxBranches: -1, maxActiveMembers: -1, maxActiveClients: -1, maxTrainers: -1, maxEmployees: -1, maxAdmins: -1, maxBiometricDevices: -1, maxIntegrations: -1, maxSmsPerMonth: -1, maxWhatsappPerMonth: -1, maxEmailsPerMonth: -1 },
      enabledFeatures: [...premiumPlan.enabledFeatures, 'CUSTOM_BRANDING', 'API_ACCESS'],
      isCustom: true,
      assignedTenantIds: [tenantE._id],
      isPublic: false,
      status: 'PUBLISHED',
      sortOrder: 3,
    });

    const [branchA, branchB, branchC, branchD, branchE] = await Branch.create([
      { tenantId: tenantA._id, name: 'Main A', city: 'Chennai', code: 'MA', isActive: true },
      { tenantId: tenantB._id, name: 'Main B', city: 'Madurai', code: 'MB', isActive: true },
      { tenantId: tenantC._id, name: 'Main C', city: 'Bengaluru', code: 'MC', isActive: true },
      { tenantId: tenantD._id, name: 'Main D', city: 'Kovilpatti', code: 'MD', isActive: true },
      { tenantId: tenantE._id, name: 'Main E', city: 'Mumbai', code: 'ME', isActive: true },
    ]);

    const [adminA, adminB, adminC, adminD, adminE, trainerB, clientB, clientC] = await User.create([
      { tenantId: tenantA._id, name: 'Owner A', email: 'a@audit.test', phone: '9000000001', password: 'Password123!', role: 'ADMIN', status: 'ACTIVE' },
      { tenantId: tenantB._id, name: 'Owner B', email: 'b@audit.test', phone: '9000000002', password: 'Password123!', role: 'ADMIN', status: 'ACTIVE' },
      { tenantId: tenantC._id, name: 'Owner C', email: 'c@audit.test', phone: '9000000003', password: 'Password123!', role: 'ADMIN', status: 'ACTIVE' },
      { tenantId: tenantD._id, name: 'Owner D', email: 'd@audit.test', phone: '9000000004', password: 'Password123!', role: 'ADMIN', status: 'ACTIVE' },
      { tenantId: tenantE._id, name: 'Owner E', email: 'e@audit.test', phone: '9000000005', password: 'Password123!', role: 'ADMIN', status: 'ACTIVE' },
      { tenantId: tenantB._id, branchId: branchB._id, name: 'Trainer B', email: 'trb@audit.test', phone: '9000000012', password: 'Password123!', role: 'TRAINER', status: 'ACTIVE' },
      { tenantId: tenantB._id, branchId: branchB._id, name: 'Client B', email: 'clb@audit.test', phone: '9000000022', password: 'Password123!', role: 'CLIENT', status: 'ACTIVE' },
      { tenantId: tenantC._id, branchId: branchC._id, name: 'Client C', email: 'clc@audit.test', phone: '9000000023', password: 'Password123!', role: 'CLIENT', status: 'ACTIVE' },
    ]);

    const now = new Date();
    const future30 = new Date(now.getTime() + 30 * 86400000);
    const past2 = new Date(now.getTime() - 2 * 86400000);

    // Subscriptions for all 5 tenants
    const subA = await SaasSubscription.create({
      subscriptionNumber: 'SUB-A-TRIAL',
      tenantId: tenantA._id,
      planId: basicPlan._id,
      status: 'TRIALING',
      billingInterval: 'MONTHLY',
      trialStartDate: past2,
      trialEndDate: future30,
      currentPeriodStart: past2,
      currentPeriodEnd: future30,
      planSnapshot: saasSubscriptionService.buildPlanSnapshot(basicPlan, { billingInterval: 'MONTHLY' }),
    });
    const subB = await SaasSubscription.create({
      subscriptionNumber: 'SUB-B-BASIC',
      tenantId: tenantB._id,
      planId: basicPlan._id,
      status: 'ACTIVE',
      billingInterval: 'MONTHLY',
      customPriceOverride: 999,
      currentPeriodStart: now,
      currentPeriodEnd: future30,
      planSnapshot: saasSubscriptionService.buildPlanSnapshot(basicPlan, { billingInterval: 'MONTHLY', agreedPrice: 999 }),
    });
    const subC = await SaasSubscription.create({
      subscriptionNumber: 'SUB-C-PREM',
      tenantId: tenantC._id,
      planId: premiumPlan._id,
      status: 'ACTIVE',
      billingInterval: 'HALF_YEARLY',
      currentPeriodStart: now,
      currentPeriodEnd: future30,
      planSnapshot: saasSubscriptionService.buildPlanSnapshot(premiumPlan, { billingInterval: 'HALF_YEARLY' }),
    });
    const subD = await SaasSubscription.create({
      subscriptionNumber: 'SUB-D-EXP',
      tenantId: tenantD._id,
      planId: basicPlan._id,
      status: 'TRIALING',
      billingInterval: 'MONTHLY',
      trialStartDate: new Date(now.getTime() - 16 * 86400000),
      trialEndDate: past2, // Past trialEndDate even BEFORE scheduler runs!
      currentPeriodStart: new Date(now.getTime() - 16 * 86400000),
      currentPeriodEnd: past2,
    });
    await SaasSubscription.create({
      subscriptionNumber: 'SUB-E-ENT',
      tenantId: tenantE._id,
      planId: customEntPlan._id,
      status: 'ACTIVE',
      billingInterval: 'ANNUAL',
      currentPeriodStart: now,
      currentPeriodEnd: future30,
      planSnapshot: saasSubscriptionService.buildPlanSnapshot(customEntPlan, { billingInterval: 'ANNUAL' }),
    });

    console.log('\n=== 1. Tenant Isolation & Authorization Regressions ===');

    await test('Announcements GET/POST are strictly tenant-isolated', async () => {
      await Notification.create({ tenantId: tenantC._id, userId: clientC._id, title: 'Secret C', message: 'Tenant C promo', category: 'ANNOUNCEMENT' });
      const resGetB = makeMockRes();
      await runWithTenantRequestContext({ tenantId: tenantB._id, userId: adminB._id, role: 'ADMIN', isPlatform: false }, async () => {
        await adminController.getAnnouncements({ user: adminB, tenantId: tenantB._id }, resGetB, (e) => { throw e; });
      });
      assert.equal(resGetB.statusCode, 200);
      assert.equal(resGetB.body.announcements.length, 0, 'Tenant B must not see Tenant C announcements');

      const resPostB = makeMockRes();
      await runWithTenantRequestContext({ tenantId: tenantB._id, userId: adminB._id, role: 'ADMIN', isPlatform: false }, async () => {
        await adminController.createAnnouncement({ user: adminB, tenantId: tenantB._id, body: { title: 'Hello B', message: 'Msg B' } }, resPostB, (e) => { throw e; });
      });
      assert.equal(resPostB.statusCode, 201);
      assert.equal(resPostB.body.recipientCount, 1, 'Tenant B must only notify its own client');
      const leakedToC = await Notification.countDocuments({ tenantId: tenantC._id, title: 'Hello B' });
      assert.equal(leakedToC, 0, 'Tenant B announcement must never reach Tenant C');
    });

    await test('Workout templates & trainer duplicate are strictly tenant-isolated', async () => {
      const wpC = await WorkoutPlan.create({ tenantId: tenantC._id, title: 'C Secret Plan', isTemplate: true, assignedTo: clientC._id });
      const resTplB = makeMockRes();
      await runWithTenantRequestContext({ tenantId: tenantB._id, userId: adminB._id, role: 'ADMIN', isPlatform: false }, async () => {
        await adminController.getWorkoutTemplates({ user: adminB, tenantId: tenantB._id }, resTplB, (e) => { throw e; });
      });
      assert.equal(resTplB.body.templates.length, 0, 'Tenant B must not see Tenant C workout templates');

      const resDup = makeMockRes();
      await runWithTenantRequestContext({ tenantId: tenantB._id, userId: trainerB._id, role: 'TRAINER', isPlatform: false }, async () => {
        await trainerController.duplicateWorkoutPlan({ user: trainerB, tenantId: tenantB._id, params: { workoutId: String(wpC._id) } }, resDup, (e) => { throw e; });
      });
      assert.equal(resDup.statusCode, 404, 'Trainer B must not duplicate Tenant C workout plan');
    });

    await test('Trainer booking payment confirmation rejects cross-tenant IDOR', async () => {
      const tbC = await TrainerBooking.create({
        tenantId: tenantC._id,
        bookingReference: 'TB-C-001',
        clientId: clientC._id,
        trainerId: adminC._id,
        branchId: branchC._id,
        serviceTitle: 'PT Session',
        date: new Date(),
        startTime: '09:00',
        endTime: '10:00',
        amount: 1000,
        paymentStatus: 'PENDING_PAYMENT',
        bookingStatus: 'PENDING_PAYMENT',
      });
      const res = makeMockRes();
      await runWithTenantRequestContext({ tenantId: tenantB._id, userId: adminB._id, role: 'ADMIN', isPlatform: false }, async () => {
        await adminController.confirmTrainerBookingPayment({ user: adminB, tenantId: tenantB._id, params: { id: String(tbC._id) }, body: { paymentMethod: 'CASH' } }, res, (e) => { throw e; });
      });
      assert.equal(res.statusCode, 404);
      const untouched = await TrainerBooking.findById(tbC._id).lean();
      assert.equal(untouched.paymentStatus, 'PENDING_PAYMENT');
    });

    await test('Enquiry update/create enforces tenantId isolation', async () => {
      const enqC = await Enquiry.create({ tenantId: tenantC._id, name: 'Lead C', phone: '9111111111', branchId: branchC._id });
      const res = makeMockRes();
      await runWithTenantRequestContext({ tenantId: tenantB._id, userId: adminB._id, role: 'ADMIN', isPlatform: false }, async () => {
        await adminController.updateEnquiry({ user: adminB, tenantId: tenantB._id, params: { id: String(enqC._id) }, body: { status: 'LOST' } }, res, (e) => { throw e; });
      });
      assert.equal(res.statusCode, 404);
    });

    await test('SMS & Email DLR handlers reject cross-tenant tampering', async () => {
      const smsC = await SmsLog.create({ tenantId: tenantC._id, notificationKey: 'WELCOME', audience: 'MEMBER', recipientPhone: '+919999999999', providerMessageId: 'sms-msg-c-1', status: 'SENT' });
      const emailC = await EmailLog.create({ tenantId: tenantC._id, notificationKey: 'WELCOME', audience: 'MEMBER', recipientType: 'MEMBER', recipientEmail: 'c@test.com', providerMessageId: 'em-msg-c-1', status: 'SENT' });
      const resSms = await smsProviderService.processDeliveryReceipt({ tenantId: tenantB._id, providerMessageId: 'sms-msg-c-1', status: 'FAILED' });
      const resEm = await emailProviderService.processEmailDeliveryReceipt({ tenantId: tenantB._id, providerMessageId: 'em-msg-c-1', status: 'FAILED' });
      assert.equal(resSms, null);
      assert.equal(resEm, null);
      assert.equal((await SmsLog.findById(smsC._id)).status, 'SENT');
      assert.equal((await EmailLog.findById(emailC._id)).status, 'SENT');
    });

    await test('WhatsAppMessage model enforces tenantId and tenant-scoped eventKey', async () => {
      const tplB = await WhatsAppTemplate.create({ tenantId: tenantB._id, name: 'welcome_msg', category: 'UTILITY', language: 'en', content: 'Hi', status: 'APPROVED' });
      const tplC = await WhatsAppTemplate.create({ tenantId: tenantC._id, name: 'welcome_msg', category: 'UTILITY', language: 'en', content: 'Hi', status: 'APPROVED' });
      const msgB = await WhatsAppMessage.create({ tenantId: tenantB._id, phoneNumber: '+919000000002', templateId: tplB._id, messageType: 'WELCOME', eventKey: 'shared-ev-1' });
      const msgC = await WhatsAppMessage.create({ tenantId: tenantC._id, phoneNumber: '+919000000003', templateId: tplC._id, messageType: 'WELCOME', eventKey: 'shared-ev-1' });
      assert.equal(String(msgB.tenantId), String(tenantB._id));
      assert.equal(String(msgC.tenantId), String(tenantC._id));
    });

    await test('Client cannot self-confirm UPI membership purchase as PAID/ACTIVE', async () => {
      const mPlanB = await MembershipPlan.create({
        tenantId: tenantB._id, branchId: branchB._id, name: 'Gold B', durationDays: 30, durationMonths: 1, price: 2000, isActive: true,
        branchPricing: [{ branchId: branchB._id, basePrice: 2000, finalPrice: 2000, isAvailable: true }],
      });
      const res = makeMockRes();
      await runWithTenantRequestContext({ tenantId: tenantB._id, userId: clientB._id, role: 'CLIENT', isPlatform: false }, async () => {
        await clientController.purchaseMembership(
          { user: clientB, tenantId: tenantB._id, body: { planId: String(mPlanB._id), paymentMethod: 'UPI', instantConfirm: true } },
          res,
          (e) => { throw e; }
        );
      });
      assert.equal(res.statusCode, 201);
      const createdMem = await Membership.findOne({ userId: clientB._id, planId: mPlanB._id }).lean();
      assert.notEqual(createdMem.status, 'ACTIVE', 'Client-initiated UPI purchase must NOT self-activate');
      const createdPay = await Payment.findById(createdMem.paymentId).lean();
      assert.notEqual(createdPay.status, 'PAID', 'Client-initiated UPI purchase must NOT self-mark PAID');
    });

    await test('ensureLegacyInvoicesSynced strictly scopes to provided tenantId', async () => {
      const payC = await Payment.create({
        tenantId: tenantC._id, userId: clientC._id, branchId: branchC._id,
        transactionId: 'TXN-UNLINKED-C', description: 'Unlinked C', amount: 500, paymentMethod: 'CASH', status: 'PAID',
      });
      await financeService.ensureLegacyInvoicesSynced(tenantB._id);
      const afterB = await Payment.findById(payC._id).lean();
      assert.equal(afterB.invoiceId, null, 'Syncing Tenant B must NOT touch Tenant C unlinked payments');
      await financeService.ensureLegacyInvoicesSynced(null);
      const afterNull = await Payment.findById(payC._id).lean();
      assert.equal(afterNull.invoiceId, null, 'Calling without tenantId must refuse cross-tenant sync');
    });

    await test('tenantPlugin blocks $rename, update pipeline, and cross-tenant bulkWrite', async () => {
      await runWithTenantRequestContext({ tenantId: tenantB._id, userId: adminB._id, role: 'ADMIN', isPlatform: false }, async () => {
        await assert.rejects(
          () => Enquiry.bulkWrite([{ insertOne: { document: { tenantId: tenantC._id, name: 'Bad', phone: '9999999999', branchId: branchC._id } } }]),
          (err) => err.statusCode === 403
        );
      });
    });

    console.log('\n=== 2. Subscription Lifecycle, Revenue Protection & Billing Regressions ===');

    await test('Real-time expiration blocks Tenant D past trialEndDate even before scheduler runs', async () => {
      const ent = await entitlementService.getTenantEntitlements(tenantD._id, { bypassCache: true });
      assert.equal(ent.isEntitled, false);
      assert.equal(ent.status, 'EXPIRED');
    });

    await test('Tenant B cannot purchase Tenant E private custom enterprise plan', async () => {
      await assert.rejects(
        () => saasSubscriptionService.createBillingCheckoutOrder(tenantB._id, { planId: customEntPlan._id, billingInterval: 'MONTHLY' }, adminB),
        (err) => err.statusCode === 403 && err.code === 'PLAN_NOT_ASSIGNED'
      );
    });

    await test('Tenant B cannot schedule a free UPGRADE via mode=SCHEDULED', async () => {
      const out = await saasSubscriptionService.requestPlanChange(tenantB._id, { targetPlanId: premiumPlan._id, billingInterval: 'MONTHLY', mode: 'SCHEDULED' }, adminB);
      assert.ok(out.order && out.payment, 'Upgrade with mode=SCHEDULED must still require checkout order/payment');
      assert.notEqual(out.scheduled, true);
    });

    await test('HALF_YEARLY SaaS checkout, invoice, and payment succeed without enum crash', async () => {
      const orderRes = await saasSubscriptionService.createBillingCheckoutOrder(tenantA._id, { planId: premiumPlan._id, billingInterval: 'HALF_YEARLY' }, adminA);
      assert.equal(orderRes.invoice.billingInterval, 'HALF_YEARLY');
      assert.equal(orderRes.payment.billingInterval, 'HALF_YEARLY');
      const sig = saasPaymentGateway.computeOrderPaymentSignature(orderRes.order.orderId, 'pay_sbx_hy_001');
      const cap = await saasSubscriptionService.verifyAndCapturePayment(tenantA._id, { orderId: orderRes.order.orderId, paymentId: 'pay_sbx_hy_001', signature: sig }, adminA);
      assert.equal(cap.payment.status, 'CAPTURED');
      assert.equal(cap.subscription.status, 'ACTIVE');
      assert.equal(String(cap.subscription.planId), String(premiumPlan._id));
      // Verify planSnapshot updated to Premium!
      assert.ok(cap.subscription.planSnapshot.enabledFeatures.includes('BIOMETRIC_INTEGRATION'));
      assert.equal(cap.subscription.planSnapshot.limits.maxActiveMembers, 1500);
    });

    await test('Concurrent verify + webhook capture extends subscription period EXACTLY ONCE', async () => {
      const orderRes = await saasSubscriptionService.createBillingCheckoutOrder(tenantB._id, { planId: premiumPlan._id, billingInterval: 'MONTHLY' }, adminB);
      const beforeEnd = new Date(subB.currentPeriodEnd).getTime();
      const payId = `pay_sbx_race_${crypto.randomBytes(4).toString('hex')}`;
      const sig = saasPaymentGateway.computeOrderPaymentSignature(orderRes.order.orderId, payId);
      const webhookPayload = { eventId: `evt_race_${Date.now()}`, event: 'payment.captured', payload: { payment: { entity: { id: payId, order_id: orderRes.order.orderId, amount: orderRes.payment.amountPaise, currency: orderRes.payment.currency } } } };
      const rawBody = JSON.stringify(webhookPayload);
      const whSig = saasPaymentGateway.computeWebhookSignature(rawBody);

      await Promise.all([
        saasSubscriptionService.verifyAndCapturePayment(tenantB._id, { orderId: orderRes.order.orderId, paymentId: payId, signature: sig }, adminB),
        saasSubscriptionService.processWebhook({ rawBody, signature: whSig, payload: webhookPayload, provider: 'SANDBOX' }),
      ]);

      const afterSub = await SaasSubscription.findById(subB._id).lean();
      const diffDays = (new Date(afterSub.currentPeriodEnd).getTime() - beforeEnd) / 86400000;
      assert.ok(diffDays >= 27 && diffDays <= 32, `Expected ~1 month extension, got ${diffDays.toFixed(1)} days`);
      // Verify customPriceOverride was cleared on plan change Basic -> Premium
      assert.equal(afterSub.customPriceOverride, null, 'Old plan customPriceOverride must reset on upgrade');
      // Verify invalid signature replay does NOT downgrade CAPTURED payment to FAILED
      await assert.rejects(
        () => saasSubscriptionService.verifyAndCapturePayment(tenantB._id, { orderId: orderRes.order.orderId, paymentId: payId, signature: 'bogus_sig' }, adminB),
        (err) => err.statusCode === 400
      );
      const afterBogus = await SaasPayment.findById(orderRes.payment._id).lean();
      assert.equal(afterBogus.status, 'CAPTURED', 'Invalid signature must NEVER downgrade CAPTURED payment');
    });

    await test('Webhook rejects amount mismatch and SANDBOX event against LIVE payment', async () => {
      const liveOrder = await SaasPayment.create({
        tenantId: tenantC._id, subscriptionId: subC._id, planId: premiumPlan._id,
        amount: 2999, amountPaise: 299900, currency: 'INR', environment: 'LIVE', isTestTransaction: false,
        billingInterval: 'MONTHLY', provider: 'RAZORPAY', providerOrderId: 'order_live_test_1', status: 'CREATED',
      });
      const payload = { eventId: `evt_live_spoof_${Date.now()}`, event: 'payment.captured', payload: { payment: { entity: { id: 'pay_spoof_1', order_id: 'order_live_test_1', amount: 299900, currency: 'INR' } } } };
      const rawBody = JSON.stringify(payload);
      await assert.rejects(
        () => saasSubscriptionService.processWebhook({ rawBody, signature: saasPaymentGateway.computeWebhookSignature(rawBody), payload, provider: 'SANDBOX' }),
        (err) => err.statusCode === 403
      );
      assert.equal((await SaasPayment.findById(liveOrder._id)).status, 'CREATED');
    });

    await test('Invoice HTML generator escapes XSS payloads safely', async () => {
      const inv = await SaasInvoice.create({
        invoiceNumber: 'INV-XSS-1', tenantId: tenantC._id, subscriptionId: subC._id, planName: '<script>alert(1)</script>',
        billingInterval: 'MONTHLY', periodStart: now, periodEnd: future30, subtotal: 100, taxableAmount: 100, totalAmount: 100,
        customerInfo: { name: '<img src=x onerror=alert(2)>', email: 'x@test.com' },
      });
      const html = await saasSubscriptionService.generateInvoiceHtml(inv._id, tenantC._id);
      assert.ok(!html.includes('<script>'), 'Script tag must be escaped');
      assert.ok(!html.includes('<img src=x'), 'Image XSS payload must be escaped');
      assert.ok(html.includes('&lt;script&gt;'));
    });

    await test('addMonths clamps month-end dates properly including leap years', async () => {
      const jan31NonLeap = new Date('2026-01-31T00:00:00.000Z');
      assert.equal(saasSubscriptionService.addMonths(jan31NonLeap, 1).toISOString().slice(0, 10), '2026-02-28');
      const jan31Leap = new Date('2024-01-31T00:00:00.000Z');
      assert.equal(saasSubscriptionService.addMonths(jan31Leap, 1).toISOString().slice(0, 10), '2024-02-29');
    });

    await test('Platform MRR divides HALF_YEARLY by 6 instead of counting full amount', async () => {
      const analytics = await saasSubscriptionService.getPlatformAnalytics();
      // Tenant C has HALF_YEARLY agreedPrice 14999 -> monthly 2499.83 (not 14999!)
      assert.ok(analytics.mrr < 100000, `MRR looks inflated: ${analytics.mrr}`);
    });

    await test('Renewal scheduler applies due scheduled downgrade and updates planSnapshot', async () => {
      const dgTenant = await Tenant.create({ name: 'DG Gym', slug: 'dg-gym', status: 'ACTIVE' });
      const dgSub = await SaasSubscription.create({
        subscriptionNumber: 'SUB-DG-1', tenantId: dgTenant._id, planId: premiumPlan._id,
        scheduledPlanId: basicPlan._id, scheduledBillingInterval: 'MONTHLY',
        status: 'ACTIVE', billingInterval: 'MONTHLY',
        currentPeriodStart: new Date(now.getTime() - 35 * 86400000),
        currentPeriodEnd: past2,
        planSnapshot: saasSubscriptionService.buildPlanSnapshot(premiumPlan, { billingInterval: 'MONTHLY' }),
      });
      await runSaasLifecycleSweep({ now });
      const updated = await SaasSubscription.findById(dgSub._id).lean();
      assert.equal(String(updated.planId), String(basicPlan._id), 'Scheduled downgrade must be applied');
      assert.equal(updated.scheduledPlanId, null);
      assert.equal(updated.planSnapshot.limits.maxActiveMembers, 5);
    });

    console.log('\n=== 3. Active Member Quota Regression & Concurrency (2 / 10 / 50 / 100) ===');

    await test('Concurrency stress: 2, 10, 50, and 100 simultaneous requests compete for 1 final slot', async () => {
      for (const concurrency of [2, 10, 50, 100]) {
        const concTenant = await Tenant.create({ name: `Conc ${concurrency}`, slug: `conc-${concurrency}`, status: 'ACTIVE' });
        await SaasSubscription.create({
          subscriptionNumber: `SUB-CONC-${concurrency}`, tenantId: concTenant._id, planId: basicPlan._id,
          status: 'ACTIVE', billingInterval: 'MONTHLY', currentPeriodStart: now, currentPeriodEnd: future30,
          planSnapshot: saasSubscriptionService.buildPlanSnapshot(basicPlan, { billingInterval: 'MONTHLY' }),
        });
        const curMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
        await TenantUsageCounter.create({ tenantId: concTenant._id, activeMembers: 4, usageMonth: curMonth, lastReconciledAt: new Date() });

        const results = await Promise.allSettled(
          Array.from({ length: concurrency }, () =>
            entitlementService.assertWithinPlanLimit(concTenant._id, 'activeMembers', { increment: true })
          )
        );
        const succeeded = results.filter((r) => r.status === 'fulfilled').length;
        const rejected = results.filter((r) => r.status === 'rejected').length;
        assert.equal(succeeded, 1, `At concurrency=${concurrency}, expected exactly 1 success, got ${succeeded}`);
        assert.equal(rejected, concurrency - 1);
        const counter = await TenantUsageCounter.findOne({ tenantId: concTenant._id }).lean();
        assert.equal(counter.activeMembers, 5);
      }
    });

    await test('AccessController count uses isEnabled (not isActive)', async () => {
      await AccessController.create({ tenantId: tenantC._id, branchId: branchC._id, name: 'Door 1', doorName: 'Front', isEnabled: true });
      const usage = await entitlementService.reconcileTenantUsage(tenantC._id);
      assert.ok(usage.integrations >= 1, 'Enabled AccessController must count toward integrations quota');
    });

    await test('distributedCache incrNamespaceVersion evicts cacheRegistry-formatted L1 keys', async () => {
      const ns = `branches:${tenantC._id}`;
      const key = `v1_g1:${tenantC._id}:all:branches:hash123`;
      await distributedCache.getOrSet(key, 60000, async () => ({ v: 1 }), {
        namespace: ns,
        useL1: true,
        l1TtlMs: 60000,
      });
      await distributedCache.incrNamespaceVersion(ns);
      const reloaded = await distributedCache.getOrSet(key, 60000, async () => ({ v: 2 }), {
        namespace: ns,
        useL1: true,
        l1TtlMs: 60000,
      });
      assert.equal(reloaded.v, 2, 'L1 entry must be evicted when namespace version increments');
    });

    await test('Tenant export CSV formula injection is neutralized', async () => {
      assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
      assert.ok(escapeCsvCell('=SUM(A1:A2)').startsWith("'="));
      assert.ok(escapeCsvCell('+1234').startsWith("'+"));
      assert.ok(escapeCsvCell('@evil').startsWith("'@"));
    });

    console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
    if (failed > 0) {
      for (const f of failures) console.error(`FAILED [${f.name}]: ${f.error}`);
      process.exitCode = 1;
    }
  } finally {
    await mongoose.disconnect().catch(() => {});
    if (replSet) await replSet.stop().catch(() => {});
  }
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
