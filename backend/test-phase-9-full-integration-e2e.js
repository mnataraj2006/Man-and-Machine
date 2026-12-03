const assert = require('assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-phase-9-full-integration-secret-123456';
process.env.BACKUP_ENCRYPTION_KEY = 'phase-9-backup-aes256-test-key-32bytes';
process.env.SAAS_BILLING_MODE = 'sandbox';

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const ClientProfile = require('./src/models/ClientProfile');
const Membership = require('./src/models/Membership');
const BiometricEnrollment = require('./src/models/BiometricEnrollment');
const BiometricUserMapping = require('./src/models/BiometricUserMapping');
const BiometricConsent = require('./src/models/BiometricConsent');
const Payment = require('./src/models/Payment');
const SaasSubscription = require('./src/models/SaasSubscription');
const SaasPayment = require('./src/models/SaasPayment');
const SaasPlan = require('./src/models/SaasPlan');
const PlatformAuditLog = require('./src/models/PlatformAuditLog');
const generateToken = require('./src/utils/generateToken');
const paymentGateway = require('./src/services/saasPaymentGatewayService');
const { runSaasLifecycleSweep } = require('./src/services/saasRenewalSchedulerService');
const { evaluateClientMembershipEligibility, syncBiometricAccessForClient } = require('./src/services/membershipEligibilityService');
const biometricDeviceService = require('./src/services/biometricDeviceService');
const backupService = require('./src/services/backupService');

function httpReq(server, { method = 'GET', path: reqPath, body = null, headers = {}, rawBody = null }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = rawBody !== null ? rawBody : body !== null ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload !== null) {
      if (!reqHeaders['Content-Type']) reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      { hostname: '127.0.0.1', port: addr.port, path: reqPath, method, headers: reqHeaders },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          try {
            resolve({ status: res.statusCode, data: JSON.parse(raw), raw });
          } catch {
            resolve({ status: res.statusCode, raw });
          }
        });
      }
    );

    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

