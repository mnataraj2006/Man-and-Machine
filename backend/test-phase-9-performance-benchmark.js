const assert = require('assert');
const http = require('http');
const os = require('os');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const SaasPlan = require('./src/models/SaasPlan');
const SaasSubscription = require('./src/models/SaasSubscription');
const ClientProfile = require('./src/models/ClientProfile');
const generateToken = require('./src/utils/generateToken');
const dashboardCache = require('./src/utils/dashboardCache');

const httpGet = (baseUrl, path, token = null) =>
  new Promise((resolve) => {
    const start = process.hrtime.bigint();
    const req = http.get(
      `${baseUrl}${path}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
      (res) => {
        res.on('data', () => {});
        res.on('end', () => {
          const ms = Number(process.hrtime.bigint() - start) / 1e6;
          resolve({ status: res.statusCode, ms });
        });
      }
    );
    req.on('error', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      resolve({ status: 500, ms });
    });
  });

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] || 0;

async function runConcurrencyLevel(baseUrl, path, token, concurrency, totalRequests) {
  const latencies = [];
  let errors = 0;
  let idx = 0;
  const startAll = process.hrtime.bigint();

  const worker = async () => {
    while (idx < totalRequests) {
      idx += 1;
      const r = await httpGet(baseUrl, path, token);
      latencies.push(r.ms);
      if (r.status >= 400) errors += 1;
    }
  };

  await Promise.all(Array.from({ length: concurrency }, worker));
  const elapsedSec = Number(process.hrtime.bigint() - startAll) / 1e9;
  latencies.sort((a, b) => a - b);
  return {
    concurrency,
    totalRequests,
    rps: Number((totalRequests / elapsedSec).toFixed(2)),
    errorRatePct: Number(((errors / totalRequests) * 100).toFixed(2)),
    p50Ms: Number(percentile(latencies, 0.5).toFixed(2)),
    p95Ms: Number(percentile(latencies, 0.95).toFixed(2)),
    p99Ms: Number(percentile(latencies, 0.99).toFixed(2)),
  };
}

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const plan = await SaasPlan.create({
      name: 'Enterprise Bench',
      code: 'ENT_BENCH',
      pricing: { monthly: 2999, quarterly: 7999, annual: 29990 },
      enabledFeatures: ['MULTI_BRANCH', 'FINANCIAL_ANALYTICS', 'ADVANCED_REPORTS', 'BIOMETRIC_INTEGRATION'],
    });
    const tenant = await Tenant.create({ name: 'Bench Gym', slug: 'bench-gym', status: 'ACTIVE' });
    await SaasSubscription.create({
      subscriptionNumber: 'SUB-BENCH-1',
      tenantId: tenant._id,
      planId: plan._id,
      status: 'ACTIVE',
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main', city: 'Chennai', code: 'BM1' });
    const admin = await User.create({
      name: 'Bench Admin',
      email: 'bench@gym.test',
      phone: '9000000099',
      password: 'Password123!',
      role: 'ADMIN',
      tenantId: tenant._id,
      status: 'ACTIVE',
    });
    const token = generateToken(admin._id, 0, tenant._id);

    // Seed 25 clients
    await ClientProfile.insertMany(
      Array.from({ length: 25 }, (_, i) => ({
        tenantId: tenant._id,
        branchId: branch._id,
        clientId: `MM${String(i + 1).padStart(6, '0')}`,
        name: `Member ${i + 1}`,
        phone: `90000100${String(i).padStart(2, '0')}`,
        status: 'ACTIVE',
      }))
    );

    // 1. Stampede-protected cache verification
    let fetchCount = 0;
    const stampedeResults = await Promise.all(
      Array.from({ length: 10 }, () =>
        dashboardCache.getOrSetCached(`bench:${tenant._id}:summary`, 5000, async () => {
          fetchCount += 1;
          await new Promise((r) => setTimeout(r, 20));
          return { total: 25 };
        })
      )
    );
    assert.strictEqual(fetchCount, 1, 'Stampede coalescing must execute fetcher only once');
    assert.strictEqual(stampedeResults[0].total, 25);

    // 2. Progressive concurrency levels on /api/admin/clients
    const levels = [];
    for (const c of [1, 5, 10, 25, 50]) {
      levels.push(await runConcurrencyLevel(baseUrl, '/api/admin/clients?limit=20', token, c, c * 4));
    }

    const mem = process.memoryUsage();
    const report = {
      environment: {
        nodeVersion: process.version,
        platform: process.platform,
        cpuModel: os.cpus()[0]?.model || 'unknown',
        cpuCores: os.cpus().length,
        totalRamGB: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
        topology: 'MongoMemoryServer (isolated)',
      },
      cacheStats: dashboardCache.getCacheStats(),
      memoryMB: {
        rss: Number((mem.rss / 1024 ** 2).toFixed(2)),
        heapUsed: Number((mem.heapUsed / 1024 ** 2).toFixed(2)),
      },
      progressiveConcurrency: levels,
    };

    console.log(JSON.stringify(report, null, 2));
    assert.ok(levels.every((l) => l.errorRatePct === 0));
    console.log('\nALL PHASE 9 BENCHMARK & STAMPEDE TESTS PASSED!');
  } finally {
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
})();
