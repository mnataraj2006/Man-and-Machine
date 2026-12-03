const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const crypto = require('crypto');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_for_public_reg_e2e';
process.env.SAAS_BILLING_MODE = 'sandbox';

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const User = require('./src/models/User');
const Branch = require('./src/models/Branch');
const SaasPlan = require('./src/models/SaasPlan');
const SaasSubscription = require('./src/models/SaasSubscription');
const PendingGymRegistration = require('./src/models/PendingGymRegistration');
const paymentGateway = require('./src/services/saasPaymentGatewayService');

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Public plans endpoint returns seeded plans
    const plansRes = await fetch(`${baseUrl}/billing/plans`);
    const plansData = await plansRes.json();
    assert.strictEqual(plansRes.status, 200);
    assert(Array.isArray(plansData.plans) && plansData.plans.length >= 3, 'Expected at least 3 public plans');
    const starter = plansData.plans.find((p) => p.code === 'STARTER');
    const pro = plansData.plans.find((p) => p.code === 'PROFESSIONAL');
    assert(starter && pro, 'Starter and Professional plans should exist');
    console.log('PASS [1]: Public plans loaded from backend');

    // 2. Server-side quote ignores any client price tampering
    const quoteRes = await fetch(`${baseUrl}/billing/public/register/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planId: starter._id, billingInterval: 'MONTHLY', price: 1 }),
    });
    const quoteData = await quoteRes.json();
    assert.strictEqual(quoteRes.status, 200);
    assert.strictEqual(quoteData.pricing.baseAmount, starter.pricing.monthly);
    console.log('PASS [2]: Server-side quote enforced');

    // 3. Initiate registration creates PendingGymRegistration ONLY (no Tenant/User yet)
    const idempotencyKey = `e2e_key_${Date.now()}`;
    const regPayload = {
      planId: starter._id,
      billingInterval: 'MONTHLY',
      idempotencyKey,
      gym: {
        name: 'Apex Barbell Club',
        email: 'contact@apexbarbell.test',
        phone: '9876543210',
        country: 'India',
        state: 'Tamil Nadu',
        city: 'Coimbatore',
        address: '42 Avinashi Road',
      },
      owner: {
        name: 'Arjun Kumar',
        email: 'arjun@apexbarbell.test',
        phone: '9876543210',
        password: 'Password123',
        confirmPassword: 'Password123',
      },
      branch: {
        name: 'Main Branch',
      },
    };

    const initRes = await fetch(`${baseUrl}/billing/public/register/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(regPayload),
    });
    const initData = await initRes.json();
    assert.strictEqual(initRes.status, 201);
    assert(initData.order?.orderId, 'Order ID must be returned');
    assert.strictEqual(await Tenant.countDocuments({ contactEmail: 'contact@apexbarbell.test' }), 0, 'Tenant must NOT be created before payment');
    assert.strictEqual(await User.countDocuments({ email: 'arjun@apexbarbell.test' }), 0, 'Owner must NOT be created before payment');

    // Idempotent retry returns same order
    const retryRes = await fetch(`${baseUrl}/billing/public/register/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(regPayload),
    });
    const retryData = await retryRes.json();
    assert.strictEqual(retryData.order.orderId, initData.order.orderId);
    console.log('PASS [3]: Pending registration created without premature tenant, idempotent on retry');

    // 4. Invalid signature is rejected & creates no tenant
    const badVerifyRes = await fetch(`${baseUrl}/billing/public/register/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId: initData.order.orderId,
        paymentId: 'pay_bad_123',
        signature: 'deadbeef',
      }),
    });
    assert.strictEqual(badVerifyRes.status, 400);
    assert.strictEqual(await Tenant.countDocuments({ contactEmail: 'contact@apexbarbell.test' }), 0);
    console.log('PASS [4]: Invalid signature rejected with no tenant created');

    // 5. Valid payment verification activates Tenant, Owner, Branch, Subscription atomically
    const validPayId = `pay_valid_${crypto.randomBytes(4).toString('hex')}`;
    const validSig = paymentGateway.computeOrderPaymentSignature(initData.order.orderId, validPayId);
    const verifyRes = await fetch(`${baseUrl}/billing/public/register/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId: initData.order.orderId,
        paymentId: validPayId,
        signature: validSig,
      }),
    });
    const verifyData = await verifyRes.json();
    if (verifyRes.status !== 200) {
      console.error('VERIFY ERR:', verifyRes.status, verifyData);
    }
    assert.strictEqual(verifyRes.status, 200);
    assert(verifyData.token && verifyData.tenant?._id && verifyData.branch?._id && verifyData.subscription?._id);

    // Duplicate webhook replay must be idempotent (still 1 tenant, 1 user, 1 subscription)
    const whBody = JSON.stringify({
      eventId: `evt_${Date.now()}`,
      event: 'payment.captured',
      payload: { payment: { entity: { id: validPayId, order_id: initData.order.orderId } } },
    });
    const whSig = paymentGateway.computeWebhookSignature(whBody);
    const whRes = await fetch(`${baseUrl}/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': whSig },
      body: whBody,
    });
    assert.strictEqual(whRes.status, 200);
    assert.strictEqual(await Tenant.countDocuments({ contactEmail: 'contact@apexbarbell.test' }), 1);
    assert.strictEqual(await User.countDocuments({ email: 'arjun@apexbarbell.test' }), 1);
    assert.strictEqual(await SaasSubscription.countDocuments({ tenantId: verifyData.tenant._id }), 1);
    console.log('PASS [5]: Payment verified, tenant/owner/branch/subscription created once, webhook idempotent');

    // 6. Entitlement enforcement on Starter plan
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${verifyData.token}`,
    };

    const bioRes = await fetch(`${baseUrl}/biometric/devices`, { headers: authHeaders });
    assert.strictEqual(bioRes.status, 403, 'Starter plan must block Biometric API');
    const repRes = await fetch(`${baseUrl}/reports/summary`, { headers: authHeaders });
    assert.strictEqual(repRes.status, 403, 'Starter plan must block Advanced Reports API');
    const finRes = await fetch(`${baseUrl}/admin/finance/summary`, { headers: authHeaders });
    assert.strictEqual(finRes.status, 403, 'Starter plan must block Finance API');
    const waRes = await fetch(`${baseUrl}/whatsapp/connection`, { headers: authHeaders });
    assert.strictEqual(waRes.status, 403, 'Starter plan must block WhatsApp API');

    // Second branch on 1-branch Starter plan must be blocked
    const branch2Res = await fetch(`${baseUrl}/admin/branches`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ name: 'Branch Two', city: 'Madurai' }),
    });
    assert.strictEqual(branch2Res.status, 403, 'Starter plan must block 2nd branch');

    // Core allowed feature (clients) works
    const clientsRes = await fetch(`${baseUrl}/admin/clients`, { headers: authHeaders });
    assert.strictEqual(clientsRes.status, 200, 'Core clients API must be allowed on Starter');
    console.log('PASS [6]: Starter plan entitlements & branch limit enforced on backend');

    // 7. Upgrading subscription to Professional unlocks gated features
    await SaasSubscription.updateOne(
      { _id: verifyData.subscription._id },
      { $set: { planId: pro._id } }
    );
    const bioAfterRes = await fetch(`${baseUrl}/biometric/devices`, { headers: authHeaders });
    assert.strictEqual(bioAfterRes.status, 200, 'Professional plan must unlock Biometric API');
    const repAfterRes = await fetch(`${baseUrl}/reports/summary`, { headers: authHeaders });
    assert.strictEqual(repAfterRes.status, 200, 'Professional plan must unlock Reports API');
    console.log('PASS [7]: Plan upgrade immediately unlocks backend entitlements');

    console.log('\nALL PUBLIC REGISTRATION, PAYMENT & ENTITLEMENT E2E TESTS PASSED!');
  } finally {
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
