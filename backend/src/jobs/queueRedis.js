const Redis = require('ioredis');

let producerConnection = null;
let workerConnection = null;
let lastError = null;
let disconnectCount = 0;

function getQueueConfig() {
  const env = process.env.APP_ENV || process.env.NODE_ENV || 'development';
  const explicitQueueUrl = (process.env.QUEUE_REDIS_URL || '').trim();
  const queueUrl = (explicitQueueUrl || process.env.REDIS_URL || '').trim();
  const explicitBullmq =
    String(process.env.BACKGROUND_PROCESSING_MODE || '').trim().toLowerCase() === 'bullmq' ||
    (Boolean(explicitQueueUrl) && process.env.QUEUE_REDIS_ENABLED === 'true');
  // Do NOT auto-enable BullMQ solely because REDIS_URL is set for caching-only deployments.
  const mode = (
    process.env.BACKGROUND_PROCESSING_MODE ||
    (explicitBullmq && process.env.QUEUE_REDIS_ENABLED !== 'false' ? 'bullmq' : 'legacy')
  )
    .trim()
    .toLowerCase();

  const queueRedisEnabled =
    mode === 'bullmq' &&
    Boolean(queueUrl) &&
    process.env.QUEUE_REDIS_ENABLED !== 'false';

  const processRole = (process.env.PROCESS_ROLE || 'all').trim().toLowerCase();

  return {
    env,
    mode: ['legacy', 'bullmq', 'disabled'].includes(mode) ? mode : 'legacy',
    processRole: ['api', 'worker', 'scheduler', 'all'].includes(processRole) ? processRole : 'all',
    queueUrl,
    queueRedisEnabled: queueRedisEnabled && Boolean(queueUrl),
    prefix: process.env.BULLMQ_PREFIX || `gymos_bullmq_${env}`,
    workersEnabled: process.env.BACKGROUND_WORKERS_ENABLED !== 'false',
    schedulersEnabled: process.env.JOB_SCHEDULERS_ENABLED !== 'false',
    connectTimeoutMs: Math.max(1000, parseInt(process.env.QUEUE_REDIS_CONNECT_TIMEOUT_MS, 10) || 4000),
    producerCommandTimeoutMs: Math.max(500, parseInt(process.env.QUEUE_REDIS_COMMAND_TIMEOUT_MS, 10) || 2500),
  };
}

function buildConnectionOptions(cfg, { forWorker = false } = {}) {
  const isTls = cfg.queueUrl.startsWith('rediss://') || process.env.QUEUE_REDIS_TLS === 'true';
  return {
    connectTimeout: cfg.connectTimeoutMs,
    // BullMQ workers require maxRetriesPerRequest: null for blocking BRPOPLPUSH/BZPOPMIN commands
    maxRetriesPerRequest: forWorker ? null : 2,
    enableOfflineQueue: forWorker ? true : false,
    commandTimeout: forWorker ? undefined : cfg.producerCommandTimeoutMs,
    lazyConnect: false,
    retryStrategy: (times) => {
      const base = Math.min(10000, 150 * Math.pow(2, Math.min(times, 6)));
      const jitter = Math.floor(Math.random() * 200);
      return base + jitter;
    },
    ...(isTls ? { tls: { rejectUnauthorized: process.env.QUEUE_REDIS_TLS_REJECT_UNAUTHORIZED !== 'false' } } : {}),
  };
}

function attachQueueListeners(client, role) {
  client.on('ready', () => {
    lastError = null;
  });
  client.on('error', (err) => {
    lastError = `${role}: ${err?.message || 'Queue Redis error'}`;
  });
  client.on('close', () => {
    disconnectCount += 1;
  });
}

function getProducerConnection() {
  const cfg = getQueueConfig();
  if (!cfg.queueRedisEnabled || !cfg.queueUrl) return null;
  if (producerConnection) return producerConnection;
  producerConnection = new Redis(cfg.queueUrl, buildConnectionOptions(cfg, { forWorker: false }));
  attachQueueListeners(producerConnection, 'producer');
  return producerConnection;
}

