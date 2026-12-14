const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { createTestEnvironment } = require('./testEnvironment');

function requestJson(baseUrl, method, path, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const payload = body !== null ? JSON.stringify(body) : null;
    const req = http.request(
      url,
      {
        method,
        headers: {
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed = raw;
          try {
            parsed = JSON.parse(raw);
          } catch {
            // raw text
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function run() {
  const env = await createTestEnvironment('member_deletion');
  let server;
  try {
    const Tenant = require('../models/Tenant');
    const Branch = require('../models/Branch');
    const User = require('../models/User');
    const ClientProfile = require('../models/ClientProfile');
    const MembershipPlan = require('../models/MembershipPlan');
    const Membership = require('../models/Membership');
    const Invoice = require('../models/Invoice');
    const Payment = require('../models/Payment');
    const Attendance = require('../models/Attendance');
    const BiometricDevice = require('../models/BiometricDevice');
    const BiometricEnrollment = require('../models/BiometricEnrollment');
    const BiometricUserMapping = require('../models/BiometricUserMapping');
    const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
    const PlatformAuditLog = require('../models/PlatformAuditLog');
    const authService = require('../services/authService');
    const app = require('../server');

    server = await new Promise((resolve) => {
      const s = http.createServer(app);
      s.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    process.env.AUTO_SEED_DEFAULT_SAAS_PLANS = 'true';
    const SaasPlan = require('../models/SaasPlan');
    const SaasSubscription = require('../models/SaasSubscription');
    const saasSubscriptionService = require('../services/saasSubscriptionService');
    await saasSubscriptionService.ensureDefaultPlans();
    let proPlan = await SaasPlan.findOne({ status: 'PUBLISHED' }).sort({ sortOrder: -1 }).lean();
    if (!proPlan) {
      proPlan = await SaasPlan.create({
        code: 'PRO_TEST',
        name: 'Pro Test',
        monthlyPrice: 1000,
        annualPrice: 10000,
        status: 'PUBLISHED',
        enabledFeatures: ['CLIENT_LOGIN', 'BIOMETRIC_DEVICE', 'MEMBERSHIP_MANAGEMENT'],
      });
    }

    // Seed Tenant A + Branches A1, A2
    const tenantA = await Tenant.create({
      name: 'Gym Alpha',
      slug: 'gym-alpha-del',
      contactEmail: 'alpha@test.local',
      contactPhone: '9000000001',
      city: 'Chennai',
      status: 'ACTIVE',
    });
    if (proPlan) {
      await SaasSubscription.create({
        subscriptionNumber: `SUB-DEL-${Date.now()}`,
        tenantId: tenantA._id,
        planId: proPlan._id,
        billingInterval: 'ANNUAL',
        status: 'ACTIVE',
        startDate: new Date(),
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 365 * 86400000),
        nextBillingDate: new Date(Date.now() + 365 * 86400000),
      });
    }
    const branchA1 = await Branch.create({
      tenantId: tenantA._id,
      name: 'Alpha Main',
      city: 'Chennai',
      code: 'AM1',
      status: 'ACTIVE',
    });
    const branchA2 = await Branch.create({
      tenantId: tenantA._id,
      name: 'Alpha South',
      city: 'Madurai',
      code: 'AM2',
      status: 'ACTIVE',
    });

    // Seed Tenant B + Branch B1
    const tenantB = await Tenant.create({
      name: 'Gym Beta',
      slug: 'gym-beta-del',
      contactEmail: 'beta@test.local',
      contactPhone: '9000000002',
      city: 'Coimbatore',
      status: 'ACTIVE',
    });
    const branchB1 = await Branch.create({
      tenantId: tenantB._id,
      name: 'Beta Main',
      city: 'Coimbatore',
      code: 'BM1',
      status: 'ACTIVE',
    });

    const superAdmin = await User.create({
      name: 'Super Admin A',
      email: 'supera@test.local',
      phone: '9000000010',
      password: 'Password@123',
      role: 'ADMIN',
      tenantId: tenantA._id,
      status: 'ACTIVE',
    });
    const branchAdminA1 = await User.create({
      name: 'Branch Admin A1',
      email: 'admina1@test.local',
      phone: '9000000011',
      password: 'Password@123',
      role: 'ADMIN',
      tenantId: tenantA._id,
      branchId: branchA1._id,
      status: 'ACTIVE',
    });
    const trainerA1 = await User.create({
      name: 'Trainer A1',
      email: 'trainera1@test.local',
      phone: '9000000012',
      password: 'Password@123',
      role: 'TRAINER',
      tenantId: tenantA._id,
      branchId: branchA1._id,
      status: 'ACTIVE',
    });

    const signToken = (u) =>
      jwt.sign(
        { id: String(u._id), role: u.role, tenantId: String(u.tenantId), tokenVersion: u.tokenVersion || 0 },
        process.env.JWT_SECRET || 'test-jwt-secret-key',
        { expiresIn: '1h' }
      );
    const superToken = signToken(superAdmin);
    const branchAdminToken = signToken(branchAdminA1);
    const trainerToken = signToken(trainerA1);

    const authHeaders = (tok) => ({ Authorization: `Bearer ${tok}` });

    // Seed biometric devices (one online, one offline)
    const onlineDevice = await BiometricDevice.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      deviceId: 101,
      deviceName: 'Front Gate Online',
      serialNumber: 'SN-ONLINE-001',
      manufacturer: 'eSSL',
      model: 'X2008',
      devicePurpose: 'CHECK_IN',
      supportsRemoteEnrollment: true,
      lastSeenAt: new Date(),
      isActive: true,
    });
    const offlineDevice = await BiometricDevice.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      deviceId: 102,
      deviceName: 'Exit Gate Offline',
      serialNumber: 'SN-OFFLINE-002',
      manufacturer: 'eSSL',
      model: 'X2008',
      devicePurpose: 'CHECK_OUT',
      supportsRemoteEnrollment: true,
      lastSeenAt: new Date(Date.now() - 20 * 60 * 1000),
      isActive: true,
    });

    const plan = await MembershipPlan.create({
      tenantId: tenantA._id,
      name: 'Gold Monthly',
      durationDays: 30,
      price: 2000,
      status: 'PUBLISHED',
      branchIds: [branchA1._id, branchA2._id],
    });

    // Helper to create member via API
    async function createMember(name, phone, branchId, withLogin = false) {
      const res = await requestJson(
        baseUrl,
        'POST',
        '/api/admin/clients',
        {
          name,
          phone,
          ...(withLogin ? { email: `${phone}@test.local` } : {}),
          branchId: String(branchId),
          createLoginAccess: withLogin,
        },
        authHeaders(superToken)
      );
      assert.strictEqual(res.status, 201, `Create member ${name} failed: ${JSON.stringify(res.body)}`);
      return res.body.client;
    }

    const m1 = await createMember('Member One', '9800000001', branchA1._id, true);
    const m2 = await createMember('Member Two Bio', '9800000002', branchA1._id, false);
    const m3 = await createMember('Member Three Bulk', '9800000003', branchA1._id, false);
    const m4 = await createMember('Member Four South', '9800000004', branchA2._id, false);
    const m5 = await createMember('Member Five Clean', '9800000005', branchA1._id, false);

    // Tenant B member
    const mTenantB = await ClientProfile.create({
      tenantId: tenantB._id,
      branchId: branchB1._id,
      name: 'Tenant B Member',
      phone: '9800000099',
    });

    // Attach active membership + invoice + payment + attendance to m2
    const mem2 = await Membership.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientProfileId: m2.profileId || m2.id,
      planId: plan._id,
      planName: plan.name,
      durationDays: 30,
      startDate: new Date(),
      expiryDate: new Date(Date.now() + 30 * 86400000),
      amount: 2000,
      finalAmount: 2000,
      paidAmount: 500,
      outstandingAmount: 1500,
      paymentStatus: 'PARTIAL',
      status: 'ACTIVE',
    });
    await Invoice.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientProfileId: m2.profileId || m2.id,
      membershipId: mem2._id,
      invoiceNumber: 'INV-DEL-001',
      category: 'MEMBERSHIP_PURCHASE',
      description: 'Gold Monthly',
      subtotal: 2000,
      totalAmount: 2000,
      paidAmount: 500,
      balanceAmount: 1500,
      status: 'PARTIALLY_PAID',
    });
    await Payment.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientProfileId: m2.profileId || m2.id,
      membershipId: mem2._id,
      amount: 500,
      description: 'Gold Monthly partial payment',
      paymentMethod: 'CASH',
      status: 'PAID',
      transactionId: 'TXN-DEL-001',
    });
    await Attendance.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientProfileId: m2.profileId || m2.id,
      date: new Date(),
      checkInTime: new Date(),
      status: 'PRESENT',
      source: 'ADMIN_MANUAL',
    });

    // Attach biometric enrollment + mappings to m2 on both online & offline devices
    await BiometricEnrollment.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientProfileId: m2.profileId || m2.id,
      assignedDeviceId: onlineDevice._id,
      biometricUserId: m2.clientId,
      status: 'ENROLLED',
      accessControlStatus: 'ALLOWED',
      faceEnrollmentStatus: 'ENROLLED',
    });
    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      userId: m2.profileId || m2.id,
      deviceId: onlineDevice._id,
      biometricUserId: m2.clientId,
      status: 'ACTIVE',
    });
    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      userId: m2.profileId || m2.id,
      deviceId: offlineDevice._id,
      biometricUserId: m2.clientId,
      status: 'ACTIVE',
    });

    // Also attach biometric mapping to m3 so we verify m3 is untouched when m2 is deleted
    await BiometricUserMapping.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      userId: m3.profileId || m3.id,
      deviceId: onlineDevice._id,
      biometricUserId: m3.clientId,
      status: 'ACTIVE',
    });

    // 1. Unauthorized deletion blocked (Trainer -> 403, Branch Admin deleting branchA2 -> 403, Tenant B -> 404)
    const unauthRes = await requestJson(
      baseUrl,
      'DELETE',
      `/api/admin/clients/${m1.id}`,
      { reason: 'Unauthorized' },
      authHeaders(trainerToken)
    );
    assert.strictEqual(unauthRes.status, 403, 'Trainer should not delete members');

    const crossBranchRes = await requestJson(
      baseUrl,
      'DELETE',
      `/api/admin/clients/${m4.id}`,
      { reason: 'Cross branch' },
      authHeaders(branchAdminToken)
    );
    assert.strictEqual(crossBranchRes.status, 403, 'Branch admin cannot delete member from another branch');

    const crossTenantRes = await requestJson(
      baseUrl,
      'DELETE',
      `/api/admin/clients/${mTenantB._id}`,
      { reason: 'Cross tenant' },
      authHeaders(superToken)
    );
    assert.strictEqual(crossTenantRes.status, 404, 'Cross-tenant deletion must return 404');

    // 2. Delete m1 (no biometric, has login) -> soft deleted & login blocked
    const del1 = await requestJson(
      baseUrl,
      'DELETE',
      `/api/admin/clients/${m1.id}`,
      { reason: 'Member left' },
      authHeaders(superToken)
    );
    assert.strictEqual(del1.status, 200);
    assert.strictEqual(del1.body.deletedCount, 1);

    // Duplicate deletion request is idempotent
    const del1Dup = await requestJson(
      baseUrl,
      'DELETE',
      `/api/admin/clients/${m1.id}`,
      { reason: 'Duplicate' },
      authHeaders(superToken)
    );
    assert.strictEqual(del1Dup.status, 200);
    assert.strictEqual(del1Dup.body.deletedCount, 0);
    assert.strictEqual(del1Dup.body.skippedCount, 1);

    // Login blocked for deleted m1
    const m1User = await User.findOne({ email: '9800000001@test.local' });
    assert.ok(m1User);
    assert.strictEqual(m1User.isDeleted, true);
    m1User.password = 'Password@123';
    await m1User.save();
    await assert.rejects(
      () => authService.loginUser({ email: m1User.email, password: 'Password@123' }),
      /deleted/i
    );

    // 3. Preview & Delete m2 (active membership + outstanding balance + online & offline biometric devices)
    const preview2 = await requestJson(
      baseUrl,
      'POST',
      '/api/admin/clients/delete-preview',
      { memberIds: [m2.profileId || m2.id] },
      authHeaders(superToken)
    );
    assert.strictEqual(preview2.status, 200);
    assert.strictEqual(preview2.body.totalOutstandingBalance, 1500);
    assert.strictEqual(preview2.body.associatedDevices.length, 2);

    const del2 = await requestJson(
      baseUrl,
      'DELETE',
      `/api/admin/clients/${m2.profileId || m2.id}`,
      { reason: 'Biometric & financial test' },
      authHeaders(superToken)
    );
    assert.strictEqual(del2.status, 200);
    assert.strictEqual(del2.body.deletedCount, 1);

    // Verify membership cancelled, financial & attendance records preserved
    const mem2After = await Membership.findById(mem2._id);
    assert.strictEqual(mem2After.status, 'CANCELLED');
    assert.strictEqual(await Invoice.countDocuments({ clientProfileId: m2.profileId || m2.id }), 1);
    assert.strictEqual(await Payment.countDocuments({ clientProfileId: m2.profileId || m2.id }), 1);
    assert.strictEqual(await Attendance.countDocuments({ clientProfileId: m2.profileId || m2.id }), 1);

    // Verify m3's biometric mapping was NOT touched
    const m3Map = await BiometricUserMapping.findOne({ biometricUserId: m3.clientId });
    assert.strictEqual(m3Map.status, 'ACTIVE');

    // Verify DELETE_USER commands queued for both online & offline devices
    const delCmds = await BiometricDeviceCommand.find({
      targetPin: m2.clientId,
      accessControlAction: 'DELETE_USER',
    }).lean();
    assert.strictEqual(delCmds.length, 2);

    // Simulate ADMS getrequest + devicecmd on onlineDevice (Return=0) and offlineDevice (Return=-1 then retry)
    const biometricDeviceService = require('../services/biometricDeviceService');
    const onlinePull = await biometricDeviceService.dispatchPendingCommandsForDevice('SN-ONLINE-001');
    assert.ok(onlinePull.commandLines.some((l) => l.includes(`DATA DELETE USERINFO PIN=${m2.clientId}`)));

    const onlineCmd = delCmds.find((c) => String(c.deviceId) === String(onlineDevice._id));
    await biometricDeviceService.handleAdmsDeviceCmdResponse('SN-ONLINE-001', `ID=${onlineCmd.commandId}&Return=0`);

    // Offline device reconnects and fails first
    const offlinePull = await biometricDeviceService.dispatchPendingCommandsForDevice('SN-OFFLINE-002');
    assert.ok(offlinePull.commandLines.some((l) => l.includes(`DATA DELETE USERINFO PIN=${m2.clientId}`)));
    const offlineCmd = delCmds.find((c) => String(c.deviceId) === String(offlineDevice._id));
    await biometricDeviceService.handleAdmsDeviceCmdResponse('SN-OFFLINE-002', `ID=${offlineCmd.commandId}&Return=-1`);

    // Verify deleted list shows FAILED status & retry works
    const deletedList = await requestJson(baseUrl, 'GET', '/api/admin/clients/deleted', null, authHeaders(superToken));
    assert.strictEqual(deletedList.status, 200);
    const m2Deleted = deletedList.body.members.find((x) => x.clientId === m2.clientId);
    assert.ok(m2Deleted);
    assert.strictEqual(m2Deleted.biometricRemovalStatus, 'FAILED');
    assert.strictEqual(m2Deleted.canRetryBiometricRemoval, true);

    const retryRes = await requestJson(
      baseUrl,
      'POST',
      `/api/admin/clients/${m2.profileId || m2.id}/biometric-cleanup/retry`,
      {},
      authHeaders(superToken)
    );
    assert.strictEqual(retryRes.status, 200);
    assert.strictEqual(retryRes.body.retriedCount, 1);

    // 4. Bulk delete matching filtered members in branchA1 (m3) without touching branchA2 (m4)
    const bulkMatchRes = await requestJson(
      baseUrl,
      'POST',
      '/api/admin/clients/bulk-delete',
      {
        selectAllMatching: true,
        filters: { branchId: String(branchA1._id), search: 'Member Three' },
        reason: 'Bulk filtered cleanup',
      },
      authHeaders(superToken)
    );
    assert.ok([200, 202].includes(bulkMatchRes.status), `Expected 200 or 202, got ${bulkMatchRes.status}`);
    if (bulkMatchRes.status === 202 && bulkMatchRes.body.jobId) {
      let jobStatus = null;
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const pollRes = await requestJson(
          baseUrl,
          'GET',
          `/api/admin/clients/bulk-delete-jobs/${bulkMatchRes.body.jobId}`,
          null,
          authHeaders(superToken)
        );
        jobStatus = pollRes.body?.job;
        if (jobStatus && ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED'].includes(jobStatus.status)) {
          break;
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.strictEqual(jobStatus?.status, 'COMPLETED');
      assert.strictEqual(jobStatus?.succeeded, 1);
    } else {
      assert.strictEqual(bulkMatchRes.body.deletedCount, 1);
    }
    const m4StillActive = await ClientProfile.findById(m4.profileId || m4.id);
    assert.strictEqual(m4StillActive.isDeleted, false);

    // 5. Verify deleted Member IDs are NOT reused when registering new member
    const mNext = await createMember('Member Next', '9800000006', branchA1._id, false);
    assert.ok(Number(mNext.clientId) > Number(m5.clientId), 'New Member ID must strictly advance beyond deleted IDs');

    // 6. Restore m2 -> preserves original clientId, flags biometricReenrollmentRequired
    const restoreRes = await requestJson(
      baseUrl,
      'POST',
      `/api/admin/clients/${m2.profileId || m2.id}/restore`,
      { reason: 'Member rejoined' },
      authHeaders(superToken)
    );
    assert.strictEqual(restoreRes.status, 200);
    assert.strictEqual(restoreRes.body.member.clientId, m2.clientId);
    assert.strictEqual(restoreRes.body.member.biometricReenrollmentRequired, true);
    const mem2AfterRestore = await Membership.findById(mem2._id);
    assert.strictEqual(mem2AfterRestore.status, 'CANCELLED', 'Cancelled membership must NOT be auto-restored');

    // 7. Permanent deletion: blocked for m2 (after re-deleting) due to financial/attendance records, allowed for clean m5
    await requestJson(
      baseUrl,
      'DELETE',
      `/api/admin/clients/${m2.profileId || m2.id}`,
      { reason: 'Re-delete for perm test' },
      authHeaders(superToken)
    );
    const permBlocked = await requestJson(
      baseUrl,
      'DELETE',
      `/api/admin/clients/${m2.profileId || m2.id}/permanent`,
      { confirmationText: 'PERMANENTLY DELETE' },
      authHeaders(superToken)
    );
    assert.strictEqual(permBlocked.status, 409);

    await requestJson(
      baseUrl,
      'DELETE',
      `/api/admin/clients/${m5.profileId || m5.id}`,
      { reason: 'Clean delete' },
      authHeaders(superToken)
    );
    const permAllowed = await requestJson(
      baseUrl,
      'DELETE',
      `/api/admin/clients/${m5.profileId || m5.id}/permanent`,
      { confirmationText: 'PERMANENTLY DELETE', reason: 'GDPR clean removal' },
      authHeaders(superToken)
    );
    assert.strictEqual(permAllowed.status, 200);
    assert.strictEqual(permAllowed.body.permanentlyDeleted, true);

    // 8. Verify Audit Logs recorded
    const auditCount = await PlatformAuditLog.countDocuments({
      tenantId: tenantA._id,
      action: { $in: ['MEMBER_DELETE', 'MEMBER_BULK_DELETE', 'MEMBER_RESTORE', 'MEMBER_PERMANENT_DELETE'] },
    });
    assert.ok(auditCount >= 5, `Expected >= 5 audit logs, got ${auditCount}`);

    console.log('ALL MEMBER DELETION & BIOMETRIC CLEANUP TESTS PASSED!');
  } finally {
    if (server) {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
    await env.cleanup();
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
