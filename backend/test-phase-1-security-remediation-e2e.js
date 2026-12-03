const assert = require('assert');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'phase1-security-audit-secret-key';
process.env.SAAS_BILLING_MODE = 'sandbox';
process.env.ADMS_REQUIRE_SECRET = 'true';
process.env.ADMS_SHARED_SECRET = 'phase1-adms-secret';

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const ClientProfile = require('./src/models/ClientProfile');
const MembershipPlan = require('./src/models/MembershipPlan');
const Enquiry = require('./src/models/Enquiry');
const BiometricDevice = require('./src/models/BiometricDevice');
const AccessController = require('./src/models/AccessController');
const SaasPlan = require('./src/models/SaasPlan');
const SaasSubscription = require('./src/models/SaasSubscription');
const PendingGymRegistration = require('./src/models/PendingGymRegistration');
const PlatformAuditLog = require('./src/models/PlatformAuditLog');
const generateToken = require('./src/utils/generateToken');
const { getTenantFilter, assertSameTenant } = require('./src/utils/tenantContext');
const entitlementService = require('./src/services/saasUsageEntitlementService');
const saasSubscriptionService = require('./src/services/saasSubscriptionService');
const paymentGateway = require('./src/services/saasPaymentGatewayService');
const pubRegService = require('./src/services/publicGymRegistrationService');

