const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { createTestEnvironment } = require('./testEnvironment');

async function run() {
  const env = await createTestEnvironment({ name: 'platform_p0_remediation' });
  const mockS3Store = new Map();
  let mockS3FailMode = false;

  const mockS3Server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const key = (req.url || '/').replace(/^\/+/, '');
      if (mockS3FailMode && req.method === 'PUT') {
        res.statusCode = 500;
        res.end('Simulated S3 failure');
        return;
      }
      if (req.method === 'PUT') {
        mockS3Store.set(key, body);
        res.statusCode = 200;
        res.setHeader('ETag', '"mock-etag"');
        res.end();
        return;
      }
      if (req.method === 'HEAD') {
        const stored = mockS3Store.get(key);
        if (!stored) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Length', String(stored.length));
        res.setHeader('ETag', '"mock-etag"');
        res.end();
        return;
      }
      if (req.method === 'GET') {
        const stored = mockS3Store.get(key);
        if (!stored) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.statusCode = 200;
        res.end(stored);
        return;
      }
      res.statusCode = 405;
      res.end();
    });
  });

  await new Promise((resolve) => mockS3Server.listen(0, '127.0.0.1', resolve));
  const s3Port = mockS3Server.address().port;

  const app = require('../server');
  const apiServer = http.createServer(app);
  await new Promise((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${apiServer.address().port}`;

  try {
    const User = require('../models/User');
    const Tenant = require('../models/Tenant');
    const Branch = require('../models/Branch');
    const SchedulerHeartbeat = require('../models/SchedulerHeartbeat');
    const generateToken = require('../utils/generateToken');
    const maintenanceService = require('../services/maintenanceService');
    const platformService = require('../services/platformService');
    const schedulerHeartbeatService = require('../services/schedulerHeartbeatService');
    const backupService = require('../services/backupService');

    const platformOwner = await User.create({
      name: 'Platform Owner',
      email: 'owner-p0@gymos.test',
      phone: '9000000001',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });

    const tenant = await Tenant.create({
      name: 'Test Gym P0',
      slug: 'test-gym-p0',
      status: 'ACTIVE',
    });
    const branch = await Branch.create({
      tenantId: tenant._id,
      name: 'Main Branch',
      city: 'Chennai',
      code: 'TGP0',
      isActive: true,
    });
    const gymAdmin = await User.create({
      name: 'Gym Admin',
      email: 'admin-p0@gymos.test',
      phone: '9000000002',
      password: 'Password123!',
      role: 'ADMIN',
      tenantId: tenant._id,
      branchId: branch._id,
      status: 'ACTIVE',
    });

    const ownerToken = generateToken(platformOwner);
    const gymAdminToken = generateToken(gymAdmin);

    // -----------------------------------------------------------------------
    // 1. P0-1: Maintenance Mode Enforcement
    // -----------------------------------------------------------------------
    const preMaint = await fetch(`${baseUrl}/api/maintenance/status`).then((r) => r.json());
    assert.strictEqual(preMaint.maintenance.active, false);

    // Enable maintenance via Platform Settings API
    const settingsRes = await fetch(`${baseUrl}/api/platform/settings`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${ownerToken}` },
    }).then((r) => r.json());
    const configVersion = settingsRes.settings.configVersion;

    const enableRes = await fetch(`${baseUrl}/api/platform/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        expectedVersion: configVersion,
        auditCategory: 'maintenance',
        maintenanceMode: {
          enabled: true,
          message: 'Database upgrade in progress',
          reason: 'P0-1 verification test',
        },
      }),
    });
    const enableBody = await enableRes.json().catch(() => ({}));
    assert.strictEqual(enableRes.status, 200, `Expected 200 from PUT /platform/settings, got ${enableRes.status}: ${JSON.stringify(enableBody)}`);

    // Tenant API must be blocked with 503 MAINTENANCE_MODE even with valid JWT
    const blockedTenantRes = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${gymAdminToken}` },
    });
    assert.strictEqual(blockedTenantRes.status, 503);
    const blockedBody = await blockedTenantRes.json();
    assert.strictEqual(blockedBody.code, 'MAINTENANCE_MODE');
    assert.strictEqual(blockedBody.message, 'Database upgrade in progress');
    assert.ok(blockedTenantRes.headers.get('retry-after'));

    // Tenant login must be blocked with 503 MAINTENANCE_MODE
    const blockedLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin-p0@gymos.test', password: 'Password123!' }),
    });
    assert.strictEqual(blockedLoginRes.status, 503);

    // Platform Owner, Health, Webhook, ADMS, and Bridge endpoints remain exempt
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.strictEqual(healthRes.status, 200);

    const platformHealthRes = await fetch(`${baseUrl}/api/platform/health`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.strictEqual(platformHealthRes.status, 200);

    const admsRes = await fetch(`${baseUrl}/iclock/cdata?SN=TESTSN01`);
    assert.notStrictEqual(admsRes.status, 503);

    const bridgeRes = await fetch(`${baseUrl}/api/bridge/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.notStrictEqual(bridgeRes.status, 503);

    // Scheduled window evaluation: future start -> SCHEDULED (not blocking), past end -> INACTIVE
    const futureEval = maintenanceService.evaluateEffectiveMaintenanceState({
      enabled: true,
      scheduledStart: new Date(Date.now() + 3600 * 1000).toISOString(),
      scheduledEnd: new Date(Date.now() + 7200 * 1000).toISOString(),
    });
    assert.strictEqual(futureEval.status, 'SCHEDULED');
    assert.strictEqual(futureEval.active, false);

    const endedEval = maintenanceService.evaluateEffectiveMaintenanceState({
      enabled: true,
      scheduledStart: new Date(Date.now() - 7200 * 1000).toISOString(),
      scheduledEnd: new Date(Date.now() - 1000).toISOString(),
    });
    assert.strictEqual(endedEval.status, 'INACTIVE');
    assert.strictEqual(endedEval.active, false);

    // Emergency bypass env var
    process.env.EMERGENCY_MAINTENANCE_BYPASS = 'true';
    const bypassedEval = maintenanceService.evaluateEffectiveMaintenanceState({ enabled: true });
    assert.strictEqual(bypassedEval.active, false);
    assert.strictEqual(bypassedEval.status, 'BYPASSED');
    delete process.env.EMERGENCY_MAINTENANCE_BYPASS;

    // Disable maintenance and verify restoration
    const disableRes = await fetch(`${baseUrl}/api/platform/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        expectedVersion: configVersion + 1,
        auditCategory: 'maintenance',
        maintenanceMode: { enabled: false, reason: 'Maintenance complete' },
      }),
    });
    assert.strictEqual(disableRes.status, 200);

    const postMaint = await fetch(`${baseUrl}/api/maintenance/status`).then((r) => r.json());
    assert.strictEqual(postMaint.maintenance.active, false);

    // -----------------------------------------------------------------------
    // 2. P0-2: Genuine System Health & Scheduler Heartbeats
    // -----------------------------------------------------------------------
    const initialHealth = await platformService.getSystemHealth();
    assert.strictEqual(initialHealth.database.status, 'HEALTHY');
    assert.strictEqual(initialHealth.monitoring.scope, 'INSTANCE_LOCAL');
    assert.ok(Array.isArray(initialHealth.schedulerDetails));
    // With no heartbeats recorded yet, schedulers must NOT report ACTIVE/HEALTHY
    assert.strictEqual(initialHealth.schedulers.smsScheduler, 'OFFLINE');
    assert.strictEqual(initialHealth.overallStatus, 'DEGRADED');

    // Record healthy heartbeats for all 5 schedulers
    for (const s of schedulerHeartbeatService.REGISTERED_SCHEDULERS) {
      await schedulerHeartbeatService.trackSchedulerRun(s.schedulerKey, async () => ({ ok: true }));
    }
    const healthySnapshot = await platformService.getSystemHealth();
    assert.strictEqual(healthySnapshot.schedulers.smsScheduler, 'HEALTHY');
    assert.strictEqual(healthySnapshot.schedulers.outboxWorker, 'HEALTHY');

    // Simulate stale heartbeat
    await SchedulerHeartbeat.updateOne(
      { schedulerKey: 'smsScheduler' },
      { $set: { lastHeartbeatAt: new Date(Date.now() - 10 * 60 * 1000) } }
    );
    const staleSnapshot = await platformService.getSystemHealth();
    assert.strictEqual(staleSnapshot.schedulers.smsScheduler, 'STALE');

    // Check settings workspace fixes (twoFactorAuth, MONGODB_URI)
    const ws = await platformService.getPlatformSettingsWithWorkspace();
    assert.strictEqual(ws.workspace.securityOverview.twoFactorAuth.available, true);
    const mongoSecret = ws.workspace.advancedInfo.envManagedSecrets.find((s) => s.key === 'MONGODB_URI');
    assert.strictEqual(mongoSecret.configured, true);

    // -----------------------------------------------------------------------
    // 3. P0-3: Durable S3 Backup & Restore Verification
    // -----------------------------------------------------------------------
    process.env.BACKUP_ENCRYPTION_KEY = 'test-backup-encryption-key-32-chars!!';
    process.env.S3_BACKUP_BUCKET = 'gymos-test-bucket';
    process.env.S3_BACKUP_REGION = 'ap-south-1';
    process.env.S3_BACKUP_ACCESS_KEY_ID = 'test-access-key';
    process.env.S3_BACKUP_SECRET_ACCESS_KEY = 'test-secret-key';
    process.env.S3_BACKUP_ENDPOINT = `http://127.0.0.1:${s3Port}`;

    // Verify upload failure marks backup FAILED and does not claim success
    mockS3FailMode = true;
    await assert.rejects(() => backupService.createEncryptedBackup({ triggeredBy: platformOwner._id }));
    const failedSummary = await backupService.getBackupStatusSummary();
    assert.strictEqual(failedSummary.latestBackup.status, 'FAILED');
    assert.strictEqual(failedSummary.latestBackup.uploadStatus, 'FAILED');

    // Verify durable S3 backup succeeds, uploads, verifies HEAD, and cleans up temp file
    mockS3FailMode = false;
    const createdBackup = await backupService.createEncryptedBackup({ triggeredBy: platformOwner._id });
    assert.strictEqual(createdBackup.status, 'VERIFIED');
    assert.strictEqual(createdBackup.storageTarget, 'S3_OBJECT_STORAGE');
    assert.strictEqual(createdBackup.uploadStatus, 'UPLOADED');
    assert.ok(mockS3Store.has(`gymos-test-bucket/${createdBackup.remoteKey}`));

    // Verify restore into isolated DB connection
    const isolatedConn = await mongoose.createConnection(env.uri, { dbName: `gymos_restore_${process.pid}` }).asPromise();
    try {
      const restoreRes = await backupService.verifyAndTestRestore({
        backupId: createdBackup.backupId,
        targetConnection: isolatedConn,
      });
      assert.strictEqual(restoreRes.checksumVerified, true);
      assert.strictEqual(restoreRes.isolatedDbRestored, true);
      assert.strictEqual(restoreRes.lastRestoreTestStatus, 'PASSED');
    } finally {
      await isolatedConn.dropDatabase().catch(() => {});
      await isolatedConn.close();
    }

    // Verify API endpoint contract & RBAC
    const backupsApiRes = await fetch(`${baseUrl}/api/platform/backups`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    }).then((r) => r.json());
    assert.strictEqual(backupsApiRes.success, true);
    assert.strictEqual(backupsApiRes.latestBackup.backupId, createdBackup.backupId);
    assert.strictEqual(backupsApiRes.lastSuccessfulDurableBackup.backupId, createdBackup.backupId);
    assert.strictEqual(backupsApiRes.durableStorage.configured, true);
    assert.ok(Array.isArray(backupsApiRes.items) && backupsApiRes.items.length >= 2);

    const unauthRes = await fetch(`${baseUrl}/api/platform/backups`, {
      headers: { Authorization: `Bearer ${gymAdminToken}` },
    });
    assert.strictEqual(unauthRes.status, 403);

    console.log('✅ ALL P0 REMEDIATION TESTS PASSED');
  } finally {
    await new Promise((resolve) => apiServer.close(resolve));
    await new Promise((resolve) => mockS3Server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('❌ P0 REMEDIATION TEST FAILED:', err);
  process.exit(1);
});
