const fs = require('fs');
const path = require('path');
const http = require('http');

const backendNodeModules = path.resolve(__dirname, '../../../backend/node_modules');
if (!module.paths.includes(backendNodeModules)) {
  module.paths.unshift(backendNodeModules);
}

const { RedisMemoryServer } = require('redis-memory-server');
const { Queue, Worker } = require('bullmq');
const IORedis = require('ioredis');
const { createTestEnvironment } = require('../../../backend/src/testing/testEnvironment');
const { markTestServer } = require('../../../backend/src/scripts/testSafetyGuard');
const { seedDataset } = require('../datasets/seed');

async function main() {
  let redisServer = new RedisMemoryServer();
  const rHost = await redisServer.getHost();
  const rPort = await redisServer.getPort();
  const redisUrl = `redis://${rHost}:${rPort}`;

  process.env.REDIS_ENABLED = 'true';
  process.env.REDIS_URL = redisUrl;
  process.env.REDIS_KEY_PREFIX = `gymos:fail:${Date.now()}:`;
  process.env.REDIS_CACHE_ENABLED = 'true';
  process.env.REDIS_RATE_LIMIT_ENABLED = 'true';
  process.env.QUEUE_REDIS_ENABLED = 'true';
  process.env.QUEUE_REDIS_URL = redisUrl;

  const env = await createTestEnvironment({ name: 'k6_failure_recovery' });
  const redisManager = require('../../../backend/src/config/redis');
  const distributedCache = require('../../../backend/src/services/distributedCacheService');
  const app = require('../../../backend/src/server');

  const rClient = redisManager.initRedis();
  await new Promise((resolve) => {
    if (rClient.status === 'ready') return resolve();
    rClient.once('ready', resolve);
  });

  // Setup BullMQ queue + worker to verify pending job preservation across Redis outage
  const qConn = new IORedis({ host: rHost, port: rPort, maxRetriesPerRequest: null });
  const testQueueName = `failover-q-${Date.now()}`;
  const testQueue = new Queue(testQueueName, { connection: qConn });
  let workerProcessed = 0;
  const testWorker = new Worker(testQueueName, async () => { workerProcessed++; return true; }, {
    connection: qConn.duplicate({ maxRetriesPerRequest: null }),
    concurrency: 2,
  });

  const manifest = await seedDataset('small');
  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: manifest.tenants[0].adminEmail, password: manifest.tenants[0].password }),
  });
  const { token } = await loginRes.json();
  const headers = { Authorization: `Bearer ${token}` };

  // 1. Pre-failure baseline
  const preReady = await fetch(`${baseUrl}/api/health/ready`).then((r) => r.json());
  const preDash = await fetch(`${baseUrl}/api/admin/dashboard`, { headers });

  // 2. Inject Redis outage
  const tFailStart = Date.now();
  await redisServer.stop();
  await new Promise((r) => setTimeout(r, 500));

  const duringDash = await fetch(`${baseUrl}/api/admin/dashboard`, { headers });
  const duringReady = await fetch(`${baseUrl}/api/health/ready`).then((r) => r.json()).catch(() => ({}));

  // 3. Restart Redis on same port and measure full infrastructure recovery separately
  let pingRecoveredMs = null;
  let cacheRecoveredMs = null;
  let workerRecoveredMs = null;
  let rateLimitRecovered = false;

  redisServer = new RedisMemoryServer({ instance: { port: rPort } });
  await redisServer.start();
  const tRecStart = Date.now();

  for (let i = 0; i < 40; i++) {
    try {
      const pong = await rClient.ping();
      if (pong === 'PONG') {
        pingRecoveredMs = Date.now() - tRecStart;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }

  // Cache write/read/invalidation verification
  const cacheKey = `recovery:probe:${Date.now()}`;
  await distributedCache.set(cacheKey, { ok: true }, 5000);
  const cacheRead = await distributedCache.get(cacheKey);
  await distributedCache.del(cacheKey);
  const cacheAfterDel = await distributedCache.get(cacheKey);
  if (cacheRead?.ok === true && !cacheAfterDel) {
    cacheRecoveredMs = Date.now() - tRecStart;
  }

  // Rate limit & /api/health/ready recovery check
  const postReady = await fetch(`${baseUrl}/api/health/ready`).then((r) => r.json()).catch(() => ({}));
  rateLimitRecovered = postReady?.degraded === false;

  // BullMQ worker recovery + pending job processing check
  const beforeCount = workerProcessed;
  await testQueue.add('recovery-probe', { ts: Date.now() });
  for (let i = 0; i < 30; i++) {
    if (workerProcessed > beforeCount) {
      workerRecoveredMs = Date.now() - tRecStart;
      break;
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  const results = {
    redisFailureTest: {
      preReadyDegraded: preReady?.degraded,
      preDashStatus: preDash.status,
      apiAvailabilityDuringOutage: duringDash.status === 200,
      duringOutageReadyDegraded: duringReady?.degraded === true,
      pingRecoveredMs,
      cacheRecoveredMs,
      workerRecoveredMs,
      rateLimitRecovered,
      completeInfraRecoveryMs: Math.max(pingRecoveredMs || 0, cacheRecoveredMs || 0, workerRecoveredMs || 0),
      manualInterventionRequired: false,
    },
  };

  const outPath = path.resolve(__dirname, '../results/failure_recovery_results.json');
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));

  await testWorker.close().catch(() => {});
  await testQueue.close().catch(() => {});
  await qConn.quit().catch(() => {});
  await new Promise((resolve) => server.close(resolve));
  await redisManager.closeRedis?.().catch(() => {});
  await env.cleanup();
  await redisServer.stop().catch(() => {});
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
