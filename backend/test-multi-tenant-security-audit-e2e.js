const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-audit-secret-123456';

const app = require('./src/server');
const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const User = require('./src/models/User');
const ClientProfile = require('./src/models/ClientProfile');
const TrainerProfile = require('./src/models/TrainerProfile');
const Employee = require('./src/models/Employee');
const MembershipPlan = require('./src/models/MembershipPlan');
const Membership = require('./src/models/Membership');
const Invoice = require('./src/models/Invoice');
const Payment = require('./src/models/Payment');
const Expense = require('./src/models/Expense');
const Attendance = require('./src/models/Attendance');
const BiometricDevice = require('./src/models/BiometricDevice');
const BiometricEnrollment = require('./src/models/BiometricEnrollment');
const WhatsAppTemplate = require('./src/models/WhatsAppTemplate');
const generateToken = require('./src/utils/generateToken');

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
      { hostname: '127.0.0.1', port: addr.port, path, method, headers: reqHeaders },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, data: JSON.parse(raw), raw });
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
    console.log('1. Seeding TENANT_A and TENANT_B with full entity graphs...');
    const [tenantA, tenantB] = await Tenant.create([
      { name: 'Audit Gym A', slug: 'audit-gym-a', status: 'ACTIVE', config: { admsBridgeKey: 'audit-key-a' }, subscriptionRef: { plan: 'LEGACY', status: 'LEGACY_APPROVED' } },
      { name: 'Audit Gym B', slug: 'audit-gym-b', status: 'ACTIVE', config: { admsBridgeKey: 'audit-key-b' }, subscriptionRef: { plan: 'LEGACY', status: 'LEGACY_APPROVED' } },
    ]);

    const [branchA1, branchA2, branchB1, branchB2] = await Branch.create([
      { tenantId: tenantA._id, name: 'Gym A North', city: 'NorthCity', code: 'GAN', isActive: true },
      { tenantId: tenantA._id, name: 'Gym A South', city: 'SouthCity', code: 'GAS', isActive: true },
      { tenantId: tenantB._id, name: 'Gym B North', city: 'NorthCity', code: 'GBN', isActive: true },
      { tenantId: tenantB._id, name: 'Gym B South', city: 'SouthCity', code: 'GBS', isActive: true },
    ]);

    const [adminA, adminB, trainerA, trainerB, clientUserA, clientUserB] = await User.create([
      { tenantId: tenantA._id, branchId: null, name: 'Admin A', email: 'admina@audit.test', phone: '9111111101', password: 'Password123!', role: 'ADMIN', status: 'ACTIVE' },
      { tenantId: tenantB._id, branchId: null, name: 'Admin B', email: 'adminb@audit.test', phone: '9111111102', password: 'Password123!', role: 'ADMIN', status: 'ACTIVE' },
      { tenantId: tenantA._id, branchId: branchA1._id, name: 'Trainer A', email: 'trainera@audit.test', phone: '9111111103', password: 'Password123!', role: 'TRAINER', status: 'ACTIVE' },
      { tenantId: tenantB._id, branchId: branchB1._id, name: 'Trainer B', email: 'trainerb@audit.test', phone: '9111111104', password: 'Password123!', role: 'TRAINER', status: 'ACTIVE' },
      { tenantId: tenantA._id, branchId: branchA1._id, name: 'Client A', email: 'clienta@audit.test', phone: '9111111105', password: 'Password123!', role: 'CLIENT', status: 'ACTIVE' },
      { tenantId: tenantB._id, branchId: branchB1._id, name: 'Client B', email: 'clientb@audit.test', phone: '9111111106', password: 'Password123!', role: 'CLIENT', status: 'ACTIVE' },
    ]);

    await TrainerProfile.create([
      { tenantId: tenantA._id, userId: trainerA._id, branchId: branchA1._id, specialization: 'Strength', isPubliclyVisible: true },
      { tenantId: tenantB._id, userId: trainerB._id, branchId: branchB1._id, specialization: 'Cardio', isPubliclyVisible: true },
    ]);

    const [clientA, clientB] = await ClientProfile.create([
      { tenantId: tenantA._id, userId: clientUserA._id, branchId: branchA1._id, trainerId: trainerA._id, clientId: 'C001', name: 'Client A', phone: '9111111105', status: 'ACTIVE' },
      { tenantId: tenantB._id, userId: clientUserB._id, branchId: branchB1._id, trainerId: trainerB._id, clientId: 'C001', name: 'Client B', phone: '9111111106', status: 'ACTIVE' },
    ]);

    const [empA, empB] = await Employee.create([
      { tenantId: tenantA._id, employeeId: 'EMP001', fullName: 'Emp A', phone: '9222222201', department: 'Front Desk', designation: 'Receptionist', branchId: branchA1._id },
      { tenantId: tenantB._id, employeeId: 'EMP001', fullName: 'Emp B', phone: '9222222202', department: 'Front Desk', designation: 'Receptionist', branchId: branchB1._id },
    ]);

    const [planA, planB] = await MembershipPlan.create([
      { tenantId: tenantA._id, name: 'Plan A', durationDays: 30, price: 1500, isActive: true },
      { tenantId: tenantB._id, name: 'Plan B', durationDays: 30, price: 4000, isActive: true },
    ]);

    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const [memA, memB] = await Membership.create([
      { tenantId: tenantA._id, userId: clientUserA._id, clientProfileId: clientA._id, branchId: branchA1._id, planId: planA._id, planName: 'Plan A', startDate: now, expiryDate: nextMonth, status: 'ACTIVE' },
      { tenantId: tenantB._id, userId: clientUserB._id, clientProfileId: clientB._id, branchId: branchB1._id, planId: planB._id, planName: 'Plan B', startDate: now, expiryDate: nextMonth, status: 'ACTIVE' },
    ]);

    const [invA, invB] = await Invoice.create([
      { tenantId: tenantA._id, invoiceNumber: 'INV-A-001', clientId: clientUserA._id, clientProfileId: clientA._id, branchId: branchA1._id, membershipId: memA._id, description: 'Plan A', subtotal: 1500, totalAmount: 1500, paidAmount: 1500, balanceAmount: 0, status: 'PAID', invoiceDate: now },
      { tenantId: tenantB._id, invoiceNumber: 'INV-B-001', clientId: clientUserB._id, clientProfileId: clientB._id, branchId: branchB1._id, membershipId: memB._id, description: 'Plan B', subtotal: 4000, totalAmount: 4000, paidAmount: 4000, balanceAmount: 0, status: 'PAID', invoiceDate: now },
    ]);

    const [payA, payB] = await Payment.create([
      { tenantId: tenantA._id, userId: clientUserA._id, clientProfileId: clientA._id, branchId: branchA1._id, membershipId: memA._id, invoiceId: invA._id, amount: 1500, paymentMethod: 'CASH', status: 'PAID', description: 'Plan A', transactionId: 'TXN-AUD-A1', date: now },
      { tenantId: tenantB._id, userId: clientUserB._id, clientProfileId: clientB._id, branchId: branchB1._id, membershipId: memB._id, invoiceId: invB._id, amount: 4000, paymentMethod: 'CASH', status: 'PAID', description: 'Plan B', transactionId: 'TXN-AUD-B1', date: now },
    ]);

    const [expA, expB] = await Expense.create([
      { tenantId: tenantA._id, expenseNumber: 'EXP-A-001', branchId: branchA1._id, expenseDate: now, category: 'Utilities', description: 'Power A', amount: 500, status: 'ACTIVE', createdBy: adminA._id },
      { tenantId: tenantB._id, expenseNumber: 'EXP-B-001', branchId: branchB1._id, expenseDate: now, category: 'Utilities', description: 'Power B', amount: 1200, status: 'ACTIVE', createdBy: adminB._id },
    ]);

    await Attendance.create([
      { tenantId: tenantA._id, clientProfileId: clientA._id, userId: clientUserA._id, branchId: branchA1._id, date: now, checkInTime: now, method: 'MANUAL' },
      { tenantId: tenantB._id, clientProfileId: clientB._id, userId: clientUserB._id, branchId: branchB1._id, date: now, checkInTime: now, method: 'MANUAL' },
    ]);

    const [devA, devB] = await BiometricDevice.create([
      { tenantId: tenantA._id, branchId: branchA1._id, deviceId: 1, deviceName: 'Dev A', serialNumber: 'SN-AUD-A1', devicePurpose: 'CHECK_IN', isActive: true },
      { tenantId: tenantB._id, branchId: branchB1._id, deviceId: 2, deviceName: 'Dev B', serialNumber: 'SN-AUD-B1', devicePurpose: 'CHECK_IN', isActive: true },
    ]);

    await BiometricEnrollment.create([
      { tenantId: tenantA._id, clientProfileId: clientA._id, userId: clientUserA._id, branchId: branchA1._id, biometricUserId: '101', status: 'ENROLLED', consentStatus: 'GRANTED' },
      { tenantId: tenantB._id, clientProfileId: clientB._id, userId: clientUserB._id, branchId: branchB1._id, biometricUserId: '101', status: 'ENROLLED', consentStatus: 'GRANTED' },
    ]);

    const authAdminA = { Authorization: `Bearer ${generateToken(adminA._id, 0, tenantA._id)}` };
    const authAdminB = { Authorization: `Bearer ${generateToken(adminB._id, 0, tenantB._id)}` };
    const authTrainerA = { Authorization: `Bearer ${generateToken(trainerA._id, 0, tenantA._id)}` };
    const authTrainerB = { Authorization: `Bearer ${generateToken(trainerB._id, 0, tenantB._id)}` };
    const authClientA = { Authorization: `Bearer ${generateToken(clientUserA._id, 0, tenantA._id)}` };

    console.log('2. Testing Resource ID Attacks (A -> B and B -> A)...');
    const crossReadsAtoB = [
      ['GET', `/api/admin/clients/${clientUserB._id}`],
      ['GET', `/api/admin/employees/${empB._id}`],
      ['PUT', `/api/admin/employees/${empB._id}`, { fullName: 'Hacked' }],
      ['GET', `/api/admin/employees/${empB._id}/attendance`],
      ['GET', `/api/admin/trainers/${trainerB._id}`],
      ['PUT', `/api/admin/trainers/${trainerB._id}`, { name: 'Hacked' }],
      ['DELETE', `/api/admin/trainers/${trainerB._id}`],
      ['PUT', `/api/admin/branches/${branchB1._id}`, { name: 'Hacked' }],
      ['GET', `/api/admin/membership-plans/${planB._id}`],
      ['PUT', `/api/admin/membership-plans/${planB._id}`, { name: 'Hacked' }],
      ['DELETE', `/api/admin/membership-plans/${planB._id}`],
      ['GET', `/api/admin/finance/invoices/${invB._id}`],
      ['POST', `/api/admin/finance/invoices/${invB._id}/cancel`, { reason: 'Attack' }],
      ['GET', `/api/admin/finance/payments/${payB._id}/receipt`],
      ['PUT', `/api/admin/finance/expenses/${expB._id}`, { description: 'Hacked' }],
      ['POST', `/api/admin/finance/expenses/${expB._id}/cancel`, { reason: 'Attack' }],
      ['GET', `/api/biometric/devices/${devB._id}`],
      ['PUT', `/api/biometric/devices/${devB._id}`, { deviceName: 'Hacked' }],
      ['GET', `/api/admin/value-configuration?branchId=${branchB1._id}`],
    ];

    for (const [method, path, body] of crossReadsAtoB) {
      const res = await httpReq(server, { method, path, headers: authAdminA, body: body || null });
      assert.ok([403, 404].includes(res.status), `Expected 403/404 for Admin A ${method} ${path}, got ${res.status}`);
    }

    // Inverse check B -> A
    const crossBtoA = [
      ['GET', `/api/admin/employees/${empA._id}`],
      ['GET', `/api/admin/trainers/${trainerA._id}`],
      ['GET', `/api/admin/finance/invoices/${invA._id}`],
      ['PUT', `/api/admin/finance/expenses/${expA._id}`, { description: 'Hacked' }],
    ];
    for (const [method, path, body] of crossBtoA) {
      const res = await httpReq(server, { method, path, headers: authAdminB, body: body || null });
      assert.ok([403, 404].includes(res.status), `Expected 403/404 for Admin B ${method} ${path}, got ${res.status}`);
    }

    console.log('3. Testing tenantId & branchId body/query manipulation...');
    const manipEmpRes = await httpReq(server, {
      method: 'POST',
      path: '/api/admin/employees',
      headers: authAdminA,
      body: { tenantId: tenantB._id, branchId: branchB1._id, fullName: 'Rogue', phone: '9333333333', department: 'Ops', designation: 'Staff' },
    });
    assert.ok([403, 404].includes(manipEmpRes.status), `Cross-tenant branchId in createEmployee must be rejected, got ${manipEmpRes.status}`);

    const manipExpRes = await httpReq(server, {
      method: 'POST',
      path: '/api/admin/finance/expenses',
      headers: authAdminA,
      body: { tenantId: tenantB._id, branchId: branchA1._id, category: 'Rent', description: 'Spoofed tenantId', amount: 100 },
    });
    assert.strictEqual(manipExpRes.status, 201);
    const createdExp = await Expense.findById(manipExpRes.data.expense._id);
    assert.strictEqual(String(createdExp.tenantId), String(tenantA._id), 'Server must ignore body.tenantId and assign authenticated tenantA');

    console.log('4. Testing public GET /api/branches non-enumerability and ?tenantSlug=...');
    const enumRes = await httpReq(server, { path: '/api/branches' });
    assert.strictEqual(enumRes.status, 400, 'Public GET /api/branches without tenantSlug must refuse when multiple tenants exist');

    const slugARes = await httpReq(server, { path: '/api/branches?tenantSlug=audit-gym-a' });
    assert.strictEqual(slugARes.status, 200);
    assert.strictEqual(slugARes.data.branches.length, 2);
    assert.ok(slugARes.data.branches.every((b) => b.name.startsWith('Gym A')));
    assert.strictEqual(slugARes.data.tenant.slug, 'audit-gym-a');
    assert.strictEqual(slugARes.data.tenant._id, undefined, 'Public /api/branches must not expose internal tenantId');

    const slugMissingRes = await httpReq(server, { path: '/api/branches?tenantSlug=no-such-gym' });
    assert.strictEqual(slugMissingRes.status, 404);

    console.log('5. Testing Reports & Aggregation Isolation (Admin A vs Admin B)...');
    const repSumA = await httpReq(server, { path: '/api/reports/summary', headers: authAdminA });
    assert.strictEqual(repSumA.status, 200);
    assert.strictEqual(repSumA.data.totalMembers, 1);
    assert.strictEqual(repSumA.data.monthlyRevenue, 1500);
    assert.strictEqual(repSumA.data.monthlyExpenses, 600); // 500 + 100 created in step 3

    const repSumB = await httpReq(server, { path: '/api/reports/summary', headers: authAdminB });
    assert.strictEqual(repSumB.status, 200);
    assert.strictEqual(repSumB.data.totalMembers, 1);
    assert.strictEqual(repSumB.data.monthlyRevenue, 4000);
    assert.strictEqual(repSumB.data.monthlyExpenses, 1200);

    const repCrossBranch = await httpReq(server, {
      path: `/api/reports/summary?branchId=${branchB1._id}`,
      headers: authAdminA,
    });
    assert.ok([403, 404].includes(repCrossBranch.status), `Report query with Tenant B branchId must be rejected, got ${repCrossBranch.status}`);

    const repBranchesA = await httpReq(server, { path: '/api/reports/branches', headers: authAdminA });
    assert.strictEqual(repBranchesA.status, 200);
    assert.strictEqual(repBranchesA.data.kpis.totalBranches, 2);
    const branchRowsA = repBranchesA.data.rows || repBranchesA.data.branchRows || [];
    assert.ok(branchRowsA.every((b) => ['GAN', 'GAS'].includes(b.code)));

    console.log('6. Testing WhatsApp / SMS / Email isolation...');
    const waCreateA = await httpReq(server, {
      method: 'POST',
      path: '/api/whatsapp/templates',
      headers: authAdminA,
      body: { name: 'welcome_msg', content: 'Hello member', variables: [] },
    });
    assert.strictEqual(waCreateA.status, 201);
    const tplAId = waCreateA.data.template._id;

    const waListB = await httpReq(server, { path: '/api/whatsapp/templates', headers: authAdminB });
    assert.strictEqual(waListB.status, 200);
    assert.strictEqual(waListB.data.templates.length, 0, 'Tenant B must not see Tenant A WhatsApp templates');

    const waUpdateB = await httpReq(server, {
      method: 'PUT',
      path: `/api/whatsapp/templates/${tplAId}`,
      headers: authAdminB,
      body: { content: 'Hijacked' },
    });
    assert.strictEqual(waUpdateB.status, 404, 'Tenant B must not update Tenant A WhatsApp template');

    const smsTplA = await httpReq(server, { path: '/api/admin/sms/templates', headers: authAdminA });
    const smsTplB = await httpReq(server, { path: '/api/admin/sms/templates', headers: authAdminB });
    assert.strictEqual(smsTplA.status, 200);
    assert.strictEqual(smsTplB.status, 200);
    assert.ok(smsTplA.data.templates.every((t) => String(t.tenantId) === String(tenantA._id)));
    assert.ok(smsTplB.data.templates.every((t) => String(t.tenantId) === String(tenantB._id)));

    console.log('7. Testing Client & Trainer portal isolation + scoped Exercise unique index...');
    const clientPlansA = await httpReq(server, { path: '/api/client/membership/plans', headers: authClientA });
    assert.strictEqual(clientPlansA.status, 200);
    assert.strictEqual(clientPlansA.data.plans.length, 1);
    assert.strictEqual(clientPlansA.data.plans[0].name, 'Plan A');

    const clientCrossCheckout = await httpReq(server, {
      method: 'POST',
      path: '/api/client/membership/checkout',
      headers: authClientA,
      body: { planId: planB._id },
    });
    assert.ok([403, 404].includes(clientCrossCheckout.status), 'Cross-tenant plan checkout must return 403 or 404');

    const clientTrainersA = await httpReq(server, { path: '/api/client/trainers', headers: authClientA });
    assert.strictEqual(clientTrainersA.status, 200);
    assert.strictEqual(clientTrainersA.data.trainers.length, 1);
    assert.strictEqual(clientTrainersA.data.trainers[0].name, 'Trainer A');

    const trainerCrossClient = await httpReq(server, {
      path: `/api/trainer/clients/${clientUserB._id}`,
      headers: authTrainerA,
    });
    assert.ok([403, 404].includes(trainerCrossClient.status));

    const adminCrossTrainerClient = await httpReq(server, {
      path: `/api/trainer/clients/${clientUserB._id}`,
      headers: authAdminA,
    });
    assert.ok([403, 404].includes(adminCrossTrainerClient.status), 'Admin A must not bypass tenant isolation on /api/trainer/clients/:clientId');

    const exA = await httpReq(server, {
      method: 'POST',
      path: '/api/trainer/exercises',
      headers: authTrainerA,
      body: { name: 'Bench Press', category: 'STRENGTH', primaryMuscle: 'Chest' },
    });
    const exB = await httpReq(server, {
      method: 'POST',
      path: '/api/trainer/exercises',
      headers: authTrainerB,
      body: { name: 'Bench Press', category: 'STRENGTH', primaryMuscle: 'Chest' },
    });
    assert.strictEqual(exA.status, 201);
    assert.strictEqual(exB.status, 201, 'Both gyms must be able to create same-named Exercise');

    console.log('ALL PHASE 2.5 MULTI-TENANT SECURITY AUDIT TESTS PASSED!');
  } finally {
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
})();
