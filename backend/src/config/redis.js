const Redis = require('ioredis');

const STATES = {
  DISABLED: 'DISABLED',
  CONNECTING: 'CONNECTING',
  READY: 'READY',
  DEGRADED: 'DEGRADED',
  DISCONNECTED: 'DISCONNECTED',
};

let primaryClient = null;
let pubClient = null;
let subClient = null;
let status = STATES.DISABLED;
let reconnectCount = 0;
let errorCount = 0;
let lastErrorMessage = null;
let lastLatencyMs = null;

function getConfig() {
  const env = process.env.APP_ENV || process.env.NODE_ENV || 'development';
  const url = (process.env.REDIS_URL || '').trim();
  const enabled = process.env.REDIS_ENABLED === 'true' || (Boolean(url) && process.env.REDIS_ENABLED !== 'false');
  return {
    enabled,
    url,
    env,
    keyPrefix: process.env.REDIS_KEY_PREFIX || `gymos:${env}:`,
    connectTimeoutMs: Math.max(500, parseInt(process.env.REDIS_CONNECT_TIMEOUT_MS, 10) || 3000),
    commandTimeoutMs: Math.max(200, parseInt(process.env.REDIS_COMMAND_TIMEOUT_MS, 10) || 1500),
    cacheEnabled: enabled && process.env.REDIS_CACHE_ENABLED !== 'false',
    rateLimitEnabled: enabled && process.env.REDIS_RATE_LIMIT_ENABLED !== 'false',
    socketAdapterEnabled: enabled && process.env.REDIS_SOCKET_ADAPTER_ENABLED !== 'false',
    authRevocationCacheEnabled: enabled && process.env.REDIS_AUTH_REVOCATION_CACHE_ENABLED === 'true',
  };
}

function buildRedisOptions(cfg, { forPubSub = false } = {}) {
  const isTls = cfg.url.startsWith('rediss://') || process.env.REDIS_TLS === 'true';
  return {
    connectTimeout: cfg.connectTimeoutMs,
    commandTimeout: forPubSub ? undefined : cfg.commandTimeoutMs,
    maxRetriesPerRequest: forPubSub ? null : 1,
    enableOfflineQueue: forPubSub ? true : false,
    lazyConnect: false,
    retryStrategy: (times) => {
      reconnectCount += 1;
      const base = Math.min(10000, 100 * Math.pow(2, Math.min(times, 7)));
      const jitter = Math.floor(Math.random() * 150);
      return base + jitter;
    },
    ...(isTls ? { tls: { rejectUnauthorized: process.env.REDIS_TLS_REJECT_UNAUTHORIZED !== 'false' } } : {}),
  };
}

function attachListeners(client, label, isPrimary = false) {
  client.on('connect', () => {
    if (isPrimary && status !== STATES.READY) status = STATES.CONNECTING;
  });
  client.on('ready', () => {
    if (isPrimary) status = STATES.READY;
  });
  client.on('error', (err) => {
    errorCount += 1;
    lastErrorMessage = err?.message || 'Redis error';
    if (isPrimary) status = STATES.DEGRADED;
  });
  client.on('close', () => {
    if (isPrimary && status !== STATES.DISABLED) status = STATES.DISCONNECTED;
  });
  client.on('reconnecting', () => {
    if (isPrimary && status !== STATES.DISABLED) status = STATES.CONNECTING;
  });
}

function initRedis() {
  const cfg = getConfig();
  if (!cfg.enabled || !cfg.url) {
    status = STATES.DISABLED;
    return null;
  }
  if (primaryClient) return primaryClient;

  status = STATES.CONNECTING;
  primaryClient = new Redis(cfg.url, buildRedisOptions(cfg));
  attachListeners(primaryClient, 'primary', true);
  return primaryClient;
}

function getClient() {
  const cfg = getConfig();
  if (!cfg.enabled || !cfg.url) {
    status = STATES.DISABLED;
    return null;
  }
  if (!primaryClient) return initRedis();
  return primaryClient;
}

function isReady() {
  const cfg = getConfig();
  return Boolean(cfg.enabled && primaryClient && primaryClient.status === 'ready');
}

async function getPubSubClients() {
  const cfg = getConfig();
  if (!cfg.enabled || !cfg.url || !cfg.socketAdapterEnabled) return null;
  if (pubClient && subClient) return { pubClient, subClient };

  pubClient = new Redis(cfg.url, buildRedisOptions(cfg, { forPubSub: true }));
  subClient = pubClient.duplicate();
  attachListeners(pubClient, 'pub', false);
  attachListeners(subClient, 'sub', false);

  await Promise.all([
    pubClient.status === 'ready' ? Promise.resolve() : new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('Redis pub connect timeout')), cfg.connectTimeoutMs);
      pubClient.once('ready', () => { clearTimeout(t); res(); });
      pubClient.once('error', (e) => { clearTimeout(t); rej(e); });
    }),
    subClient.status === 'ready' ? Promise.resolve() : new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('Redis sub connect timeout')), cfg.connectTimeoutMs);
      subClient.once('ready', () => { clearTimeout(t); res(); });
      subClient.once('error', (e) => { clearTimeout(t); rej(e); });
    }),
  ]);

  return { pubClient, subClient };
}

async function getHealthSummary() {
  const cfg = getConfig();
  if (!cfg.enabled || !cfg.url) {
    return {
      status: STATES.DISABLED,
      enabled: false,
      flags: {
        cache: false,
        rateLimit: false,
        socketAdapter: false,
        authRevocationCache: false,
      },
      reconnectCount,
      errorCount,
      lastLatencyMs: null,
      memoryUsedBytes: null,
    };
  }

  let memoryUsedBytes = null;
  const client = getClient();
  if (client && client.status === 'ready') {
    try {
      const t0 = performance.now();
      await client.ping();
      lastLatencyMs = Number((performance.now() - t0).toFixed(2));
      const info = await client.info('memory');
      const m = String(info).match(/used_memory:(\d+)/);
      if (m) memoryUsedBytes = parseInt(m[1], 10);
      status = STATES.READY;
    } catch (err) {
      errorCount += 1;
      lastErrorMessage = err?.message || 'Ping failed';
      status = STATES.DEGRADED;
    }
  }

  return {
    status,
    enabled: true,
    flags: {
      cache: cfg.cacheEnabled,
      rateLimit: cfg.rateLimitEnabled,
      socketAdapter: cfg.socketAdapterEnabled,
      authRevocationCache: cfg.authRevocationCacheEnabled,
    },
    reconnectCount,
    errorCount,
    lastLatencyMs,
    memoryUsedBytes,
    lastError: lastErrorMessage,
  };
}

async function closeAll() {
  const clients = [primaryClient, pubClient, subClient].filter(Boolean);
  primaryClient = null;
  pubClient = null;
  subClient = null;
  status = STATES.DISABLED;
  await Promise.allSettled(
    clients.map((c) => {
      // Remove listeners that might re-emit during forced teardown
      if (c.status === 'ready') {
        return c.quit().catch(() => {
          if (c.status !== 'end' && c.status !== 'close') {
            try { c.disconnect(false); } catch {}
          }
        });
      }
      if (c.status !== 'end' && c.status !== 'close') {
        try {
          c.removeAllListeners('reconnecting');
          c.disconnect(false);
        } catch {}
      }
      return Promise.resolve();
    })
  );
}

module.exports = {
  STATES,
  getConfig,
  initRedis,
  getClient,
  isReady,
  getPubSubClients,
  getHealthSummary,
  closeAll,
};
