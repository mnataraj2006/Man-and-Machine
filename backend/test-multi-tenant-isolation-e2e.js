const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-multi-tenant-secret-123456';

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const ClientProfile = require('./src/models/ClientProfile');
const MembershipPlan = require('./src/models/MembershipPlan');
const Membership = require('./src/models/Membership');
const Payment = require('./src/models/Payment');
const Attendance = require('./src/models/Attendance');
const BiometricDevice = require('./src/models/BiometricDevice');
const BiometricUserMapping = require('./src/models/BiometricUserMapping');
const BiometricEnrollment = require('./src/models/BiometricEnrollment');
const generateToken = require('./src/utils/generateToken');
const { migrateToMultiTenant } = require('./src/scripts/migrateToMultiTenant');

function httpReq(server, { method = 'GET', path, body = null, headers = {}, rawBody = null }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = rawBody !== null ? rawBody : body !== null ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload !== null) {
      if (!reqHeaders['Content-Type']) {
        reqHeaders['Content-Type'] = rawBody !== null ? 'text/plain' : 'application/json';
      }
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path,
        method,
        headers: reqHeaders,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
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

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const server = app.listen(0);

  try {
    console.log('1. Seeding two independent gyms (Tenant A & Tenant B)...');
    const [tenantA, tenantB] = await Tenant.create([
      {
        name: 'Iron Peak Gym',
        slug: 'iron-peak-gym',
        status: 'ACTIVE',
        config: { admsBridgeKey: 'bridge-key-tenant-a' },
        subscriptionRef: { plan: 'LEGACY', status: 'LEGACY_APPROVED' },
      },
      {
        name: 'Apex Fitness',
        slug: 'apex-fitness',
        status: 'ACTIVE',
        config: { admsBridgeKey: 'bridge-key-tenant-b' },
        subscriptionRef: { plan: 'LEGACY', status: 'LEGACY_APPROVED' },
      },
    ]);

    // Both gyms have a branch in the same city ('Chennai') to verify scoped unique index
    const [branchA, branchB] = await Branch.create([
      {
        tenantId: tenantA._id,
        name: 'Iron Peak Chennai',
        city: 'Chennai',
        code: 'IPC',
        isActive: true,
      },
      {
        tenantId: tenantB._id,
        name: 'Apex Chennai',
        city: 'Chennai',
        code: 'APC',
        isActive: true,
      },
    ]);

    const [adminA, adminB, clientUserA, clientUserB] = await User.create([
      {
        tenantId: tenantA._id,
        branchId: branchA._id,
        name: 'Admin A',
        email: 'admin-a@ironpeak.test',
        phone: '9000000101',
        password: 'HashedPass123!',
        role: 'ADMIN',
        status: 'ACTIVE',
      },
      {
        tenantId: tenantB._id,
        branchId: branchB._id,
        name: 'Admin B',
        email: 'admin-b@apex.test',
        phone: '9000000102',
        password: 'HashedPass123!',
        role: 'ADMIN',
        status: 'ACTIVE',
      },
      {
        tenantId: tenantA._id,
        branchId: branchA._id,
        name: 'Member A',
        email: 'member-a@ironpeak.test',
        phone: '9000000001',
        password: 'HashedPass123!',
        role: 'CLIENT',
        status: 'ACTIVE',
      },
      {
        tenantId: tenantB._id,
        branchId: branchB._id,
        name: 'Member B',
        email: 'member-b@apex.test',
        phone: '9000000002',
        password: 'HashedPass123!',
        role: 'CLIENT',
        status: 'ACTIVE',
      },
    ]);

    // Both gyms use clientId 'C1001' to verify scoped unique index
    const [clientA, clientB] = await ClientProfile.create([
      {
        tenantId: tenantA._id,
        userId: clientUserA._id,
        branchId: branchA._id,
        clientId: 'C1001',
        firstName: 'Arun',
        lastName: 'Kumar',
        phone: '9000000001',
        status: 'ACTIVE',
      },
      {
        tenantId: tenantB._id,
        userId: clientUserB._id,
        branchId: branchB._id,
        clientId: 'C1001',
        firstName: 'Bala',
        lastName: 'Subramanian',
        phone: '9000000002',
        status: 'ACTIVE',
      },
    ]);

    const [planA, planB] = await MembershipPlan.create([
      {
        tenantId: tenantA._id,
        name: 'Iron Peak Gold',
        durationDays: 30,
        price: 1500,
        isActive: true,
      },
      {
        tenantId: tenantB._id,
        name: 'Apex Platinum',
        durationDays: 30,
        price: 2500,
        isActive: true,
      },
    ]);

    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const [membershipA, membershipB] = await Membership.create([
      {
        tenantId: tenantA._id,
        clientId: clientA._id,
        branchId: branchA._id,
        planId: planA._id,
        planName: planA.name,
        startDate: now,
        expiryDate: nextMonth,
        status: 'ACTIVE',
      },
      {
        tenantId: tenantB._id,
        clientId: clientB._id,
        branchId: branchB._id,
        planId: planB._id,
        planName: planB.name,
        startDate: now,
        expiryDate: nextMonth,
        status: 'ACTIVE',
      },
    ]);

    await Payment.create([
      {
        tenantId: tenantA._id,
        clientId: clientA._id,
        branchId: branchA._id,
        membershipId: membershipA._id,
        amount: 1500,
        method: 'CASH',
        status: 'PAID',
        description: 'Iron Peak Gold',
        transactionId: 'TXN-A-001',
        paidAt: now,
      },
      {
        tenantId: tenantB._id,
        clientId: clientB._id,
        branchId: branchB._id,
        membershipId: membershipB._id,
        amount: 2500,
        method: 'CASH',
        status: 'PAID',
        description: 'Apex Platinum',
        transactionId: 'TXN-B-001',
        paidAt: now,
      },
    ]);

    await Attendance.create([
      {
        tenantId: tenantA._id,
        clientProfileId: clientA._id,
        userId: clientUserA._id,
        branchId: branchA._id,
        checkInTime: now,
        date: now,
        method: 'MANUAL',
      },
      {
        tenantId: tenantB._id,
        clientProfileId: clientB._id,
        userId: clientUserB._id,
        branchId: branchB._id,
        checkInTime: now,
        date: now,
        method: 'MANUAL',
      },
    ]);

    const [deviceA, deviceB] = await BiometricDevice.create([
      {
        tenantId: tenantA._id,
        branchId: branchA._id,
        deviceId: 1,
        deviceName: 'Iron Peak Entrance',
        serialNumber: 'SN-GYM-A-001',
        devicePurpose: 'CHECK_IN',
        isActive: true,
      },
      {
        tenantId: tenantB._id,
        branchId: branchB._id,
        deviceId: 2,
        deviceName: 'Apex Entrance',
        serialNumber: 'SN-GYM-B-001',
        devicePurpose: 'CHECK_IN',
        isActive: true,
      },
    ]);

    await BiometricEnrollment.create({
      tenantId: tenantA._id,
      clientProfileId: clientA._id,
      userId: clientUserA._id,
      branchId: branchA._id,
      biometricUserId: '101',
      status: 'ENROLLED',
      consentStatus: 'GRANTED',
    });

    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      clientProfileId: clientA._id,
      userId: clientUserA._id,
      branchId: branchA._id,
      deviceId: deviceA._id,
      biometricUserId: '101',
      isActive: true,
    });

    const tokenA = generateToken(adminA._id, 0, tenantA._id);
    const tokenB = generateToken(adminB._id, 0, tenantB._id);
    const authA = { Authorization: `Bearer ${tokenA}` };
    const authB = { Authorization: `Bearer ${tokenB}` };

    console.log('2. Testing JWT tenantId tampering and suspended tenant blocking...');
    const tamperedToken = generateToken(adminA._id, 0, tenantB._id);
    const tamperedRes = await httpReq(server, {
      path: '/api/admin/branches',
      headers: { Authorization: `Bearer ${tamperedToken}` },
    });
    assert.strictEqual(tamperedRes.status, 401, 'Tampered tenantId JWT must be rejected with 401');

    await Tenant.updateOne({ _id: tenantB._id }, { $set: { status: 'SUSPENDED' } });
    const suspendedRes = await httpReq(server, {
      path: '/api/admin/branches',
      headers: authB,
    });
    assert.strictEqual(suspendedRes.status, 403, 'Suspended tenant must be blocked with 403');
    await Tenant.updateOne({ _id: tenantB._id }, { $set: { status: 'ACTIVE' } });

    console.log('3. Testing cross-tenant API isolation (branches, clients, plans, payments, attendance, value-config)...');
    const branchesARes = await httpReq(server, { path: '/api/admin/branches', headers: authA });
    assert.strictEqual(branchesARes.status, 200);
    const branchListA = branchesARes.data?.data?.branches || branchesARes.data?.branches || branchesARes.data?.data || [];
    assert.strictEqual(branchListA.length, 1, 'Admin A must only see Tenant A branches');
    assert.strictEqual(String(branchListA[0]._id || branchListA[0].id), String(branchA._id));

    const updateBranchBRes = await httpReq(server, {
      method: 'PUT',
      path: `/api/admin/branches/${branchB._id}`,
      headers: authA,
      body: { name: 'Hacked Branch' },
    });
    assert.ok([403, 404].includes(updateBranchBRes.status), `Expected 403/404 updating Tenant B branch, got ${updateBranchBRes.status}`);

    const clientsARes = await httpReq(server, { path: '/api/admin/clients', headers: authA });
    assert.strictEqual(clientsARes.status, 200);
    const clientListA = clientsARes.data?.data?.clients || clientsARes.data?.clients || [];
    assert.strictEqual(clientListA.length, 1, 'Admin A must only see Tenant A clients');
    assert.strictEqual(String(clientListA[0].id), String(clientUserA._id));

    const clientBDetailRes = await httpReq(server, { path: `/api/admin/clients/${clientB._id}`, headers: authA });
    assert.ok([403, 404].includes(clientBDetailRes.status), `Expected 403/404 reading Tenant B client, got ${clientBDetailRes.status}`);

    const plansARes = await httpReq(server, { path: '/api/admin/membership-plans', headers: authA });
    assert.strictEqual(plansARes.status, 200);
    const planListA = plansARes.data?.data?.plans || plansARes.data?.plans || plansARes.data?.data || [];
    assert.strictEqual(planListA.length, 1, 'Admin A must only see Tenant A plans');
    assert.strictEqual(String(planListA[0]._id || planListA[0].id), String(planA._id));

    const planBDetailRes = await httpReq(server, { path: `/api/admin/membership-plans/${planB._id}`, headers: authA });
    assert.ok([403, 404].includes(planBDetailRes.status), `Expected 403/404 reading Tenant B plan, got ${planBDetailRes.status}`);

    const paymentsARes = await httpReq(server, { path: '/api/admin/payments', headers: authA });
    assert.strictEqual(paymentsARes.status, 200);
    const paymentListA = paymentsARes.data?.data?.payments || paymentsARes.data?.payments || [];
    assert.strictEqual(paymentListA.length, 1, 'Admin A must only see Tenant A payments');
    assert.strictEqual(paymentListA[0].amount, 1500);

    const attendanceARes = await httpReq(server, { path: '/api/admin/attendance', headers: authA });
    assert.strictEqual(attendanceARes.status, 200);
    const attendanceListA = attendanceARes.data?.data?.records || attendanceARes.data?.data?.attendance || attendanceARes.data?.records || [];
    assert.strictEqual(attendanceListA.length, 1, 'Admin A must only see Tenant A attendance');

    const vcGetBRes = await httpReq(server, {
      path: `/api/admin/value-configuration?branchId=${branchB._id}`,
      headers: authA,
    });
    assert.ok([403, 404].includes(vcGetBRes.status), `Expected 403/404 reading Tenant B value config, got ${vcGetBRes.status}`);

    const vcPutBRes = await httpReq(server, {
      method: 'PUT',
      path: `/api/admin/value-configuration?branchId=${branchB._id}`,
      headers: authA,
      body: { kpis: [] },
    });
    assert.ok([403, 404].includes(vcPutBRes.status), `Expected 403/404 updating Tenant B value config, got ${vcPutBRes.status}`);

    console.log('4. Testing biometric device & ADMS bridge tenant isolation...');
    const devicesARes = await httpReq(server, { path: '/api/biometric/devices', headers: authA });
    assert.strictEqual(devicesARes.status, 200);
    const deviceListA = devicesARes.data?.data?.devices || devicesARes.data?.devices || devicesARes.data?.data || [];
    assert.strictEqual(deviceListA.length, 1, 'Admin A must only see Tenant A biometric devices');
    assert.strictEqual(deviceListA[0].serialNumber, 'SN-GYM-A-001');

    const deviceBDetailRes = await httpReq(server, {
      path: `/api/biometric/devices/${deviceB._id}`,
      headers: authA,
    });
    assert.ok([403, 404].includes(deviceBDetailRes.status), `Expected 403/404 reading Tenant B device, got ${deviceBDetailRes.status}`);

    const allowedARes = await httpReq(server, {
      path: '/iclock/devices/allowed',
      headers: { 'x-adms-secret': 'bridge-key-tenant-a' },
    });
    assert.strictEqual(allowedARes.status, 200);
    const allowedDevices = allowedARes.data?.devices || [];
    assert.strictEqual(allowedDevices.length, 1, 'Tenant A bridge key must only receive Tenant A devices');
    assert.strictEqual(allowedDevices[0].serialNumber, 'SN-GYM-A-001');

    const crossCdataRes = await httpReq(server, {
      method: 'POST',
      path: '/iclock/cdata?SN=SN-GYM-B-001&table=ATTLOG',
      headers: { 'x-adms-secret': 'bridge-key-tenant-a' },
      rawBody: '101\t2026-12-02 10:00:00\t0\t1',
    });
    assert.strictEqual(crossCdataRes.status, 403, 'Tenant A bridge key must be rejected for Tenant B device serial');

    const crossGetReqRes = await httpReq(server, {
      path: '/iclock/getrequest?SN=SN-GYM-B-001',
      headers: { 'x-adms-secret': 'bridge-key-tenant-a' },
    });
    assert.strictEqual(crossGetReqRes.status, 403, 'Tenant A bridge key must be rejected for Tenant B getrequest');

    const validCdataRes = await httpReq(server, {
      method: 'POST',
      path: '/iclock/cdata?SN=SN-GYM-A-001&table=ATTLOG',
      headers: { 'x-adms-secret': 'bridge-key-tenant-a' },
      rawBody: '101\t2026-12-02 10:05:00\t0\t1',
    });
    assert.strictEqual(validCdataRes.status, 200);
    const biometricAtt = await Attendance.findOne({
      tenantId: tenantA._id,
      clientProfileId: clientA._id,
      method: 'BIOMETRIC',
    });
    assert.ok(biometricAtt, 'Biometric attendance must be recorded with Tenant A tenantId');

    console.log('5. Testing migrateToMultiTenant dry-run, live backfill, and idempotency...');
    const legacyBranchId = new mongoose.Types.ObjectId();
    await Branch.collection.insertOne({
      _id: legacyBranchId,
      tenantId: null,
      name: 'Legacy Branch',
      city: 'LegacyCity',
      code: 'LGC',
      branchCode: 'LGC',
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const legacyBranch = await Branch.findById(legacyBranchId);
    const legacyPlan = await MembershipPlan.create({
      tenantId: null,
      name: 'Legacy Plan',
      durationDays: 30,
      price: 999,
      isActive: true,
    });

    const drySummary = await migrateToMultiTenant({ dryRun: true, logger: () => {} });
    assert.strictEqual(drySummary.dryRun, true);
    const stillNullBranch = await Branch.findById(legacyBranch._id);
    assert.strictEqual(stillNullBranch.tenantId, null, 'Dry run must not modify database records');

    const liveSummary = await migrateToMultiTenant({ dryRun: false, logger: () => {} });
    assert.strictEqual(liveSummary.dryRun, false);
    assert.ok(liveSummary.tenantId, 'Live migration must create/return default Man & Machine tenantId');

    const migratedBranch = await Branch.findById(legacyBranch._id);
    const migratedPlan = await MembershipPlan.findById(legacyPlan._id);
    assert.strictEqual(String(migratedBranch.tenantId), String(liveSummary.tenantId), 'Legacy branch must be assigned default tenantId');
    assert.strictEqual(String(migratedPlan.tenantId), String(liveSummary.tenantId), 'Legacy plan must be assigned default tenantId');

    const secondSummary = await migrateToMultiTenant({ dryRun: false, logger: () => {} });
    const totalModifiedSecondRun = Object.values(secondSummary.collections).reduce(
      (sum, c) => sum + (c.modifiedCount || 0),
      0
    );
    assert.strictEqual(totalModifiedSecondRun, 0, 'Second migration run must be completely idempotent');

    console.log('ALL MULTI-TENANT ISOLATION & MIGRATION TESTS PASSED!');
  } finally {
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
})();
