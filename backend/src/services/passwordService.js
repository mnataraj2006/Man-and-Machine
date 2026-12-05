const os = require('node:os');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const bcrypt = require('bcryptjs');

const DEFAULT_COST = 10;
const BCRYPT_REGEX = /^\$(2[aby])\$(\d{2})\$[./A-Za-z0-9]{53}$/;
const DUMMY_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8hX9xY2z1aB3cD4eF5gH6iJ7kL8mN.';

const WORKER_PATH = path.join(__dirname, 'passwordWorker.js');

const config = {
  workerPoolEnabled: process.env.PASSWORD_WORKER_POOL_ENABLED !== 'false',
  poolSize: Math.max(1, Math.min(4, parseInt(process.env.PASSWORD_WORKER_POOL_SIZE, 10) || Math.min(2, os.cpus().length || 2))),
  maxQueueSize: Math.max(4, parseInt(process.env.PASSWORD_HASH_MAX_QUEUE, 10) || 64),
  taskTimeoutMs: Math.max(1000, parseInt(process.env.PASSWORD_HASH_TIMEOUT_MS, 10) || 10000),
  costFactor: Math.max(10, parseInt(process.env.BCRYPT_COST_FACTOR, 10) || DEFAULT_COST),
};

const workers = [];
const idleWorkers = [];
const queue = [];
const activeTasks = new Map();
let nextTaskId = 1;
let isShuttingDown = false;

const stats = {
  completedTasks: 0,
  rejectedOverload: 0,
  timeouts: 0,
  workerRestarts: 0,
  totalQueueWaitMs: 0,
};

function spawnWorker() {
  const worker = new Worker(WORKER_PATH);
  worker._busyTaskId = null;
  // Idle workers must not keep CLI/test processes alive after their work finishes.
  worker.unref();

  worker.on('message', (msg) => {
    const task = activeTasks.get(msg?.id);
    worker._busyTaskId = null;
    worker.unref();
    if (task) {
      clearTimeout(task.timer);
      activeTasks.delete(msg.id);
      stats.completedTasks += 1;
      if (msg.ok) task.resolve(msg.result);
      else task.reject(new Error(msg.error || 'Password operation failed'));
    }
    if (!isShuttingDown) {
      idleWorkers.push(worker);
      drainQueue();
    }
  });

  const handleWorkerDown = (err) => {
    const idx = workers.indexOf(worker);
    if (idx !== -1) workers.splice(idx, 1);
    const idleIdx = idleWorkers.indexOf(worker);
    if (idleIdx !== -1) idleWorkers.splice(idleIdx, 1);

    if (worker._busyTaskId && activeTasks.has(worker._busyTaskId)) {
      const task = activeTasks.get(worker._busyTaskId);
      clearTimeout(task.timer);
      activeTasks.delete(worker._busyTaskId);
      task.reject(err || new Error('Password worker exited unexpectedly'));
    }
    if (!isShuttingDown) {
      stats.workerRestarts += 1;
      const replacement = spawnWorker();
      workers.push(replacement);
      idleWorkers.push(replacement);
      drainQueue();
    }
  };

  worker.on('error', handleWorkerDown);
  worker.on('exit', (code) => {
    if (!isShuttingDown && code !== 0) {
      handleWorkerDown(new Error(`Password worker exited with code ${code}`));
    }
  });

  return worker;
}

function ensurePool() {
  if (workers.length > 0 || isShuttingDown) return;
  for (let i = 0; i < config.poolSize; i++) {
    const w = spawnWorker();
    workers.push(w);
    idleWorkers.push(w);
  }
}

