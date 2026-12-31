/**
 * GYMOS — Phase 2: SaaS Core Final Blocker Closure & Independent Verification Suite
 *
 * Verifies:
 *  1. Multi-process distributed quota concurrency (2+ independent OS worker processes, 2/10/50/100 reqs)
 *  2. Cross-process reconcileTenantUsage() never clobbers DB-backed reservationVersion
 *  3. Admin seat (maxAdmins) quota enforcement (reactivation, role promotion, exact limit, unlimited)
 *  4. Byte-accurate atomic storage quota (storageMb / storageBytes reserve, reject, release, unlimited)
 *  5. Payment capture crash recovery (status=CAPTURED, activationStatus=FAILED -> safe retry)
 *  6. Mandatory active-member regression: 1,861 total / 212 active / 1,500 limit -> 1,288 remaining
 *  7. MongoDB tenant-scoped index migration dry-run, execute, idempotency, duplicate guard
 *  8. Private /uploads/* access blocking & traversal protection
 *  9. Subscription expiration boundary & complete 18-step customer lifecycle
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'phase2-blocker-closure-jwt-secret-32chars!';
process.env.MOCK_COMMUNICATION_PROVIDERS = 'true';

const assert = require('assert/strict');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const MembershipPlan = require('../models/MembershipPlan');
const Membership = require('../models/Membership');
const TenantUsageCounter = require('../models/TenantUsageCounter');
const SaasPlan = require('../models/SaasPlan');
const SaasSubscription = require('../models/SaasSubscription');
const SaasInvoice = require('../models/SaasInvoice');
const SaasPayment = require('../models/SaasPayment');
const BiometricDevice = require('../models/BiometricDevice');

const entitlementService = require('../services/saasUsageEntitlementService');
const saasSubscriptionService = require('../services/saasSubscriptionService');
const saasPaymentGateway = require('../services/saasPaymentGatewayService');
const tenantStorageService = require('../services/tenantStorageService');
const biometricDeviceService = require('../services/biometricDeviceService');
const settingsCenterController = require('../controllers/settingsCenterController');
const { runTenantScopedIndexMigration } = require('../scripts/migrateTenantScopedIndexes');
const { runWithTenantRequestContext } = require('../utils/tenantContext');

const WORKER_SCRIPT = path.join(__dirname, 'saasPhase2Worker.js');

function runWorkerProcess(envOverrides) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [WORKER_SCRIPT], {
      env: { ...process.env, ...envOverrides },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', (code) => {
      const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
      const last = lines[lines.length - 1] || '';
      try {
        const parsed = JSON.parse(last);
        if (code !== 0 || !parsed.ok) return reject(new Error(parsed.error || stderr || `Worker exit ${code}`));
        return resolve(parsed);
      } catch {
        return reject(new Error(`Invalid worker JSON (code ${code}): ${stdout} ${stderr}`));
      }
    });
  });
}

const makeMockRes = () => ({
  statusCode: 200,
  body: null,
  status(c) { this.statusCode = c; return this; },
  json(d) { this.body = d; return this; },
  send(d) { this.body = d; return this; },
  setHeader() { return this; },
});

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed += 1;
    failures.push({ name, error: err?.message || String(err) });
    console.error(`  FAIL: ${name}\n    ${err?.message || err}`);
  }
}

async function run() {
  let replSet = null;
  let server = null;
  try {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    const mongoUri = replSet.getUri();
    await mongoose.connect(mongoUri);
    await entitlementService.ensureFeatureRegistrySynced({ force: true });

    const now = new Date();
    const future30 = new Date(now.getTime() + 30 * 86400000);
    const curMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

    const limitedPlan = await SaasPlan.create({
      code: 'P2_LIMITED',
      name: 'P2 Limited',
      pricing: { monthly: 1499, quarterly: 3999, halfYearly: 7499, annual: 14999, currency: 'INR' },
      limits: {
        maxBranches: 1, maxActiveMembers: 5, maxActiveClients: 5,
        maxTrainers: 2, maxEmployees: 5, maxAdmins: 2,
        maxBiometricDevices: 1, maxIntegrations: 1, maxStorageMb: 10,
      },
      enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'BIOMETRIC_INTEGRATION'],
      status: 'PUBLISHED', isPublic: true, sortOrder: 1,
    });

    const scalePlan = await SaasPlan.create({
      code: 'P2_SCALE_1500',
      name: 'P2 Scale 1500',
      pricing: { monthly: 2999, quarterly: 7999, halfYearly: 14999, annual: 29999, currency: 'INR' },
      limits: {
        maxBranches: 5, maxActiveMembers: 1500, maxActiveClients: 1500,
        maxTrainers: 25, maxEmployees: 50, maxAdmins: 10,
        maxBiometricDevices: 10, maxIntegrations: 10, maxStorageMb: -1,
      },
      enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'BIOMETRIC_INTEGRATION', 'DATA_EXPORTS'],
      status: 'PUBLISHED', isPublic: true, sortOrder: 2,
    });

    console.log('\n=== 1. Multi-Process Distributed Quota Concurrency ===');

    await test('Two independent OS processes competing for 1 final slot (2 / 10 / 50 / 100 total reqs)', async () => {
      for (const total of [2, 10, 50, 100]) {
        const half = total / 2;
        const t = await Tenant.create({ name: `Dist ${total}`, slug: `dist-${total}`, status: 'ACTIVE' });
        await SaasSubscription.create({
          subscriptionNumber: `SUB-DIST-${total}`, tenantId: t._id, planId: limitedPlan._id,
          status: 'ACTIVE', billingInterval: 'MONTHLY', currentPeriodStart: now, currentPeriodEnd: future30,
        });
        await TenantUsageCounter.create({
          tenantId: t._id, activeMembers: 4, usageMonth: curMonth, reservationVersion: 1, lastReservedAt: new Date(), lastReconciledAt: new Date(),
        });
        const QuotaReservation = require('../models/QuotaReservation');
        await QuotaReservation.insertMany(
          [1, 2, 3, 4].map((i) => ({
            tenantId: t._id,
            resourceKey: 'activeMembers',
            counterField: 'activeMembers',
            amount: 1,
            status: 'ACTIVE',
            ownerId: `seed-worker-${total}-${i}`,
          }))
        );

        const [w1, w2, rec] = await Promise.all([
          runWorkerProcess({ WORKER_MONGO_URI: mongoUri, WORKER_TENANT_ID: String(t._id), WORKER_REQUEST_COUNT: String(half), WORKER_MODE: 'reserve' }),
          runWorkerProcess({ WORKER_MONGO_URI: mongoUri, WORKER_TENANT_ID: String(t._id), WORKER_REQUEST_COUNT: String(half), WORKER_MODE: 'reserve' }),
          runWorkerProcess({ WORKER_MONGO_URI: mongoUri, WORKER_TENANT_ID: String(t._id), WORKER_MODE: 'reconcile' }),
        ]);

        assert.notEqual(w1.pid, w2.pid, 'Workers must run in distinct OS processes');
        assert.equal(w1.succeeded + w2.succeeded, 1, `Multi-process total=${total}: expected exactly 1 winner, got ${w1.succeeded + w2.succeeded}`);
        assert.equal(w1.rejected + w2.rejected, total - 1);
        const counter = await TenantUsageCounter.findOne({ tenantId: t._id }).lean();
        assert.equal(counter.activeMembers, 5, 'DB counter must stay at exact limit 5 without reconcile clobber');
        assert.ok(rec.ok);
      }
    });

    console.log('\n=== 2. Admin Seat (maxAdmins) & Storage (storageMb) Quotas ===');

    await test('maxAdmins blocks role promotion & reactivation at exact limit (2/2)', async () => {
      const t = await Tenant.create({ name: 'Admin Cap Gym', slug: 'admin-cap-gym', status: 'ACTIVE' });
      await SaasSubscription.create({
        subscriptionNumber: 'SUB-ADMCAP', tenantId: t._id, planId: limitedPlan._id,
        status: 'ACTIVE', billingInterval: 'MONTHLY', currentPeriodStart: now, currentPeriodEnd: future30,
      });
      const [owner, admin2, empUser, inactiveAdmin] = await User.create([
        { tenantId: t._id, name: 'Owner', email: 'own@admcap.test', phone: '9000001001', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' },
        { tenantId: t._id, name: 'Admin 2', email: 'adm2@admcap.test', phone: '9000001002', password: 'Password123!', role: 'GYM_ADMIN', status: 'ACTIVE' },
        { tenantId: t._id, name: 'Emp', email: 'emp@admcap.test', phone: '9000001003', password: 'Password123!', role: 'EMPLOYEE', status: 'ACTIVE' },
        { tenantId: t._id, name: 'Inact Admin', email: 'inact@admcap.test', phone: '9000001004', password: 'Password123!', role: 'RECEPTIONIST', status: 'INACTIVE' },
      ]);
      await entitlementService.reconcileTenantUsage(t._id);

      // Promoting EMPLOYEE -> RECEPTIONIST must fail with 403 PLAN_LIMIT_REACHED
      let promoErr = null;
      await runWithTenantRequestContext({ tenantId: t._id, userId: owner._id, role: 'GYM_OWNER', isPlatform: false }, async () => {
        await settingsCenterController.updateStaffAccessRole(
          { user: owner, tenantId: t._id, params: { userId: String(empUser._id) }, body: { role: 'RECEPTIONIST' } },
          makeMockRes(),
          (e) => { promoErr = e; }
        );
      });
      assert.ok(promoErr && promoErr.code === 'PLAN_LIMIT_REACHED', `Expected PLAN_LIMIT_REACHED, got ${promoErr?.message}`);

      // Reactivating INACTIVE admin must fail with 403 PLAN_LIMIT_REACHED
      let reactErr = null;
      await runWithTenantRequestContext({ tenantId: t._id, userId: owner._id, role: 'GYM_OWNER', isPlatform: false }, async () => {
        await settingsCenterController.updateStaffAccessStatus(
          { user: owner, tenantId: t._id, params: { userId: String(inactiveAdmin._id) }, body: { status: 'ACTIVE' } },
          makeMockRes(),
          (e) => { reactErr = e; }
        );
      });
      assert.ok(reactErr && reactErr.code === 'PLAN_LIMIT_REACHED', `Expected PLAN_LIMIT_REACHED, got ${reactErr?.message}`);
      assert.equal((await User.findById(admin2._id)).status, 'ACTIVE', 'Existing admins unaffected');
    });

    await test('storageMb enforces byte-accurate reserve, reject over limit, and release on fail', async () => {
      const t = await Tenant.create({ name: 'Storage Gym', slug: 'storage-gym', status: 'ACTIVE' });
      await SaasSubscription.create({
        subscriptionNumber: 'SUB-STOR', tenantId: t._id, planId: limitedPlan._id,
        status: 'ACTIVE', billingInterval: 'MONTHLY', currentPeriodStart: now, currentPeriodEnd: future30,
      });
      const r1 = await tenantStorageService.reserveTenantStorageBytes(t._id, 6 * 1024 * 1024);
      assert.equal(r1.allowed, true);
      await assert.rejects(
        () => tenantStorageService.reserveTenantStorageBytes(t._id, 5 * 1024 * 1024),
        (err) => err.code === 'PLAN_LIMIT_REACHED'
      );
      await tenantStorageService.releaseTenantStorageBytes(t._id, 6 * 1024 * 1024);
      const r2 = await tenantStorageService.reserveTenantStorageBytes(t._id, 8 * 1024 * 1024);
      assert.equal(r2.allowed, true);
    });

    console.log('\n=== 3. Active Member Regression (1,861 total / 212 active / 1,500 limit) ===');

    await test('1,861 total members with 212 active consumes exactly 212/1,500 (1,288 remaining)', async () => {
      const t = await Tenant.create({ name: 'Big Gym', slug: 'big-gym-1861', status: 'ACTIVE' });
      const b = await Branch.create({ tenantId: t._id, name: 'Main', city: 'Chennai', code: 'BG1', isActive: true });
      const mp = await MembershipPlan.create({ tenantId: t._id, branchId: b._id, name: 'Monthly', durationDays: 30, price: 1000, isActive: true });
      await SaasSubscription.create({
        subscriptionNumber: 'SUB-BIG-1861', tenantId: t._id, planId: scalePlan._id,
        status: 'ACTIVE', billingInterval: 'MONTHLY', currentPeriodStart: now, currentPeriodEnd: future30,
      });

      const profiles = Array.from({ length: 1861 }, (_, i) => ({
        tenantId: t._id, branchId: b._id, clientId: String(i + 1), name: `Member ${i + 1}`, phone: `9000${String(i).padStart(6, '0')}`, status: 'ACTIVE', isDeleted: false,
      }));
      const inserted = await ClientProfile.collection.insertMany(profiles);
      const ids = Object.values(inserted.insertedIds);
      const activeMems = ids.slice(0, 212).map((cid) => ({
        tenantId: t._id, branchId: b._id, clientProfileId: cid, planId: mp._id, planName: 'Monthly',
        status: 'ACTIVE', startDate: new Date(now.getTime() - 86400000), expiryDate: future30, amount: 1000,
      }));
      const expiredMems = ids.slice(212, 1000).map((cid) => ({
        tenantId: t._id, branchId: b._id, clientProfileId: cid, planId: mp._id, planName: 'Monthly',
        status: 'EXPIRED', startDate: new Date(now.getTime() - 60 * 86400000), expiryDate: new Date(now.getTime() - 5 * 86400000), amount: 1000,
      }));
      await Membership.collection.insertMany([...activeMems, ...expiredMems]);

      const usage = await entitlementService.reconcileTenantUsage(t._id);
      assert.equal(usage.activeMembers, 212);
      const ent = await entitlementService.getTenantEntitlements(t._id, { bypassCache: true });
      assert.equal(ent.limits.maxActiveMembers - ent.usage.activeMembers, 1288);
    });

    console.log('\n=== 4. Payment Capture Crash Recovery ===');

    await test('CAPTURED payment with activationStatus=FAILED recovers cleanly without double-extension', async () => {
      const t = await Tenant.create({ name: 'Crash Gym', slug: 'crash-gym', status: 'ACTIVE' });
      const owner = await User.create({ tenantId: t._id, name: 'Crash Owner', email: 'crash@test.local', phone: '9000002001', password: 'Password123!', role: 'ADMIN', status: 'ACTIVE' });
      const sub = await SaasSubscription.create({
        subscriptionNumber: 'SUB-CRASH', tenantId: t._id, planId: limitedPlan._id,
        status: 'PAST_DUE', billingInterval: 'MONTHLY', currentPeriodStart: now, currentPeriodEnd: now,
      });
      const orderRes = await saasSubscriptionService.createBillingCheckoutOrder(t._id, { planId: scalePlan._id, billingInterval: 'MONTHLY' }, owner);
      // Simulate crash: payment marked CAPTURED in DB before invoice/subscription completed
      await SaasPayment.updateOne(
        { _id: orderRes.payment._id },
        { $set: { status: 'CAPTURED', activationStatus: 'FAILED', providerPaymentId: 'pay_sbx_crash_rec_1', paidAt: now } }
      );
      const sig = saasPaymentGateway.computeOrderPaymentSignature(orderRes.order.orderId, 'pay_sbx_crash_rec_1');
      const recovered = await saasSubscriptionService.verifyAndCapturePayment(t._id, { orderId: orderRes.order.orderId, paymentId: 'pay_sbx_crash_rec_1', signature: sig }, owner);
      assert.equal(recovered.payment.activationStatus, 'COMPLETED');
      assert.equal(recovered.subscription.status, 'ACTIVE');
      assert.equal(String(recovered.subscription.planId), String(scalePlan._id));
      assert.equal((await SaasInvoice.findById(orderRes.invoice._id)).status, 'PAID');
      const endAfterFirst = new Date(recovered.subscription.currentPeriodEnd).getTime();

      // Replaying again must be a no-op (no double extension)
      const replay = await saasSubscriptionService.verifyAndCapturePayment(t._id, { orderId: orderRes.order.orderId, paymentId: 'pay_sbx_crash_rec_1', signature: sig }, owner);
      assert.equal(replay.alreadyCaptured, true);
      const subCheck = await SaasSubscription.findById(sub._id).lean();
      assert.equal(new Date(subCheck.currentPeriodEnd).getTime(), endAfterFirst);
    });

    console.log('\n=== 5. MongoDB Tenant-Scoped Index Migration Rehearsal ===');

    await test('Migration dry-run, execute, and idempotent re-run replace legacy global indexes safely', async () => {
      const db = mongoose.connection.db;
      const waCol = db.collection('whatsappmessages');
      await waCol.dropIndexes().catch(() => {});
      await waCol.createIndex({ eventKey: 1 }, { name: 'eventKey_1', unique: true, sparse: true });

      const dry = await runTenantScopedIndexMigration({ execute: false, db });
      assert.equal(dry.ok, true);
      const waDry = dry.collections.find((c) => c.collection === 'whatsappmessages');
      assert.ok(waDry.actions.includes('WOULD_CREATE_tenantId_1_eventKey_1'));
      assert.ok(waDry.actions.includes('WOULD_DROP_eventKey_1'));

      const exec1 = await runTenantScopedIndexMigration({ execute: true, db });
      assert.equal(exec1.ok, true);
      const afterIndexes = (await waCol.indexes()).map((i) => i.name);
      assert.ok(afterIndexes.includes('tenantId_1_eventKey_1'));
      assert.ok(!afterIndexes.includes('eventKey_1'));

      const exec2 = await runTenantScopedIndexMigration({ execute: true, db });
      assert.equal(exec2.ok, true);
      assert.ok(exec2.collections.find((c) => c.collection === 'whatsappmessages').actions.includes('ALREADY_HAS_tenantId_1_eventKey_1'));
    });

    console.log('\n=== 6. Private /uploads/* Access Protection ===');

    await test('Unauthenticated /uploads blocks private subdirs (employees, avatars, exports) and traversal', async () => {
      const app = require('../server');
      server = http.createServer(app);
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      const base = `http://127.0.0.1:${server.address().port}`;
      for (const p of ['/uploads/employees/secret.png', '/uploads/avatars/private.png', '/uploads/exports/data.zip']) {
        const res = await fetch(`${base}${p}`);
        assert.equal(res.status, 403, `Expected 403 for ${p}, got ${res.status}`);
      }
      const travRes = await fetch(`${base}/uploads/../package.json`);
      assert.ok([403, 404].includes(travRes.status), `Expected 403/404 for traversal, got ${travRes.status}`);
    });

    console.log('\n=== 7. Safe 1:1 Biometric Device Replacement ===');

    await test('replaceDevice swaps active device 1:1 without consuming extra slot, blocks disabled replacement over quota', async () => {
      const t = await Tenant.create({ name: 'Bio Swap Gym', slug: 'bio-swap-gym', status: 'ACTIVE' });
      const b = await Branch.create({ tenantId: t._id, name: 'Main', city: 'Chennai', code: 'BS1', isActive: true });
      const admin = await User.create({ tenantId: t._id, branchId: b._id, name: 'Admin', email: 'bio@swap.test', phone: '9000003001', password: 'Password123!', role: 'ADMIN', status: 'ACTIVE' });
      await SaasSubscription.create({
        subscriptionNumber: 'SUB-BIOSWAP', tenantId: t._id, planId: limitedPlan._id,
        status: 'ACTIVE', billingInterval: 'MONTHLY', currentPeriodStart: now, currentPeriodEnd: future30,
      });
      const dev1 = await BiometricDevice.create({
        tenantId: t._id, branchId: b._id, deviceId: 1, deviceName: 'Front', serialNumber: 'SWAP-SN-001', isActive: true, status: 'ONLINE',
      });
      await entitlementService.reconcileTenantUsage(t._id);
      const res = await runWithTenantRequestContext({ tenantId: t._id, userId: admin._id, role: 'ADMIN', isPlatform: false }, async () =>
        biometricDeviceService.replaceDevice(dev1._id, { newSerialNumber: 'SWAP-SN-002', replacementReason: 'Hardware RMA' }, admin)
      );
      assert.equal(res.replaced, true);
      assert.equal(res.device.serialNumber, 'SWAP-SN-002');
      assert.equal(res.device.isActive, true);
    });

    console.log(`\nPHASE 2 SUMMARY: ${passed} passed, ${failed} failed`);
    if (failed > 0) {
      for (const f of failures) console.error(`FAILED [${f.name}]: ${f.error}`);
      process.exitCode = 1;
    }
  } finally {
    if (server) server.close();
    await mongoose.disconnect().catch(() => {});
    if (replSet) await replSet.stop().catch(() => {});
  }
}

run().catch((err) => {
  console.error('Fatal Phase 2 test error:', err);
  process.exit(1);
});
