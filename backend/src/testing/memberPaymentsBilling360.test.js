const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const { computeMemberBillingSummary } = require('../services/membershipFinancialService');

  // -------------------------------------------------------------------------
  // 1. Authoritative billing calculation unit tests
  // -------------------------------------------------------------------------
  console.log('1. Testing computeMemberBillingSummary calculations...');

  // 1a. Fully paid ₹3,600 membership (no contradiction!)
  {
    const summary = computeMemberBillingSummary({
      memberships: [
        { _id: 'ms1', status: 'ACTIVE', basePrice: 3600, finalAmount: 3600, amount: 3600, paidAmount: 0, feeStatus: 'RECORDED' },
      ],
      invoices: [
        { _id: 'inv1', membershipId: 'ms1', totalAmount: 3600, paidAmount: 3600, balanceAmount: 0, status: 'PAID' },
      ],
      payments: [
        { _id: 'p1', membershipId: 'ms1', invoiceId: 'inv1', amount: 3600, status: 'PAID', date: '2026-12-01T10:00:00Z' },
      ],
      refunds: [],
    });
    assert.strictEqual(summary.totalVerifiedPayments, 3600);
    assert.strictEqual(summary.lastPaymentAmount, 3600);
    assert.strictEqual(summary.outstandingDues, 0, 'Fully paid ₹3,600 membership must have ₹0 outstanding');
    assert.strictEqual(summary.advanceCredit, 0);
    assert.strictEqual(summary.paymentHistoryState, 'VERIFIED_PAYMENTS');
  }

  // 1b. Fully paid even if invoice doc still has stale paidAmount/balanceAmount
  {
    const summary = computeMemberBillingSummary({
      memberships: [{ _id: 'ms1', status: 'ACTIVE', finalAmount: 3600, amount: 3600, paidAmount: 0 }],
      invoices: [{ _id: 'inv1', membershipId: 'ms1', totalAmount: 3600, paidAmount: 0, balanceAmount: 3600, status: 'PENDING' }],
      payments: [{ _id: 'p1', membershipId: 'ms1', invoiceId: 'inv1', amount: 3600, status: 'PAID', date: '2026-12-01T10:00:00Z' }],
    });
    assert.strictEqual(summary.totalVerifiedPayments, 3600);
    assert.strictEqual(summary.outstandingDues, 0, 'Verified linked payment must zero out stale invoice due');
  }

  // 1c. Partially paid
  {
    const summary = computeMemberBillingSummary({
      memberships: [{ _id: 'ms1', status: 'ACTIVE', finalAmount: 3600, amount: 3600 }],
      invoices: [{ _id: 'inv1', membershipId: 'ms1', totalAmount: 3600, paidAmount: 1500, balanceAmount: 2100, status: 'PARTIALLY_PAID' }],
      payments: [{ _id: 'p1', membershipId: 'ms1', invoiceId: 'inv1', amount: 1500, status: 'PAID', date: '2026-12-01T10:00:00Z' }],
    });
    assert.strictEqual(summary.totalVerifiedPayments, 1500);
    assert.strictEqual(summary.outstandingDues, 2100);
  }

  // 1d. Unpaid with pending verification payment
  {
    const summary = computeMemberBillingSummary({
      memberships: [{ _id: 'ms1', status: 'ACTIVE', finalAmount: 3600, amount: 3600 }],
      invoices: [{ _id: 'inv1', membershipId: 'ms1', totalAmount: 3600, paidAmount: 0, balanceAmount: 3600, status: 'PENDING' }],
      payments: [{ _id: 'p1', membershipId: 'ms1', invoiceId: 'inv1', amount: 3600, status: 'PENDING', date: '2026-12-01T10:00:00Z' }],
    });
    assert.strictEqual(summary.totalVerifiedPayments, 0);
    assert.strictEqual(summary.pendingPaymentsTotal, 3600);
    assert.strictEqual(summary.outstandingDues, 3600);
    assert.strictEqual(summary.lastPaymentAmount, null);
    assert.strictEqual(summary.paymentHistoryState, 'NO_PAYMENTS');
  }

  // 1e. Advance / overpayment
  {
    const summary = computeMemberBillingSummary({
      memberships: [{ _id: 'ms1', status: 'ACTIVE', finalAmount: 3600, amount: 3600 }],
      invoices: [{ _id: 'inv1', membershipId: 'ms1', totalAmount: 3600, paidAmount: 4000, balanceAmount: 0, status: 'PAID' }],
      payments: [{ _id: 'p1', membershipId: 'ms1', invoiceId: 'inv1', amount: 4000, status: 'PAID', date: '2026-12-01T10:00:00Z' }],
    });
    assert.strictEqual(summary.outstandingDues, 0);
    assert.strictEqual(summary.advanceCredit, 400);
    assert.strictEqual(summary.totalVerifiedPayments, 4000);
  }

  // 1f. Discounts
  {
    const summary = computeMemberBillingSummary({
      memberships: [{ _id: 'ms1', status: 'ACTIVE', basePrice: 4000, discountAmount: 400, finalAmount: 3600 }],
      invoices: [{ _id: 'inv1', membershipId: 'ms1', totalAmount: 3600, discount: 400, paidAmount: 3600, balanceAmount: 0, status: 'PAID' }],
      payments: [{ _id: 'p1', membershipId: 'ms1', invoiceId: 'inv1', amount: 3600, status: 'PAID', date: '2026-12-01T10:00:00Z' }],
    });
    assert.strictEqual(summary.totalDiscount, 400);
    assert.strictEqual(summary.outstandingDues, 0);
  }

  // 1g. Renewal (old paid + new unpaid)
  {
    const summary = computeMemberBillingSummary({
      memberships: [
        { _id: 'ms1', status: 'EXPIRED', finalAmount: 3600, paidAmount: 3600 },
        { _id: 'ms2', status: 'ACTIVE', finalAmount: 3600, paidAmount: 0 },
      ],
      invoices: [
        { _id: 'inv1', membershipId: 'ms1', totalAmount: 3600, paidAmount: 3600, balanceAmount: 0, status: 'PAID' },
        { _id: 'inv2', membershipId: 'ms2', totalAmount: 3600, paidAmount: 0, balanceAmount: 3600, status: 'PENDING' },
      ],
      payments: [
        { _id: 'p1', membershipId: 'ms1', invoiceId: 'inv1', amount: 3600, status: 'PAID', date: '2026-09-01T10:00:00Z' },
      ],
    });
    assert.strictEqual(summary.totalVerifiedPayments, 3600);
    assert.strictEqual(summary.outstandingDues, 3600);
  }

  // 1h. Migrated member with NOT_RECORDED fee & FREE membership
  {
    const summary = computeMemberBillingSummary({
      memberships: [
        { _id: 'ms1', status: 'ACTIVE', finalAmount: 0, feeStatus: 'NOT_RECORDED', feeNotRecorded: true },
        { _id: 'ms2', status: 'EXPIRED', finalAmount: 0, isFree: true, feeStatus: 'FREE' },
      ],
      invoices: [],
      payments: [],
    });
    assert.strictEqual(summary.outstandingDues, 0);
    assert.strictEqual(summary.paymentHistoryState, 'UNAVAILABLE');
    assert.strictEqual(summary.hasNotRecordedFees, true);
  }

  // 1i. Partial refund & RefundRecord
  {
    const summary = computeMemberBillingSummary({
      memberships: [{ _id: 'ms1', status: 'ACTIVE', finalAmount: 3600 }],
      invoices: [{ _id: 'inv1', membershipId: 'ms1', totalAmount: 3600, paidAmount: 3000, balanceAmount: 600, status: 'PARTIALLY_PAID' }],
      payments: [{ _id: 'p1', membershipId: 'ms1', invoiceId: 'inv1', amount: 3600, refundedAmount: 600, status: 'PAID', date: '2026-12-01T10:00:00Z' }],
      refunds: [{ _id: 'r1', paymentId: 'p1', requestedAmount: 600, settledAmount: 600, status: 'COMPLETED' }],
    });
    assert.strictEqual(summary.totalVerifiedPayments, 3000);
    assert.strictEqual(summary.refundsTotal, 600);
    assert.strictEqual(summary.outstandingDues, 600);
  }

  console.log('   ✓ All unit calculation scenarios passed.');

  // -------------------------------------------------------------------------
  // 2. Integration test with real MongoDB + Express API + strictPopulate
  // -------------------------------------------------------------------------
  console.log('2. Testing Member Profile 360 & Payments 360 API endpoints...');
  const env = await createTestEnvironment({ name: 'member_payments_360' });
  const app = require('../server');
  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const Membership = require('../models/Membership');
  const Invoice = require('../models/Invoice');
  const Payment = require('../models/Payment');
  const RefundRecord = require('../models/RefundRecord');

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

  try {
    const tenantA = await Tenant.create({ name: 'Tenant A Gym', slug: 'tenant-a-bill', status: 'ACTIVE' });
    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Main Branch A', city: 'Kovilpatti', code: 'MBA' });
    const adminA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Admin A',
      email: 'admina-bill@test.com',
      phone: '9876543201',
      password: 'Password123!',
      role: 'ADMIN',
      status: 'ACTIVE',
    });

    const tenantB = await Tenant.create({ name: 'Tenant B Gym', slug: 'tenant-b-bill', status: 'ACTIVE' });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Main Branch B', city: 'Karur', code: 'MBB' });
    const adminB = await User.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      name: 'Admin B',
      email: 'adminb-bill@test.com',
      phone: '9876543202',
      password: 'Password123!',
      role: 'ADMIN',
      status: 'ACTIVE',
    });

    const memberUser = await User.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Karthik Test',
      email: 'karthik-bill@test.com',
      phone: '9876543210',
      password: 'Password123!',
      role: 'CLIENT',
      status: 'ACTIVE',
    });
    const memberProfile = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      userId: memberUser._id,
      name: 'Karthik Test',
      phone: '9876543210',
      clientId: 'MM-360-01',
    });

    const membership = await Membership.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      userId: memberUser._id,
      clientProfileId: memberProfile._id,
      planName: 'Quarterly Plan',
      status: 'ACTIVE',
      startDate: new Date('2026-12-01'),
      expiryDate: new Date('2027-03-01'),
      durationDays: 90,
      basePrice: 3600,
      finalAmount: 3600,
      amount: 3600,
      paidAmount: 3600,
      outstandingAmount: 0,
      paymentStatus: 'PAID',
      feeStatus: 'RECORDED',
    });

    const invoice = await Invoice.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientId: memberUser._id,
      clientProfileId: memberProfile._id,
      membershipId: membership._id,
      invoiceNumber: 'MM-MBA-2026-000001',
      description: 'Quarterly Plan',
      subtotal: 3600,
      totalAmount: 3600,
      paidAmount: 3600,
      balanceAmount: 0,
      status: 'PAID',
      invoiceDate: new Date('2026-12-01'),
    });

    const payment = await Payment.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      userId: memberUser._id,
      clientProfileId: memberProfile._id,
      membershipId: membership._id,
      invoiceId: invoice._id,
      transactionId: 'TXN-TEST-3600',
      receiptNumber: 'RCP-MBA-2026-000001',
      description: 'Quarterly Plan payment',
      amount: 3600,
      paymentMethod: 'UPI',
      status: 'PAID',
      date: new Date('2026-12-01'),
      createdBy: adminA._id,
    });

    const tokenA = signToken(adminA);
    const tokenB = signToken(adminB);

    // 2a. profile-360
    const profRes = await fetch(`${baseUrl}/api/admin/clients/${memberUser._id}/profile-360`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const profJson = await profRes.json();
    assert.strictEqual(profRes.status, 200, `profile-360 failed: ${JSON.stringify(profJson)}`);
    assert.strictEqual(profJson.summary.totalVerifiedPayments, 3600);
    assert.strictEqual(profJson.summary.outstandingDues, 0);
    assert.strictEqual(profJson.summary.lastPaymentAmount, 3600);

    // 2b. payments-360 (previously threw StrictPopulateError on recordedBy!)
    const payRes = await fetch(`${baseUrl}/api/admin/clients/${memberUser._id}/payments-360`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const payJson = await payRes.json();
    assert.strictEqual(payRes.status, 200, `payments-360 failed: ${JSON.stringify(payJson)}`);
    assert.strictEqual(payJson.summary.totalVerifiedPayments, 3600);
    assert.strictEqual(payJson.summary.outstandingDues, 0);
    assert.strictEqual(payJson.summary.lastPaymentAmount, 3600);
    assert.strictEqual(payJson.payments.length, 1);
    assert.strictEqual(payJson.payments[0].recordedByName, 'Admin A');

    // 2c. activity-360 (previously threw StrictPopulateError on recordedBy!)
    const actRes = await fetch(`${baseUrl}/api/admin/clients/${memberUser._id}/activity-360`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const actJson = await actRes.json();
    assert.strictEqual(actRes.status, 200, `activity-360 failed: ${JSON.stringify(actJson)}`);
    const payEv = actJson.events.find((e) => e.category === 'PAYMENT');
    assert.ok(payEv, 'Expected PAYMENT event in activity-360');
    assert.strictEqual(payEv.actor, 'Admin A');

    // 2d. Refund record linked by paymentId shows up correctly
    await RefundRecord.create({
      tenantId: tenantA._id,
      paymentId: payment._id,
      invoiceId: invoice._id,
      membershipId: membership._id,
      refundNumber: 'REF-TEST-001',
      requestedAmount: 500,
      settledAmount: 500,
      reason: 'Partial adjustment',
      status: 'COMPLETED',
      requestedBy: adminA._id,
    });
    const payResAfterRefund = await fetch(`${baseUrl}/api/admin/clients/${memberUser._id}/payments-360`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const payAfterRefundJson = await payResAfterRefund.json();
    assert.strictEqual(payResAfterRefund.status, 200);
    assert.strictEqual(payAfterRefundJson.summary.refundsTotal, 500);
    assert.strictEqual(payAfterRefundJson.refunds.length, 1);

    // 2e. Tenant isolation check (Admin B cannot view Tenant A's member billing)
    const isoRes = await fetch(`${baseUrl}/api/admin/clients/${memberUser._id}/payments-360`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.ok([403, 404].includes(isoRes.status), `Expected 403/404 for cross-tenant access, got ${isoRes.status}`);

    console.log('   ✓ All API, strictPopulate, refund, and tenant isolation checks passed.');
    console.log('\nPASS: memberPaymentsBilling360.test.js');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
