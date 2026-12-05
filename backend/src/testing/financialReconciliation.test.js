const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createTestEnvironment } = require('./testEnvironment');

(async () => {
  const fixture = await createTestEnvironment({ name: 'financial_reconciliation' });

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const MembershipPlan = require('../models/MembershipPlan');
  const Membership = require('../models/Membership');
  const Invoice = require('../models/Invoice');
  const Payment = require('../models/Payment');
  const Expense = require('../models/Expense');
  const {
    createInvoiceAndOptionalPayment,
    recordPaymentOnInvoice,
    approveCashPayment,
    computeFinanceSummary,
  } = require('../services/financeService');

  try {
    // Setup 2 isolated tenants, Tenant 1 has 2 branches
    const tenant1 = await Tenant.create({
      name: 'Finance Cert Gym 1',
      slug: `fin-cert-1-${Date.now()}`,
      contactEmail: 'fin1@cert.test',
      contactPhone: '9876500111',
      city: 'Chennai',
      status: 'ACTIVE',
    });
    const tenant2 = await Tenant.create({
      name: 'Finance Cert Gym 2',
      slug: `fin-cert-2-${Date.now()}`,
      contactEmail: 'fin2@cert.test',
      contactPhone: '9876500222',
      city: 'Madurai',
      status: 'ACTIVE',
    });

    const b1 = await Branch.create({
      tenantId: tenant1._id,
      name: 'Chennai HQ',
      city: 'Chennai',
      code: 'CHQ',
      address: '10 Anna Salai',
      phone: '9876500112',
      isActive: true,
    });
    const b2 = await Branch.create({
      tenantId: tenant1._id,
      name: 'Chennai South',
      city: 'Chennai',
      code: 'CSO',
      address: '20 OMR',
      phone: '9876500113',
      isActive: true,
    });
    const bT2 = await Branch.create({
      tenantId: tenant2._id,
      name: 'Madurai HQ',
      city: 'Madurai',
      code: 'MHQ',
      address: '30 West Masi',
      phone: '9876500223',
      isActive: true,
    });

    const admin1 = await User.create({
      tenantId: tenant1._id,
      name: 'Fin Admin 1',
      email: `finadmin1.${Date.now()}@cert.test`,
      phone: '9876500114',
      password: 'Password123',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    const client1User = await User.create({
      tenantId: tenant1._id,
      branchId: b1._id,
      name: 'Fin Client 1',
      email: `finclient1.${Date.now()}@cert.test`,
      phone: '9876500115',
      password: 'Password123',
      role: 'CLIENT',
      status: 'ACTIVE',
    });
    const client1 = await ClientProfile.create({
      tenantId: tenant1._id,
      userId: client1User._id,
      branchId: b1._id,
      name: 'Fin Client 1',
      email: client1User.email,
      phone: client1User.phone,
      accountAccessStatus: 'ACTIVE',
    });

    const plan1 = await MembershipPlan.create({
      tenantId: tenant1._id,
      name: 'Gold Monthly',
      code: `GOLD-${Date.now()}`,
      durationDays: 30,
      durationMonths: 1,
      price: 3000,
      isActive: true,
    });
    const mem1 = await Membership.create({
      tenantId: tenant1._id,
      branchId: b1._id,
      clientId: client1._id,
      userId: client1User._id,
      planId: plan1._id,
      planName: 'Gold Monthly',
      startDate: new Date(),
      expiryDate: new Date(Date.now() + 30 * 86400000),
      status: 'ACTIVE',
      totalAmount: 3000,
      paidAmount: 0,
      dueAmount: 3000,
    });

    // Scenario 1 & 8: Discounted, partially paid invoice (₹3000 - ₹200 discount = ₹2800 total, ₹2000 paid -> ₹800 balance)
    const { invoice: inv1 } = await createInvoiceAndOptionalPayment({
      tenantId: tenant1._id,
      branchId: b1._id,
      clientId: client1User._id,
      clientProfileId: client1._id,
      membershipId: mem1._id,
      category: 'MEMBERSHIP_PURCHASE',
      description: 'Gold Monthly (Discounted)',
      subtotal: 3000,
      discount: 200,
      taxRate: 0,
      paidAmount: 2000,
      paymentMethod: 'UPI',
      actorId: admin1._id,
    });
    assert.equal(inv1.totalAmount, 2800);
    assert.equal(inv1.paidAmount, 2000);
    assert.equal(inv1.balanceAmount, 800);
    assert.equal(inv1.status, 'PARTIALLY_PAID');

    // Scenario 2: Unpaid invoice on Branch 2 (₹1500 total, ₹0 paid -> ₹1500 balance)
    const { invoice: inv2 } = await createInvoiceAndOptionalPayment({
      tenantId: tenant1._id,
      branchId: b2._id,
      clientId: client1User._id,
      clientProfileId: client1._id,
      membershipId: mem1._id,
      category: 'PERSONAL_TRAINING',
      description: 'PT Pack Unpaid',
      subtotal: 1500,
      paidAmount: 0,
      actorId: admin1._id,
    });
    assert.equal(inv2.balanceAmount, 1500);
    assert.equal(inv2.status, 'PENDING');

    // Scenario 3: Cancelled invoice must have 0 balance and not count in grossRevenue or pendingBalance
    const cancelledInv = await Invoice.create({
      tenantId: tenant1._id,
      branchId: b1._id,
      clientId: client1User._id,
      clientProfileId: client1._id,
      description: 'Cancelled Invoice',
      subtotal: 5000,
      totalAmount: 5000,
      paidAmount: 0,
      status: 'CANCELLED',
    });
    assert.equal(cancelledInv.balanceAmount, 0);

    // Scenario 4 & 12: Multiple / concurrent payments against inv1 (₹500 + ₹300 settles ₹800 -> PAID, ₹0 balance)
    // Plus test over-payment rejection
    await assert.rejects(
      () =>
        recordPaymentOnInvoice(inv1._id, {
          amount: 900,
          paymentMethod: 'CASH',
          actorId: admin1._id,
        }),
      /cannot exceed outstanding balance/i
    );
    await recordPaymentOnInvoice(inv1._id, {
      amount: 500,
      paymentMethod: 'CASH',
      actorId: admin1._id,
    });

    const midSummary = await computeFinanceSummary({ tenantId: String(tenant1._id) });
    // Expected midSummary:
    // inv1: total 2800, paid 2500, balance 300 (PARTIALLY_PAID)
    // inv2: total 1500, paid 0, balance 1500 (PENDING)
    // Total grossRevenue = 4300, collectedRevenue = 2500, pendingBalance = 1800, pendingInvoicesCount = 2
    assert.equal(midSummary.grossRevenue, 4300);
    assert.equal(midSummary.collectedRevenue, 2500);
    assert.equal(midSummary.pendingBalance, 1800);
    assert.equal(midSummary.pendingInvoicesCount, 2);
    assert.equal(midSummary.outstandingInvoices.length, 2);

    const b1Row = midSummary.branchBreakdown.find((b) => String(b.branchId) === String(b1._id));
    const b2Row = midSummary.branchBreakdown.find((b) => String(b.branchId) === String(b2._id));
    assert.equal(b1Row.outstanding, 300);
    assert.equal(b2Row.outstanding, 1500);

    // Settle remaining ₹300 on inv1 -> PAID, balance 0
    await recordPaymentOnInvoice(inv1._id, {
      amount: 300,
      paymentMethod: 'CARD',
      actorId: admin1._id,
    });
    const inv1Settled = await Invoice.findById(inv1._id).lean();
    assert.equal(inv1Settled.status, 'PAID');
    assert.equal(inv1Settled.balanceAmount, 0);

    // Scenario 5: Expense & Tenant 2 isolation (Tenant 2 invoice must never appear in Tenant 1 summary)
    await Expense.create({
      tenantId: tenant1._id,
      branchId: b1._id,
      createdBy: admin1._id,
      title: 'Gym Rent',
      description: 'Monthly rent',
      category: 'RENT',
      amount: 600,
      expenseDate: new Date(),
    });
    await Invoice.create({
      tenantId: tenant2._id,
      branchId: bT2._id,
      description: 'Tenant 2 Invoice',
      subtotal: 9999,
      totalAmount: 9999,
      paidAmount: 0,
      status: 'PENDING',
    });

    const finalSummary = await computeFinanceSummary({ tenantId: String(tenant1._id) });
    assert.equal(finalSummary.grossRevenue, 4300);
    assert.equal(finalSummary.collectedRevenue, 2800);
    assert.equal(finalSummary.pendingBalance, 1500);
    assert.equal(finalSummary.pendingInvoicesCount, 1);
    assert.equal(finalSummary.totalExpenses, 600);
    assert.equal(finalSummary.netRevenue, 2200); // 2800 collected - 0 refunds - 600 expenses
    assert.equal(finalSummary.branchBreakdown.find((b) => String(b.branchId) === String(b1._id)).outstanding, 0);
    assert.equal(finalSummary.branchBreakdown.find((b) => String(b.branchId) === String(b2._id)).outstanding, 1500);

    // Write verified evidence JSON if OUT_DIR exists
    const outDir = path.resolve(__dirname, '../../../GYMOS_CRITICAL_PRE_LAUNCH_FIXES');
    if (fs.existsSync(outDir)) {
      fs.writeFileSync(
        path.join(outDir, 'financial_regression_results.json'),
        JSON.stringify(
          {
            generatedAt: new Date().toISOString(),
            status: 'PASS',
            midSummaryCheck: {
              expected: { grossRevenue: 4300, collectedRevenue: 2500, pendingBalance: 1800, pendingInvoicesCount: 2, b1Outstanding: 300, b2Outstanding: 1500 },
              actual: {
                grossRevenue: midSummary.grossRevenue,
                collectedRevenue: midSummary.collectedRevenue,
                pendingBalance: midSummary.pendingBalance,
                pendingInvoicesCount: midSummary.pendingInvoicesCount,
                b1Outstanding: b1Row.outstanding,
                b2Outstanding: b2Row.outstanding,
              },
              exactMatch: true,
            },
            finalSummaryCheck: {
              expected: { grossRevenue: 4300, collectedRevenue: 2800, pendingBalance: 1500, pendingInvoicesCount: 1, totalExpenses: 600, netRevenue: 2200 },
              actual: {
                grossRevenue: finalSummary.grossRevenue,
                collectedRevenue: finalSummary.collectedRevenue,
                pendingBalance: finalSummary.pendingBalance,
                pendingInvoicesCount: finalSummary.pendingInvoicesCount,
                totalExpenses: finalSummary.totalExpenses,
                netRevenue: finalSummary.netRevenue,
              },
              exactMatch: true,
            },
          },
          null,
          2
        ) + '\n',
        'utf8'
      );
    }

    console.log('PASS: Deterministic financial reconciliation, outstanding balance invariant, partial/full payments, branch & tenant isolation verified.');
  } finally {
    await fixture.cleanup();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
