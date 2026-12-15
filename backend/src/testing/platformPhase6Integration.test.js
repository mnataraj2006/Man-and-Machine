const assert = require('assert');
const { createTestEnvironment } = require('./testEnvironment');

async function run() {
  const env = await createTestEnvironment({ name: 'p6_int' });
  try {
    const User = require('../models/User');
    const Tenant = require('../models/Tenant');
    const OutboxEvent = require('../models/OutboxEvent');
    const OperationalMetricBucket = require('../models/OperationalMetricBucket');
    const OperationalAlert = require('../models/OperationalAlert');
    const SchedulerHeartbeat = require('../models/SchedulerHeartbeat');
    const Notification = require('../models/Notification');
    const { runMonitoringCycle } = require('../services/platformMonitoringSchedulerService');

    const owner = await User.create({
      name: 'Owner P6',
      email: 'p6-owner@gymos.test',
      phone: '9000000601',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });
    const tenant = await Tenant.create({ name: 'P6 Gym', slug: 'p6-gym', status: 'ACTIVE' });

    await OutboxEvent.create({
      tenantId: tenant._id,
      eventType: 'NOTIFICATION_DISPATCH',
      entityType: 'Notification',
      idempotencyKey: 'idem-p6-sched',
      status: 'DEAD_LETTER',
      attemptCount: 5,
      lastError: 'ETIMEDOUT',
    });

    // Run independent monitoring cycle WITHOUT calling /api/platform/health
    const res = await runMonitoringCycle();
    assert.strictEqual(res.skipped, false, `Expected monitoring cycle to execute, got: ${JSON.stringify(res)}`);
    assert(res.bucketId, 'Monitoring cycle must flush OperationalMetricBucket');

    const bucketCount = await OperationalMetricBucket.countDocuments({});
    assert(bucketCount >= 1, 'Historical metric bucket should exist without dashboard visits');

    const hb = await SchedulerHeartbeat.findOne({ schedulerKey: 'platformMonitoringScheduler' }).lean();
    assert(hb && hb.lastSuccessAt, 'Scheduler heartbeat must be recorded');

    const alert = await OperationalAlert.findOne({ code: 'OUTBOX_DEAD_LETTER_BACKLOG' }).lean();
    assert(alert && alert.status === 'FIRING', 'Operational alert must fire independently');

    const notif = await Notification.findOne({ userId: owner._id, category: 'SYSTEM' }).lean();
    assert(notif && notif.title.includes('[HIGH]'), 'Operator in-app alert notification must be dispatched');

    console.log('ALL PHASE 6 INDEPENDENT MONITORING & ALERT TESTS PASSED');
  } finally {
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('PHASE 6 TEST FAILED:', err);
  process.exit(1);
});
