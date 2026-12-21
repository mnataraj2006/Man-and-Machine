const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'final_p0_security_regressions' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const ClientProfile = require('../models/ClientProfile');
  const MembershipPlan = require('../models/MembershipPlan');
  const Invoice = require('../models/Invoice');
  const Payment = require('../models/Payment');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricEnrollment = require('../models/BiometricEnrollment');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const signToken = (user) =>
    jwt.sign(
      { id: user._id, role: user.role, tenantId: user.tenantId, tokenVersion: user.tokenVersion ?? 0 },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

  const api = async (path, { method = 'GET', token, body } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  try {
    await Promise.all([
      Tenant.init(),
      Branch.init(),
      User.init(),
      ClientProfile.init(),
      MembershipPlan.init(),
      Invoice.init(),
      Payment.init(),
      BiometricDevice.init(),
      BiometricEnrollment.init(),
    ]);

    const saasPlan = await SaasPlan.create({
      code: 'P0_PRO',
      name: 'P0 Pro',
      slug: 'p0-pro',
      pricing: { monthly: 2999, quarterly: 8499, annual: 29990 },
      enabledFeatures: [
        'GYM_ADMINISTRATION',
        'CLIENT_MANAGEMENT',
        'MEMBERSHIP_MANAGEMENT',
        'FINANCE_MANAGEMENT',
        'FINANCIAL_ANALYTICS',
        'BIOMETRIC_INTEGRATION',
        'BIOMETRIC_ACCESS',
        'MULTI_BRANCH',
      ],
      limits: { maxBranches: -1, maxActiveClients: -1, maxDevices: -1, maxEmployees: -1 },
      isActive: true,
    });

    const tenantA = await Tenant.create({ name: 'Tenant A', slug: 'tenant-a-p0', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Tenant B', slug: 'tenant-b-p0', status: 'ACTIVE' });

    await SaasSubscription.create([
      {
        tenantId: tenantA._id,
        planId: saasPlan._id,
        subscriptionNumber: 'SUB-P0-A',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
      },
      {
        tenantId: tenantB._id,
        planId: saasPlan._id,
        subscriptionNumber: 'SUB-P0-B',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
      },
    ]);

    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Branch A', city: 'Chennai', code: 'BRA', isActive: true });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Branch B', city: 'Madurai', code: 'BRB', isActive: true });

    const ownerA = await User.create({
      tenantId: tenantA._id,
      branchId: null,
      name: 'Owner A',
      email: 'ownera-p0@test.com',
      phone: '9000002001',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    const recepA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Recep A',
      email: 'recepa-p0@test.com',
      phone: '9000002002',
      password: 'Password123!',
      role: 'RECEPTIONIST',
      status: 'ACTIVE',
    });
    const ownerB = await User.create({
      tenantId: tenantB._id,
      branchId: null,
      name: 'Owner B',
      email: 'ownerb-p0@test.com',
      phone: '9000002003',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });

    const tokenA = signToken(ownerA);
    const recepAToken = signToken(recepA);
    const tokenB = signToken(ownerB);

    const clientB = await ClientProfile.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      name: 'Client B',
      phone: '9000002100',
      clientId: '2001',
      status: 'ACTIVE',
    });
    const clientA = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Client A',
      phone: '9000002101',
      clientId: '1001',
      status: 'ACTIVE',
    });
    const userA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Client A User',
      email: 'clienta-p0@test.com',
      phone: '9000002101',
      password: 'Password123!',
      role: 'CLIENT',
      status: 'ACTIVE',
    });

    // P0 #1: Cross-tenant biometric enrollment lookup must return 403
    const deviceB = await BiometricDevice.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      deviceId: 1,
      deviceName: 'Device B',
      serialNumber: 'P0DEVB001',
      isActive: true,
    });
    const enrollmentB = await BiometricEnrollment.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      deviceId: deviceB._id,
      clientProfileId: clientB._id,
      biometricUserId: '2001',
      enrollmentStatus: 'PENDING_CAPTURE',
    });
    const p0bio = await api(`/api/biometric/enrollments/${enrollmentB._id}`, { token: tokenA });
    assert.ok([403, 404].includes(p0bio.status), `Expected 403/404 for cross-tenant enrollment lookup, got ${p0bio.status}`);
    console.log(`PASS: P0-1 Cross-tenant biometric enrollment access blocked (${p0bio.status})`);

    // P0 #2: Cross-tenant membership plan branch assignment must return 403
    const p0planCreate = await api('/api/admin/membership-plans', {
      method: 'POST',
      token: tokenA,
      body: {
        name: 'Cross Tenant Plan',
        durationDays: 30,
        branchPricing: [{ branchId: branchB._id, isAvailable: true, basePrice: 1000, joiningFee: 0 }],
      },
    });
    assert.ok([403, 404].includes(p0planCreate.status), `Expected 403/404 for cross-tenant plan branchPricing create, got ${p0planCreate.status}`);

    const planA = await MembershipPlan.create({
      tenantId: tenantA._id,
      name: 'Valid Plan A',
      durationDays: 30,
      price: 1000,
      branchPricing: [{ branchId: branchA._id, isAvailable: true, basePrice: 1000, joiningFee: 0, finalPrice: 1000 }],
      isActive: true,
    });
    const p0planUpdate = await api(`/api/admin/membership-plans/${planA._id}`, {
      method: 'PUT',
      token: tokenA,
      body: {
        branchPricing: [{ branchId: branchB._id, isAvailable: true, basePrice: 1000, joiningFee: 0 }],
      },
    });
    assert.ok([403, 404].includes(p0planUpdate.status), `Expected 403/404 for cross-tenant plan branchPricing update, got ${p0planUpdate.status}`);
    console.log(`PASS: P0-2 Cross-tenant membership plan branch assignment blocked (${p0planCreate.status}/${p0planUpdate.status})`);

    // P0 #3: Cross-tenant branch management last-branch guard must be tenant-scoped
    const p0toggleLast = await api(`/api/admin/branches/${branchA._id}/toggle`, {
      method: 'PUT',
      token: tokenA,
    });
    assert.strictEqual(p0toggleLast.status, 400, `Expected 400 when deactivating tenant A's only active branch (even though tenant B has an active branch), got ${p0toggleLast.status}`);
    const p0deleteLast = await api(`/api/admin/branches/${branchA._id}`, {
      method: 'DELETE',
      token: tokenA,
    });
    assert.strictEqual(p0deleteLast.status, 400, `Expected 400 when deleting tenant A's last branch (even though tenant B has a branch), got ${p0deleteLast.status}`);
    console.log('PASS: P0-3 Cross-tenant branch last-branch guards enforced (400)');

    // P0 #4: Stale employee JWT must be rejected immediately after role change
    const beforeChange = await api('/api/admin/branches', { token: recepAToken });
    assert.strictEqual(beforeChange.status, 200, 'Expected receptionist token to work before role change');
    const roleChange = await api(`/api/admin/staff-access/${recepA._id}/role`, {
      method: 'PATCH',
      token: tokenA,
      body: { role: 'BRANCH_MANAGER' },
    });
    assert.strictEqual(roleChange.status, 200, `Expected 200 on role change, got ${roleChange.status}`);
    const afterChange = await api('/api/admin/branches', { token: recepAToken });
    assert.strictEqual(afterChange.status, 401, `Expected 401 for stale JWT after role change, got ${afterChange.status}`);
    console.log('PASS: P0-4 Stale employee JWT immediately revoked on role change (401)');

    // P0 #5: Cross-tenant payment status modification must return 403
    const paymentB = await Payment.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      clientProfileId: clientB._id,
      transactionId: 'P0-TXN-B-1',
      amount: 1500,
      description: 'Beta Payment',
      paymentMethod: 'CASH',
      status: 'PAID',
      date: new Date(),
    });
    const p0payCross = await api(`/api/admin/payments/${paymentB._id}/status`, {
      method: 'PUT',
      token: tokenA,
      body: { status: 'REFUNDED' },
    });
    assert.ok([403, 404].includes(p0payCross.status), `Expected 403/404 for cross-tenant payment status update, got ${p0payCross.status}`);
    console.log(`PASS: P0-5 Cross-tenant payment status modification blocked (${p0payCross.status})`);

    // P0 #6: Negative and NaN payment amounts must return 400
    const p0negOffline = await api('/api/admin/payments/offline', {
      method: 'POST',
      token: tokenA,
      body: { userId: userA._id, branchId: branchA._id, amount: -500, description: 'Invalid negative' },
    });
    assert.strictEqual(p0negOffline.status, 400, `Expected 400 for negative offline payment, got ${p0negOffline.status}`);

    const invoiceA = await Invoice.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientId: userA._id,
      clientProfileId: clientA._id,
      invoiceNumber: 'INV-P0-001',
      category: 'MEMBERSHIP_PURCHASE',
      description: 'Test Invoice',
      subtotal: 1000,
      totalAmount: 1000,
      paidAmount: 0,
      balanceAmount: 1000,
      status: 'PENDING',
      invoiceDate: new Date(),
    });
    const p0negInv = await api(`/api/admin/invoices/${invoiceA._id}/record-payment`, {
      method: 'POST',
      token: tokenA,
      body: { amount: -100, paymentMethod: 'CASH' },
    });
    assert.strictEqual(p0negInv.status, 400, `Expected 400 for negative invoice payment, got ${p0negInv.status}`);
    const p0nanInv = await api(`/api/admin/invoices/${invoiceA._id}/record-payment`, {
      method: 'POST',
      token: tokenA,
      body: { amount: 'abc', paymentMethod: 'CASH' },
    });
    assert.strictEqual(p0nanInv.status, 400, `Expected 400 for NaN invoice payment, got ${p0nanInv.status}`);
    console.log('PASS: P0-6 Negative and NaN payment amounts blocked (400)');

    console.log('\nALL 6 P0 SECURITY REGRESSION TESTS PASSED.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('finalP0SecurityRegressions.test.js failed:', err);
  process.exit(1);
});
