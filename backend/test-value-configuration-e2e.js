const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-value-config-secret-123456';

const app = require('./src/server');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const ClientProfile = require('./src/models/ClientProfile');
const Membership = require('./src/models/Membership');
const Payment = require('./src/models/Payment');
const Invoice = require('./src/models/Invoice');
const Enquiry = require('./src/models/Enquiry');
const Employee = require('./src/models/Employee');
const Attendance = require('./src/models/Attendance');
const DashboardConfiguration = require('./src/models/DashboardConfiguration');
const generateToken = require('./src/utils/generateToken');
const dashboardCache = require('./src/utils/dashboardCache');

function httpReq(server, { method = 'GET', path, body = null, headers = {} }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body !== null ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload !== null) {
      reqHeaders['Content-Type'] = 'application/json';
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
            resolve({ status: res.statusCode, data: JSON.parse(raw) });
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
    console.log('1. Seeding branches, users, and sample gym data...');
    const [branchA, branchB] = await Branch.create([
      { name: 'Man & Machine Kovilpatti', city: 'Kovilpatti', code: 'KVP', isActive: true },
      { name: 'Man & Machine Karur', city: 'Karur', code: 'KRR', isActive: true },
    ]);

    const hqAdmin = await User.create({
      name: 'HQ Admin',
      email: 'hqadmin@test.local',
      phone: '9876543210',
      password: 'Password@123',
      role: 'ADMIN',
      branchId: null,
      status: 'ACTIVE',
    });

    const branchAAdmin = await User.create({
      name: 'Branch A Admin',
      email: 'brancha@test.local',
      phone: '9876543211',
      password: 'Password@123',
      role: 'ADMIN',
      branchId: branchA._id,
      status: 'ACTIVE',
    });

    const trainerUser = await User.create({
      name: 'Trainer One',
      email: 'trainer1@test.local',
      phone: '9876543212',
      password: 'Password@123',
      role: 'TRAINER',
      branchId: branchA._id,
      status: 'ACTIVE',
    });

    const clientUser1 = await User.create({
      name: 'Client One',
      email: 'client1@test.local',
      phone: '9876543213',
      password: 'Password@123',
      role: 'CLIENT',
      branchId: branchA._id,
      status: 'ACTIVE',
    });

    const clientUser2 = await User.create({
      name: 'Client Two',
      email: 'client2@test.local',
      phone: '9876543214',
      password: 'Password@123',
      role: 'CLIENT',
      branchId: branchA._id,
      status: 'ACTIVE',
    });

    const clientUser3 = await User.create({
      name: 'Client Three',
      email: 'client3@test.local',
      phone: '9876543215',
      password: 'Password@123',
      role: 'CLIENT',
      branchId: branchA._id,
      status: 'ACTIVE',
    });

    const now = new Date();
    const in3Days = new Date(now.getTime() + 3 * 86400000);
    const in5Days = new Date(now.getTime() + 5 * 86400000);
    const in8Days = new Date(now.getTime() + 8 * 86400000);

    await ClientProfile.create({
      userId: clientUser1._id,
      branchId: branchA._id,
      name: 'Client One',
      phone: '9876543213',
      dateOfBirth: now,
      status: 'ACTIVE',
    });

    await Membership.create([
      {
        userId: clientUser1._id,
        branchId: branchA._id,
        planName: 'Monthly Pro',
        status: 'ACTIVE',
        startDate: new Date(now.getTime() - 10 * 86400000),
        expiryDate: in3Days,
      },
      {
        userId: clientUser2._id,
        branchId: branchA._id,
        planName: 'Quarterly Pro',
        status: 'ACTIVE',
        startDate: new Date(now.getTime() - 10 * 86400000),
        expiryDate: in5Days,
      },
      {
        userId: clientUser3._id,
        branchId: branchA._id,
        planName: 'Annual Pro',
        status: 'ACTIVE',
        startDate: new Date(now.getTime() - 10 * 86400000),
        expiryDate: in8Days,
      },
    ]);

    await Payment.create({
      userId: clientUser1._id,
      branchId: branchA._id,
      amount: 2500,
      status: 'PAID',
      date: now,
      paymentMethod: 'UPI',
      transactionId: `TXN-TEST-${Date.now()}`,
      description: 'Membership Fee',
    });

    await Invoice.create({
      branchId: branchA._id,
      clientId: clientUser2._id,
      category: 'MEMBERSHIP_PURCHASE',
      description: 'Pending Invoice',
      subtotal: 1500,
      totalAmount: 1500,
      balanceDue: 1500,
      status: 'PENDING',
      dueDate: in3Days,
    });

    await Enquiry.create({
      name: 'Prospect Lead',
      phone: '9988776655',
      branchId: branchA._id,
      status: 'NEW',
      followUpDate: now,
    });

    await Employee.create({
      employeeId: 'EMP001',
      fullName: 'Front Desk Staff',
      phone: '9123456789',
      department: 'Operations',
      designation: 'Manager',
      branchId: branchA._id,
      employmentStatus: 'ACTIVE',
    });

    await Attendance.create({
      userId: clientUser1._id,
      subjectType: 'CLIENT',
      branchId: branchA._id,
      date: now,
      checkInTime: now,
    });

    const hqToken = generateToken(hqAdmin._id, hqAdmin.tokenVersion || 0);
    const branchAToken = generateToken(branchAAdmin._id, branchAAdmin.tokenVersion || 0);
    const trainerToken = generateToken(trainerUser._id, trainerUser.tokenVersion || 0);
    const clientToken = generateToken(clientUser1._id, clientUser1.tokenVersion || 0);

    console.log('2. Testing authentication & role authorization...');
    const unauthRes = await httpReq(server, { path: '/api/admin/settings/value-configuration' });
    assert.strictEqual(unauthRes.status, 401);

    const clientForbidden = await httpReq(server, {
      path: '/api/settings/value-configuration',
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    assert.strictEqual(clientForbidden.status, 403);

    const trainerForbidden = await httpReq(server, {
      method: 'PUT',
      path: '/api/settings/value-configuration',
      body: { dashboardValues: { activeMemberCount: false } },
      headers: { Authorization: `Bearer ${trainerToken}` },
    });
    assert.strictEqual(trainerForbidden.status, 403);

    console.log('3. Testing safe default creation & duplicate prevention...');
    const [r1, r2] = await Promise.all([
      httpReq(server, {
        path: `/api/admin/settings/value-configuration?branchId=${branchA._id}`,
        headers: { Authorization: `Bearer ${branchAToken}` },
      }),
      httpReq(server, {
        path: `/api/admin/settings/value-configuration?branchId=${branchA._id}`,
        headers: { Authorization: `Bearer ${branchAToken}` },
      }),
    ]);
    assert.strictEqual(r1.status, 200);
    assert.strictEqual(r2.status, 200);
    assert.strictEqual(r1.data.dashboardValues.activeMemberCount, true);
    assert.strictEqual(r1.data.isBranchRestricted, true);

    const branchAConfigs = await DashboardConfiguration.countDocuments({ branchId: branchA._id });
    assert.strictEqual(branchAConfigs, 1, 'Duplicate branch configuration documents must be prevented');

    console.log('4. Testing strict branch isolation (Branch A cannot access/modify Branch B)...');
    const crossGet = await httpReq(server, {
      path: `/api/admin/settings/value-configuration?branchId=${branchB._id}`,
      headers: { Authorization: `Bearer ${branchAToken}` },
    });
    assert.strictEqual(crossGet.status, 403);

    const crossPut = await httpReq(server, {
      method: 'PUT',
      path: `/api/admin/settings/value-configuration?branchId=${branchB._id}`,
      body: { dashboardValues: { activeMemberCount: false } },
      headers: { Authorization: `Bearer ${branchAToken}` },
    });
    assert.strictEqual(crossPut.status, 403);

    console.log('5. Testing backend validation (limits, days, unknown keys, types)...');
    const badInputs = [
      { reminderLists: { membershipExpiry: { enabled: true, limit: -10, daysBefore: 10 } } },
      { reminderLists: { membershipExpiry: { enabled: true, limit: 999999, daysBefore: 10 } } },
      { reminderLists: { membershipExpiry: { enabled: true, limit: 'abc', daysBefore: 10 } } },
      { reminderLists: { membershipExpiry: { enabled: true, limit: null, daysBefore: 10 } } },
      { reminderLists: { membershipExpiry: { enabled: true, limit: 10, daysBefore: -5 } } },
      { reminderLists: { pendingBalanceOverdue: { enabled: true, limit: 10, daysAfter: -1 } } },
      { dashboardValues: { unknownMetricKey: true } },
      { dashboardValues: { activeMemberCount: 'yes' } },
    ];
    for (const badBody of badInputs) {
      const badRes = await httpReq(server, {
        method: 'PUT',
        path: `/api/admin/settings/value-configuration?branchId=${branchA._id}`,
        body: badBody,
        headers: { Authorization: `Bearer ${branchAToken}` },
      });
      assert.strictEqual(badRes.status, 400, `Expected 400 for invalid payload: ${JSON.stringify(badBody)}`);
    }

    console.log('6. Testing selective KPI & reminder list computation...');
    // Disable all KPIs except activeMemberCount & todayCollection, and enable membershipExpiry with limit=2
    const allOff = {};
    for (const k of Object.keys(DashboardConfiguration.DEFAULT_DASHBOARD_VALUES)) {
      allOff[k] = false;
    }
    allOff.activeMemberCount = true;
    allOff.todayCollection = true;
    allOff.activeStaffCount = true;

    const updateRes = await httpReq(server, {
      method: 'PUT',
      path: `/api/admin/settings/value-configuration?branchId=${branchA._id}`,
      body: {
        dashboardValues: allOff,
        reminderLists: {
          membershipExpiry: { enabled: true, daysBefore: 10, limit: 2 },
          membershipExpiry7: { enabled: false, daysBefore: 7, limit: 10 },
          pendingBalanceReminder: { enabled: false, daysBefore: 10, limit: 10 },
          memberBirthday: { enabled: true, daysBefore: 1, limit: 5 },
          leadReminder: { enabled: true, daysBefore: 10, limit: 5 },
        },
      },
      headers: { Authorization: `Bearer ${branchAToken}` },
    });
    assert.strictEqual(updateRes.status, 200);
    assert.strictEqual(updateRes.data.message, 'Configuration saved successfully.');

    dashboardCache.clearAllDashboardCache();
    const summaryRes = await httpReq(server, {
      path: `/api/admin/dashboard/summary?branchId=${branchA._id}`,
      headers: { Authorization: `Bearer ${branchAToken}` },
    });
    assert.strictEqual(summaryRes.status, 200);

    // Only enabled KPIs should exist in values
    assert.strictEqual(summaryRes.data.values.activeMemberCount, 3);
    assert.strictEqual(summaryRes.data.values.todayCollection, 2500);
    assert.strictEqual(summaryRes.data.values.activeStaffCount, 2); // 1 Trainer + 1 Employee
    assert.strictEqual(summaryRes.data.values.monthCollection, undefined, 'Disabled KPI must not be returned');
    assert.strictEqual(summaryRes.data.values.totalMemberCount, undefined, 'Disabled KPI must not be returned');

    // Reminder limits & enabled flags
    assert.strictEqual(summaryRes.data.reminders.membershipExpiry.length, 2, 'Limit=2 must cap 3 expiring memberships to 2');
    assert.strictEqual(summaryRes.data.reminders.membershipExpiry7, undefined, 'Disabled reminder must not be returned');
    assert.strictEqual(summaryRes.data.reminders.memberBirthday.length, 1);
    assert.strictEqual(summaryRes.data.reminders.leadReminder.length, 1);

    console.log('7. Testing HQ Admin global configuration & reset...');
    const hqGlobalRes = await httpReq(server, {
      path: '/api/settings/value-configuration',
      headers: { Authorization: `Bearer ${hqToken}` },
    });
    assert.strictEqual(hqGlobalRes.status, 200);
    assert.strictEqual(hqGlobalRes.data.scopeKey, 'GLOBAL');
    assert.strictEqual(hqGlobalRes.data.branchId, null);

    const resetRes = await httpReq(server, {
      method: 'POST',
      path: `/api/admin/settings/value-configuration/reset?branchId=${branchA._id}`,
      headers: { Authorization: `Bearer ${branchAToken}` },
    });
    assert.strictEqual(resetRes.status, 200);
    assert.strictEqual(resetRes.data.dashboardValues.totalMemberCount, true);
    assert.strictEqual(resetRes.data.reminderLists.membershipExpiry.enabled, false);

    console.log('\nALL VALUE CONFIGURATION E2E TESTS PASSED!');
  } finally {
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
})();
