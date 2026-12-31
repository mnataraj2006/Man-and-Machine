const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');

const signToken = (user) =>
  jwt.sign(
    { id: String(user._id), role: user.role, tenantId: String(user.tenantId), tokenVersion: user.tokenVersion ?? 0 },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );

async function run() {
  const env = await createTestEnvironment({ name: 'phase2_pagination' });
  const app = require('../server');
  const { markTestServer } = require('../scripts/testSafetyGuard');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const MembershipPlan = require('../models/MembershipPlan');
  const Membership = require('../models/Membership');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const api = async (path, { token, method = 'GET', body } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  try {
    const tenantA = await Tenant.create({ name: 'Gym Alpha', slug: 'gym-alpha', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Gym Beta', slug: 'gym-beta', status: 'ACTIVE' });
    const SaasPlan = require('../models/SaasPlan');
    const SaasSubscription = require('../models/SaasSubscription');
    const saasPlan = await SaasPlan.create({
      code: 'P2_PAG_PRO',
      name: 'P2 Pagination Pro',
      slug: 'p2-pagination-pro',
      pricing: { monthly: 1499, quarterly: 3999, annual: 14999 },
      enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'MULTI_BRANCH'],
      limits: { maxBranches: -1, maxActiveMembers: -1, maxActiveClients: -1 },
      status: 'PUBLISHED',
    });
    const nowSub = new Date();
    const endSub = new Date(nowSub.getTime() + 86400000 * 30);
    await SaasSubscription.create([
      { tenantId: tenantA._id, planId: saasPlan._id, subscriptionNumber: 'SUB-P2-A', status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: nowSub, currentPeriodEnd: endSub },
      { tenantId: tenantB._id, planId: saasPlan._id, subscriptionNumber: 'SUB-P2-B', status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: nowSub, currentPeriodEnd: endSub },
    ]);
    const branchA1 = await Branch.create({ tenantId: tenantA._id, name: 'Alpha Main', city: 'Chennai', code: 'ALP', isActive: true });
    const branchA2 = await Branch.create({ tenantId: tenantA._id, name: 'Alpha North', city: 'Madurai', code: 'ALN', isActive: true });
    const branchB1 = await Branch.create({ tenantId: tenantB._id, name: 'Beta Main', city: 'Salem', code: 'BET', isActive: true });

    const ownerA = await User.create({ tenantId: tenantA._id, branchId: branchA1._id, name: 'Owner A', email: 'ownera@p2.test', phone: '9100000001', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });
    const ownerB = await User.create({ tenantId: tenantB._id, branchId: branchB1._id, name: 'Owner B', email: 'ownerb@p2.test', phone: '9100000002', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });
    const tokenA = signToken(ownerA);
    const tokenB = signToken(ownerB);

    const planA = await MembershipPlan.create({ tenantId: tenantA._id, name: 'Gold Monthly', planType: 'MONTHLY', durationDays: 30, durationMonths: 1, price: 1500, isActive: true });

    // Create 30 registered clients + 30 walk-in clients in Tenant A (total 60)
    // Plus 5 walk-in clients in Tenant B
    const now = Date.now();
    for (let i = 1; i <= 30; i++) {
      const u = await User.create({
        tenantId: tenantA._id,
        branchId: i % 2 === 0 ? branchA1._id : branchA2._id,
        name: `Reg Member ${String(i).padStart(2, '0')}`,
        email: `reg${i}@p2.test`,
        phone: `980000${String(i).padStart(4, '0')}`,
        password: 'Password123!',
        role: 'CLIENT',
        status: 'ACTIVE',
        createdAt: new Date(now - i * 1000),
      });
      const cp = await ClientProfile.create({
        tenantId: tenantA._id,
        userId: u._id,
        branchId: u.branchId,
        name: u.name,
        email: u.email,
        phone: u.phone,
        clientId: `REG-${String(i).padStart(3, '0')}`,
      });
      await Membership.create({
        tenantId: tenantA._id,
        userId: u._id,
        clientProfileId: cp._id,
        branchId: u.branchId,
        planId: planA._id,
        planName: planA.name,
        status: i <= 15 ? 'ACTIVE' : 'EXPIRED',
        startDate: new Date(now - 20 * 86400000),
        expiryDate: new Date(now + (i <= 15 ? i * 86400000 : -5 * 86400000)),
        finalAmount: 1500,
      });
    }

    for (let i = 1; i <= 30; i++) {
      const cp = await ClientProfile.create({
        tenantId: tenantA._id,
        userId: null,
        branchId: i % 2 === 0 ? branchA1._id : branchA2._id,
        name: `WalkIn Member ${String(i).padStart(2, '0')}`,
        email: `walkin${i}@p2.test`,
        phone: `970000${String(i).padStart(4, '0')}`,
        clientId: `WLK-${String(i).padStart(3, '0')}`,
        joiningDate: new Date(now - (30 + i) * 1000),
      });
      await Membership.create({
        tenantId: tenantA._id,
        clientProfileId: cp._id,
        branchId: cp.branchId,
        planId: planA._id,
        planName: planA.name,
        status: 'ACTIVE',
        startDate: new Date(now - 5 * 86400000),
        expiryDate: new Date(now + 25 * 86400000),
        finalAmount: 1500,
      });
    }

    for (let i = 1; i <= 5; i++) {
      await ClientProfile.create({
        tenantId: tenantB._id,
        userId: null,
        branchId: branchB1._id,
        name: `Beta Secret ${i}`,
        email: `beta${i}@p2.test`,
        phone: `960000${String(i).padStart(4, '0')}`,
        clientId: `BET-${i}`,
      });
    }

    // 1. Unauthorized access rejected
    const unauth = await api('/api/admin/clients');
    assert.strictEqual(unauth.status, 401);

    // 2. Default pagination (25) & combined count = 60
    const defRes = await api('/api/admin/clients', { token: tokenA });
    assert.strictEqual(defRes.status, 200);
    assert.strictEqual(defRes.data.total, 60);
    assert.strictEqual(defRes.data.limit, 25);
    assert.strictEqual(defRes.data.clients.length, 25);
    assert.strictEqual(defRes.data.totalPages, 3);
    assert.strictEqual(defRes.data.hasNextPage, true);

    // 3. Max limit enforcement (limit=500 clamped to 100) & negative/zero normalization
    const clampRes = await api('/api/admin/clients?page=-5&limit=500&sortBy=__proto__', { token: tokenA });
    assert.strictEqual(clampRes.status, 200);
    assert.strictEqual(clampRes.data.page, 1);
    assert.strictEqual(clampRes.data.limit, 100);
    assert.strictEqual(clampRes.data.clients.length, 60);

    const zeroLimit = await api('/api/admin/clients?limit=0', { token: tokenA });
    assert.strictEqual(zeroLimit.status, 200);
    assert.ok(zeroLimit.data.limit >= 1 && zeroLimit.data.limit <= 25);

    // 4. Multi-page traversal (page 1, 2, 3 at limit=25) -> 0 duplicates, 60 unique IDs
    const p1 = await api('/api/admin/clients?page=1&limit=25', { token: tokenA });
    const p2 = await api('/api/admin/clients?page=2&limit=25', { token: tokenA });
    const p3 = await api('/api/admin/clients?page=3&limit=25', { token: tokenA });
    assert.strictEqual(p1.data.clients.length, 25);
    assert.strictEqual(p2.data.clients.length, 25);
    assert.strictEqual(p3.data.clients.length, 10);
    assert.strictEqual(p3.data.hasNextPage, false);
    const allIds = [...p1.data.clients, ...p2.data.clients, ...p3.data.clients].map((c) => String(c.id));
    assert.strictEqual(new Set(allIds).size, 60, 'Must have 60 unique IDs across all 3 pages with 0 duplicates');

    // 5. Search across full dataset (find WalkIn Member 29 which is on page 3)
    const searchRes = await api('/api/admin/clients?search=WalkIn%20Member%2029&limit=25', { token: tokenA });
    assert.strictEqual(searchRes.status, 200);
    assert.strictEqual(searchRes.data.total, 1);
    assert.strictEqual(searchRes.data.clients[0].name, 'WalkIn Member 29');

    // 6. Empty result handling
    const emptyRes = await api('/api/admin/clients?search=NON_EXISTENT_XYZ_999', { token: tokenA });
    assert.strictEqual(emptyRes.status, 200);
    assert.strictEqual(emptyRes.data.total, 0);
    assert.strictEqual(emptyRes.data.clients.length, 0);

    // 7. Cross-tenant isolation (Tenant B sees only its 5 walk-in clients, never Tenant A's 60)
    const tenantBRes = await api('/api/admin/clients?limit=25', { token: tokenB });
    assert.strictEqual(tenantBRes.status, 200);
    assert.strictEqual(tenantBRes.data.total, 5);
    assert.ok(tenantBRes.data.clients.every((c) => c.name.startsWith('Beta Secret')));

    // 8. Memberships pagination & filtering
    const memPage1 = await api('/api/admin/memberships?page=1&limit=20&status=ACTIVE', { token: tokenA });
    assert.strictEqual(memPage1.status, 200);
    assert.strictEqual(memPage1.data.total, 45); // 15 reg + 30 walk-in
    assert.strictEqual(memPage1.data.memberships.length, 20);
    assert.strictEqual(memPage1.data.totalPages, 3);

    const memExp7 = await api('/api/admin/memberships?expiringSoon=7&limit=25', { token: tokenA });
    assert.strictEqual(memExp7.status, 200);
    assert.strictEqual(memExp7.data.total, 7);

    console.log('PASS: Phase 2 pagination, combined client/walk-in paging, clamping, search, membership filtering, and tenant isolation verified.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
