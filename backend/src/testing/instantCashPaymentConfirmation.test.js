/**
 * Targeted Verification Suite for Instant Cash Payment Confirmation.
 * Tests full cash, partial cash, pay later, dues collection, legacy pending cash reconciliation,
 * idempotency/duplicate prevention, UPI regression, and audit trail preservation.
 */

const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'instant_cash_confirm' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const MembershipPlan = require('../models/MembershipPlan');
  const ClientProfile = require('../models/ClientProfile');
  const Membership = require('../models/Membership');
  const Invoice = require('../models/Invoice');
  const Payment = require('../models/Payment');
  const financeService = require('../services/financeService');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const signToken = (u) =>
    jwt.sign(
      { id: String(u._id), role: u.role, tenantId: String(u.tenantId), tokenVersion: u.tokenVersion || 0 },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

  const api = async (path, { method = 'GET', token, body, headers = {} } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  try {
    const saasPlan = await SaasPlan.create({
      name: 'Cash Test Plan',
      code: 'CASH_TEST_PLAN',
      pricing: { monthly: 1000, quarterly: 2800, annual: 10000 },
      enabledFeatures: ['MEMBER_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'FINANCIAL_ANALYTICS', 'CLIENT_LOGIN'],
      limits: { maxMembers: 1000, maxBranches: 5, maxDevices: 5, maxEmployees: 20 },
    });
    const tenant = await Tenant.create({
      name: 'Instant Cash Gym',
      slug: `instant-cash-${Date.now()}`,
      status: 'ACTIVE',
      saasPlanId: saasPlan._id,
    });
    await SaasSubscription.create({
      subscriptionNumber: `SUB-CASH-${Date.now()}`,
      tenantId: tenant._id,
      planId: saasPlan._id,
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    });
    const branch = await Branch.create({
      tenantId: tenant._id,
      name: 'Main Cash Branch',
      city: 'Chennai',
      code: 'MCB',
      isActive: true,
    });
    const admin = await User.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Desk Admin',
      email: 'desk@cashgym.local',
      phone: '9000011111',
      password: 'Password@123',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    const trainer = await User.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Trainer Only',
      email: 'trainer@cashgym.local',
      phone: '9000011112',
      password: 'Password@123',
      role: 'TRAINER',
      status: 'ACTIVE',
    });
    const plan = await MembershipPlan.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Monthly Gold',
      durationDays: 30,
      price: 2000,
      isActive: true,
    });

    const adminToken = signToken(admin);
    const trainerToken = signToken(trainer);

    // 1. Full CASH payment during new member membership assignment -> instant PAID & ACTIVE
    const c1 = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Cash Member 1',
      phone: '9111100001',
    });
    const fullCashRes = await api('/api/admin/memberships', {
      method: 'POST',
      token: adminToken,
      body: {
        clientProfileId: String(c1._id),
        branchId: String(branch._id),
        planId: String(plan._id),
        durationDays: 30,
        amount: 2000,
        paidAmount: 2000,
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
      },
      headers: { 'Idempotency-Key': 'cash-full-key-1' },
    });
    assert.equal(fullCashRes.status, 201, `Expected 201, got ${fullCashRes.status}: ${JSON.stringify(fullCashRes.data)}`);
    assert.equal(fullCashRes.data.membership.status, 'ACTIVE');
    assert.equal(fullCashRes.data.membership.paymentStatus, 'PAID');
    assert.equal(fullCashRes.data.membership.paidAmount, 2000);
    assert.equal(fullCashRes.data.membership.outstandingAmount, 0);
    assert.equal(fullCashRes.data.payment.status, 'PAID');
    assert.equal(fullCashRes.data.payment.paymentMethod, 'CASH');
    assert.ok(fullCashRes.data.payment.receiptNumber, 'Receipt number must be generated immediately');
    assert.equal(fullCashRes.data.invoice.status, 'PAID');
    assert.equal(fullCashRes.data.invoice.balanceAmount, 0);
    assert.equal(String(fullCashRes.data.payment.createdBy), String(admin._id));
    console.log('PASS: 1. Full CASH payment confirms instantly with PAID, ACTIVE, invoice & receipt');

    // 2. Duplicate submission prevented via idempotency key
    const dupRes = await api('/api/admin/memberships', {
      method: 'POST',
      token: adminToken,
      body: {
        clientProfileId: String(c1._id),
        branchId: String(branch._id),
        planId: String(plan._id),
        durationDays: 30,
        amount: 2000,
        paidAmount: 2000,
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
      },
      headers: { 'Idempotency-Key': 'cash-full-key-1' },
    });
    assert.equal(dupRes.status, 200);
    assert.equal(dupRes.data.success, true);
    const c1Payments = await Payment.countDocuments({ tenantId: tenant._id, clientProfileId: c1._id });
    assert.equal(c1Payments, 1);
    console.log('PASS: 2. Duplicate cash submission prevented');

    // 3. Partial CASH payment -> only received amount marked PAID, balance remains outstanding
    const c2 = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Partial Cash Member',
      phone: '9111100002',
    });
    const partialRes = await api('/api/admin/memberships', {
      method: 'POST',
      token: adminToken,
      body: {
        clientProfileId: String(c2._id),
        branchId: String(branch._id),
        planId: String(plan._id),
        durationDays: 30,
        amount: 2000,
        paidAmount: 800,
        paymentMethod: 'CASH',
        paymentStatus: 'PARTIAL',
      },
    });
    assert.equal(partialRes.status, 201);
    assert.equal(partialRes.data.membership.paymentStatus, 'PARTIAL');
    assert.equal(partialRes.data.membership.paidAmount, 800);
    assert.equal(partialRes.data.membership.outstandingAmount, 1200);
    assert.equal(partialRes.data.payment.status, 'PAID');
    assert.equal(partialRes.data.payment.amount, 800);
    assert.equal(partialRes.data.invoice.status, 'PARTIALLY_PAID');
    assert.equal(partialRes.data.invoice.balanceAmount, 1200);
    console.log('PASS: 3. Partial CASH payment records exact received amount and balance');

    // 4. Outstanding dues collection in CASH -> settles balance and activates membership
    const settleRes = await api(`/api/admin/invoices/${partialRes.data.invoice._id}/record-payment`, {
      method: 'POST',
      token: adminToken,
      body: {
        amount: 1200,
        paymentMethod: 'CASH',
      },
    });
    assert.equal(settleRes.status, 201, `Expected 201, got ${settleRes.status}: ${JSON.stringify(settleRes.data)}`);
    assert.equal(settleRes.data.invoice.status, 'PAID');
    assert.equal(settleRes.data.invoice.balanceAmount, 0);
    const updatedMem = await Membership.findById(partialRes.data.membership._id).lean();
    assert.equal(updatedMem.status, 'ACTIVE');
    console.log('PASS: 4. Outstanding dues CASH collection settles invoice and activates membership');

    // 5. Pay Later (PENDING) -> no fake payment created
    const c3 = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Pay Later Member',
      phone: '9111100003',
    });
    const payLaterRes = await api('/api/admin/memberships', {
      method: 'POST',
      token: adminToken,
      body: {
        clientProfileId: String(c3._id),
        branchId: String(branch._id),
        planId: String(plan._id),
        durationDays: 30,
        amount: 2000,
        paymentMethod: 'CASH',
        paymentStatus: 'PENDING',
      },
    });
    assert.equal(payLaterRes.status, 201);
    assert.equal(payLaterRes.data.membership.status, 'PENDING_PAYMENT');
    assert.equal(payLaterRes.data.membership.paymentStatus, 'UNPAID');
    assert.equal(payLaterRes.data.payment, null);
    console.log('PASS: 5. Pay Later creates PENDING_PAYMENT membership with no fake payment');

    // 6. UPI regression check
    const c4 = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'UPI Member',
      phone: '9111100004',
    });
    const upiRes = await api('/api/admin/memberships', {
      method: 'POST',
      token: adminToken,
      body: {
        clientProfileId: String(c4._id),
        branchId: String(branch._id),
        planId: String(plan._id),
        durationDays: 30,
        amount: 2000,
        paidAmount: 2000,
        paymentMethod: 'UPI',
        paymentStatus: 'PAID',
      },
    });
    assert.equal(upiRes.status, 201);
    assert.equal(upiRes.data.membership.status, 'ACTIVE');
    assert.equal(upiRes.data.payment.paymentMethod, 'UPI');
    assert.equal(upiRes.data.payment.status, 'PAID');
    console.log('PASS: 6. UPI payment workflow unaffected');

    // 7. Unauthorized user (TRAINER) cannot confirm cash membership payment
    const unauthRes = await api('/api/admin/memberships', {
      method: 'POST',
      token: trainerToken,
      body: {
        clientProfileId: String(c4._id),
        branchId: String(branch._id),
        planId: String(plan._id),
        durationDays: 30,
        amount: 2000,
        paidAmount: 2000,
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
      },
    });
    assert.equal(unauthRes.status, 403);
    console.log('PASS: 7. Unauthorized role blocked from cash membership payment');

    // 8. Legacy PENDING_APPROVAL cash payment remains reconcilable
    const legacyPay = await Payment.create({
      tenantId: tenant._id,
      branchId: branch._id,
      clientProfileId: c3._id,
      membershipId: payLaterRes.data.membership._id,
      invoiceId: payLaterRes.data.invoice._id,
      transactionId: `CSH-LEGACY-${Date.now()}`,
      amount: 2000,
      paymentMethod: 'CASH',
      status: 'PENDING_APPROVAL',
      description: 'Legacy pending cash payment',
      date: new Date(),
    });
    const reconciled = await financeService.approveCashPayment(legacyPay._id, admin, {
      notes: 'Legacy cash receipt verified',
    });
    assert.equal(reconciled.payment.status, 'PAID');
    assert.ok(reconciled.payment.receiptNumber);
    const invAfter = await Invoice.findById(payLaterRes.data.invoice._id).lean();
    assert.equal(invAfter.status, 'PAID');
    console.log('PASS: 8. Legacy PENDING_APPROVAL cash payment remains reconcilable');

    console.log('\nALL 8 INSTANT CASH PAYMENT CONFIRMATION TESTS PASSED.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
  process.exit(0);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
