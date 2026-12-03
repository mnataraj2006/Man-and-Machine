/**
 * Short-lived in-memory dashboard summary cache with strict role/branch/user isolation
 * and explicit mutation-based invalidation.
 */

const store = new Map();
const inFlight = new Map();
let hits = 0;
let misses = 0;

function getCached(key) {
  const entry = store.get(key);
  if (!entry) {
    misses += 1;
    return null;
  }
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    misses += 1;
    return null;
  }
  hits += 1;
  return entry.value;
}

function setCached(key, value, ttlMs = 30000) {
  // Bound cache size to prevent unbounded memory growth
  if (store.size > 1000) {
    const firstKey = store.keys().next().value;
    if (firstKey) store.delete(firstKey);
  }
  store.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

/**
 * Stampede-protected cache lookup with single-flight coalescing per tenant-scoped key.
 */
async function getOrSetCached(key, ttlMs, fetcher) {
  const existing = getCached(key);
  if (existing !== null) return existing;

  if (inFlight.has(key)) {
    return inFlight.get(key);
  }

  const promise = Promise.resolve()
    .then(fetcher)
    .then((val) => {
      setCached(key, val, ttlMs);
      inFlight.delete(key);
      return val;
    })
    .catch((err) => {
      inFlight.delete(key);
      throw err;
    });

  inFlight.set(key, promise);
  return promise;
}

function invalidatePrefix(prefix) {
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
}

function invalidateAdminDashboards() {
  invalidatePrefix('admin:dashboard:');
}

function invalidateTrainerDashboard(trainerId) {
  if (trainerId) {
    store.delete(`trainer:dashboard:${trainerId}`);
  } else {
    invalidatePrefix('trainer:dashboard:');
  }
}

function invalidateClientDashboard(userId) {
  if (userId) {
    store.delete(`client:dashboard:${userId}`);
  } else {
    invalidatePrefix('client:dashboard:');
  }
}

function invalidateOnAttendance(userId) {
  invalidateAdminDashboards();
  invalidatePrefix('trainer:dashboard:');
  if (userId) invalidateClientDashboard(userId);
}

function invalidateOnFinanceOrMembership(userId) {
  invalidateAdminDashboards();
  if (userId) invalidateClientDashboard(userId);
}

function clearAllDashboardCache() {
  store.clear();
}

function getCacheStats() {
  const total = hits + misses;
  return {
    size: store.size,
    inFlight: inFlight.size,
    hits,
    misses,
    hitRatePct: total > 0 ? Number(((hits / total) * 100).toFixed(2)) : 0,
  };
}

module.exports = {
  getCached,
  setCached,
  getOrSetCached,
  invalidatePrefix,
  invalidateAdminDashboards,
  invalidateTrainerDashboard,
  invalidateClientDashboard,
  invalidateOnAttendance,
  invalidateOnFinanceOrMembership,
  clearAllDashboardCache,
  getCacheStats,
};
