const assert = require('assert');
const { createTestEnvironment } = require('./testEnvironment');
const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const Membership = require('../models/Membership');
const Payment = require('../models/Payment');
const Expense = require('../models/Expense');
const Invoice = require('../models/Invoice');
const Attendance = require('../models/Attendance');
const BiometricDevice = require('../models/BiometricDevice');
const adminController = require('../controllers/adminController');

function invokeGetDashboard(user, query = {}) {
  return new Promise((resolve, reject) => {
    const req = { user, query };
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        resolve({ status: this.statusCode, body: payload });
      },
    };
    adminController.getDashboardOverview(req, res, reject);
  });
}

async function run() {
  const env = await createTestEnvironment({ name: 'dashboard_overview' });
  try {
    const now = new Date();
    const in3Days = new Date(now.getTime() + 3 * 86400000);
    const in30Days = new Date(now.getTime() + 30 * 86400000);
    const past5Days = new Date(now.getTime() - 5 * 86400000);

    // 1. Newly registered empty gym
    const emptyTenant = await Tenant.create({
      name: 'Empty Gym',
      slug: `empty-gym-${Date.now()}`,
      ownerName: 'Empty Owner',
      ownerEmail: `empty-${Date.now()}@gymos.local`,
      ownerPhone: '9000000010',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
    });
    const emptyAdmin = { _id: emptyTenant._id, role: 'GYM_OWNER', tenantId: emptyTenant._id };
    const emptyRes = await invokeGetDashboard(emptyAdmin, { branchId: 'ALL', range: 'thisMonth' });
    assert.strictEqual(emptyRes.status, 200);
    assert.strictEqual(emptyRes.body.success, true);
    assert.strictEqual(emptyRes.body.kpis.totalClients, 0);
    assert.strictEqual(emptyRes.body.kpis.currentlyInside, null, 'Empty gym without check-out device must return null occupancy');
    assert.strictEqual(emptyRes.body.charts.revenueChart.length, 6);
    assert.strictEqual(emptyRes.body.charts.dailyAttendanceChart.length, 7);
    assert.strictEqual(emptyRes.body.biometricHealth.bridgeStatus, 'NOT_CONFIGURED');

    // 2. Populated multi-branch gym
    const tenant = await Tenant.create({
      name: 'Apex Fitness',
      slug: `apex-${Date.now()}`,
      ownerName: 'Apex Owner',
      ownerEmail: `apex-${Date.now()}@gymos.local`,
      ownerPhone: '9000000011',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
    });
    const branch1 = await Branch.create({ tenantId: tenant._id, name: 'HQ', city: 'Kovilpatti', code: 'KVP', isActive: true });
    const branch2 = await Branch.create({ tenantId: tenant._id, name: 'South', city: 'Karur', code: 'KAR', isActive: true });
    const adminUser = await User.create({
      tenantId: tenant._id,
      name: 'Apex Owner',
      email: `owner-${Date.now()}@apex.local`,
      phone: '9000000012',
      password: 'hashedpassword123',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });

    // Walk-in/migrated member with real name (no User record) & member with missing name
    const memberA = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch1._id,
      clientId: 'KVP-101',
      name: 'Priya Sharma',
      phone: '9876543210',
      status: 'ACTIVE',
    });
    const memberB = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch2._id,
      clientId: 'KAR-202',
      name: '',
      phone: '9876543211',
      status: 'ACTIVE',
    });

    await Membership.create([
      {
        tenantId: tenant._id,
        branchId: branch1._id,
        clientProfileId: memberA._id,
        planName: 'Gold Quarterly',
        status: 'ACTIVE',
        startDate: past5Days,
        expiryDate: in3Days,
      },
      {
        tenantId: tenant._id,
        branchId: branch2._id,
        clientProfileId: memberB._id,
        planName: 'Silver Monthly',
        status: 'ACTIVE',
        startDate: past5Days,
        expiryDate: in3Days,
      },
      {
        tenantId: tenant._id,
        branchId: branch1._id,
        clientProfileId: memberA._id,
        planName: 'Old Plan',
        status: 'FROZEN',
        startDate: past5Days,
        expiryDate: in30Days,
      },
    ]);

    // Financial records: 5000 PAID, 500 REFUNDED, 1200 ACTIVE Expense, 800 PENDING Invoice
    await Payment.create([
      {
        tenantId: tenant._id,
        branchId: branch1._id,
        clientProfileId: memberA._id,
        amount: 5000,
        status: 'PAID',
        paymentMethod: 'UPI',
        transactionId: `TXN-1-${Date.now()}`,
        date: now,
        description: 'Gold Quarterly',
      },
      {
        tenantId: tenant._id,
        branchId: branch1._id,
        clientProfileId: memberA._id,
        amount: 500,
        status: 'REFUNDED',
        paymentMethod: 'UPI',
        transactionId: `TXN-2-${Date.now()}`,
        date: now,
        description: 'Partial refund',
      },
    ]);
    await Expense.create({
      tenantId: tenant._id,
      branchId: branch1._id,
      title: 'Electricity',
      description: 'Electricity bill',
      category: 'UTILITIES',
      amount: 1200,
      expenseDate: now,
      status: 'ACTIVE',
      createdBy: adminUser._id,
    });
    await Invoice.create({
      tenantId: tenant._id,
      branchId: branch2._id,
      clientProfileId: memberB._id,
      invoiceNumber: `MM-KAR-2026-${Date.now()}`,
      category: 'MEMBERSHIP_PURCHASE',
      description: 'Silver Monthly Plan',
      totalAmount: 1000,
      paidAmount: 200,
      balanceAmount: 800,
      status: 'PARTIALLY_PAID',
      invoiceDate: now,
    });

    // Attendance: Member A scans twice, Member B scans once (no CHECK_OUT device yet)
    await Attendance.create([
      { tenantId: tenant._id, branchId: branch1._id, clientProfileId: memberA._id, date: now, checkInTime: now, eventTime: now, eventType: 'CHECK_IN', subjectType: 'CLIENT' },
      { tenantId: tenant._id, branchId: branch1._id, clientProfileId: memberA._id, date: now, checkInTime: now, eventTime: now, eventType: 'CHECK_IN', subjectType: 'CLIENT' },
      { tenantId: tenant._id, branchId: branch2._id, clientProfileId: memberB._id, date: now, checkInTime: now, eventTime: now, eventType: 'CHECK_IN', subjectType: 'CLIENT' },
    ]);

    // Biometric devices: 1 ONLINE, 1 OFFLINE
    await BiometricDevice.create([
      {
        tenantId: tenant._id,
        branchId: branch1._id,
        deviceId: 1,
        deviceName: 'Main Gate In',
        devicePurpose: 'CHECK_IN',
        serialNumber: `SN-IN-${Date.now()}`,
        isActive: true,
        status: 'ONLINE',
        lastSeenAt: now,
        lastDeviceHeartbeatAt: now,
      },
      {
        tenantId: tenant._id,
        branchId: branch2._id,
        deviceId: 2,
        deviceName: 'Karur Door',
        devicePurpose: 'CHECK_IN',
        serialNumber: `SN-OFF-${Date.now()}`,
        isActive: true,
        status: 'OFFLINE',
        lastSeenAt: past5Days,
        lastDeviceHeartbeatAt: past5Days,
      },
    ]);

    const reqUser = { _id: adminUser._id, role: 'GYM_OWNER', tenantId: tenant._id };
    const res = await invokeGetDashboard(reqUser, { branchId: 'ALL', range: 'thisMonth' });
    assert.strictEqual(res.status, 200);
    const body = res.body;

    // Verify KPIs
    assert.strictEqual(body.kpis.totalClients, 2);
    assert.strictEqual(body.kpis.activeMembers, 2);
    assert.strictEqual(body.kpis.todayUniqueCheckIns, 2, 'Unique members today must be 2');
    assert.strictEqual(body.kpis.todayCheckInEvents, 3, 'Total check-in scan events must be 3');
    assert.strictEqual(body.kpis.currentlyInside, null, 'Without CHECK_OUT device, occupancy must be null');

    // Verify Financials
    assert.strictEqual(body.kpis.periodCollections, 5000);
    assert.strictEqual(body.kpis.periodRefunds, 500);
    assert.strictEqual(body.kpis.periodNetCollections, 4500);
    assert.strictEqual(body.kpis.periodExpenses, 1200);
    assert.strictEqual(body.kpis.periodNetOperatingIncome, 3300);
    assert.strictEqual(body.kpis.pendingPaymentsTotal, 800);

    // Verify Member Names (no "Athlete")
    const names = body.alerts.expiringIn7Days.map((x) => x.memberName);
    assert(names.includes('Priya Sharma'), 'Must display ClientProfile real name');
    assert(names.some((n) => n.startsWith('Unnamed Member (KAR-202)')), 'Missing name must include member ID');
    assert(!names.some((n) => n.toLowerCase() === 'athlete'), 'Must never display Athlete');

    // Verify Biometric Health
    assert.strictEqual(body.biometricHealth.totalDevices, 2);
    assert.strictEqual(body.biometricHealth.onlineDevices, 1);
    assert.strictEqual(body.biometricHealth.offlineDevices, 1);

    // Verify Charts populated
    assert(body.charts.revenueChart.some((r) => r.revenue === 5000), 'Revenue chart must include current month 5000');
    assert(body.charts.dailyAttendanceChart.some((d) => d.count === 2), 'Daily attendance chart must include today 2');
    assert.strictEqual(body.charts.branchComparison.length, 2);

    // Verify Tenant Isolation
    const isoRes = await invokeGetDashboard(emptyAdmin, { branchId: 'ALL', range: 'thisMonth' });
    assert.strictEqual(isoRes.body.kpis.totalClients, 0, 'Tenant isolation must prevent cross-tenant leakage');
    assert.strictEqual(isoRes.body.kpis.periodCollections, 0);

    // Verify Branch Filtering & CHECK_OUT occupancy calculation
    await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch1._id,
      deviceId: 3,
      deviceName: 'Main Gate Out',
      devicePurpose: 'CHECK_OUT',
      serialNumber: `SN-OUT-${Date.now()}`,
      isActive: true,
      status: 'ONLINE',
      lastSeenAt: now,
    });
    const outTime = new Date(now.getTime() + 1000);
    await Attendance.create({
      tenantId: tenant._id,
      branchId: branch1._id,
      clientProfileId: memberA._id,
      date: now,
      checkInTime: now,
      checkOutTime: outTime,
      eventTime: outTime,
      eventType: 'CHECK_OUT',
      subjectType: 'CLIENT',
    });

    const b1Res = await invokeGetDashboard(reqUser, { branchId: String(branch1._id), range: 'today' });
    assert.strictEqual(b1Res.body.kpis.totalClients, 1);
    assert.strictEqual(b1Res.body.kpis.todayCheckOutEvents, 1);
    assert.strictEqual(b1Res.body.kpis.currentlyInside, 0, 'Member A checked out so 0 inside branch 1');

    // Warm cache timing
    const t0 = Date.now();
    await invokeGetDashboard(reqUser, { branchId: String(branch1._id), range: 'today' });
    const warmMs = Date.now() - t0;
    console.log(`PASS: All dashboard overview assertions passed (warm cached response: ${warmMs}ms).`);
  } finally {
    await env.cleanup();
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { run };