function getWorkerConnection() {
  const cfg = getQueueConfig();
  if (!cfg.queueRedisEnabled || !cfg.queueUrl) return null;
  if (workerConnection) return workerConnection;
  workerConnection = new Redis(cfg.queueUrl, buildConnectionOptions(cfg, { forWorker: true }));
  attachQueueListeners(workerConnection, 'worker');
  return workerConnection;
}

async function getQueueRedisHealth() {
  const cfg = getQueueConfig();
  if (!cfg.queueRedisEnabled || !cfg.queueUrl) {
    return {
      enabled: false,
      status: 'DISABLED',
      evictionPolicy: null,
      usedMemoryBytes: null,
      disconnectCount,
      lastError,
    };
  }
  const client = producerConnection || workerConnection || getProducerConnection();
  if (!client || client.status !== 'ready') {
    return {
      enabled: true,
      status: client?.status?.toUpperCase() || 'DISCONNECTED',
      evictionPolicy: null,
      usedMemoryBytes: null,
      disconnectCount,
      lastError,
    };
  }

  let evictionPolicy = null;
  let usedMemoryBytes = null;
  try {
    const [policyRes, memInfo] = await Promise.all([
      client.config('GET', 'maxmemory-policy').catch(() => null),
      client.info('memory').catch(() => ''),
    ]);
    if (Array.isArray(policyRes) && policyRes.length >= 2) {
      evictionPolicy = policyRes[1];
    }
    const memMatch = String(memInfo || '').match(/used_memory:(\d+)/);
    if (memMatch) usedMemoryBytes = Number(memMatch[1]);
  } catch {
    // non-fatal
  }

  const sharedInstance = Boolean(
    cfg.queueUrl &&
      process.env.REDIS_URL &&
      cfg.queueUrl === String(process.env.REDIS_URL).trim()
  );
  // Treat evictionPolicy as safe ONLY when explicitly confirmed as "noeviction",
  // or when operator explicitly asserts provider dashboard verification for restricted CONFIG GET.
  const operatorVerifiedNoEviction = process.env.QUEUE_REDIS_EVICTION_POLICY_VERIFIED === 'true';
  const evictionSafe = evictionPolicy
    ? evictionPolicy === 'noeviction'
    : operatorVerifiedNoEviction
      ? true
      : null;
  if (evictionPolicy && evictionPolicy !== 'noeviction') {
    console.warn(
      `[queueRedis] WARNING: Queue Redis${sharedInstance ? ' (shared with cache)' : ''} uses unsafe eviction policy "${evictionPolicy}". Set maxmemory-policy=noeviction or configure a dedicated QUEUE_REDIS_URL.`
    );
  }

  return {
    enabled: true,
    status: evictionSafe === false ? 'DEGRADED' : 'READY',
    sharedInstance,
    evictionPolicy,
    evictionPolicySource: evictionPolicy
      ? 'REDIS_CONFIG_GET'
      : operatorVerifiedNoEviction
        ? 'OPERATOR_VERIFIED'
        : 'UNVERIFIED',
    evictionSafe,
    usedMemoryBytes,
    disconnectCount,
    lastError,
  };
}

async function closeQueueConnections() {
  const clients = [producerConnection, workerConnection].filter(Boolean);
  producerConnection = null;
  workerConnection = null;
  await Promise.allSettled(
    clients.map(async (c) => {
      if (c.status === 'ready') {
        try {
          await c.quit();
        } catch {
          c.disconnect();
        }
      } else if (c.status !== 'end') {
        try { c.disconnect(); } catch {}
      }
    })
  );
}

module.exports = {
  getQueueConfig,
  getProducerConnection,
  getWorkerConnection,
  getQueueRedisHealth,
  closeQueueConnections,
};