function drainQueue() {
  while (idleWorkers.length > 0 && queue.length > 0) {
    const worker = idleWorkers.pop();
    const task = queue.shift();
    if (!task) {
      idleWorkers.push(worker);
      break;
    }
    stats.totalQueueWaitMs += Math.max(0, Date.now() - task.enqueuedAt);
    const id = nextTaskId++;
    worker._busyTaskId = id;
    const timer = setTimeout(() => {
      activeTasks.delete(id);
      stats.timeouts += 1;
      const err = new Error('Password verification timed out.');
      err.statusCode = 503;
      err.code = 'AUTH_TIMEOUT';
      task.reject(err);
      worker.terminate().catch(() => {});
    }, config.taskTimeoutMs);
    if (timer.unref) timer.unref();
    activeTasks.set(id, { resolve: task.resolve, reject: task.reject, timer });
    worker.ref();
    worker.postMessage({ id, ...task.payload });
  }
}

function runInPool(payload) {
  if (!config.workerPoolEnabled) {
    if (payload.op === 'hash') {
      return bcrypt.genSalt(payload.rounds || config.costFactor).then((s) => bcrypt.hash(payload.password, s));
    }
    return bcrypt.compare(payload.password, payload.hash);
  }

  ensurePool();

  if (queue.length >= config.maxQueueSize) {
    stats.rejectedOverload += 1;
    const err = new Error('Authentication service is temporarily busy. Please try again shortly.');
    err.statusCode = 503;
    err.code = 'AUTH_BUSY';
    return Promise.reject(err);
  }

  return new Promise((resolve, reject) => {
    queue.push({ payload, resolve, reject, enqueuedAt: Date.now() });
    drainQueue();
  });
}

function inspectHash(hash) {
  const m = typeof hash === 'string' ? hash.match(BCRYPT_REGEX) : null;
  if (!m) return { valid: false, prefix: null, costFactor: null };
  return { valid: true, prefix: m[1], costFactor: parseInt(m[2], 10) };
}

async function hashPassword(plaintext, rounds = config.costFactor) {
  if (typeof plaintext !== 'string' || plaintext.length === 0) {
    throw new Error('Password must be a non-empty string');
  }
  const safeRounds = Math.max(10, Math.min(14, Number(rounds) || config.costFactor));
  return runInPool({ op: 'hash', password: plaintext, rounds: safeRounds });
}

async function verifyPassword(plaintext, hash) {
  if (typeof plaintext !== 'string' || !plaintext || typeof hash !== 'string' || !hash) {
    return false;
  }
  if (!BCRYPT_REGEX.test(hash)) {
    return false;
  }
  return runInPool({ op: 'compare', password: plaintext, hash });
}

async function verifyDummyPassword(plaintext = 'dummy-timing-check') {
  try {
    await runInPool({ op: 'compare', password: String(plaintext), hash: DUMMY_HASH });
  } catch {
    // ignore
  }
  return false;
}

function getPoolStats() {
  return {
    workerPoolEnabled: config.workerPoolEnabled,
    poolSize: workers.length,
    configuredPoolSize: config.poolSize,
    activeTasks: activeTasks.size,
    queuedTasks: queue.length,
    maxQueueSize: config.maxQueueSize,
    costFactor: config.costFactor,
    completedTasks: stats.completedTasks,
    rejectedOverload: stats.rejectedOverload,
    timeouts: stats.timeouts,
    workerRestarts: stats.workerRestarts,
    avgQueueWaitMs: stats.completedTasks > 0 ? Number((stats.totalQueueWaitMs / stats.completedTasks).toFixed(2)) : 0,
  };
}

async function shutdown() {
  isShuttingDown = true;
  while (queue.length > 0) {
    const item = queue.shift();
    const err = new Error('Authentication service is shutting down.');
    err.statusCode = 503;
    item.reject(err);
  }
  const terminating = workers.splice(0, workers.length).map((w) => w.terminate().catch(() => {}));
  idleWorkers.length = 0;
  await Promise.allSettled(terminating);
}

module.exports = {
  hashPassword,
  verifyPassword,
  verifyDummyPassword,
  inspectHash,
  getPoolStats,
  shutdown,
};
