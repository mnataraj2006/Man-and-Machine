/**
 * Bounded per-tenant concurrency guard for expensive operations (cold dashboards, reports, exports)
 * to prevent noisy-neighbour CPU/DB starvation across tenants.
 */
const activeByTenant = new Map();

function createTenantConcurrencyGuard({ maxConcurrent = 6, scope = 'expensive' } = {}) {
  return (req, res, next) => {
    const tenantKey = `${scope}:${String(req.tenantId || req.user?._id || req.ip || 'global')}`;
    const current = activeByTenant.get(tenantKey) || 0;
    if (current >= maxConcurrent) {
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
