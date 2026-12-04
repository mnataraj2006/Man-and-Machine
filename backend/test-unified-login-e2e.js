const assert = require('assert');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_unified_login_secret';

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const CustomRole = require('./src/models/CustomRole');
const PlatformAuditLog = require('./src/models/PlatformAuditLog');
const { generateTotpCode } = require('./src/utils/totpMfa');
const { runWithSystemTenantContext } = require('./src/utils/tenantContext');

async function reqJson(baseUrl, method, path, body = null, token = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    let passed = 0;
    const check = async (name, fn) => {
      await fn();
      passed += 1;
      console.log(`PASS [${passed}]: ${name}`);
    };

    const tenantA = await Tenant.create({
      name: 'Unified Alpha Gym',
      slug: 'unified-alpha',
      status: 'ACTIVE',
    });
    const tenantB = await Tenant.create({
      name: 'Unified Beta Gym',
      slug: 'unified-beta',
      status: 'ACTIVE',
    });
    const branchA = await Branch.create({
      tenantId: tenantA._id,
      name: 'Alpha Main',
      city: 'Chennai',
      code: 'ALP1',
      isActive: true,
    });
    const branchB = await Branch.create({
      tenantId: tenantB._id,
      name: 'Beta Main',
      city: 'Coimbatore',
      code: 'BET1',
      isActive: true,
    });

    const password = 'Password@123';
    const platformRoles = [
      'PLATFORM_OWNER',
      'PLATFORM_ADMIN',
      'PLATFORM_SUPPORT',
      'PLATFORM_FINANCE',
      'PLATFORM_TECHNICAL_SUPPORT',
    ];
    const tenantRoles = [
      'GYM_OWNER',
      'GYM_ADMIN',
      'ADMIN',
      'BRANCH_MANAGER',
      'RECEPTIONIST',
      'ACCOUNTANT',
      'EMPLOYEE',
      'TRAINER',
      'CLIENT',
    ];

    for (const r of platformRoles) {
      await User.create({
        name: `User ${r}`,
        email: `${r.toLowerCase()}@manandmachine.test`,
        phone: '9876543210',
        password,
        role: r,
        status: 'ACTIVE',
        tenantId: null,
        branchId: null,
      });
    }

    for (const r of tenantRoles) {
      await User.create({
        name: `User ${r}`,
        email: `${r.toLowerCase()}@alpha.test`,
        phone: '9876543210',
        password,
        role: r,
        status: 'ACTIVE',
        tenantId: tenantA._id,
        branchId: ['GYM_OWNER', 'ADMIN', 'GYM_ADMIN'].includes(r) ? null : branchA._id,
      });
    }

    let financeCustomRole;
    await runWithSystemTenantContext(tenantA._id, 'unified-login-test', async () => {
      financeCustomRole = await CustomRole.create({
        tenantId: tenantA._id,
        name: 'Audit Finance Clerk',
        permissions: ['payments.read', 'invoices.read'],
        isActive: true,
      });
    });

    await User.create({
      name: 'Custom Role User',
      email: 'customrole@alpha.test',
      phone: '9876543211',
      password,
      role: 'EMPLOYEE',
      customRoleId: financeCustomRole._id,
      status: 'ACTIVE',
      tenantId: tenantA._id,
      branchId: branchA._id,
    });

    await User.create({
      name: 'Suspended Platform',
      email: 'suspended.platform@manandmachine.test',
      phone: '9876543212',
      password,
      role: 'PLATFORM_SUPPORT',
      status: 'SUSPENDED',
      tenantId: null,
      branchId: null,
    });

    await User.create({
      name: 'Suspended Tenant User',
      email: 'suspended.tenant@alpha.test',
      phone: '9876543213',
      password,
      role: 'ADMIN',
      status: 'SUSPENDED',
      tenantId: tenantA._id,
      branchId: null,
    });

    await User.create({
      name: 'Beta Admin',
      email: 'admin@beta.test',
      phone: '9876543214',
      password,
      role: 'ADMIN',
      status: 'ACTIVE',
      tenantId: tenantB._id,
      branchId: null,
    });

    await check('1. Unified /api/auth/login authenticates all 5 platform roles & logs PLATFORM_LOGIN audit', async () => {
      for (const r of platformRoles) {
        const res = await reqJson(baseUrl, 'POST', '/api/auth/login', {
          email: `${r.toLowerCase()}@manandmachine.test`,
          password,
        });
        assert.strictEqual(res.status, 200, `Expected 200 for ${r}, got ${res.status}`);
        assert.strictEqual(res.data.user.role, r);
        assert.strictEqual(res.data.user.tenantId, null);
        assert.ok(Array.isArray(res.data.user.permissions) && res.data.user.permissions.includes('VIEW_DASHBOARD'));
        assert.ok(res.data.token);

        const platMe = await reqJson(baseUrl, 'GET', '/api/platform/auth/me', null, res.data.token);
        assert.strictEqual(platMe.status, 200);
        assert.strictEqual(platMe.data.user.role, r);
      }

      const auditCount = await PlatformAuditLog.countDocuments({ action: 'PLATFORM_LOGIN' });
      assert.strictEqual(auditCount, platformRoles.length);
    });

    await check('2. Unified /api/auth/login authenticates all 9 tenant roles + custom role permissions', async () => {
      for (const r of tenantRoles) {
        const res = await reqJson(baseUrl, 'POST', '/api/auth/login', {
          email: `${r.toLowerCase()}@alpha.test`,
          password,
        });
        assert.strictEqual(res.status, 200, `Expected 200 for ${r}, got ${res.status}`);
        assert.strictEqual(res.data.user.role, r);
        assert.strictEqual(res.data.user.tenantId, String(tenantA._id));
        assert.ok(Array.isArray(res.data.user.effectivePermissions));

        // Ensure NO tenant role can access /api/platform/dashboard
        const platDenied = await reqJson(baseUrl, 'GET', '/api/platform/dashboard', null, res.data.token);
        assert.strictEqual(platDenied.status, 403, `Tenant role ${r} must be denied /api/platform/dashboard`);
      }

      // CustomRole user receives customRole & effectivePermissions and can access authorized admin dashboard
      const customRes = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'customrole@alpha.test',
        password,
      });
      assert.strictEqual(customRes.status, 200);
      assert.strictEqual(customRes.data.user.customRole.name, 'Audit Finance Clerk');
      assert.ok(customRes.data.user.effectivePermissions.includes('payments.read'));
      assert.ok(customRes.data.user.effectivePermissions.includes('invoices.read'));

      const adminDash = await reqJson(baseUrl, 'GET', '/api/admin/dashboard', null, customRes.data.token);
      assert.strictEqual(adminDash.status, 200);

      // CustomRole user is still denied branches.manage (403 PERMISSION_DENIED)
      const branchCreate = await reqJson(
        baseUrl,
        'POST',
        '/api/admin/branches',
        { name: 'Unauthorized', city: 'Chennai', code: 'UN1' },
        customRes.data.token
      );
      assert.strictEqual(branchCreate.status, 403);
    });

    await check('3. Platform MFA challenge & single-use recovery code work via unified /api/auth/login and /api/platform/auth/login', async () => {
      const login1 = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'platform_owner@manandmachine.test',
        password,
      });
      const enroll = await reqJson(baseUrl, 'POST', '/api/auth/mfa/enroll', {}, login1.data.token);
      assert.strictEqual(enroll.status, 200);
      const totp = generateTotpCode(enroll.data.secret);
      const verify = await reqJson(baseUrl, 'POST', '/api/auth/mfa/verify', { code: totp }, login1.data.token);
      assert.strictEqual(verify.status, 200);

      // Missing MFA -> 401 MFA_REQUIRED
      const noMfa = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'platform_owner@manandmachine.test',
        password,
      });
      assert.strictEqual(noMfa.status, 401);
      assert.strictEqual(noMfa.data.code, 'MFA_REQUIRED');

      // Also enforced on /api/platform/auth/login
      const platNoMfa = await reqJson(baseUrl, 'POST', '/api/platform/auth/login', {
        email: 'platform_owner@manandmachine.test',
        password,
      });
      assert.strictEqual(platNoMfa.status, 401);
      assert.strictEqual(platNoMfa.data.code, 'MFA_REQUIRED');

      // Valid TOTP succeeds
      const withMfa = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'platform_owner@manandmachine.test',
        password,
        mfaCode: generateTotpCode(enroll.data.secret),
      });
      assert.strictEqual(withMfa.status, 200);

      // Single-use recovery code succeeds once, fails on replay
      const rec1 = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'platform_owner@manandmachine.test',
        password,
        recoveryCode: enroll.data.recoveryCodes[0],
      });
      assert.strictEqual(rec1.status, 200);

      const rec2 = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'platform_owner@manandmachine.test',
        password,
        recoveryCode: enroll.data.recoveryCodes[0],
      });
      assert.strictEqual(rec2.status, 401);
      assert.strictEqual(rec2.data.code, 'MFA_REQUIRED');
    });

    await check('4. Suspended accounts, invalid credentials, expired tokens, and platform non-disclosure', async () => {
      // Wrong password on suspended platform account must NOT expose existence or suspension
      const badPassSusp = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'suspended.platform@manandmachine.test',
        password: 'WrongPassword@999',
      });
      assert.strictEqual(badPassSusp.status, 401);
      assert.strictEqual(badPassSusp.data.message, 'Invalid email or password.');

      // Correct password on suspended platform account returns neutral 403 without exposing platform role
      const okPassSuspPlat = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'suspended.platform@manandmachine.test',
        password,
      });
      assert.strictEqual(okPassSuspPlat.status, 403);
      assert.ok(!/platform/i.test(okPassSuspPlat.data.message));

      const okPassSuspTenant = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'suspended.tenant@alpha.test',
        password,
      });
      assert.strictEqual(okPassSuspTenant.status, 403);

      // Expired JWT rejected with 401
      const expiredToken = jwt.sign(
        { id: String((await User.findOne({ email: 'admin@alpha.test' }))._id), tokenVersion: 0, jti: 'expired-jti' },
        process.env.JWT_SECRET,
        { algorithm: 'HS256', expiresIn: -10 }
      );
      const expRes = await reqJson(baseUrl, 'GET', '/api/auth/me', null, expiredToken);
      assert.strictEqual(expRes.status, 401);
    });

    await check('5. Tenant-specific login compatibility & cross-tenant isolation', async () => {
      const okTenantSlug = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'admin@alpha.test',
        password,
        tenantSlug: 'unified-alpha',
      });
      assert.strictEqual(okTenantSlug.status, 200);

      // Tenant B user cannot log in via Tenant A slug
      const crossTenant = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'admin@beta.test',
        password,
        tenantSlug: 'unified-alpha',
      });
      assert.strictEqual(crossTenant.status, 401);

      // Platform user cannot log in via tenantSlug & error does not reveal platform account
      const platOnTenant = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'platform_admin@manandmachine.test',
        password,
        tenantSlug: 'unified-alpha',
      });
      assert.strictEqual(platOnTenant.status, 401);
      assert.ok(!/platform/i.test(platOnTenant.data.message));
    });

    await check('6. Logout revokes JWT token immediately', async () => {
      const loginRes = await reqJson(baseUrl, 'POST', '/api/auth/login', {
        email: 'platform_admin@manandmachine.test',
        password,
      });
      assert.strictEqual(loginRes.status, 200);
      const tok = loginRes.data.token;

      const meBefore = await reqJson(baseUrl, 'GET', '/api/auth/me', null, tok);
      assert.strictEqual(meBefore.status, 200);

      const logoutRes = await reqJson(baseUrl, 'POST', '/api/auth/logout', {}, tok);
      assert.strictEqual(logoutRes.status, 200);

      const meAfter = await reqJson(baseUrl, 'GET', '/api/auth/me', null, tok);
      assert.strictEqual(meAfter.status, 401);

      const platAfter = await reqJson(baseUrl, 'GET', '/api/platform/dashboard', null, tok);
      assert.strictEqual(platAfter.status, 401);
    });

    console.log(`\nALL ${passed} UNIFIED LOGIN E2E CHECKS PASSED!`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongod.stop();
  }
})();
