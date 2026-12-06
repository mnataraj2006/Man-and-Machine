/**
 * Bounded per-tenant concurrency guard for expensive operations (cold dashboards, reports, exports)
 * to prevent noisy-neighbour CPU/DB starvation across tenants.
 * Uses Redis atomic counters across API instances when ready, with local Map fallback.
 */
const redisManager = require('../config/redis');

const activeByTenant = new Map();

function createTenantConcurrencyGuard({ maxConcurrent = 6, scope = 'expensive' } = {}) {
  return async (req, res, next) => {
    const tenantKey = `${scope}:${String(req.tenantId || req.user?._id || req.ip || 'global')}`;

    if (redisManager.isReady()) {
      const client = redisManager.getClient();
      const cfg = redisManager.getConfig();
      const redisKey = `${cfg.keyPrefix}conc:${tenantKey}`;
      try {
        const count = await client.incr(redisKey);
        if (count === 1) {
          client.expire(redisKey, 30).catch(() => {});
        }
        if (count > maxConcurrent) {
          client.decr(redisKey).catch(() => {});
          res.setHeader('Retry-After', '1');
          return res.status(429).json({
            success: false,
            code: 'TENANT_CONCURRENCY_LIMIT',
            message: 'Too many concurrent heavy requests for this gym. Please retry shortly.',
          });
        }
        let released = false;
        const releaseRedis = () => {
          if (released) return;
          released = true;
          client.decr(redisKey).catch(() => {});
        };
        res.on('finish', releaseRedis);
        res.on('close', releaseRedis);
        return next();
      } catch {
        // Fall through to local Map guard
      }
    }

    const current = activeByTenant.get(tenantKey) || 0;
    if (current >= maxConcurrent) {
      res.setHeader('Retry-After', '1');
      return res.status(429).json({
        success: false,
        code: 'TENANT_CONCURRENCY_LIMIT',
        message: 'Too many concurrent heavy requests for this gym. Please retry shortly.',
      });
    }
    activeByTenant.set(tenantKey, current + 1);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      const nowCount = activeByTenant.get(tenantKey) || 1;
      if (nowCount <= 1) activeByTenant.delete(tenantKey);
      else activeByTenant.set(tenantKey, nowCount - 1);
    };
    res.on('finish', release);
    res.on('close', release);
    return next();
  };
}

function getActiveConcurrencyStats() {
  return { trackedScopes: activeByTenant.size };
}

module.exports = { createTenantConcurrencyGuard, getActiveConcurrencyStats };
