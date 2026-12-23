const assert = require('assert');
const { createTestEnvironment } = require('./testEnvironment');

async function run() {
  const env = await createTestEnvironment({ name: 'platform_overview_dashboard' });

  const Tenant = require('../models/Tenant');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const SaasPayment = require('../models/SaasPayment');
  const platformService = require('../services/platformService');

  try {
    const plan = await SaasPlan.create({
      name: 'Premium',
      code: 'PREMIUM_OV',
      isPublic: true,
      status: 'PUBLISHED',
      pricing: { monthly: 2000, quarterly: 5500, annual: 20000, currency: 'INR' },
    });

    const liveTenant = await Tenant.create({
      name: 'Live Gym',
      slug: 'live-gym-ov',
      status: 'ACTIVE',
      isTestTenant: false,
      isDeleted: false,
    });
    const sandboxTenant = await Tenant.create({
      name: 'Sandbox Gym',
      slug: 'sandbox-gym-ov',
      status: 'ACTIVE',
      isTestTenant: true,
      isDeleted: false,
    });
    await Tenant.create({
      name: 'Deleted Live Gym',
      slug: 'deleted-live-ov',
      status: 'ARCHIVED',
      isTestTenant: false,
      isDeleted: true,
    });

    const liveSub = await SaasSubscription.create({
      subscriptionNumber: 'SUB-OV-LIVE',
      tenantId: liveTenant._id,
      planId: plan._id,
      status: 'ACTIVE',
      billingInterval: 'MONTHLY',
      planSnapshot: { planName: 'Premium', agreedPrice: 2000, currency: 'INR' },
    });
    const sbxSub = await SaasSubscription.create({
      subscriptionNumber: 'SUB-OV-SBX',
      tenantId: sandboxTenant._id,
      planId: plan._id,
      status: 'ACTIVE',
      billingInterval: 'MONTHLY',
      planSnapshot: { planName: 'Premium', agreedPrice: 2999, currency: 'INR' },
    });
    await SaasPayment.create({
      tenantId: liveTenant._id,
      subscriptionId: liveSub._id,
      planId: plan._id,
      orderId: 'ord_ov_live',
      paymentId: 'pay_ov_live',
      amount: 2000,
      amountPaise: 200000,
      environment: 'LIVE',
      status: 'CAPTURED',
      paidAt: new Date(),
    });
    await SaasPayment.create({
      tenantId: sandboxTenant._id,
      subscriptionId: sbxSub._id,
      planId: plan._id,
      orderId: 'ord_ov_sbx',
      paymentId: 'pay_ov_sbx',
      amount: 2999,
      amountPaise: 299900,
      environment: 'SANDBOX',
      isTestTransaction: true,
      status: 'CAPTURED',
      paidAt: new Date(),
    });

    const liveDash = await platformService.getPlatformDashboard({ days: 30, environment: 'LIVE', refresh: true });
    assert.strictEqual(liveDash.saasBusiness.totalGyms, 1, 'LIVE must exclude sandbox and archived gyms');
    assert.strictEqual(liveDash.saasBusiness.activeGyms, 1);
    assert.strictEqual(liveDash.saasBusiness.newRegistrations, 1);
    assert.strictEqual(liveDash.saasBusiness.payingGyms, 1);
    assert.strictEqual(liveDash.saasBusiness.mrr, 2000, 'LIVE MRR must exclude sandbox MRR');
    assert.strictEqual(liveDash.saasBusiness.arr, 24000);

    const sbxDash = await platformService.getPlatformDashboard({ days: 30, environment: 'SANDBOX', refresh: true });
    assert.strictEqual(sbxDash.saasBusiness.totalGyms, 1, 'SANDBOX must only include test gyms');
    assert.strictEqual(sbxDash.saasBusiness.activeGyms, 1);
    assert.strictEqual(sbxDash.saasBusiness.newRegistrations, 1);

    const allDash = await platformService.getPlatformDashboard({ days: 30, environment: 'ALL', refresh: true });
    assert.strictEqual(allDash.saasBusiness.totalGyms, 2, 'ALL must exclude archived gyms');
    assert.strictEqual(allDash.saasBusiness.newRegistrations, 2);

    console.log('PASS: platformOverviewDashboard.test.js');
  } finally {
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
