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

    console.log('   ✓ Step-up auth, replay protection, and durable backup enforcement verified.');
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
