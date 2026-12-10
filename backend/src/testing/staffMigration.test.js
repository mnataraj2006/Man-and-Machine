const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'staff_migration' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricUserMapping = require('../models/BiometricUserMapping');
  const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
  const BiometricConsent = require('../models/BiometricConsent');
  const ClientProfile = require('../models/ClientProfile');
  const Employee = require('../models/Employee');
  const Attendance = require('../models/Attendance');
  const migrationExecutionService = require('../services/migrationExecutionService');
  const biometricDeviceService = require('../services/biometricDeviceService');
  const { generateImportTemplate } = require('../services/migrationParserService');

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

  const api = async (path, { method = 'GET', token, body, formData } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(formData ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: formData || (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  try {
    const saasPlan = await SaasPlan.create({
      name: 'Enterprise Staff Mig',
      code: 'ENT_STAFF_MIG',
      pricing: { monthly: 4999, quarterly: 13999, annual: 49999 },
      enabledFeatures: ['MIGRATION_CENTER', 'EMPLOYEE_MANAGEMENT', 'BIOMETRIC_INTEGRATION'],
      limits: { maxMembers: 500, maxBranches: 10, maxDevices: 20, maxEmployees: 200 },
    });

    const tenantA = await Tenant.create({ name: 'Alpha Staff Gym', slug: 'alpha-staff', code: 'ASTF', saasPlanId: saasPlan._id, status: 'ACTIVE' });
    await SaasSubscription.create({
      subscriptionNumber: 'SUB-ASTF-1',
      tenantId: tenantA._id,
      planId: saasPlan._id,
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
    });

    const branchA1 = await Branch.create({ tenantId: tenantA._id, name: 'Main Branch', city: 'Chennai', code: 'A1', isActive: true });
    const adminA = await User.create({
      tenantId: tenantA._id,
      name: 'Owner Alpha',
      email: 'owner.staff@test.in',
      phone: '9000000020',
      password: 'Password@123',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    const tokenA = signToken(adminA);

    // Pre-existing employee EMP001 so migration must continue from EMP002!
    await Employee.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      employeeId: 'EMP001',
      fullName: 'Existing Staff One',
      phone: '9111111111',
      department: 'Operations',
      designation: 'Manager',
    });

    // Devices & Existing member PIN 2001 (for collision check)
    const deviceOnline = await BiometricDevice.create({
      deviceId: 701,
      tenantId: tenantA._id,
      branchId: branchA1._id,
      deviceName: 'Main Gate',
      serialNumber: 'SN-MIG-701',
      status: 'ONLINE',
      lastSeenAt: new Date(),
      isActive: true,
    });
    const memberA = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientId: '2001',
      name: 'Member Conflict',
      phone: '9222222222',
      status: 'ACTIVE',
    });
    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      deviceId: deviceOnline._id,
      branchId: branchA1._id,
      biometricUserId: '2001',
      subjectType: 'CLIENT',
      clientProfileId: memberA._id,
      status: 'ACTIVE',
    });

    // 1. Verify XLSX & CSV employee template generation
    const tplXlsx = await generateImportTemplate({ category: 'EMPLOYEES', format: 'xlsx' });
    assert.ok(tplXlsx.buffer.length > 500, 'XLSX template should be generated');
    const tplCsv = await generateImportTemplate({ category: 'EMPLOYEES', format: 'csv' });
    assert.ok(tplCsv.buffer.toString('utf8').includes('00101'), 'CSV template should include leading-zero PIN 00101');

    // 2. Create STAFF migration session
    const sessRes = await api('/api/migration/sessions', {
      method: 'POST',
      token: tokenA,
      body: { name: 'Staff CSV Import', migrationType: 'STAFF', branchId: branchA1._id },
    });
    assert.strictEqual(sessRes.status, 201);
    assert.strictEqual(sessRes.data.session.migrationType, 'STAFF');
    const sessionId = sessRes.data.session._id;

    // 3. Upload staff CSV with leading-zero PIN, department/designation aliases, inactive staff, and member PIN conflict
    const csvContent = [
      'Full Name,External Employee ID,Phone Number,Email,Gender,Date of Birth,Department,Designation,Joining Date,Employment Type,Employment Status,Biometric Machine PIN',
      'Suresh Desk,OLD-101,9876500101,suresh@gym.in,MALE,1995-04-12,Reception,Desk Exec,2024-05-01,FULL_TIME,ACTIVE,00101',
      'Meena Coach,OLD-102,9876500102,meena@gym.in,FEMALE,1993-08-20,Gym Coach,Senior Trainer,2024-06-15,TEMPORARY,ACTIVE,00102',
      'Former Staff,OLD-103,9876500103,former@gym.in,MALE,1990-01-10,Operations,Supervisor,2023-01-01,FULL_TIME,RESIGNED,00103',
      'Pin Collision Staff,OLD-104,9876500104,coll@gym.in,MALE,1992-02-02,Operations,Assistant,2024-01-01,FULL_TIME,ACTIVE,2001',
    ].join('\n');

    const form = new FormData();
    form.append('file', new Blob([csvContent], { type: 'text/csv' }), 'staff.csv');
    form.append('category', 'EMPLOYEES');

    const upRes = await api(`/api/migration/sessions/${sessionId}/upload`, {
      method: 'POST',
      token: tokenA,
      formData: form,
    });
    assert.strictEqual(upRes.status, 200, `Upload failed: ${JSON.stringify(upRes.data)}`);
    const uploadedSrc = upRes.data.session.sources.find((s) => s.sourceId === upRes.data.sourceId);
    assert.strictEqual(uploadedSrc.rowCount, 4);
    const autoMap = upRes.data.mappingResult?.mappings || upRes.data.session.columnMappings[upRes.data.sourceId];
    assert.strictEqual(autoMap['Biometric Machine PIN'], 'biometricPin');
    assert.strictEqual(autoMap['External Employee ID'], 'legacyEmployeeId');

    // 4. Configure department mappings, LINK_EXISTING biometric mode, and consent
    const cfgRes = await api(`/api/migration/sessions/${sessionId}/config`, {
      method: 'PUT',
      token: tokenA,
      body: {
        config: {
          destinationBranchId: branchA1._id,
          staffBiometricMode: 'LINK_EXISTING',
          selectedDeviceIds: [deviceOnline._id],
          staffBiometricConsentConfirmed: true,
          departmentMappings: {
            Reception: 'Front Desk',
            'Gym Coach': 'Training',
          },
          designationMappings: {
            'Desk Exec': 'Front Desk Executive',
          },
        },
      },
    });
    assert.strictEqual(cfgRes.status, 200);

    // Restage with updated department/designation mappings
    await api(`/api/migration/sessions/${sessionId}/restage`, {
      method: 'POST',
      token: tokenA,
      body: { sourceId: upRes.data.sourceId },
    });

    // Check staff-options endpoint
    const optRes = await api(`/api/migration/sessions/${sessionId}/staff-options`, { token: tokenA });
    assert.strictEqual(optRes.status, 200);
    assert.ok(optRes.data.extractedDepartments.includes('Front Desk'));

    // Check staging records: row 4 (PIN 2001) must be PIN_CONFLICT!
    const stgRes = await api(`/api/migration/sessions/${sessionId}/staging?category=EMPLOYEES`, { token: tokenA });
    const conflictRec = stgRes.data.records.find((r) => r.normalizedData?.legacyEmployeeId === 'OLD-104');
    assert.strictEqual(conflictRec.matchStatus, 'PIN_CONFLICT', 'Member PIN collision must be flagged');

    // Skip the conflicted record so preview can approve
    await api(`/api/migration/sessions/${sessionId}/staging/${conflictRec._id}/resolve`, {
      method: 'POST',
      token: tokenA,
      body: { resolutionAction: 'SKIP' },
    });

    // 5. Preview, Approve & Execute batch directly via migrationExecutionService
    const prevRes = await api(`/api/migration/sessions/${sessionId}/preview`, { method: 'POST', token: tokenA });
    assert.strictEqual(prevRes.status, 200);
    assert.strictEqual(prevRes.data.session.status, 'READY', `Preview summary: ${JSON.stringify(prevRes.data.previewSummary)}`);

    const appRes = await api(`/api/migration/sessions/${sessionId}/approve`, {
      method: 'POST',
      token: tokenA,
      body: { note: 'Approved' },
    });
    assert.strictEqual(appRes.status, 200);

    await migrationExecutionService.executeMigrationSession({
      sessionId,
      tenantId: tenantA._id,
      actorUserId: adminA._id,
    });

    // 6. Verify imported employees!
    const suresh = await Employee.findOne({ tenantId: tenantA._id, legacyEmployeeId: 'OLD-101' }).lean();
    assert.ok(suresh, 'Suresh must be created');
    assert.strictEqual(suresh.employeeId, 'EMP002', 'Must continue from EMP001 -> EMP002');
    assert.strictEqual(suresh.department, 'Front Desk', 'Department mapping must apply');
    assert.strictEqual(suresh.designation, 'Front Desk Executive', 'Designation mapping must apply');
    assert.strictEqual(suresh.biometricUserId, '00101', 'Leading-zero PIN must be preserved');
    assert.strictEqual(suresh.biometricEnrollmentStatus, 'LINKED');

    const meena = await Employee.findOne({ tenantId: tenantA._id, legacyEmployeeId: 'OLD-102' }).lean();
    assert.ok(meena, 'Meena must be created');
    assert.strictEqual(meena.employeeId, 'EMP003');
    assert.strictEqual(meena.employmentType, 'TEMPORARY');
    assert.strictEqual(meena.biometricUserId, '00102');

    // Consent recorded for active migrated staff
    const sureshConsent = await BiometricConsent.findOne({ employeeId: suresh._id }).lean();
    assert.ok(sureshConsent && sureshConsent.consentGiven, 'Biometric consent must be recorded');

    // Inactive/resigned employee must NOT get biometric access
    const former = await Employee.findOne({ tenantId: tenantA._id, legacyEmployeeId: 'OLD-103' }).lean();
    assert.ok(former, 'Former staff must be created');
    assert.strictEqual(former.employmentStatus, 'RESIGNED');
    assert.strictEqual(former.biometricUserId, '', 'Resigned employee must not receive biometric access');

    // 7. Verify migrated employee attendance punch maps to employeeId (never clientProfileId)
    await biometricDeviceService.processAttendanceEvent({
      device: deviceOnline,
      biometricUserId: '00101',
      timestamp: new Date(),
      verificationMethod: 'FACE',
      eventType: 'CHECK_IN',
    });
    const att = await Attendance.findOne({ employeeId: suresh._id }).lean();
    assert.ok(att, 'Migrated employee punch must record attendance');
    assert.strictEqual(att.clientProfileId, null, 'Employee punch must never map to a gym member');

    console.log('ALL_STAFF_MIGRATION_TESTS_PASSED');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
