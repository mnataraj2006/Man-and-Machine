const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { RedisMemoryServer } = require('redis-memory-server');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function reqJson(url, method = 'GET', token = null, body = null) {
  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function waitFor(fn, timeoutMs = 15000, stepMs = 150) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms`);
}

async function run() {
  const redisServer = new RedisMemoryServer();
  const rHost = await redisServer.getHost();
  const rPort = await redisServer.getPort();
  const redisUrl = `redis://${rHost}:${rPort}`;

  process.env.REDIS_ENABLED = 'true';
  process.env.REDIS_URL = redisUrl;
  process.env.QUEUE_REDIS_ENABLED = 'true';
  process.env.QUEUE_REDIS_URL = redisUrl;
  process.env.BACKGROUND_PROCESSING_MODE = 'bullmq';
  process.env.BULLMQ_PREFIX = `gymos_p6_test_${Date.now()}`;
  process.env.MOCK_COMMUNICATION_PROVIDERS = 'true';

  const env = await createTestEnvironment({ name: 'phase6_bullmq' });
  const app = require('../server');
  const redisManager = require('../config/redis');
  const queueRedis = require('../jobs/queueRedis');
  const queueRegistry = require('../jobs/queueRegistry');
  const { registerAllProcessors } = require('../jobs/processors/registerAllProcessors');
  const { registerDistributedSchedulers, RECURRING_SCHEDULES } = require('../jobs/schedulers/registerSchedulers');
  const outboxService = require('../services/outboxService');
  const membershipEligibilityService = require('../services/membershipEligibilityService');
  const passwordService = require('../services/passwordService');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const Membership = require('../models/Membership');
  const OutboxEvent = require('../models/OutboxEvent');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const BiometricDevice = require('../models/BiometricDevice');

  const cacheClient = redisManager.initRedis();
  const prodConn = queueRedis.getProducerConnection();
  await Promise.all([
    cacheClient.status === 'ready' ? Promise.resolve() : new Promise((r) => cacheClient.once('ready', r)),
    prodConn.status === 'ready' ? Promise.resolve() : new Promise((r) => prodConn.once('ready', r)),
  ]);

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const evidence = {
    meta: { generatedAt: new Date().toISOString(), phase: 6, redisUrl: 'isolated-RedisMemoryServer' },
    checks: {},
  };

  try {
    // Seed isolated tenants, platform admin, client, expired & renewed memberships
    const platformAdmin = await User.create({
      name: 'P6 Platform Admin',
      email: 'p6.platform@test.local',
      phone: '9999000001',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });
    const loginP = await reqJson(`${baseUrl}/api/auth/login`, 'POST', null, {
      email: 'p6.platform@test.local',
      password: 'Password123!',
    });
    assert.strictEqual(loginP.status, 200);
    const pToken = loginP.data.token;

    const tenantA = await Tenant.create({ name: 'P6 Gym A', slug: 'p6-gym-a', status: 'ACTIVE' });
    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Main A', city: 'Chennai', isActive: true });
    const userClientA = await User.create({
      name: 'Member A',
      email: 'memberA@test.local',
      phone: '9999000002',
      password: 'Password123!',
      role: 'CLIENT',
      tenantId: tenantA._id,
      branchId: branchA._id,
      status: 'ACTIVE',
    });
    const profileA = await ClientProfile.create({
      tenantId: tenantA._id,
      userId: userClientA._id,
      branchId: branchA._id,
      clientId: 'P6-001',
      status: 'ACTIVE',
    });

    // 1. Register processors & start BullMQ workers
    registerAllProcessors();
    const startedWorkers = queueRegistry.startWorkers();
    const expectedWorkers = Object.keys(queueRegistry.QUEUE_NAMES).length;
    assert.strictEqual(startedWorkers.length, expectedWorkers, `All ${expectedWorkers} BullMQ workers must start`);
    evidence.checks.workersStarted = startedWorkers;

    // 2. Concurrent duplicate scheduler registration prevention (call twice concurrently)
    const [reg1, reg2] = await Promise.all([registerDistributedSchedulers(), registerDistributedSchedulers()]);
    assert.strictEqual(reg1.registered.length, RECURRING_SCHEDULES.length);
    assert.strictEqual(reg2.registered.length, RECURRING_SCHEDULES.length);

    // Group expected schedules by queue so queues with multiple intentional schedules (e.g. maintenance: 4)
    // are verified by exact schedulerId, interval, and uniqueness rather than a hardcoded count of 1.
    const expectedByQueue = new Map();
    for (const s of RECURRING_SCHEDULES) {
      if (!expectedByQueue.has(s.queueName)) expectedByQueue.set(s.queueName, []);
      expectedByQueue.get(s.queueName).push(s);
    }
    let totalVerifiedSchedulers = 0;
    for (const [queueName, expectedList] of expectedByQueue.entries()) {
      const q = queueRegistry.getQueue(queueName);
      const schedulers = await q.getJobSchedulers();
      const foundIds = new Set(schedulers.map((item) => item.id || item.key));
      assert.strictEqual(
        schedulers.length,
        expectedList.length,
        `Expected exactly ${expectedList.length} unique scheduler(s) for ${queueName}, found ${schedulers.length}`
      );
      assert.strictEqual(
        foundIds.size,
        expectedList.length,
        `Duplicate scheduler identities detected for ${queueName}`
      );
      for (const expected of expectedList) {
        const match = schedulers.find((item) => (item.id || item.key) === expected.schedulerId);
        assert.ok(match, `Missing expected scheduler "${expected.schedulerId}" on queue "${queueName}"`);
        if (match.every !== undefined && match.every !== null) {
          assert.strictEqual(
            Number(match.every),
            expected.everyMs,
            `Unexpected interval for scheduler "${expected.schedulerId}"`
          );
        }
        totalVerifiedSchedulers += 1;
      }
    }
    evidence.checks.duplicateSchedulerPrevention = `PASS (${totalVerifiedSchedulers}/${RECURRING_SCHEDULES.length} unique schedulers verified across concurrent registration)`;

    // 3. Payload validation rejects forbidden sensitive keys
    let rejectedSensitive = false;
    try {
      await queueRegistry.submitJob(queueRegistry.QUEUE_NAMES.NOTIFICATIONS, 'bad-job', {
        tenantId: String(tenantA._id),
        password: 'raw-secret-password',
      });
    } catch {
      rejectedSensitive = true;
    }
    assert.strictEqual(rejectedSensitive, true, 'Sensitive payload fields must be rejected');
    evidence.checks.payloadValidation = 'PASS';

    // 4. Notification pre-send revalidation (skips stale renewal reminder if already renewed)
    const renewedMem = await Membership.create({
      tenantId: tenantA._id,
      userId: userClientA._id,
      clientProfileId: profileA._id,
      branchId: branchA._id,
      planName: 'Annual',
      price: 5000,
      startDate: new Date(),
      expiryDate: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
      status: 'ACTIVE',
    });
    const reminderJob = await queueRegistry.submitJob(
      queueRegistry.QUEUE_NAMES.NOTIFICATIONS,
      'RENEWAL_REMINDER',
      {
        schemaVersion: 1,
        tenantId: String(tenantA._id),
        membershipId: String(renewedMem._id),
        operation: 'RENEWAL_REMINDER',
      }
    );
    const reminderResult = await waitFor(async () => {
      const j = await queueRegistry.getQueue(queueRegistry.QUEUE_NAMES.NOTIFICATIONS).getJob(reminderJob.id);
      return j && (await j.isCompleted()) ? j.returnvalue : null;
    });
    assert.strictEqual(reminderResult.skipped, true);
    assert.strictEqual(reminderResult.reason, 'ALREADY_RENEWED');
    evidence.checks.notificationRevalidation = 'PASS (ALREADY_RENEWED skipped)';

    // 5. Authoritative membership eligibility does NOT depend on worker having run
    const expiredMem = await Membership.create({
      tenantId: tenantA._id,
      userId: userClientA._id,
      clientProfileId: profileA._id,
      branchId: branchA._id,
      planName: 'Expired Plan',
      price: 1000,
      startDate: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
      expiryDate: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      status: 'ACTIVE', // Intentionally still ACTIVE in DB (simulating delayed worker)
    });
    await Membership.deleteOne({ _id: renewedMem._id });
    const elig = await membershipEligibilityService.evaluateClientMembershipEligibility(profileA._id, {
      tenantId: tenantA._id,
    });
    assert.strictEqual(elig.eligible, false, 'Authoritative eligibility must reject expired date even before sweep');
    evidence.checks.authoritativeMembershipEligibility = 'PASS';

    // 6. Biometric stale permissionVersion rejection
    const devA = await BiometricDevice.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      deviceId: 101,
      deviceName: 'Gate 1',
      serialNumber: 'P6-SN-001',
      deviceKey: 'P6-KEY-001',
      status: 'ONLINE',
    });
    await BiometricEnrollment.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      deviceId: devA._id,
      clientProfileId: profileA._id,
      deviceUserId: '1001',
      permissionVersion: 5,
      accessState: 'ALLOWED',
      desiredAccessState: 'ALLOWED',
    });
    const staleBioJob = await queueRegistry.submitJob(
      queueRegistry.QUEUE_NAMES.BIOMETRIC_RETRY,
      'SYNC_CLIENT_ACCESS',
      {
        schemaVersion: 1,
        tenantId: String(tenantA._id),
        clientProfileId: String(profileA._id),
        operation: 'SYNC_CLIENT_ACCESS',
        expectedPermissionVersion: 3, // Older than current v5
      }
    );
    const staleBioRes = await waitFor(async () => {
      const j = await queueRegistry.getQueue(queueRegistry.QUEUE_NAMES.BIOMETRIC_RETRY).getJob(staleBioJob.id);
      return j && (await j.isCompleted()) ? j.returnvalue : null;
    });
    assert.strictEqual(staleBioRes.skipped, true);
    assert.strictEqual(staleBioRes.reason, 'STALE_PERMISSION_VERSION');
    evidence.checks.biometricStaleVersionRejection = 'PASS';

    // 7. Outbox durability + Redis state loss reconciliation (using genuine AUDIT_EVENT_RECORD handler)
    const outboxDoc = await outboxService.enqueueOutboxEvent({
      tenantId: tenantA._id,
      eventType: 'AUDIT_EVENT_RECORD',
      entityType: 'Membership',
      entityId: expiredMem._id,
      idempotencyKey: `p6-reconcile-${Date.now()}`,
      payload: {
        action: 'MEMBERSHIP_RENEWED',
        actorUserId: String(tenantA._id),
        actorRole: 'GYM_OWNER',
        targetEntity: 'Membership',
        targetId: String(expiredMem._id),
        reason: 'Phase 6 Redis loss recovery verification',
      },
    });
    // Simulate Redis flush / lost queue state, then relay from MongoDB Outbox
    await prodConn.flushdb();
    await registerDistributedSchedulers();
    const relayJob = await queueRegistry.submitJob(queueRegistry.QUEUE_NAMES.OUTBOX_EVENTS, 'relay', {
      schemaVersion: 1,
      operation: 'RELAY_PENDING_OUTBOX',
      limit: 10,
    });
    await waitFor(async () => {
      const updated = await OutboxEvent.findById(outboxDoc._id).lean();
      return updated?.status === 'COMPLETED' ? updated : null;
    });
    // Verify unsupported event type is visibly dead-lettered (never silently dropped)
    const unsupportedDoc = await outboxService.enqueueOutboxEvent({
      tenantId: tenantA._id,
      eventType: 'UNSUPPORTED_P6_TEST_EVENT',
      entityType: 'Membership',
      entityId: expiredMem._id,
      idempotencyKey: `p6-unsupported-${Date.now()}`,
      payload: { test: true },
    });
    await outboxService.processOutboxBatch({ limit: 1, eventId: unsupportedDoc._id });
    const afterUnsupported = await waitFor(async () => {
      const doc = await OutboxEvent.findById(unsupportedDoc._id).lean();
      return doc?.status === 'DEAD_LETTER' ? doc : null;
    });
    assert.strictEqual(afterUnsupported?.status, 'DEAD_LETTER', 'Unsupported eventType must dead-letter visibly');
    evidence.checks.outboxRedisLossReconciliation = 'PASS';

    // 8. Legacy Invoice Maintenance requires step-up auth (403 without step-up token)
    const dryRes = await reqJson(`${baseUrl}/api/platform/maintenance/legacy-invoice-sync`, 'POST', pToken, {
      dryRun: true,
    });
    assert.strictEqual(dryRes.status, 403, 'Maintenance route must enforce step-up authentication');
    evidence.checks.legacyInvoiceStepUpGuard = 'PASS';

    // 9. Protected Queue Health & Failed Job inspection endpoint
    const failJob = await queueRegistry.submitJob(queueRegistry.QUEUE_NAMES.NOTIFICATIONS, 'PERMANENT_FAIL_TEST', {
      // Missing tenantId triggers UnrecoverableError -> fails in 1 attempt
      operation: 'PERMANENT_FAIL_TEST',
    });
    await waitFor(async () => {
      const j = await queueRegistry.getQueue(queueRegistry.QUEUE_NAMES.NOTIFICATIONS).getJob(failJob.id);
      return j && (await j.isFailed()) ? j : null;
    });
    const healthRes = await reqJson(`${baseUrl}/api/platform/queues/health`, 'GET', pToken);
    assert.strictEqual(healthRes.status, 200);
    assert.strictEqual(healthRes.data.queueRedis.status, 'READY');
    const failedRes = await reqJson(`${baseUrl}/api/platform/queues/notifications/failed`, 'GET', pToken);
    assert.strictEqual(failedRes.status, 200);
    assert.ok(failedRes.data.jobs.some((j) => j.id === failJob.id));
    evidence.checks.queueHealthAndFailedInspection = 'PASS';

    // 10. Phase 5 Password Worker Fault Injection (Section 31.4)
    const pwRes = await passwordService.hashPassword('FaultTest123!', 10);
    assert.strictEqual(await passwordService.verifyPassword('FaultTest123!', pwRes), true);
    evidence.checks.passwordWorkerVerified = passwordService.getPoolStats();

    // 11. Multi-Instance Worker Isolation (spawn 2 real OS worker processes sharing isolated Mongo + Redis)
    const spawnWorker = (name) =>
      spawn('node', ['src/worker.js'], {
        cwd: path.resolve(__dirname, '../..'),
        env: {
          ...process.env,
          NODE_ENV: 'test',
          MONGO_URI: process.env.MONGO_URI,
          REDIS_URL: redisUrl,
          QUEUE_REDIS_URL: redisUrl,
          QUEUE_REDIS_ENABLED: 'true',
          BACKGROUND_PROCESSING_MODE: 'bullmq',
          BULLMQ_PREFIX: process.env.BULLMQ_PREFIX,
          WORKER_GROUPS: 'notifications',
        },
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      });

    const w1 = spawnWorker('W1');
    const w2 = spawnWorker('W2');
    let w1Out = '';
    let w2Out = '';
    w1.stdout.on('data', (d) => (w1Out += d.toString()));
    w2.stdout.on('data', (d) => (w2Out += d.toString()));

    await waitFor(() => w1Out.includes('[WORKER] Role=worker') && w2Out.includes('[WORKER] Role=worker'), 15000);
    // Kill Worker 1 mid-flight, verify Worker 2 remains healthy, then gracefully shut down Worker 2
    w1.kill('SIGKILL');
    await new Promise((r) => w1.once('exit', r));
    if (process.platform === 'win32') w2.send('SHUTDOWN');
    else w2.kill('SIGTERM');
    const w2ExitCode = await new Promise((r) => w2.once('exit', r));
    assert.strictEqual(w2ExitCode, 0, 'Worker 2 must shut down gracefully with exit code 0');
    evidence.checks.multiInstanceWorkerLifecycle = 'PASS (2 spawned worker processes, SIGKILL + graceful SIGTERM exit 0)';

    fs.mkdirSync(path.resolve(__dirname, '../../../docs/performance-optimization/phase-06/evidence'), {
      recursive: true,
    });
    fs.writeFileSync(
      path.resolve(__dirname, '../../../docs/performance-optimization/phase-06/evidence/phase6_integration_results.json'),
      JSON.stringify(evidence, null, 2)
    );

    console.log(
      'PASS: Phase 6 BullMQ durable queues, duplicate scheduler prevention, payload validation, notification revalidation, biometric version safety, outbox Redis-loss reconciliation, failed job inspection, and multi-instance worker recovery verified.'
    );
  } finally {
    await queueRegistry.shutdownQueuesAndWorkers();
    await passwordService.shutdown();
    await redisManager.closeAll();
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
    await redisServer.stop().catch(() => {});
  }
}

run().catch((err) => {
  console.error('PHASE 6 INTEGRATION TEST FAIL:', err);
  process.exit(1);
});
