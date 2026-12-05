const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { performance, monitorEventLoopDelay } = require('perf_hooks');
const { RedisMemoryServer } = require('redis-memory-server');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

function percentile(arr, p) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return Number(s[idx].toFixed(2));
}

async function runConcurrent(total, concurrency, fn) {
  const latencies = [];
  let errors = 0;
  let next = 0;
  const t0 = performance.now();
  const worker = async () => {
    while (true) {
      const idx = next++;
      if (idx >= total) break;
      const start = performance.now();
      try {
        await fn(idx);
      } catch {
        errors += 1;
      } finally {
        latencies.push(performance.now() - start);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker));
  const wallMs = performance.now() - t0;
  return {
    requests: total,
    concurrency,
    errors,
    errorRatePct: Number(((errors / Math.max(1, total)) * 100).toFixed(2)),
    wallMs: Number(wallMs.toFixed(2)),
    rps: Number((total / Math.max(0.001, wallMs / 1000)).toFixed(2)),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
  };
}

async function reqJson(url, method = 'GET', token = null, body = null) {
  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status >= 500) throw new Error(`HTTP ${res.status}`);
  return { status: res.status, data };
}

async function run() {
  const redisServer = new RedisMemoryServer();
  const rHost = await redisServer.getHost();
  const rPort = await redisServer.getPort();
  const redisUrl = `redis://${rHost}:${rPort}`;

  process.env.REDIS_ENABLED = 'true';
  process.env.REDIS_URL = redisUrl;
  process.env.QUEUE_REDIS_ENABLED = 'true';
  process.env.QUEUE_REDIS_URL = redisUrl;
  process.env.BACKGROUND_PROCESSING_MODE = 'bullmq';
  process.env.PROCESS_ROLE = 'api';
  process.env.BULLMQ_PREFIX = `gymos_p6_bench_${Date.now()}`;
  process.env.MOCK_COMMUNICATION_PROVIDERS = 'true';

  const env = await createTestEnvironment({ name: 'phase6_bench' });
  const app = require('../server');
  const redisManager = require('../config/redis');
  const queueRegistry = require('../jobs/queueRegistry');
  const distributedCache = require('../services/distributedCacheService');
  const dashboardCache = require('../utils/dashboardCache');
  const passwordService = require('../services/passwordService');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const Membership = require('../models/Membership');
  const Payment = require('../models/Payment');
  const BiometricDevice = require('../models/BiometricDevice');

  const cacheClient = redisManager.initRedis();
  if (cacheClient.status !== 'ready') {
    await new Promise((r) => cacheClient.once('ready', r));
  }

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // Spawn dedicated BullMQ Worker process (separate OS process from API)
  const workerProc = spawn('node', ['src/worker.js'], {
    cwd: path.resolve(__dirname, '../..'),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      MONGO_URI: process.env.MONGO_URI,
      REDIS_URL: redisUrl,
      QUEUE_REDIS_URL: redisUrl,
      QUEUE_REDIS_ENABLED: 'true',
      BACKGROUND_PROCESSING_MODE: 'bullmq',
      BULLMQ_PREFIX: process.env.BULLMQ_PREFIX,
      MOCK_COMMUNICATION_PROVIDERS: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let workerOut = '';
  workerProc.stdout.on('data', (d) => (workerOut += d.toString()));
  const workerDeadline = Date.now() + 15000;
  while (!workerOut.includes('[WORKER] Role=worker') && Date.now() < workerDeadline) {
    await new Promise((r) => setTimeout(r, 150));
  }

  try {
    // Seed 10 tenants, 500 clients (50 per tenant), memberships, payments, and 1 biometric device
    const tenants = [];
    const branches = [];
    let primaryAdminToken = null;
    let secondaryAdminToken = null;

    for (let tIdx = 0; tIdx < 10; tIdx++) {
      const tenant = await Tenant.create({
        name: `Bench Gym ${tIdx + 1}`,
        slug: `bench-gym-${tIdx + 1}`,
        status: 'ACTIVE',
        subscriptionRef: { status: 'LEGACY_APPROVED' },
      });
      const branch = await Branch.create({
        tenantId: tenant._id,
        name: `Branch ${tIdx + 1}`,
        city: 'Chennai',
        isActive: true,
      });
      tenants.push(tenant);
      branches.push(branch);

      await User.create({
        name: `Admin ${tIdx + 1}`,
        email: `admin${tIdx + 1}@bench.local`,
        phone: `98000000${String(tIdx).padStart(2, '0')}`,
        password: 'Password123!',
        role: 'ADMIN',
        tenantId: tenant._id,
        branchId: branch._id,
        status: 'ACTIVE',
      });

      const clients = [];
      for (let cIdx = 0; cIdx < 50; cIdx++) {
        clients.push({
          tenantId: tenant._id,
          branchId: branch._id,
          clientId: `BG-${tIdx}-${cIdx}`,
          fullName: `Member ${tIdx}-${cIdx}`,
          phone: `97${String(tIdx).padStart(2, '0')}${String(cIdx).padStart(6, '0')}`,
          status: 'ACTIVE',
        });
      }
      const insertedClients = await ClientProfile.insertMany(clients);
      await Membership.insertMany(
        insertedClients.slice(0, 20).map((cp, i) => ({
          tenantId: tenant._id,
          clientProfileId: cp._id,
          branchId: branch._id,
          planName: 'Monthly',
          price: 1500,
          startDate: new Date(Date.now() - 10 * 86400000),
          expiryDate: new Date(Date.now() + (i % 2 === 0 ? 20 : -2) * 86400000),
          status: 'ACTIVE',
        }))
      );
      await Payment.insertMany(
        insertedClients.slice(0, 10).map((cp, i) => ({
          tenantId: tenant._id,
          clientProfileId: cp._id,
          branchId: branch._id,
          amount: 1500,
          paymentMethod: 'UPI',
          transactionId: `TXN-BENCH-${tIdx}-${i}`,
          description: 'Monthly membership payment',
          status: 'PAID',
          date: new Date(),
        }))
      );
    }

    const login1 = await reqJson(`${baseUrl}/api/auth/login`, 'POST', null, {
      email: 'admin1@bench.local',
      password: 'Password123!',
    });
    primaryAdminToken = login1.data.token;

    const login2 = await reqJson(`${baseUrl}/api/auth/login`, 'POST', null, {
      email: 'admin2@bench.local',
      password: 'Password123!',
    });
    secondaryAdminToken = login2.data.token;

    await BiometricDevice.create({
      tenantId: tenants[0]._id,
      branchId: branches[0]._id,
      deviceId: 501,
      deviceName: 'Bench Gate',
      serialNumber: 'BENCH-SN-501',
      deviceKey: 'BENCH-KEY-501',
      status: 'ONLINE',
    });

    // 1. Login burst c=5
    const hLogin = monitorEventLoopDelay({ resolution: 10 });
    hLogin.enable();
    const loginBurstC5 = await runConcurrent(15, 5, () =>
      reqJson(`${baseUrl}/api/auth/login`, 'POST', null, {
        email: 'admin1@bench.local',
        password: 'Password123!',
      })
    );
    hLogin.disable();
    loginBurstC5.eventLoopP95Ms = Number((hLogin.percentile(95) / 1e6).toFixed(2));

    // 2. Client list c=10 & c=25
    const clientsC10 = await runConcurrent(30, 10, () =>
      reqJson(`${baseUrl}/api/admin/clients?limit=25`, 'GET', primaryAdminToken)
    );
    const clientsC25 = await runConcurrent(50, 25, () =>
      reqJson(`${baseUrl}/api/admin/clients?limit=25`, 'GET', primaryAdminToken)
    );

    // 3. Warm & Cold Dashboard (5 cold runs)
    const coldDashboardRunsMs = [];
    for (let i = 0; i < 5; i++) {
      dashboardCache.clearAllDashboardCache();
      await new Promise((r) => setTimeout(r, 20));
      const t0 = performance.now();
      await reqJson(`${baseUrl}/api/admin/dashboard`, 'GET', primaryAdminToken);
      coldDashboardRunsMs.push(Number((performance.now() - t0).toFixed(2)));
    }
    const dashboardWarmC10 = await runConcurrent(30, 10, () =>
      reqJson(`${baseUrl}/api/admin/dashboard`, 'GET', primaryAdminToken)
    );

    // 4. Biometric ADMS ingestion during background workload
    const biometricDuringBackground = await runConcurrent(10, 5, (idx) =>
      fetch(`${baseUrl}/iclock/cdata?SN=BENCH-SN-501&table=ATTLOG`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: `1001\t2026-12-05 19:${String(10 + idx).padStart(2, '0')}:00\t0\t1\t\t0\t0`,
      })
    );

    // 5. BullMQ 1,000-job notification backlog drain + concurrent API latency
    const notifQueue = queueRegistry.getQueue(queueRegistry.QUEUE_NAMES.NOTIFICATIONS);
    const submitStart = performance.now();
    await notifQueue.addBulk(
      Array.from({ length: 1000 }, (_, i) => ({
        name: 'BENCH_NOTIF',
        data: {
          schemaVersion: 1,
          tenantId: String(tenants[i % 10]._id),
          operation: 'BENCH_NOTIF',
          seq: i,
        },
      }))
    );
    const submitMs = Number((performance.now() - submitStart).toFixed(2));

    const hDrain = monitorEventLoopDelay({ resolution: 10 });
    hDrain.enable();
    const apiDuringBacklog = await runConcurrent(30, 10, () =>
      reqJson(`${baseUrl}/api/admin/clients?limit=25`, 'GET', primaryAdminToken)
    );
    hDrain.disable();
    apiDuringBacklog.eventLoopP95Ms = Number((hDrain.percentile(95) / 1e6).toFixed(2));

    const drainDeadline = Date.now() + 45000;
    while (Date.now() < drainDeadline) {
      const counts = await notifQueue.getJobCounts('waiting', 'active', 'delayed');
      if (counts.waiting === 0 && counts.active === 0 && counts.delayed === 0) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    const totalDrainMs = Number((performance.now() - submitStart).toFixed(2));

    // 6. Noisy-neighbour tenant fairness
    const [noisyTenant, normalTenant] = await Promise.all([
      runConcurrent(20, 10, () => reqJson(`${baseUrl}/api/admin/reports`, 'GET', secondaryAdminToken)),
      runConcurrent(20, 5, () => reqJson(`${baseUrl}/api/admin/clients?limit=25`, 'GET', primaryAdminToken)),
    ]);

    // 7. 30-second sustained endurance run (local time-bounded soak)
    const endStartMem = process.memoryUsage();
    const endStart = performance.now();
    let endRequests = 0;
    let endErrors = 0;
    const hEnd = monitorEventLoopDelay({ resolution: 10 });
    hEnd.enable();
    while (performance.now() - endStart < 30000) {
      const batch = await runConcurrent(10, 5, () =>
        reqJson(`${baseUrl}/api/admin/clients?limit=25`, 'GET', primaryAdminToken)
      );
      endRequests += batch.requests;
      endErrors += batch.errors;
    }
    hEnd.disable();
    const endEndMem = process.memoryUsage();

    const raw = {
      meta: {
        runId: `p6-bench-${Date.now()}`,
        generatedAt: new Date().toISOString(),
        nodeVersion: process.version,
        bullmqVersion: require('../../node_modules/bullmq/package.json').version,
        cpus: os.cpus().length,
        cpuModel: os.cpus()[0]?.model || 'unknown',
        totalMemoryMb: Math.round(os.totalmem() / 1024 / 1024),
        dataset: { tenants: 10, clients: 500, memberships: 200, payments: 100 },
      },
      api: {
        loginBurstC5,
        clientsC10,
        clientsC25,
        dashboardWarmC10,
        coldDashboardRunsMs,
        coldDashboardP50Ms: percentile(coldDashboardRunsMs, 50),
        coldDashboardP95Ms: percentile(coldDashboardRunsMs, 95),
        biometricDuringBackground,
      },
      bullmqBacklog1000: {
        jobs: 1000,
        submitMs,
        submitJobsPerSec: Number((1000 / Math.max(0.001, submitMs / 1000)).toFixed(2)),
        totalDrainMs,
        drainJobsPerSec: Number((1000 / Math.max(0.001, totalDrainMs / 1000)).toFixed(2)),
        apiDuringBacklog,
      },
      tenantFairness: { noisyTenant, normalTenant },
      endurance30s: {
        durationSec: 30,
        note: '30-second local endurance run executed; full 30-minute soak deferred to staging due to local session bounds.',
        totalRequests: endRequests,
        errors: endErrors,
        eventLoopP95Ms: Number((hEnd.percentile(95) / 1e6).toFixed(2)),
        rssStartMb: Number((endStartMem.rss / 1024 / 1024).toFixed(1)),
        rssEndMb: Number((endEndMem.rss / 1024 / 1024).toFixed(1)),
        heapStartMb: Number((endStartMem.heapUsed / 1024 / 1024).toFixed(1)),
        heapEndMb: Number((endEndMem.heapUsed / 1024 / 1024).toFixed(1)),
      },
    };

    const evDir = path.resolve(__dirname, '../../../docs/performance-optimization/phase-06/evidence');
    fs.mkdirSync(evDir, { recursive: true });
    fs.writeFileSync(path.join(evDir, 'raw_phase6_benchmark.json'), JSON.stringify(raw, null, 2));
    console.log('PHASE 6 BENCHMARK COMPLETE:', JSON.stringify({
      loginP95: raw.api.loginBurstC5.p95Ms,
      clientsC10P95: raw.api.clientsC10.p95Ms,
      clientsC25P95: raw.api.clientsC25.p95Ms,
      warmDashP95: raw.api.dashboardWarmC10.p95Ms,
      coldDashP95: raw.api.coldDashboardP95Ms,
      backlog1000DrainMs: raw.bullmqBacklog1000.totalDrainMs,
      enduranceReqs: raw.endurance30s.totalRequests,
    }));
  } finally {
    if (process.platform === 'win32') workerProc.kill('SIGKILL');
    else workerProc.kill('SIGTERM');
    await new Promise((r) => workerProc.once('exit', r)).catch(() => {});
    await queueRegistry.shutdownQueuesAndWorkers();
    await passwordService.shutdown();
    await redisManager.closeAll();
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
    await redisServer.stop().catch(() => {});
  }
}

run().catch((err) => {
  console.error('PHASE 6 BENCHMARK FAIL:', err);
  process.exit(1);
});
