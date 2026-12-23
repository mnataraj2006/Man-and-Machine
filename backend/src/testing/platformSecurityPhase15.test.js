const assert = require('assert');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { createTestEnvironment } = require('./testEnvironment');

async function run() {
  const { sanitizeAuditValue } = require('../services/durablePlatformAuditService');
  const {
    ACTION_RISK_REGISTRY,
    issueStepUpToken,
    consumeStepUpToken,
    requireStepUp,
  } = require('../services/stepUpAuthService');
  const { generateBase32Secret, generateTotpCode, encryptMfaSecret } = require('../utils/totpMfa');

  // 1. Audit secret redaction check (SEC-04)
  console.log('1. Testing durable audit secret redaction...');
  const sanitized = sanitizeAuditValue({
    tenantName: 'Test Gym',
    password: 'super-secret-password',
    mfaCode: '123456',
    nested: {
      apiKey: 'rzp_live_123',
      sessionToken: 'jwt.abc.def',
      biometricTemplate: 'RAW_TEMPLATE',
      safeField: 'kept',
    },
  });
  assert.strictEqual(sanitized.tenantName, 'Test Gym');
  assert.strictEqual(sanitized.password, '[REDACTED]');
  assert.strictEqual(sanitized.mfaCode, '[REDACTED]');
  assert.strictEqual(sanitized.nested.apiKey, '[REDACTED]');
  assert.strictEqual(sanitized.nested.sessionToken, '[REDACTED]');
  assert.strictEqual(sanitized.nested.biometricTemplate, '[REDACTED]');
  assert.strictEqual(sanitized.nested.safeField, 'kept');
  console.log('   ✓ Secret redaction verified.');

  // 2. Verify platformService.js decrypts MFA secret before verifyTotpCode
  console.log('2. Testing platformService.js MFA decryption fix...');
  const platformServiceSrc = fs.readFileSync(
    path.join(__dirname, '../services/platformService.js'),
    'utf8'
  );
  assert.ok(
    platformServiceSrc.includes('decryptMfaSecret(user.mfa.secretEncrypted)'),
    'platformService.js must decrypt MFA secret before calling verifyTotpCode'
  );
  console.log('   ✓ platformService.js decrypts MFA secret properly.');

  // 3. Verify platformPermissions.js no longer has silent empty catch around MFA policy
  console.log('3. Testing SEC-03 fail-closed MFA enforcement...');
  const permSrc = fs.readFileSync(
    path.join(__dirname, '../utils/platformPermissions.js'),
    'utf8'
  );
  assert.ok(
    permSrc.includes('getCurrentSecurityPolicyStrict'),
    'platformPermissions.js must use getCurrentSecurityPolicyStrict'
  );
  assert.ok(
    permSrc.includes('SECURITY_POLICY_UNAVAILABLE'),
    'platformPermissions.js must fail closed with 503 SECURITY_POLICY_UNAVAILABLE'
  );
  assert.ok(!permSrc.includes('catch (_) {}'), 'Empty catch block must be removed from platformPermissions.js');
  console.log('   ✓ Fail-closed MFA policy enforcement verified.');

  // 4. Live MongoDB integration tests for step-up auth + backup durability
  console.log('4. Testing step-up auth tokens & durable backup enforcement...');
  const env = await createTestEnvironment({ name: 'platform_security_p15' });
  const User = require('../models/User');
  const { createEncryptedBackup } = require('../services/backupService');

  try {
    process.env.MFA_ENCRYPTION_KEY = require('crypto').randomBytes(32).toString('hex');
    const totpSecret = generateBase32Secret();
    const owner = await User.create({
      name: 'Owner Test',
      email: 'owner-p15@test.com',
      phone: '9999999901',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
      tokenVersion: 2,
      mfa: {
        enabled: true,
        secretEncrypted: encryptMfaSecret(totpSecret),
        recoveryCodeHashes: [],
      },
    });

    // 4a. Invalid MFA code fails without issuing token
    const badCodeErr = await issueStepUpToken({
      userId: owner._id,
      action: 'TENANT_STATUS_CHANGE',
      targetId: 'tenant-123',
      mfaCode: '000000',
    }).catch((e) => e);
    assert.strictEqual(badCodeErr.code, 'STEP_UP_VERIFICATION_FAILED');

    // 4b. Valid TOTP code issues scoped single-use token
    const validCode = generateTotpCode(totpSecret);
    const issued = await issueStepUpToken({
      userId: owner._id,
      sessionId: 'sess-1',
      action: 'TENANT_STATUS_CHANGE',
      targetId: 'tenant-123',
      mfaCode: validCode,
    });
    assert.ok(issued.stepUpToken && issued.ttlSeconds === 300);

    // 4c. Action mismatch rejected (without consuming token)
    const actionMismatch = consumeStepUpToken({
      rawToken: issued.stepUpToken,
      userId: owner._id,
      tokenVersion: 2,
      sessionId: 'sess-1',
      action: 'PLATFORM_USER_MFA_RESET',
      targetId: 'tenant-123',
    });
    assert.strictEqual(actionMismatch.ok, false);
    assert.strictEqual(actionMismatch.reason, 'ACTION_MISMATCH');

    // 4d. Target mismatch rejected
    const targetMismatch = consumeStepUpToken({
      rawToken: issued.stepUpToken,
      userId: owner._id,
      tokenVersion: 2,
      sessionId: 'sess-1',
      action: 'TENANT_STATUS_CHANGE',
      targetId: 'tenant-999',
    });
    assert.strictEqual(targetMismatch.ok, false);
    assert.strictEqual(targetMismatch.reason, 'TARGET_MISMATCH');

    // 4e. Revoked session (tokenVersion mismatch) rejected
    const revoked = consumeStepUpToken({
      rawToken: issued.stepUpToken,
      userId: owner._id,
      tokenVersion: 3,
      sessionId: 'sess-1',
      action: 'TENANT_STATUS_CHANGE',
      targetId: 'tenant-123',
    });
    assert.strictEqual(revoked.ok, false);
    assert.strictEqual(revoked.reason, 'SESSION_REVOKED');

    // 4f. Exact match succeeds once
    const firstUse = consumeStepUpToken({
      rawToken: issued.stepUpToken,
      userId: owner._id,
      tokenVersion: 2,
      sessionId: 'sess-1',
      action: 'TENANT_STATUS_CHANGE',
      targetId: 'tenant-123',
    });
    assert.strictEqual(firstUse.ok, true);
    assert.strictEqual(firstUse.method, 'TOTP');

    // 4g. Replay rejected
    const replay = consumeStepUpToken({
      rawToken: issued.stepUpToken,
      userId: owner._id,
      tokenVersion: 2,
      sessionId: 'sess-1',
      action: 'TENANT_STATUS_CHANGE',
      targetId: 'tenant-123',
    });
    assert.strictEqual(replay.ok, false);

    // 4h. Middleware rejects missing step-up header with 403 STEP_UP_REQUIRED
    let capturedStatus = 0;
    let capturedBody = null;
    requireStepUp('RETENTION_EXECUTE')(
      { headers: {}, params: {}, user: owner },
      {
        status(code) {
          capturedStatus = code;
          return this;
        },
        json(body) {
          capturedBody = body;
          return this;
        },
      },
      () => assert.fail('Middleware must not call next() without valid step-up token')
    );
    assert.strictEqual(capturedStatus, 403);
    assert.strictEqual(capturedBody.code, 'STEP_UP_REQUIRED');
    assert.strictEqual(ACTION_RISK_REGISTRY.RETENTION_EXECUTE.risk, 'CRITICAL');

    // 4i. Durable backup enforcement refuses ephemeral local backup when BACKUP_REQUIRE_DURABLE=true
    process.env.BACKUP_REQUIRE_DURABLE = 'true';
    delete process.env.S3_BACKUP_BUCKET;
    delete process.env.BACKUP_S3_BUCKET;
    const bkpErr = await createEncryptedBackup({ storageTarget: 'LOCAL_ENCRYPTED_ARCHIVE' }).catch((e) => e);
    assert.strictEqual(bkpErr.statusCode, 503);
    assert.strictEqual(bkpErr.code, 'BACKUP_STORAGE_UNCONFIGURED');

    // 4j. Production backup DEFAULT refuses ephemeral local backup even when BACKUP_REQUIRE_DURABLE is omitted OR explicitly set to 'false'
    delete process.env.BACKUP_REQUIRE_DURABLE;
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const bkpProdDefaultErr = await createEncryptedBackup({ storageTarget: 'LOCAL_ENCRYPTED_ARCHIVE' }).catch((e) => e);
    process.env.BACKUP_REQUIRE_DURABLE = 'false';
    const bkpProdBypassErr = await createEncryptedBackup({ storageTarget: 'LOCAL_ENCRYPTED_ARCHIVE' }).catch((e) => e);
    process.env.NODE_ENV = prevNodeEnv;
    delete process.env.BACKUP_REQUIRE_DURABLE;
    assert.strictEqual(bkpProdDefaultErr.statusCode, 503);
    assert.strictEqual(bkpProdDefaultErr.code, 'BACKUP_STORAGE_UNCONFIGURED');
    assert.strictEqual(bkpProdBypassErr.statusCode, 503, 'BACKUP_REQUIRE_DURABLE=false must NOT bypass production durability');
    assert.strictEqual(bkpProdBypassErr.code, 'BACKUP_STORAGE_UNCONFIGURED');

    // 4j-2. Durable audit persistence failure aborts critical mutation (SEC-04)
    const PlatformAuditLog = require('../models/PlatformAuditLog');
    const { recordDurablePlatformAudit } = require('../services/durablePlatformAuditService');
    const origCreate = PlatformAuditLog.create;
    PlatformAuditLog.create = async () => {
      throw new Error('Simulated audit DB outage');
    };
    const auditFailErr = await recordDurablePlatformAudit(
      { actorUserId: owner._id, actorRole: owner.role, action: 'CRITICAL_TEST', targetEntity: 'Tenant', targetId: 't1' },
      { failOnError: true }
    ).catch((e) => e);
    PlatformAuditLog.create = origCreate;
    assert.strictEqual(auditFailErr.statusCode, 503);
    assert.strictEqual(auditFailErr.code, 'AUDIT_PERSISTENCE_FAILED');

    // 4k. Verify concurrent token consumption permits ONLY ONE execution
    const code2 = generateTotpCode(totpSecret);
    const issued2 = await issueStepUpToken({
      userId: owner._id,
      sessionId: 'sess-race',
      action: 'TENANT_STATUS_CHANGE',
      targetId: 'tenant-race',
      mfaCode: code2,
    });
    const [raceA, raceB] = await Promise.all([
      Promise.resolve(
        consumeStepUpToken({
          rawToken: issued2.stepUpToken,
          userId: owner._id,
          tokenVersion: 2,
          sessionId: 'sess-race',
          action: 'TENANT_STATUS_CHANGE',
          targetId: 'tenant-race',
        })
      ),
      Promise.resolve(
        consumeStepUpToken({
          rawToken: issued2.stepUpToken,
          userId: owner._id,
          tokenVersion: 2,
          sessionId: 'sess-race',
          action: 'TENANT_STATUS_CHANGE',
          targetId: 'tenant-race',
        })
      ),
    ]);
    assert.strictEqual([raceA, raceB].filter((r) => r.ok).length, 1, 'Exactly one concurrent consumption must succeed');

    // 4l. Verify RBAC across all 5 platform roles (step-up never escalates privileges)
    const { hasPlatformPermission } = require('../utils/platformPermissions');
    assert.strictEqual(hasPlatformPermission('PLATFORM_OWNER', 'MANAGE_PLATFORM_USERS'), true);
    assert.strictEqual(hasPlatformPermission('PLATFORM_ADMIN', 'MANAGE_PLATFORM_USERS'), false);
    assert.strictEqual(hasPlatformPermission('PLATFORM_SUPPORT', 'MANAGE_REFUNDS'), false);
    assert.strictEqual(hasPlatformPermission('PLATFORM_FINANCE', 'MANAGE_PLATFORM_SETTINGS'), false);
    assert.strictEqual(hasPlatformPermission('PLATFORM_TECHNICAL_SUPPORT', 'MANAGE_REFUNDS'), false);
    assert.strictEqual(hasPlatformPermission('PLATFORM_TECHNICAL_SUPPORT', 'MANAGE_DEVICE_FLEET'), true);

    // 4m. Real HTTP Express verification: protected routes reject missing step-up token with 403 STEP_UP_REQUIRED
    const http = require('http');
    const jwt = require('jsonwebtoken');
    const app = require('../server');
    const { markTestServer } = require('../scripts/testSafetyGuard');
    const server = markTestServer(http.createServer(app), env);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const ownerJwt = jwt.sign(
      { id: owner._id, role: owner.role, tenantId: null, tokenVersion: owner.tokenVersion },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );
    try {
      const protectedChecks = [
        ['PUT', '/api/platform/features/gyms/507f1f77bcf86cd799439011/overrides'],
        ['PATCH', '/api/platform/features/BIOMETRIC_DEVICES/status'],
        ['PATCH', '/api/platform/tenants/507f1f77bcf86cd799439011/status'],
        ['POST', '/api/platform/tenants/507f1f77bcf86cd799439011/restore'],
        ['POST', '/api/platform/devices/507f1f77bcf86cd799439011/disable'],
        ['POST', '/api/platform/bridges/507f1f77bcf86cd799439011/revoke'],
        ['POST', '/api/platform/users'],
        ['PATCH', '/api/platform/users/507f1f77bcf86cd799439011'],
        ['POST', '/api/platform/users/507f1f77bcf86cd799439011/revoke-sessions'],
        ['POST', '/api/platform/users/507f1f77bcf86cd799439011/reset-mfa'],
        ['POST', '/api/platform/tenants/507f1f77bcf86cd799439011/users/507f1f77bcf86cd799439012/revoke-sessions'],
        ['POST', '/api/platform/retention/run'],
        ['POST', '/api/platform/maintenance/legacy-invoice-sync'],
        ['POST', '/api/platform/backups/bkp_test/verify-restore'],
        ['POST', '/api/platform/billing/payments/507f1f77bcf86cd799439011/reconcile-refund'],
        ['POST', '/api/platform/billing/webhooks/507f1f77bcf86cd799439011/replay'],
        ['PUT', '/api/platform/settings'],
        ['PATCH', '/api/billing/platform/plans/507f1f77bcf86cd799439011/status'],
        ['DELETE', '/api/billing/platform/plans/507f1f77bcf86cd799439011'],
        ['POST', '/api/billing/platform/tenants/507f1f77bcf86cd799439011/assign-plan'],
        ['POST', '/api/billing/platform/subscriptions/507f1f77bcf86cd799439011/extend-trial'],
        ['POST', '/api/billing/platform/subscriptions/507f1f77bcf86cd799439011/suspend'],
        ['POST', '/api/billing/platform/subscriptions/507f1f77bcf86cd799439011/reactivate'],
        ['POST', '/api/billing/platform/payments/507f1f77bcf86cd799439011/refund'],
        ['PUT', '/api/billing/platform/config'],
      ];
      for (const [method, routePath] of protectedChecks) {
        const res = await fetch(`http://127.0.0.1:${port}${routePath}`, {
          method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ownerJwt}`,
          },
          body: ['GET', 'DELETE'].includes(method) ? undefined : JSON.stringify({}),
        });
        const body = await res.json().catch(() => ({}));
        assert.strictEqual(res.status, 403, `${method} ${routePath} should return 403, got ${res.status}`);
        assert.strictEqual(body.code, 'STEP_UP_REQUIRED', `${method} ${routePath} should return STEP_UP_REQUIRED, got ${body.code}`);
      }
      console.log(`   ✓ All ${protectedChecks.length} live HTTP endpoints enforced 403 STEP_UP_REQUIRED.`);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }

    console.log('   ✓ Step-up auth, replay protection, concurrency, RBAC, and durable backup enforcement verified.');
    console.log('\nPASS: platformSecurityPhase15.test.js');
  } finally {
    delete process.env.BACKUP_REQUIRE_DURABLE;
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
