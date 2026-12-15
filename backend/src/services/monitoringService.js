const os = require('os');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const mongoose = require('mongoose');
const { getReleaseMetadata } = require('../config/envValidator');

const MAX_LATENCY_SAMPLES = 500;
const latencySamples = [];
let totalRequests = 0;
let error5xxCount = 0;
let error4xxCount = 0;
const recentAlerts = [];
const instanceId = process.env.HOSTNAME || process.env.RENDER_INSTANCE_ID || `${os.hostname()}:${process.pid}`;

let eventLoopHistogram = null;
try {
  eventLoopHistogram = monitorEventLoopDelay({ resolution: 20 });
  eventLoopHistogram.enable();
} catch {
  eventLoopHistogram = null;
}

function recordRequestMetric(durationMs, statusCode) {
  totalRequests += 1;
  if (statusCode >= 500) error5xxCount += 1;
  else if (statusCode >= 400) error4xxCount += 1;

  if (Number.isFinite(durationMs)) {
    if (latencySamples.length >= MAX_LATENCY_SAMPLES) {
      latencySamples.shift();
    }
    latencySamples.push(durationMs);
  }
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

function monitoringMiddleware(req, res, next) {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    recordRequestMetric(elapsedMs, res.statusCode || 200);
  });
  next();
}

function pushDeduplicatedAlert(code, severity, message) {
  const existing = recentAlerts.find((a) => a.code === code && Date.now() - a.timestampMs < 5 * 60 * 1000);
  if (existing) return;
  recentAlerts.unshift({
    code,
    severity,
    message,
    timestampMs: Date.now(),
    timestamp: new Date().toISOString(),
  });
  if (recentAlerts.length > 50) recentAlerts.pop();
}

function collectProductionHealthSnapshot() {
  const sorted = [...latencySamples].sort((a, b) => a - b);
  const mem = process.memoryUsage();
  const rssMb = Math.round((mem.rss / (1024 * 1024)) * 100) / 100;
  const heapUsedMb = Math.round((mem.heapUsed / (1024 * 1024)) * 100) / 100;
  const cpu = process.cpuUsage();
  const eventLoopLagMs =
    eventLoopHistogram && Number.isFinite(eventLoopHistogram.mean)
      ? Math.round((eventLoopHistogram.mean / 1e6) * 100) / 100
      : null;

  const dbConnected = mongoose.connection.readyState === 1;
  const errorRatePct = totalRequests > 0 ? Math.round((error5xxCount / totalRequests) * 10000) / 100 : 0;

  if (!dbConnected) {
    pushDeduplicatedAlert('DB_DISCONNECTED', 'CRITICAL', 'MongoDB connection is not in CONNECTED state.');
  }
  if (errorRatePct > 5 && totalRequests >= 20) {
    pushDeduplicatedAlert('HIGH_5XX_RATE', 'WARNING', `5xx error rate is ${errorRatePct}% (${error5xxCount}/${totalRequests}).`);
  }

  return {
    scope: 'INSTANCE_LOCAL',
    instanceId,
    pid: process.pid,
    release: getReleaseMetadata(),
    uptimeSeconds: Math.floor(process.uptime()),
    databaseConnected: dbConnected,
    memory: { rssMb, heapUsedMb },
    cpu: {
      userMs: Math.round(cpu.user / 1000),
      systemMs: Math.round(cpu.system / 1000),
    },
    eventLoopLagMs,
    requests: {
      scope: 'INSTANCE_LOCAL',
      sampleCount: latencySamples.length,
      maxSamples: MAX_LATENCY_SAMPLES,
      total: totalRequests,
      error4xxCount,
      error5xxCount,
      errorRatePct,
      p50Ms: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
      p99Ms: percentile(sorted, 99),
    },
    activeAlerts: recentAlerts.slice(0, 10).map(({ timestampMs, ...rest }) => rest),
  };
}

const RANGE_MS = {
  '1h': 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
};

async function flushMetricBucket({
  dbPingMs = null,
  redisPingMs = null,
  queueWaiting = 0,
  queueFailed = 0,
  outboxPending = 0,
  outboxDeadLetter = 0,
} = {}) {
  if (mongoose.connection.readyState !== 1) return null;
  const OperationalMetricBucket = require('../models/OperationalMetricBucket');
  const snap = collectProductionHealthSnapshot();
  const bucketStart = new Date(Math.floor(Date.now() / 60000) * 60000);
  return OperationalMetricBucket.findOneAndUpdate(
    { instanceId, bucketStart },
    {
      $set: {
        scope: 'INSTANCE_LOCAL',
        requestCount: snap.requests.total,
        error4xxCount: snap.requests.error4xxCount,
        error5xxCount: snap.requests.error5xxCount,
        p50Ms: snap.requests.p50Ms,
        p95Ms: snap.requests.p95Ms,
        p99Ms: snap.requests.p99Ms,
        rssMb: snap.memory.rssMb,
        heapUsedMb: snap.memory.heapUsedMb,
        eventLoopLagMs: snap.eventLoopLagMs,
        dbPingMs,
        redisPingMs,
        queueWaiting,
        queueFailed,
        outboxPending,
        outboxDeadLetter,
      },
    },
    { upsert: true, returnDocument: 'after' }
  ).lean();
}

async function getHistoricalMetrics({ range = '24h' } = {}) {
  const safeRange = RANGE_MS[range] ? range : '24h';
  const since = new Date(Date.now() - RANGE_MS[safeRange]);
  if (mongoose.connection.readyState !== 1) {
    return { range: safeRange, scope: 'INSTANCE_LOCAL', instanceId, buckets: [], available: false };
  }
  const OperationalMetricBucket = require('../models/OperationalMetricBucket');
  const buckets = await OperationalMetricBucket.find({
    instanceId,
    bucketStart: { $gte: since },
  })
    .sort({ bucketStart: 1 })
    .limit(360)
    .lean();

  return {
    range: safeRange,
    since: since.toISOString(),
    scope: 'INSTANCE_LOCAL',
    instanceId,
    available: true,
    note: 'Metrics are instance-local; percentiles are never averaged across instances.',
    buckets,
  };
}

module.exports = {
  monitoringMiddleware,
  recordRequestMetric,
  collectProductionHealthSnapshot,
  flushMetricBucket,
  getHistoricalMetrics,
};
