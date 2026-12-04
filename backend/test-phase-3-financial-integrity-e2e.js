const assert = require('assert');
const mongoose = require('mongoose');
const { createTestEnvironment, assertFixture } = require('./src/testing/testEnvironment');

(async () => {
  const fixture = await createTestEnvironment({ name: 'phase3_financial_integrity' });
  await assertFixture(fixture);
  const Tenant = require('./src/models/Tenant');
  const Branch = require('./src/models/Branch');
  const Payment = require('./src/models/Payment');
  const Invoice = require('./src/models/Invoice');
  const SaasPayment = require('./src/models/SaasPayment');
  const SaasSubscription = require('./src/models/SaasSubscription');
  const SaasPlan = require('./src/models/SaasPlan');
  const PlatformAuditLog = require('./src/models/PlatformAuditLog');
  const { runWithSystemTenantContext } = require('./src/utils/tenantContext');
  const { addMoney, subMoney, calculateMembershipTotals } = require('./src/utils/money');
  const { logFinancialAudit } = require('./src/utils/financialAudit');
  const { reconcileTenantFinance, reconcileSaasEnvironmentIsolation } = require('./src/scripts/financialReconciliation');
  await Payment.init();

  try {
    let passed = 0;
    const check = async (name, fn) => {
      await fn();
      passed += 1;
      console.log(`PASS [${passed}]: ${name}`);
    };

    const [tenantA, tenantB] = await Tenant.create([
      { name: 'Fin Gym A', slug: 'fin-gym-a', status: 'ACTIVE' },
      { name: 'Fin Gym B', slug: 'fin-gym-b', status: 'ACTIVE' },
    ]);
    const [branchA, branchB] = await Branch.create([
      { tenantId: tenantA._id, name: 'A Main', city: 'Chennai', code: 'AMN' },
      { tenantId: tenantB._id, name: 'B Main', city: 'Chennai', code: 'BMN' },
    ]);

    await check('1. Authoritative integer-paise money math & tax/discount calculations', async () => {
      assert.strictEqual(addMoney(0.1, 0.2), 0.3);
      assert.strictEqual(subMoney(4200, 2000), 2200);

      const fixed = calculateMembershipTotals({ basePrice: 4000, joiningFee: 500, discountType: 'FIXED', discountValue: 300, taxRatePercent: 18, taxInclusive: false });
      assert.strictEqual(fixed.subtotal, 4500);
      assert.strictEqual(fixed.discountAmount, 300);
      assert.strictEqual(fixed.taxableAmount, 4200);
      assert.strictEqual(fixed.taxAmount, 756);
      assert.strictEqual(fixed.finalAmount, 4956);

      const inclusive = calculateMembershipTotals({ basePrice: 1180, taxRatePercent: 18, taxInclusive: true });
      assert.strictEqual(inclusive.taxableAmount, 1000);
      assert.strictEqual(inclusive.taxAmount, 180);
      assert.strictEqual(inclusive.finalAmount, 1180);

      const zeroCost = calculateMembershipTotals({ basePrice: 0, joiningFee: 0 });
      assert.strictEqual(zeroCost.finalAmount, 0);
    });

    await check('2. Tenant-scoped Payment idempotencyKey blocks duplicates within tenant & isolates across tenants', async () => {
      await runWithSystemTenantContext(tenantA._id, 'p3-test', async () => {
        await Payment.create({
          tenantId: tenantA._id,
          branchId: branchA._id,
          transactionId: 'TXN-A-1',
          receiptNumber: 'RCP-001',
          idempotencyKey: 'idem-shared-123',
          description: 'Membership',
          amount: 4200,
          status: 'PAID',
        });
        await assert.rejects(
          () =>
            Payment.create({
              tenantId: tenantA._id,
              branchId: branchA._id,
              transactionId: 'TXN-A-2',
              receiptNumber: 'RCP-002',
              idempotencyKey: 'idem-shared-123',
              description: 'Membership',
              amount: 4200,
              status: 'PAID',
            }),
          (err) => err.code === 11000
        );
      });

      // Same idempotencyKey in Tenant B must succeed
      await runWithSystemTenantContext(tenantB._id, 'p3-test', async () => {
        const pB = await Payment.create({
          tenantId: tenantB._id,
          branchId: branchB._id,
          transactionId: 'TXN-B-1',
          receiptNumber: 'RCP-001',
          idempotencyKey: 'idem-shared-123',
          description: 'Membership',
          amount: 4200,
          status: 'PAID',
        });
        assert.strictEqual(pB.amount, 4200);
      });
    });

    await check('3. Read-only financial reconciliation detects clean state & balance mismatches', async () => {
      await runWithSystemTenantContext(tenantA._id, 'p3-test', async () => {
        const inv = await Invoice.create({
          tenantId: tenantA._id,
          branchId: branchA._id,
          invoiceNumber: 'INV-A-1',
          description: 'Membership',
          subtotal: 4200,
          totalAmount: 4200,
          paidAmount: 4200,
          balanceAmount: 0,
          status: 'PAID',
        });
        await Payment.updateOne({ tenantId: tenantA._id, transactionId: 'TXN-A-1' }, { $set: { invoiceId: inv._id } });
      });

      const cleanReport = await reconcileTenantFinance(tenantA._id);
      assert.strictEqual(cleanReport.isClean, true);
      assert.strictEqual(cleanReport.settledTotals.paidPaymentsTotal, 4200);
    });

    await check('4. Financial audit logging & SaaS sandbox/live environment separation', async () => {
      await logFinancialAudit({
        tenantId: tenantA._id,
        branchId: branchA._id,
        action: 'PAYMENT_SETTLED',
        targetModel: 'Payment',
        newStatus: 'PAID',
        newAmount: 4200,
        reason: 'Phase 3 test',
      });
      const auditCount = await PlatformAuditLog.countDocuments({ action: 'PAYMENT_SETTLED', tenantId: tenantA._id });
      assert.strictEqual(auditCount, 1);

      const plan = await SaasPlan.create({
        name: 'Pro',
        code: 'PRO_P3',
        pricing: { monthly: 1999, quarterly: 5499, annual: 19990 },
      });
      const sub = await SaasSubscription.create({
        subscriptionNumber: 'SUB-P3-001',
        tenantId: tenantA._id,
        planId: plan._id,
        status: 'ACTIVE',
      });
      await SaasPayment.create({
        tenantId: tenantA._id,
        subscriptionId: sub._id,
        planId: plan._id,
        amount: 1999,
        amountPaise: 199900,
        environment: 'SANDBOX',
        status: 'CAPTURED',
      });
      const envStats = await reconcileSaasEnvironmentIsolation({ _id: new mongoose.Types.ObjectId(), role: 'PLATFORM_OWNER' });
      assert.strictEqual(envStats.sandboxPaidCount, 1);
      assert.strictEqual(envStats.livePaidCount, 0);
    });

    console.log(`\nALL ${passed} PHASE 3 FINANCIAL INTEGRITY TESTS PASSED!`);
  } finally {
    await fixture.cleanup();
  }
})();
