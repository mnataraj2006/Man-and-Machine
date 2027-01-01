const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'member_stats_bulk_del' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const MembershipPlan = require('../models/MembershipPlan');
  const ClientProfile = require('../models/ClientProfile');
  const Membership = require('../models/Membership');
  const Payment = require('../models/Payment');
  const Attendance = require('../models/Attendance');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');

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
    const saasPlan = await SaasPlan.create({
      name: 'Enterprise Bulk Test',
      code: 'ENT_BULK_TEST',
      pricing: { monthly: 4999, quarterly: 13999, annual: 49999 },
      enabledFeatures: ['MEMBER_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'BIOMETRIC_INTEGRATION', 'REPORTS'],
      limits: { maxMembers: 1000, maxBranches: 10, maxDevices: 20, maxEmployees: 200 },
    });

    const tenantA = await Tenant.create({ name: 'Alpha Fitness', slug: 'alpha-fit', code: 'ALPHAF', saasPlanId: saasPlan._id, status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Beta Fitness', slug: 'beta-fit', code: 'BETAF', saasPlanId: saasPlan._id, status: 'ACTIVE' });

    await Promise.all([
      SaasSubscription.create({ subscriptionNumber: 'SUB-A-1', tenantId: tenantA._id, planId: saasPlan._id, status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000 * 30) }),
      SaasSubscription.create({ subscriptionNumber: 'SUB-B-1', tenantId: tenantB._id, planId: saasPlan._id, status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000 * 30) }),
    ]);

    const branchA1 = await Branch.create({ tenantId: tenantA._id, name: 'Alpha Main', city: 'Chennai', code: 'A1', isActive: true });
    const branchA2 = await Branch.create({ tenantId: tenantA._id, name: 'Alpha West', city: 'Vellore', code: 'A2', isActive: true });
    const branchB1 = await Branch.create({ tenantId: tenantB._id, name: 'Beta Main', city: 'Madurai', code: 'B1', isActive: true });

    const adminA = await User.create({ tenantId: tenantA._id, name: 'Admin A', email: 'admin.a@bulk.in', phone: '9000000010', password: 'Password@123', role: 'ADMIN', status: 'ACTIVE' });
    const mgrA1 = await User.create({ tenantId: tenantA._id, branchId: branchA1._id, name: 'Mgr A1', email: 'mgr.a1@bulk.in', phone: '9000000011', password: 'Password@123', role: 'ADMIN', status: 'ACTIVE' });
    const adminB = await User.create({ tenantId: tenantB._id, name: 'Admin B', email: 'admin.b@bulk.in', phone: '9000000012', password: 'Password@123', role: 'ADMIN', status: 'ACTIVE' });

    const tokenA = signToken(adminA);
    const tokenMgrA1 = signToken(mgrA1);
    const tokenB = signToken(adminB);

    const mPlan = await MembershipPlan.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Monthly Plan',
      durationDays: 30,
      price: 1500,
      isActive: true,
    });

    const now = new Date();
    const past = new Date(now.getTime() - 10 * 86400000);
    const soon = new Date(now.getTime() + 3 * 86400000);
    const future = new Date(now.getTime() + 20 * 86400000);

    // 1. Create active, expiring-soon, expired, and no-membership members
    const [pActive, pSoon, pExpired, pNone] = await ClientProfile.create([
      { tenantId: tenantA._id, branchId: branchA1._id, clientId: '1001', name: 'Active Member', phone: '9111111001', status: 'ACTIVE' },
      { tenantId: tenantA._id, branchId: branchA1._id, clientId: '1002', name: 'Expiring Member', phone: '9111111002', status: 'ACTIVE' },
      { tenantId: tenantA._id, branchId: branchA1._id, clientId: '1003', name: 'Expired Member', phone: '9111111003', status: 'ACTIVE' },
      { tenantId: tenantA._id, branchId: branchA1._id, clientId: '1004', name: 'No Plan Member', phone: '9111111004', status: 'ACTIVE' },
    ]);

    await Membership.create([
      { tenantId: tenantA._id, branchId: branchA1._id, clientProfileId: pActive._id, planId: mPlan._id, planName: 'Monthly Plan', startDate: past, expiryDate: future, status: 'ACTIVE', amount: 1500, paidAmount: 1500 },
      { tenantId: tenantA._id, branchId: branchA1._id, clientProfileId: pSoon._id, planId: mPlan._id, planName: 'Monthly Plan', startDate: past, expiryDate: soon, status: 'ACTIVE', amount: 1500, paidAmount: 1500 },
      { tenantId: tenantA._id, branchId: branchA1._id, clientProfileId: pExpired._id, planId: mPlan._id, planName: 'Monthly Plan', startDate: new Date(past.getTime() - 30 * 86400000), expiryDate: past, status: 'EXPIRED', amount: 1500, paidAmount: 1500 },
    ]);

    // Historical Payment & Attendance for pExpired (must be preserved after permanent deletion!)
    await Payment.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientProfileId: pExpired._id,
      transactionId: 'TXN-TEST-1003',
      description: 'Monthly Plan Payment',
      amount: 1500,
      status: 'PAID',
      paymentMethod: 'CASH',
      date: past,
    });
    await Attendance.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      clientProfileId: pExpired._id,
      date: past,
      checkInTime: past,
      attendanceStatus: 'SUCCESS',
      method: 'MANUAL',
    });

    const stats1 = await api('/api/admin/clients', { token: tokenA });
    assert.strictEqual(stats1.status, 200, `stats1 failed: ${JSON.stringify(stats1.data)}`);
    assert.deepStrictEqual(stats1.data.summary, {
      totalMembers: 4,
      activeMembers: 2,
      expiringSoon: 1,
      expiredMembers: 1,
      noMembership: 1,
      deletedMembers: 0,
    });

    // 2. Soft-delete the expired member -> expiredMembers must drop from 1 to 0!
    const delExpired = await api(`/api/admin/clients/${pExpired._id}`, { method: 'DELETE', token: tokenA, body: { reason: 'Test soft delete' } });
    assert.strictEqual(delExpired.status, 200, `delExpired failed: ${JSON.stringify(delExpired.data)}`);

    const stats2 = await api('/api/admin/clients', { token: tokenA });
    assert.deepStrictEqual(stats2.data.summary, {
      totalMembers: 3,
      activeMembers: 2,
      expiringSoon: 1,
      expiredMembers: 0,
      noMembership: 1,
      deletedMembers: 1,
    });

    // 3. Restore expired member -> expiredMembers returns to 1!
    const restoreExpired = await api(`/api/admin/clients/${pExpired._id}/restore`, { method: 'POST', token: tokenA, body: { reason: 'Restore test' } });
    assert.strictEqual(restoreExpired.status, 200);

    const stats3 = await api('/api/admin/clients', { token: tokenA });
    assert.deepStrictEqual(stats3.data.summary, {
      totalMembers: 4,
      activeMembers: 2,
      expiringSoon: 1,
      expiredMembers: 1,
      noMembership: 1,
      deletedMembers: 0,
    });

    // 4. Create 239 more expired members (total 243 members) and soft-delete ALL 243!
    const bulkProfiles = [];
    for (let i = 0; i < 239; i += 1) {
      bulkProfiles.push({
        tenantId: tenantA._id,
        branchId: branchA1._id,
        clientId: String(2000 + i),
        name: `Simulated Member ${i}`,
        phone: `980000${String(i).padStart(4, '0')}`,
        status: 'ACTIVE',
      });
    }
    const insertedBulk = await ClientProfile.insertMany(bulkProfiles);
    await Membership.insertMany(
      insertedBulk.map((p) => ({
        tenantId: tenantA._id,
        branchId: branchA1._id,
        clientProfileId: p._id,
        planId: mPlan._id,
        planName: 'Monthly Plan',
        startDate: new Date(past.getTime() - 40 * 86400000),
        expiryDate: past,
        status: 'EXPIRED',
        amount: 1500,
        paidAmount: 1500,
      }))
    );

    const waitForBulkJob = async (jobId, token) => {
      for (let i = 0; i < 180; i++) {
        const res = await api(`/api/admin/clients/bulk-delete-jobs/${jobId}`, { token });
        if (res.status === 200 && res.data?.job && !['QUEUED', 'RUNNING'].includes(res.data.job.status)) {
          return res.data.job;
        }
        await new Promise((r) => setTimeout(r, 200));
      }
      throw new Error(`Timed out waiting for bulk deletion job ${jobId}`);
    };

    const softDeleteAll = await api('/api/admin/clients/bulk-delete', {
      method: 'POST',
      token: tokenA,
      body: { selectAllMatching: true, filters: {}, reason: 'Clear all test members' },
    });
    assert.strictEqual(softDeleteAll.status, 202);
    assert.ok(softDeleteAll.data.jobId);
    const softDeleteJob = await waitForBulkJob(softDeleteAll.data.jobId, tokenA);
    assert.strictEqual(softDeleteJob.status, 'COMPLETED');
    assert.strictEqual(softDeleteJob.succeeded, 243);

    // Verify Members page stats are ALL ZERO while deletedMembers === 243!
    const statsAllDeleted = await api('/api/admin/clients', { token: tokenA });
    assert.deepStrictEqual(statsAllDeleted.data.summary, {
      totalMembers: 0,
      activeMembers: 0,
      expiringSoon: 0,
      expiredMembers: 0,
      noMembership: 0,
      deletedMembers: 243,
    });

    // Verify Dashboard Overview also shows 0 activeMembers and 0 expiredMemberships!
    const dashAllDeleted = await api('/api/admin/dashboard', { token: tokenA });
    assert.strictEqual(dashAllDeleted.status, 200);
    assert.strictEqual(dashAllDeleted.data.kpis.totalClients, 0);
    assert.strictEqual(dashAllDeleted.data.kpis.activeMembers, 0);
    assert.strictEqual(dashAllDeleted.data.kpis.expiredMemberships, 0);

    // Verify Memberships page shows 0 operational memberships when all members are deleted
    const memPageAllDeleted = await api('/api/admin/memberships', { token: tokenA });
    assert.strictEqual(memPageAllDeleted.status, 200);
    assert.strictEqual(memPageAllDeleted.data.summary.totalMemberships, 0);
    assert.strictEqual(memPageAllDeleted.data.summary.expiredMemberships, 0);

    // 5. Verify active members CANNOT be permanently deleted via bulk-permanent-delete
    const activeB = await ClientProfile.create({ tenantId: tenantB._id, branchId: branchB1._id, clientId: '1001', name: 'Beta Active', phone: '9222222001', status: 'ACTIVE' });
    const activePermTry = await api('/api/admin/clients/bulk-permanent-delete', {
      method: 'POST',
      token: tokenB,
      body: { memberIds: [activeB._id], confirmationText: 'DELETE 1 MEMBERS', expectedCount: 1 },
    });
    assert.strictEqual(activePermTry.status, 400);

    // 6. Verify cross-tenant bulk permanent deletion is rejected
    const crossTenantTry = await api('/api/admin/clients/bulk-permanent-delete', {
      method: 'POST',
      token: tokenB,
      body: { memberIds: [pExpired._id], confirmationText: 'DELETE 1 MEMBERS', expectedCount: 1 },
    });
    assert.strictEqual(crossTenantTry.status, 200); // resolves 0 profiles in Tenant B's scope!
    assert.strictEqual(crossTenantTry.data.job.succeeded, 0);

    // 7. Verify branch-scoped admin cannot delete another branch's deleted member
    const branch2Deleted = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA2._id,
      clientId: '9999',
      name: 'Branch 2 Deleted',
      phone: '9333333001',
      isDeleted: true,
      deletedAt: new Date(),
    });
    const crossBranchTry = await api('/api/admin/clients/bulk-permanent-delete', {
      method: 'POST',
      token: tokenMgrA1,
      body: { memberIds: [branch2Deleted._id], confirmationText: 'DELETE 1 MEMBERS', expectedCount: 1 },
    });
    assert.strictEqual(crossBranchTry.status, 403);
    await ClientProfile.deleteOne({ _id: branch2Deleted._id });

    // 8. Verify pending biometric cleanup blocks permanent deletion for that member, while others proceed
    const devA = await BiometricDevice.create({
      deviceId: 501,
      tenantId: tenantA._id,
      branchId: branchA1._id,
      deviceName: 'Gate A1',
      serialNumber: 'SN-BULK-501',
      status: 'OFFLINE',
      isActive: true,
    });
    const pendingCmd = await BiometricDeviceCommand.create({
      tenantId: tenantA._id,
      deviceId: devA._id,
      branchId: branchA1._id,
      commandId: 'DEL-1001-PENDING',
      commandType: 'DATA_DELETE_USERINFO',
      commandPayload: 'DATA DELETE USERINFO PIN=1001',
      targetPin: '1001',
      accessControlAction: 'DELETE_USER',
      status: 'PENDING',
    });

    // Wrong confirmation phrase must be rejected
    const wrongPhrase = await api('/api/admin/clients/bulk-permanent-delete', {
      method: 'POST',
      token: tokenA,
      body: { selectAllMatching: true, filters: {}, confirmationText: 'DELETE ALL', expectedCount: 243 },
    });
    assert.strictEqual(wrongPhrase.status, 400);

    // Execute bulk permanent delete for all 243: 242 deleted, 1 skipped due to pending biometric cleanup!
    const bulkPerm1 = await api('/api/admin/clients/bulk-permanent-delete', {
      method: 'POST',
      token: tokenA,
      body: { selectAllMatching: true, filters: {}, confirmationText: 'DELETE 243 MEMBERS', expectedCount: 243 },
    });
    assert.strictEqual(bulkPerm1.status, 202);
    const bulkPermJob1 = await waitForBulkJob(bulkPerm1.data.jobId, tokenA);
    assert.strictEqual(bulkPermJob1.status, 'COMPLETED');
    assert.strictEqual(bulkPermJob1.succeeded, 242);
    assert.strictEqual(bulkPermJob1.pendingBiometricCount, 1);

    // Acknowledge pending biometric command, then delete the last 1!
    await BiometricDeviceCommand.updateOne({ _id: pendingCmd._id }, { $set: { status: 'ACKNOWLEDGED', completedAt: new Date() } });
    const bulkPerm2 = await api('/api/admin/clients/bulk-permanent-delete', {
      method: 'POST',
      token: tokenA,
      body: { selectAllMatching: true, filters: {}, confirmationText: 'DELETE 1 MEMBERS', expectedCount: 1 },
    });
    assert.strictEqual(bulkPerm2.status, 202);
    const bulkPermJob2 = await waitForBulkJob(bulkPerm2.data.jobId, tokenA);
    assert.strictEqual(bulkPermJob2.status, 'COMPLETED');
    assert.strictEqual(bulkPermJob2.succeeded, 1);

    // Final verification: Members = 0, Deleted Members = 0, Expired = 0, Historical Payment & Attendance preserved!
    const finalStats = await api('/api/admin/clients', { token: tokenA });
    assert.deepStrictEqual(finalStats.data.summary, {
      totalMembers: 0,
      activeMembers: 0,
      expiringSoon: 0,
      expiredMembers: 0,
      noMembership: 0,
      deletedMembers: 0,
    });
    const finalDeletedList = await api('/api/admin/clients/deleted', { token: tokenA });
    assert.strictEqual(finalDeletedList.data.total, 0);

    const retainedPayments = await Payment.countDocuments({ tenantId: tenantA._id });
    const retainedAttendance = await Attendance.countDocuments({ tenantId: tenantA._id });
    assert.strictEqual(retainedPayments, 1, 'Historical payment must be preserved');
    assert.strictEqual(retainedAttendance, 1, 'Historical attendance must be preserved');

    console.log('ALL_MEMBER_STATS_AND_BULK_DELETION_TESTS_PASSED');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
