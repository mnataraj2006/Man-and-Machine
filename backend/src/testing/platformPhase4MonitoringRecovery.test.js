const assert = require('assert');
const http = require('http');
const { createTestEnvironment } = require('./testEnvironment');

async function run() {
  const env = await createTestEnvironment({ name: 'p4_ops' });
  const app = require('../server');
  const apiServer = http.createServer(app);
  await new Promise((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${apiServer.address().port}`;

  try {
    const User = require('../models/User');
    const Tenant = require('../models/Tenant');
    const Branch = require('../models/Branch');
    const SaasPlan = require('../models/SaasPlan');
    const SaasSubscription = require('../models/SaasSubscription');
    const SaasPayment = require('../models/SaasPayment');
    const SaasWebhookEvent = require('../models/SaasWebhookEvent');
    const OutboxEvent = require('../models/OutboxEvent');
    const MigrationSession = require('../models/MigrationSession');
    const MigrationJob = require('../models/MigrationJob');
    const BiometricDevice = require('../models/BiometricDevice');
    const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
    const generateToken = require('../utils/generateToken');
    const incidentAlertService = require('../services/incidentAlertService');

    const owner = await User.create({
      name: 'Owner P4',
      email: 'p4-owner@gymos.test',
      phone: '9000000401',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });
    const techSupport = await User.create({
      name: 'Tech Support P4',
      email: 'p4-tech@gymos.test',
      phone: '9000000402',
      password: 'Password123!',
      role: 'PLATFORM_TECHNICAL_SUPPORT',
      status: 'ACTIVE',
    });

    const ownerToken = generateToken(owner._id, owner.tokenVersion || 0, null);
    const techToken = generateToken(techSupport._id, techSupport.tokenVersion || 0, null);

    const tenant = await Tenant.create({ name: 'Ops Gym P4', slug: 'ops-gym-p4', status: 'ACTIVE' });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main', city: 'BLR', code: 'OPS4', isActive: true });

    async function api(path, { method = 'GET', token = ownerToken, body = null } = {}) {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch (_) { data = text; }
      return { status: res.status, data };
    }

    // 1. Health & Historical Metrics Bucket
    const healthRes = await api('/api/platform/health');
    assert.strictEqual(healthRes.status, 200);
    assert(healthRes.data.health?.database?.status === 'HEALTHY');

    // Give non-blocking flush a moment, then query historical metrics
    await new Promise((r) => setTimeout(r, 200));
    const histRes = await api('/api/platform/metrics/history?range=24h');
    assert.strictEqual(histRes.status, 200);
    assert.strictEqual(histRes.data.scope, 'INSTANCE_LOCAL');
    assert(histRes.data.buckets.length >= 1, 'Expected at least 1 historical metric bucket');

    // 2. Durable Outbox & Dead-Letter Recovery Safety
    const notifOutbox = await OutboxEvent.create({
      tenantId: tenant._id,
      eventType: 'NOTIFICATION_DISPATCH',
      entityType: 'Notification',
      idempotencyKey: 'idem-notif-p4',
      status: 'DEAD_LETTER',
      attemptCount: 5,
      lastError: 'ETIMEDOUT connecting to SMTP',
    });
    const finOutbox = await OutboxEvent.create({
      tenantId: tenant._id,
      eventType: 'SAAS_PAYMENT_SETTLE',
      entityType: 'SaasPayment',
      idempotencyKey: 'idem-fin-p4',
      status: 'DEAD_LETTER',
      attemptCount: 5,
      lastError: 'Gateway 504 timeout',
    });

    const outboxList = await api('/api/platform/outbox?status=DEAD_LETTER');
    assert.strictEqual(outboxList.status, 200);
    assert.strictEqual(outboxList.data.counts.DEAD_LETTER, 2);
    const notifItem = outboxList.data.items.find((i) => i._id === String(notifOutbox._id));
    assert.strictEqual(notifItem.failureClass, 'TEMPORARY_INFRA');
    assert.strictEqual(notifItem.retryEligible, true);

    // Tech support cannot retry outbox (requires MANAGE_PLATFORM_SETTINGS)
    const techOutboxRetry = await api(`/api/platform/outbox/${notifOutbox._id}/retry`, {
      method: 'POST',
      token: techToken,
      body: { reason: 'Unauthorized attempt' },
    });
    assert.strictEqual(techOutboxRetry.status, 403);

    // Non-idempotent financial outbox event blocked from blind replay
    const finOutboxRetry = await api(`/api/platform/outbox/${finOutbox._id}/retry`, {
      method: 'POST',
      body: { reason: 'Attempt blind financial replay' },
    });
    assert.strictEqual(finOutboxRetry.status, 400);

    // Idempotent notification outbox retry succeeds
    const okOutboxRetry = await api(`/api/platform/outbox/${notifOutbox._id}/retry`, {
      method: 'POST',
      body: { reason: 'SMTP recovered' },
    });
    assert.strictEqual(okOutboxRetry.status, 200);
    assert.strictEqual(okOutboxRetry.data.event.status, 'PENDING');

    // 3. Migration Monitoring, Stalled Detection & Recovery
    const stalledMig = await MigrationSession.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Legacy Gym Excel Import',
      scenario: 'SOFTWARE_ONLY',
      status: 'RUNNING',
      progress: { stage: 'IMPORTING', total: 100, processed: 50, succeeded: 40, failed: 5, skipped: 5 },
      updatedAt: new Date(Date.now() - 30 * 60 * 1000),
    });
    await MigrationSession.updateOne(
      { _id: stalledMig._id },
      { $set: { updatedAt: new Date(Date.now() - 30 * 60 * 1000) } },
      { timestamps: false }
    );
    await MigrationJob.create({
      tenantId: tenant._id,
      sessionId: stalledMig._id,
      status: 'FAILED',
      lastError: 'Worker restarted mid-batch',
    });

    const migList = await api('/api/platform/migrations?status=STALLED');
    assert.strictEqual(migList.status, 200);
    assert.strictEqual(migList.data.items.length, 1);
    assert.strictEqual(migList.data.items[0].isStalled, true);
    assert.strictEqual(migList.data.items[0].progressPct, 50);

    const migFailSummary = await api(`/api/platform/migrations/${stalledMig._id}/failures`);
    assert.strictEqual(migFailSummary.status, 200);

    const migRetry = await api(`/api/platform/migrations/${stalledMig._id}/retry`, {
      method: 'POST',
      body: { reason: 'Resume stalled migration' },
    });
    assert.strictEqual(migRetry.status, 200);
    assert.strictEqual(migRetry.data.status, 'APPROVED');

    const migCancel = await api(`/api/platform/migrations/${stalledMig._id}/cancel`, {
      method: 'POST',
      token: ownerToken,
      body: { reason: 'Cancel after test' },
    });
    // APPROVED isn't blocked from cancel; check 200
    assert.strictEqual(migCancel.status, 200);
    assert.strictEqual(migCancel.data.status, 'CANCELLED');

    // 4. Biometric Device Diagnostics
    const device = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 101,
      deviceName: 'Front Gate eSSL',
      serialNumber: 'ESSL-P4-001',
      status: 'OFFLINE',
      lastSeenAt: new Date(Date.now() - 60 * 60 * 1000),
    });
    await BiometricDeviceCommand.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: device._id,
      serialNumber: 'ESSL-P4-001',
      commandId: 'CMD-P4-001',
      commandType: 'INFO',
      commandPayload: 'INFO',
      status: 'FAILED',
      errorMessage: 'Bridge unreachable',
    });

    const diagRes = await api(`/api/platform/devices/${device._id}/diagnostics`, { token: techToken });
    assert.strictEqual(diagRes.status, 200);
    assert.strictEqual(diagRes.data.diagnosedStage, 'DEVICE_OFFLINE');
    assert.strictEqual(diagRes.data.timeline.length, 1);

    // 5. Communication Health & Phase 3 notificationDefaults Enforcement
    await api('/api/platform/settings', {
      method: 'PUT',
      body: { notificationDefaults: { inAppEnabled: true, emailEnabled: false, whatsappEnabled: false } },
    });
    const commRes = await api('/api/platform/communications/health');
    assert.strictEqual(commRes.status, 200);
    assert.strictEqual(commRes.data.channelsConfigured.emailEnabled, false);

    // 6. Payment & Webhook Monitoring + Ambiguous Refund Reconciliation
    const plan = await SaasPlan.create({
      code: 'OPS_P4',
      name: 'Ops Plan',
      pricing: { monthly: 999, quarterly: 2699, annual: 9999, currency: 'INR' },
    });
    const sub = await SaasSubscription.create({
      subscriptionNumber: 'SUB-OPS-P4',
      tenantId: tenant._id,
      planId: plan._id,
      status: 'ACTIVE',
    });
    const reqRefundPay = await SaasPayment.create({
      tenantId: tenant._id,
      subscriptionId: sub._id,
      planId: plan._id,
      amount: 999,
      amountPaise: 99900,
      environment: 'SANDBOX',
      providerOrderId: 'ord_p4_1',
      providerPaymentId: 'pay_p4_1',
      status: 'CAPTURED',
      refund: { status: 'REQUESTED', amount: 999, reason: 'Ambiguous timeout' },
    });
    const failedWebhook = await SaasWebhookEvent.create({
      provider: 'SANDBOX',
      environment: 'SANDBOX',
      eventId: 'evt_p4_fail_1',
      eventType: 'payment.captured',
      payloadHash: 'hash123',
      status: 'FAILED',
      tenantId: tenant._id,
      errorMessage: 'Transient DB error',
    });

    const payHealthRes = await api('/api/platform/billing/webhook-health');
    assert.strictEqual(payHealthRes.status, 200);
    assert.strictEqual(payHealthRes.data.pendingOrFailedRefunds.length, 1);
    assert.strictEqual(payHealthRes.data.failedWebhooks.length, 1);

    // Tech support cannot reconcile refund
    const techReconcile = await api(`/api/platform/billing/payments/${reqRefundPay._id}/reconcile-refund`, {
      method: 'POST',
      token: techToken,
      body: { verifiedOutcome: 'PROCESSED', reason: 'Unauthorized' },
    });
    assert.strictEqual(techReconcile.status, 403);

    const reconcileOk = await api(`/api/platform/billing/payments/${reqRefundPay._id}/reconcile-refund`, {
      method: 'POST',
      body: { verifiedOutcome: 'PROCESSED', reason: 'Confirmed on Razorpay dashboard' },
    });
    assert.strictEqual(reconcileOk.status, 200);
    assert.strictEqual(reconcileOk.data.payment.status, 'REFUNDED');
    assert.strictEqual(reconcileOk.data.payment.refund.status, 'PROCESSED');

    const replayWebhookOk = await api(`/api/platform/billing/webhooks/${failedWebhook._id}/replay`, {
      method: 'POST',
      body: { reason: 'Reprocessed safely' },
    });
    assert.strictEqual(replayWebhookOk.status, 200);
    assert.strictEqual(replayWebhookOk.data.webhook.status, 'PROCESSED');

    // 7. Persistent Incident Lifecycle & Alert Deduplication
    const a1 = await incidentAlertService.triggerDeduplicatedAlert({
      code: 'TEST_DB_SPIKE',
      severity: 'CRITICAL',
      service: 'MongoDB',
      title: 'MongoDB Latency Spike',
      message: 'DB ping > 500ms',
    });
    const a2 = await incidentAlertService.triggerDeduplicatedAlert({
      code: 'TEST_DB_SPIKE',
      severity: 'CRITICAL',
      service: 'MongoDB',
      title: 'MongoDB Latency Spike',
      message: 'DB ping > 500ms',
    });
    assert.strictEqual(String(a1._id), String(a2._id), 'Alert should be deduplicated');
    assert.strictEqual(a2.occurrenceCount, 2);

    const ackRes = await api(`/api/platform/alerts/${a1._id}/acknowledge`, { method: 'POST' });
    assert.strictEqual(ackRes.status, 200);
    assert.strictEqual(ackRes.data.alert.status, 'ACKNOWLEDGED');

    const incList = await api('/api/platform/incidents');
    assert.strictEqual(incList.status, 200);
    assert(incList.data.items.length >= 1, 'CRITICAL alert should auto-create incident');
    const incId = incList.data.items[0]._id;

    // Resolving without summary must fail 400
    const badResolve = await api(`/api/platform/incidents/${incId}`, {
      method: 'PATCH',
      body: { status: 'RESOLVED' },
    });
    assert.strictEqual(badResolve.status, 400);

    const okResolve = await api(`/api/platform/incidents/${incId}`, {
      method: 'PATCH',
      body: { status: 'RESOLVED', resolutionSummary: 'Connection pool stabilized' },
    });
    assert.strictEqual(okResolve.status, 200);
    assert.strictEqual(okResolve.data.incident.status, 'RESOLVED');

    console.log('ALL PHASE 4 MONITORING & RECOVERY TESTS PASSED');
  } finally {
    await new Promise((resolve) => apiServer.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('PHASE 4 TEST FAILED:', err);
  process.exit(1);
});
