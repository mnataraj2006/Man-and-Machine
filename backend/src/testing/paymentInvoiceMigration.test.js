const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const Membership = require('../models/Membership');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Notification = require('../models/Notification');
const MigrationSession = require('../models/MigrationSession');
const MigrationStagingRecord = require('../models/MigrationStagingRecord');

const { suggestColumnMappings } = require('../services/migrationColumnMapperService');
const {
  stageAndReconcileFinancialRows,
  buildFinancialPreviewSummary,
  executeFinancialSession,
  previewFinancialRollback,
  executeFinancialRollback,
} = require('../services/migrationFinancialService');
const { computeFinanceSummary, recordPaymentOnInvoice } = require('../services/financeService');

async function run() {
  const mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongod.getUri());

  try {
    const tenantA = await Tenant.create({ name: 'Gym Alpha', slug: 'gym-alpha', ownerEmail: 'a@gym.local' });
    const tenantB = await Tenant.create({ name: 'Gym Beta', slug: 'gym-beta', ownerEmail: 'b@gym.local' });
    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Main Branch', code: 'MAIN', city: 'Chennai' });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Beta Branch', code: 'BETA', city: 'Madurai' });

    const adminUser = await User.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Admin A',
      email: 'admina@gym.local',
      phone: '9876500001',
      password: 'Password123!',
      role: 'GYM_ADMIN',
    });

    const member1 = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientId: '1001',
      legacyMemberId: 'LEG-001',
      fullName: 'Arun Kumar',
      phone: '9876543210',
      email: 'arun@gym.local',
      status: 'ACTIVE',
    });

    await BiometricEnrollment.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientProfileId: member1._id,
      subjectType: 'CLIENT',
      biometricUserId: '00101',
      enrollmentStatus: 'ENROLLED',
    });

    // Two members with the same name to verify name-only auto-linking is NEVER performed
    await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientId: '1002',
      fullName: 'Duplicate Name Member',
      phone: '9000000001',
    });
    await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientId: '1003',
      fullName: 'Duplicate Name Member',
      phone: '9000000002',
    });

    // Tenant B member (must never be matched by Tenant A migration)
    await ClientProfile.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      clientId: '2001',
      legacyMemberId: 'LEG-BETA',
      biometricUserId: '00999',
      fullName: 'Beta Member',
      phone: '9999999999',
    });

    // Existing expired membership for member1 (must NOT be altered by historical payment import)
    const mem1 = await Membership.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientProfileId: member1._id,
      planName: 'Old Plan',
      startDate: new Date('2024-01-01'),
      expiryDate: new Date('2024-02-01'),
      status: 'EXPIRED',
    });

    // 1. Combined + Invoice + Payment + Refund + Validation + Ambiguity
    const session = await MigrationSession.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      createdBy: adminUser._id,
      name: 'Finance Migration Test',
      migrationType: 'FINANCE',
      config: {
        destinationBranchId: branchA._id,
        dateFormat: 'DD/MM/YYYY',
        currency: 'INR',
        sourcePlatform: 'OTHER_GYM_SOFTWARE',
        financialConfirmedNoCharge: true,
      },
    });

    const invHeaders = ['Invoice No', 'Customer ID', 'Invoice Date', 'Due Date', 'Subtotal', 'Concession', 'GST', 'Total Fee', 'Paid Amount', 'Balance', 'Payment Type', 'Status'];
    const invSuggest = suggestColumnMappings({ category: 'INVOICES', headers: invHeaders, sampleRows: [] });
    assert.equal(invSuggest.mappings['Invoice No'], 'sourceInvoiceNumber');
    assert.equal(invSuggest.mappings['Total Fee'], 'totalAmount');
    assert.equal(invSuggest.mappings['Concession'], 'discountAmount');
    assert.equal(invSuggest.mappings['GST'], 'taxAmount');

    const invRows = [
      // Fully paid invoice with discount & tax (10000 - 1000 + 1620 = 10620)
      { 'Invoice No': 'OLD-INV-001', 'Customer ID': 'LEG-001', 'Invoice Date': '15/03/2025', 'Due Date': '22/03/2025', Subtotal: '10,000.00', Concession: '1,000.00', GST: '1,620.00', 'Total Fee': '10,620.00', 'Paid Amount': '10,620.00', Balance: '0', 'Payment Type': 'GPay', Status: 'PAID' },
      // Partially paid invoice (balance 3000)
      { 'Invoice No': 'OLD-INV-002', 'Customer ID': 'LEG-001', 'Invoice Date': '10/04/2025', 'Due Date': '17/04/2025', Subtotal: '5,000.00', Concession: '0', GST: '0', 'Total Fee': '5,000.00', 'Paid Amount': '2,000.00', Balance: '3,000.00', 'Payment Type': 'Cash', Status: 'PARTIAL' },
      // Unpaid invoice (balance 1500)
      { 'Invoice No': 'OLD-INV-003', 'Customer ID': 'LEG-001', 'Invoice Date': '01/05/2025', 'Due Date': '08/05/2025', Subtotal: '1,500.00', Concession: '0', GST: '0', 'Total Fee': '1,500.00', 'Paid Amount': '0', Balance: '1,500.00', 'Payment Type': 'Card', Status: 'PENDING' },
      // Duplicate invoice number in same file
      { 'Invoice No': 'OLD-INV-003', 'Customer ID': 'LEG-001', 'Invoice Date': '01/05/2025', 'Due Date': '08/05/2025', Subtotal: '1,500.00', Concession: '0', GST: '0', 'Total Fee': '1,500.00', 'Paid Amount': '0', Balance: '1,500.00', 'Payment Type': 'Card', Status: 'PENDING' },
      // Name-only / cross-tenant member (must NOT auto-match!)
      { 'Invoice No': 'OLD-INV-004', 'Customer ID': 'LEG-BETA', 'Invoice Date': '02/05/2025', 'Due Date': '09/05/2025', Subtotal: '1,000', Concession: '0', GST: '0', 'Total Fee': '1,000', 'Paid Amount': '1,000', Balance: '0', 'Payment Type': 'Cash', Status: 'PAID' },
      // Invalid monetary amount
      { 'Invoice No': 'OLD-INV-005', 'Customer ID': 'LEG-001', 'Invoice Date': '03/05/2025', 'Due Date': '10/05/2025', Subtotal: 'abc', Concession: '0', GST: '0', 'Total Fee': 'bad-amt', 'Paid Amount': '0', Balance: '0', 'Payment Type': 'Cash', Status: 'PENDING' },
    ];

    const invStaged = await stageAndReconcileFinancialRows({
      session,
      sourceId: 'src-inv',
      category: 'INVOICES',
      rows: invRows,
      mapping: invSuggest.mappings,
    });
    assert.equal(invStaged.total, 6);
    assert.equal(invStaged.duplicate, 1);
    assert.equal(invStaged.invalid, 1);
    assert.equal(invStaged.unmatched, 1);

    // Payments tied to OLD-INV-001 and OLD-INV-002 + unlinked payment + failed payment
    const payHeaders = ['Receipt No', 'Customer ID', 'Biometric PIN', 'Transaction Date', 'Amount Received', 'Payment Type', 'Invoice No', 'Status'];
    const paySuggest = suggestColumnMappings({ category: 'PAYMENTS', headers: payHeaders, sampleRows: [] });
    const payRows = [
      { 'Receipt No': 'RCP-9001', 'Customer ID': '', 'Biometric PIN': '00101', 'Transaction Date': '15/03/2025', 'Amount Received': '₹10,620.00', 'Payment Type': 'PhonePe', 'Invoice No': 'OLD-INV-001', Status: 'PAID' },
      { 'Receipt No': 'RCP-9002', 'Customer ID': 'LEG-001', 'Biometric PIN': '', 'Transaction Date': '10/04/2025', 'Amount Received': '2,000.00', 'Payment Type': 'Cash', 'Invoice No': 'OLD-INV-002', Status: 'PAID' },
      { 'Receipt No': 'RCP-9003', 'Customer ID': 'LEG-001', 'Biometric PIN': '', 'Transaction Date': '12/04/2025', 'Amount Received': '500.00', 'Payment Type': 'NEFT', 'Invoice No': '', Status: 'FAILED' },
    ];
    await stageAndReconcileFinancialRows({
      session,
      sourceId: 'src-pay',
      category: 'PAYMENTS',
      rows: payRows,
      mapping: paySuggest.mappings,
    });

    // Refund of 500 against RCP-9001? Let's refund RCP-9002 partially or test refund record
    const refHeaders = ['Refund Ref', 'Payment Ref', 'Member ID', 'Refund Amount', 'Refund Date', 'Reason'];
    const refSuggest = suggestColumnMappings({ category: 'REFUNDS', headers: refHeaders, sampleRows: [] });
    await stageAndReconcileFinancialRows({
      session,
      sourceId: 'src-ref',
      category: 'REFUNDS',
      rows: [{ 'Refund Ref': 'REF-01', 'Payment Ref': 'RCP-9002', 'Member ID': 'LEG-001', 'Refund Amount': '500.00', 'Refund Date': '11/04/2025', Reason: 'Partial fee adjustment' }],
      mapping: refSuggest.mappings,
    });

    const preview = await buildFinancialPreviewSummary(session);
    assert.equal(preview.totalInvoices, 6);
    assert.equal(preview.totalPayments, 3);
    assert.equal(preview.totalRefunds, 1);
    assert.equal(preview.duplicateRecords, 1);

    await executeFinancialSession({ session, actorUserId: adminUser._id });

    // Verify historical dates, source identifiers, balances, and zero side effects
    const inv2 = await Invoice.findOne({ tenantId: tenantA._id, sourceInvoiceNumber: 'OLD-INV-002' }).lean();
    assert.ok(inv2);
    assert.equal(inv2.sourceOrigin, 'MIGRATED');
    assert.equal(inv2.balanceAmount, 3000);
    assert.equal(inv2.status, 'PARTIALLY_PAID');
    assert.equal(new Date(inv2.invoiceDate).getUTCFullYear(), 2025);

    const pay1 = await Payment.findOne({ tenantId: tenantA._id, sourcePaymentId: 'RCP-9001' }).lean();
    if (!pay1) {
      const payStg = await MigrationStagingRecord.find({ sessionId: session._id, category: 'PAYMENTS' }).lean();
      console.log('PAY STAGING:', payStg.map((x) => ({ rowIndex: x.rowIndex, val: x.validationStatus, errs: x.validationErrors, match: x.matchStatus, exec: x.executionStatus, execErr: x.executionError })));
    }
    assert.ok(pay1);
    assert.equal(pay1.paymentMethod, 'UPI');
    assert.equal(pay1.sourcePaymentMethodLabel, 'PhonePe');
    assert.equal(pay1.amount, 10620);

    // Failed payment must NOT be counted as collected revenue
    const summaryAll = await computeFinanceSummary({ tenantId: tenantA._id, sourceOrigin: 'ALL' });
    const summaryMigrated = await computeFinanceSummary({ tenantId: tenantA._id, sourceOrigin: 'MIGRATED' });
    const summaryGymos = await computeFinanceSummary({ tenantId: tenantA._id, sourceOrigin: 'GYMOS' });
    assert.equal(summaryMigrated.collectedRevenue, 12620); // 10620 + 2000 (RCP-9003 FAILED excluded)
    assert.equal(summaryGymos.collectedRevenue, 0);
    assert.equal(summaryAll.pendingBalance, 4500); // 3000 (inv2) + 1500 (inv3)

    // Side-effect prevention checks: membership stayed EXPIRED, zero notifications created
    const memAfter = await Membership.findById(mem1._id).lean();
    assert.equal(memAfter.status, 'EXPIRED');
    const notifCount = await Notification.countDocuments({ tenantId: tenantA._id });
    assert.equal(notifCount, 0);

    // Subsequent payment collection against migrated invoice OLD-INV-002
    // Total 5000 - migrated payment 2000 + migrated partial refund 500 = 3500 true balance
    // After paying 3000, exact remaining balance must be 500 (PARTIALLY_PAID).
    await recordPaymentOnInvoice(inv2._id, { amount: 3000, paymentMethod: 'CASH', notes: 'Settled partial balance' }, adminUser);
    const inv2After = await Invoice.findById(inv2._id).lean();
    assert.equal(inv2After.balanceAmount, 500);
    assert.equal(inv2After.status, 'PARTIALLY_PAID');

    // Rollback must be BLOCKED because OLD-INV-002 now has a downstream GymOS payment!
    const rbPreview = await previewFinancialRollback({ session });
    assert.equal(rbPreview.canFullyRollback, false);
    assert.equal(rbPreview.blockedInvoicesCount, 1);

    // Idempotency: re-staging the same file detects existing payments/invoices as duplicates
    const dupCheck = await stageAndReconcileFinancialRows({
      session,
      sourceId: 'src-pay-dup',
      category: 'PAYMENTS',
      rows: [payRows[0]],
      mapping: paySuggest.mappings,
    });
    assert.equal(dupCheck.duplicate, 1);

    // Clean rollback test on a fresh isolated session without downstream payments
    const cleanSession = await MigrationSession.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      createdBy: adminUser._id,
      name: 'Clean Rollback Test',
      migrationType: 'FINANCE',
      config: { destinationBranchId: branchA._id, dateFormat: 'YYYY-MM-DD', currency: 'INR', financialConfirmedNoCharge: true },
    });
    await stageAndReconcileFinancialRows({
      session: cleanSession,
      sourceId: 'src-clean',
      category: 'PAYMENTS',
      rows: [{ 'Receipt No': 'RCP-CLEAN-1', 'Customer ID': 'LEG-001', 'Biometric PIN': '', 'Transaction Date': '2025-06-01', 'Amount Received': '750', 'Payment Type': 'CASH', 'Invoice No': '', Status: 'PAID' }],
      mapping: paySuggest.mappings,
    });
    await executeFinancialSession({ session: cleanSession, actorUserId: adminUser._id });
    const cleanPay = await Payment.findOne({ tenantId: tenantA._id, sourcePaymentId: 'RCP-CLEAN-1' }).lean();
    assert.ok(cleanPay);
    const cleanRb = await previewFinancialRollback({ session: cleanSession });
    assert.equal(cleanRb.canFullyRollback, true);
    await executeFinancialRollback({ session: cleanSession, actorUserId: adminUser._id });
    const cleanPayAfter = await Payment.findOne({ tenantId: tenantA._id, sourcePaymentId: 'RCP-CLEAN-1' }).lean();
    assert.equal(cleanPayAfter, null);

    console.log('ALL PAYMENT & INVOICE MIGRATION TESTS PASSED');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
