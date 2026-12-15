const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-phase-8-prod-readiness-secret-123456';
process.env.BACKUP_ENCRYPTION_KEY = 'phase-8-backup-aes256-test-key-32bytes';

const app = require('./src/server');
const { validateEnvironment } = require('./src/config/envValidator');
const { runMigrations } = require('./src/scripts/migrationRunner');
const backupService = require('./src/services/backupService');
const Tenant = require('./src/models/Tenant');
const User = require('./src/models/User');
const Branch = require('./src/models/Branch');
const generateToken = require('./src/utils/generateToken');

function httpReq(server, { method = 'GET', path: reqPath, body = null, headers = {} }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body !== null ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload !== null) {
      if (!reqHeaders['Content-Type']) reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      { hostname: '127.0.0.1', port: addr.port, path: reqPath, method, headers: reqHeaders },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          try {
            resolve({ status: res.statusCode, headers: res.headers, data: JSON.parse(raw), raw });
          } catch {
            resolve({ status: res.statusCode, headers: res.headers, raw });
          }
        });
      }
    );

    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

async function run() {
  // 1. Environment validation tests
  const badProd = validateEnvironment({ NODE_ENV: 'production', JWT_SECRET: 'short', MONGODB_URI: 'mongodb://127.0.0.1:27017/x' });
  assert.strictEqual(badProd.ok, false);
  assert.ok(badProd.errors.length >= 2);

  const goodProd = validateEnvironment({
    NODE_ENV: 'production',
    APP_ENV: 'production',
    JWT_SECRET: 'a_very_strong_random_jwt_secret_exceeding_32_characters',
    MONGODB_URI: 'mongodb+srv://cluster.mongodb.net/man_and_machine',
  });
  assert.strictEqual(goodProd.ok, true);
  console.log('PASS [1]: Production environment validator blocks weak secrets/localhost and accepts valid config');

  const mongodPrimary = await MongoMemoryServer.create();
  const mongodRestore = await MongoMemoryServer.create();
  await mongoose.connect(mongodPrimary.getUri());

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const tempBackupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-bkp-'));

  try {
    // 2 & 3. Security headers + /api/health & /api/health/ready
    const healthRes = await httpReq(server, { path: '/api/health' });
    assert.strictEqual(healthRes.status, 200);
    assert.strictEqual(healthRes.headers['x-content-type-options'], 'nosniff');
    assert.strictEqual(healthRes.headers['x-frame-options'], 'DENY');
    assert.strictEqual(healthRes.headers['x-powered-by'], undefined);
    assert.ok(healthRes.data.release && healthRes.data.release.version);

    const readyRes = await httpReq(server, { path: '/api/health/ready' });
    assert.strictEqual(readyRes.status, 200);
    assert.strictEqual(readyRes.data.database, 'CONNECTED');
    console.log('PASS [2-3]: Security headers and /api/health/ready verified');

    // Seed multi-tenant data
    const platformOwner = await User.create({
      name: 'Platform Owner',
      email: 'owner8@manandmachine.test',
      phone: '9999999888',
      password: 'Password@123',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });
    const tenant1 = await Tenant.create({ name: 'Prod Gym 1', slug: 'prod-gym-1', status: 'ACTIVE' });
    const tenant2 = await Tenant.create({ name: 'Prod Gym 2', slug: 'prod-gym-2', status: 'ACTIVE' });
    await Branch.create({ tenantId: tenant1._id, name: 'G1 Main', code: 'G1M', city: 'Chennai' });
    await Branch.create({ tenantId: tenant2._id, name: 'G2 Main', code: 'G2M', city: 'Madurai' });
    const ownerToken = generateToken(platformOwner);

    // 4. Controlled Migration Runner (dry-run -> live -> idempotent)
    const dryRes = await runMigrations({ dryRun: true });
    assert.ok(dryRes.length >= 3);
    const liveRes = await runMigrations({ dryRun: false });
    assert.ok(liveRes.every((r) => r.status === 'COMPLETED'));
    const idemRes = await runMigrations({ dryRun: false });
    assert.ok(idemRes.every((r) => r.skipped === true));
    console.log('PASS [4]: Migration runner dry-run, execution, and idempotency verified');

    // 5. Encrypted Backup & Isolated Restore Verification
    const backup = await backupService.createEncryptedBackup({ outputDir: tempBackupDir });
    assert.strictEqual(backup.status, 'VERIFIED');
    assert.ok(backup.sizeBytes > 0 && backup.sha256Checksum);

    const restoreConn = await mongoose.createConnection(mongodRestore.getUri()).asPromise();
    try {
      const restoreRes = await backupService.verifyAndTestRestore({
        backupId: backup.backupId,
        targetConnection: restoreConn,
      });
      assert.strictEqual(restoreRes.checksumVerified, true);
      assert.strictEqual(restoreRes.lastRestoreTestStatus, 'PASSED');
      assert.strictEqual(restoreRes.restoredCounts.tenants, 2);
    } finally {
      await restoreConn.close();
    }
    console.log('PASS [5]: Encrypted backup + SHA-256 verification + isolated DB restore verified');

    // 6. Monitoring & Backup status in /api/platform/health (no secrets leaked)
    const platHealth = await httpReq(server, {
      path: '/api/platform/health',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.strictEqual(platHealth.status, 200);
    assert.ok(platHealth.data.health.monitoring);
    assert.ok(platHealth.data.health.backups.latestBackup);
    assert.ok(!platHealth.raw.includes(process.env.JWT_SECRET));
    assert.ok(!platHealth.raw.includes(process.env.BACKUP_ENCRYPTION_KEY));
    console.log('PASS [6]: Platform monitoring & backup dashboard verified without secret exposure');

    // 7. Multi-tenant concurrent load benchmark (100 requests in batches of 20)
    const latencies = [];
    let errors = 0;
    const totalReqs = 100;
    const batchSize = 20;
    const loadStart = Date.now();
    for (let i = 0; i < totalReqs; i += batchSize) {
      const batch = Array.from({ length: batchSize }, (_, j) => {
        const slug = (i + j) % 2 === 0 ? 'prod-gym-1' : 'prod-gym-2';
        const t0 = process.hrtime.bigint();
        return httpReq(server, { path: `/api/auth/tenant/${slug}` })
          .then((r) => {
            latencies.push(Number(process.hrtime.bigint() - t0) / 1e6);
            if (r.status >= 400) errors += 1;
          })
          .catch(() => {
            errors += 1;
          });
      });
      await Promise.all(batch);
    }
    const elapsedSec = Math.max(0.001, (Date.now() - loadStart) / 1000);
    const sorted = [...latencies].sort((a, b) => a - b);
    const pct = (p) => Math.round(sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] * 100) / 100;
    const rps = Math.round((totalReqs / elapsedSec) * 100) / 100;
    assert.strictEqual(errors, 0, `Load test had ${errors} error(s)`);
    console.log(
      `PASS [7]: Load benchmark (${totalReqs} requests, concurrency ${batchSize}, localhost): ` +
        `RPS=${rps}, p50=${pct(50)}ms, p95=${pct(95)}ms, p99=${pct(99)}ms, errors=${errors}`
    );

    console.log('\nALL PHASE 8 PRODUCTION READINESS TESTS PASSED!');
  } finally {
    fs.rmSync(tempBackupDir, { recursive: true, force: true });
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongodPrimary.stop();
    await mongodRestore.stop();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Phase 8 readiness test failed:', err);
    process.exit(1);
  });
