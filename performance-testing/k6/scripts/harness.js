const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { monitorEventLoopDelay } = require('perf_hooks');

const backendNodeModules = path.resolve(__dirname, '../../../backend/node_modules');
if (!module.paths.includes(backendNodeModules)) {
  module.paths.unshift(backendNodeModules);
}

const mongoose = require('mongoose');
const { RedisMemoryServer } = require('redis-memory-server');
const { createTestEnvironment } = require('../../../backend/src/testing/testEnvironment');
const { markTestServer } = require('../../../backend/src/scripts/testSafetyGuard');
const { seedDataset } = require('../datasets/seed');

const K6_BIN = process.env.K6_BIN || (fs.existsSync('C:\\Program Files\\k6\\k6.exe') ? 'C:\\Program Files\\k6\\k6.exe' : 'k6');
const RESULTS_DIR = path.resolve(__dirname, '../results');
fs.mkdirSync(RESULTS_DIR, { recursive: true });

function parseArgs() {
  const args = {};
  for (const a of process.argv.slice(2)) {
    const m = a.match(/^--([^=]+)=(.*)$/);
    if (m) args[m[1]] = m[2];
  }
  return args;
}

async function resetSetupLoginLimiter(rClient) {
  try {
    const keys = await rClient.keys(`${process.env.REDIS_KEY_PREFIX}rl:auth-login*`);
    if (keys.length) await rClient.del(...keys);
  } catch {}
}

