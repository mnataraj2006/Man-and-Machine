const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');
const { inspectAndMigrateIndexes } = require('../scripts/safeIndexMigration');

const sign = (u, opts = {}) =>
  jwt.sign(
    {
      id: String(u._id),
      role: u.role,
      tenantId: u.tenantId ? String(u.tenantId) : null,
      tokenVersion: opts.tokenVersion ?? u.tokenVersion ?? 0,
      ...(opts.jti !== undefined ? (opts.jti ? { jti: opts.jti } : {}) : { jti: `jti-${u._id}-${Date.now()}` }),
    },
    process.env.JWT_SECRET,
    { expiresIn: opts.expiresIn || '1h' }
  );

async function run() {
  const env = await createTestEnvironment({ name: 'phase3_sec' });
  const app = require('../server');
  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const RevokedToken = require('../models/RevokedToken');
  const Invoice = require('../models/Invoice');
  const FinanceConfig = require('../models/FinanceConfig');
  const financeService = require('../services/financeService');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const api = async (path, token) => {
    const res = await fetch(`${baseUrl}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  try {
    const tenantA = await Tenant.create({ name: 'Sec Gym A', slug: 'sec-gym-a', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Sec Gym B', slug: 'sec-gym-b', status: 'ACTIVE' });
    const suspendedTenant = await Tenant.create({ name: 'Susp Gym', slug: 'susp-gym', status: 'SUSPENDED' });

    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Main A', city: 'Chennai', code: 'SCA', isActive: true });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Main B', city: 'Madurai', code: 'SCB', isActive: true });
    const branchSusp = await Branch.create({ tenantId: suspendedTenant._id, name: 'Susp', city: 'Trichy', code: 'SCS', isActive: true });

    const ownerA = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Owner A', email: 'oa@p3s.test', phone: '9100000011', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });
    const ownerB = await User.create({ tenantId: tenantB._id, branchId: branchB._id, name: 'Owner B', email: 'ob@p3s.test', phone: '9100000012', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });
    const suspUser = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Susp User', email: 'su@p3s.test', phone: '9100000013', password: 'Password123!', role: 'TRAINER', status: 'SUSPENDED' });
    const pendingUser = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Pend User', email: 'pu@p3s.test', phone: '9100000014', password: 'Password123!', role: 'TRAINER', status: 'PENDING_ACTIVATION' });
    const suspTenantOwner = await User.create({ tenantId: suspendedTenant._id, branchId: branchSusp._id, name: 'Susp Tenant Owner', email: 'sto@p3s.test', phone: '9100000015', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });

    // 1. Auth Security Checks
    assert.strictEqual((await api('/api/admin/clients')).status, 401, 'Missing token -> 401');
    assert.strictEqual((await api('/api/admin/clients', 'bad.jwt.token')).status, 401, 'Invalid token -> 401');
    assert.strictEqual((await api('/api/admin/clients', sign(ownerA, { expiresIn: '-10s' }))).status, 401, 'Expired token -> 401');

    const jtiRevoked = 'revoked-jti-test-1';
    await RevokedToken.create({ jti: jtiRevoked, userId: ownerA._id, reason: 'LOGOUT', expiresAt: new Date(Date.now() + 3600000) });
    assert.strictEqual((await api('/api/admin/clients', sign(ownerA, { jti: jtiRevoked }))).status, 401, 'Revoked jti -> 401');

    assert.strictEqual((await api('/api/admin/clients', sign(ownerA, { tokenVersion: 99 }))).status, 401, 'Stale tokenVersion -> 401');
    assert.strictEqual((await api('/api/admin/clients', sign(suspUser))).status, 403, 'Suspended user -> 403');
    assert.strictEqual((await api('/api/admin/clients', sign(pendingUser))).status, 403, 'Pending user -> 403');
    assert.strictEqual((await api('/api/admin/clients', sign(suspTenantOwner))).status, 403, 'Suspended tenant -> 403');

    // Cross-tenant JWT claim mismatch
    const mismatched = jwt.sign({ id: String(ownerA._id), role: ownerA.role, tenantId: String(tenantB._id), tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    assert.strictEqual((await api('/api/admin/clients', mismatched)).status, 401, 'Mismatched tenantId claim -> 401');

    // Concurrent requests with different tenant identities (0 leakage)
    const tokA = sign(ownerA);
    const tokB = sign(ownerB);
    const concurrentRes = await Promise.all([
      api('/api/auth/me', tokA),
      api('/api/auth/me', tokB),
      api('/api/auth/me', tokA),
      api('/api/auth/me', tokB),
    ]);
    assert.strictEqual(String(concurrentRes[0].data.user.tenantId?._id || concurrentRes[0].data.user.tenantId), String(tenantA._id));
    assert.strictEqual(String(concurrentRes[1].data.user.tenantId?._id || concurrentRes[1].data.user.tenantId), String(tenantB._id));
    assert.strictEqual(String(concurrentRes[2].data.user.tenantId?._id || concurrentRes[2].data.user.tenantId), String(tenantA._id));
    assert.strictEqual(String(concurrentRes[3].data.user.tenantId?._id || concurrentRes[3].data.user.tenantId), String(tenantB._id));

    // 2. Safe Index Migration Dry-Run & Apply
    const dryRun = await inspectAndMigrateIndexes({ apply: false });
    assert.strictEqual(dryRun.mode, 'DRY_RUN');
    assert.ok(dryRun.totalModels >= 70);
    assert.strictEqual(dryRun.totalConflicts, 0, 'Zero unique index conflicts');

    const applyRun = await inspectAndMigrateIndexes({ apply: true });
    assert.strictEqual(applyRun.mode, 'APPLY');
    assert.strictEqual(applyRun.totalConflicts, 0);

    // 3. Financial Counter Concurrency (with pre-existing invoice 000001)
    await FinanceConfig.create({ tenantId: tenantA._id, key: 'default', invoiceSettings: { prefix: 'SCA', receiptPrefix: 'RCP' } });
    const year = new Date().getFullYear();
    await Invoice.create({
      tenantId: tenantA._id,
      invoiceNumber: `SCA-SCA-${year}-000001`,
      branchId: branchA._id,
      category: 'PERSONAL_TRAINING',
      description: 'Pre-existing',
      subtotal: 1000,
      totalAmount: 1000,
    });
    const seqNumbers = await Promise.all(
      Array.from({ length: 10 }, () =>
        financeService.generateSequentialNumber({ kind: 'INVOICE', branchId: branchA._id, tenantId: tenantA._id })
      )
    );
    assert.strictEqual(new Set(seqNumbers).size, 10, 'All 10 concurrent invoice numbers must be unique');
    assert.ok(!seqNumbers.includes(`SCA-SCA-${year}-000001`), 'Must not collide with pre-existing 000001');

    console.log('PASS: Phase 3 auth security, tenant concurrency, safe index migration, and financial counter concurrency verified.');
  } finally {
    const passwordService = require('../services/passwordService');
    await passwordService.shutdown();
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('P3 TEST FAIL:', err);
  process.exit(1);
});
