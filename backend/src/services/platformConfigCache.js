const redisManager = require('../config/redis');
const PlatformSettings = require('../models/PlatformSettings');

const SETTINGS_TTL_MS = 10000;
const REVOKED_VER_TTL_SEC = 7 * 24 * 3600;

let localSettingsCache = null;
let localSettingsFetchedAt = 0;
let pubSubSubscribed = false;
const localEntitlementListeners = new Set();
const localAuthListeners = new Set();
const localMaintenanceListeners = new Set();

function getChannelName() {
  const cfg = redisManager.getConfig();
  return `${cfg.keyPrefix}platform:invalidate`;
}

function getSettingsRedisKey() {
  const cfg = redisManager.getConfig();
  return `${cfg.keyPrefix}platform:settings:v1`;
}

function getRevokedVersionRedisKey(userId) {
  const cfg = redisManager.getConfig();
  return `${cfg.keyPrefix}auth:minver:${String(userId)}`;
}

function registerEntitlementInvalidationListener(fn) {
  if (typeof fn === 'function') localEntitlementListeners.add(fn);
}

function registerAuthInvalidationListener(fn) {
  if (typeof fn === 'function') localAuthListeners.add(fn);
}

function registerMaintenanceInvalidationListener(fn) {
  if (typeof fn === 'function') localMaintenanceListeners.add(fn);
}

function clearLocalSettingsCache() {
  localSettingsCache = null;
  localSettingsFetchedAt = 0;
}

async function ensurePubSubSubscribed() {
  if (pubSubSubscribed) return true;
  const cfg = redisManager.getConfig();
  if (!cfg.enabled || !cfg.url) return false;
  try {
    const clients = await redisManager.getPubSubClients();
    if (!clients?.subClient) return false;
    const channel = getChannelName();
    await clients.subClient.subscribe(channel);
    clients.subClient.on('message', (ch, raw) => {
      if (ch !== channel) return;
      try {
        const msg = JSON.parse(raw);
        if (msg.type === 'SETTINGS') {
          clearLocalSettingsCache();
        } else if (msg.type === 'ENTITLEMENTS') {
          for (const fn of localEntitlementListeners) {
            try { fn(msg.tenantId || null); } catch (_) {}
          }
        } else if (msg.type === 'USER_AUTH') {
          for (const fn of localAuthListeners) {
            try { fn(msg.userId || null); } catch (_) {}
          }
        } else if (msg.type === 'MAINTENANCE') {
          for (const fn of localMaintenanceListeners) {
            try { fn(); } catch (_) {}
          }
        }
      } catch (_) {}
    });
    pubSubSubscribed = true;
    return true;
  } catch (_) {
    return false;
  }
}

async function publishInvalidation(payload) {
  // Always invalidate local process immediately
  if (payload?.type === 'SETTINGS') {
    clearLocalSettingsCache();
  } else if (payload?.type === 'ENTITLEMENTS') {
    for (const fn of localEntitlementListeners) {
      try { fn(payload.tenantId || null); } catch (_) {}
    }
  } else if (payload?.type === 'USER_AUTH') {
    for (const fn of localAuthListeners) {
      try { fn(payload.userId || null); } catch (_) {}
    }
  } else if (payload?.type === 'MAINTENANCE') {
    for (const fn of localMaintenanceListeners) {
      try { fn(); } catch (_) {}
    }
  }

  const client = redisManager.getClient();
  if (!client || client.status !== 'ready') {
    return { distributed: false, reason: 'Redis not ready; local invalidation applied (10s fallback TTL).' };
  }

  try {
    if (payload?.type === 'SETTINGS') {
      await client.del(getSettingsRedisKey());
    }
    if (payload?.type === 'USER_AUTH' && payload.userId && typeof payload.minTokenVersion === 'number') {
      await client.set(
        getRevokedVersionRedisKey(payload.userId),
        String(payload.minTokenVersion),
        'EX',
        REVOKED_VER_TTL_SEC
      );
    }
    const clients = await redisManager.getPubSubClients().catch(() => null);
    if (clients?.pubClient && clients.pubClient.status === 'ready') {
      await clients.pubClient.publish(getChannelName(), JSON.stringify({ ...payload, ts: Date.now() }));
      return { distributed: true, mode: 'REDIS_PUBSUB' };
    }
    return { distributed: false, reason: 'Redis pubsub unavailable; Redis key cleared.' };
  } catch (err) {
    return { distributed: false, reason: err?.message || 'Redis invalidation failed' };
  }
}

async function getMinTokenVersionFromRedis(userId) {
  const client = redisManager.getClient();
  if (!client || client.status !== 'ready' || !userId) return null;
  try {
    const val = await client.get(getRevokedVersionRedisKey(userId));
    return val !== null && val !== undefined ? Number(val) : null;
  } catch (_) {
    return null;
  }
}

async function getCachedPlatformSettings() {
  if (localSettingsCache && Date.now() - localSettingsFetchedAt < SETTINGS_TTL_MS) {
    return localSettingsCache;
  }

  const client = redisManager.getClient();
  if (client && client.status === 'ready') {
    try {
      const raw = await client.get(getSettingsRedisKey());
      if (raw) {
        const parsed = JSON.parse(raw);
        localSettingsCache = parsed;
        localSettingsFetchedAt = Date.now();
        return parsed;
      }
    } catch (_) {}
  }

  const doc = await PlatformSettings.getSettings();
  const plain = typeof doc?.toObject === 'function' ? doc.toObject() : doc;
  localSettingsCache = plain;
  localSettingsFetchedAt = Date.now();

  if (client && client.status === 'ready') {
    client.set(getSettingsRedisKey(), JSON.stringify(plain), 'EX', 15).catch(() => {});
  }

  return plain;
}

module.exports = {
  ensurePubSubSubscribed,
  publishInvalidation,
  getCachedPlatformSettings,
  clearLocalSettingsCache,
  getMinTokenVersionFromRedis,
  registerEntitlementInvalidationListener,
  registerAuthInvalidationListener,
  registerMaintenanceInvalidationListener,
};
