const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-phase-5-biometric-secret-123456';
process.env.ADMS_COMMAND_DISPATCH_ENABLED = 'true';

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const ClientProfile = require('./src/models/ClientProfile');
const Employee = require('./src/models/Employee');
const Membership = require('./src/models/Membership');
const MembershipPlan = require('./src/models/MembershipPlan');
const BiometricDevice = require('./src/models/BiometricDevice');
const BiometricDeviceCommand = require('./src/models/BiometricDeviceCommand');
const BiometricEnrollment = require('./src/models/BiometricEnrollment');
const BiometricUserMapping = require('./src/models/BiometricUserMapping');
const BiometricConsent = require('./src/models/BiometricConsent');
const Attendance = require('./src/models/Attendance');
const SaasPlan = require('./src/models/SaasPlan');
const SaasSubscription = require('./src/models/SaasSubscription');
const generateToken = require('./src/utils/generateToken');
const biometricDeviceService = require('./src/services/biometricDeviceService');

function httpReq(server, { method = 'GET', path, body = null, headers = {}, rawBody = null }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = rawBody !== null ? rawBody : body !== null ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload !== null) {
      if (!reqHeaders['Content-Type']) reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      { hostname: '127.0.0.1', port: addr.port, path, method, headers: reqHeaders },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const raw = buf.toString('utf8');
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
  await mongoose.connect(mongod.getUri());
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    // Seed 2 isolated tenants
    const tenantA = await Tenant.create({
      name: 'Alpha Iron Gym',
      slug: 'alpha-iron',
      status: 'ACTIVE',
      config: { admsBridgeKey: 'alpha-legacy-key-123' },
    });
    const tenantB = await Tenant.create({
      name: 'Beta Fitness Club',
      slug: 'beta-fitness',
      status: 'ACTIVE',
      config: { admsBridgeKey: 'beta-legacy-key-456' },
    });

    const biometricPlan = await SaasPlan.create({
      code: 'PRO_BIO_TEST',
      name: 'Pro Biometric Plan',
      pricing: { monthly: 2499, quarterly: 6999, annual: 24990, currency: 'INR' },
      limits: {
        maxBranches: 5,
        maxActiveMembers: 1000,
        maxEmployees: 50,
        maxBiometricDevices: 10,
        maxStorageMb: 2048,
      },
      enabledFeatures: ['BIOMETRIC_INTEGRATION', 'EMPLOYEE_MANAGEMENT', 'ADVANCED_REPORTS'],
      isActive: true,
      isPublic: true,
    });

    const periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await SaasSubscription.create({
      subscriptionNumber: 'SUB-P5-ALPHA',
      tenantId: tenantA._id,
      planId: biometricPlan._id,
      status: 'ACTIVE',
      billingInterval: 'MONTHLY',
      currentPeriodEnd: periodEnd,
      nextBillingDate: periodEnd,
    });
    await SaasSubscription.create({
      subscriptionNumber: 'SUB-P5-BETA',
      tenantId: tenantB._id,
      planId: biometricPlan._id,
      status: 'ACTIVE',
      billingInterval: 'MONTHLY',
      currentPeriodEnd: periodEnd,
      nextBillingDate: periodEnd,
    });

    const branchA = await Branch.create({
      tenantId: tenantA._id,
      name: 'Alpha Main',
      code: 'ALP1',
      city: 'Chennai',
    });
    const branchB = await Branch.create({
      tenantId: tenantB._id,
      name: 'Beta Main',
      code: 'BET1',
      city: 'Madurai',
    });

    const adminA = await User.create({
      name: 'Alpha Admin',
      email: 'admin@alpha.test',
      phone: '9000000001',
      password: 'Password@123',
      role: 'ADMIN',
      tenantId: tenantA._id,
      status: 'ACTIVE',
    });
    const adminB = await User.create({
      name: 'Beta Admin',
      email: 'admin@beta.test',
      phone: '9000000002',
      password: 'Password@123',
      role: 'ADMIN',
      tenantId: tenantB._id,
      status: 'ACTIVE',
    });
    const memberUserA = await User.create({
      name: 'Alpha Member',
      email: 'member@alpha.test',
      phone: '9000000003',
      password: 'Password@123',
      role: 'CLIENT',
      tenantId: tenantA._id,
      branchId: branchA._id,
      status: 'ACTIVE',
    });

    const tokenA = generateToken(adminA);
    const tokenB = generateToken(adminB);
    const memberTokenA = generateToken(memberUserA);

    // 1 & 2. Two tenants register different devices & can use same model independently
    const devARes = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        branchId: String(branchA._id),
        deviceName: 'Alpha Reception X2008',
        manufacturer: 'eSSL',
        model: 'X2008',
        serialNumber: 'ALPHA_SN_001',
        deviceId: 1,
        devicePurpose: 'CHECK_IN',
        connectionType: 'BRIDGE_ADMS',
      },
    });
    assert.strictEqual(devARes.status, 201, `devA create failed: ${devARes.raw}`);
    const devA = devARes.data.device;

    const devAOutRes = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        branchId: String(branchA._id),
        deviceName: 'Alpha Exit X2008',
        manufacturer: 'eSSL',
        model: 'X2008',
        serialNumber: 'ALPHA_SN_002',
        deviceId: 2,
        devicePurpose: 'CHECK_OUT',
      },
    });
    assert.strictEqual(devAOutRes.status, 201);
    const devAOut = devAOutRes.data.device;

    const devBRes = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        branchId: String(branchB._id),
        deviceName: 'Beta Reception X2008',
        manufacturer: 'eSSL',
        model: 'X2008',
        serialNumber: 'BETA_SN_001',
        deviceId: 1,
        devicePurpose: 'CHECK_IN',
      },
    });
    assert.strictEqual(devBRes.status, 201);
    const devB = devBRes.data.device;

    // Tenant B cannot claim Tenant A's active serial number
    const stealSnRes = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        branchId: String(branchB._id),
        deviceName: 'Stolen SN',
        serialNumber: 'ALPHA_SN_001',
        deviceId: 2,
      },
    });
    assert.strictEqual(stealSnRes.status, 409);
    console.log('PASS [1-2]: Two tenants register different devices & use same model independently');

    // 3. Cross-tenant device lookup is rejected
    const crossLookup = await httpReq(server, {
      method: 'GET',
      path: `/api/biometric/devices/${devA._id}`,
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.ok([403, 404].includes(crossLookup.status), `Expected 403 or 404, got ${crossLookup.status}`);
    console.log(`PASS [3]: Cross-tenant device lookup rejected (${crossLookup.status})`);

    // 4. Cross-tenant command dispatch is rejected
    const crossCmd = await httpReq(server, {
      method: 'POST',
      path: `/api/biometric/devices/${devA._id}/commands`,
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { commandType: 'INFO' },
    });
    assert.ok([403, 404].includes(crossCmd.status), `Expected 403 or 404, got ${crossCmd.status}`);
    console.log(`PASS [4]: Cross-tenant command dispatch rejected (${crossCmd.status})`);

    // Setup member profile, plan, membership, consent, and PIN mapping in Tenant A
    const planA = await MembershipPlan.create({
      tenantId: tenantA._id,
      name: 'Alpha Monthly',
      durationInDays: 30,
      price: 1500,
      isActive: true,
    });
    const clientA = await ClientProfile.create({
      tenantId: tenantA._id,
      userId: memberUserA._id,
      branchId: branchA._id,
      name: 'Alpha Member',
      phone: '9000000003',
      clientId: 'ALP-1001',
      status: 'ACTIVE',
    });
    const membershipA = await Membership.create({
      tenantId: tenantA._id,
      clientProfileId: clientA._id,
      userId: memberUserA._id,
      branchId: branchA._id,
      planId: planA._id,
      planName: 'Alpha Monthly',
      startDate: new Date(Date.now() - 86400000),
      expiryDate: new Date(Date.now() + 29 * 86400000),
      status: 'ACTIVE',
      paymentStatus: 'PAID',
      amountPaid: 1500,
    });
    await BiometricConsent.create({
      tenantId: tenantA._id,
      clientProfileId: clientA._id,
      userId: memberUserA._id,
      branchId: branchA._id,
      consentGiven: true,
      status: 'GRANTED',
      consentVersion: '1.0',
      acceptedAt: new Date(),
    });
    await BiometricEnrollment.create({
      tenantId: tenantA._id,
      subjectType: 'CLIENT',
      clientProfileId: clientA._id,
      userId: memberUserA._id,
      branchId: branchA._id,
      assignedDeviceId: devA._id,
      biometricUserId: '1001',
      status: 'ENROLLED',
      faceEnrollmentStatus: 'ENROLLED',
      deviceEnrollmentStatus: 'DEVICE_VERIFIED',
    });

    // 5. Cross-tenant PIN mapping access is rejected
    const crossMap = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/mappings',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        deviceId: devA._id,
        clientProfileId: clientA._id,
        biometricUserId: '1001',
      },
    });
    assert.ok([403, 404].includes(crossMap.status), `Expected 403 or 404, got ${crossMap.status}`);

    const validMap = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/mappings',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        deviceId: devA._id,
        clientProfileId: clientA._id,
        biometricUserId: '1001',
      },
    });
    assert.strictEqual(validMap.status, 201);
    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      subjectType: 'CLIENT',
      clientProfileId: clientA._id,
      userId: memberUserA._id,
      deviceId: devAOut._id,
      branchId: branchA._id,
      biometricUserId: '1001',
      status: 'ACTIVE',
    });
    console.log('PASS [5]: Cross-tenant PIN mapping rejected (403)');

    // 7. Bridge registration & cross-tenant bridge rejection & secret redaction
    const bridgeARes = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/bridges',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        branchId: String(branchA._id),
        bridgeName: 'Alpha Reception Bridge',
        assignedDeviceIds: [String(devA._id), String(devAOut._id)],
      },
    });
    assert.strictEqual(bridgeARes.status, 201);
    const bridgeA = bridgeARes.data.bridge;
    const bridgeACred = bridgeARes.data.bridgeCredential;
    assert.ok(bridgeACred && bridgeACred.startsWith('mmb_'));

    const listBridgesA = await httpReq(server, {
      method: 'GET',
      path: '/api/biometric/bridges',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(listBridgesA.status, 200);
    assert.strictEqual(listBridgesA.data.bridges[0].credentialHash, undefined);
    assert.ok(!listBridgesA.raw.includes(bridgeACred), 'Bridge credential must never be exposed in GET');

    const crossBridgeRotate = await httpReq(server, {
      method: 'POST',
      path: `/api/biometric/bridges/${bridgeA._id}/rotate`,
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.ok(
      [403, 404].includes(crossBridgeRotate.status),
      `Expected 403 or 404 for cross-tenant bridge rotation, got ${crossBridgeRotate.status}`
    );

    const crossBridgeAssign = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/bridges',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        branchId: String(branchB._id),
        bridgeName: 'Hijack Bridge',
        assignedDeviceIds: [String(devA._id)],
      },
    });
    assert.strictEqual(crossBridgeAssign.status, 403);
    console.log('PASS [7]: Bridge registration, credential redaction, and cross-tenant bridge rejection');

    // 8. Unknown device serial numbers are rejected (404)
    const unknownSnRes = await httpReq(server, {
      method: 'GET',
      path: '/iclock/getrequest?SN=UNKNOWN_SERIAL_999',
      headers: { 'x-adms-secret': bridgeACred },
    });
    assert.strictEqual(unknownSnRes.status, 404);
    console.log('PASS [8]: Unknown device serial rejected with 404');

    // 10. Device heartbeat updates the correct device
    const hbRes = await httpReq(server, {
      method: 'GET',
      path: '/iclock/getrequest?SN=ALPHA_SN_001',
      headers: { 'x-adms-secret': bridgeACred, 'x-device-ip': '192.168.1.55' },
    });
    assert.strictEqual(hbRes.status, 200);
    const updatedDevA = await BiometricDevice.findById(devA._id).lean();
    const untouchedDevB = await BiometricDevice.findById(devB._id).lean();
    assert.strictEqual(updatedDevA.status, 'ONLINE');
    assert.strictEqual(untouchedDevB.status, 'OFFLINE');
    console.log('PASS [10]: Heartbeat updates only the target device');

    // 9. Disabled devices cannot receive commands
    await httpReq(server, {
      method: 'PATCH',
      path: `/api/biometric/devices/${devB._id}/toggle`,
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { isActive: false },
    });
    const disabledCmdRes = await httpReq(server, {
      method: 'POST',
      path: `/api/biometric/devices/${devB._id}/commands`,
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { commandType: 'INFO' },
    });
    assert.strictEqual(disabledCmdRes.status, 400);
    const disabledAdmsRes = await httpReq(server, {
      method: 'GET',
      path: '/iclock/getrequest?SN=BETA_SN_001',
      headers: { 'x-adms-secret': 'beta-legacy-key-456' },
    });
    assert.strictEqual(disabledAdmsRes.status, 403);
    await httpReq(server, {
      method: 'PATCH',
      path: `/api/biometric/devices/${devB._id}/toggle`,
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { isActive: true },
    });
    console.log('PASS [9]: Disabled device cannot receive commands or poll ADMS');

    // 11, 12, 13. Duplicate attendance, multiple visits in one day, and offline bridge event recovery
    const dayStr = new Date().toISOString().slice(0, 10);
    const punch1 = await httpReq(server, {
      method: 'POST',
      path: '/iclock/cdata?SN=ALPHA_SN_001&table=ATTLOG',
      headers: { 'x-adms-secret': bridgeACred, 'Content-Type': 'text/plain' },
      rawBody: `1001\t${dayStr} 06:00:00\t0\t15`,
    });
    assert.strictEqual(punch1.status, 200);

    // Duplicate punch
    const punch1Dup = await httpReq(server, {
      method: 'POST',
      path: '/iclock/cdata?SN=ALPHA_SN_001&table=ATTLOG',
      headers: { 'x-adms-secret': bridgeACred, 'Content-Type': 'text/plain' },
      rawBody: `1001\t${dayStr} 06:00:00\t0\t15`,
    });
    assert.strictEqual(punch1Dup.status, 200);

    // Check-out 1, Check-in 2, Check-out 2 (offline queued replay)
    await httpReq(server, {
      method: 'POST',
      path: '/iclock/cdata?SN=ALPHA_SN_002&table=ATTLOG',
      headers: { 'x-adms-secret': bridgeACred, 'Content-Type': 'text/plain' },
      rawBody: `1001\t${dayStr} 07:15:00\t1\t15`,
    });
    await httpReq(server, {
      method: 'POST',
      path: '/iclock/cdata?SN=ALPHA_SN_001&table=ATTLOG',
      headers: { 'x-adms-secret': bridgeACred, 'Content-Type': 'text/plain', 'x-adms-queued': 'true' },
      rawBody: `1001\t${dayStr} 18:00:00\t0\t15`,
    });
    await httpReq(server, {
      method: 'POST',
      path: '/iclock/cdata?SN=ALPHA_SN_002&table=ATTLOG',
      headers: { 'x-adms-secret': bridgeACred, 'Content-Type': 'text/plain', 'x-adms-queued': 'true' },
      rawBody: `1001\t${dayStr} 19:10:00\t1\t15`,
    });

    const alphaAtt = await Attendance.find({ tenantId: tenantA._id, clientProfileId: clientA._id }).lean();
    assert.strictEqual(alphaAtt.length, 4, `Expected 4 attendance events (2 check-ins + 2 check-outs), got ${alphaAtt.length}`);
    console.log('PASS [11-13]: Duplicate events deduplicated, multiple visits preserved, offline queued replay recovered');

    // 6. Cross-tenant attendance access is rejected (Tenant B sees 0 of Tenant A's attendance)
    const betaAttRes = await httpReq(server, {
      method: 'GET',
      path: '/api/biometric/attendance',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.strictEqual(betaAttRes.status, 200);
    assert.strictEqual((betaAttRes.data.records || []).length, 0);
    console.log('PASS [6]: Cross-tenant attendance isolation verified');

    // 14, 15, 16. Suspension denies access, renewal restores access, templates/mappings survive
    const { syncBiometricAccessForClient } = require('./src/services/membershipEligibilityService');
    await Membership.updateOne({ _id: membershipA._id }, { $set: { status: 'SUSPENDED' } });
    await syncBiometricAccessForClient(clientA, { actorUserId: adminA._id });
    const suspendedRes = await biometricDeviceService.processAttendanceEvent({
      device: updatedDevA,
      biometricUserId: '1001',
      timestamp: new Date(`${dayStr}T16:00:00+05:30`),
      verifyMode: 'FACE',
      eventType: 'CHECK_IN',
    });
    assert.strictEqual(suspendedRes.record?.accessDecision, 'DENIED');

    // Verify mapping & enrollment still exist
    const survivingMapping = await BiometricUserMapping.findOne({ deviceId: devA._id, biometricUserId: '1001', status: 'ACTIVE' }).lean();
    const survivingEnrollment = await BiometricEnrollment.findOne({ clientProfileId: clientA._id }).lean();
    assert.ok(survivingMapping && survivingEnrollment && survivingEnrollment.faceEnrollmentStatus === 'ENROLLED');

    await Membership.updateOne({ _id: membershipA._id }, { $set: { status: 'ACTIVE' } });
    await syncBiometricAccessForClient(clientA, { actorUserId: adminA._id });
    const renewedRes = await biometricDeviceService.processAttendanceEvent({
      device: updatedDevA,
      biometricUserId: '1001',
      timestamp: new Date(`${dayStr}T17:00:00+05:30`),
      verifyMode: 'FACE',
      eventType: 'CHECK_IN',
    });
    assert.strictEqual(
      renewedRes.record?.accessDecision,
      'ALLOWED',
      `Expected ALLOWED after renewal, got ${renewedRes.record?.accessDecision} (${renewedRes.record?.accessDenialReason})`
    );
    console.log('PASS [14-16]: Suspension denies access, renewal restores access, templates/mappings survive');

    // 17. Employee enrollment requires ADMIN initiation
    const empA = await Employee.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      employeeId: 'EMP-ALP-001',
      fullName: 'Alpha Staff',
      phone: '9000000010',
      email: 'staff@alpha.test',
      department: 'FRONT_DESK',
      designation: 'Receptionist',
      status: 'ACTIVE',
    });
    const nonAdminStaffEnroll = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/enrollments/staff/start',
      headers: { Authorization: `Bearer ${memberTokenA}` },
      body: { subjectType: 'EMPLOYEE', subjectId: String(empA._id), deviceId: String(devA._id) },
    });
    assert.strictEqual(nonAdminStaffEnroll.status, 403);
    console.log('PASS [17]: Employee enrollment requires ADMIN initiation (403 for non-admin)');

    // 18. Unsupported device operations are rejected
    const badCmd = await httpReq(server, {
      method: 'POST',
      path: `/api/biometric/devices/${devA._id}/commands`,
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { commandType: 'CLEAR_LOG' },
    });
    assert.strictEqual(badCmd.status, 403);

    const unsupportedGuide = await httpReq(server, {
      method: 'GET',
      path: '/api/biometric/setup-guide?manufacturer=UnknownBrand&model=X999',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(unsupportedGuide.status, 200);
    assert.strictEqual(unsupportedGuide.data.guide.supported, false);
    console.log('PASS [18]: Unsupported device operations rejected & unsupported model flagged');

    // 19. Device command retries are bounded
    const cmd = await BiometricDeviceCommand.create({
      tenantId: tenantA._id,
      deviceId: devA._id,
      branchId: branchA._id,
      commandId: '999001',
      commandType: 'INFO',
      commandPayload: 'INFO',
      status: 'SENT',
      sentAt: new Date(Date.now() - 200 * 1000),
      retryCount: 3,
      maxRetries: 3,
    });
    await biometricDeviceService.dispatchPendingCommandsForDevice('ALPHA_SN_001');
    const failedCmd = await BiometricDeviceCommand.findById(cmd._id).lean();
    assert.strictEqual(failedCmd.status, 'FAILED');
    console.log('PASS [19]: Device command retries are bounded (exhausted -> FAILED)');

    // 20. Concurrent tenant device activity does not interfere
    const [concA, concB] = await Promise.all([
      httpReq(server, {
        method: 'GET',
        path: '/iclock/getrequest?SN=ALPHA_SN_001',
        headers: { 'x-adms-secret': bridgeACred },
      }),
      httpReq(server, {
        method: 'GET',
        path: '/iclock/getrequest?SN=BETA_SN_001',
        headers: { 'x-adms-secret': 'beta-legacy-key-456' },
      }),
    ]);
    assert.strictEqual(concA.status, 200);
    assert.strictEqual(concB.status, 200);
    console.log('PASS [20]: Concurrent tenant device activity isolated without interference');

    // 21. Verify tenant without active subscription / biometric entitlement is still denied (fail-closed)
    const tenantBlocked = await Tenant.create({
      name: 'Blocked Fitness',
      slug: 'blocked-fitness',
      status: 'ACTIVE',
    });
    const branchBlocked = await Branch.create({
      tenantId: tenantBlocked._id,
      name: 'Blocked Main',
      code: 'BLK1',
      city: 'Salem',
    });
    const adminBlocked = await User.create({
      name: 'Blocked Admin',
      email: 'admin@blocked.test',
      phone: '9000000099',
      password: 'Password@123',
      role: 'ADMIN',
      tenantId: tenantBlocked._id,
      status: 'ACTIVE',
    });
    const blockedToken = generateToken(adminBlocked);
    const blockedDevRes = await httpReq(server, {
      method: 'POST',
      path: '/api/biometric/devices',
      headers: { Authorization: `Bearer ${blockedToken}` },
      body: {
        branchId: String(branchBlocked._id),
        deviceName: 'Blocked Terminal',
        manufacturer: 'eSSL',
        model: 'X2008',
        serialNumber: 'BLK_SN_001',
        deviceId: 1,
        devicePurpose: 'CHECK_IN',
      },
    });
    assert.strictEqual(blockedDevRes.status, 403);
    assert.strictEqual(blockedDevRes.data.code, 'SUBSCRIPTION_SUSPENDED');
    console.log('PASS [21]: Ineligible tenant without biometric subscription is denied (403 SUBSCRIPTION_SUSPENDED)');

    console.log('\nALL 21 PHASE 5 BIOMETRIC MULTI-TENANT E2E TESTS PASSED!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongod.stop();
  }
}

run().catch((err) => {
  console.error('Phase 5 E2E test failed:', err);
  process.exit(1);
});
