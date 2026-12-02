const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const { performance, monitorEventLoopDelay } = require('perf_hooks');

// Ensure backend/node_modules is resolvable when run from repo root
const backendNodeModules = path.resolve(__dirname, '../backend/node_modules');
if (!module.paths.includes(backendNodeModules)) {
  module.paths.unshift(backendNodeModules);
}

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'load-test-secret-key-123456';

const app = require('../backend/src/server');
const Tenant = require('../backend/src/models/Tenant');
const ClientProfile = require('../backend/src/models/ClientProfile');
const Membership = require('../backend/src/models/Membership');
const Attendance = require('../backend/src/models/Attendance');
const Payment = require('../backend/src/models/Payment');
const Invoice = require('../backend/src/models/Invoice');
const dashboardCache = require('../backend/src/utils/dashboardCache');
const config = require('./config');
const { seedTenantsAndUsers } = require('./seed-data');

const agent = new http.Agent({ keepAlive: true, maxSockets: 1024 });

function sendRequest(port, { method = 'GET', reqPath, body = null, headers = {}, rawBody = null }) {
  return new Promise((resolve) => {
    const start = performance.now();
    const payload = rawBody !== null ? rawBody : body !== null ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload !== null) {
      if (!reqHeaders['Content-Type']) {
        reqHeaders['Content-Type'] = rawBody !== null ? 'text/plain' : 'application/json';
      }
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      { hostname: '127.0.0.1', port, path: reqPath, method, headers: reqHeaders, agent },
      (res) => {
        let bytes = 0;
        res.on('data', (chunk) => {
          bytes += chunk.length;
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            ms: performance.now() - start,
            bytes,
            ok: res.statusCode >= 200 && res.statusCode < 400,
          });
        });
      }
    );

    req.on('error', () => {
      resolve({ status: 0, ms: performance.now() - start, bytes: 0, ok: false });
    });

    if (payload !== null) req.write(payload);
    req.end();
  });
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function summarizeResults(results, elapsedMs) {
  const latencies = results.map((r) => r.ms).sort((a, b) => a - b);
  const total = results.length;
  const errors = results.filter((r) => !r.ok).length;
  const rateLimited429 = results.filter((r) => r.status === 429).length;
  const avgMs = total ? Number((latencies.reduce((s, v) => s + v, 0) / total).toFixed(2)) : 0;
  const avgBytes = total ? Math.round(results.reduce((s, r) => s + r.bytes, 0) / total) : 0;
  const rps = elapsedMs > 0 ? Number(((total / elapsedMs) * 1000).toFixed(2)) : 0;
  const p95 = percentile(latencies, 95);
  const p99 = percentile(latencies, 99);

  let rating = 'GOOD';
  if (p95 > config.thresholds.criticalP95Ms || p99 > config.thresholds.criticalP95Ms) {
    rating = 'CRITICAL';
  } else if (p95 > config.thresholds.warningP95Ms) {
    rating = 'CRITICAL';
  } else if (p95 > config.thresholds.goodP95Ms) {
    rating = 'WARNING';
  }

  return {
    total,
    rps,
    avgMs,
    p50Ms: percentile(latencies, 50),
    p90Ms: percentile(latencies, 90),
    p95Ms: p95,
    p99Ms: p99,
    errorPct: total ? Number(((errors / total) * 100).toFixed(2)) : 0,
    rateLimited429,
    avgBytes,
    rating,
  };
}

