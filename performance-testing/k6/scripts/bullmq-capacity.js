const fs = require('fs');
const path = require('path');

const backendNodeModules = path.resolve(__dirname, '../../../backend/node_modules');
if (!module.paths.includes(backendNodeModules)) {
  module.paths.unshift(backendNodeModules);
}

const { RedisMemoryServer } = require('redis-memory-server');
const { Queue, Worker, QueueEvents } = require('bullmq');
const IORedis = require('ioredis');
const { createTestEnvironment } = require('../../../backend/src/testing/testEnvironment');

async function runSyntheticBenchmark(connection) {
  const queueName = `k6-bullmq-synth-${Date.now()}`;
  const queue = new Queue(queueName, { connection });
  let completed = 0;
  const worker = new Worker(
    queueName,
    async (job) => {
      completed++;
      return { ok: true, id: job.data.i };
    },
    { connection: connection.duplicate(), concurrency: 10 }
  );

  const levels = [100, 1000, 5000];
  const results = [];
  for (const count of levels) {
    completed = 0;
    const tTotalStart = Date.now();
    const batch = [];
    for (let i = 0; i < count; i++) {
      batch.push({ name: 'synthetic-noop', data: { i } });
    }
    const tEnqueueStart = Date.now();
    for (let i = 0; i < batch.length; i += 500) {
      await queue.addBulk(batch.slice(i, i + 500));
    }
    const enqueueMs = Date.now() - tEnqueueStart;

    while (completed < count) {
      if (Date.now() - tTotalStart > 60000) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    const totalWallMs = Date.now() - tTotalStart;
    const counts = await queue.getJobCounts();

    results.push({
      mode: 'SYNTHETIC_INFRASTRUCTURE',
      targetJobs: count,
      completedJobs: completed,
      enqueueMs,
      enqueuePerSec: +(count / Math.max(0.001, enqueueMs / 1000)).toFixed(2),
      totalWallMs,
      endToEndJobsPerSec: +(completed / Math.max(0.001, totalWallMs / 1000)).toFixed(2),
      remainingCounts: counts,
    });
  }

  await worker.close();
  await queue.close();
  return results;
}

async function runBusinessProcessorBenchmark(redisUrl) {
  process.env.QUEUE_REDIS_ENABLED = 'true';
  process.env.QUEUE_REDIS_URL = redisUrl;
  process.env.BACKGROUND_PROCESSING_MODE = 'combined';
  process.env.BACKGROUND_WORKERS_ENABLED = 'true';

  const env = await createTestEnvironment({ name: 'bullmq_business_cap' });
  const queueRegistry = require('../../../backend/src/jobs/queueRegistry');
  const { registerAllProcessors } = require('../../../backend/src/jobs/processors/registerAllProcessors');
  const { QUEUE_NAMES } = require('../../../backend/src/jobs/queueConfig');

  if (typeof registerAllProcessors === 'function') {
    await Promise.resolve(registerAllProcessors());
  }

  const outboxQueue = queueRegistry.getQueue(QUEUE_NAMES.OUTBOX_EVENTS);
  const notifQueue = queueRegistry.getQueue(QUEUE_NAMES.NOTIFICATIONS);
  const bioQueue = queueRegistry.getQueue(QUEUE_NAMES.BIOMETRIC_RETRY);

  const queues = [
    { name: QUEUE_NAMES.OUTBOX_EVENTS, q: outboxQueue, jobName: 'process-outbox', count: 50 },
    { name: QUEUE_NAMES.NOTIFICATIONS, q: notifQueue, jobName: 'dispatch-notification', count: 50 },
    { name: QUEUE_NAMES.BIOMETRIC_RETRY, q: bioQueue, jobName: 'sync-device-user', count: 50 },
  ].filter((x) => Boolean(x.q));

  const businessResults = [];
  for (const item of queues) {
    const tTotalStart = Date.now();
    const qUrl = new URL(process.env.QUEUE_REDIS_URL);
    const qe = new QueueEvents(item.name, {
      connection: { host: qUrl.hostname, port: Number(qUrl.port || 6379), maxRetriesPerRequest: null },
    });
    let completed = 0;
    let failed = 0;
    qe.on('completed', () => { completed++; });
    qe.on('failed', () => { failed++; });

    const tEnqStart = Date.now();
    await Promise.all(
      Array.from({ length: item.count }, (_, idx) =>
        item.q.add(item.jobName, {
          syntheticDryRun: true,
          correlationId: `k6-biz-${item.name}-${idx}`,
          timestamp: new Date().toISOString(),
        })
      )
    );
    const enqueueMs = Date.now() - tEnqStart;

    while (completed + failed < item.count) {
      if (Date.now() - tTotalStart > 30000) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    const totalWallMs = Date.now() - tTotalStart;
    const counts = await item.q.getJobCounts();
    await qe.close();

    businessResults.push({
      mode: 'ACTUAL_BUSINESS_PROCESSORS',
      queueName: item.name,
      targetJobs: item.count,
      completedJobs: completed,
      failedJobs: failed,
      enqueueMs,
      totalWallMs,
      endToEndJobsPerSec: +(completed / Math.max(0.001, totalWallMs / 1000)).toFixed(2),
      counts,
    });
  }

  await queueRegistry.closeAll?.().catch(() => {});
  await env.cleanup();
  return businessResults;
}

async function main() {
  const redisServer = new RedisMemoryServer();
  const host = await redisServer.getHost();
  const port = await redisServer.getPort();
  const redisUrl = `redis://${host}:${port}`;
  const connection = new IORedis({ host, port, maxRetriesPerRequest: null });

  const syntheticResults = await runSyntheticBenchmark(connection);
  const businessResults = await runBusinessProcessorBenchmark(redisUrl);

  const outPath = path.resolve(__dirname, '../results/bullmq_capacity_results.json');
  fs.writeFileSync(outPath, JSON.stringify({ syntheticResults, businessResults }, null, 2));
  console.log(JSON.stringify({ syntheticResults, businessResults }, null, 2));

  await connection.quit();
  await redisServer.stop();
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
