const assert = require('assert');
const http = require('http');
const bcrypt = require('bcryptjs');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'phase5_sec' });
  const passwordService = require('../services/passwordService');
  const financeService = require('../services/financeService');
  const app = require('../server');
  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const Payment = require('../models/Payment');
  const Invoice = require('../models/Invoice');
  const Expense = require('../models/Expense');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Existing bcryptjs hash compatibility ($2a$ & $2b$ & Unicode)
    const legacyHash2a = await bcrypt.hash('LegacyPass123!', 10);
    assert.strictEqual(await passwordService.verifyPassword('LegacyPass123!', legacyHash2a), true);
    assert.strictEqual(await passwordService.verifyPassword('WrongPass!', legacyHash2a), false);

    const unicodeHash = await passwordService.hashPassword('P@ssw0rd🔥2026', 10);
    assert.strictEqual(await passwordService.verifyPassword('P@ssw0rd🔥2026', unicodeHash), true);
    assert.strictEqual(await bcrypt.compare('P@ssw0rd🔥2026', unicodeHash), true, 'Old bcryptjs must verify worker-created hashes for safe rollback');

    // Malformed / invalid inputs
    assert.strictEqual(await passwordService.verifyPassword('anything', 'not-a-valid-hash'), false);
    assert.strictEqual(await passwordService.verifyPassword('', legacyHash2a), false);

    // 2. Login security checks (valid, wrong password, unknown user, suspended user, suspended tenant)
    const tenant = await Tenant.create({ name: 'P5 Sec Gym', slug: 'p5-sec', status: 'ACTIVE' });
    const suspTenant = await Tenant.create({ name: 'P5 Susp Gym', slug: 'p5-susp', status: 'SUSPENDED' });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main', city: 'Chennai', code: 'P5S', isActive: true });
    const branchSusp = await Branch.create({ tenantId: suspTenant._id, name: 'MainS', city: 'Salem', code: 'P5X', isActive: true });

    const activeUser = await User.create({ tenantId: tenant._id, branchId: branch._id, name: 'Active', email: 'active@p5.test', phone: '9520000001', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });
    await User.create({ tenantId: tenant._id, branchId: branch._id, name: 'SuspU', email: 'suspu@p5.test', phone: '9520000002', password: 'Password123!', role: 'TRAINER', status: 'SUSPENDED' });
    await User.create({ tenantId: suspTenant._id, branchId: branchSusp._id, name: 'SuspT', email: 'suspt@p5.test', phone: '9520000003', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });

    const postLogin = async (email, password, ip = '10.1.1.1') => {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
        body: JSON.stringify({ email, password }),
      });
      return { status: r.status, data: await r.json().catch(() => ({})) };
    };

    assert.strictEqual((await postLogin('active@p5.test', 'Password123!', '10.1.1.1')).status, 200);
    assert.strictEqual((await postLogin('active@p5.test', 'Wrong123!', '10.1.1.2')).status, 401);
    assert.strictEqual((await postLogin('unknown@p5.test', 'Password123!', '10.1.1.3')).status, 401);
    assert.strictEqual((await postLogin('suspu@p5.test', 'Password123!', '10.1.1.4')).status, 403);
    assert.strictEqual((await postLogin('suspt@p5.test', 'Password123!', '10.1.1.5')).status, 403);

    // 3. computeFinanceSummary mathematical correctness after $facet refactor
    const now = new Date();
    await Invoice.create({ tenantId: tenant._id, invoiceNumber: 'P5S-P5S-2026-000001', branchId: branch._id, category: 'PERSONAL_TRAINING', description: 'PT', subtotal: 2000, totalAmount: 2000, paidAmount: 1500, balanceAmount: 500, status: 'PARTIALLY_PAID', invoiceDate: now });
    await Payment.create({ tenantId: tenant._id, branchId: branch._id, transactionId: 'TXN-P5-1', description: 'PT', amount: 1500, paymentMethod: 'UPI', status: 'PAID', date: now });
    await Payment.create({ tenantId: tenant._id, branchId: branch._id, transactionId: 'TXN-P5-2', description: 'Cash Wait', amount: 500, paymentMethod: 'CASH', status: 'PENDING_APPROVAL', date: now });
    await Payment.create({ tenantId: tenant._id, branchId: branch._id, transactionId: 'TXN-P5-3', description: 'Refund', amount: 200, paymentMethod: 'UPI', status: 'REFUNDED', date: now });
    await Expense.create({ tenantId: tenant._id, branchId: branch._id, title: 'Cleaning', description: 'Monthly cleaning', category: 'MAINTENANCE', amount: 300, expenseDate: now, status: 'ACTIVE', createdBy: activeUser._id });

    const fin = await financeService.computeFinanceSummary({ tenantId: tenant._id });
    assert.strictEqual(fin.todayCollection, 1500);
    assert.strictEqual(fin.grossRevenue, 2000);
    assert.strictEqual(fin.collectedRevenue, 1500);
    assert.strictEqual(fin.pendingBalance, 500);
    assert.strictEqual(fin.refunds, 200);
    assert.strictEqual(fin.totalExpenses, 300);
    assert.strictEqual(fin.netRevenue, 1000); // 1500 - 200 - 300
    assert.strictEqual(fin.cashApprovalSummary.pendingCashCount, 1);
    assert.strictEqual(fin.cashApprovalSummary.pendingCashAmount, 500);

    const poolStats = passwordService.getPoolStats();
    assert.ok(poolStats.completedTasks >= 7);
    assert.strictEqual(poolStats.activeTasks, 0);
    assert.strictEqual(poolStats.queuedTasks, 0);

    console.log('PASS: Phase 5 password compatibility, worker pool, login security, and computeFinanceSummary correctness verified.');
  } finally {
    await passwordService.shutdown();
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('P5 TEST FAIL:', err);
  process.exit(1);
});
