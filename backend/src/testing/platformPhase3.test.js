process.env.NODE_ENV = 'test';
process.env.MFA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.JWT_SECRET = 'phase3_test_secret_minimum_32_chars_long';
process.env.DISABLE_MONGO_TRANSACTIONS = '1';

const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const User = require('../models/User');
const Tenant = require('../models/Tenant');
const SaasPlan = require('../models/SaasPlan');
const SaasPayment = require('../models/SaasPayment');
const SaasInvoice = require('../models/SaasInvoice');
const SaasSubscription = require('../models/SaasSubscription');
const OutboxEvent = require('../models/OutboxEvent');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const providers = require('../services/infrastructureProvidersService');
const ops = require('../services/platformPhase3OpsService');
const { closeQueueConnections } = require('../jobs/queueRedis');

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    const owner = await User.create({
      name: 'PO Phase 3',
      email: 'po3@gymos.test',
      phone: '9000000001',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });
    const tenant = await Tenant.create({
      name: 'Phase 3 Gym',
      slug: 'phase3-gym',
      status: 'ACTIVE',
      contactEmail: 'p3@gymos.test',
      contactPhone: '9000000002',
    });
    const plan = await SaasPlan.create({
      name: 'Pro P3',
      code: 'PRO_P3',
      isPublic: true,
      status: 'PUBLISHED',
      pricing: { monthly: 2000, quarterly: 5500, annual: 20000, currency: 'INR' },
    });

    // 1. 3A Unified Provider Layer
    console.log('1. Testing 3A unified infrastructure provider layer...');
    delete process.env.RENDER_API_KEY;
    delete process.env.VERCEL_TOKEN;
    const unconfRender = await providers.getRenderStatus({ forceRefresh: true });
    assert.strictEqual(unconfRender.status, 'NOT_CONFIGURED');

    providers.setProviderAdapterForTests('RENDER', async () => ({
      provider: 'RENDER',
      configurationStatus: 'CONFIGURED',
      connectionStatus: 'CONNECTED',
      status: 'HEALTHY',
      lastSuccessfulCheck: new Date().toISOString(),
      dataFreshness: 'FRESH',
    }));
    const healthyRender = await providers.getRenderStatus({ forceRefresh: true });
    assert.strictEqual(healthyRender.status, 'HEALTHY');

    // Outage falls back to cached STALE
    providers.setProviderAdapterForTests('RENDER', async () => {
      throw new Error('Simulated timeout');
    });
    const staleRender = await providers.getRenderStatus({ forceRefresh: true });
    assert.strictEqual(staleRender.status, 'STALE');
    assert.strictEqual(staleRender.dataFreshness, 'STALE');

    const mongoStatus = await providers.getMongoDbStatus({ forceRefresh: true });
    assert.strictEqual(mongoStatus.status, 'HEALTHY');
    assert.strictEqual(mongoStatus.metadata.monitoringSource, 'APPLICATION_ONLY');
    providers.resetProviderAdaptersForTests();
    console.log('   ✓ 3A provider monitoring verified.');

    // 2. 3B Queue Management & Protected Queue Refusal
    console.log('2. Testing 3B queue registry & protections...');
    const qOverview = await ops.listQueuesOverview();
    assert.ok(qOverview.queues.length >= 6, 'Must discover queues dynamically from registry');

    const bioPauseErr = await ops.pauseQueue({ queueName: 'biometric-retry', reason: 'test', actorUser: owner }).catch((e) => e);
    assert.strictEqual(bioPauseErr.statusCode, 403, 'Critical biometric queue must block routine pause');

    const finRetryErr = await ops.retryEligibleFailedJob({ queueName: 'saas-renewal', jobId: '123', actorUser: owner }).catch((e) => e);
    assert.strictEqual(finRetryErr.statusCode, 403, 'Financial queue must refuse blind job retry');
    console.log('   ✓ 3B queue controls verified.');

    // 3. 3B Scheduled Tasks & Outbox
    console.log('3. Testing 3B scheduled tasks & outbox...');
    const schedList = ops.listScheduledTasks();
    assert.ok(schedList.tasks.some((t) => t.taskId === 'tenant-export-expiry'));
    assert.ok(schedList.tasks.some((t) => t.taskId === 'dunning-follow-up'));
    await OutboxEvent.create({
      tenantId: tenant._id,
      eventType: 'TEST_DEAD_LETTER',
      entityType: 'Test',
      idempotencyKey: 'dl-1',
      status: 'DEAD_LETTER',
      lastError: 'Simulated failure',
    });
    const outbox = await ops.getOutboxOverview();
    assert.strictEqual(outbox.counts.DEAD_LETTER, 1);
    const comms = await ops.getCommunicationOverview();
    assert.ok(comms.dunning !== undefined);
    console.log('   ✓ 3B scheduled tasks, outbox & comms verified.');

    // 4. 3D Financial Reconciliation, Refund Reconciliation & Dry-Run Invoice Maintenance
    console.log('4. Testing 3D financial & refund reconciliation + dry-run maintenance...');
    const sub = await SaasSubscription.create({
      subscriptionNumber: 'SUB-P3-001',
      tenantId: tenant._id,
      planId: plan._id,
      status: 'ACTIVE',
      billingInterval: 'MONTHLY',
      planSnapshot: { planName: 'Pro P3', agreedPrice: 2000, currency: 'INR' },
    });
    await SaasPayment.create({
      tenantId: tenant._id,
      subscriptionId: sub._id,
      planId: plan._id,
      orderId: 'ord_live_1',
      paymentId: 'pay_live_1',
      amount: 2000,
      amountPaise: 200000,
      environment: 'LIVE',
      status: 'REFUNDED',
    });
    await SaasInvoice.create({
      tenantId: tenant._id,
      subscriptionId: sub._id,
      planId: plan._id,
      planName: 'Pro P3',
      invoiceNumber: 'INV-BAD-001',
      subtotal: 2000,
      discountAmount: 500,
      taxableAmount: 1500,
      taxAmount: 270,
      totalAmount: 9999, // mismatch!
      periodStart: new Date(),
      periodEnd: new Date(Date.now() + 30 * 86400000),
      environment: 'LIVE',
      status: 'PAID',
    });
    const reconLive = await ops.runFinancialReconciliation({ environment: 'LIVE' });
    assert.ok(reconLive.findings.some((f) => f.type === 'INVOICE_TOTAL_MISMATCH'));
    const reconSbx = await ops.runFinancialReconciliation({ environment: 'SANDBOX' });
    assert.strictEqual(reconSbx.discrepancyCount, 0, 'LIVE mismatch must not appear in SANDBOX filter');

    const refunds = await ops.getRefundReconciliation();
    assert.strictEqual(refunds.total, 1);

    const preview = await ops.previewInvoiceMaintenance({ environment: 'LIVE', actorUser: owner });
    assert.strictEqual(preview.affectedCount, 1);

    // Stale previewHash must return 409
    const stalePrevErr = await ops
      .executeInvoiceMaintenance({ previewId: preview.previewId, previewHash: 'wrong-hash', reason: 'test', actorUser: owner })
      .catch((e) => e);
    assert.strictEqual(stalePrevErr.statusCode, 409);

    const execRes = await ops.executeInvoiceMaintenance({
      previewId: preview.previewId,
      previewHash: preview.previewHash,
      reason: 'Reviewed invoice mismatch for finance follow-up',
      actorUser: owner,
    });
    assert.strictEqual(execRes.executed, true);
    // Replay of already-consumed durable preview must return 409
    const replayErr = await ops
      .executeInvoiceMaintenance({ previewId: preview.previewId, previewHash: preview.previewHash, reason: 'replay', actorUser: owner })
      .catch((e) => e);
    assert.strictEqual(replayErr.statusCode, 409);
    assert.ok(await PlatformAuditLog.exists({ action: 'INVOICE_MAINTENANCE_ACKNOWLEDGED' }));
    console.log('   ✓ 3D financial & refund reconciliation + dry-run maintenance verified.');

    console.log('\nPASS: platformPhase3.test.js');
  } finally {
    providers.resetProviderAdaptersForTests();
    await closeQueueConnections();
    await mongoose.disconnect();
    await mongod.stop();
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
