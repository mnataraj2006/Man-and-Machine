const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'attendance_redesign' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const Employee = require('../models/Employee');
  const TrainerProfile = require('../models/TrainerProfile');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricUserMapping = require('../models/BiometricUserMapping');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const Attendance = require('../models/Attendance');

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

  const api = async (path, { method = 'GET', token, body, rawText = false, headers = {} } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(rawText ? { 'Content-Type': 'text/plain' } : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? (rawText ? body : JSON.stringify(body)) : undefined,
    });
    const text = await res.text();
    let data = {};
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    return { status: res.status, data, text, headers: res.headers };
  };

  try {
    // Seed Tenant A & Tenant B
    const tenantA = await Tenant.create({
      name: 'Apex Fitness',
      slug: 'apex-fitness',
      timezone: 'Asia/Kolkata',
      status: 'ACTIVE',
    });
    const tenantB = await Tenant.create({
      name: 'Other Gym',
      slug: 'other-gym',
      timezone: 'Asia/Kolkata',
      status: 'ACTIVE',
    });

    const SaasPlan = require('../models/SaasPlan');
    const SaasSubscription = require('../models/SaasSubscription');
    const saasPlan = await SaasPlan.create({
      code: 'ATT_REDESIGN_PLAN',
      name: 'Attendance Redesign Plan',
      pricing: { monthly: 1000, quarterly: 2700, annual: 10000, currency: 'INR' },
      limits: { maxBranches: -1, maxActiveMembers: -1, maxActiveClients: -1, maxBiometricDevices: -1 },
      enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'ATTENDANCE_TRACKING', 'BIOMETRIC_INTEGRATION', 'DATA_EXPORTS'],
      status: 'PUBLISHED',
      isPublic: true,
    });
    const nowSub = new Date();
    const expSub = new Date(nowSub.getTime() + 30 * 86400000);
    await SaasSubscription.create([
      { subscriptionNumber: 'SUB-ATT-A', tenantId: tenantA._id, planId: saasPlan._id, status: 'ACTIVE', billingInterval: 'MONTHLY', currentPeriodStart: nowSub, currentPeriodEnd: expSub },
      { subscriptionNumber: 'SUB-ATT-B', tenantId: tenantB._id, planId: saasPlan._id, status: 'ACTIVE', billingInterval: 'MONTHLY', currentPeriodStart: nowSub, currentPeriodEnd: expSub },
    ]);

    const branchA1 = await Branch.create({
      tenantId: tenantA._id,
      name: 'Main Branch',
      city: 'Chennai',
      code: 'CHN-01',
    });
    const branchA2 = await Branch.create({
      tenantId: tenantA._id,
      name: 'West Branch',
      city: 'Coimbatore',
      code: 'CBE-01',
    });
    const branchB1 = await Branch.create({
      tenantId: tenantB._id,
      name: 'B1',
      city: 'Madurai',
      code: 'MDU-01',
    });

    const superAdminA = await User.create({
      tenantId: tenantA._id,
      name: 'Admin A',
      email: 'admina@apex.test',
      phone: '9999900001',
      password: 'Password123!',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    const branchAdminA1 = await User.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Branch Admin A1',
      email: 'ba1@apex.test',
      phone: '9999900002',
      password: 'Password123!',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    const adminB = await User.create({
      tenantId: tenantB._id,
      name: 'Admin B',
      email: 'adminb@other.test',
      phone: '9999900003',
      password: 'Password123!',
      role: 'ADMIN',
      status: 'ACTIVE',
    });

    const tokenA = signToken(superAdminA);
    const tokenBA1 = signToken(branchAdminA1);
    const tokenB = signToken(adminB);

    // Seed Member, Employee, Trainer in Branch A1
    const memberUser = await User.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Arjun Kumar',
      email: 'arjun@apex.test',
      phone: '9876543210',
      password: 'Password123!',
      role: 'CLIENT',
      status: 'ACTIVE',
    });
    const memberProfile = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      userId: memberUser._id,
      clientId: 'GYM-1001',
      name: 'Arjun Kumar',
      phone: '9876543210',
      email: 'arjun@apex.test',
    });

    const empA1 = await Employee.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      employeeId: 'EMP-201',
      fullName: 'Priya Sharma',
      phone: '9123456780',
      email: 'priya@apex.test',
      department: 'OPERATIONS',
      designation: 'Front Desk Lead',
      employmentStatus: 'ACTIVE',
    });

    const trainerUser = await User.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Vikram Coach',
      email: 'vikram@apex.test',
      phone: '9000011111',
      password: 'Password123!',
      role: 'TRAINER',
      status: 'ACTIVE',
    });
    const trainerProfile = await TrainerProfile.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      userId: trainerUser._id,
      branchId: branchA1._id,
      specialization: 'Strength & Conditioning',
      contactPhone: '9000011111',
    });

    // Seed Formula-Injection-Like Member Name for CSV safety test
    const formulaMember = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA2._id,
      clientId: 'GYM-1002',
      name: '=CMD|calc',
      phone: '9888877777',
    });

    // Seed Biometric Devices (Check-in & Check-out) in Branch A1
    const devIn = await BiometricDevice.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      deviceId: 1,
      deviceName: 'Main Entrance',
      serialNumber: 'SN-IN-001',
      devicePurpose: 'CHECK_IN',
      isActive: true,
      status: 'ONLINE',
      lastSeenAt: new Date(),
    });
    const devOut = await BiometricDevice.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      deviceId: 2,
      deviceName: 'Main Exit',
      serialNumber: 'SN-OUT-001',
      devicePurpose: 'CHECK_OUT',
      isActive: true,
      status: 'ONLINE',
      lastSeenAt: new Date(),
    });

    // Map Member (101), Employee (201), Trainer (301) on both devices
    for (const dev of [devIn, devOut]) {
      await BiometricUserMapping.create([
        {
          tenantId: tenantA._id,
          branchId: branchA1._id,
          deviceId: dev._id,
          biometricUserId: '101',
          subjectType: 'CLIENT',
          clientProfileId: memberProfile._id,
          userId: memberUser._id,
          status: 'ACTIVE',
        },
        {
          tenantId: tenantA._id,
          branchId: branchA1._id,
          deviceId: dev._id,
          biometricUserId: '201',
          subjectType: 'EMPLOYEE',
          employeeId: empA1._id,
          status: 'ACTIVE',
        },
        {
          tenantId: tenantA._id,
          branchId: branchA1._id,
          deviceId: dev._id,
          biometricUserId: '301',
          subjectType: 'TRAINER',
          trainerProfileId: trainerProfile._id,
          userId: trainerUser._id,
          status: 'ACTIVE',
        },
      ]);
    }

    await BiometricEnrollment.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      subjectType: 'CLIENT',
      clientProfileId: memberProfile._id,
      userId: memberUser._id,
      assignedDeviceId: devIn._id,
      biometricUserId: '101',
      status: 'ENROLLED',
      consentStatus: 'GRANTED',
    });

    const testDate = '2026-12-08';

    // 1. Simulate ADMS multi-punch: repeated check-ins, check-out, second visit, employee, trainer, unmapped
    const attInPayload = [
      `101\t${testDate} 08:00:00\t0\t15\t0\t0`,
      `101\t${testDate} 08:01:00\t0\t15\t0\t0`, // repeated genuine scan 1 min later -> MUST record!
      `101\t${testDate} 17:00:00\t0\t1\t0\t0`,  // second visit
      `201\t${testDate} 09:00:00\t0\t15\t0\t0`, // employee check-in
      `301\t${testDate} 07:30:00\t0\t15\t0\t0`, // trainer check-in
      `999\t${testDate} 10:15:00\t0\t15\t0\t0`, // unmapped biometric ID
    ].join('\n');

    const admsIn = await api(`/iclock/cdata?SN=SN-IN-001&table=ATTLOG`, {
      method: 'POST',
      rawText: true,
      body: attInPayload,
    });
    assert.strictEqual(admsIn.status, 200, 'ADMS IN push should succeed');

    // Duplicate retransmission of exact same ATTLOG -> must deduplicate!
    const admsDup = await api(`/iclock/cdata?SN=SN-IN-001&table=ATTLOG`, {
      method: 'POST',
      rawText: true,
      body: `101\t${testDate} 08:00:00\t0\t15\t0\t0`,
    });
    assert.strictEqual(admsDup.status, 200);

    // Check-out device pushes (including check-out without prior check-in for emp 201? No, 201 checked in, let's test 101 check-outs)
    const attOutPayload = [
      `101\t${testDate} 09:30:00\t1\t15\t0\t0`,
      `101\t${testDate} 18:30:00\t1\t15\t0\t0`,
      `201\t${testDate} 18:00:00\t1\t15\t0\t0`,
    ].join('\n');
    const admsOut = await api(`/iclock/cdata?SN=SN-OUT-001&table=ATTLOG`, {
      method: 'POST',
      rawText: true,
      body: attOutPayload,
    });
    assert.strictEqual(admsOut.status, 200, 'ADMS OUT push should succeed');

    // 2. Verify Overview, Summary Counts, Tabs, Pagination
    const ovAll = await api(`/api/admin/attendance?date=${testDate}&page=1&limit=25`, { token: tokenA });
    assert.strictEqual(ovAll.status, 200);
    assert.strictEqual(ovAll.data.summary.totalEvents, 9, 'Should have 9 genuine events (duplicate skipped)');
    assert.strictEqual(ovAll.data.summary.checkIns, 6);
    assert.strictEqual(ovAll.data.summary.checkOuts, 3);
    assert.strictEqual(ovAll.data.summary.uniqueMembers, 1);
    assert.strictEqual(ovAll.data.summary.uniqueStaff, 2, 'Employee + Trainer = 2 unique staff');
    assert.strictEqual(ovAll.data.summary.unmappedCount, 1);
    assert.strictEqual(ovAll.data.summary.tabCounts.members, 5);
    assert.strictEqual(ovAll.data.summary.tabCounts.staff, 3);
    assert.strictEqual(ovAll.data.summary.tabCounts.unmapped, 1);

    // Verify Trainer name is properly populated!
    const trainerRec = ovAll.data.records.find((r) => r.personType === 'TRAINER');
    assert(trainerRec, 'Trainer record should be returned');
    assert.strictEqual(trainerRec.personName, 'Vikram Coach');

    // 3. Test Tabs (STAFF & UNMAPPED)
    const ovStaff = await api(`/api/admin/attendance?date=${testDate}&tab=STAFF`, { token: tokenA });
    assert.strictEqual(ovStaff.status, 200);
    assert.strictEqual(ovStaff.data.records.length, 3);

    const ovUnmapped = await api(`/api/admin/attendance?date=${testDate}&tab=UNMAPPED`, { token: tokenA });
    assert.strictEqual(ovUnmapped.status, 200);
    assert.strictEqual(ovUnmapped.data.records.length, 1);
    const unmappedRec = ovUnmapped.data.records[0];
    assert.strictEqual(unmappedRec.biometricUserId, '999');

    // 4. Test Manual Attendance Recording + Idempotency + Formula Member
    const manual1 = await api(`/api/admin/attendance`, {
      method: 'POST',
      token: tokenA,
      body: {
        clientProfileId: formulaMember._id,
        branchId: branchA2._id,
        date: testDate,
        checkInTime: `${testDate}T11:00:00+05:30`,
        eventType: 'CHECK_IN',
        notes: 'Front desk manual check-in',
        clientRequestId: 'req-unique-1',
      },
    });
    assert.strictEqual(manual1.status, 201);

    // Retry with same clientRequestId -> must deduplicate!
    const manualRetry = await api(`/api/admin/attendance`, {
      method: 'POST',
      token: tokenA,
      body: {
        clientProfileId: formulaMember._id,
        branchId: branchA2._id,
        date: testDate,
        checkInTime: `${testDate}T11:00:00+05:30`,
        eventType: 'CHECK_IN',
        clientRequestId: 'req-unique-1',
      },
    });
    assert.strictEqual(manualRetry.status, 200);
    assert.strictEqual(manualRetry.data.deduplicated, true);

    // 5. Test Safe Attendance Correction (preserves originalEventSnapshot)
    const targetToCorrect = ovStaff.data.records[0];
    const corrRes = await api(`/api/admin/attendance/${targetToCorrect._id}`, {
      method: 'PUT',
      token: tokenA,
      body: {
        eventType: 'CHECK_OUT',
        reason: 'Fixed terminal direction',
      },
    });
    assert.strictEqual(corrRes.status, 200);
    assert.strictEqual(corrRes.data.record.eventType, 'CHECK_OUT');
    assert(corrRes.data.record.originalEventSnapshot?.capturedAt, 'Original snapshot must be preserved');
    assert.strictEqual(corrRes.data.record.correctionHistory.length, 1);

    // 6. Test Unmapped Biometric Event Reconciliation (to existing Member, no duplicate profile)
    const recRes = await api(`/api/admin/attendance/${unmappedRec._id}/reconcile`, {
      method: 'POST',
      token: tokenA,
      body: {
        targetType: 'CLIENT',
        targetId: memberProfile._id,
      },
    });
    assert.strictEqual(recRes.status, 200);
    assert.strictEqual(recRes.data.record.personName, 'Arjun Kumar');

    const ovUnmappedAfter = await api(`/api/admin/attendance?date=${testDate}&tab=UNMAPPED`, { token: tokenA });
    assert.strictEqual(ovUnmappedAfter.data.records.length, 0, 'Unmapped tab should now be empty');

    // 7. Test Derived Sessions View
    const sessRes = await api(`/api/admin/attendance/sessions?date=${testDate}`, { token: tokenA });
    assert.strictEqual(sessRes.status, 200);
    assert(Array.isArray(sessRes.data.summaries) && sessRes.data.summaries.length >= 3);

    // 8. Test Server-Side CSV Export & Formula Injection Prevention
    const csvRes = await api(`/api/admin/attendance/export?date=${testDate}`, { token: tokenA });
    assert.strictEqual(csvRes.status, 200);
    assert(csvRes.text.includes("'=CMD|calc"), 'CSV formula injection must be neutralized with leading apostrophe');
    assert(csvRes.text.includes('Arjun Kumar'));

    // 9. Test Tenant Isolation & Branch Isolation
    const crossTenant = await api(`/api/admin/attendance?date=${testDate}`, { token: tokenB });
    assert.strictEqual(crossTenant.status, 200);
    assert.strictEqual(crossTenant.data.records.length, 0, 'Tenant B must not see Tenant A attendance');

    const crossBranch = await api(`/api/admin/attendance?date=${testDate}&branchId=${branchA2._id}`, { token: tokenBA1 });
    assert.strictEqual(crossBranch.status, 403, 'Branch Admin A1 must be forbidden from viewing Branch A2');

    console.log('✅ All Attendance Redesign E2E tests passed!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('❌ Attendance Redesign tests failed:', err);
  process.exit(1);
});
