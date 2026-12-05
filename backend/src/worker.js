const path = require('path');
if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config({ path: path.join(__dirname, '../.env') });
}
process.env.PROCESS_ROLE = process.env.PROCESS_ROLE || 'worker';

const mongoose = require('mongoose');
const connectDB = require('./config/db');
const { getQueueConfig } = require('./jobs/queueRedis');
const { registerAllProcessors } = require('./jobs/processors/registerAllProcessors');
const { startWorkers, shutdownQueuesAndWorkers } = require('./jobs/queueRegistry');
const { registerDistributedSchedulers } = require('./jobs/schedulers/registerSchedulers');

async function startWorkerProcess() {
  const cfg = getQueueConfig();
  if (cfg.mode !== 'bullmq' || !cfg.queueRedisEnabled) {
    console.error(`[WORKER] Cannot start BullMQ worker: mode=${cfg.mode}, queueRedisEnabled=${cfg.queueRedisEnabled}`);
    process.exit(1);
  }

  await connectDB();
  registerAllProcessors();

  const groups = process.env.WORKER_GROUPS
    ? process.env.WORKER_GROUPS.split(',').map((s) => s.trim()).filter(Boolean)
    : null;
  const startedQueues = startWorkers({ groups });

  if (cfg.schedulersEnabled) {
    await registerDistributedSchedulers().catch((err) => {
      console.warn('[WORKER] Scheduler registration warning:', err?.message || err);
    });
  }

  console.log(
    `[WORKER] Role=worker started queues=[${startedQueues.join(', ')}] prefix=${cfg.prefix} pid=${process.pid}`
  );

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[WORKER] Received ${signal}. Draining active jobs...`);
    const forceTimer = setTimeout(() => process.exit(1), 15000);
    if (forceTimer.unref) forceTimer.unref();
    try {
      await shutdownQueuesAndWorkers();
      await mongoose.disconnect();
    } catch {
      // ignore
    }
    clearTimeout(forceTimer);
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('message', (msg) => {
    if (msg === 'SHUTDOWN') shutdown('IPC_SHUTDOWN');
  });
}

if (require.main === module) {
  startWorkerProcess().catch((err) => {
    console.error('[WORKER] Fatal startup error:', err?.message || err);
    process.exit(1);
  });
}

module.exports = { startWorkerProcess };
