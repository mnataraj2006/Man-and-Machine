const assert = require('assert');
const { createTestEnvironment } = require('./testEnvironment');

async function run() {
  const env = await createTestEnvironment({ name: 'membership_renewal' });
  const app = require('../server');
  const { markTestServer } = require('../scripts/testSafetyGuard');
  const http = require('http');
  const jwt = require('jsonwebtoken');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const MembershipPlan = require('../models/MembershipPlan');
  const Membership = require('../models/Membership');
  const Invoice = require('../models/Invoice');
  const Payment = require('../models/Payment');
  const FinanceConfig = require('../models/FinanceConfig');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
  const { runWithSystemTenantContext } = require('../utils/tenantContext');
  const { calculateExpiryDateStr } = require('../services/membershipRenewalService');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const signToken = (user) =>
    jwt.sign({ id: user._id, role: user.role, tenantId: user.tenantId, tokenVersion: user.tokenVersion ?? 0 }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    });

  const api = async (path, { method = 'GET', token, body, headers = {} } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  try {
    // Ensure all collection indexes are built before starting multi-document transactions
    await Promise.all([
      ClientProfile.init(),
      Membership.init(),
      Invoice.init(),
      Payment.init(),
      MembershipPlan.init(),
      FinanceConfig.init(),
      BiometricDevice.init(),
      BiometricEnrollment.init(),
      BiometricDeviceCommand.init(),
    ]);

    // 1. Calendar / Month-End / Leap-Year Unit Assertions
    assert.strictEqual(
      calculateExpiryDateStr({ startDateStr: '2026-01-31', plan: { planType: 'MONTHLY', durationMonths: 1, durationDays: 30 } }),
      '2026-02-27',
      'Non-leap Feb month-end inclusive expiry'
    );
    assert.strictEqual(
      calculateExpiryDateStr({ startDateStr: '2024-01-31', plan: { planType: 'MONTHLY', durationMonths: 1, durationDays: 30 } }),
      '2024-02-28',
      'Leap year Feb month-end inclusive expiry'
    );
    assert.strictEqual(
      calculateExpiryDateStr({ startDateStr: '2026-12-11', plan: { planType: 'MONTHLY', durationMonths: 1, durationDays: 30 } }),
      '2027-01-10',
      'Dec 11 + 1 month inclusive expiry'
    );
    assert.strictEqual(
      calculateExpiryDateStr({ startDateStr: '2026-01-01', plan: { planType: 'CUSTOM', durationDays: 15, durationMonths: 0 } }),
      '2026-01-15',
      'Custom 15-day inclusive expiry'
    );

    // 2. Seed Tenant A & Tenant B
    const saasPlan = await SaasPlan.create({
      code: 'PRO',
      name: 'Pro Plan',
      slug: 'pro',
      pricing: { monthly: 2999, quarterly: 8499, annual: 29990 },
      enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'FINANCE_MANAGEMENT', 'BIOMETRIC_ACCESS'],
      limits: { maxBranches: -1, maxActiveClients: -1 },
      isActive: true,
    });

    const tenantA = await Tenant.create({ name: 'Alpha Gym', slug: 'alpha-gym', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Beta Gym', slug: 'beta-gym', status: 'ACTIVE' });

    await SaasSubscription.create([
      { tenantId: tenantA._id, planId: saasPlan._id, subscriptionNumber: 'SUB-A-001', status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000 * 30) },
      { tenantId: tenantB._id, planId: saasPlan._id, subscriptionNumber: 'SUB-B-001', status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000 * 30) },
    ]);

    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Alpha Main', city: 'Chennai', code: 'ALP', isActive: true });
    const branchA2 = await Branch.create({ tenantId: tenantA._id, name: 'Alpha North', city: 'Chennai', code: 'ALN', isActive: true });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Beta Main', city: 'Madurai', code: 'BET', isActive: true });

    await FinanceConfig.create({
      tenantId: tenantA._id,
      key: 'default',
      invoiceSettings: { prefix: 'ALP', receiptPrefix: 'RCP', gstEnabled: true, gstRate: 18 },
    });

    const ownerA = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Owner A', email: 'ownera@test.com', phone: '9000001001', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });
    const receptionistA = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Recep A', email: 'recepa@test.com', phone: '9000001002', password: 'Password123!', role: 'RECEPTIONIST', status: 'ACTIVE' });
    const trainerA = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Trainer A', email: 'trainera@test.com', phone: '9000001003', password: 'Password123!', role: 'TRAINER', status: 'ACTIVE' });
    const ownerB = await User.create({ tenantId: tenantB._id, branchId: branchB._id, name: 'Owner B', email: 'ownerb@test.com', phone: '9000001004', password: 'Password123!', role: 'GYM_OWNER', status: 'ACTIVE' });

    const ownerAToken = signToken(ownerA);
    const recepAToken = signToken(receptionistA);
    const trainerAToken = signToken(trainerA);
    const ownerBToken = signToken(ownerB);

    const plan1M = await MembershipPlan.create({
      tenantId: tenantA._id,
      name: '1 Month Starter',
      planType: 'MONTHLY',
      durationDays: 30,
      durationMonths: 1,
      price: 1500,
      isActive: true,
      branchPricing: [{ branchId: branchA._id, isAvailable: true, basePrice: 1500, joiningFee: 500, finalPrice: 1500 }],
    });
    const plan3M = await MembershipPlan.create({
      tenantId: tenantA._id,
      name: '3 Months Pro',
      planType: 'QUARTERLY',
      durationDays: 90,
      durationMonths: 3,
      price: 4000,
      isActive: true,
      branchPricing: [{ branchId: branchA._id, isAvailable: true, basePrice: 4000, joiningFee: 0, finalPrice: 4000 }],
    });
    const inactivePlan = await MembershipPlan.create({
      tenantId: tenantA._id,
      name: 'Archived Legacy Plan',
      planType: 'MONTHLY',
      durationDays: 30,
      durationMonths: 1,
      price: 999,
      isActive: false,
    });
    const otherBranchPlan = await MembershipPlan.create({
      tenantId: tenantA._id,
      name: 'North Branch Only',
      planType: 'MONTHLY',
      durationDays: 30,
      durationMonths: 1,
      branchId: branchA2._id,
      price: 2000,
      isActive: true,
    });
    const planB = await MembershipPlan.create({
      tenantId: tenantB._id,
      name: 'Beta Plan',
      planType: 'MONTHLY',
      durationDays: 30,
      durationMonths: 1,
      price: 2500,
      isActive: true,
    });

    // Member 1: Active membership (advance renewal) + previous unpaid invoice
    const member1 = await ClientProfile.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Arjun Active', email: 'arjun@test.com', phone: '9000000001', clientId: 'MEM-001', status: 'ACTIVE' });
    const now = new Date();
    const activeStart = new Date(now.getTime() - 10 * 86400000);
    const activeExp = new Date(now.getTime() + 5 * 86400000);
    const mem1Old = await Membership.create({
      tenantId: tenantA._id,
      clientProfileId: member1._id,
      branchId: branchA._id,
      planId: plan1M._id,
      planName: plan1M.name,
      status: 'ACTIVE',
      startDate: activeStart,
      expiryDate: activeExp,
      durationDays: 30,
      durationMonths: 1,
      finalAmount: 1500,
    });
    await Invoice.create({
      tenantId: tenantA._id,
      invoiceNumber: 'ALP-ALP-2026-000001',
      clientProfileId: member1._id,
      branchId: branchA._id,
      category: 'PERSONAL_TRAINING',
      description: 'Previous PT Balance',
      subtotal: 1000,
      totalAmount: 1000,
      paidAmount: 400,
      balanceAmount: 600,
      status: 'PARTIALLY_PAID',
    });

    // Biometric device (offline) + enrollment for Member 1
    const deviceA = await BiometricDevice.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      deviceId: 1,
      deviceName: 'Main Gate X2008',
      serialNumber: 'SN-ALP-001',
      communicationProtocol: 'ADMS',
      accessControlSyncEnabled: true,
      status: 'OFFLINE',
      isActive: true,
    });
    await BiometricEnrollment.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientProfileId: member1._id,
      assignedDeviceId: deviceA._id,
      biometricUserId: '101',
      status: 'ENROLLED',
      consentStatus: 'GRANTED',
      accessState: 'ALLOWED',
      appliedAccessGroup: 1,
      appliedTimezone: '0000000100000000',
      accessSyncStatus: 'CONFIRMED',
    });

    // 3. Test Context + Advance Renewal + Percentage Discount + GST + Idempotency
    const ctx1 = await api(`/api/admin/memberships/renewal-context?clientProfileId=${member1._id}`, { token: ownerAToken });
    assert.strictEqual(ctx1.status, 200, `ctx1 failed: ${ctx1.status} ${JSON.stringify(ctx1.data)}`);
    assert.strictEqual(ctx1.data.currentStatus.state, 'EXPIRING_SOON');
    assert.strictEqual(ctx1.data.previousOutstandingBalance, 600);
    assert.strictEqual(ctx1.data.eligiblePlans.length, 2, 'Only active eligible plans for branchA');

    // Receptionist cannot apply discount (403)
    const recepDisc = await api('/api/admin/memberships/renew', {
      method: 'POST',
      token: recepAToken,
      headers: { 'Idempotency-Key': 'idem-recep-disc' },
      body: {
        clientProfileId: member1._id,
        planId: plan3M._id,
        startDateStr: ctx1.data.defaultStartDateStr,
        discountType: 'FIXED',
        discountValue: 200,
        discountReason: 'Unauthorized',
        paymentOption: 'PAID_IN_FULL',
        paymentMethod: 'CASH',
      },
    });
    assert.strictEqual(recepDisc.status, 403);

    // Trainer cannot renew at all (403)
    const trainerRenew = await api('/api/admin/memberships/renew', {
      method: 'POST',
      token: trainerAToken,
      headers: { 'Idempotency-Key': 'idem-trainer' },
      body: { clientProfileId: member1._id, planId: plan1M._id },
    });
    assert.strictEqual(trainerRenew.status, 403);

    // Owner B (cross-tenant) cannot access Member 1 (404)
    const crossTenant = await api(`/api/admin/memberships/renewal-context?clientProfileId=${member1._id}`, { token: ownerBToken });
    assert.strictEqual(crossTenant.status, 404);

    // Owner A cannot select Tenant B's plan or inactive/other-branch plan (400)
    const badPlan = await api('/api/admin/memberships/renew', {
      method: 'POST',
      token: ownerAToken,
      headers: { 'Idempotency-Key': 'idem-bad-plan' },
      body: { clientProfileId: member1._id, planId: planB._id, paymentOption: 'PAID_IN_FULL', paymentMethod: 'CASH' },
    });
    assert.strictEqual(badPlan.status, 400);

    const inactivePlanRes = await api('/api/admin/memberships/renew', {
      method: 'POST',
      token: ownerAToken,
      headers: { 'Idempotency-Key': 'idem-inactive-plan' },
      body: { clientProfileId: member1._id, planId: inactivePlan._id, paymentOption: 'PAID_IN_FULL', paymentMethod: 'CASH' },
    });
    assert.strictEqual(inactivePlanRes.status, 400);

    const otherBrPlanRes = await api('/api/admin/memberships/renew', {
      method: 'POST',
      token: ownerAToken,
      headers: { 'Idempotency-Key': 'idem-other-br-plan' },
      body: { clientProfileId: member1._id, planId: otherBranchPlan._id, paymentOption: 'PAID_IN_FULL', paymentMethod: 'CASH' },
    });
    assert.strictEqual(otherBrPlanRes.status, 400);

    // Valid advance renewal with 10% discount on 4000 => 3600 + 18% GST (648) = 4248, Partial payment 2000
    const idemKey1 = 'idem-valid-advance-1';
    const renew1 = await api('/api/admin/memberships/renew', {
      method: 'POST',
      token: ownerAToken,
      headers: { 'Idempotency-Key': idemKey1 },
      body: {
        clientProfileId: member1._id,
        planId: plan3M._id,
        startDateStr: ctx1.data.defaultStartDateStr,
        discountType: 'PERCENTAGE',
        discountValue: 10,
        discountReason: 'Loyalty 10%',
        paymentOption: 'PARTIAL',
        amountReceived: 2000,
        paymentMethod: 'UPI',
        transactionReference: 'UPI-998877',
      },
    });
    assert.strictEqual(renew1.status, 200, `Expected 200, got ${renew1.status}: ${renew1.data.message}`);
    assert.strictEqual(renew1.data.summary.totalPayable, 4248);
    assert.strictEqual(renew1.data.summary.amountReceived, 2000);
    assert.strictEqual(renew1.data.summary.newOutstanding, 2248);
    assert.strictEqual(renew1.data.summary.totalAccountOutstanding, 2848); // 2248 + 600 previous
    assert.strictEqual(renew1.data.invoice.status, 'PARTIALLY_PAID');
    // Device A is seeded OFFLINE with accessControlSyncEnabled=true, so renewal must queue sync cleanly.
    assert.strictEqual(renew1.data.biometricSync.status, 'SYNC_QUEUED_DEVICE_OFFLINE');
    assert.strictEqual(renew1.data.biometricSync.eligibleNow, true);
    assert.ok(renew1.data.biometricSync.queuedCommandsCount >= 1, 'Expected at least 1 queued offline biometric command');

    // Old membership must be preserved untouched
    const mem1Check = await runWithSystemTenantContext(tenantA._id, 'test', () => Membership.findById(mem1Old._id).lean());
    assert.ok(mem1Check);
    assert.strictEqual(new Date(mem1Check.expiryDate).getTime(), activeExp.getTime(), 'Original membership expiry preserved');

    // Idempotent replay with same key must NOT create duplicate membership/invoice/payment
    const replay1 = await api('/api/admin/memberships/renew', {
      method: 'POST',
      token: ownerAToken,
      headers: { 'Idempotency-Key': idemKey1 },
      body: {
        clientProfileId: member1._id,
        planId: plan3M._id,
        startDateStr: ctx1.data.defaultStartDateStr,
        discountType: 'PERCENTAGE',
        discountValue: 10,
        discountReason: 'Loyalty 10%',
        paymentOption: 'PARTIAL',
        amountReceived: 2000,
        paymentMethod: 'UPI',
        transactionReference: 'UPI-998877',
      },
    });
    assert.strictEqual(replay1.status, 200);
    assert.strictEqual(replay1.data.idempotentReplay, true);
    assert.strictEqual(replay1.data.invoice.invoiceNumber, renew1.data.invoice.invoiceNumber);

    // Overlapping date attempt must fail (409)
    const overlapRes = await api('/api/admin/memberships/renew', {
      method: 'POST',
      token: ownerAToken,
      headers: { 'Idempotency-Key': 'idem-overlap' },
      body: {
        clientProfileId: member1._id,
        planId: plan1M._id,
        startDateStr: ctx1.data.defaultStartDateStr,
        paymentOption: 'PAID_IN_FULL',
        paymentMethod: 'CASH',
      },
    });
    assert.strictEqual(overlapRes.status, 409);

    // 4. Expired Member with Offline Biometric Device -> Unpaid vs Paid -> Queued Sync
    const member2 = await ClientProfile.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Meera Expired', email: 'meera@test.com', phone: '9000000002', clientId: 'MEM-002', status: 'ACTIVE' });
    await Membership.create({
      tenantId: tenantA._id,
      clientProfileId: member2._id,
      branchId: branchA._id,
      planId: plan1M._id,
      planName: plan1M.name,
      status: 'EXPIRED',
      startDate: new Date(now.getTime() - 40 * 86400000),
      expiryDate: new Date(now.getTime() - 10 * 86400000),
      finalAmount: 1500,
    });
    await BiometricEnrollment.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientProfileId: member2._id,
      assignedDeviceId: deviceA._id,
      biometricUserId: '102',
      status: 'ENROLLED',
      consentStatus: 'GRANTED',
      accessState: 'DENIED',
      accessDenialReason: 'MEMBERSHIP_EXPIRED',
    });

    const ctx2 = await api(`/api/admin/memberships/renewal-context?clientProfileId=${member2._id}`, { token: ownerAToken });
    assert.strictEqual(ctx2.status, 200);
    assert.strictEqual(ctx2.data.currentStatus.state, 'EXPIRED');
    assert.strictEqual(ctx2.data.defaultStartDateStr, ctx2.data.todayDateStr, 'Expired renewal defaults to today, never backdates');

    const renew2 = await api('/api/admin/memberships/renew', {
      method: 'POST',
      token: ownerAToken,
      headers: { 'Idempotency-Key': 'idem-expired-2' },
      body: {
        clientProfileId: member2._id,
        planId: plan1M._id,
        startDateStr: ctx2.data.todayDateStr,
        paymentOption: 'PAID_IN_FULL',
        paymentMethod: 'CASH',
      },
    });
    assert.strictEqual(renew2.status, 200);
    assert.strictEqual(renew2.data.biometricSync.status, 'SYNC_QUEUED_DEVICE_OFFLINE');
    assert.strictEqual(renew2.data.biometricSync.hardwareVerified, false);

    // Verify BiometricEnrollment PIN 102 preserved and command queued
    const bio2 = await runWithSystemTenantContext(tenantA._id, 'test', () => BiometricEnrollment.findOne({ clientProfileId: member2._id }).lean());
    assert.strictEqual(bio2.biometricUserId, '102', 'Biometric PIN preserved');
    const cmds2 = await runWithSystemTenantContext(tenantA._id, 'test', () => BiometricDeviceCommand.find({ deviceId: deviceA._id }).lean());
    assert.ok(cmds2.length >= 1, 'Device sync command queued for offline device');

    // 5. Suspended Member -> Financial Renewal Succeeds, Access Remains Restricted
    const member3 = await ClientProfile.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Karthik Suspended', email: 'karthik@test.com', phone: '9000000003', clientId: 'MEM-003', status: 'SUSPENDED' });
    await BiometricEnrollment.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientProfileId: member3._id,
      assignedDeviceId: deviceA._id,
      biometricUserId: '103',
      status: 'ENROLLED',
      consentStatus: 'GRANTED',
      accessState: 'DENIED',
      accessDenialReason: 'MEMBERSHIP_SUSPENDED',
    });

    const renew3 = await api('/api/admin/memberships/renew', {
      method: 'POST',
      token: ownerAToken,
      headers: { 'Idempotency-Key': 'idem-suspended-3' },
      body: {
        clientProfileId: member3._id,
        planId: plan1M._id,
        paymentOption: 'UNPAID',
      },
    });
    assert.strictEqual(renew3.status, 200);
    assert.strictEqual(renew3.data.membership.status, 'PAUSED');
    assert.strictEqual(renew3.data.invoice.status, 'PENDING');
    assert.strictEqual(renew3.data.summary.amountReceived, 0);
    assert.strictEqual(renew3.data.biometricSync.status, 'SUSPENDED_RESTRICTED');
    assert.strictEqual(renew3.data.biometricSync.eligibleNow, false);

    // Unpaid renewal must NOT create a fake Payment record
    const pay3Count = await runWithSystemTenantContext(tenantA._id, 'test', () => Payment.countDocuments({ membershipId: renew3.data.membership._id }));
    assert.strictEqual(pay3Count, 0, 'No fake Payment created for UNPAID renewal');

    console.log('PASS: Membership renewal workflow, calendar dates, financial/tax/discount rules, idempotency, multi-tenant RBAC, and biometric sync verified on isolated fixtures.');
  } finally {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('FAIL:', err);
    process.exit(1);
  });