async function reqJson(baseUrl, path, { method = 'GET', token = null, body = null, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== null ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

(async () => {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    console.log('=== PHASE 1 SECURITY REMEDIATION E2E SUITE ===');

    // 1. Setup Plans & 3 Tenants (Gym A = Starter active, Gym B = Pro active, Gym C = Suspended/Unsubscribed) + Platform Owner + Unbound User
    await saasSubscriptionService.ensureDefaultPlans();
    const starterPlan = await SaasPlan.findOne({ code: 'STARTER' }).lean();
    const proPlan = await SaasPlan.findOne({ code: 'PROFESSIONAL' }).lean();

    const [gymA, gymB, gymC, gymUnsub] = await Tenant.create([
      { name: 'Gym Alpha', slug: 'gym-alpha', status: 'ACTIVE', config: { admsBridgeKey: 'key-alpha' } },
      { name: 'Gym Beta', slug: 'gym-beta', status: 'ACTIVE', config: { admsBridgeKey: 'key-beta' } },
      { name: 'Gym Gamma Suspended', slug: 'gym-gamma', status: 'SUSPENDED', config: { admsBridgeKey: 'key-gamma' } },
      { name: 'Gym Unsubscribed', slug: 'gym-unsub', status: 'ACTIVE', config: { admsBridgeKey: 'key-unsub' } },
    ]);

    const futureEnd = new Date(Date.now() + 30 * 86400000);
    await SaasSubscription.create([
      {
        subscriptionNumber: 'SUB-SEC-A',
        tenantId: gymA._id,
        planId: starterPlan._id,
        status: 'ACTIVE',
        startDate: new Date(),
        currentPeriodStart: new Date(),
        currentPeriodEnd: futureEnd,
        nextBillingDate: futureEnd,
      },
      {
        subscriptionNumber: 'SUB-SEC-B',
        tenantId: gymB._id,
        planId: proPlan._id,
        status: 'ACTIVE',
        startDate: new Date(),
        currentPeriodStart: new Date(),
        currentPeriodEnd: futureEnd,
        nextBillingDate: futureEnd,
      },
    ]);

    const [branchA, branchB] = await Branch.create([
      { tenantId: gymA._id, name: 'Alpha Main', city: 'CityA', code: 'ALP', isActive: true },
      { tenantId: gymB._id, name: 'Beta Main', city: 'CityB', code: 'BET', isActive: true },
    ]);

    const [platformOwner, adminA, adminB, trainerA, trainerB, clientUserA, clientUserB, noTenantAdmin] = await User.create([
      { name: 'Platform Owner', email: 'po@sec.test', phone: '9000000000', password: 'Password123!', role: 'PLATFORM_OWNER', status: 'ACTIVE', tenantId: null },
      { name: 'Admin A', email: 'admina@sec.test', phone: '9000000001', password: 'Password123!', role: 'ADMIN', status: 'ACTIVE', tenantId: gymA._id, branchId: null },
      { name: 'Admin B', email: 'adminb@sec.test', phone: '9000000002', password: 'Password123!', role: 'ADMIN', status: 'ACTIVE', tenantId: gymB._id, branchId: null },
      { name: 'Trainer A', email: 'trainera@sec.test', phone: '9000000003', password: 'Password123!', role: 'TRAINER', status: 'ACTIVE', tenantId: gymA._id, branchId: branchA._id },
      { name: 'Trainer B', email: 'trainerb@sec.test', phone: '9000000004', password: 'Password123!', role: 'TRAINER', status: 'ACTIVE', tenantId: gymB._id, branchId: branchB._id },
      { name: 'Client A', email: 'clienta@sec.test', phone: '9000000005', password: 'Password123!', role: 'CLIENT', status: 'ACTIVE', tenantId: gymA._id, branchId: branchA._id },
      { name: 'Client B', email: 'clientb@sec.test', phone: '9000000006', password: 'Password123!', role: 'CLIENT', status: 'ACTIVE', tenantId: gymB._id, branchId: branchB._id },
      { name: 'Corrupt Admin', email: 'notenant@sec.test', phone: '9000000007', password: 'Password123!', role: 'ADMIN', status: 'ACTIVE', tenantId: null, branchId: null },
    ]);

    const [profileA, profileB, walkInB] = await ClientProfile.create([
      { tenantId: gymA._id, userId: clientUserA._id, branchId: branchA._id, name: 'Client A', email: 'clienta@sec.test', phone: '+91 90000 00005' },
      { tenantId: gymB._id, userId: clientUserB._id, branchId: branchB._id, name: 'Client B', email: 'clientb@sec.test', phone: '+91 90000 00006' },
      { tenantId: gymB._id, userId: null, branchId: branchB._id, name: 'WalkIn B', email: 'walkinb@sec.test', phone: '+91 90000 00008' },
    ]);

    const enquiryB = await Enquiry.create({
      tenantId: gymB._id,
      name: 'Enquiry B',
      phone: '9000000009',
      email: 'enqb@sec.test',
      branchId: branchB._id,
    });

    const controllerB = await AccessController.create({
      tenantId: gymB._id,
      branchId: branchB._id,
      name: 'Door B',
      doorName: 'Main Gate',
      adapterType: 'MOCK',
    });

    await BiometricDevice.create({
      tenantId: gymB._id,
      branchId: branchB._id,
      deviceId: 1,
      deviceName: 'Beta X2008',
      serialNumber: 'BETA-X2008-SN1',
      model: 'eSSL X2008',
      isActive: true,
    });

    const tokAdminA = generateToken(adminA);
    const tokNoTenant = generateToken(noTenantAdmin);

    // 2. Test Fail-Closed Tenant Context Utilities
    assert.throws(() => getTenantFilter({}), { statusCode: 403 });
    assert.throws(() => assertSameTenant({}, gymB._id, 'Client'), { statusCode: 403 });
    const noTenRes = await reqJson(baseUrl, '/admin/clients', { token: tokNoTenant });
    assert.strictEqual(noTenRes.status, 403, 'Non-platform user with null tenantId must receive 403');
    console.log('PASS [1]: Fail-closed tenant context utilities verified');

    // 3. Test Cross-Tenant Member & Admin Authorization (All 7 vulnerable paths + more)
    const updCross = await reqJson(baseUrl, `/admin/clients/${clientUserB._id}`, {
      method: 'PUT',
      token: tokAdminA,
      body: { name: 'HACKED B' },
    });
    assert([403, 404].includes(updCross.status));
    assert.strictEqual((await User.findById(clientUserB._id)).name, 'Client B');

    const loginAccCross = await reqJson(baseUrl, `/admin/clients/${walkInB._id}/login-access`, {
      method: 'POST',
      token: tokAdminA,
    });
    assert([403, 404].includes(loginAccCross.status));
    assert.strictEqual((await ClientProfile.findById(walkInB._id)).userId, null);

    const resendCross = await reqJson(baseUrl, `/admin/clients/${walkInB._id}/resend-invitation`, {
      method: 'POST',
      token: tokAdminA,
    });
    assert([403, 404].includes(resendCross.status));

    const statusCross = await reqJson(baseUrl, `/admin/clients/${clientUserB._id}/status`, {
      method: 'PUT',
      token: tokAdminA,
      body: { status: 'SUSPENDED' },
    });
    assert([403, 404].includes(statusCross.status));
    assert.strictEqual((await User.findById(clientUserB._id)).status, 'ACTIVE');

    const assignTrainerCrossClient = await reqJson(baseUrl, `/admin/clients/${clientUserB._id}/assign-trainer`, {
      method: 'PUT',
      token: tokAdminA,
      body: { trainerId: trainerA._id },
    });
    assert([403, 404].includes(assignTrainerCrossClient.status));

    const assignCrossTrainerToOwnClient = await reqJson(baseUrl, `/admin/clients/${clientUserA._id}/assign-trainer`, {
      method: 'PUT',
      token: tokAdminA,
      body: { trainerId: trainerB._id },
    });
    assert([400, 403, 404].includes(assignCrossTrainerToOwnClient.status));
    assert.strictEqual((await ClientProfile.findById(profileA._id)).trainerId, null);

    const changeBranchCross = await reqJson(baseUrl, `/admin/clients/${clientUserA._id}/change-branch`, {
      method: 'PUT',
      token: tokAdminA,
      body: { branchId: branchB._id },
    });
    assert([403, 404].includes(changeBranchCross.status));
    assert.strictEqual(String((await ClientProfile.findById(profileA._id)).branchId), String(branchA._id));

    const resetPwdCrossClient = await reqJson(baseUrl, `/admin/clients/${clientUserB._id}/reset-password`, {
      method: 'PUT',
      token: tokAdminA,
      body: { newPassword: 'HackedPassword123!' },
    });
    assert([403, 404].includes(resetPwdCrossClient.status));

    const resetPwdPlatformOwner = await reqJson(baseUrl, `/admin/clients/${platformOwner._id}/reset-password`, {
      method: 'PUT',
      token: tokAdminA,
      body: { newPassword: 'HackedPassword123!' },
    });
    assert([403, 404].includes(resetPwdPlatformOwner.status));

    const resetPwdOwnAdmin = await reqJson(baseUrl, `/admin/clients/${adminA._id}/reset-password`, {
      method: 'PUT',
      token: tokAdminA,
      body: { newPassword: 'HackedPassword123!' },
    });
    assert([403, 404].includes(resetPwdOwnAdmin.status));

    const enqCross = await reqJson(baseUrl, `/admin/enquiries/${enquiryB._id}/convert`, {
      method: 'POST',
      token: tokAdminA,
    });
    assert([403, 404].includes(enqCross.status));
    console.log('PASS [2]: Cross-tenant admin/client/trainer/branch/password-reset attacks blocked');

    // 4. Test Fail-Closed SaaS Entitlements & Report Route Bypass Closure
    const entNull = await entitlementService.getTenantEntitlements(null);
    assert.strictEqual(entNull.isEntitled, false);
    assert.strictEqual(entNull.features.length, 0);

    const entUnsub = await entitlementService.getTenantEntitlements(gymUnsub._id);
    assert.strictEqual(entUnsub.isEntitled, false, 'Unsubscribed new tenant must NOT be entitled');

    await assert.rejects(() => entitlementService.assertFeatureEntitled(gymA._id, 'NONEXISTENT_FEAT'), { statusCode: 403 });

    const reportBypass = await reqJson(baseUrl, '/admin/reports', { token: tokAdminA });
    assert.strictEqual(reportBypass.status, 403, 'Starter plan must be blocked from /api/admin/reports');

    // Also test cross-tenant AccessController on Gym B using Pro Admin? Test Starter -> blocked, and Pro Admin B cannot unlock Gym A
    const tokAdminB = generateToken(adminB);
    const acCross = await reqJson(baseUrl, `/biometric/access-controllers/${controllerB._id}/authorize`, {
      method: 'POST',
      token: tokAdminB,
      body: { clientProfileId: profileA._id },
    });
    assert.strictEqual(acCross.data?.decision, 'DENIED', 'AccessController must reject cross-tenant ClientProfile');
    console.log('PASS [3]: Fail-closed entitlements, report bypass closure & access-controller isolation verified');

    // 5. Test Registration Replay, Invalid Signature, Atomic Transaction Recovery & No TempPassword
    const initReg = await reqJson(baseUrl, '/billing/public/register/initiate', {
      method: 'POST',
      body: {
        planCode: 'STARTER',
        billingInterval: 'MONTHLY',
        idempotencyKey: `sec-reg-${Date.now()}`,
        gym: {
          name: 'Sec Reg Gym',
          email: 'owner@secreg.test',
          phone: '9888811111',
          country: 'India',
          state: 'TN',
          city: 'Chennai',
          address: '10 Test Road',
        },
        owner: {
          name: 'Sec Owner',
          email: 'owner@secreg.test',
          phone: '9888811111',
          password: 'RealPassword123!',
          confirmPassword: 'RealPassword123!',
        },
        branch: { name: 'Main Branch' },
      },
    });
    assert.strictEqual(initReg.status, 201);
    const orderId = initReg.data.order.orderId;
    const validPayId = `pay_sec_${crypto.randomBytes(4).toString('hex')}`;
    const validSig = paymentGateway.computeOrderPaymentSignature(orderId, validPayId);

    const completeReg = await reqJson(baseUrl, '/billing/public/register/verify', {
      method: 'POST',
      body: { orderId, paymentId: validPayId, signature: validSig },
    });
    assert.strictEqual(completeReg.status, 200);
    assert(completeReg.data.token, 'Initial completion returns auth token');
    assert.strictEqual(completeReg.data.user.password, undefined, 'Password hash must NEVER appear in registration response');

    // Replay attack with forged signature -> rejected & NO token
    const badReplay = await reqJson(baseUrl, '/billing/public/register/verify', {
      method: 'POST',
      body: { orderId, paymentId: 'pay_forged', signature: 'forged' },
    });
    assert.strictEqual(badReplay.status, 400);
    assert(!badReplay.data.token);

    // Replay with valid signature -> idempotent success WITHOUT minting another auth token
    const validReplay = await reqJson(baseUrl, '/billing/public/register/verify', {
      method: 'POST',
      body: { orderId, paymentId: validPayId, signature: validSig },
    });
    assert.strictEqual(validReplay.status, 200);
    assert.strictEqual(validReplay.data.alreadyCompleted, true);
    assert(!validReplay.data.token, 'Completed registration replay must NEVER mint a fresh session token');

    // Simulated provisioning failure after payment verification -> transaction rollback + RECOVERY_REQUIRED
    const failOrderId = `order_fail_${crypto.randomBytes(4).toString('hex')}`;
    const badPlanId = new mongoose.Types.ObjectId();
    const failPending = await PendingGymRegistration.create({
      registrationRef: `REG-FAIL-${Date.now()}`,
      idempotencyKey: `key-fail-${Date.now()}`,
      planId: badPlanId,
      billingInterval: 'MONTHLY',
      gym: { name: 'Fail Gym', email: 'fail@secreg.test', phone: '9888822222', country: 'India', state: 'TN', city: 'Madurai', address: '1 Fail St' },
      owner: { name: 'Fail Owner', email: 'fail@secreg.test', phone: '9888822222', passwordHash: '$2a$10$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ12' },
      branch: { name: 'Main' },
      pricing: { baseAmount: 1000, taxRate: 0, taxAmount: 0, totalAmount: 1000, currency: 'INR' },
      payment: { provider: 'SANDBOX', orderId: failOrderId, status: 'PENDING' },
      status: 'PENDING_PAYMENT',
    });
    const failPayId = `pay_fail_${crypto.randomBytes(4).toString('hex')}`;
    const failSig = paymentGateway.computeOrderPaymentSignature(failOrderId, failPayId);
    await assert.rejects(() =>
      pubRegService.verifyAndCompleteRegistration({ orderId: failOrderId, paymentId: failPayId, signature: failSig })
    );
    const updatedFailPending = await PendingGymRegistration.findById(failPending._id).lean();
    assert.strictEqual(updatedFailPending.status, 'RECOVERY_REQUIRED', 'Interrupted provisioning must enter RECOVERY_REQUIRED');
    assert.strictEqual(updatedFailPending.payment.status, 'CAPTURED', 'Verified payment evidence must be preserved');
    assert.strictEqual(await Tenant.countDocuments({ contactEmail: 'fail@secreg.test' }), 0, 'Transaction must roll back partial Tenant');
    console.log('PASS [4]: Registration replay blocked, no temp passwords, transaction rollback + RECOVERY_REQUIRED verified');

    // 6. Test Sensitive Data Protection (User.select('+password') excluded by default)
    const rawUser = await User.findById(adminA._id);
    assert.strictEqual(rawUser.password, undefined, 'User.findById must exclude password by default');
    const loginA1 = await reqJson(baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: 'admina@sec.test', password: 'Password123!' },
    });
    const loginA2 = await reqJson(baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: 'admina@sec.test', password: 'Password123!' },
    });
    assert.strictEqual(loginA1.status, 200);
    assert.strictEqual(loginA1.data.user.password, undefined);
    console.log('PASS [5]: User password hashes excluded across default queries & responses');

    // 7. Test Per-Session Logout & Password Change Revocation + ADMS Cross-Tenant Guard
    const t1 = loginA1.data.token;
    const t2 = loginA2.data.token;
    const logout1 = await reqJson(baseUrl, '/auth/logout', { method: 'POST', token: t1 });
    assert.strictEqual(logout1.status, 200);
    const me1AfterLogout = await reqJson(baseUrl, '/auth/me', { token: t1 });
    assert.strictEqual(me1AfterLogout.status, 401, 'Logged out session token t1 must be rejected');
    const me2AfterLogout = await reqJson(baseUrl, '/auth/me', { token: t2 });
    assert.strictEqual(me2AfterLogout.status, 200, 'Independent session t2 must remain valid after t1 logout');

    // Changing password revokes remaining active tokens globally
    const chgPwd = await reqJson(baseUrl, '/admin/settings/password', {
      method: 'PUT',
      token: t2,
      body: { currentPassword: 'Password123!', newPassword: 'NewPassword456!' },
    });
    assert.strictEqual(chgPwd.status, 200);
    const me2AfterPwdReset = await reqJson(baseUrl, '/auth/me', { token: t2 });
    assert.strictEqual(me2AfterPwdReset.status, 401, 'Token before password change must be invalidated');

    // ADMS Cross-tenant device impersonation blocked
    const admsCrossRes = await fetch(`http://127.0.0.1:${port}/iclock/getrequest?SN=BETA-X2008-SN1`, {
      headers: { 'x-adms-secret': 'key-alpha' },
    });
    assert.strictEqual(admsCrossRes.status, 403, 'Tenant A ADMS key must NOT access Tenant B device');

    // Audit events logged for denied actions
    const auditCount = await PlatformAuditLog.countDocuments({ action: { $in: ['UNAUTHORIZED_PASSWORD_RESET_ATTEMPT', 'REGISTRATION_REPLAY_REJECTED', 'MISSING_TENANT_CONTEXT'] } });
    assert(auditCount >= 3, 'Security audit events must be recorded in PlatformAuditLog');
    console.log('PASS [6]: Per-session logout revocation, password invalidation, ADMS isolation & audit logging verified');

    console.log('\nALL PHASE 1 SECURITY REMEDIATION TESTS PASSED!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await replSet.stop();
  }
})().catch((err) => {
  console.error('SECURITY E2E FAILED:', err);
  process.exit(1);
});
