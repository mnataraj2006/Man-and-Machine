const mongoose = require('mongoose');
const { getQueueConfig, getQueueRedisHealth } = require('../jobs/queueRedis');

const PROVIDER_CACHE = new Map();
const IN_FLIGHT_REFRESHES = new Map();
const CACHE_TTL_MS = 60 * 1000;
const REQUEST_TIMEOUT_MS = 6000;

const testAdapters = new Map();

function setProviderAdapterForTests(provider, fn) {
  if (typeof fn === 'function') {
    testAdapters.set(String(provider).toUpperCase(), fn);
  } else {
    testAdapters.delete(String(provider).toUpperCase());
  }
}

function resetProviderAdaptersForTests() {
  testAdapters.clear();
  PROVIDER_CACHE.clear();
  IN_FLIGHT_REFRESHES.clear();
}

function sanitizeError(err) {
  const raw = String(err?.message || err || 'Unknown error');
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/rnd_[A-Za-z0-9_-]+/g, '[REDACTED]')
    .replace(/mongodb(\+srv)?:\/\/[^\s"']+/gi, 'mongodb://[REDACTED]')
    .slice(0, 240);
}

function baseEnvelope(provider, overrides = {}) {
  return {
    provider,
    configurationStatus: 'NOT_CONFIGURED',
    connectionStatus: 'UNKNOWN',
    resourceAvailability: 'UNAVAILABLE',
    status: 'NOT_CONFIGURED',
    lastSuccessfulCheck: null,
    lastAttemptedCheck: new Date().toISOString(),
    supportedCapabilities: [],
    sanitizedFailure: '',
    dataFreshness: 'FRESH',
    metadata: {},
    ...overrides,
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (timer.unref) timer.unref();
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function withCache(provider, forceRefresh, fetcher) {
  const cached = PROVIDER_CACHE.get(provider);
  if (!forceRefresh && cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return Promise.resolve({ ...cached.value, dataFreshness: 'CACHED' });
  }
  if (IN_FLIGHT_REFRESHES.has(provider)) {
    return IN_FLIGHT_REFRESHES.get(provider);
  }
  const promise = fetcher()
    .then((result) => {
      // Only overwrite cached successful data when the new check actually succeeded
      if (result && (result.status === 'HEALTHY' || result.connectionStatus === 'CONNECTED')) {
        PROVIDER_CACHE.set(provider, { cachedAt: Date.now(), value: result });
        return result;
      }
      if (cached) {
        return {
          ...cached.value,
          status: 'STALE',
          dataFreshness: 'STALE',
          lastAttemptedCheck: new Date().toISOString(),
          sanitizedFailure: result?.sanitizedFailure || `Provider returned ${result?.status || 'UNKNOWN'}.`,
        };
      }
      return result;
    })
    .catch((err) => {
      const sanitized = sanitizeError(err);
      if (cached) {
        return {
          ...cached.value,
          status: 'STALE',
          dataFreshness: 'STALE',
          lastAttemptedCheck: new Date().toISOString(),
          sanitizedFailure: sanitized,
        };
      }
      return baseEnvelope(provider, {
        configurationStatus: 'CONFIGURED',
        connectionStatus: 'ERROR',
        status: err?.name === 'AbortError' ? 'UNAVAILABLE' : 'DEGRADED',
        sanitizedFailure: err?.name === 'AbortError' ? 'Provider request timed out.' : sanitized,
      });
    })
    .finally(() => {
      IN_FLIGHT_REFRESHES.delete(provider);
    });
  IN_FLIGHT_REFRESHES.set(provider, promise);
  return promise;
}

// ============================================================================
// PO-34 — RENDER INFRASTRUCTURE MONITORING (READ-ONLY)
// ============================================================================
async function getRenderStatus({ forceRefresh = false } = {}) {
  const adapter = testAdapters.get('RENDER');
  if (adapter) {
    return withCache('RENDER', forceRefresh, async () => adapter());
  }

  const apiKey = String(process.env.RENDER_API_KEY || '').trim();
  const serviceId = String(process.env.RENDER_SERVICE_ID || '').trim();
  if (!apiKey || !serviceId) {
    return baseEnvelope('RENDER', {
      status: 'NOT_CONFIGURED',
      configurationStatus: 'NOT_CONFIGURED',
      supportedCapabilities: ['service_info', 'deployment_history'],
      sanitizedFailure: 'Missing RENDER_API_KEY or RENDER_SERVICE_ID.',
      metadata: {
        requiredEnvVars: ['RENDER_API_KEY', 'RENDER_SERVICE_ID'],
        cpuMetrics: 'UNSUPPORTED_ON_FREE_OR_MISSING_SCOPE',
        memoryMetrics: 'UNSUPPORTED_ON_FREE_OR_MISSING_SCOPE',
      },
    });
  }

  return withCache('RENDER', forceRefresh, async () => {
    const headers = { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' };
    const safeId = encodeURIComponent(serviceId);
    const svcRes = await fetchWithTimeout(`https://api.render.com/v1/services/${safeId}`, { headers });
    if (svcRes.status === 429) {
      return baseEnvelope('RENDER', {
        configurationStatus: 'CONFIGURED',
        connectionStatus: 'RATE_LIMITED',
        status: 'RATE_LIMITED',
        sanitizedFailure: 'Render API rate limit reached.',
      });
    }
    if (!svcRes.ok) {
      return baseEnvelope('RENDER', {
        configurationStatus: 'CONFIGURED',
        connectionStatus: 'ERROR',
        status: 'UNAVAILABLE',
        sanitizedFailure: `Render API returned HTTP ${svcRes.status}.`,
      });
    }
    const svc = await svcRes.json();
    const depRes = await fetchWithTimeout(`https://api.render.com/v1/services/${safeId}/deploys?limit=10`, { headers });
    const deploysRaw = depRes.ok ? await depRes.json() : [];
    const deploys = (Array.isArray(deploysRaw) ? deploysRaw : []).map((d) => ({
      id: d?.deploy?.id || d?.id || '',
      status: d?.deploy?.status || d?.status || 'UNKNOWN',
      commitSha: d?.deploy?.commit?.id || d?.commit?.id || '',
      createdAt: d?.deploy?.createdAt || d?.createdAt || null,
      finishedAt: d?.deploy?.finishedAt || d?.finishedAt || null,
    }));
    const lastSuccess = deploys.find((d) => d.status === 'live') || null;
    const latestFailure = deploys.find((d) => d.status === 'build_failed' || d.status === 'update_failed') || null;

    return baseEnvelope('RENDER', {
      configurationStatus: 'CONFIGURED',
      connectionStatus: 'CONNECTED',
      resourceAvailability: svc?.suspended === 'suspended' ? 'DEGRADED' : 'AVAILABLE',
      status: svc?.suspended === 'suspended' ? 'DEGRADED' : 'HEALTHY',
      lastSuccessfulCheck: new Date().toISOString(),
      supportedCapabilities: ['service_info', 'deployment_history'],
      metadata: {
        serviceId: svc?.id || serviceId,
        serviceName: svc?.name || '',
        region: svc?.serviceDetails?.region || '',
        serviceType: svc?.type || '',
        url: svc?.serviceDetails?.url || '',
        plan: svc?.serviceDetails?.plan || '',
        suspended: svc?.suspended || 'not_suspended',
        lastSuccessfulDeployment: lastSuccess,
        latestDeploymentFailure: latestFailure,
        recentDeployments: deploys,
        metrics: { cpu: 'UNAVAILABLE', memory: 'UNAVAILABLE', throughput: 'UNAVAILABLE' },
        dashboardUrl: `https://dashboard.render.com/web/${safeId}`,
      },
    });
  });
}

// ============================================================================
// PO-35 — VERCEL INFRASTRUCTURE MONITORING (READ-ONLY)
// ============================================================================
async function getVercelStatus({ forceRefresh = false } = {}) {
  const adapter = testAdapters.get('VERCEL');
  if (adapter) {
    return withCache('VERCEL', forceRefresh, async () => adapter());
  }

  const token = String(process.env.VERCEL_TOKEN || '').trim();
  const projectId = String(process.env.VERCEL_PROJECT_ID || '').trim();
  const teamId = String(process.env.VERCEL_TEAM_ID || '').trim();
  if (!token || !projectId) {
    return baseEnvelope('VERCEL', {
      status: 'NOT_CONFIGURED',
      configurationStatus: 'NOT_CONFIGURED',
      supportedCapabilities: ['project_info', 'deployment_history'],
      sanitizedFailure: 'Missing VERCEL_TOKEN or VERCEL_PROJECT_ID.',
      metadata: { requiredEnvVars: ['VERCEL_TOKEN', 'VERCEL_PROJECT_ID', 'VERCEL_TEAM_ID (optional)'] },
    });
  }

  return withCache('VERCEL', forceRefresh, async () => {
    const qs = teamId ? `?teamId=${encodeURIComponent(teamId)}` : '';
    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
    const safeProject = encodeURIComponent(projectId);
    const projRes = await fetchWithTimeout(`https://api.vercel.com/v9/projects/${safeProject}${qs}`, { headers });
    if (projRes.status === 429) {
      return baseEnvelope('VERCEL', {
        configurationStatus: 'CONFIGURED',
        connectionStatus: 'RATE_LIMITED',
        status: 'RATE_LIMITED',
        sanitizedFailure: 'Vercel API rate limit reached.',
      });
    }
    if (!projRes.ok) {
      return baseEnvelope('VERCEL', {
        configurationStatus: 'CONFIGURED',
        connectionStatus: 'ERROR',
        status: 'UNAVAILABLE',
        sanitizedFailure: `Vercel API returned HTTP ${projRes.status}.`,
      });
    }
    const project = await projRes.json();
    const depQs = new URLSearchParams({ projectId, limit: '10', ...(teamId ? { teamId } : {}) });
    const depRes = await fetchWithTimeout(`https://api.vercel.com/v6/deployments?${depQs.toString()}`, { headers });
    const depData = depRes.ok ? await depRes.json() : { deployments: [] };
    const deployments = (depData.deployments || []).map((d) => ({
      uid: d.uid,
      target: d.target || 'preview',
      state: d.state || 'UNKNOWN',
      commitSha: d.meta?.githubCommitSha || '',
      createdAt: d.created ? new Date(d.created).toISOString() : null,
      readyAt: d.ready ? new Date(d.ready).toISOString() : null,
      url: d.url ? `https://${d.url}` : '',
    }));
    // Never treat a successful preview deployment or missing prod deployment as healthy production
    const latestProd = deployments.find((d) => d.target === 'production') || null;
    const status = !latestProd ? 'UNKNOWN' : latestProd.state === 'READY' ? 'HEALTHY' : 'DEGRADED';

    return baseEnvelope('VERCEL', {
      configurationStatus: 'CONFIGURED',
      connectionStatus: 'CONNECTED',
      resourceAvailability: prodHealthy === false ? 'DEGRADED' : 'AVAILABLE',
      status,
      lastSuccessfulCheck: new Date().toISOString(),
      supportedCapabilities: ['project_info', 'deployment_history', 'production_vs_preview'],
      metadata: {
        projectId: project.id || projectId,
        projectName: project.name || '',
        framework: project.framework || '',
        productionDomain: project.targets?.production?.alias?.[0] || '',
        latestProductionDeployment: latestProd,
        recentDeployments: deployments,
      },
    });
  });
}

// ============================================================================
// PO-36 — MONGODB ATLAS & APPLICATION-LEVEL DB MONITORING
// ============================================================================
async function getMongoDbStatus({ forceRefresh = false } = {}) {
  const adapter = testAdapters.get('MONGODB');
  if (adapter) {
    return withCache('MONGODB', forceRefresh, async () => adapter());
  }

  return withCache('MONGODB', forceRefresh, async () => {
    const start = Date.now();
    const readyState = mongoose.connection.readyState;
    const connected = readyState === 1;
    let pingLatencyMs = null;
    let dbStats = null;
    let pingErr = '';

    if (connected && mongoose.connection.db) {
      try {
        await mongoose.connection.db.admin().ping();
        pingLatencyMs = Date.now() - start;
        const stats = await mongoose.connection.db.stats();
        dbStats = {
          collections: stats.collections,
          objects: stats.objects,
          dataSizeBytes: stats.dataSize,
          storageSizeBytes: stats.storageSize,
          indexSizeBytes: stats.indexSize,
          indexes: stats.indexes,
        };
      } catch (err) {
        pingErr = sanitizeError(err);
      }
    }

    const atlasConfigured = Boolean(
      process.env.MONGODB_ATLAS_PUBLIC_KEY &&
        process.env.MONGODB_ATLAS_PRIVATE_KEY &&
        process.env.MONGODB_ATLAS_PROJECT_ID &&
        process.env.MONGODB_ATLAS_CLUSTER_NAME
    );

    const monitoringSource = atlasConfigured ? 'ATLAS_CONFIGURED_BUT_UNVERIFIED' : 'APPLICATION_ONLY';

    return baseEnvelope('MONGODB', {
      configurationStatus: atlasConfigured ? 'ATLAS_CONFIGURED_BUT_UNVERIFIED' : 'APPLICATION_ONLY',
      connectionStatus: connected ? 'CONNECTED' : 'DISCONNECTED',
      resourceAvailability: connected && !pingErr ? 'AVAILABLE' : 'UNAVAILABLE',
      status: connected && !pingErr ? 'HEALTHY' : 'UNAVAILABLE',
      lastSuccessfulCheck: connected && !pingErr ? new Date().toISOString() : null,
      supportedCapabilities: atlasConfigured
        ? ['app_ping', 'db_stats', 'atlas_api_configured']
        : ['app_ping', 'db_stats'],
      sanitizedFailure: pingErr || (connected ? '' : `Mongoose readyState=${readyState}`),
      metadata: {
        monitoringSource,
        atlasApiConfigured: atlasConfigured,
        atlasApiStatus: atlasConfigured ? 'ATLAS_CONFIGURED_BUT_UNVERIFIED' : 'NOT_CONFIGURED',
        pingLatencyMs,
        readyState,
        dbStats,
      },
    });
  });
}

// ============================================================================
// REDIS INFRASTRUCTURE MONITORING (READ-ONLY)
// ============================================================================
async function getRedisStatus({ forceRefresh = false } = {}) {
  const adapter = testAdapters.get('REDIS');
  if (adapter) {
    return withCache('REDIS', forceRefresh, async () => adapter());
  }

  return withCache('REDIS', forceRefresh, async () => {
    const queueCfg = getQueueConfig();
    const queueHealth = await getQueueRedisHealth().catch((err) => ({
      enabled: false,
      healthy: false,
      error: sanitizeError(err),
    }));

    return baseEnvelope('REDIS', {
      configurationStatus: queueCfg.queueRedisEnabled ? 'CONFIGURED' : 'NOT_CONFIGURED',
      connectionStatus: queueHealth.healthy ? 'CONNECTED' : queueCfg.queueRedisEnabled ? 'ERROR' : 'DISABLED',
      resourceAvailability: queueHealth.healthy ? 'AVAILABLE' : 'UNAVAILABLE',
      status: queueHealth.healthy ? 'HEALTHY' : queueCfg.queueRedisEnabled ? 'DEGRADED' : 'NOT_CONFIGURED',
      lastSuccessfulCheck: queueHealth.healthy ? new Date().toISOString() : null,
      supportedCapabilities: ['queue_redis_health'],
      sanitizedFailure: queueHealth.error || '',
      metadata: {
        queueMode: queueCfg.mode,
        queueRedisEnabled: queueCfg.queueRedisEnabled,
        queueHealth,
      },
    });
  });
}

async function getAllProvidersStatus({ forceRefresh = false } = {}) {
  const [render, vercel, mongodb, redis] = await Promise.all([
    getRenderStatus({ forceRefresh }),
    getVercelStatus({ forceRefresh }),
    getMongoDbStatus({ forceRefresh }),
    getRedisStatus({ forceRefresh }),
  ]);
  return {
    checkedAt: new Date().toISOString(),
    providers: { render, vercel, mongodb, redis },
  };
}

module.exports = {
  setProviderAdapterForTests,
  resetProviderAdaptersForTests,
  getRenderStatus,
  getVercelStatus,
  getMongoDbStatus,
  getRedisStatus,
  getAllProvidersStatus,
};
