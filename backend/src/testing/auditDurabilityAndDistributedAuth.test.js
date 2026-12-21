const assert = require('assert');
const { createTestEnvironment } = require('./testEnvironment');

async function run() {
  let redisServer = null;
  const env = await createTestEnvironment({ name: 'audit_durability_redis_auth' });

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const PlatformAuditLog = require('../models/PlatformAuditLog');
  const OutboxEvent = require('../models/OutboxEvent');
  const {
    enqueueOutboxEvent,
    processOutboxBatch,
    getDefaultOutboxHandlers,
  } = require('../services/outboxService');
  const {
    persistAuditOutboxEvent,
    getPendingAuditEventsCount,
  } = require('../services/employeeAuditService');

  try {
    await Promise.all([
      Tenant.init(),
      Branch.init(),
      User.init(),
      PlatformAuditLog.init(),
      OutboxEvent.init(),
    ]);

    const tenant = await Tenant.create({ name: 'Durability Gym', slug: 'durability-gym', status: 'ACTIVE' });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main', city: 'Chennai', code: 'DR', isActive: true });
    const actor = await User.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Admin Actor',
      email: 'actor-dur@test.com',
      phone: '9000004001',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });

    // 1. Audit Outbox Durability + Default Production Worker Handler + Idempotency
    const idemKey = `dur-audit-${Date.now()}`;
    const eventDoc = await enqueueOutboxEvent({
      tenantId: tenant._id,
      eventType: 'AUDIT_EVENT_RECORD',
      entityType: 'ClientProfile',
      idempotencyKey: idemKey,
      payload: {
        tenantId: tenant._id,
        branchId: branch._id,
        actorUserId: actor._id,
        actorName: actor.name,
        actorRole: actor.role,
        actorType: 'OWNER',
        module: 'MEMBERS',
        action: 'MEMBER_STATUS_CHANGED',
        targetEntity: 'ClientProfile',
        targetId: '1001',
        reason: 'Production outbox handler verification',
        outcome: 'SUCCESS',
        severity: 'SENSITIVE',
      },
    });

    const pendingBefore = await getPendingAuditEventsCount(tenant._id);
    assert.strictEqual(pendingBefore, 1, `Expected 1 pending audit event, got ${pendingBefore}`);

    // Use the exact handler map invoked by startOutboxWorker()
    const batchRes = await processOutboxBatch({
      limit: 10,
      handlerMap: getDefaultOutboxHandlers(),
    });
    assert.strictEqual(batchRes.completed, 1, `Expected 1 completed event via default handler, got ${batchRes.completed}`);
    assert.strictEqual(await getPendingAuditEventsCount(tenant._id), 0, 'Expected 0 pending events after worker batch');

    // Replay the same event again to prove strict idempotency
    await persistAuditOutboxEvent(eventDoc);
    const matchingLogs = await PlatformAuditLog.find({
      tenantId: tenant._id,
      'metadata.outboxIdempotencyKey': idemKey,
    }).lean();
    assert.strictEqual(matchingLogs.length, 1, `Expected strictly 1 audit log after replay, got ${matchingLogs.length}`);
    console.log('PASS: 1. Default outbox worker handler persists AUDIT_EVENT_RECORD idempotently (0 duplicates on replay)');

    // 2. Real Redis Distributed Authentication Revocation Verification
    let RedisMemoryServer;
    try {
      ({ RedisMemoryServer } = require('redis-memory-server'));
    } catch {
      console.log('BLOCKED: redis-memory-server not available in environment');
      return;
    }

    redisServer = new RedisMemoryServer();
    const host = await redisServer.getHost();
    const port = await redisServer.getPort();
    const redisUrl = `redis://${host}:${port}`;

    process.env.REDIS_ENABLED = 'true';
    process.env.REDIS_URL = redisUrl;
    const redisManager = require('../config/redis');
    await redisManager.initRedis();
    // Wait briefly for ioredis ready state
    const client = redisManager.getClient();
    if (client && client.status !== 'ready') {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Redis ready timeout')), 5000);
        client.once('ready', () => { clearTimeout(timer); resolve(); });
        client.once('error', (err) => { clearTimeout(timer); reject(err); });
      });
    }

    const platformConfigCache = require('../services/platformConfigCache');
    const subscribed = await platformConfigCache.ensurePubSubSubscribed();
    assert.strictEqual(subscribed, true, 'Expected Redis Pub/Sub subscription to succeed');

    const receivedEvents = [];
    platformConfigCache.registerAuthInvalidationListener((uid) => {
      receivedEvents.push(uid);
    });

    const pubRes = await platformConfigCache.publishInvalidation({
      type: 'USER_AUTH',
      userId: String(actor._id),
      minTokenVersion: 2,
    });
    assert.strictEqual(pubRes.distributed, true, `Expected distributed=true with real Redis, got ${JSON.stringify(pubRes)}`);
    assert.strictEqual(pubRes.mode, 'REDIS_PUBSUB', `Expected REDIS_PUBSUB mode, got ${pubRes.mode}`);

    // Verify Redis minTokenVersion key (protects even if a Pub/Sub message is missed)
    const minVer = await platformConfigCache.getMinTokenVersionFromRedis(actor._id);
    assert.strictEqual(minVer, 2, `Expected Redis minTokenVersion=2, got ${minVer}`);

    // Wait briefly for Pub/Sub message delivery (local fires once + remote fires once)
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(receivedEvents.length >= 2, `Expected local + Redis Pub/Sub listener calls (>=2), got ${receivedEvents.length}`);
    console.log(`PASS: 2. Real Redis distributed auth revocation verified (mode=${pubRes.mode}, minTokenVersion=${minVer}, deliveries=${receivedEvents.length})`);

    // Cleanly stop Redis and verify safe fallback when Redis is unavailable
    if (typeof redisManager.disconnectRedis === 'function') {
      await redisManager.disconnectRedis().catch(() => {});
    } else if (client) {
      client.disconnect();
    }
    await redisServer.stop();
    redisServer = null;
    await new Promise((r) => setTimeout(r, 150));

    const fallbackRes = await platformConfigCache.publishInvalidation({
      type: 'USER_AUTH',
      userId: String(actor._id),
      minTokenVersion: 3,
    });
    assert.strictEqual(fallbackRes.distributed, false, 'Expected distributed=false when Redis is disconnected');
    console.log('PASS: 3. Graceful local-invalidation fallback verified when Redis is disconnected');
  } finally {
    if (redisServer) {
      await redisServer.stop().catch(() => {});
    }
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('auditDurabilityAndDistributedAuth.test.js failed:', err);
  process.exit(1);
});
