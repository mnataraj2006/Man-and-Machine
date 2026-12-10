const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'migration_stale_match_243' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricUserMapping = require('../models/BiometricUserMapping');
  const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
  const ClientProfile = require('../models/ClientProfile');
  const Membership = require('../models/Membership');
  const MembershipPlan = require('../models/MembershipPlan');
  const Payment = require('../models/Payment');
  const Attendance = require('../models/Attendance');
  const Employee = require('../models/Employee');
  const MigrationSession = require('../models/MigrationSession');
  const MigrationStagingRecord = require('../models/MigrationStagingRecord');
  const migrationExecutionService = require('../services/migrationExecutionService');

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

  const uploadCsvToSession = async (sessionId, token, csvText, filename = 'members_243.csv', category = 'MEMBERS') => {
    const form = new FormData();
    form.append('category', category);
    form.append('file', new Blob([csvText], { type: 'text/csv' }), filename);
    return api(`/api/migration/sessions/${sessionId}/upload`, {
      method: 'POST',
      token,
      formData: form,
    });
  };

  try {
    const saasPlan = await SaasPlan.create({
      name: 'Enterprise Migration 243',
      code: 'ENT_MIG_243',
      pricing: { monthly: 4999, quarterly: 13999, annual: 49999 },
      enabledFeatures: ['MIGRATION_CENTER', 'EMPLOYEE_MANAGEMENT', 'BIOMETRIC_INTEGRATION'],
      limits: { maxMembers: 1000, maxBranches: 10, maxDevices: 20, maxEmployees: 200 },
    });

    const tenantA = await Tenant.create({
      name: 'IronCore Gym A',
      slug: 'iron-core-a',
      code: 'IRON_A',
      email: 'owner@irona.test',
      status: 'ACTIVE',
    });
    await SaasSubscription.create({
      tenantId: tenantA._id,
      planId: saasPlan._id,
      subscriptionNumber: 'SUB-243-001',
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      startDate: new Date(),
      endDate: new Date(Date.now() + 86400000 * 30),
    });

    const branchA = await Branch.create({
      tenantId: tenantA._id,
      name: 'Main Branch',
      code: 'MAIN_A',
      city: 'Chennai',
      isActive: true,
    });

    const adminA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Admin A',
      email: 'admin@irona.test',
      phone: '9876500001',
      password: 'Password123!',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    const tokenA = signToken(adminA);

    const deviceA = await BiometricDevice.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      deviceId: 1,
      deviceName: 'Front Gate X2008',
      serialNumber: 'X2008-A-001',
      deviceModel: 'ESSL X2008',
      protocol: 'ADMS',
      capabilities: { pinConstraints: { allowLeadingZeros: true, maxPinLength: 9, minPinLength: 1 } },
      isActive: true,
      connectionStatus: 'ONLINE',
      lastSeenAt: new Date(),
    });

    await MembershipPlan.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Annual Gold',
      durationDays: 365,
      price: 12000,
      isActive: true,
    });

    // Tenant B for isolation checks
    const tenantB = await Tenant.create({
      name: 'Titan Gym B',
      slug: 'titan-gym-b',
      code: 'TITAN_B',
      email: 'owner@titanb.test',
      status: 'ACTIVE',
    });
    const branchB = await Branch.create({
      tenantId: tenantB._id,
      name: 'Branch B',
      code: 'MAIN_B',
      city: 'Bengaluru',
      isActive: true,
    });
    await ClientProfile.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      clientId: '1649',
      legacyMemberId: '1649',
      name: 'Tenant B Member',
      phone: '9800001649',
      status: 'ACTIVE',
    });

    // Build 243-member CSV (including 00101, 1649, 1862, 97)
    const specialIds = ['00101', '1649', '1862', '97'];
    const csvRows = ['Original Member ID,Full Name,Phone Number,Biometric PIN,Plan Name,Start Date,Expiry Date'];
    for (let i = 1; i <= 243; i += 1) {
      const idStr = i <= specialIds.length ? specialIds[i - 1] : String(2000 + i);
      const phone = `99${String(10000000 + i)}`;
      csvRows.push(`${idStr},Member ${i},${phone},${idStr},Annual Gold,2026-01-01,2027-01-01`);
    }
    const csv243 = csvRows.join('\n');

    const createAndStageMemberSession = async (csvContent) => {
      const createRes = await api('/api/migration/sessions', {
        method: 'POST',
        token: tokenA,
        body: {
          name: '243 Member Import',
          migrationType: 'MEMBERS',
          branchId: branchA._id,
        },
      });
      assert.strictEqual(createRes.status, 201, `Expected 201 create session, got ${JSON.stringify(createRes.data)}`);
      const sessionId = createRes.data.session._id;

      const upRes = await uploadCsvToSession(sessionId, tokenA, csvContent);
      assert.strictEqual(upRes.status, 200, `Expected 200 upload, got ${JSON.stringify(upRes.data)}`);
      const sourceId = upRes.data.sourceId;

      const cfgRes = await api(`/api/migration/sessions/${sessionId}/config`, {
        method: 'PUT',
        token: tokenA,
        body: {
          config: {
            destinationBranchId: branchA._id,
            destinationDeviceId: deviceA._id,
            selectedDeviceIds: [deviceA._id],
            preserveLegacyIds: true,
          },
          columnMappings: {
            [sourceId]: {
              'Original Member ID': 'legacyMemberId',
              'Full Name': 'fullName',
              'Phone Number': 'phone',
              'Biometric PIN': 'biometricPin',
              'Plan Name': 'planName',
              'Start Date': 'startDate',
              'Expiry Date': 'expiryDate',
            },
          },
        },
      });
      assert.strictEqual(cfgRes.status, 200, `Expected 200 config, got ${JSON.stringify(cfgRes.data)}`);

      const restageRes = await api(`/api/migration/sessions/${sessionId}/restage`, {
        method: 'POST',
        token: tokenA,
      });
      assert.strictEqual(restageRes.status, 200, `Expected 200 restage, got ${JSON.stringify(restageRes.data)}`);

      const prevRes = await api(`/api/migration/sessions/${sessionId}/preview`, {
        method: 'POST',
        token: tokenA,
      });
      assert.strictEqual(prevRes.status, 200, `Expected 200 preview, got ${JSON.stringify(prevRes.data)}`);
      return {
        sessionId,
        preview: prevRes.data.summary || prevRes.data.previewSummary || prevRes.data.session?.previewSummary,
        summary: cfgRes.data.summary,
      };
    };

    // =========================================================================
    // SCENARIO A: Initial 243-member migration + re-upload -> Existing Match
    // =========================================================================
    const s1 = await createAndStageMemberSession(csv243);
    if (s1.preview.newMembers !== 243) {
      const inv = await api(`/api/migration/sessions/${s1.sessionId}/staging?classification=INVALID`, { token: tokenA });
      console.log('Scenario A invalid debug:', JSON.stringify(inv.data.records?.[0]));
    }
    assert.strictEqual(s1.preview.totalRecords, 243, 'Scenario A: totalRecords should be 243');
    assert.strictEqual(s1.preview.newMembers, 243, 'Scenario A: all 243 should be New Members');
    assert.strictEqual(s1.preview.existingMembers, 0, 'Scenario A: existingMembers should be 0');
    assert.strictEqual(s1.preview.deletedMembers, 0, 'Scenario A: deletedMembers should be 0');
    assert.strictEqual(s1.preview.biometricConflicts, 0, 'Scenario A: biometricConflicts should be 0');

    const app1 = await api(`/api/migration/sessions/${s1.sessionId}/approve`, { method: 'POST', token: tokenA });
    assert.strictEqual(app1.status, 200, `Approve 1 failed: ${JSON.stringify(app1.data)}`);

    await migrationExecutionService.executeMigrationSession({
      sessionId: s1.sessionId,
      tenantId: tenantA._id,
      actorUserId: adminA._id,
      batchSize: 100,
    });

    const createdCount = await ClientProfile.countDocuments({ tenantId: tenantA._id, isDeleted: { $ne: true } });
    assert.strictEqual(createdCount, 243, 'Scenario A: 243 ClientProfiles should be created');

    const leadZeroMember = await ClientProfile.findOne({ tenantId: tenantA._id, phone: '9910000001' }).lean();
    assert.ok(leadZeroMember, 'Leading-zero member should exist');
    assert.strictEqual(leadZeroMember.legacyMemberId, '00101', 'Leading-zero legacyMemberId should be preserved');
    const leadZeroMapping = await BiometricUserMapping.findOne({
      tenantId: tenantA._id,
      clientProfileId: leadZeroMember._id,
    }).lean();
    assert.ok(leadZeroMapping, 'Leading-zero BiometricUserMapping should be created');
    assert.strictEqual(leadZeroMapping.biometricUserId, '00101', 'Leading-zero biometricUserId should be preserved as string');

    // Re-upload same 243 file while all 243 are active -> all 243 Existing Match
    const s2 = await createAndStageMemberSession(csv243);
    assert.strictEqual(s2.preview.existingMembers, 243, 'Scenario A2: all 243 active members should be Existing Match');
    assert.strictEqual(s2.preview.newMembers, 0, 'Scenario A2: newMembers should be 0');

    // =========================================================================
    // SCENARIO B: Soft-delete all 243 members -> Deleted Member, not Existing Match
    // =========================================================================
    await ClientProfile.updateMany(
      { tenantId: tenantA._id },
      { $set: { isDeleted: true, deletedAt: new Date(), status: 'INACTIVE' } }
    );

    const s3 = await createAndStageMemberSession(csv243);
    assert.strictEqual(s3.preview.deletedMembers, 243, 'Scenario B: all 243 soft-deleted members should be Deleted Members');
    assert.strictEqual(s3.preview.existingMembers, 0, 'Scenario B: existingMembers must be 0 when soft-deleted');
    assert.strictEqual(s3.preview.newMembers, 0, 'Scenario B: newMembers must be 0 when recoverable deleted records exist');

    const deletedFilterRes = await api(
      `/api/migration/sessions/${s3.sessionId}/staging?classification=ARCHIVED_MATCH&limit=25`,
      { token: tokenA }
    );
    assert.strictEqual(deletedFilterRes.status, 200);
    assert.strictEqual(deletedFilterRes.data.total, 243, 'Scenario B: ARCHIVED_MATCH filter should return 243');

    // =========================================================================
    // SCENARIO C: Permanently delete all 243 members -> all 243 New Member!
    // =========================================================================
    // Simulate historical financial + attendance records that must remain preserved
    const sampleClient = await ClientProfile.findOne({ tenantId: tenantA._id }).lean();
    await Payment.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientProfileId: sampleClient._id,
      transactionId: 'TXN-243-001',
      description: 'Annual Gold',
      amount: 12000,
      paymentMethod: 'CASH',
      paymentStatus: 'COMPLETED',
      paymentDate: new Date(),
    });
    await Attendance.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientProfileId: sampleClient._id,
      date: new Date(),
      checkInTime: new Date(),
      status: 'PRESENT',
    });

    // Permanently delete all 243 members & operational mappings (migration history remains!)
    await BiometricUserMapping.deleteMany({ tenantId: tenantA._id, subjectType: 'CLIENT' });
    await ClientProfile.deleteMany({ tenantId: tenantA._id });

    // Confirm migration history from s1 is still in DB!
    const priorProcessedCount = await MigrationStagingRecord.countDocuments({
      tenantId: tenantA._id,
      sessionId: s1.sessionId,
      executionStatus: 'PROCESSED',
    });
    assert.strictEqual(priorProcessedCount, 243, 'Scenario C: prior migration history must remain preserved');

    const s4 = await createAndStageMemberSession(csv243);
    assert.strictEqual(s4.preview.totalRecords, 243, 'Scenario C: totalRecords === 243');
    assert.strictEqual(s4.preview.newMembers, 243, 'Scenario C: all 243 must be New Members after permanent deletion');
    assert.strictEqual(s4.preview.existingMembers, 0, 'Scenario C: existingMembers must be 0');
    assert.strictEqual(s4.preview.deletedMembers, 0, 'Scenario C: deletedMembers must be 0');
    assert.strictEqual(s4.preview.idConflicts, 0, 'Scenario C: idConflicts must be 0');
    assert.strictEqual(s4.preview.biometricConflicts, 0, 'Scenario C: biometricConflicts must be 0');

    // Re-import all 243 records!
    const app4 = await api(`/api/migration/sessions/${s4.sessionId}/approve`, { method: 'POST', token: tokenA });
    assert.strictEqual(app4.status, 200);
    await migrationExecutionService.executeMigrationSession({
      sessionId: s4.sessionId,
      tenantId: tenantA._id,
      actorUserId: adminA._id,
      batchSize: 100,
    });
    const reimportedCount = await ClientProfile.countDocuments({ tenantId: tenantA._id, isDeleted: { $ne: true } });
    assert.strictEqual(reimportedCount, 243, 'Scenario C: all 243 members should be cleanly re-imported');

    // =========================================================================
    // SCENARIO D: Biometric device conflicts (pending DELETE_USER, unmapped device user, employee PIN)
    // =========================================================================
    await BiometricUserMapping.deleteMany({ tenantId: tenantA._id });
    await ClientProfile.deleteMany({ tenantId: tenantA._id });

    // 1. Pending DELETE_USER on PIN 1649
    await BiometricDeviceCommand.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      deviceId: deviceA._id,
      commandId: 'CMD-DEL-1649',
      commandPayload: 'C:1:DATA DELETE USERINFO PIN=1649',
      commandType: 'DATA_DELETE_USERINFO',
      accessControlAction: 'DELETE_USER',
      targetPin: '1649',
      status: 'PENDING',
    });
    // 2. Unmapped device user on PIN 00101 (no GymOS profile)
    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      deviceId: deviceA._id,
      biometricUserId: '00101',
      subjectType: 'CLIENT',
      clientProfileId: null,
      status: 'ACTIVE',
    });
    // 3. Employee with PIN 97
    await Employee.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      employeeId: 'EMP001',
      fullName: 'Coach 97',
      phone: '9876543297',
      department: 'Training',
      designation: 'Coach',
      joiningDate: new Date('2025-01-01'),
      biometricUserId: '97',
      assignedDeviceId: deviceA._id,
      assignedDeviceIds: [deviceA._id],
      status: 'ACTIVE',
    });

    const miniCsv = [
      'Original Member ID,Full Name,Phone Number,Biometric PIN,Plan Name,Start Date,Expiry Date',
      '1649,Pending Del User,9910000002,1649,Annual Gold,2026-01-01,2027-01-01',
      '00101,Existing Device User,9910000001,00101,Annual Gold,2026-01-01,2027-01-01',
      '97,Staff Pin Conflict,9910000004,97,Annual Gold,2026-01-01,2027-01-01',
      '1862,Clean Member,9910000003,1862,Annual Gold,2026-01-01,2027-01-01',
    ].join('\n');

    const s5 = await createAndStageMemberSession(miniCsv);
    assert.strictEqual(s5.preview.biometricConflicts, 2, 'Scenario D: 1649 (pending DELETE_USER) + 97 (employee PIN) = 2 biometric conflicts');
    assert.strictEqual(s5.preview.existingDeviceUsers, 1, 'Scenario D: 00101 should be 1 Existing Device User (UNMATCHED_BIOMETRIC)');
    assert.strictEqual(s5.preview.newMembers, 2, 'Scenario D: 1862 (NEW_MEMBER) + 00101 (UNMATCHED_BIOMETRIC) = 2 newMembers');

    // =========================================================================
    // SCENARIO E: Staff migration after permanent deletion + Stale Reference Diagnostic/Repair
    // =========================================================================
    const empCsv = [
      'Full Name,External Employee ID,Phone Number,Department,Designation,Joining Date,Biometric Machine PIN',
      'Staff One,EXT-E01,9988776601,Training,Trainer,2026-01-10,501',
    ].join('\n');

    const createAndStageStaff = async () => {
      const cr = await api('/api/migration/sessions', {
        method: 'POST',
        token: tokenA,
        body: { name: 'Staff Reimport', migrationType: 'STAFF', branchId: branchA._id },
      });
      assert.strictEqual(cr.status, 201);
      const sid = cr.data.session._id;
      const up = await uploadCsvToSession(sid, tokenA, empCsv, 'staff.csv', 'EMPLOYEES');
      assert.strictEqual(up.status, 200);
      const staffSourceId = up.data.sourceId;
      const cfg = await api(`/api/migration/sessions/${sid}/config`, {
        method: 'PUT',
        token: tokenA,
        body: {
          config: {
            destinationBranchId: branchA._id,
            destinationDeviceId: deviceA._id,
            selectedDeviceIds: [deviceA._id],
            staffBiometricMode: 'IMPORT_ONLY',
          },
          columnMappings: {
            [staffSourceId]: {
              'Full Name': 'fullName',
              'External Employee ID': 'externalEmployeeId',
              'Phone Number': 'phone',
              Department: 'department',
              Designation: 'designation',
              'Joining Date': 'joiningDate',
              'Biometric Machine PIN': 'biometricPin',
            },
          },
        },
      });
      assert.strictEqual(cfg.status, 200);
      const rs = await api(`/api/migration/sessions/${sid}/restage`, { method: 'POST', token: tokenA });
      assert.strictEqual(rs.status, 200);
      const pv = await api(`/api/migration/sessions/${sid}/preview`, { method: 'POST', token: tokenA });
      assert.strictEqual(pv.status, 200);
      return {
        sid,
        preview: pv.data.summary || pv.data.previewSummary || pv.data.session?.previewSummary,
      };
    };

    const st1 = await createAndStageStaff();
    assert.strictEqual(st1.preview.newMembers, 1);
    await api(`/api/migration/sessions/${st1.sid}/approve`, { method: 'POST', token: tokenA });
    await migrationExecutionService.executeMigrationSession({
      sessionId: st1.sid,
      tenantId: tenantA._id,
      actorUserId: adminA._id,
      batchSize: 50,
    });

    // Permanently delete Staff One
    await Employee.deleteMany({ tenantId: tenantA._id, phone: '9988776601' });

    const st2 = await createAndStageStaff();
    assert.strictEqual(st2.preview.newMembers, 1, 'Scenario E: permanently deleted employee must classify as New');
    assert.strictEqual(st2.preview.existingMembers, 0, 'Scenario E: permanently deleted employee must not be Existing Match');

    // Stale reference diagnostic & repair
    const ghostId = new (require('mongoose').Types.ObjectId)();
    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      deviceId: deviceA._id,
      biometricUserId: '8888',
      subjectType: 'CLIENT',
      clientProfileId: ghostId,
      status: 'ACTIVE',
    });
    await Membership.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      clientProfileId: ghostId,
      planName: 'Annual Gold',
      startDate: new Date(),
      expiryDate: new Date(Date.now() + 86400000 * 30),
      status: 'ACTIVE',
    });

    const diagRes = await api('/api/migration/stale-references/diagnose', { token: tokenA });
    assert.strictEqual(diagRes.status, 200);
    assert.ok(diagRes.data.detected.orphanedBiometricMappings >= 1, 'Diagnose should detect orphaned mapping');
    assert.ok(diagRes.data.detected.orphanedActiveMemberships >= 1, 'Diagnose should detect orphaned active membership');

    const repairRes = await api('/api/migration/stale-references/repair', { method: 'POST', token: tokenA });
    assert.strictEqual(repairRes.status, 200);
    assert.ok(repairRes.data.repaired.removedBiometricMappings >= 1, 'Repair should remove orphaned mapping');
    assert.ok(repairRes.data.repaired.cancelledOrphanedMemberships >= 1, 'Repair should cancel orphaned membership');
    assert.strictEqual(repairRes.data.repaired.cacheInvalidated, true);

    // Verify historical Payment & Attendance preserved
    const preservedPayments = await Payment.countDocuments({ tenantId: tenantA._id });
    const preservedAttendance = await Attendance.countDocuments({ tenantId: tenantA._id });
    assert.strictEqual(preservedPayments, 1, 'Historical Payment must be preserved');
    assert.strictEqual(preservedAttendance, 1, 'Historical Attendance must be preserved');

    console.log('✅ All Scenarios A, B, C, D, E passed (243-member reimport + stale match + repair + isolation)!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('❌ migrationStaleMatch243.test.js failed:', err);
  process.exit(1);
});