function runK6(scenarioFile, envVars, outSummaryFile) {
  return new Promise((resolve) => {
    const scenarioPath = path.resolve(__dirname, '../scenarios', scenarioFile);
    const summaryPath = path.join(RESULTS_DIR, outSummaryFile);
    const child = spawn(
      K6_BIN,
      ['run', '--summary-export', summaryPath, scenarioPath],
      { env: { ...process.env, ...envVars }, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('close', (code) => {
      let summary = null;
      if (fs.existsSync(summaryPath)) {
        try { summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8')); } catch {}
      }
      resolve({
        scenario: scenarioFile,
        exitCode: code,
        summaryFile: outSummaryFile,
        metrics: summary ? summary.metrics : null,
        stderr: stderr.slice(-1500),
      });
    });
  });
}

async function main() {
  const args = parseArgs();
  const datasetSize = args.dataset || 'small';
  const suite = args.suite || 'core';
  const admsSecret = 'k6-isolated-adms-secret-32chars-min';

  const redisServer = new RedisMemoryServer();
  const redisHost = await redisServer.getHost();
  const redisPort = await redisServer.getPort();
  const redisUrl = `redis://${redisHost}:${redisPort}`;

  process.env.REDIS_ENABLED = 'true';
  process.env.REDIS_URL = redisUrl;
  process.env.REDIS_KEY_PREFIX = `gymos:k6:${Date.now()}:`;
  process.env.REDIS_CACHE_ENABLED = 'true';
  process.env.REDIS_RATE_LIMIT_ENABLED = 'true';
  process.env.REDIS_SOCKET_ADAPTER_ENABLED = 'true';
  process.env.REDIS_AUTH_REVOCATION_CACHE_ENABLED = 'true';
  process.env.QUEUE_REDIS_ENABLED = 'true';
  process.env.QUEUE_REDIS_URL = redisUrl;
  process.env.BACKGROUND_PROCESSING_MODE = 'combined';
  process.env.BACKGROUND_WORKERS_ENABLED = 'true';

  const env = await createTestEnvironment({ name: `k6_${datasetSize}_${suite}` });
  process.env.ADMS_SHARED_SECRET = admsSecret;
  process.env.ADMS_REQUIRE_SECRET = 'true';
  const redisManager = require('../../../backend/src/config/redis');
  const app = require('../../../backend/src/server');
  const { initSocketServer, closeSocketServer } = require('../../../backend/src/services/socketService');
  const queueRegistry = require('../../../backend/src/jobs/queueRegistry');
  const { registerAllProcessors } = require('../../../backend/src/jobs/processors/registerAllProcessors');

  const rClient = redisManager.initRedis();
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Redis ready timeout')), 8000);
    if (rClient.status === 'ready') { clearTimeout(t); resolve(); }
    rClient.once('ready', () => { clearTimeout(t); resolve(); });
    rClient.once('error', (e) => { clearTimeout(t); reject(e); });
  });

  if (typeof registerAllProcessors === 'function') {
    await Promise.resolve(registerAllProcessors()).catch(() => {});
  }

  const manifest = await seedDataset(datasetSize);
  const manifestPath = path.join(RESULTS_DIR, `seed_manifest_${datasetSize}.json`);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  const server = markTestServer(http.createServer(app), env);
  initSocketServer(server, { origin: '*' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const elMonitor = monitorEventLoopDelay({ resolution: 20 });
  elMonitor.enable();
  const timeseries = [];
  let prevCpu = process.cpuUsage();
  let prevHr = process.hrtime.bigint();

  const sampler = setInterval(() => {
    const nowCpu = process.cpuUsage(prevCpu);
    const nowHr = process.hrtime.bigint();
    const elapsedUs = Number(nowHr - prevHr) / 1000;
    prevCpu = process.cpuUsage();
    prevHr = nowHr;
    const cpuPct = elapsedUs > 0 ? Number((((nowCpu.user + nowCpu.system) / elapsedUs) * 100).toFixed(2)) : 0;
    const mem = process.memoryUsage();
    timeseries.push({
      ts: new Date().toISOString(),
      rssMB: +(mem.rss / 1048576).toFixed(2),
      heapUsedMB: +(mem.heapUsed / 1048576).toFixed(2),
      heapTotalMB: +(mem.heapTotal / 1048576).toFixed(2),
      externalMB: +(mem.external / 1048576).toFixed(2),
      arrayBuffersMB: +(mem.arrayBuffers / 1048576).toFixed(2),
      activeHandles: typeof process._getActiveHandles === 'function' ? process._getActiveHandles().length : null,
      mongoReadyState: mongoose.connection.readyState,
      redisStatus: rClient.status,
      cpuPct,
      freeOsMemMB: +(os.freemem() / 1048576).toFixed(2),
      elDelayP95Ms: +(elMonitor.percentile(95) / 1e6).toFixed(2),
      elDelayMaxMs: +(elMonitor.max / 1e6).toFixed(2),
    });
    elMonitor.reset();
  }, 2000);

  const baseEnv = {
    BASE_URL: baseUrl,
    DATASET_SIZE: datasetSize,
    ADMS_SHARED_SECRET: admsSecret,
    MANIFEST_PATH: manifestPath,
  };

  const runs = [];
  if (suite === 'baseline') {
    await resetSetupLoginLimiter(rClient);
    runs.push(await runK6('01-api-baseline.js', baseEnv, `api_baseline_${datasetSize}.json`));
  } else if (suite === 'concurrency') {
    const levels = (args.levels || '1,5,10,25,50,100,200,300').split(',').map(Number);
    for (const vus of levels) {
      await resetSetupLoginLimiter(rClient);
      runs.push({
        vus,
        ...(await runK6('02-mixed-concurrency.js', { ...baseEnv, VUS: String(vus), DURATION: args.duration || '15s' }, `concurrency_vu_${vus}_${datasetSize}.json`)),
      });
    }
  } else if (suite === 'arrival') {
    const rates = (args.rates || '10,25,50,100,200,300,500').split(',').map(Number);
    for (const rps of rates) {
      await resetSetupLoginLimiter(rClient);
      runs.push({
        targetRps: rps,
        ...(await runK6('03-arrival-rate.js', { ...baseEnv, RPS: String(rps), DURATION: args.duration || '15s' }, `arrival_rps_${rps}_${datasetSize}.json`)),
      });
    }
  } else if (suite === 'stress') {
    await resetSetupLoginLimiter(rClient);
    runs.push(await runK6('04-stress-breakpoint.js', baseEnv, `stress_breakpoint_${datasetSize}.json`));
  } else if (suite === 'spike') {
    await resetSetupLoginLimiter(rClient);
    runs.push(await runK6('05-spike-tests.js', baseEnv, `spike_tests_${datasetSize}.json`));
  } else if (suite === 'soak') {
    await resetSetupLoginLimiter(rClient);
    runs.push(await runK6('06-soak-endurance.js', { ...baseEnv, VUS: args.vus || '25', DURATION: args.duration || '5m' }, `soak_${datasetSize}.json`));
  } else if (suite === 'biometric') {
    const Attendance = require('../../../backend/src/models/Attendance');
    const preAttendanceCount = await Attendance.countDocuments();
    const rates = (args.rates || '10,25,50,100,200').split(',').map(Number);
    for (const rps of rates) {
      runs.push({
        targetEventsPerSec: rps,
        ...(await runK6('07-biometric-throughput.js', { ...baseEnv, RPS: String(rps), DURATION: args.duration || '10s' }, `biometric_rps_${rps}_${datasetSize}.json`)),
      });
    }
    const postAttendanceCount = await Attendance.countDocuments();
    runs.push({
      biometricReconciliation: {
        preAttendanceCount,
        postAttendanceCount,
        persistedDelta: postAttendanceCount - preAttendanceCount,
      },
    });
  } else if (suite === 'isolation') {
    await resetSetupLoginLimiter(rClient);
    runs.push(await runK6('08-noisy-neighbor-and-isolation.js', { ...baseEnv, DURATION: args.duration || '20s' }, `isolation_${datasetSize}.json`));
  } else if (suite === 'finance') {
    await resetSetupLoginLimiter(rClient);
    const Invoice = require('../../../backend/src/models/Invoice');
    const Payment = require('../../../backend/src/models/Payment');
    const prePaidAgg = await Payment.aggregate([{ $match: { status: 'PAID' } }, { $group: { _id: null, total: { $sum: '$amount' } } }]);
    runs.push(await runK6('09-financial-concurrency.js', baseEnv, `finance_concurrency_${datasetSize}.json`));
    const postPaidAgg = await Payment.aggregate([{ $match: { status: 'PAID' } }, { $group: { _id: null, total: { $sum: '$amount' } } }]);
    const badInvoices = await Invoice.countDocuments({ $or: [{ balanceAmount: { $lt: 0 } }, { paidAmount: { $lt: 0 } }] });
    const invSumAgg = await Invoice.aggregate([{ $group: { _id: null, paidSum: { $sum: '$paidAmount' } } }]);
    runs.push({
      dbFinancialAudit: {
        negativeBalanceOrPaidCount: badInvoices,
        prePaidTotal: prePaidAgg[0]?.total || 0,
        postPaidTotal: postPaidAgg[0]?.total || 0,
        invoicePaidSum: invSumAgg[0]?.paidSum || 0,
        ledgerBalanced: (postPaidAgg[0]?.total || 0) === (invSumAgg[0]?.paidSum || 0),
      },
    });
  } else if (suite === 'stampede') {
    const distributedCache = require('../../../backend/src/services/distributedCacheService');
    await distributedCache.flushAll?.().catch(() => {});
    await resetSetupLoginLimiter(rClient);
    runs.push({ phase: 'cold_stampede', ...(await runK6('10-cache-stampede.js', { ...baseEnv, VUS: '30' }, `stampede_cold_${datasetSize}.json`)) });
    await resetSetupLoginLimiter(rClient);
    runs.push({ phase: 'warm_stampede', ...(await runK6('10-cache-stampede.js', { ...baseEnv, VUS: '30' }, `stampede_warm_${datasetSize}.json`)) });
  }

  clearInterval(sampler);
  elMonitor.disable();

  // Capture DB stats
  const dbStats = await mongoose.connection.db.stats().catch(() => ({}));
  const tsPath = path.join(RESULTS_DIR, `timeseries_${suite}_${datasetSize}.json`);
  fs.writeFileSync(tsPath, JSON.stringify({ suite, datasetSize, seedDurationMs: manifest.seedDurationMs, dbStats, timeseries, runs }, null, 2));
  console.log(JSON.stringify({ suite, datasetSize, baseUrl, seedDurationMs: manifest.seedDurationMs, runsCount: runs.length, timeseriesSamples: timeseries.length }));

  await closeSocketServer().catch(() => {});
  await new Promise((resolve) => server.close(resolve));
  await queueRegistry.closeAll?.().catch(() => {});
  await redisManager.closeRedis?.().catch(() => {});
  await env.cleanup();
  await redisServer.stop();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
