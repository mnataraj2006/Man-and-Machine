const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'memberships_redesign' });
  const app = require('../server');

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
  const BiometricUserMapping = require('../models/BiometricUserMapping');
  const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');

  const {
    evaluateMembershipValidity,
    endOfDayInTz,
    startOfDayInTz,
    addDaysToDateStr,
    getDatePartsInTz,
  } = require('../services/membershipValidityService');
  const { resolveMembershipFinancials } = require('../services/membershipFinancialService');
  const { evaluateClientMembershipEligibility } = require('../services/membershipEligibilityService');
  const {
    syncMemberBiometricAccessOnMembershipChange,
    getMemberBiometricAccessSummary,
  } = require('../services/biometricAccessControlService');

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
    // =========================================================================
    // 1. EXPIRY BOUNDARY UNIT TESTS (Asia/Kolkata local gym time)
    // =========================================================================
    {
      const tz = 'Asia/Kolkata';
      const todayStr = getDatePartsInTz(new Date(), tz).dateStr;
      const startDate = startOfDayInTz(addDaysToDateStr(todayStr, -29), tz);
      const expiryDate = endOfDayInTz(todayStr, tz);

      // 1 second before midnight local time (23:59:58.000) -> VALID today
      const oneSecBefore = new Date(expiryDate.getTime() - 1999);
      const vBefore = evaluateMembershipValidity(
        { status: 'ACTIVE', startDate, expiryDate },
        { timezone: tz, now: oneSecBefore }
      );
      assert.strictEqual(vBefore.isValidToday, true, 'Membership ending today must be valid 1s before midnight');
      assert.strictEqual(vBefore.effectiveStatus, 'EXPIRING_SOON', 'Membership ending today is EXPIRING_SOON');
      assert.strictEqual(vBefore.expiryLabel, 'Expires today', 'Expiry label on final day must be "Expires today"');
      assert.strictEqual(vBefore.daysRemaining, 0);

      // Exact boundary (23:59:59.999) -> VALID today
      const vExact = evaluateMembershipValidity(
        { status: 'ACTIVE', startDate, expiryDate },
        { timezone: tz, now: expiryDate }
      );
      assert.strictEqual(vExact.isValidToday, true, 'Membership must be valid through 23:59:59.999 local time');

      // 1 second after midnight local time -> EXPIRED
      const oneSecAfter = new Date(expiryDate.getTime() + 1001);
      const vAfter = evaluateMembershipValidity(
        { status: 'ACTIVE', startDate, expiryDate },
        { timezone: tz, now: oneSecAfter }
      );
      assert.strictEqual(vAfter.isValidToday, false, 'Membership must be expired 1s after midnight');
      assert.strictEqual(vAfter.effectiveStatus, 'EXPIRED');
      assert.strictEqual(vAfter.expiryLabel, 'Expired 1 day ago');

      // 7-day EXPIRING_SOON window vs 8+ days ACTIVE
      const in7Days = endOfDayInTz(addDaysToDateStr(todayStr, 7), tz);
      const v7 = evaluateMembershipValidity(
        { status: 'ACTIVE', startDate, expiryDate: in7Days },
        { timezone: tz, now: startOfDayInTz(todayStr, tz) }
      );
      assert.strictEqual(v7.effectiveStatus, 'EXPIRING_SOON', '7 days remaining should be EXPIRING_SOON');

      const in8Days = endOfDayInTz(addDaysToDateStr(todayStr, 8), tz);
      const v8 = evaluateMembershipValidity(
        { status: 'ACTIVE', startDate, expiryDate: in8Days },
        { timezone: tz, now: startOfDayInTz(todayStr, tz) }
      );
      assert.strictEqual(v8.effectiveStatus, 'ACTIVE', '8 days remaining should be ACTIVE');

      // UPCOMING membership (starts tomorrow)
      const tomorrowStart = startOfDayInTz(addDaysToDateStr(todayStr, 1), tz);
      const tomorrowExp = endOfDayInTz(addDaysToDateStr(todayStr, 30), tz);
      const vUpcoming = evaluateMembershipValidity(
        { status: 'ACTIVE', startDate: tomorrowStart, expiryDate: tomorrowExp },
        { timezone: tz, now: startOfDayInTz(todayStr, tz) }
      );
      assert.strictEqual(vUpcoming.effectiveStatus, 'UPCOMING');
      assert.strictEqual(vUpcoming.isValidToday, false);
      assert.strictEqual(vUpcoming.expiryLabel, 'Starts tomorrow');
    }

    // =========================================================================
    // 2. FINANCIAL INTEGRITY UNIT TESTS (FREE vs DISCOUNTED_ZERO vs NOT_RECORDED vs UNPAID/PARTIAL/PAID)
    // =========================================================================
    {
      const freeFin = resolveMembershipFinancials({ isFree: true, basePrice: 0, finalAmount: 0 });
      assert.strictEqual(freeFin.feeStatus, 'FREE');
      assert.strictEqual(freeFin.paymentStatus, 'FREE');
      assert.strictEqual(freeFin.finalAgreedFee, 0);
      assert.strictEqual(freeFin.outstandingAmount, 0);

      const discZeroFin = resolveMembershipFinancials({
        isFree: false,
        basePrice: 2000,
        discountAmount: 2000,
        finalAmount: 0,
      });
      assert.strictEqual(discZeroFin.feeStatus, 'DISCOUNTED_ZERO');
      assert.strictEqual(discZeroFin.finalAgreedFee, 0);
      assert.strictEqual(discZeroFin.originalFee, 2000);

      const notRecordedFin = resolveMembershipFinancials({
        isFree: false,
        feeStatus: 'NOT_RECORDED',
        feeNotRecorded: true,
        finalAmount: null,
        amount: null,
        planId: { price: 1500, isFree: false },
      });
      assert.strictEqual(notRecordedFin.feeStatus, 'NOT_RECORDED');
      assert.strictEqual(notRecordedFin.paymentStatus, 'NOT_RECORDED');
      assert.strictEqual(notRecordedFin.finalAgreedFee, null, 'Missing fee must NEVER be converted to 0');
      assert.strictEqual(notRecordedFin.originalFee, null, 'Must NEVER substitute current plan price');

      const unpaidFin = resolveMembershipFinancials({ isFree: false, basePrice: 1500, finalAmount: 1500, paidAmount: 0 });
      assert.strictEqual(unpaidFin.feeStatus, 'RECORDED');
      assert.strictEqual(unpaidFin.paymentStatus, 'UNPAID');
      assert.strictEqual(unpaidFin.outstandingAmount, 1500);

      const partialFin = resolveMembershipFinancials(
        { isFree: false, basePrice: 1500, finalAmount: 1500 },
        [{ status: 'PAID', amount: 500 }]
      );
      assert.strictEqual(partialFin.feeStatus, 'RECORDED');
      assert.strictEqual(partialFin.paymentStatus, 'PARTIAL');
      assert.strictEqual(partialFin.amountPaid, 500);
      assert.strictEqual(partialFin.outstandingAmount, 1000);

      const paidFin = resolveMembershipFinancials(
        { isFree: false, basePrice: 1500, finalAmount: 1500 },
        [{ status: 'PAID', amount: 1500 }]
      );
      assert.strictEqual(paidFin.feeStatus, 'RECORDED');
      assert.strictEqual(paidFin.paymentStatus, 'PAID');
      assert.strictEqual(paidFin.outstandingAmount, 0);
    }

    // =========================================================================
    // 3. SEED TENANTS, BRANCHES, USERS, PLANS, CLIENTS & BIOMETRIC DEVICES
    // =========================================================================
    const saasPlan = await SaasPlan.create({
      code: 'PRO_MEM_REDESIGN',
      name: 'Pro Plan',
      slug: 'pro-mem-redesign',
      pricing: { monthly: 2999, quarterly: 8499, annual: 29990 },
      enabledFeatures: [
        'GYM_ADMINISTRATION',
        'CLIENT_MANAGEMENT',
        'MEMBERSHIP_MANAGEMENT',
        'FINANCE_MANAGEMENT',
        'BIOMETRIC_ACCESS',
      ],
      limits: { maxBranches: -1, maxActiveClients: -1, maxBiometricDevices: -1 },
      isActive: true,
    });

    const tenantA = await Tenant.create({ name: 'Titan Fitness', slug: 'titan-fitness', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Apex Fitness', slug: 'apex-fitness', status: 'ACTIVE' });

    await SaasSubscription.create([
      {
        tenantId: tenantA._id,
        planId: saasPlan._id,
        subscriptionNumber: 'SUB-MR-A',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
      },
      {
        tenantId: tenantB._id,
        planId: saasPlan._id,
        subscriptionNumber: 'SUB-MR-B',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
      },
    ]);

    const branchA1 = await Branch.create({
      tenantId: tenantA._id,
      name: 'Titan Main',
      city: 'Chennai',
      code: 'TTM1',
      timezone: 'Asia/Kolkata',
      isActive: true,
    });
    const branchA2 = await Branch.create({
      tenantId: tenantA._id,
      name: 'Titan North',
      city: 'Chennai',
      code: 'TTN2',
      timezone: 'Asia/Kolkata',
      isActive: true,
    });
    const branchB1 = await Branch.create({
      tenantId: tenantB._id,
      name: 'Apex Main',
      city: 'Madurai',
      code: 'APM1',
      timezone: 'Asia/Kolkata',
      isActive: true,
    });

    await FinanceConfig.create({
      tenantId: tenantA._id,
      key: 'default',
      invoiceSettings: { prefix: 'TTN', receiptPrefix: 'RCP', gstEnabled: false, gstRate: 0 },
    });

    const ownerA = await User.create({
      tenantId: tenantA._id,
      branchId: null,
      name: 'Owner A',
      email: 'ownera@titan.test',
      phone: '9000011001',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    const managerA1 = await User.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Manager A1',
      email: 'managera1@titan.test',
      phone: '9000011002',
      password: 'Password123!',
      role: 'RECEPTIONIST',
      status: 'ACTIVE',
    });
    const trainerA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Trainer A',
      email: 'trainera@titan.test',
      phone: '9000011003',
      password: 'Password123!',
      role: 'TRAINER',
      status: 'ACTIVE',
    });
    const ownerB = await User.create({
      tenantId: tenantB._id,
      branchId: null,
      name: 'Owner B',
      email: 'ownerb@apex.test',
      phone: '9000011004',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });

    const clientUser1 = await User.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Karthik Raja',
      email: 'karthik@titan.test',
      phone: '9876500001',
      password: 'Password123!',
      role: 'CLIENT',
      status: 'ACTIVE',
    });
    const clientProfile1 = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      userId: clientUser1._id,
      clientId: 'GYM-1001',
      name: 'Karthik Raja',
      phone: '9876500001',
      email: 'karthik@titan.test',
      status: 'ACTIVE',
    });

    const clientUser2 = await User.create({
      tenantId: tenantA._id,
      branchId: branchA2._id,
      name: 'Divya Priya',
      email: 'divya@titan.test',
      phone: '9876500002',
      password: 'Password123!',
      role: 'CLIENT',
      status: 'ACTIVE',
    });
    const clientProfile2 = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA2._id,
      userId: clientUser2._id,
      clientId: 'GYM-1002',
      name: 'Divya Priya',
      phone: '9876500002',
      email: 'divya@titan.test',
      status: 'ACTIVE',
    });

    const planGold = await MembershipPlan.create({
      tenantId: tenantA._id,
      name: 'Gold Monthly',
      planType: 'MONTHLY',
      durationDays: 30,
      durationMonths: 1,
      price: 2000,
      isFree: false,
      isActive: true,
    });
    const planFree = await MembershipPlan.create({
      tenantId: tenantA._id,
      name: 'Complimentary Pass',
      planType: 'CUSTOM',
      durationDays: 14,
      durationMonths: 0,
      price: 0,
      isFree: true,
      isActive: true,
    });

    const ownerAToken = signToken(ownerA);
    const managerA1Token = signToken(managerA1);
    const trainerAToken = signToken(trainerA);
    const client1Token = signToken(clientUser1);
    const ownerBToken = signToken(ownerB);

    // =========================================================================
    // 4. IDEMPOTENCY KEY + HISTORICAL FEE PRESERVATION + ASSIGN WORKFLOW
    // =========================================================================
    const idempKey = 'assign-karthik-001';
    const assignRes1 = await api('/api/admin/memberships', {
      method: 'POST',
      token: ownerAToken,
      body: {
        clientProfileId: clientProfile1._id,
        branchId: branchA1._id,
        planId: planGold._id,
        amount: 2000,
        paidAmount: 500,
        paymentMethod: 'UPI',
        idempotencyKey: idempKey,
      },
    });
    assert.strictEqual(assignRes1.status, 201, `Expected 201 on assign, got ${assignRes1.status}: ${JSON.stringify(assignRes1.data)}`);
    const mem1 = assignRes1.data.membership;
    assert.ok(mem1?._id, 'Created membership must have _id');

    // Duplicate idempotencyKey request -> deduplicated 200, no second membership
    const assignResDup = await api('/api/admin/memberships', {
      method: 'POST',
      token: ownerAToken,
      body: {
        clientProfileId: clientProfile1._id,
        branchId: branchA1._id,
        planId: planGold._id,
        amount: 2000,
        paidAmount: 500,
        paymentMethod: 'UPI',
        idempotencyKey: idempKey,
      },
    });
    assert.strictEqual(assignResDup.status, 200);
    assert.strictEqual(assignResDup.data.deduplicated, true);
    assert.strictEqual(String(assignResDup.data.membership._id), String(mem1._id));

    const memCountAfterDup = await Membership.countDocuments({ tenantId: tenantA._id, clientProfileId: clientProfile1._id });
    assert.strictEqual(memCountAfterDup, 1, 'Duplicate idempotencyKey must not create a second membership');

    // Historical price preservation: change planGold.price to 3500; mem1 financials stay at 2000
    await MembershipPlan.updateOne({ _id: planGold._id }, { $set: { price: 3500 } });
    const detailRes = await api(`/api/admin/memberships/${mem1._id}`, { token: ownerAToken });
    assert.strictEqual(detailRes.status, 200);
    assert.strictEqual(detailRes.data.membership.financials.finalAgreedFee, 2000, 'Historical agreed fee must not change when plan price changes');
    assert.strictEqual(detailRes.data.membership.financials.paymentStatus, 'PARTIAL');
    assert.strictEqual(detailRes.data.membership.financials.amountPaid, 500);
    assert.strictEqual(detailRes.data.membership.financials.outstandingAmount, 1500);

    // Record remaining payment -> PAID
    const payRes = await api(`/api/admin/memberships/${mem1._id}/payments`, {
      method: 'POST',
      token: ownerAToken,
      body: { amount: 1500, paymentMethod: 'CASH', notes: 'Balance cleared' },
    });
    assert.strictEqual(payRes.status, 200);
    const detailAfterPay = await api(`/api/admin/memberships/${mem1._id}`, { token: ownerAToken });
    assert.strictEqual(detailAfterPay.data.membership.financials.paymentStatus, 'PAID');
    assert.strictEqual(detailAfterPay.data.membership.financials.outstandingAmount, 0);

    // =========================================================================
    // 5. COMPLIMENTARY EXTENSION (NO FAKE PAYMENT/INVOICE) + FREEZE & RESUME
    // =========================================================================
    const invCountBeforeExt = await Invoice.countDocuments({ tenantId: tenantA._id, membershipId: mem1._id });
    const payCountBeforeExt = await Payment.countDocuments({ tenantId: tenantA._id, membershipId: mem1._id });
    const prevExpiry = new Date(mem1.expiryDate);

    const extRes = await api(`/api/admin/memberships/${mem1._id}/extend`, {
      method: 'POST',
      token: ownerAToken,
      body: { additionalDays: 5, isComplimentary: true, reason: 'Goodwill extension' },
    });
    assert.strictEqual(extRes.status, 200);
    assert.ok(new Date(extRes.data.membership.expiryDate) > prevExpiry, 'Expiry date must advance on extend');
    assert.strictEqual(extRes.data.membership.extensionHistory.length, 1);

    const invCountAfterExt = await Invoice.countDocuments({ tenantId: tenantA._id, membershipId: mem1._id });
    const payCountAfterExt = await Payment.countDocuments({ tenantId: tenantA._id, membershipId: mem1._id });
    assert.strictEqual(invCountAfterExt, invCountBeforeExt, 'Complimentary extension must NOT create a fake invoice');
    assert.strictEqual(payCountAfterExt, payCountBeforeExt, 'Complimentary extension must NOT create a fake payment');

    // Freeze & Resume
    const freezeRes = await api(`/api/admin/memberships/${mem1._id}/freeze`, {
      method: 'POST',
      token: ownerAToken,
      body: { reason: 'Travel' },
    });
    assert.strictEqual(freezeRes.status, 200);
    assert.strictEqual(freezeRes.data.membership.status, 'FROZEN');

    const resumeRes = await api(`/api/admin/memberships/${mem1._id}/resume`, {
      method: 'POST',
      token: ownerAToken,
      body: { reason: 'Returned', extendByFrozenDays: true },
    });
    assert.strictEqual(resumeRes.status, 200);
    assert.strictEqual(resumeRes.data.membership.status, 'ACTIVE');
    assert.ok(resumeRes.data.membership.freezeHistory.length >= 2, 'Freeze and resume history must be recorded');

    // =========================================================================
    // 6. EARLY RENEWAL & EXPIRED RENEWAL
    // =========================================================================
    const preRenewExp = new Date(resumeRes.data.membership.expiryDate);
    const renewCtx = await api(`/api/admin/memberships/renewal-context?clientProfileId=${clientProfile1._id}`, {
      token: ownerAToken,
    });
    assert.strictEqual(renewCtx.status, 200);
    const earlyRenewRes = await api('/api/admin/memberships/renew', {
      method: 'POST',
      token: ownerAToken,
      headers: { 'Idempotency-Key': 'idem-early-renew-karthik-1' },
      body: {
        clientProfileId: clientProfile1._id,
        planId: planGold._id,
        startDateStr: renewCtx.data.defaultStartDateStr,
        paymentOption: 'PAID_IN_FULL',
        paymentMethod: 'UPI',
      },
    });
    assert.strictEqual(earlyRenewRes.status, 200, `Expected 200 on early renewal, got ${earlyRenewRes.status}: ${JSON.stringify(earlyRenewRes.data)}`);
    assert.ok(
      new Date(earlyRenewRes.data.membership.startDate) >= new Date(preRenewExp.getTime() - 86400000),
      'Early renewal should preserve remaining days by starting after prior expiry'
    );

    // =========================================================================
    // 7. BIOMETRIC INTEGRATION & MULTI-MEMBERSHIP SAFETY (SIMULATED DB/SERVICE)
    // =========================================================================
    const bioDevice = await BiometricDevice.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      deviceId: 1,
      deviceName: 'Main Gate ZKTeco',
      serialNumber: 'ZK-TEST-1001',
      communicationProtocol: 'ADMS',
      accessControlSyncEnabled: true,
      status: 'ONLINE',
      isActive: true,
    });
    const enrollment = await BiometricEnrollment.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientProfileId: clientProfile1._id,
      userId: clientUser1._id,
      biometricUserId: '1001',
      status: 'ENROLLED',
      faceEnrollmentStatus: 'ENROLLED',
      fingerprintEnrollmentStatus: 'ENROLLED',
      accessStatus: 'ALLOWED',
    });
    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      deviceId: bioDevice._id,
      clientProfileId: clientProfile1._id,
      subjectType: 'CLIENT',
      biometricUserId: '1001',
      status: 'ACTIVE',
      syncStatus: 'SYNCED',
    });

    // Assign an overlapping active membership starting today so client has 2 active memberships today
    const overlapActiveRes = await api('/api/admin/memberships', {
      method: 'POST',
      token: ownerAToken,
      body: {
        clientProfileId: clientProfile1._id,
        branchId: branchA1._id,
        planId: planFree._id,
        amount: 0,
      },
    });
    assert.strictEqual(overlapActiveRes.status, 201);
    const overlapActiveId = overlapActiveRes.data.membership._id;

    // Multi-membership safety: Karthik has active mem1 + active overlapActiveId (plus upcoming renewal).
    // Cancel mem1 -> Karthik still has overlapActiveId valid today -> biometric access MUST remain ELIGIBLE!
    const cancelMem1Res = await api(`/api/admin/memberships/${mem1._id}/status`, {
      method: 'PUT',
      token: ownerAToken,
      body: { action: 'CANCEL', reason: 'Replaced by renewal' },
    });
    assert.strictEqual(cancelMem1Res.status, 200);
    assert.strictEqual(cancelMem1Res.data.membership.status, 'CANCELLED');

    const eligWithSecond = await evaluateClientMembershipEligibility(clientProfile1, {
      branchId: branchA1._id,
    });
    assert.strictEqual(eligWithSecond.eligible, true, 'Must remain eligible while another valid membership exists');

    const bioSummaryActive = await getMemberBiometricAccessSummary({
      tenantId: tenantA._id,
      clientId: clientProfile1._id,
      branchId: branchA1._id,
    });
    assert.strictEqual(bioSummaryActive.eligibility, 'ELIGIBLE');

    // Now cancel the remaining active membership & upcoming renewal -> biometric access becomes RESTRICTED, templates & mappings preserved!
    const cancelOverlapRes = await api(`/api/admin/memberships/${overlapActiveId}/status`, {
      method: 'PUT',
      token: ownerAToken,
      body: { action: 'CANCEL', reason: 'Left gym' },
    });
    assert.strictEqual(cancelOverlapRes.status, 200);
    assert.strictEqual(cancelOverlapRes.data.membership.status, 'CANCELLED');

    const secondMemId = earlyRenewRes.data.membership._id;
    const cancelSecondRes = await api(`/api/admin/memberships/${secondMemId}/status`, {
      method: 'PUT',
      token: ownerAToken,
      body: { action: 'CANCEL', reason: 'Left gym' },
    });
    assert.strictEqual(cancelSecondRes.status, 200);
    assert.strictEqual(cancelSecondRes.data.membership.status, 'CANCELLED');

    await syncMemberBiometricAccessOnMembershipChange({
      tenantId: tenantA._id,
      clientId: clientProfile1._id,
      branchId: branchA1._id,
      reason: 'MEMBERSHIP_CANCELLED',
    });

    const bioSummaryRestricted = await getMemberBiometricAccessSummary({
      tenantId: tenantA._id,
      clientId: clientProfile1._id,
      branchId: branchA1._id,
    });
    assert.strictEqual(bioSummaryRestricted.eligibility, 'RESTRICTED');

    const preservedMappings = await BiometricUserMapping.countDocuments({ tenantId: tenantA._id, clientProfileId: clientProfile1._id });
    const preservedEnrollment = await BiometricEnrollment.findById(enrollment._id).lean();
    assert.strictEqual(preservedMappings, 1, 'Device user mappings must be preserved');
    assert.strictEqual(preservedEnrollment.biometricUserId, '1001', 'Unified biometricUserId must be preserved');
    assert.strictEqual(preservedEnrollment.faceEnrollmentStatus, 'ENROLLED', 'Face enrollment must NEVER be erased on membership expiry/cancel');
    assert.strictEqual(preservedEnrollment.fingerprintEnrollmentStatus, 'ENROLLED', 'Fingerprint enrollment must NEVER be erased on membership expiry/cancel');

    // =========================================================================
    // 8. SERVER-SIDE SEARCH, FILTER, SORT, PAGINATION & SUMMARY COUNTS
    // =========================================================================
    // Assign a Free membership on branchA2 for Divya, and a NOT_RECORDED legacy membership
    const assignDivyaRes = await api('/api/admin/memberships', {
      method: 'POST',
      token: ownerAToken,
      body: {
        clientProfileId: clientProfile2._id,
        branchId: branchA2._id,
        planId: planFree._id,
        amount: 0,
      },
    });
    assert.strictEqual(assignDivyaRes.status, 201);

    await Membership.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientProfileId: clientProfile1._id,
      userId: clientUser1._id,
      planId: planGold._id,
      planName: 'Legacy Migrated Plan',
      durationDays: 30,
      startDate: new Date(Date.now() - 86400000 * 40),
      expiryDate: new Date(Date.now() - 86400000 * 10),
      status: 'EXPIRED',
      isFree: false,
      feeStatus: 'NOT_RECORDED',
      feeNotRecorded: true,
      finalAmount: null,
      amount: null,
      paymentStatus: 'NOT_RECORDED',
    });

    const listAllRes = await api('/api/admin/memberships?page=1&limit=25', { token: ownerAToken });
    assert.strictEqual(listAllRes.status, 200);
    assert.ok(listAllRes.data.summary.totalMemberships >= 4);
    assert.ok(listAllRes.data.summary.activeMemberships >= 1);
    assert.ok(listAllRes.data.summary.expiredMemberships >= 1);

    const searchByUnifiedId = await api('/api/admin/memberships?search=GYM-1002', { token: ownerAToken });
    assert.strictEqual(searchByUnifiedId.status, 200);
    assert.strictEqual(searchByUnifiedId.data.memberships.length, 1);
    assert.strictEqual(searchByUnifiedId.data.memberships[0].financials.feeStatus, 'FREE');

    const filterNotRecorded = await api('/api/admin/memberships?paymentStatus=NOT_RECORDED', { token: ownerAToken });
    assert.strictEqual(filterNotRecorded.status, 200);
    assert.strictEqual(filterNotRecorded.data.memberships.length, 1);
    assert.strictEqual(filterNotRecorded.data.memberships[0].financials.feeStatus, 'NOT_RECORDED');
    assert.strictEqual(filterNotRecorded.data.memberships[0].financials.finalAgreedFee, null);

    // =========================================================================
    // 9. SECURITY TESTS: CROSS-TENANT, BRANCH ISOLATION, ROLE & AUTH CHECKS
    // =========================================================================
    // Unauthenticated -> 401
    const unauthRes = await api('/api/admin/memberships');
    assert.strictEqual(unauthRes.status, 401);

    // Trainer & Client -> 403
    const trainerList = await api('/api/admin/memberships', { token: trainerAToken });
    assert.strictEqual(trainerList.status, 403);
    const clientList = await api('/api/admin/memberships', { token: client1Token });
    assert.strictEqual(clientList.status, 403);

    // Cross-tenant isolation: Owner B cannot view or mutate Tenant A's membership
    const divyaMemId = assignDivyaRes.data.membership._id;
    const crossTenantGet = await api(`/api/admin/memberships/${divyaMemId}`, { token: ownerBToken });
    assert.strictEqual(crossTenantGet.status, 404);
    const crossTenantExtend = await api(`/api/admin/memberships/${divyaMemId}/extend`, {
      method: 'POST',
      token: ownerBToken,
      body: { additionalDays: 10 },
    });
    assert.strictEqual(crossTenantExtend.status, 404);

    // Branch isolation: Manager A1 (branchA1) cannot access branchA2 list or mutate branchA2 membership
    const crossBranchList = await api(`/api/admin/memberships?branchId=${branchA2._id}`, { token: managerA1Token });
    assert.strictEqual(crossBranchList.status, 403);
    const crossBranchFreeze = await api(`/api/admin/memberships/${divyaMemId}/freeze`, {
      method: 'POST',
      token: managerA1Token,
      body: { reason: 'Unauthorized branch' },
    });
    assert.strictEqual(crossBranchFreeze.status, 403);

    console.log('ALL_MEMBERSHIPS_REDESIGN_TESTS_PASSED');
  } finally {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('MEMBERSHIPS_REDESIGN_TEST_FAILED:', err);
    process.exit(1);
  });
