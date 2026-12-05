const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { RedisMemoryServer } = require('redis-memory-server');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function main() {
  const redisServer = new RedisMemoryServer();
  process.env.REDIS_ENABLED = 'true';
  process.env.REDIS_URL = `redis://${await redisServer.getHost()}:${await redisServer.getPort()}`;
  process.env.REDIS_KEY_PREFIX = `gymos:p5base:${Date.now()}:`;

  const env = await createTestEnvironment({ name: 'phase5_base' });
  const redisManager = require('../config/redis');
  const dashboardCache = require('../utils/dashboardCache');
  const app = require('../server');
  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const MembershipPlan = require('../models/MembershipPlan');
  const Membership = require('../models/Membership');
  const Payment = require('../models/Payment');

  const rClient = redisManager.initRedis();
  await new Promise((res) => (rClient.status === 'ready' ? res() : rClient.once('ready', res)));
  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. bcryptjs microbenchmark
    const t0 = performance.now();
    const hash = await bcrypt.hash('Password123!', 10);
    const singleHashMs = Number((performance.now() - t0).toFixed(2));
    const t1 = performance.now();
    await bcrypt.compare('Password123!', hash);
    const singleCompareMs = Number((performance.now() - t1).toFixed(2));

    const eldMicro = monitorEventLoopDelay({ resolution: 10 });
    eldMicro.enable();
    const tMicro = performance.now();
    await Promise.all(Array.from({ length: 10 }, () => bcrypt.compare('Password123!', hash)));
    const microWallMs = performance.now() - tMicro;
    eldMicro.disable();

    // 2. Seed synthetic tenant + 500 members + login user
    const tenant = await Tenant.create({ name: 'P5 Base Gym', slug: 'p5-base', status: 'ACTIVE' });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main', city: 'Chennai', code: 'P5B', isActive: true });
    const owner = await User.create({ tenantId: tenant._id, branchId: branch._id, name: 'Owner', email: 'owner@p5base.test', phone: '9500000001', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });
    const plan = await MembershipPlan.create({ tenantId: tenant._id, name: 'Pro', planType: 'MONTHLY', durationDays: 30, durationMonths: 1, price: 1500, isActive: true });
    const now = new Date();
    const cps = await ClientProfile.insertMany(
      Array.from({ length: 500 }, (_, i) => ({
        tenantId: tenant._id,
        branchId: branch._id,
        userId: null,
        clientId: `P5B-${i + 1}`,
        name: `Member ${i + 1}`,
        phone: `95100${String(i + 1).padStart(5, '0')}`,
        email: `m${i + 1}@p5base.test`,
        status: 'ACTIVE',
      }))
    );
    await Membership.insertMany(
      cps.map((cp) => ({
        tenantId: tenant._id,
        branchId: branch._id,
        clientProfileId: cp._id,
        planId: plan._id,
        planName: plan.name,
        status: 'ACTIVE',
        startDate: now,
        expiryDate: new Date(now.getTime() + 20 * 86400000),
        finalAmount: 1500,
      }))
    );
    await Payment.insertMany(
      cps.slice(0, 100).map((cp, i) => ({
        tenantId: tenant._id,
        branchId: branch._id,
        clientProfileId: cp._id,
        transactionId: `TXN-P5B-${i + 1}`,
        description: 'Pro',
        amount: 1500,
        paymentMethod: 'UPI',
        status: 'PAID',
        date: now,
      }))
    );

    const token = jwt.sign({ id: String(owner._id), role: owner.role, tenantId: String(tenant._id), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '2h' });
    const authH = { Authorization: `Bearer ${token}` };

    // 3. Login c=5 (15 requests) + Interference on /api/admin/clients?limit=25
    const loginLat = [];
    const apiLat = [];
    const eldLogin = monitorEventLoopDelay({ resolution: 10 });
    eldLogin.enable();
    const tLoginStart = performance.now();

    await Promise.all([
      Promise.all(
        Array.from({ length: 5 }, async (_, w) => {
          for (let j = 0; j < 3; j++) {
            const s = performance.now();
            const r = await fetch(`${baseUrl}/api/auth/login`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-forwarded-for': `10.0.0.${w + 1}` },
              body: JSON.stringify({ email: 'owner@p5base.test', password: 'Password123!' }),
            });
            await r.arrayBuffer();
            loginLat.push(performance.now() - s);
          }
        })
      ),
      (async () => {
        for (let k = 0; k < 15; k++) {
          const s = performance.now();
          const r = await fetch(`${baseUrl}/api/admin/clients?limit=25`, { headers: authH });
          await r.arrayBuffer();
          apiLat.push(performance.now() - s);
        }
      })(),
    ]);
    const loginWallMs = performance.now() - tLoginStart;
    eldLogin.disable();
    loginLat.sort((a, b) => a - b);
    apiLat.sort((a, b) => a - b);

    // 4. Repeated Cold Dashboard (3 runs)
    const coldLat = [];
    for (let i = 0; i < 3; i++) {
      dashboardCache.clearAllDashboardCache();
      await rClient.flushall();
      const s = performance.now();
      const r = await fetch(`${baseUrl}/api/admin/dashboard`, { headers: authH });
      await r.arrayBuffer();
      coldLat.push(Number((performance.now() - s).toFixed(2)));
    }
    const coldSorted = [...coldLat].sort((a, b) => a - b);

    const outDir = path.resolve(__dirname, '../../../docs/performance-optimization/phase-05/evidence');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, 'phase5_baseline.json'),
      JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          microbenchmark: {
            singleHashMs,
            singleCompareMs,
            concurrent10CompareWallMs: Number(microWallMs.toFixed(2)),
            concurrent10EventLoopP95Ms: Number((eldMicro.percentile(95) / 1e6).toFixed(2)),
          },
          loginBurstC5: {
            requests: loginLat.length,
            rps: Number(((loginLat.length / loginWallMs) * 1000).toFixed(2)),
            p50Ms: percentile(loginLat, 50),
            p95Ms: percentile(loginLat, 95),
            eventLoopP95Ms: Number((eldLogin.percentile(95) / 1e6).toFixed(2)),
          },
          clientsDuringLoginBurst: {
            requests: apiLat.length,
            p50Ms: percentile(apiLat, 50),
            p95Ms: percentile(apiLat, 95),
          },
          coldDashboardRunsMs: coldLat,
          coldDashboardP95Ms: percentile(coldSorted, 95),
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    console.log('Phase 5 baseline:', {
      microElP95: Number((eldMicro.percentile(95) / 1e6).toFixed(2)),
      loginElP95: Number((eldLogin.percentile(95) / 1e6).toFixed(2)),
      clientsDuringLoginP95: percentile(apiLat, 95),
      coldDashboardRunsMs: coldLat,
    });
  } finally {
    await redisManager.closeAll();
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
    await redisServer.stop().catch(() => {});
  }
}

main().catch((err) => {
  console.error('P5 BASE FAIL:', err);
  process.exit(1);
});
