const PlatformSettings = require('../models/PlatformSettings');
const redisManager = require('../config/redis');

const CACHE_TTL_MS = 5000;
const REDIS_TTL_SECONDS = 60;
const PUBSUB_CHANNEL_SUFFIX = 'maintenance:invalidate';
const REDIS_KEY_SUFFIX = 'maintenance:state';

let cachedRaw = null;
let cachedAtMs = 0;
let pubSubInitialized = false;

function getRedisKeys() {
  const cfg = redisManager.getConfig();
  return {
    stateKey: `${cfg.keyPrefix}${REDIS_KEY_SUFFIX}`,
    channel: `${cfg.keyPrefix}${PUBSUB_CHANNEL_SUFFIX}`,
  };
}

function evaluateEffectiveMaintenanceState(raw = null, now = new Date()) {
  if (String(process.env.EMERGENCY_MAINTENANCE_BYPASS || '').trim().toLowerCase() === 'true') {
    return {
      active: false,
      status: 'BYPASSED',
      bypassed: true,
      enabled: Boolean(raw?.enabled),
      message: raw?.message || 'Scheduled maintenance in progress.',
      scheduledStart: raw?.scheduledStart || null,
      scheduledEnd: raw?.scheduledEnd || null,
      affectedPortals: Array.isArray(raw?.affectedPortals)
        ? raw.affectedPortals
        : ['TENANT_ADMIN', 'MEMBER', 'TRAINER', 'PUBLIC_SIGNUP'],
      reason: raw?.reason || '',
      updatedAt: raw?.updatedAt || null,
      updatedBy: raw?.updatedBy || null,
      retryAfterSeconds: null,
    };
  }

  const enabled = Boolean(raw?.enabled);
  const start = raw?.scheduledStart ? new Date(raw.scheduledStart) : null;
  const end = raw?.scheduledEnd ? new Date(raw.scheduledEnd) : null;
  const startMs = start && !Number.isNaN(start.getTime()) ? start.getTime() : null;
  const endMs = end && !Number.isNaN(end.getTime()) ? end.getTime() : null;
  const nowMs = now.getTime();

  let status = 'INACTIVE';
  if (endMs && nowMs >= endMs) {
    status = 'INACTIVE';
  } else if (startMs && nowMs < startMs) {
    status = 'SCHEDULED';
  } else if (enabled || (startMs && nowMs >= startMs)) {
    status = 'ACTIVE';
  }

  const active = status === 'ACTIVE';
  let retryAfterSeconds = null;
  if (active) {
    if (endMs && endMs > nowMs) {
      retryAfterSeconds = Math.max(30, Math.ceil((endMs - nowMs) / 1000));
    } else {
      retryAfterSeconds = 300;
    }
  }

  return {
    active,
    status,
    bypassed: false,
    enabled,
    message: raw?.message || 'Scheduled maintenance in progress.',
    scheduledStart: start ? start.toISOString() : null,
    scheduledEnd: end ? end.toISOString() : null,
    affectedPortals: Array.isArray(raw?.affectedPortals)
      ? raw.affectedPortals
      : ['TENANT_ADMIN', 'MEMBER', 'TRAINER', 'PUBLIC_SIGNUP'],
    reason: raw?.reason || '',
    updatedAt: raw?.updatedAt ? new Date(raw.updatedAt).toISOString() : null,
    updatedBy: raw?.updatedBy || null,
    retryAfterSeconds,
  };
}

function initMaintenancePubSub() {
  if (pubSubInitialized) return;
  const cfg = redisManager.getConfig();
  if (!cfg.enabled || !cfg.url) return;
  const pubSub = typeof redisManager.getPubSubClients === 'function' ? redisManager.getPubSubClients() : null;
  const sub = pubSub?.subClient || null;
  if (!sub) return;

  pubSubInitialized = true;
  const { channel } = getRedisKeys();
  sub.subscribe(channel).catch(() => {});
  sub.on('message', (ch, msg) => {
    if (ch !== channel) return;
    try {
      const parsed = JSON.parse(msg);
      cachedRaw = parsed;
      cachedAtMs = Date.now();
    } catch {
      cachedRaw = null;
      cachedAtMs = 0;
    }
  });
}

function invalidateMaintenanceCache() {
  cachedRaw = null;
  cachedAtMs = 0;
}

async function publishMaintenanceUpdate(rawMaintenance) {
  const normalized = rawMaintenance
    ? {
        enabled: Boolean(rawMaintenance.enabled),
        message: rawMaintenance.message || 'Scheduled maintenance in progress.',
        scheduledStart: rawMaintenance.scheduledStart || null,
        scheduledEnd: rawMaintenance.scheduledEnd || null,
        allowPlatformAdmins: true,
        affectedPortals: Array.isArray(rawMaintenance.affectedPortals)
          ? rawMaintenance.affectedPortals
          : ['TENANT_ADMIN', 'MEMBER', 'TRAINER', 'PUBLIC_SIGNUP'],
        reason: rawMaintenance.reason || '',
        updatedAt: rawMaintenance.updatedAt || new Date().toISOString(),
        updatedBy: rawMaintenance.updatedBy || null,
      }
    : null;

  cachedRaw = normalized;
  cachedAtMs = Date.now();

  const client = redisManager.getClient();
  const pubSub = typeof redisManager.getPubSubClients === 'function' ? redisManager.getPubSubClients() : null;
  const pub = pubSub?.pubClient || null;
  const { stateKey, channel } = getRedisKeys();

  if (client && client.status === 'ready') {
    await client.set(stateKey, JSON.stringify(normalized), 'EX', REDIS_TTL_SECONDS).catch(() => {});
  }
  if (pub && pub.status === 'ready') {
    await pub.publish(channel, JSON.stringify(normalized)).catch(() => {});
  }
}

async function getMaintenanceState({ forceRefresh = false } = {}) {
  initMaintenancePubSub();

  if (!forceRefresh && cachedRaw !== null && Date.now() - cachedAtMs < CACHE_TTL_MS) {
    return evaluateEffectiveMaintenanceState(cachedRaw);
  }

  if (!forceRefresh) {
    const client = redisManager.getClient();
    if (client && client.status === 'ready') {
      try {
        const { stateKey } = getRedisKeys();
        const rawJson = await client.get(stateKey);
        if (rawJson) {
          cachedRaw = JSON.parse(rawJson);
          cachedAtMs = Date.now();
          return evaluateEffectiveMaintenanceState(cachedRaw);
        }
      } catch {
        // Fall through to MongoDB
      }
    }
  }

  try {
    const doc = await PlatformSettings.findOne({ key: 'PLATFORM_SETTINGS' })
      .select('maintenanceMode')
      .populate('maintenanceMode.updatedBy', 'name email role')
      .lean();
    const raw = doc?.maintenanceMode || { enabled: false };
    cachedRaw = raw;
    cachedAtMs = Date.now();

    const client = redisManager.getClient();
    if (client && client.status === 'ready') {
      const { stateKey } = getRedisKeys();
      client.set(stateKey, JSON.stringify(raw), 'EX', REDIS_TTL_SECONDS).catch(() => {});
    }

    return evaluateEffectiveMaintenanceState(raw);
  } catch {
    return evaluateEffectiveMaintenanceState(cachedRaw || { enabled: false });
  }
}

module.exports = {
  evaluateEffectiveMaintenanceState,
  initMaintenancePubSub,
  invalidateMaintenanceCache,
  publishMaintenanceUpdate,
  getMaintenanceState,
};
