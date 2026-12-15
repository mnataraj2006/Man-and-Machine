const assert = require('assert');
const http = require('http');
const { createTestEnvironment } = require('./testEnvironment');

async function run() {
  process.env.MFA_ENCRYPTION_KEY = process.env.MFA_ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const env = await createTestEnvironment({ name: 'p3_sec' });
  const app = require('../server');
  const apiServer = http.createServer(app);
  await new Promise((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${apiServer.address().port}`;

  try {
    const User = require('../models/User');
    const Tenant = require('../models/Tenant');
    const Branch = require('../models/Branch');
    const PlatformSettings = require('../models/PlatformSettings');
    const PlatformAuditLog = require('../models/PlatformAuditLog');
    const SecurityActivity = require('../models/SecurityActivity');
    const BackupRecord = require('../models/BackupRecord');
    const generateToken = require('../utils/generateToken');
    const { generateTotpCode } = require('../utils/totpMfa');
    const platformConfigCache = require('../services/platformConfigCache');

    const owner = await User.create({
      name: 'Owner P3',
      email: 'p3-owner@gymos.test',
      phone: '9000000301',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });
    const admin = await User.create({
      name: 'Admin P3',
      email: 'p3-admin@gymos.test',
      phone: '9000000302',
      password: 'Password123!',
      role: 'PLATFORM_ADMIN',
      status: 'ACTIVE',
    });

    const ownerToken = generateToken(owner._id, owner.tokenVersion || 0, null);
    const adminToken = generateToken(admin._id, admin.tokenVersion || 0, null);

    async function api(path, { method = 'GET', token = ownerToken, body = null } = {}) {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch (_) { data = text; }
      return { status: res.status, data };
    }

    // 1. Update Security Policy (minPasswordLength=10, requireSpecialChar=true, maxLoginAttempts=3, lockoutDurationMinutes=10)
    const updateSecRes = await api('/api/platform/settings', {
      method: 'PUT',
      body: {
        securityPolicy: {
          minPasswordLength: 10,
          requireUppercase: true,
          requireNumber: true,
          requireSpecialChar: true,
          maxLoginAttempts: 3,
          lockoutDurationMinutes: 10,
          requirePlatformMfa: false,
          sessionExpirationMinutes: 120,
          sessionInactivityMinutes: 0,
        },
      },
    });
    assert.strictEqual(updateSecRes.status, 200, `Update security policy failed: ${JSON.stringify(updateSecRes.data)}`);

    // Password policy enforcement on staff creation
    const weakStaffRes = await api('/api/platform/users', {
      method: 'POST',
      body: { name: 'Weak Staff', email: 'weak@gymos.test', password: 'Password12', role: 'PLATFORM_SUPPORT' },
    });
    assert.strictEqual(weakStaffRes.status, 400, 'Password missing special char must be rejected');

    const validStaffRes = await api('/api/platform/users', {
      method: 'POST',
      body: { name: 'Support Staff', email: 'support-p3@gymos.test', password: 'Password12!', role: 'PLATFORM_SUPPORT' },
    });
    assert.strictEqual(validStaffRes.status, 201);
    const staffId = validStaffRes.data.user._id;

    // 2. Failed login attempts & Account Lockout (maxLoginAttempts=3)
    for (let i = 0; i < 2; i += 1) {
      const failLogin = await api('/api/auth/login', {
        method: 'POST',
        token: null,
        body: { email: 'support-p3@gymos.test', password: 'WrongPassword!' },
      });
      assert.strictEqual(failLogin.status, 401);
    }
    const lockLogin = await api('/api/auth/login', {
      method: 'POST',
      token: null,
      body: { email: 'support-p3@gymos.test', password: 'WrongPassword!' },
    });
    assert.strictEqual(lockLogin.status, 423, `3rd failed attempt should lock account (423), got ${lockLogin.status}`);

    // Correct password while locked must still return 423
    const lockedAttempt = await api('/api/auth/login', {
      method: 'POST',
      token: null,
      body: { email: 'support-p3@gymos.test', password: 'Password12!' },
    });
    assert.strictEqual(lockedAttempt.status, 423);

    // Admin unlocks account
    const unlockRes = await api(`/api/platform/users/${staffId}`, {
      method: 'PATCH',
      body: { unlockAccount: true, reason: 'Verified user identity' },
    });
    assert.strictEqual(unlockRes.status, 200);

    // 3. MFA Enrollment, TOTP Verification, Single-Use Recovery Code, Regeneration & Policy Enforcement
    const staffLogin = await api('/api/auth/login', {
      method: 'POST',
      token: null,
      body: { email: 'support-p3@gymos.test', password: 'Password12!' },
    });
    assert.strictEqual(staffLogin.status, 200);
    const staffToken = staffLogin.data.token;

    const enrollRes = await api('/api/auth/mfa/enroll', { method: 'POST', token: staffToken });
    assert.strictEqual(enrollRes.status, 200);
    assert(enrollRes.data.secret && enrollRes.data.recoveryCodes?.length === 6);

    const totpCode = generateTotpCode(enrollRes.data.secret);
    const verifyMfaRes = await api('/api/auth/mfa/verify', {
      method: 'POST',
      token: staffToken,
      body: { code: totpCode },
    });
    assert.strictEqual(verifyMfaRes.status, 200);

    // Login using single-use recovery code
    const firstRecovery = enrollRes.data.recoveryCodes[0];
    const recoveryLogin = await api('/api/auth/login', {
      method: 'POST',
      token: null,
      body: { email: 'support-p3@gymos.test', password: 'Password12!', recoveryCode: firstRecovery },
    });
    assert.strictEqual(recoveryLogin.status, 200, 'Single-use recovery code should succeed once');

    // Reusing same recovery code must fail
    const replayRecovery = await api('/api/auth/login', {
      method: 'POST',
      token: null,
      body: { email: 'support-p3@gymos.test', password: 'Password12!', recoveryCode: firstRecovery },
    });
    assert.strictEqual(replayRecovery.status, 401, 'Reused recovery code must be rejected');

    // Enforce requirePlatformMfa: true -> admin (no MFA) gets 403 MFA_ENROLLMENT_REQUIRED, owner still accesses /settings
    await api('/api/platform/settings', {
      method: 'PUT',
      body: { securityPolicy: { requirePlatformMfa: true } },
    });
    const adminBlockedMfa = await api('/api/platform/tenants', { token: adminToken });
    assert.strictEqual(adminBlockedMfa.status, 403);
    assert.strictEqual(adminBlockedMfa.data.code, 'MFA_ENROLLMENT_REQUIRED');

    // Owner emergency recovery on /settings still works without MFA
    const ownerSettingsRecovery = await api('/api/platform/settings', {
      method: 'PUT',
      body: { securityPolicy: { requirePlatformMfa: false } },
    });
    assert.strictEqual(ownerSettingsRecovery.status, 200);

    // 4. Platform User Governance: Privilege Escalation, Last Owner & Self-Lockout Protection
    const escCreate = await api('/api/platform/users', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Esc Owner', email: 'esc@gymos.test', password: 'Password12!', role: 'PLATFORM_OWNER' },
    });
    assert.strictEqual(escCreate.status, 403, 'PLATFORM_ADMIN must not create PLATFORM_OWNER');

    const escModify = await api(`/api/platform/users/${owner._id}`, {
      method: 'PATCH',
      token: adminToken,
      body: { role: 'PLATFORM_SUPPORT', reason: 'Privilege escalation attempt' },
    });
    assert.strictEqual(escModify.status, 403, 'PLATFORM_ADMIN must not modify PLATFORM_OWNER');

    const selfDeactivate = await api(`/api/platform/users/${owner._id}`, {
      method: 'PATCH',
      body: { status: 'INACTIVE', reason: 'Accidental self-lockout' },
    });
    assert.strictEqual(selfDeactivate.status, 400, 'Self-deactivation must be blocked');

    const lastOwnerDemote = await api(`/api/platform/users/${owner._id}`, {
      method: 'PATCH',
      body: { role: 'PLATFORM_ADMIN', reason: 'Demote last owner' },
    });
    assert.strictEqual(lastOwnerDemote.status, 400, 'Last active Platform Owner cannot be demoted');

    // 5. Session Revocation & Admin MFA Reset
    const sessionsRes = await api(`/api/platform/users/${staffId}/sessions`);
    assert.strictEqual(sessionsRes.status, 200);
    assert.strictEqual(sessionsRes.data.revocationMode, 'ALL_SESSIONS_TOKEN_VERSION');

    const revokeStaffRes = await api(`/api/platform/users/${staffId}/revoke-sessions`, {
      method: 'POST',
      body: { reason: 'Compromised laptop reported' },
    });
    assert.strictEqual(revokeStaffRes.status, 200);

    // Old staff token must now be rejected (401)
    const oldTokenCheck = await api('/api/auth/me', { token: recoveryLogin.data.token });
    assert.strictEqual(oldTokenCheck.status, 401, 'Revoked session token must return 401');

    // Admin MFA reset requires currentPassword
    const badMfaReset = await api(`/api/platform/users/${staffId}/reset-mfa`, {
      method: 'POST',
      body: { currentPassword: 'WrongPassword', reason: 'Lost phone' },
    });
    assert.strictEqual(badMfaReset.status, 403);

    const goodMfaReset = await api(`/api/platform/users/${staffId}/reset-mfa`, {
      method: 'POST',
      body: { currentPassword: 'Password123!', reason: 'Lost phone' },
    });
    assert.strictEqual(goodMfaReset.status, 200);
    assert.strictEqual(goodMfaReset.data.mfaEnabled, false);

    // 6. Security Activity & Audit Log filtering, redaction & CSV export
    const secActivityRes = await api('/api/platform/security-activity?severity=HIGH');
    assert.strictEqual(secActivityRes.status, 200);
    assert(secActivityRes.data.items.length >= 1, 'Should record HIGH severity security activity');

    const auditCsvRes = await api('/api/platform/audit-logs/export-csv');
    assert.strictEqual(auditCsvRes.status, 200);
    assert(auditCsvRes.data.includes('USER_SESSIONS_REVOKED'));

    // 7. Data Retention Dry-Run & Protected Cleanup
    const oldDate = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
    const oldSecurityEvent = await SecurityActivity.create({
      userId: owner._id,
      eventType: 'LOGIN_SUCCESS',
      severity: 'INFO',
      category: 'AUTH',
      summary: 'Old login event eligible for retention cleanup',
      createdAt: oldDate,
    });
    const oldFinancialAudit = await PlatformAuditLog.create({
      actorUserId: owner._id,
      actorRole: 'PLATFORM_OWNER',
      action: 'SAAS_PAYMENT_REFUNDED',
      targetEntity: 'SaasPayment',
      reason: 'Financial evidence must be preserved',
      createdAt: oldDate,
    });
    await BackupRecord.create({
      backupId: 'bkp-latest-protected',
      databaseName: 'gymos_test',
      status: 'VERIFIED',
      storageTarget: 'LOCAL_ENCRYPTED_ARCHIVE',
      createdAt: oldDate,
    });

    const dryRunRes = await api('/api/platform/retention/dry-run', { method: 'POST' });
    assert.strictEqual(dryRunRes.status, 200);
    assert.strictEqual(dryRunRes.data.dryRun, true);

    const blockedExecRes = await api('/api/platform/retention/run', { method: 'POST', body: {} });
    assert.strictEqual(blockedExecRes.status, 403, 'Retention execution must be disabled by default');

    const approvedExecRes = await api('/api/platform/retention/run', {
      method: 'POST',
      body: { confirmExecute: true, reason: 'Isolated test retention verification' },
    });
    assert.strictEqual(approvedExecRes.status, 200, `Retention exec failed: ${JSON.stringify(approvedExecRes.data)}`);

    const stillFinancial = await PlatformAuditLog.findById(oldFinancialAudit._id);
    const deletedOldSecurity = await SecurityActivity.findById(oldSecurityEvent._id);
    const latestBackupStillExists = await BackupRecord.findOne({ backupId: 'bkp-latest-protected' });
    assert(stillFinancial, 'Immutable PlatformAuditLog must be preserved');
    assert(!deletedOldSecurity, 'Expired SecurityActivity event should be cleaned up');
    assert(latestBackupStillExists, 'Latest valid backup record must never be deleted');

    // 8. Distributed Cache Invalidation (Redis unavailable fallback)
    const invRes = await platformConfigCache.publishInvalidation({ type: 'SETTINGS', configVersion: 2 });
    assert.strictEqual(invRes.distributed, false);

    // 9. ARCHIVED Tenant Session Restriction
    const archivedTenant = await Tenant.create({ name: 'Archived Gym', slug: 'archived-gym-p3', status: 'ARCHIVED' });
    const archivedBranch = await Branch.create({ tenantId: archivedTenant._id, name: 'Main', city: 'BLR', code: 'ARC1', isActive: false });
    const archivedUser = await User.create({
      name: 'Archived Owner',
      email: 'archived@gymos.test',
      phone: '9000000399',
      password: 'Password12!',
      role: 'ADMIN',
      tenantId: archivedTenant._id,
      branchId: archivedBranch._id,
      status: 'ACTIVE',
    });
    const archivedToken = generateToken(archivedUser._id, 0, archivedTenant._id);
    const archivedAccess = await api('/api/billing/overview', { token: archivedToken });
    assert.strictEqual(archivedAccess.status, 403);
    assert.strictEqual(archivedAccess.data.code, 'TENANT_ARCHIVED');

    console.log('ALL PHASE 3 SECURITY & GOVERNANCE TESTS PASSED');
  } finally {
    await new Promise((resolve) => apiServer.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('PHASE 3 TEST FAILED:', err);
  process.exit(1);
});
