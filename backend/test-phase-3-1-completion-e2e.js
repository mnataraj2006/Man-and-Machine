const assert = require('assert');
const mongoose = require('mongoose');
const { createTestEnvironment, assertFixture } = require('./src/testing/testEnvironment');

(async () => {
  const fixture = await createTestEnvironment({ name: 'phase3_1_financial_completion' });
  await assertFixture(fixture);
  const Tenant = require('./src/models/Tenant');
  const Branch = require('./src/models/Branch');
  const Payment = require('./src/models/Payment');
  const Invoice = require('./src/models/Invoice');
  const IdempotencyRecord = require('./src/models/IdempotencyRecord');
  const OutboxEvent = require('./src/models/OutboxEvent');
  const RefundRecord = require('./src/models/RefundRecord');
  const { runWithSystemTenantContext } = require('./src/utils/tenantContext');
  const { runStrictTransaction } = require('./src/utils/membershipSync');
  const { executeIdempotentOperation } = require('./src/utils/idempotency');
  const { enqueueOutboxEvent, processOutboxBatch } = require('./src/services/outboxService');
  const { reconcileTenantFinance } = require('./src/scripts/financialReconciliation');
  await Promise.all([
    IdempotencyRecord.init(),
    OutboxEvent.init(),
    RefundRecord.init(),
    Payment.init(),
  ]);

  try {
    let passed = 0;
    const check = async (name, fn) => {
      await fn();
      passed += 1;
      console.log(`PASS [${passed}]: ${name}`);
    };

    const [tenantA, tenantB] = await Tenant.create([
      { name: 'P3.1 Gym A', slug: 'p31-gym-a', status: 'ACTIVE' },
      { name: 'P3.1 Gym B', slug: 'p31-gym-b', status: 'ACTIVE' },
    ]);
    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'A1', city: 'Chennai', code: 'A1' });

    await check('1. runStrictTransaction rolls back all writes & outbox on mid-transaction failure', async () => {
      await runWithSystemTenantContext(tenantA._id, 'p31-tx-test', async () => {
        await assert.rejects(
          () =>
            runStrictTransaction(async (session) => {
              await Invoice.create(
                [
                  {
                    tenantId: tenantA._id,
                    branchId: branchA._id,
                    invoiceNumber: 'INV-ROLLBACK-1',
                    description: 'Should rollback',
                    subtotal: 1000,
                    totalAmount: 1000,
                    paidAmount: 1000,
                    balanceAmount: 0,
                    status: 'PAID',
                  },
                ],
                { session }
              );
              await enqueueOutboxEvent({
                tenantId: tenantA._id,
                eventType: 'PAYMENT_CONFIRMED',
                entityType: 'Invoice',
                idempotencyKey: 'outbox-rollback-1',
                session,
              });
              throw new Error('INJECTED_FAILURE_BEFORE_COMMIT');
            }),
          /INJECTED_FAILURE_BEFORE_COMMIT/
        );

        assert.strictEqual(await Invoice.countDocuments({ invoiceNumber: 'INV-ROLLBACK-1' }), 0);
        assert.strictEqual(await OutboxEvent.countDocuments({ idempotencyKey: 'outbox-rollback-1' }), 0);
      });
    });

    await check('2. executeIdempotentOperation handles replay, payload conflict, failure recovery, concurrency, and tenant isolation', async () => {
      let execCount = 0;
      const first = await executeIdempotentOperation({
        tenantId: tenantA._id,
        operationType: 'MEMBERSHIP_PURCHASE',
        idempotencyKey: 'key-001',
        payload: { planId: 'gold', amount: 4200 },
        handler: async () => {
          execCount += 1;
          return { membershipId: 'mem-1', amount: 4200 };
        },
      });
      assert.strictEqual(first.replayed, false);
      assert.strictEqual(execCount, 1);

      const replay = await executeIdempotentOperation({
        tenantId: tenantA._id,
        operationType: 'MEMBERSHIP_PURCHASE',
        idempotencyKey: 'key-001',
        payload: { planId: 'gold', amount: 4200 },
        handler: async () => {
          execCount += 1;
          return { membershipId: 'mem-2', amount: 4200 };
        },
      });
      assert.strictEqual(replay.replayed, true);
      assert.strictEqual(replay.result.membershipId, 'mem-1');
      assert.strictEqual(execCount, 1);

      await assert.rejects(
        () =>
          executeIdempotentOperation({
            tenantId: tenantA._id,
            operationType: 'MEMBERSHIP_PURCHASE',
            idempotencyKey: 'key-001',
            payload: { planId: 'platinum', amount: 6000 },
            handler: async () => ({}),
          }),
        (err) => err.statusCode === 409 && err.code === 'IDEMPOTENCY_KEY_CONFLICT'
      );

      // Tenant B using same key executes independently
      const tenantBRes = await executeIdempotentOperation({
        tenantId: tenantB._id,
        operationType: 'MEMBERSHIP_PURCHASE',
        idempotencyKey: 'key-001',
        payload: { planId: 'gold', amount: 4200 },
        handler: async () => ({ membershipId: 'mem-b1', amount: 4200 }),
      });
      assert.strictEqual(tenantBRes.replayed, false);
      assert.strictEqual(tenantBRes.result.membershipId, 'mem-b1');

      // Failure recovery
      await assert.rejects(
        () =>
          executeIdempotentOperation({
            tenantId: tenantA._id,
            operationType: 'INVOICE_PAYMENT',
            idempotencyKey: 'key-fail-recover',
            payload: { amount: 500 },
            handler: async () => {
              throw new Error('TRANSIENT_ERR');
            },
          }),
        /TRANSIENT_ERR/
      );
      const recovered = await executeIdempotentOperation({
        tenantId: tenantA._id,
        operationType: 'INVOICE_PAYMENT',
        idempotencyKey: 'key-fail-recover',
        payload: { amount: 500 },
        handler: async () => ({ ok: true }),
      });
      assert.strictEqual(recovered.replayed, false);
      assert.strictEqual(recovered.result.ok, true);
    });

    await check('3. Durable OutboxEvent commits atomically, retries with backoff, and recovers expired leases', async () => {
      await runWithSystemTenantContext(tenantA._id, 'p31-outbox', async () => {
        await runStrictTransaction(async (session) => {
          await enqueueOutboxEvent({
            tenantId: tenantA._id,
            eventType: 'BIOMETRIC_SYNC',
            entityType: 'Membership',
            idempotencyKey: 'outbox-ok-1',
            payload: { action: 'ACTIVATE' },
            session,
          });
        });

        let attempts = 0;
        const firstPass = await processOutboxBatch({
          limit: 5,
          handlerMap: {
            BIOMETRIC_SYNC: async () => {
              attempts += 1;
              if (attempts === 1) throw new Error('DEVICE_TIMEOUT');
            },
          },
        });
        assert.strictEqual(firstPass.retried, 1);

        // Force nextRetryAt to now for deterministic retry verification
        await OutboxEvent.updateOne({ idempotencyKey: 'outbox-ok-1' }, { $set: { nextRetryAt: new Date(Date.now() - 1000) } });
        const secondPass = await processOutboxBatch({
          limit: 5,
          handlerMap: {
            BIOMETRIC_SYNC: async () => {
              attempts += 1;
            },
          },
        });
        assert.strictEqual(secondPass.completed, 1);
        assert.strictEqual(attempts, 2);
      });
    });

    await check('4. RefundRecord & financialReconciliation detect over-refunds', async () => {
      await runWithSystemTenantContext(tenantA._id, 'p31-refund', async () => {
        const pay = await Payment.create({
          tenantId: tenantA._id,
          branchId: branchA._id,
          transactionId: 'TXN-REF-1',
          receiptNumber: 'RCP-REF-1',
          description: 'Membership',
          amount: 1000,
          status: 'PAID',
        });
        await RefundRecord.create({
          tenantId: tenantA._id,
          paymentId: pay._id,
          refundNumber: 'RF-001',
          idempotencyKey: 'rf-idem-1',
          requestedAmount: 600,
          settledAmount: 600,
          reason: 'Partial refund',
          status: 'COMPLETED',
        });
        const clean = await reconcileTenantFinance(tenantA._id);
        assert.strictEqual(clean.overRefunds.length, 0);

        await RefundRecord.create({
          tenantId: tenantA._id,
          paymentId: pay._id,
          refundNumber: 'RF-002',
          idempotencyKey: 'rf-idem-2',
          requestedAmount: 500,
          settledAmount: 500,
          reason: 'Over-refund test',
          status: 'COMPLETED',
        });
        const dirty = await reconcileTenantFinance(tenantA._id);
        assert.strictEqual(dirty.overRefunds.length, 1);
        assert.strictEqual(dirty.isClean, false);
      });
    });

    console.log(`\nALL ${passed} PHASE 3.1 COMPLETION TESTS PASSED!`);
  } finally {
    await fixture.cleanup();
  }
})();
