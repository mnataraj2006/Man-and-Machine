const mongoose = require('mongoose');
const { getReleaseMetadata } = require('../config/envValidator');

const MAX_LATENCY_SAMPLES = 500;
const latencySamples = [];
let totalRequests = 0;
let error5xxCount = 0;
let error4xxCount = 0;
const recentAlerts = [];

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
  const dbConnected = mongoose.connection.readyState === 1;
  const errorRatePct = totalRequests > 0 ? Math.round((error5xxCount / totalRequests) * 10000) / 100 : 0;

  if (!dbConnected) {
    pushDeduplicatedAlert('DB_DISCONNECTED', 'CRITICAL', 'MongoDB connection is not in CONNECTED state.');
  }
  if (errorRatePct > 5 && totalRequests >= 20) {
    pushDeduplicatedAlert('HIGH_5XX_RATE', 'WARNING', `5xx error rate is ${errorRatePct}% (${error5xxCount}/${totalRequests}).`);
  }

  return {
    release: getReleaseMetadata(),
    uptimeSeconds: Math.floor(process.uptime()),
    databaseConnected: dbConnected,
    memory: { rssMb, heapUsedMb },
    requests: {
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

module.exports = {
  monitoringMiddleware,
  recordRequestMetric,
  collectProductionHealthSnapshot,
};
