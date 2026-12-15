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

    // Check staging records: row 4 (PIN 2001) must be flagged as an active member PIN collision!
    const stgRes = await api(`/api/migration/sessions/${sessionId}/staging?category=EMPLOYEES`, { token: tokenA });
    const conflictRec = stgRes.data.records.find((r) => r.normalizedData?.legacyEmployeeId === 'OLD-104');
    assert.ok(
      ['PIN_CONFLICT', 'PIN_ASSIGNED_TO_ACTIVE_MEMBER'].includes(conflictRec.matchStatus),
      `Member PIN collision must be flagged (got ${conflictRec.matchStatus})`
    );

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
    assert.strictEqual(suresh.employeeId, 'OLD-101', 'Legacy employeeId must be preserved');
    assert.strictEqual(suresh.department, 'Front Desk', 'Department mapping must apply');
    assert.strictEqual(suresh.designation, 'Front Desk Executive', 'Designation mapping must apply');
    assert.strictEqual(suresh.biometricUserId, '00101', 'Leading-zero PIN must be preserved');
    assert.strictEqual(suresh.biometricEnrollmentStatus, 'LINKED');

    const meena = await Employee.findOne({ tenantId: tenantA._id, legacyEmployeeId: 'OLD-102' }).lean();
    assert.ok(meena, 'Meena must be created');
    assert.strictEqual(meena.employeeId, 'OLD-102', 'Legacy employeeId must be preserved');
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

    // 8. Verify CREATE_NEW employee migration -> ADMS command generation -> dispatch -> ack -> OPERLOG -> delete & re-migrate
    const prevRemoteSyncEnv = process.env.BIOMETRIC_REMOTE_USER_SYNC;
    process.env.BIOMETRIC_REMOTE_USER_SYNC = 'true';
    const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
    const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
    const BiometricEnrollment = require('../models/BiometricEnrollment');
    const employeeService = require('../services/employeeService');

    const admsDevice = await BiometricDevice.create({
      deviceId: 799,
      tenantId: tenantA._id,
      branchId: branchA1._id,
      deviceName: 'Staff X2008 Entry',
      manufacturer: 'eSSL',
      model: 'X2008',
      serialNumber: 'X2008-STAFF-001',
      status: 'ONLINE',
      isActive: true,
      supportsRemoteEnrollment: true,
      capabilities: { supportsRemoteUserSync: true, allowLeadingZeros: false },
    });

    const csvCreateNew = [
      'Full Name,External Employee ID,Phone Number,Department,Designation,Biometric Machine PIN',
      'Vikram Nair,OLD-201,9876543221,Training,Coach,701',
    ].join('\n');

    const createSession2 = await api('/api/migration/sessions', {
      method: 'POST',
      token: tokenA,
      body: { name: 'Staff Create New ADMS', migrationType: 'STAFF', scenario: 'SOFTWARE_ONLY', branchId: String(branchA1._id) },
    });
    assert.strictEqual(createSession2.status, 201);
    const sid2 = createSession2.data.session._id;

    const form2 = new FormData();
    form2.append('file', new Blob([csvCreateNew], { type: 'text/csv' }), 'staff_create_new.csv');
    form2.append('category', 'EMPLOYEES');
    const up2 = await api(`/api/migration/sessions/${sid2}/upload`, {
      method: 'POST',
      token: tokenA,
      formData: form2,
    });
    assert.strictEqual(up2.status, 200);
    const up2Data = up2.data;
    const map2 = up2Data.mappingResult?.mappings || up2Data.session.columnMappings[up2Data.sourceId];

    await api(`/api/migration/sessions/${sid2}/config`, {
      method: 'PUT',
      token: tokenA,
      body: {
        columnMappings: { [up2Data.sourceId]: map2 },
        config: {
          destinationBranchId: String(branchA1._id),
          staffBiometricMode: 'CREATE_NEW',
          selectedDeviceIds: [String(admsDevice._id)],
          staffBiometricConsentConfirmed: true,
        },
      },
    });
    const restage2 = await api(`/api/migration/sessions/${sid2}/restage`, { method: 'POST', token: tokenA, body: { sourceId: up2Data.sourceId } });
    assert.strictEqual(restage2.status, 200, JSON.stringify(restage2.data));
    const prev2 = await api(`/api/migration/sessions/${sid2}/preview`, { method: 'POST', token: tokenA });
    assert.strictEqual(prev2.status, 200, JSON.stringify(prev2.data));
    const app2 = await api(`/api/migration/sessions/${sid2}/approve`, { method: 'POST', token: tokenA, body: { note: 'Approved' } });
    assert.strictEqual(app2.status, 200, JSON.stringify(app2.data));
    await migrationExecutionService.executeMigrationSession({
      sessionId: sid2,
      tenantId: tenantA._id,
      actorUserId: adminA._id,
    });

    const vikram = await Employee.findOne({ tenantId: tenantA._id, legacyEmployeeId: 'OLD-201' }).lean();
    assert.ok(vikram, 'Vikram must be created');
    assert.strictEqual(vikram.biometricUserId, '701', 'Original PIN 701 must be preserved');

    const queuedCmd = await BiometricDeviceCommand.findOne({
      deviceId: admsDevice._id,
      targetPin: '701',
      commandType: 'DATA_UPDATE_USERINFO',
    }).lean();
    const vikramJobs = await BiometricDeviceSyncJob.find({ employeeId: vikram._id }).lean();
    assert.ok(
      queuedCmd,
      `Employee migration CREATE_NEW must generate DATA_UPDATE_USERINFO command (empStatus=${vikram.biometricEnrollmentStatus}, empErr=${vikram.biometricError}, jobs=${JSON.stringify(vikramJobs)})`
    );
    assert.strictEqual(queuedCmd.status, 'PENDING');
    assert.ok(queuedCmd.commandPayload.includes('PIN=701\tName=Vikram Nair'), `Unexpected payload: ${queuedCmd.commandPayload}`);

    // Dispatch via ADMS getrequest
    const dispatched = await biometricDeviceService.dispatchPendingCommandsForDevice(admsDevice);
    assert.ok(dispatched.commandLines.some((l) => l.startsWith(`C:${queuedCmd.commandId}:DATA UPDATE USERINFO PIN=701`)));
    const sentCmd = await BiometricDeviceCommand.findById(queuedCmd._id).lean();
    assert.strictEqual(sentCmd.status, 'SENT');

    // Acknowledge via ADMS devicecmd
    await biometricDeviceService.handleAdmsDeviceCmdResponse(admsDevice.serialNumber, `ID=${queuedCmd.commandId}&Return=0&CMD=DATA UPDATE USERINFO`);
    const ackCmd = await BiometricDeviceCommand.findById(queuedCmd._id).lean();
    assert.strictEqual(ackCmd.status, 'ACKNOWLEDGED');
    const ackJob = await BiometricDeviceSyncJob.findById(queuedCmd.syncJobId).lean();
    assert.strictEqual(ackJob.status, 'ACKNOWLEDGED');

    // Verify via OPERLOG
    await biometricDeviceService.handleAdmsOperLog(admsDevice.serialNumber, 'USER PIN=701\tName=Vikram Nair\tPri=0\tGrp=1');
    const verJob = await BiometricDeviceSyncJob.findById(queuedCmd.syncJobId).lean();
    assert.strictEqual(verJob.status, 'VERIFIED');

    // Test retrySessionBiometricSync on a FAILED employee sync job (ensures employee.fullName is resolved)
    await BiometricDeviceSyncJob.updateOne({ _id: ackJob._id }, { $set: { status: 'FAILED', failureReason: 'Simulated transient error' } });
    const retryRes = await migrationExecutionService.retrySessionBiometricSync({
      sessionId: sid2,
      tenantId: tenantA._id,
      actorUserId: adminA._id,
    });
    assert.strictEqual(retryRes.acceptedCount, 1, `retrySessionBiometricSync failed: ${retryRes.message}`);

    // Test command superseding without E11000 & stale SENT recovery
    const cmdA = await biometricDeviceService.queueDeviceCommand(admsDevice._id, {
      commandType: 'DATA_UPDATE_USERINFO',
      pin: '702',
      name: 'Old Name',
    });
    const cmdB = await biometricDeviceService.queueDeviceCommand(admsDevice._id, {
      commandType: 'DATA_UPDATE_USERINFO',
      pin: '702',
      name: 'New Name',
    });
    const cmdAAfter = await BiometricDeviceCommand.findById(cmdA._id).lean();
    assert.strictEqual(cmdAAfter.status, 'SUPERSEDED', 'Conflicting PENDING command must be superseded cleanly');
    assert.strictEqual(cmdB.status, 'PENDING');

    await BiometricDeviceCommand.updateOne(
      { _id: cmdB._id },
      { $set: { status: 'SENT', sentAt: new Date(Date.now() - 180 * 1000) } }
    );
    await biometricDeviceService.recoverStaleDeviceCommands(admsDevice._id, new Date());
    const cmdBRecovered = await BiometricDeviceCommand.findById(cmdB._id).lean();
    assert.strictEqual(cmdBRecovered.status, 'PENDING', 'Stale SENT command must be re-queued to PENDING');
    assert.strictEqual(cmdBRecovered.retryCount, 1);

    // Test delete & re-migrate employee with same PIN: must NOT block with PIN_CONFLICT and must issue a fresh command
    await employeeService.softDeleteEmployee(vikram._id, { reason: 'Left' }, adminA);
    // Simulate physical user removal from device (delete command acknowledged + discoveredUsers cleared)
    await BiometricDeviceCommand.updateMany(
      { deviceId: admsDevice._id, targetPin: '701', commandType: 'DATA_DELETE_USERINFO', status: { $in: ['PENDING', 'SENT'] } },
      { $set: { status: 'ACKNOWLEDGED', ackAt: new Date() } }
    );
    await BiometricDevice.updateOne({ _id: admsDevice._id }, { $set: { discoveredUsers: [] } });
    const csvReMigrate = [
      'Full Name,External Employee ID,Phone Number,Department,Designation,Biometric Machine PIN',
      'Vikram Nair Rejoined,OLD-202,9876543222,Training,Coach,701',
    ].join('\n');
    const createSession3 = await api('/api/migration/sessions', {
      method: 'POST',
      token: tokenA,
      body: { name: 'Staff Re-Migrate PIN 701', migrationType: 'STAFF', scenario: 'SOFTWARE_ONLY', branchId: String(branchA1._id) },
    });
    const sid3 = createSession3.data.session._id;
    const form3 = new FormData();
    form3.append('file', new Blob([csvReMigrate], { type: 'text/csv' }), 'staff_remigrate.csv');
    form3.append('category', 'EMPLOYEES');
    const up3 = await api(`/api/migration/sessions/${sid3}/upload`, {
      method: 'POST',
      token: tokenA,
      formData: form3,
    });
    assert.strictEqual(up3.status, 200);
    const up3Data = up3.data;
    const map3 = up3Data.mappingResult?.mappings || up3Data.session.columnMappings[up3Data.sourceId];
    await api(`/api/migration/sessions/${sid3}/config`, {
      method: 'PUT',
      token: tokenA,
      body: {
        columnMappings: { [up3Data.sourceId]: map3 },
        config: {
          destinationBranchId: String(branchA1._id),
          staffBiometricMode: 'CREATE_NEW',
          selectedDeviceIds: [String(admsDevice._id)],
          staffBiometricConsentConfirmed: true,
        },
      },
    });
    const restage3 = await api(`/api/migration/sessions/${sid3}/restage`, { method: 'POST', token: tokenA, body: { sourceId: up3Data.sourceId } });
    assert.strictEqual(restage3.status, 200, JSON.stringify(restage3.data));
    const prev3 = await api(`/api/migration/sessions/${sid3}/preview`, { method: 'POST', token: tokenA });
    assert.strictEqual(prev3.status, 200, JSON.stringify(prev3.data));
    assert.strictEqual(prev3.data.previewSummary.idConflicts, 0, 'Deleted employee PIN must not cause PIN_CONFLICT');
    const app3 = await api(`/api/migration/sessions/${sid3}/approve`, { method: 'POST', token: tokenA, body: { note: 'Approved' } });
    assert.strictEqual(app3.status, 200, JSON.stringify(app3.data));
    await migrationExecutionService.executeMigrationSession({
      sessionId: sid3,
      tenantId: tenantA._id,
      actorUserId: adminA._id,
    });
    const freshCmd = await BiometricDeviceCommand.findOne({
      deviceId: admsDevice._id,
      targetPin: '701',
      commandType: 'DATA_UPDATE_USERINFO',
      status: 'PENDING',
    }).lean();
    assert.ok(freshCmd, 'Re-migrating deleted PIN 701 must queue a fresh PENDING command');
    assert.ok(freshCmd.commandPayload.includes('Name=Vikram Nair Rejoined'));
    process.env.BIOMETRIC_REMOTE_USER_SYNC = prevRemoteSyncEnv;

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