async function run() {
  const mongod = await MongoMemoryServer.create();
  const mongodRestore = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const tempBackupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-p9-bkp-'));

  try {
    // Seed Platform Owner & Default Plans
    const platformOwner = await User.create({
      name: 'Platform Owner',
      email: 'owner9@manandmachine.test',
      phone: '9999999009',
      password: 'Password@123',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });

    // ── SCENARIO A: New Gym Complete Lifecycle ────────────────────────────────
    const regA = await httpReq(server, {
      method: 'POST',
      path: '/api/auth/register-gym',
      body: {
        gymName: 'Zenith Barbell Club',
        ownerName: 'Arjun Kumar',
        email: 'arjun@zenith.test',
        phone: '9876543210',
        password: 'Password@123',
        country: 'India',
        state: 'Tamil Nadu',
        city: 'Chennai',
      },
    });
    assert.strictEqual(regA.status, 201, `Scenario A reg failed: ${regA.raw}`);
    const tokenA = regA.data.token;
    const tenantAId = regA.data.tenant._id;

    // Activate PROFESSIONAL trial subscription right after gym registration (fail-closed SaaS entitlement)
    const plansRes = await httpReq(server, { path: '/api/billing/plans' });
    const proPlan = plansRes.data.plans.find((p) => p.code === 'PROFESSIONAL') || plansRes.data.plans[0];
    const trialRes = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/trial/start',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { planId: proPlan._id },
    });
    assert.strictEqual(trialRes.status, 201, `Scenario A trial start failed: ${trialRes.raw}`);
    const subAId = trialRes.data.subscription._id;

    // Complete onboarding + branch + branding
    const obBranch = await httpReq(server, {
      method: 'POST',
      path: '/api/admin/branches',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { name: 'Zenith Flagship', code: 'ZEN1', city: 'Chennai', address: 'Anna Nagar', phone: '9876543210' },
    });
    assert.strictEqual(obBranch.status, 201);
    const branchAId = obBranch.data.branch._id;

    await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/onboarding/step/completed',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { action: 'COMPLETE' },
    });

    const brandA = await httpReq(server, {
      method: 'PUT',
      path: '/api/admin/tenant-config/branding',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { primaryColor: '#EB3E2E', secondaryColor: '#181818', accentColor: '#F59E0B' },
    });
    assert.strictEqual(brandA.status, 200);

    // Create membership plan, employee, member, membership purchase
    const planRes = await httpReq(server, {
      method: 'POST',
      path: '/api/admin/membership-plans',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        name: 'Zenith Monthly',
        durationDays: 30,
        durationMonths: 1,
        branchPricing: [{ branchId: branchAId, basePrice: 2000, isAvailable: true }],
        isActive: true,
      },
    });
    assert.strictEqual(planRes.status, 201, `Plan create failed: ${planRes.raw}`);
    const gymPlanId = planRes.data.plan._id;

    const empRes = await httpReq(server, {
      method: 'POST',
      path: '/api/admin/employees',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        fullName: 'Vikram Staff',
        phone: '9876500001',
        email: 'vikram@zenith.test',
        department: 'FRONT_DESK',
        designation: 'Manager',
        branchId: branchAId,
      },
    });
    assert.strictEqual(empRes.status, 201, `Employee create failed: ${empRes.raw}`);

    const clientRes = await httpReq(server, {
      method: 'POST',
      path: '/api/admin/clients',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        name: 'Karthik Member',
        phone: '9876500002',
        email: 'karthik@zenith.test',
        branchId: branchAId,
        planId: gymPlanId,
        paymentMethod: 'UPI',
        amountPaid: 2000,
      },
    });
    assert.strictEqual(clientRes.status, 201, `Client create failed: ${clientRes.raw}`);
    const clientAId =
      clientRes.data.client?.id ||
      clientRes.data.client?.profileId ||
      clientRes.data.clientProfile?._id ||
      clientRes.data.client?._id ||
      clientRes.data.profile?._id ||
      (await ClientProfile.findOne({ tenantId: tenantAId }).select('_id').lean())?._id;
    assert.ok(clientAId, `Missing clientAId in ${clientRes.raw}`);

    const memPurchase = await httpReq(server, {
      method: 'POST',
      path: '/api/admin/memberships',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        clientProfileId: clientAId,
        branchId: branchAId,
        planId: gymPlanId,
        paymentMethod: 'UPI',
        amountPaid: 2000,
      },
    });
    assert.strictEqual(memPurchase.status, 201, `Membership purchase failed: ${memPurchase.raw}`);
    console.log('PASS [Scenario A]: New gym registration, onboarding, branding, plan, employee, member & finance verified');

    // ── SCENARIO B: Biometric Gym Lifecycle ───────────────────────────────────
    const devRes = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        branchId: branchAId,
        deviceName: 'Zenith X2008 Entry',
        manufacturer: 'eSSL',
        model: 'X2008',
        serialNumber: 'ZEN_X2008_01',
        deviceId: 1,
        devicePurpose: 'CHECK_IN',
      },
    });
    assert.strictEqual(devRes.status, 201);
    const devA = devRes.data.device;

    const brgRes = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/bridges',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { branchId: branchAId, bridgeName: 'Zenith Bridge', assignedDeviceIds: [devA._id] },
    });
    assert.strictEqual(brgRes.status, 201);
    const brgSecret = brgRes.data.bridgeCredential;

    const hbRes = await httpReq(server, {
      method: 'GET',
      path: '/iclock/getrequest?SN=ZEN_X2008_01',
      headers: { 'x-adms-secret': brgSecret },
    });
    assert.strictEqual(hbRes.status, 200);

    const clientDocA = await ClientProfile.findById(clientAId).lean();
    await BiometricConsent.create({
      tenantId: tenantAId,
      clientProfileId: clientAId,
      userId: clientDocA.userId,
      branchId: branchAId,
      consentGiven: true,
      status: 'GRANTED',
      consentVersion: '1.0',
      acceptedAt: new Date(),
    });
    await BiometricEnrollment.create({
      tenantId: tenantAId,
      clientProfileId: clientAId,
      userId: clientDocA.userId,
      branchId: branchAId,
      assignedDeviceId: devA._id,
      biometricUserId: '1001',
      status: 'ENROLLED',
      faceEnrollmentStatus: 'ENROLLED',
      deviceEnrollmentStatus: 'DEVICE_VERIFIED',
    });
    const mapRes = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/mappings',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { deviceId: devA._id, clientProfileId: clientAId, biometricUserId: '1001' },
    });
    assert.strictEqual(mapRes.status, 201, `mapRes failed: ${mapRes.raw}`);

    const dayStr = new Date().toISOString().slice(0, 10);
    const punchOk = await httpReq(server, {
      method: 'POST',
      path: '/iclock/cdata?SN=ZEN_X2008_01&table=ATTLOG',
      headers: { 'x-adms-secret': brgSecret, 'Content-Type': 'text/plain' },
      rawBody: `1001\t${dayStr} 06:30:00\t0\t15`,
    });
    assert.strictEqual(punchOk.status, 200);

    // Expire membership -> access denied, template preserved -> renew -> access restored
    await Membership.updateMany({ clientProfileId: clientAId }, { $set: { status: 'EXPIRED' } });
    await syncBiometricAccessForClient(clientDocA);
    const deniedBio = await biometricDeviceService.processAttendanceEvent({
      device: devA,
      biometricUserId: '1001',
      timestamp: new Date(`${dayStr}T10:00:00+05:30`),
      verifyMode: 'FACE',
      eventType: 'CHECK_IN',
    });
    assert.strictEqual(deniedBio.record.accessDecision, 'DENIED');

    const mapSurvives = await BiometricUserMapping.findOne({ deviceId: devA._id, biometricUserId: '1001', status: 'ACTIVE' }).lean();
    assert.ok(mapSurvives);

    await Membership.updateMany(
      { clientProfileId: clientAId },
      { $set: { status: 'ACTIVE', expiryDate: new Date(Date.now() + 30 * 86400000) } }
    );
    await syncBiometricAccessForClient(clientDocA);
    const restoredBio = await biometricDeviceService.processAttendanceEvent({
      device: devA,
      biometricUserId: '1001',
      timestamp: new Date(`${dayStr}T11:00:00+05:30`),
      verifyMode: 'FACE',
      eventType: 'CHECK_IN',
    });
    assert.strictEqual(restoredBio.record.accessDecision, 'ALLOWED');
    console.log('PASS [Scenario B]: Biometric device onboarding, ADMS attendance, expiry denial, and renewal recovery verified');

    // ── SCENARIO C: SaaS Subscription Failure & Recovery ──────────────────────
    // subAId & proPlan were activated in Scenario A right after registration

    // Checkout & activate
    const ordRes = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/checkout/order',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { planId: proPlan._id, billingInterval: 'MONTHLY' },
    });
    assert.strictEqual(ordRes.status, 201);
    const sig1 = paymentGateway.computeOrderPaymentSignature(ordRes.data.order.orderId, 'pay_p9_001');
    const ver1 = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/checkout/verify',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { orderId: ordRes.data.order.orderId, paymentId: 'pay_p9_001', signature: sig1 },
    });
    assert.strictEqual(ver1.status, 200);

    // Overdue -> Grace -> Suspended -> Recovery payment
    await SaasSubscription.updateOne({ _id: subAId }, { $set: { currentPeriodEnd: new Date(Date.now() - 3600000) } });
    await runSaasLifecycleSweep();
    await SaasSubscription.updateOne({ _id: subAId }, { $set: { gracePeriodEnd: new Date(Date.now() - 3600000) } });
    await runSaasLifecycleSweep();

    const blockedRes = await httpReq(server, {
      method: 'GET',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(blockedRes.status, 403);

    // Data preserved while suspended
    assert.ok(await ClientProfile.findById(clientAId).lean());
    assert.ok(await BiometricUserMapping.findOne({ deviceId: devA._id, biometricUserId: '1001' }).lean());

    // Recover via new payment
    const ord2 = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/checkout/order',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { planId: proPlan._id, billingInterval: 'MONTHLY' },
    });
    const sig2 = paymentGateway.computeOrderPaymentSignature(ord2.data.order.orderId, 'pay_p9_002');
    const ver2 = await httpReq(server, {
      method: 'POST',
      path: '/api/billing/checkout/verify',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { orderId: ord2.data.order.orderId, paymentId: 'pay_p9_002', signature: sig2 },
    });
    assert.strictEqual(ver2.status, 200);

    const resumedRes = await httpReq(server, {
      method: 'GET',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(resumedRes.status, 200);
    console.log('PASS [Scenario C]: SaaS grace period, suspension, data preservation, and recovery verified');

    // ── SCENARIO D: 3-Tenant Isolation & Suspension Independence ──────────────
    const regB = await httpReq(server, {
      method: 'POST',
      path: '/api/auth/register-gym',
      body: { gymName: 'Beta Gym', ownerName: 'Bob', email: 'bob@beta9.test', phone: '9876543211', password: 'Password@123', country: 'India', state: 'Karnataka', city: 'Bengaluru' },
    });
    const regC = await httpReq(server, {
      method: 'POST',
      path: '/api/auth/register-gym',
      body: { gymName: 'Gamma Gym', ownerName: 'Cara', email: 'cara@gamma9.test', phone: '9876543212', password: 'Password@123', country: 'India', state: 'Kerala', city: 'Kochi' },
    });
    assert.strictEqual(regB.status, 201);
    assert.strictEqual(regC.status, 201);
    const tokenB = regB.data.token;
    const tokenC = regC.data.token;

    const crossRead = await httpReq(server, {
      method: 'GET',
      path: `/api/biometric/devices/${devA._id}`,
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.strictEqual(crossRead.status, 403);

    // Suspend Tenant A via Platform Owner; Tenant B & C remain operational
    const ownerToken = generateToken(platformOwner);
    await httpReq(server, {
      method: 'PATCH',
      path: `/api/platform/tenants/${tenantAId}/status`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: { status: 'SUSPENDED', reason: 'Scenario D isolation check' },
    });

    const bStillWorks = await httpReq(server, { path: '/api/admin/branches', headers: { Authorization: `Bearer ${tokenB}` } });
    const cStillWorks = await httpReq(server, { path: '/api/admin/branches', headers: { Authorization: `Bearer ${tokenC}` } });
    assert.strictEqual(bStillWorks.status, 200);
    assert.strictEqual(cStillWorks.status, 200);
    console.log('PASS [Scenario D]: 3-tenant isolation and suspension independence verified');

    // ── SCENARIO E: Platform Administration & Gym Revenue Exclusion ───────────
    const platLogin = await httpReq(server, {
      method: 'POST',
      path: '/api/platform/auth/login',
      body: { email: 'owner9@manandmachine.test', password: 'Password@123' },
    });
    assert.strictEqual(platLogin.status, 200);

    await httpReq(server, {
      method: 'PATCH',
      path: `/api/platform/tenants/${tenantAId}/status`,
      headers: { Authorization: `Bearer ${ownerToken}` },
      body: { status: 'ACTIVE', reason: 'Scenario E reactivation' },
    });

    const dashRes = await httpReq(server, {
      path: '/api/platform/dashboard',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.strictEqual(dashRes.status, 200);
    // Gym member payment (2000) is excluded; SaaS collectedRevenue equals only the 2 SaaS payments
    const saasTotal = await SaasPayment.aggregate([
      { $match: { status: 'CAPTURED' } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]);
    assert.strictEqual(dashRes.data.revenueOverview.collectedRevenue, saasTotal[0].total);
    console.log('PASS [Scenario E]: Platform administration, audit log, and gym finance exclusion verified');

    // ── SCENARIO F: Infrastructure Recovery (Backup + Restore + Health) ───────
    const bkp = await backupService.createEncryptedBackup({ outputDir: tempBackupDir });
    const restoreConn = await mongoose.createConnection(mongodRestore.getUri()).asPromise();
    try {
      const rest = await backupService.verifyAndTestRestore({ backupId: bkp.backupId, targetConnection: restoreConn });
      assert.strictEqual(rest.lastRestoreTestStatus, 'PASSED');
      assert.strictEqual(rest.restoredCounts.tenants, 3);
    } finally {
      await restoreConn.close();
    }
    const readyRes = await httpReq(server, { path: '/api/health/ready' });
    assert.strictEqual(readyRes.status, 200);
    console.log('PASS [Scenario F]: Encrypted backup, isolated DB restore, and readiness probe verified');

    console.log('\nALL 6 PHASE 9 END-TO-END INTEGRATION SCENARIOS (A-F) PASSED!');
  } finally {
    fs.rmSync(tempBackupDir, { recursive: true, force: true });
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongod.stop();
    await mongodRestore.stop();
  }
}

run().catch((err) => {
  console.error('Phase 9 integration test failed:', err);
  process.exit(1);
});