async function runConcurrentRequests({ concurrency, totalRequests = null, durationMs = null, makeReq }) {
  const h = monitorEventLoopDelay({ resolution: 20 });
  h.enable();
  const cpuStart = process.cpuUsage();
  const wallStart = performance.now();
  const results = [];
  let issued = 0;

  const worker = async () => {
    while (true) {
      if (totalRequests !== null) {
        const idx = issued++;
        if (idx >= totalRequests) break;
        results.push(await makeReq(idx));
      } else {
        if (performance.now() - wallStart >= durationMs) break;
        const idx = issued++;
        results.push(await makeReq(idx));
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsedMs = performance.now() - wallStart;
  const cpuDiff = process.cpuUsage(cpuStart);
  h.disable();

  const mem = process.memoryUsage();
  const cpuPct = elapsedMs > 0 ? Number((((cpuDiff.user + cpuDiff.system) / 1000 / elapsedMs) * 100).toFixed(1)) : 0;

  return {
    ...summarizeResults(results, elapsedMs),
    elapsedMs: Math.round(elapsedMs),
    eventLoopP95Ms: Number((h.percentile(95) / 1e6).toFixed(2)),
    rssMB: Number((mem.rss / 1024 / 1024).toFixed(1)),
    heapUsedMB: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
    cpuPct,
  };
}

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { maxPoolSize: 20, minPoolSize: 2 });
  const server = app.listen(0);
  const port = server.address().port;

  const report = {
    generatedAt: new Date().toISOString(),
    environment: {
      nodeVersion: process.version,
      platform: os.platform(),
      arch: os.arch(),
      cpuModel: os.cpus()[0]?.model || 'unknown',
      cpuCores: os.cpus().length,
      totalRamGB: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
    },
    apiBenchmarks: [],
    concurrencyRamp: [],
    spikeTest: [],
    biometricTests: [],
    peakGymRush: null,
    multiTenantScaling: [],
    explainPlans: [],
    soakTest: [],
  };

  try {
    console.log('Seeding baseline 10 tenants x 100 members (1,000 members, 2,000 attendances)...');
    const { tenantContexts } = await seedTenantsAndUsers({
      tenantCount: 10,
      membersPerTenant: 100,
      attendancePerTenant: 200,
    });
    const t0 = tenantContexts[0];
    const authHeader = { Authorization: `Bearer ${t0.token}` };

    console.log('1. Running API Endpoint Benchmarks...');
    const endpointSpecs = [
      {
        name: 'POST /api/auth/login',
        method: 'POST',
        make: (i) => ({
          method: 'POST',
          reqPath: '/api/auth/login',
          headers: { 'x-forwarded-for': `10.1.${Math.floor(i / 250)}.${(i % 250) + 1}` },
          body: { email: t0.admin.email, password: 'Password123!' },
        }),
        count: 60,
        concurrency: 10,
      },
      {
        name: 'GET /api/admin/dashboard (uncached)',
        method: 'GET',
        make: () => {
          dashboardCache.clearAllDashboardCache();
          return { reqPath: '/api/admin/dashboard', headers: authHeader };
        },
        count: 60,
        concurrency: 5,
      },
      {
        name: 'GET /api/admin/dashboard (cached)',
        method: 'GET',
        make: () => ({ reqPath: '/api/admin/dashboard', headers: authHeader }),
        count: 200,
        concurrency: 20,
      },
      {
        name: 'GET /api/admin/clients (paginated)',
        method: 'GET',
        make: () => ({ reqPath: '/api/admin/clients?page=1&limit=15', headers: authHeader }),
        count: 150,
        concurrency: 15,
      },
      {
        name: 'GET /api/admin/clients?search=Member',
        method: 'GET',
        make: () => ({ reqPath: '/api/admin/clients?search=Member&page=1&limit=15', headers: authHeader }),
        count: 150,
        concurrency: 15,
      },
      {
        name: 'GET /api/admin/membership-plans',
        method: 'GET',
        make: () => ({ reqPath: '/api/admin/membership-plans', headers: authHeader }),
        count: 150,
        concurrency: 15,
      },
      {
        name: 'GET /api/admin/attendance',
        method: 'GET',
        make: () => ({ reqPath: '/api/admin/attendance?page=1&limit=20', headers: authHeader }),
        count: 150,
        concurrency: 15,
      },
      {
        name: 'GET /api/admin/finance/summary',
        method: 'GET',
        make: () => ({ reqPath: '/api/admin/finance/summary', headers: authHeader }),
        count: 120,
        concurrency: 15,
      },
      {
        name: 'GET /api/admin/finance/invoices',
        method: 'GET',
        make: () => ({ reqPath: '/api/admin/finance/invoices?page=1&limit=20', headers: authHeader }),
        count: 120,
        concurrency: 15,
      },
      {
        name: 'GET /api/reports/summary',
        method: 'GET',
        make: () => ({ reqPath: '/api/reports/summary', headers: authHeader }),
        count: 120,
        concurrency: 15,
      },
      {
        name: 'GET /api/reports/revenue',
        method: 'GET',
        make: () => ({ reqPath: '/api/reports/revenue', headers: authHeader }),
        count: 100,
        concurrency: 10,
      },
      {
        name: 'GET /api/reports/branches',
        method: 'GET',
        make: () => ({ reqPath: '/api/reports/branches', headers: authHeader }),
        count: 100,
        concurrency: 10,
      },
      {
        name: 'GET /api/biometric/devices',
        method: 'GET',
        make: () => ({ reqPath: '/api/biometric/devices', headers: authHeader }),
        count: 150,
        concurrency: 15,
      },
      {
        name: 'GET /iclock/getrequest (ADMS heartbeat)',
        method: 'GET',
        make: (i) => ({
          reqPath: `/iclock/getrequest?SN=${t0.device.serialNumber}`,
          headers: {
            'x-adms-secret': t0.bridgeKey,
            'x-forwarded-for': `10.2.${Math.floor(i / 250)}.${(i % 250) + 1}`,
          },
        }),
        count: 200,
        concurrency: 20,
      },
      {
        name: 'POST /iclock/cdata (ADMS punch)',
        method: 'POST',
        make: (i) => {
          const pin = 100 + (i % 20);
          const sec = String(i % 60).padStart(2, '0');
          const min = String(Math.floor(i / 60) % 60).padStart(2, '0');
          return {
            method: 'POST',
            reqPath: `/iclock/cdata?SN=${t0.device.serialNumber}&table=ATTLOG`,
            headers: {
              'x-adms-secret': t0.bridgeKey,
              'x-forwarded-for': `10.3.${Math.floor(i / 250)}.${(i % 250) + 1}`,
            },
            rawBody: `${pin}\t2026-12-02 18:${min}:${sec}\t0\t1`,
          };
        },
        count: 150,
        concurrency: 15,
      },
      {
        name: 'GET /api/branches?tenantSlug=load-gym-1',
        method: 'GET',
        make: () => ({ reqPath: '/api/branches?tenantSlug=load-gym-1' }),
        count: 150,
        concurrency: 15,
      },
    ];

    for (const spec of endpointSpecs) {
      const stats = await runConcurrentRequests({
        concurrency: spec.concurrency,
        totalRequests: spec.count,
        makeReq: (i) => sendRequest(port, spec.make(i)),
      });
      report.apiBenchmarks.push({ endpoint: spec.name, method: spec.method, ...stats });
      console.log(`   ${spec.name}: p50=${stats.p50Ms}ms p95=${stats.p95Ms}ms p99=${stats.p99Ms}ms rps=${stats.rps} [${stats.rating}]`);
    }

    console.log('2. Running Concurrency Ramp (1 -> 500 concurrent users)...');
    for (const concurrency of config.concurrencySteps) {
      const stats = await runConcurrentRequests({
        concurrency,
        durationMs: 3500,
        makeReq: (i) => {
          const ctx = tenantContexts[i % tenantContexts.length];
          const headers = { Authorization: `Bearer ${ctx.token}` };
          const paths = [
            '/api/admin/dashboard',
            '/api/admin/clients?page=1&limit=15',
            '/api/admin/attendance?page=1&limit=20',
            '/api/reports/summary',
            '/api/admin/finance/summary',
          ];
          return sendRequest(port, { reqPath: paths[i % paths.length], headers });
        },
      });
      report.concurrencyRamp.push({ concurrency, ...stats });
      console.log(`   c=${concurrency}: rps=${stats.rps} p50=${stats.p50Ms}ms p95=${stats.p95Ms}ms p99=${stats.p99Ms}ms err=${stats.errorPct}% loopP95=${stats.eventLoopP95Ms}ms rss=${stats.rssMB}MB`);
    }

    console.log('3. Running Spike Test (20 -> 200 -> 500 -> 20)...');
    for (const phase of config.spikePhases) {
      const stats = await runConcurrentRequests({
        concurrency: phase.concurrency,
        durationMs: phase.durationMs,
        makeReq: (i) => {
          const ctx = tenantContexts[i % tenantContexts.length];
          return sendRequest(port, {
            reqPath: i % 2 === 0 ? '/api/admin/dashboard' : '/api/admin/clients?page=1&limit=15',
            headers: { Authorization: `Bearer ${ctx.token}` },
          });
        },
      });
      report.spikeTest.push({ phase: phase.name, concurrency: phase.concurrency, ...stats });
      console.log(`   ${phase.name} (c=${phase.concurrency}): rps=${stats.rps} p95=${stats.p95Ms}ms err=${stats.errorPct}%`);
    }

    console.log('4. Running Biometric Burst & Single-IP Rate-Limit Tests...');
    for (const burst of config.biometricBursts) {
      const stats = await runConcurrentRequests({
        concurrency: burst.concurrency,
        totalRequests: burst.count,
        makeReq: (i) => {
          const ctx = tenantContexts[i % tenantContexts.length];
          const pin = 100 + (i % 20);
          const sec = String(i % 60).padStart(2, '0');
          const min = String((10 + Math.floor(i / 60)) % 60).padStart(2, '0');
          return sendRequest(port, {
            method: 'POST',
            reqPath: `/iclock/cdata?SN=${ctx.device.serialNumber}&table=ATTLOG`,
            headers: {
              'x-adms-secret': ctx.bridgeKey,
              'x-forwarded-for': `10.9.${i % 10}.${(i % 200) + 1}`,
            },
            rawBody: `${pin}\t2026-12-02 19:${min}:${sec}\t0\t1`,
          });
        },
      });
      report.biometricTests.push({ name: burst.name, ...stats });
      console.log(`   ${burst.name}: rps=${stats.rps} p95=${stats.p95Ms}ms err=${stats.errorPct}%`);
    }

    // Single-IP rate-limit verification (350 requests from 1 IP -> expects 429s after 300)
    const singleIpStats = await runConcurrentRequests({
      concurrency: 20,
      totalRequests: 350,
      makeReq: () =>
        sendRequest(port, {
          reqPath: `/iclock/getrequest?SN=${t0.device.serialNumber}`,
          headers: { 'x-adms-secret': t0.bridgeKey, 'x-forwarded-for': '192.168.1.50' },
        }),
    });
    report.biometricTests.push({ name: 'single_ip_rate_limit_350', ...singleIpStats });
    console.log(`   single_ip_rate_limit_350: 429_count=${singleIpStats.rateLimited429} err=${singleIpStats.errorPct}%`);

    console.log('5. Running Peak "6 PM Gym Rush" Mixed Scenario (c=50 for 6s)...');
    report.peakGymRush = await runConcurrentRequests({
      concurrency: 50,
      durationMs: 6000,
      makeReq: (i) => {
        const ctx = tenantContexts[i % tenantContexts.length];
        if (i % 4 === 0) {
          const pin = 100 + (i % 20);
          const sec = String(i % 60).padStart(2, '0');
          const min = String((20 + Math.floor(i / 60)) % 60).padStart(2, '0');
          return sendRequest(port, {
            method: 'POST',
            reqPath: `/iclock/cdata?SN=${ctx.device.serialNumber}&table=ATTLOG`,
            headers: { 'x-adms-secret': ctx.bridgeKey, 'x-forwarded-for': `10.11.0.${(i % 10) + 1}` },
            rawBody: `${pin}\t2026-12-02 18:${min}:${sec}\t0\t1`,
          });
        }
        const paths = ['/api/admin/dashboard', '/api/admin/clients?search=Member', '/api/admin/attendance?page=1&limit=20'];
        return sendRequest(port, {
          reqPath: paths[i % paths.length],
          headers: { Authorization: `Bearer ${ctx.token}` },
        });
      },
    });
    console.log(`   6 PM Rush: rps=${report.peakGymRush.rps} p95=${report.peakGymRush.p95Ms}ms p99=${report.peakGymRush.p99Ms}ms err=${report.peakGymRush.errorPct}%`);

    console.log('6. Running Multi-Tenant Scaling (up to 500 tenants) & MongoDB Explain Plans...');
    // Expand from 10 tenants to 50, 100, 250, 500 tenants and measure query + API latency
    const existingCounts = [10];
    for (const targetCount of [50, 100, 250, 500]) {
      const toAdd = targetCount - existingCounts[existingCounts.length - 1];
      const extraTenants = [];
      for (let i = 0; i < toAdd; i += 1) {
        const idx = existingCounts[existingCounts.length - 1] + i + 1;
        extraTenants.push({
          name: `Scale Gym ${idx}`,
          slug: `scale-gym-${idx}`,
          status: idx % 10 === 0 ? 'INACTIVE' : 'ACTIVE',
        });
      }
      await Tenant.insertMany(extraTenants);
      existingCounts.push(targetCount);

      const scaleStats = await runConcurrentRequests({
        concurrency: 25,
        totalRequests: 150,
        makeReq: (i) => {
          const ctx = tenantContexts[i % tenantContexts.length];
          return sendRequest(port, {
            reqPath: i % 2 === 0 ? '/api/admin/clients?page=1&limit=15' : '/api/reports/summary',
            headers: { Authorization: `Bearer ${ctx.token}` },
          });
        },
      });
      report.multiTenantScaling.push({ tenantCount: targetCount, ...scaleStats });
      console.log(`   tenants=${targetCount}: rps=${scaleStats.rps} p50=${scaleStats.p50Ms}ms p95=${scaleStats.p95Ms}ms`);
    }

    // MongoDB Explain Plans on key queries
    const tId = t0.tenant._id;
    const bId = t0.branch._id;
    const explainQueries = [
      {
        name: 'ClientProfile list by tenantId + createdAt',
        run: () => ClientProfile.find({ tenantId: tId }).sort({ createdAt: -1 }).limit(15).explain('executionStats'),
      },
      {
        name: 'ClientProfile regex search by name',
        run: () => ClientProfile.find({ tenantId: tId, name: { $regex: 'Member', $options: 'i' } }).limit(15).explain('executionStats'),
      },
      {
        name: 'Attendance by tenantId + branchId + date',
        run: () => Attendance.find({ tenantId: tId, branchId: bId }).sort({ date: -1 }).limit(20).explain('executionStats'),
      },
      {
        name: 'Membership active expiry check',
        run: () => Membership.find({ tenantId: tId, status: 'ACTIVE', expiryDate: { $gte: new Date() } }).explain('executionStats'),
      },
      {
        name: 'Payment by tenantId + date',
        run: () => Payment.find({ tenantId: tId, status: 'PAID' }).sort({ date: -1 }).limit(20).explain('executionStats'),
      },
      {
        name: 'Invoice outstanding by tenantId',
        run: () => Invoice.find({ tenantId: tId, status: { $in: ['PENDING', 'PARTIALLY_PAID'] }, balanceAmount: { $gt: 0 } }).explain('executionStats'),
      },
    ];

    for (const q of explainQueries) {
      const exp = await q.run();
      const stats = exp.executionStats || {};
      const planStage = exp.queryPlanner?.winningPlan?.inputStage?.stage || exp.queryPlanner?.winningPlan?.stage || 'UNKNOWN';
      report.explainPlans.push({
        query: q.name,
        winningStage: planStage,
        executionTimeMillis: stats.executionTimeMillis ?? null,
        totalDocsExamined: stats.totalDocsExamined ?? null,
        totalKeysExamined: stats.totalKeysExamined ?? null,
        nReturned: stats.nReturned ?? null,
      });
    }

    console.log(`7. Running Mini Soak Test (${config.soakDurationMs}ms)...`);
    const soakStart = performance.now();
    while (performance.now() - soakStart < config.soakDurationMs) {
      const slice = await runConcurrentRequests({
        concurrency: 20,
        durationMs: 5000,
        makeReq: (i) => {
          const ctx = tenantContexts[i % tenantContexts.length];
          return sendRequest(port, {
            reqPath: i % 3 === 0 ? '/api/admin/dashboard' : '/api/admin/clients?page=1&limit=15',
            headers: { Authorization: `Bearer ${ctx.token}` },
          });
        },
      });
      report.soakTest.push({
        elapsedSec: Math.round((performance.now() - soakStart) / 1000),
        rps: slice.rps,
        p95Ms: slice.p95Ms,
        rssMB: slice.rssMB,
        heapUsedMB: slice.heapUsedMB,
        eventLoopP95Ms: slice.eventLoopP95Ms,
      });
    }

    fs.mkdirSync(path.join(__dirname, 'results'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, 'results/latest-benchmark.json'), JSON.stringify(report, null, 2));
    console.log('Benchmark complete! Saved to load-tests/results/latest-benchmark.json');
  } finally {
    agent.destroy();
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
})();
