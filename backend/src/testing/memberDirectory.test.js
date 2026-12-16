const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'member_directory' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const ClientProfile = require('../models/ClientProfile');
  const MembershipPlan = require('../models/MembershipPlan');
  const Membership = require('../models/Membership');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');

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
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  try {
    const saasPlan = await SaasPlan.create({
      code: 'PRO_MEM_DIR',
      name: 'Pro Member Directory',
      slug: 'pro-mem-dir',
      pricing: { monthly: 2499, quarterly: 6999, annual: 24990 },
      enabledFeatures: [
        'GYM_ADMINISTRATION',
        'CLIENT_MANAGEMENT',
        'MEMBERSHIP_MANAGEMENT',
        'TRAINER_MANAGEMENT',
        'BIOMETRIC_INTEGRATION',
      ],
      limits: { maxBranches: 5, maxActiveClients: 500, maxBiometricDevices: 5 },
      isActive: true,
    });

    const tenantA = await Tenant.create({ name: 'Atlas Gym', slug: 'atlas-gym', status: 'ACTIVE' });
    const tenantB = await Tenant.create({ name: 'Beta Gym', slug: 'beta-gym', status: 'ACTIVE' });

    await SaasSubscription.create([
      {
        tenantId: tenantA._id,
        planId: saasPlan._id,
        subscriptionNumber: 'SUB-DIR-A',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
      },
      {
        tenantId: tenantB._id,
        planId: saasPlan._id,
        subscriptionNumber: 'SUB-DIR-B',
        status: 'ACTIVE',
        billingCycle: 'MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 86400000 * 30),
      },
    ]);

    const branchA1 = await Branch.create({ tenantId: tenantA._id, name: 'Atlas Main', city: 'Chennai', code: 'AT1', isActive: true });
    const branchA2 = await Branch.create({ tenantId: tenantA._id, name: 'Atlas South', city: 'Coimbatore', code: 'AT2', isActive: true });
    const branchB1 = await Branch.create({ tenantId: tenantB._id, name: 'Beta Main', city: 'Salem', code: 'BT1', isActive: true });

    const ownerA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Owner Atlas',
      email: 'owner@atlas.test',
      phone: '9300001001',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    const ownerB = await User.create({
      tenantId: tenantB._id,
      branchId: branchB1._id,
      name: 'Owner Beta',
      email: 'owner@beta.test',
      phone: '9300001002',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    const trainerA = await User.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Coach Vikram',
      email: 'vikram@atlas.test',
      phone: '9300001003',
      password: 'Password123!',
      role: 'TRAINER',
      status: 'ACTIVE',
    });

    const tokenA = signToken(ownerA);
    const tokenB = signToken(ownerB);

    const plan = await MembershipPlan.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Annual Transformation',
      durationDays: 365,
      price: 12000,
      isActive: true,
    });

    // Member 1: Active online member (expiring in 3 days -> EXPIRING_SOON), ENROLLED
    const user1 = await User.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      name: 'Karthik Raja',
      email: 'karthik@atlas.test',
      phone: '9300002001',
      password: 'Password123!',
      role: 'CLIENT',
      status: 'ACTIVE',
    });
    const prof1 = await ClientProfile.create({
      tenantId: tenantA._id,
      userId: user1._id,
      branchId: branchA1._id,
      clientId: '1001',
      name: 'Karthik Raja',
      email: 'karthik@atlas.test',
      phone: '9300002001',
      status: 'ACTIVE',
    });
    await Membership.create({
      tenantId: tenantA._id,
      userId: user1._id,
      clientProfileId: prof1._id,
      branchId: branchA1._id,
      planId: plan._id,
      planName: plan.name,
      pricePaid: 12000,
      startDate: new Date(Date.now() - 86400000 * 30),
      expiryDate: new Date(Date.now() + 86400000 * 3),
      status: 'ACTIVE',
    });

    // Member 2: Walk-in member with expired membership, DEVICE_USER_READY -> must show ENROLLMENT_REQUIRED (not ENROLLED!)
    const prof2 = await ClientProfile.create({
      tenantId: tenantA._id,
      userId: null,
      branchId: branchA1._id,
      clientId: '1002',
      name: 'Divya Menon',
      phone: '9300002002',
      status: 'ACTIVE',
    });
    await Membership.create({
      tenantId: tenantA._id,
      clientProfileId: prof2._id,
      branchId: branchA1._id,
      planId: plan._id,
      planName: plan.name,
      pricePaid: 12000,
      startDate: new Date(Date.now() - 86400000 * 400),
      expiryDate: new Date(Date.now() - 86400000 * 10),
      status: 'EXPIRED',
    });

    // Member 3: Branch A2 member with NO membership
    const prof3 = await ClientProfile.create({
      tenantId: tenantA._id,
      userId: null,
      branchId: branchA2._id,
      clientId: '1003',
      name: 'Suresh Babu',
      phone: '9300002003',
      status: 'ACTIVE',
    });

    const devA1 = await BiometricDevice.create({
      tenantId: tenantA._id,
      branchId: branchA1._id,
      deviceId: 1,
      deviceName: 'Main Gate',
      serialNumber: 'SN-DIR-01',
      isActive: true,
    });

    await BiometricEnrollment.create([
      {
        tenantId: tenantA._id,
        clientProfileId: prof1._id,
        userId: user1._id,
        branchId: branchA1._id,
        assignedDeviceId: devA1._id,
        biometricUserId: '1001',
        status: 'ENROLLED',
      },
      {
        tenantId: tenantA._id,
        clientProfileId: prof2._id,
        branchId: branchA1._id,
        assignedDeviceId: devA1._id,
        biometricUserId: '1002',
        status: 'DEVICE_USER_READY',
      },
    ]);

    // 1. Summary & Default Directory Query
    const listAll = await api('/api/admin/clients?page=1&limit=25', { token: tokenA });
    assert.strictEqual(listAll.status, 200);
    assert.strictEqual(listAll.data.total, 3);
    assert.strictEqual(listAll.data.summary.totalMembers, 3);
    assert.strictEqual(listAll.data.summary.activeMembers, 1);
    assert.strictEqual(listAll.data.summary.expiringSoon, 1);
    assert.strictEqual(listAll.data.summary.expiredMembers, 1);
    assert.strictEqual(listAll.data.summary.noMembership, 1);

    const kRow = listAll.data.clients.find((c) => c.clientId === '1001');
    const dRow = listAll.data.clients.find((c) => c.clientId === '1002');
    assert.strictEqual(kRow.biometricStatus, 'ENROLLED');
    assert.strictEqual(kRow.membership.status, 'EXPIRING_SOON');
    assert.strictEqual(dRow.biometricStatus, 'ENROLLMENT_REQUIRED', 'DEVICE_USER_READY must NOT be marked ENROLLED');

    // 2. Branch-scoped summary
    const branchRes = await api(`/api/admin/clients?branchId=${branchA1._id}`, { token: tokenA });
    assert.strictEqual(branchRes.data.summary.totalMembers, 2);
    assert.strictEqual(branchRes.data.summary.noMembership, 0);

    // 3. Search by Member ID, name, phone
    const searchId = await api('/api/admin/clients?search=1002', { token: tokenA });
    assert.strictEqual(searchId.data.clients.length, 1);
    assert.strictEqual(searchId.data.clients[0].name, 'Divya Menon');

    // 4. Filter by EXPIRING_SOON & biometricStatus=ENROLLMENT_REQUIRED
    const expSoonRes = await api('/api/admin/clients?membershipStatus=EXPIRING_SOON', { token: tokenA });
    assert.strictEqual(expSoonRes.data.clients.length, 1);
    assert.strictEqual(expSoonRes.data.clients[0].clientId, '1001');

    const bioReqRes = await api('/api/admin/clients?biometricStatus=ENROLLMENT_REQUIRED', { token: tokenA });
    assert.strictEqual(bioReqRes.data.clients.length, 1);
    assert.strictEqual(bioReqRes.data.clients[0].clientId, '1002');

    // 5. Bulk Assign Trainer
    const bulkTrRes = await api('/api/admin/clients/bulk-assign-trainer', {
      method: 'POST',
      token: tokenA,
      body: { memberIds: [user1._id, prof2._id], trainerId: trainerA._id },
    });
    assert.strictEqual(bulkTrRes.status, 200);
    assert.strictEqual(bulkTrRes.data.updatedCount, 2);

    // 6. Bulk Reminders
    const bulkRemRes = await api('/api/admin/clients/bulk-reminders', {
      method: 'POST',
      token: tokenA,
      body: { memberIds: [user1._id, prof2._id] },
    });
    assert.strictEqual(bulkRemRes.status, 200);
    assert.strictEqual(bulkRemRes.data.sent, 1);
    assert.strictEqual(bulkRemRes.data.skipped, 1);

    // 7. Bulk Biometric Sync (prof3 to devA1 skipped due to branch mismatch, prof1 succeeds/queued)
    const bulkBioRes = await api('/api/admin/clients/bulk-biometric-sync', {
      method: 'POST',
      token: tokenA,
      body: { memberIds: [user1._id, prof3._id], deviceIds: [devA1._id] },
    });
    assert.strictEqual(bulkBioRes.status, 200);
    assert.strictEqual(bulkBioRes.data.skipped, 1);

    // 8. Cross-tenant isolation on bulk operations
    const crossBulk = await api('/api/admin/clients/bulk-archive', {
      method: 'POST',
      token: tokenB,
      body: { memberIds: [user1._id] },
    });
    assert.strictEqual(crossBulk.status, 200);
    assert.strictEqual(crossBulk.data.archivedCount, 0, 'Tenant B must not archive Tenant A members');

    // 8b. Backend Sorting Verification (name, clientId natural sort, expiryDate, lastAttendanceAt, membershipStatus, biometricStatus, pagination)
    const Attendance = require('../models/Attendance');
    await Attendance.create([
      {
        tenantId: tenantA._id,
        branchId: branchA1._id,
        clientProfileId: prof2._id,
        subjectType: 'CLIENT',
        date: new Date('2026-01-10T00:00:00.000Z'),
        checkInTime: new Date('2026-01-10T09:00:00.000Z'),
      },
      {
        tenantId: tenantA._id,
        branchId: branchA1._id,
        clientProfileId: prof1._id,
        userId: user1._id,
        subjectType: 'CLIENT',
        date: new Date('2026-02-15T00:00:00.000Z'),
        checkInTime: new Date('2026-02-15T10:00:00.000Z'),
      },
    ]);

    const sortNameAsc = await api('/api/admin/clients?sortBy=name&sortOrder=asc&limit=25', { token: tokenA });
    assert.deepStrictEqual(
      sortNameAsc.data.clients.map((c) => c.name),
      ['Divya Menon', 'Karthik Raja', 'Suresh Babu']
    );

    const sortNameDesc = await api('/api/admin/clients?sortBy=name&sortOrder=desc&limit=25', { token: tokenA });
    assert.deepStrictEqual(
      sortNameDesc.data.clients.map((c) => c.name),
      ['Suresh Babu', 'Karthik Raja', 'Divya Menon']
    );

    // Pagination + sort across full dataset (page 1 & page 2 with limit=2)
    const sortNamePage1 = await api('/api/admin/clients?sortBy=name&sortOrder=asc&page=1&limit=2', { token: tokenA });
    const sortNamePage2 = await api('/api/admin/clients?sortBy=name&sortOrder=asc&page=2&limit=2', { token: tokenA });
    assert.deepStrictEqual(sortNamePage1.data.clients.map((c) => c.name), ['Divya Menon', 'Karthik Raja']);
    assert.deepStrictEqual(sortNamePage2.data.clients.map((c) => c.name), ['Suresh Babu']);

    // Natural Member ID sort (add '2' and 'MEM-2', 'MEM-10' style check via temporary walk-in or existing IDs)
    const walkInNum2 = await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA2._id,
      clientId: '2',
      name: 'Zara Two',
      phone: '9000000088',
    });
    const sortIdAsc = await api('/api/admin/clients?sortBy=clientId&sortOrder=asc&limit=25', { token: tokenA });
    assert.strictEqual(sortIdAsc.data.clients[0].clientId, '2', 'Natural sort must place "2" before "1001"');
    assert.deepStrictEqual(
      sortIdAsc.data.clients.map((c) => c.clientId),
      ['2', '1001', '1002', '1003']
    );
    const sortIdDesc = await api('/api/admin/clients?sortBy=clientId&sortOrder=desc&limit=25', { token: tokenA });
    assert.deepStrictEqual(
      sortIdDesc.data.clients.map((c) => c.clientId),
      ['1003', '1002', '1001', '2']
    );
    await ClientProfile.deleteOne({ _id: walkInNum2._id });

    // Expiry date sort (missing expiry dates must always appear last)
    const sortExpAsc = await api('/api/admin/clients?sortBy=expiryDate&sortOrder=asc&limit=25', { token: tokenA });
    assert.deepStrictEqual(
      sortExpAsc.data.clients.map((c) => c.clientId),
      ['1002', '1001', '1003'],
      'Earliest expiry first, no-membership last'
    );
    const sortExpDesc = await api('/api/admin/clients?sortBy=expiryDate&sortOrder=desc&limit=25', { token: tokenA });
    assert.deepStrictEqual(
      sortExpDesc.data.clients.map((c) => c.clientId),
      ['1001', '1002', '1003'],
      'Latest expiry first, no-membership still last'
    );

    // Last attendance sort (missing attendance must always appear last)
    const sortAttDesc = await api('/api/admin/clients?sortBy=lastAttendanceAt&sortOrder=desc&limit=25', { token: tokenA });
    assert.deepStrictEqual(
      sortAttDesc.data.clients.map((c) => c.clientId),
      ['1001', '1002', '1003']
    );
    const sortAttAsc = await api('/api/admin/clients?sortBy=lastAttendanceAt&sortOrder=asc&limit=25', { token: tokenA });
    assert.deepStrictEqual(
      sortAttAsc.data.clients.map((c) => c.clientId),
      ['1002', '1001', '1003']
    );

    // Membership status & Biometric status sort
    const sortMemStatus = await api('/api/admin/clients?sortBy=membershipStatus&sortOrder=asc&limit=25', { token: tokenA });
    assert.deepStrictEqual(
      sortMemStatus.data.clients.map((c) => c.membership?.status || 'NO_MEMBERSHIP'),
      ['EXPIRING_SOON', 'EXPIRED', 'NO_MEMBERSHIP']
    );
    const sortBioStatus = await api('/api/admin/clients?sortBy=biometricStatus&sortOrder=asc&limit=25', { token: tokenA });
    assert.deepStrictEqual(
      sortBioStatus.data.clients.map((c) => c.biometricStatus),
      ['ENROLLED', 'ENROLLMENT_REQUIRED', 'NOT_CONFIGURED']
    );

    // 9. Bulk Archive in Tenant A
    const archiveRes = await api('/api/admin/clients/bulk-archive', {
      method: 'POST',
      token: tokenA,
      body: { memberIds: [prof3._id] },
    });
    assert.strictEqual(archiveRes.status, 200);
    assert.strictEqual(archiveRes.data.archivedCount, 1);

    console.log('ALL MEMBER DIRECTORY TESTS PASSED!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
