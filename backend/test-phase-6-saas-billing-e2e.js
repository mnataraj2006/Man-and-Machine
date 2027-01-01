const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-phase-6-saas-billing-secret-123456';
process.env.SAAS_BILLING_MODE = 'sandbox';

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const ClientProfile = require('./src/models/ClientProfile');
const BiometricDevice = require('./src/models/BiometricDevice');
const BiometricUserMapping = require('./src/models/BiometricUserMapping');
const BiometricEnrollment = require('./src/models/BiometricEnrollment');
const FinanceCounter = require('./src/models/FinanceCounter');
const SaasPlan = require('./src/models/SaasPlan');
const SaasSubscription = require('./src/models/SaasSubscription');
const SaasPayment = require('./src/models/SaasPayment');
const SaasInvoice = require('./src/models/SaasInvoice');
const SaasBillingConfig = require('./src/models/SaasBillingConfig');
const generateToken = require('./src/utils/generateToken');
const paymentGateway = require('./src/services/saasPaymentGatewayService');
const saasSubscriptionService = require('./src/services/saasSubscriptionService');
const { runSaasLifecycleSweep } = require('./src/services/saasRenewalSchedulerService');

function httpReq(server, { method = 'GET', path, body = null, headers = {}, rawBody = null }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = rawBody !== null ? rawBody : body !== null ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload !== null) {
      if (!reqHeaders['Content-Type']) reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      { hostname: '127.0.0.1', port: addr.port, path, method, headers: reqHeaders },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          try {
            resolve({ status: res.statusCode, data: JSON.parse(raw), raw });
          } catch {
            resolve({ status: res.statusCode, raw });
          }
        });
      }
    );

    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    // Enable Indian GST on platform config for invoice & tax testing
    await SaasBillingConfig.findOneAndUpdate(
      { key: 'PLATFORM_SAAS_CONFIG' },
      {
        $set: {
          defaultTrialDays: 14,
          defaultGracePeriodDays: 7,
          'taxConfig.gstEnabled': true,
          'taxConfig.gstRatePercent': 18,
          'taxConfig.sellerState': 'Tamil Nadu',
        },
      },
      { upsert: true }
    );

    const platformAdmin = await User.create({
      name: 'Platform Owner',
      email: 'platform@manandmachine.test',
      phone: '9999999999',
      password: 'Password@123',
      role: 'PLATFORM_ADMIN',
      status: 'ACTIVE',
    });

    const tenantA = await Tenant.create({
      name: 'Titan Gym A',
      slug: 'titan-gym-a',
      contactEmail: 'ownerA@titan.test',
      state: 'Tamil Nadu',
      gstin: '33AAAAA0000A1Z5',
      status: 'ACTIVE',
    });
    const tenantB = await Tenant.create({
      name: 'Apex Gym B',
      slug: 'apex-gym-b',
      contactEmail: 'ownerB@apex.test',
      state: 'Karnataka',
      status: 'ACTIVE',
    });

    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Titan Main', code: 'TIT1', city: 'Chennai' });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Apex Main', code: 'APX1', city: 'Bengaluru' });

    const adminA = await User.create({
      name: 'Owner A',
      email: 'ownerA@titan.test',
      phone: '9000000001',
      password: 'Password@123',
      role: 'ADMIN',
      tenantId: tenantA._id,
      status: 'ACTIVE',
    });
    const adminB = await User.create({
      name: 'Owner B',
      email: 'ownerB@apex.test',
      phone: '9000000002',
      password: 'Password@123',
      role: 'ADMIN',
      tenantId: tenantB._id,
      status: 'ACTIVE',
    });
    const clientUserA = await User.create({
      name: 'Gym Member A',
      email: 'memberA@titan.test',
      phone: '9000000003',
      password: 'Password@123',
      role: 'CLIENT',
      tenantId: tenantA._id,
      branchId: branchA._id,
      status: 'ACTIVE',
    });

    const platformToken = generateToken(platformAdmin);
    const tokenA = generateToken(adminA);
    const tokenB = generateToken(adminB);
    const clientTokenA = generateToken(clientUserA);

    // 23 & 24. Authorization checks (Platform Admin vs Tenant Admin vs Client)
    const tenantToPlatform = await httpReq(server, {
      method: 'GET',
      path: '/api/billing/platform/analytics',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(tenantToPlatform.status, 403);

    const clientToBilling = await httpReq(server, {
      method: 'GET',
      path: '/api/billing/overview',
      headers: { Authorization: `Bearer ${clientTokenA}` },
    });
    assert.strictEqual(clientToBilling.status, 403);
    console.log('PASS [23-24]: Platform-admin and Tenant-admin RBAC enforced');

    // 1 & 2. Dynamic plan creation & price updates
    const planCreateRes = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/platform/plans',
      headers: { Authorization: `Bearer ${platformToken}` },
      body: {
        code: 'GROWTH_TEST',
        name: 'Growth Test',
        description: 'Custom test plan',
        pricing: { monthly: 1000, quarterly: 2700, annual: 10000, currency: 'INR' },
        trialDays: 14,
        limits: { maxBranches: 2, maxActiveMembers: 100, maxEmployees: 5, maxBiometricDevices: 1, maxStorageMb: 1024 },
        enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'ATTENDANCE_TRACKING', 'BIOMETRIC_INTEGRATION', 'EMAIL_NOTIFICATIONS'],
        isPublic: true,
        status: 'PUBLISHED',
      },
    });
    assert.strictEqual(planCreateRes.status, 201);
    const growthPlan = planCreateRes.data.plan;

    const planUpdateRes = await httpReq(server, {
      method: 'PUT',
      path: `/api/billing/platform/plans/${growthPlan._id}`,
      headers: { Authorization: `Bearer ${platformToken}` },
      body: {
        pricing: { monthly: 2000, quarterly: 5400, annual: 20000, currency: 'INR' },
      },
    });
    assert.strictEqual(planUpdateRes.status, 200);
    assert.strictEqual(planUpdateRes.data.plan.pricing.monthly, 2000);
    console.log('PASS [1-2]: Dynamic plan creation and price update verified');

    // 3, 4, 5. Trial creation, duplicate trial rejection, trial extension, trial expiry
    const trialRes = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/trial/start',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { planId: growthPlan._id },
    });
    assert.strictEqual(trialRes.status, 201);
    const subA = trialRes.data.subscription;
    assert.strictEqual(subA.status, 'TRIALING');

    // Duplicate trial rejected
    const dupTrial = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/trial/start',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { planId: growthPlan._id },
    });
    assert.strictEqual(dupTrial.status, 409);

    // Trial extension by platform admin (with legitimate step-up verification)
    const { issueStepUpToken } = require('./src/services/stepUpAuthService');
    const stepUpExt = await issueStepUpToken({
      userId: platformAdmin._id,
      action: 'SUBSCRIPTION_MODIFY',
      targetId: String(subA._id),
      password: 'Password@123',
    });
    const extRes = await httpReq(server, {
      method: 'POST',
      path: `/api/billing/platform/subscriptions/${subA._id}/extend-trial`,
      headers: {
        Authorization: `Bearer ${platformToken}`,
        'x-step-up-token': stepUpExt.stepUpToken,
      },
      body: { extraDays: 7, reason: 'Sales courtesy' },
    });
    assert.strictEqual(extRes.status, 200);

    // Trial expiry via lifecycle sweep
    await SaasSubscription.updateOne(
      { _id: subA._id },
      { $set: { trialEndDate: new Date(Date.now() - 3600 * 1000) } }
    );
    const sweep1 = await runSaasLifecycleSweep();
    assert.strictEqual(sweep1.trialsExpired, 1);
    const expiredSubA = await SaasSubscription.findById(subA._id).lean();
    assert.strictEqual(expiredSubA.status, 'EXPIRED');
    console.log('PASS [3-5]: Trial creation, duplicate prevention, extension, and expiry verified');

    // 7. Invalid status transition check
    await assert.rejects(
      async () => saasSubscriptionService.suspendSubscription(subA._id, 'Invalid from EXPIRED'),
      /Invalid subscription status transition/
    );
    console.log('PASS [7]: Controlled subscription state machine enforced');

    // 8, 9, 10, 20, 21. Checkout order creation (backend pricing + GST), invalid signature rejection, valid verification, SaaS invoice numbering
    const orderRes = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/checkout/order',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { planId: growthPlan._id, billingInterval: 'MONTHLY', amount: 1 }, // tampered amount=1 must be ignored
    });
    assert.strictEqual(orderRes.status, 201);
    const { order, payment, invoice } = orderRes.data;
    // 2000 + 18% GST (9% CGST + 9% SGST for Tamil Nadu) = 2360
    assert.strictEqual(invoice.subtotal, 2000);
    assert.strictEqual(invoice.taxConfig.cgstAmount, 180);
    assert.strictEqual(invoice.taxConfig.sgstAmount, 180);
    assert.strictEqual(invoice.totalAmount, 2360);
    assert.ok(invoice.invoiceNumber.startsWith('MM-SAAS-'));

    // Invalid signature rejected
    const badVerify = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/checkout/verify',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { orderId: order.orderId, paymentId: 'pay_sbx_001', signature: 'tampered_sig' },
    });
    assert.strictEqual(badVerify.status, 400);

    // Valid signature activates subscription
    const validSig = paymentGateway.computeOrderPaymentSignature(order.orderId, 'pay_sbx_001');
    const goodVerify = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/checkout/verify',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { orderId: order.orderId, paymentId: 'pay_sbx_001', signature: validSig },
    });
    assert.strictEqual(goodVerify.status, 200);
    assert.strictEqual(goodVerify.data.subscription.status, 'ACTIVE');
    assert.strictEqual(goodVerify.data.invoice.status, 'PAID');
    console.log('PASS [8-10, 20-21]: Checkout, GST invoice numbering, signature verification, activation');

    // 11 & 12. Duplicate webhook & out-of-order webhook handling
    const whPayload = JSON.stringify({
      eventId: 'evt_test_001',
      event: 'payment.failed',
      payload: { payment: { entity: { id: 'pay_sbx_001', order_id: order.orderId } } },
    });
    const whSig = paymentGateway.computeWebhookSignature(whPayload);
    const wh1 = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/webhook',
      headers: { 'x-saas-webhook-signature': whSig, 'Content-Type': 'application/json' },
      rawBody: whPayload,
    });
    assert.strictEqual(wh1.status, 200);
    // Out-of-order payment.failed must NOT downgrade already CAPTURED payment
    const payAfterWh = await SaasPayment.findById(payment._id).lean();
    assert.strictEqual(payAfterWh.status, 'CAPTURED');

    // Duplicate webhook rejected/deduplicated
    const whDup = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/webhook',
      headers: { 'x-saas-webhook-signature': whSig, 'Content-Type': 'application/json' },
      rawBody: whPayload,
    });
    assert.strictEqual(whDup.status, 200);
    assert.strictEqual(whDup.data.duplicate, true);
    console.log('PASS [11-12]: Idempotent webhook and out-of-order protection verified');

    // 6 & 22. Cross-tenant billing access rejection
    const crossInv = await httpReq(server, {
      method: 'GET',
      path: `/api/billing/invoices/${invoice._id}`,
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.strictEqual(crossInv.status, 403);
    const crossVerify = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/checkout/verify',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { orderId: order.orderId, paymentId: 'pay_sbx_001', signature: validSig },
    });
    assert.strictEqual(crossVerify.status, 403);
    console.log('PASS [6, 22]: Cross-tenant billing access rejected (403)');

    // 18 & 19. Resource limit enforcement & concurrent creation (maxBiometricDevices = 1)
    const [conc1, conc2] = await Promise.all([
      httpReq(server, {
        method: 'POST',
        path: '/api/biometric/devices',
        headers: { Authorization: `Bearer ${tokenA}` },
        body: {
          branchId: String(branchA._id),
          deviceName: 'Device 1',
          serialNumber: 'TITAN_DEV_001',
          devicePurpose: 'CHECK_IN',
        },
      }),
      httpReq(server, {
        method: 'POST',
        path: '/api/biometric/devices',
        headers: { Authorization: `Bearer ${tokenA}` },
        body: {
          branchId: String(branchA._id),
          deviceName: 'Device 2',
          serialNumber: 'TITAN_DEV_002',
          devicePurpose: 'CHECK_OUT',
        },
      }),
    ]);
    const statuses = [conc1.status, conc2.status].sort();
    assert.deepStrictEqual(statuses, [201, 403], `Expected [201, 403], got ${JSON.stringify(statuses)}`);
    const createdDev = conc1.status === 201 ? conc1.data.device : conc2.data.device;
    console.log('PASS [18-19]: Concurrent resource limit enforcement (1 allowed, 1 rejected with 403)');

    // Create gym member, biometric mapping, and gym FinanceCounter to test preservation (26, 27, 28)
    const gymClientA = await ClientProfile.create({
      tenantId: tenantA._id,
      userId: clientUserA._id,
      branchId: branchA._id,
      name: 'Gym Member A',
      phone: '9000000003',
      clientId: 'TIT-1001',
      status: 'ACTIVE',
    });
    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      clientProfileId: gymClientA._id,
      deviceId: createdDev._id,
      branchId: branchA._id,
      biometricUserId: '1001',
      status: 'ACTIVE',
    });
    await BiometricEnrollment.create({
      tenantId: tenantA._id,
      clientProfileId: gymClientA._id,
      branchId: branchA._id,
      assignedDeviceId: createdDev._id,
      biometricUserId: '1001',
      status: 'ENROLLED',
      faceEnrollmentStatus: 'ENROLLED',
    });
    await FinanceCounter.create({ tenantId: tenantA._id, key: `INV-${tenantA._id}-2026`, seq: 42 });

    // 13, 14, 15, 16. Renewal overdue -> GRACE_PERIOD -> SUSPENDED + duplicate renewal prevention
    await SaasSubscription.updateOne(
      { _id: subA._id },
      { $set: { currentPeriodEnd: new Date(Date.now() - 3600 * 1000) } }
    );
    const [sweepGrace1, sweepGrace2] = await Promise.all([
      runSaasLifecycleSweep(),
      runSaasLifecycleSweep(),
    ]);
    const graceTotal = (sweepGrace1.movedToGracePeriod || 0) + (sweepGrace2.movedToGracePeriod || 0);
    assert.strictEqual(graceTotal, 1, 'Concurrent sweep must move subscription to GRACE_PERIOD exactly once');

    await SaasSubscription.updateOne(
      { _id: subA._id },
      { $set: { gracePeriodEnd: new Date(Date.now() - 3600 * 1000) } }
    );
    const sweepSuspend = await runSaasLifecycleSweep();
    assert.strictEqual(sweepSuspend.suspended, 1);

    // Suspended tenant cannot access gym operational APIs, CAN access /api/billing/overview
    const blockedOp = await httpReq(server, {
      method: 'GET',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(blockedOp.status, 403);

    const allowedBilling = await httpReq(server, {
      method: 'GET',
      path: '/api/billing/overview',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(allowedBilling.status, 200);
    console.log('PASS [13-16]: Grace period, suspension, distributed lock, and billing-only access while suspended');

    // 26, 27, 28. Verify gym finance counter, member, and biometric data are untouched
    const counterCheck = await FinanceCounter.findOne({ key: `INV-${tenantA._id}-2026` }).lean();
    const mappingCheck = await BiometricUserMapping.findOne({ tenantId: tenantA._id, biometricUserId: '1001' }).lean();
    const enrollCheck = await BiometricEnrollment.findOne({ tenantId: tenantA._id, clientProfileId: gymClientA._id }).lean();
    assert.strictEqual(counterCheck.seq, 42);
    assert.ok(mappingCheck && enrollCheck && enrollCheck.faceEnrollmentStatus === 'ENROLLED');
    console.log('PASS [26-28]: Gym finance counters, members, and biometric templates preserved during suspension');

    // 17. Tenant reactivation via platform admin override (with step-up verification)
    const stepUpReactSub = await issueStepUpToken({
      userId: platformAdmin._id,
      action: 'SUBSCRIPTION_MODIFY',
      targetId: String(subA._id),
      password: 'Password@123',
    });
    const reactRes = await httpReq(server, {
      method: 'POST',
      path: `/api/billing/platform/subscriptions/${subA._id}/reactivate`,
      headers: {
        Authorization: `Bearer ${platformToken}`,
        'x-step-up-token': stepUpReactSub.stepUpToken,
      },
      body: { reason: 'Manual bank transfer verified' },
    });
    assert.strictEqual(reactRes.status, 200);
    assert.strictEqual(reactRes.data.subscription.status, 'ACTIVE');

    const restoredOp = await httpReq(server, {
      method: 'GET',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(restoredOp.status, 200);
    console.log('PASS [17]: Tenant reactivation restores full access immediately');

    // 25. Subscription cancellation (period-end then immediate)
    const cancelPeriodRes = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/cancel',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { immediate: false, reason: 'Closing season' },
    });
    assert.strictEqual(cancelPeriodRes.status, 200);
    assert.strictEqual(cancelPeriodRes.data.subscription.cancelAtPeriodEnd, true);

    const cancelImmRes = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/cancel',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { immediate: true, reason: 'Immediate stop' },
    });
    assert.strictEqual(cancelImmRes.status, 200);
    assert.strictEqual(cancelImmRes.data.subscription.status, 'CANCELLED');
    console.log('PASS [25]: Subscription cancellation (period-end & immediate) verified');

    console.log('\nALL 28 PHASE 6 SAAS SUBSCRIPTION & BILLING E2E TESTS PASSED!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongod.stop();
  }
}

run().catch((err) => {
  console.error('Phase 6 E2E test failed:', err);
  process.exit(1);
});
