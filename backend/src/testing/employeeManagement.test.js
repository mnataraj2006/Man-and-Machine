const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'employee_management' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricUserMapping = require('../models/BiometricUserMapping');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
  const BiometricConsent = require('../models/BiometricConsent');
  const ClientProfile = require('../models/ClientProfile');
  const Employee = require('../models/Employee');
  const Attendance = require('../models/Attendance');
  const biometricDeviceService = require('../services/biometricDeviceService');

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

  const api = async (path, { method = 'GET', token, body } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  try {
    // Seed SaaS Plan + 2 isolated Tenants
    const plan = await SaasPlan.create({
      name: 'Enterprise Test',
      code: 'ENT_TEST',
      pricing: {
        monthly: 4999,
        quarterly: 13999,
        annual: 49999,
      },
      enabledFeatures: ['EMPLOYEE_MANAGEMENT', 'BIOMETRIC_INTEGRATION', 'TRAINER_MANAGEMENT'],
      limits: {
        maxMembers: 500,
        maxBranches: 10,
        maxDevices: 20,
        maxEmployees: 200,
      },
    });

    const tenantA = await Tenant.create({ name: 'Gym Alpha', slug: 'gym-alpha', code: 'ALPHA', saasPlanId: plan._id, status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Gym Beta', slug: 'gym-beta', code: 'BETA', saasPlanId: plan._id, status: 'ACTIVE' });

    await Promise.all([
      SaasSubscription.create({ subscriptionNumber: 'SUB-ALPHA-01', tenantId: tenantA._id, planId: plan._id, status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000 * 30) }),
      SaasSubscription.create({ subscriptionNumber: 'SUB-BETA-01', tenantId: tenantB._id, planId: plan._id, status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000 * 30) }),
    ]);

    const branchA1 = await Branch.create({ tenantId: tenantA._id, name: 'Alpha Main', city: 'Chennai', code: 'A1', isActive: true });
    const branchA2 = await Branch.create({ tenantId: tenantA._id, name: 'Alpha South', city: 'Madurai', code: 'A2', isActive: true });
    const branchB1 = await Branch.create({ tenantId: tenantB._id, name: 'Beta Main', city: 'Coimbatore', code: 'B1', isActive: true });

    const adminA = await User.create({
      tenantId: tenantA._id,
      name: 'Owner Alpha',
      email: 'owner.a@test.com',
      phone: '9000000001',
      password: 'Password@123',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    const branchManagerA1 = await User.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Manager A1',
      email: 'mgr.a1@test.com',
      phone: '9000000002',
      password: 'Password@123',
      role: 'BRANCH_MANAGER',
      status: 'ACTIVE',
    });
    const receptionistA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Receptionist A',
      email: 'rec.a@test.com',
      phone: '9000000003',
      password: 'Password@123',
      role: 'RECEPTIONIST',
      status: 'ACTIVE',
    });
    const adminB = await User.create({
      tenantId: tenantB._id,
      name: 'Owner Beta',
      email: 'owner.b@test.com',
      phone: '9000000004',
      password: 'Password@123',
      role: 'ADMIN',
      status: 'ACTIVE',
    });

    const tokenA = signToken(adminA);
    const tokenMgrA1 = signToken(branchManagerA1);
    const tokenRecA = signToken(receptionistA);
    const tokenB = signToken(adminB);

    // Devices in Tenant A (one online, one offline) and Tenant B
    const deviceOnlineA = await BiometricDevice.create({
      deviceId: 101,
      tenantId: tenantA._id,
      branchId: branchA1._id,
      deviceName: 'Front Gate Terminal',
      manufacturer: 'eSSL',
      model: 'X2008',
      serialNumber: 'SN-A-ONLINE-01',
      status: 'ONLINE',
      lastSeenAt: new Date(),
      isActive: true,
    });
    const deviceOfflineA = await BiometricDevice.create({
      deviceId: 102,
      tenantId: tenantA._id,
      branchId: branchA1._id,
      deviceName: 'Staff Entry Terminal',
      manufacturer: 'ZKTeco',
      model: 'SpeedFace-V5L',
      serialNumber: 'SN-A-OFFLINE-02',
      status: 'OFFLINE',
      lastSeenAt: new Date(Date.now() - 3600000),
      isActive: true,
    });
    const deviceB = await BiometricDevice.create({
      deviceId: 201,
      tenantId: tenantB._id,
      branchId: branchB1._id,
      deviceName: 'Beta Gate',
      manufacturer: 'eSSL',
      model: 'K30',
      serialNumber: 'SN-B-01',
      status: 'ONLINE',
      lastSeenAt: new Date(),
      isActive: true,
    });

    // Existing member with PIN 2001 on deviceOnlineA (for member vs employee conflict check)
    const memberA = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientId: '1001',
      name: 'Member One',
      phone: '9888888888',
      status: 'ACTIVE',
    });
    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      deviceId: deviceOnlineA._id,
      branchId: branchA1._id,
      biometricUserId: '2001',
      subjectType: 'CLIENT',
      clientProfileId: memberA._id,
      status: 'ACTIVE',
    });

    // Unassigned existing device user PIN 00101 on deviceOnlineA (for LINK_EXISTING test)
    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      deviceId: deviceOnlineA._id,
      branchId: branchA1._id,
      biometricUserId: '00101',
      subjectType: 'EMPLOYEE',
      status: 'INACTIVE',
    });

    // 1. Role-based access restrictions
    const recRes = await api('/api/admin/employees', { token: tokenRecA });
    assert.strictEqual(recRes.status, 403, 'Receptionist must be blocked from employee directory');

    const mgrCreateRes = await api('/api/admin/employees', {
      method: 'POST',
      token: tokenMgrA1,
      body: {
        fullName: 'Blocked Create',
        phone: '+91 9111111111',
        branchId: branchA1._id,
        department: 'Operations',
        designation: 'Staff',
      },
    });
    assert.strictEqual(mgrCreateRes.status, 403, 'Branch manager without employees.manage cannot create employee');

    // 2. Create employee without biometric configuration -> EMP001
    const emp1Res = await api('/api/admin/employees', {
      method: 'POST',
      token: tokenA,
      body: {
        fullName: '  Aarav   Sharma ',
        phone: '+91 98765 43210',
        email: 'aarav@alpha.in',
        branchId: branchA1._id,
        department: 'Operations',
        designation: 'Front Desk Executive',
        joiningDate: '2026-01-10',
        employmentType: 'FULL_TIME',
        employmentStatus: 'ACTIVE',
        biometricConfigMode: 'CONFIGURE_LATER',
      },
    });
    assert.strictEqual(emp1Res.status, 201, `Create emp1 failed: ${JSON.stringify(emp1Res.data)}`);
    assert.strictEqual(emp1Res.data.employee.employeeId, 'EMP001');
    assert.strictEqual(emp1Res.data.employee.biometricEnrollmentStatus, 'NOT_LINKED');

    // 3. Concurrent employee creation -> unique EMP002 & EMP003
    const [conc1, conc2] = await Promise.all([
      api('/api/admin/employees', {
        method: 'POST',
        token: tokenA,
        body: {
          fullName: 'Concurrent One',
          phone: '9876543211',
          branchId: branchA1._id,
          department: 'Coaching',
          designation: 'Trainer',
          joiningDate: '2026-01-15',
        },
      }),
      api('/api/admin/employees', {
        method: 'POST',
        token: tokenA,
        body: {
          fullName: 'Concurrent Two',
          phone: '9876543212',
          branchId: branchA1._id,
          department: 'Coaching',
          designation: 'Trainer',
          joiningDate: '2026-01-15',
        },
      }),
    ]);
    assert.strictEqual(conc1.status, 201);
    assert.strictEqual(conc2.status, 201);
    const concIds = [conc1.data.employee.employeeId, conc2.data.employee.employeeId].sort();
    assert.deepStrictEqual(concIds, ['EMP002', 'EMP003']);

    // 4. Delete EMP003 directly & verify next ID is EMP004 (never reuses EMP003)
    await Employee.deleteOne({ _id: conc2.data.employee._id });
    const nextPreview = await api('/api/admin/employees/next-id', { token: tokenA });
    assert.strictEqual(nextPreview.data.nextEmployeeId, 'EMP004');

    // 5. Reject duplicate company Employee ID
    const dupEmpIdRes = await api('/api/admin/employees', {
      method: 'POST',
      token: tokenA,
      body: {
        employeeId: 'EMP001',
        fullName: 'Duplicate Code',
        phone: '9876543219',
        branchId: branchA1._id,
        department: 'Operations',
        designation: 'Staff',
      },
    });
    assert.strictEqual(dupEmpIdRes.status, 409);

    // 6. Reject future DOB & exitDate < joiningDate
    const futureDobRes = await api('/api/admin/employees', {
      method: 'POST',
      token: tokenA,
      body: {
        fullName: 'Future Born',
        phone: '9876543218',
        dateOfBirth: '2099-01-01',
        branchId: branchA1._id,
        department: 'Operations',
        designation: 'Staff',
      },
    });
    assert.strictEqual(futureDobRes.status, 400);

    const badExitRes = await api('/api/admin/employees', {
      method: 'POST',
      token: tokenA,
      body: {
        fullName: 'Bad Exit',
        phone: '9876543217',
        branchId: branchA1._id,
        department: 'Operations',
        designation: 'Staff',
        joiningDate: '2026-03-10',
        employmentStatus: 'RESIGNED',
        exitDate: '2026-03-01',
      },
    });
    assert.strictEqual(badExitRes.status, 400);

    // 7. Create employee with new biometric PIN (leading zeros preserved) + consent + sync job queued
    const empBioNew = await api('/api/admin/employees', {
      method: 'POST',
      token: tokenA,
      body: {
        fullName: 'Priya Nair',
        phone: '9876543220',
        branchId: branchA1._id,
        department: 'Sales',
        designation: 'Sales Lead',
        joiningDate: '2026-02-01',
        employmentType: 'TEMPORARY',
        biometricConfigMode: 'CREATE_NEW',
        assignedDeviceId: deviceOnlineA._id,
        assignedDeviceIds: [deviceOnlineA._id],
        biometricUserId: '00205',
        biometricConsentGiven: true,
      },
    });
    assert.strictEqual(empBioNew.status, 201, `Create bio new failed: ${JSON.stringify(empBioNew.data)}`);
    assert.strictEqual(empBioNew.data.employee.biometricUserId, '00205', 'Leading zeros must be preserved');
    assert.strictEqual(empBioNew.data.employee.biometricEnrollmentStatus, 'PENDING_VERIFICATION', 'Must not falsely mark VERIFIED');

    const consentDoc = await BiometricConsent.findOne({ employeeId: empBioNew.data.employee._id }).lean();
    assert.ok(consentDoc && consentDoc.consentGiven === true, 'Biometric consent must be recorded');

    const syncJob = await BiometricDeviceSyncJob.findOne({
      deviceId: deviceOnlineA._id,
      biometricUserId: '00205',
    }).lean();
    assert.ok(syncJob, 'BiometricDeviceSyncJob must be created for CREATE_NEW');

    // 8. Reject conflicting employee PIN & member vs employee PIN
    const empPinConflict = await api('/api/admin/employees', {
      method: 'POST',
      token: tokenA,
      body: {
        fullName: 'Pin Conflict Emp',
        phone: '9876543221',
        branchId: branchA1._id,
        department: 'Sales',
        designation: 'Associate',
        biometricConfigMode: 'CREATE_NEW',
        assignedDeviceId: deviceOnlineA._id,
        biometricUserId: '00205',
        biometricConsentGiven: true,
      },
    });
    assert.strictEqual(empPinConflict.status, 409);

    const memberPinConflict = await api('/api/admin/employees', {
      method: 'POST',
      token: tokenA,
      body: {
        fullName: 'Member Pin Conflict',
        phone: '9876543222',
        branchId: branchA1._id,
        department: 'Sales',
        designation: 'Associate',
        biometricConfigMode: 'CREATE_NEW',
        assignedDeviceId: deviceOnlineA._id,
        biometricUserId: '2001',
        biometricConsentGiven: true,
      },
    });
    assert.strictEqual(memberPinConflict.status, 409);

    // 9. Link existing biometric user with leading zeros '00101'
    const empLinkExisting = await api('/api/admin/employees', {
      method: 'POST',
      token: tokenA,
      body: {
        fullName: 'Karthik Raj',
        phone: '9876543223',
        branchId: branchA1._id,
        department: 'Maintenance',
        designation: 'Supervisor',
        biometricConfigMode: 'LINK_EXISTING',
        assignedDeviceId: deviceOnlineA._id,
        assignedDeviceIds: [deviceOnlineA._id],
        biometricUserId: '00101',
        biometricConsentGiven: true,
      },
    });
    assert.strictEqual(empLinkExisting.status, 201, `Link existing failed: ${JSON.stringify(empLinkExisting.data)}`);
    assert.strictEqual(empLinkExisting.data.employee.biometricUserId, '00101');
    assert.strictEqual(empLinkExisting.data.employee.biometricEnrollmentStatus, 'LINKED');

    // 10. Offline device: employee created + sync job queued safely
    const empOffline = await api('/api/admin/employees', {
      method: 'POST',
      token: tokenA,
      body: {
        fullName: 'Offline Sync Staff',
        phone: '9876543224',
        branchId: branchA1._id,
        department: 'Coaching',
        designation: 'Coach',
        biometricConfigMode: 'CREATE_NEW',
        assignedDeviceId: deviceOfflineA._id,
        assignedDeviceIds: [deviceOfflineA._id],
        biometricUserId: '00309',
        biometricConsentGiven: true,
      },
    });
    assert.strictEqual(empOffline.status, 201, `Offline create failed: ${JSON.stringify(empOffline.data)}`);
    assert.strictEqual(empOffline.data.employee.biometricUserId, '00309');
    const offlineJob = await BiometricDeviceSyncJob.findOne({
      deviceId: deviceOfflineA._id,
      biometricUserId: '00309',
    }).lean();
    assert.ok(offlineJob, 'Offline device sync job must be queued');

    // 11. Attendance mapping: employee punch maps to employeeId (never clientProfileId)
    const punchRes = await biometricDeviceService.processAttendanceEvent({
      device: deviceOnlineA,
      biometricUserId: '00205',
      timestamp: new Date(),
      verificationMethod: 'FACE',
      eventType: 'CHECK_IN',
    });
    assert.ok(punchRes && !punchRes.duplicate, 'Employee attendance punch should be recorded');
    const attDoc = await Attendance.findOne({ employeeId: empBioNew.data.employee._id }).lean();
    assert.ok(attDoc, 'Attendance record must link to employeeId');
    assert.strictEqual(attDoc.clientProfileId, null, 'Employee punch must not map to a gym member');

    // 12. Edit employee & change status to RESIGNED with exitDate
    const editRes = await api(`/api/admin/employees/${emp1Res.data.employee._id}`, {
      method: 'PUT',
      token: tokenA,
      body: {
        designation: 'Senior Operations Lead',
        employmentStatus: 'RESIGNED',
        exitDate: '2026-04-01',
      },
    });
    assert.strictEqual(editRes.status, 200);
    assert.strictEqual(editRes.data.employee.designation, 'Senior Operations Lead');
    assert.strictEqual(editRes.data.employee.employmentStatus, 'RESIGNED');

    // 13. Tenant B isolation: Tenant B's first employee is EMP001 and cannot see Tenant A's employees
    const empBRes = await api('/api/admin/employees', {
      method: 'POST',
      token: tokenB,
      body: {
        fullName: 'Beta Employee',
        phone: '9876543299',
        branchId: branchB1._id,
        department: 'Operations',
        designation: 'Manager',
      },
    });
    assert.strictEqual(empBRes.status, 201);
    assert.strictEqual(empBRes.data.employee.employeeId, 'EMP001', 'Tenant B must have its own EMP001 sequence');

    const crossTenantGet = await api(`/api/admin/employees/${emp1Res.data.employee._id}`, { token: tokenB });
    assert.ok([403, 404].includes(crossTenantGet.status), `Tenant B must not access Tenant A employee (got ${crossTenantGet.status})`);

    const crossTenantDevice = await api('/api/admin/employees', {
      method: 'POST',
      token: tokenB,
      body: {
        fullName: 'Cross Device',
        phone: '9876543298',
        branchId: branchB1._id,
        department: 'Operations',
        designation: 'Staff',
        biometricConfigMode: 'CREATE_NEW',
        assignedDeviceId: deviceOnlineA._id,
        biometricConsentGiven: true,
      },
    });
    assert.ok([403, 404].includes(crossTenantDevice.status), `Tenant B must not assign Tenant A device (got ${crossTenantDevice.status})`);

    // 14. Form options & duplicate check endpoints
    const optsRes = await api('/api/admin/employees/options', { token: tokenA });
    assert.strictEqual(optsRes.status, 200);
    assert.ok(optsRes.data.departments.includes('Operations'));
    assert.ok(optsRes.data.designations.includes('Senior Operations Lead'));

    const dupCheckRes = await api('/api/admin/employees/check-duplicate', {
      method: 'POST',
      token: tokenA,
      body: { phone: '+91 98765 43210' },
    });
    assert.strictEqual(dupCheckRes.status, 200);
    assert.strictEqual(dupCheckRes.data.hasDuplicate, true);

    // 15. Employee & Deleted Employee Sorting Verification (natural alphanumeric IDs, missing values last, pagination)
    const natSeed = [
      { employeeId: 'S10', fullName: 'Zoe Ten', phone: '9111111110', department: 'Sales', designation: 'Executive', biometricUserId: '10', joiningDate: new Date('2026-02-01'), employmentStatus: 'ACTIVE', biometricEnrollmentStatus: 'VERIFIED' },
      { employeeId: 'S2', fullName: 'Amy Two', phone: '9111111102', department: 'Coaching', designation: 'Trainer', biometricUserId: '2', joiningDate: new Date('2026-01-01'), employmentStatus: 'SUSPENDED', biometricEnrollmentStatus: 'PENDING_VERIFICATION' },
      { employeeId: 'S1', fullName: 'Bob One', phone: '9111111101', department: 'Admin', designation: 'Coordinator', biometricUserId: '', joiningDate: new Date('2026-04-01'), employmentStatus: 'ACTIVE', biometricEnrollmentStatus: 'NOT_LINKED' },
      { employeeId: 'S20', fullName: 'Carl Twenty', phone: '9111111120', department: 'Maintenance', designation: 'Technician', biometricUserId: '20', joiningDate: new Date('2026-03-01'), employmentStatus: 'INACTIVE', biometricEnrollmentStatus: 'ERROR' },
    ];
    const createdNat = await Employee.insertMany(
      natSeed.map((s) => ({
        tenantId: tenantA._id,
        branchId: branchA1._id,
        ...s,
      }))
    );

    const empIdAsc = await api('/api/admin/employees?sortBy=employeeId&sortOrder=asc&search=S&limit=50', { token: tokenA });
    const sIdsAsc = empIdAsc.data.employees.map((e) => e.employeeId).filter((id) => /^S\d+$/.test(id));
    assert.deepStrictEqual(sIdsAsc, ['S1', 'S2', 'S10', 'S20'], 'Natural alphanumeric employeeId sort failed');

    const empIdDesc = await api('/api/admin/employees?sortBy=employeeId&sortOrder=desc&search=S&limit=50', { token: tokenA });
    const sIdsDesc = empIdDesc.data.employees.map((e) => e.employeeId).filter((id) => /^S\d+$/.test(id));
    assert.deepStrictEqual(sIdsDesc, ['S20', 'S10', 'S2', 'S1']);

    // Cross-page natural sort (department=Sales has EMP004 and S10)
    const empIdPage1 = await api('/api/admin/employees?sortBy=employeeId&sortOrder=asc&department=Sales&page=1&limit=1', { token: tokenA });
    const empIdPage2 = await api('/api/admin/employees?sortBy=employeeId&sortOrder=asc&department=Sales&page=2&limit=1', { token: tokenA });
    assert.strictEqual(empIdPage1.data.employees[0].employeeId, 'EMP004');
    assert.strictEqual(empIdPage2.data.employees[0].employeeId, 'S10');

    // Biometric ID natural sort (missing biometricUserId must appear last)
    const bioIdAsc = await api('/api/admin/employees?sortBy=biometricUserId&sortOrder=asc&limit=50', { token: tokenA });
    const bioSample = bioIdAsc.data.employees
      .filter((e) => /^S\d+$/.test(e.employeeId))
      .map((e) => e.biometricUserId || '');
    assert.deepStrictEqual(bioSample, ['2', '10', '20', '']);

    // Joining date sort (missing joiningDate must appear last)
    const joinAsc = await api('/api/admin/employees?sortBy=joiningDate&sortOrder=asc&limit=50', { token: tokenA });
    const joinSampleAsc = joinAsc.data.employees
      .filter((e) => /^S\d+$/.test(e.employeeId))
      .map((e) => e.employeeId);
    assert.deepStrictEqual(joinSampleAsc, ['S2', 'S10', 'S20', 'S1']);

    // Department sort (alphabetical: Admin < Coaching < Maintenance < Sales)
    const deptAsc = await api('/api/admin/employees?sortBy=department&sortOrder=asc&limit=50', { token: tokenA });
    const deptSampleAsc = deptAsc.data.employees
      .filter((e) => /^S\d+$/.test(e.employeeId))
      .map((e) => e.employeeId);
    assert.deepStrictEqual(deptSampleAsc, ['S1', 'S2', 'S20', 'S10']);

    // Deleted employees sorting
    await Employee.updateOne({ _id: createdNat[0]._id }, { $set: { isDeleted: true, deletedAt: new Date('2026-04-01') } });
    await Employee.updateOne({ _id: createdNat[1]._id }, { $set: { isDeleted: true, deletedAt: new Date('2026-04-05') } });
    const delIdAsc = await api('/api/admin/employees?deletedOnly=true&sortBy=employeeId&sortOrder=asc&limit=50', { token: tokenA });
    assert.deepStrictEqual(
      delIdAsc.data.employees.filter((e) => /^S\d+$/.test(e.employeeId)).map((e) => e.employeeId),
      ['S2', 'S10']
    );
    const delDateDesc = await api('/api/admin/employees?deletedOnly=true&sortBy=deletedAt&sortOrder=desc&limit=50', { token: tokenA });
    assert.deepStrictEqual(
      delDateDesc.data.employees.filter((e) => /^S\d+$/.test(e.employeeId)).map((e) => e.employeeId),
      ['S2', 'S10']
    );

    console.log('ALL_EMPLOYEE_MANAGEMENT_TESTS_PASSED');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
