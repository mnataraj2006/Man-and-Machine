const Tenant = require('../backend/src/models/Tenant');
const Branch = require('../backend/src/models/Branch');
const User = require('../backend/src/models/User');
const ClientProfile = require('../backend/src/models/ClientProfile');
const MembershipPlan = require('../backend/src/models/MembershipPlan');
const Membership = require('../backend/src/models/Membership');
const Payment = require('../backend/src/models/Payment');
const Invoice = require('../backend/src/models/Invoice');
const Attendance = require('../backend/src/models/Attendance');
const BiometricDevice = require('../backend/src/models/BiometricDevice');
const BiometricEnrollment = require('../backend/src/models/BiometricEnrollment');
const BiometricUserMapping = require('../backend/src/models/BiometricUserMapping');
const generateToken = require('../backend/src/utils/generateToken');

async function seedTenantsAndUsers({
  tenantCount = 10,
  membersPerTenant = 100,
  attendancePerTenant = 200,
} = {}) {
  const tenants = [];
  const branches = [];
  const admins = [];
  const plans = [];

  for (let t = 0; t < tenantCount; t += 1) {
    tenants.push({
      name: `LoadTest Gym ${t + 1}`,
      slug: `load-gym-${t + 1}`,
      status: 'ACTIVE',
      config: { admsBridgeKey: `load-bridge-key-${t + 1}` },
    });
  }
  const createdTenants = await Tenant.insertMany(tenants);

  for (let t = 0; t < createdTenants.length; t += 1) {
    branches.push({
      tenantId: createdTenants[t]._id,
      name: `Gym ${t + 1} Main`,
      city: `City${t + 1}`,
      code: `G${String(t + 1).padStart(2, '0')}`,
      isActive: true,
    });
  }
  const createdBranches = await Branch.insertMany(branches);

  for (let t = 0; t < createdTenants.length; t += 1) {
    admins.push({
      tenantId: createdTenants[t]._id,
      branchId: null,
      name: `Admin ${t + 1}`,
      email: `load-admin-${t + 1}@example.test`,
      phone: `98000${String(t + 1).padStart(5, '0')}`,
      password: 'Password123!',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    plans.push({
      tenantId: createdTenants[t]._id,
      name: `Gold Plan ${t + 1}`,
      durationDays: 30,
      price: 1500,
      isActive: true,
    });
  }
  const createdAdmins = await User.insertMany(admins);
  const createdPlans = await MembershipPlan.insertMany(plans);

  const clientUsers = [];
  const clientProfiles = [];
  const memberships = [];
  const payments = [];
  const invoices = [];
  const attendances = [];
  const devices = [];
  const enrollments = [];
  const mappings = [];

  const now = new Date();
  const nextMonth = new Date(now.getTime() + 30 * 86400000);

  for (let t = 0; t < createdTenants.length; t += 1) {
    const tenant = createdTenants[t];
    const branch = createdBranches[t];
    const plan = createdPlans[t];

    const device = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 1,
      deviceName: `Entrance ${t + 1}`,
      serialNumber: `SN-LOAD-${t + 1}`,
      devicePurpose: 'CHECK_IN',
      isActive: true,
    });
    devices.push(device);

    const userBatch = [];
    for (let m = 0; m < membersPerTenant; m += 1) {
      userBatch.push({
        tenantId: tenant._id,
        branchId: branch._id,
        name: `Member ${t + 1}-${m + 1}`,
        email: `load-mem-${t + 1}-${m + 1}@example.test`,
        phone: `97${String(t).padStart(3, '0')}${String(m).padStart(5, '0')}`,
        password: 'Password123!',
        role: 'CLIENT',
        status: 'ACTIVE',
      });
    }
    const insertedUsers = await User.insertMany(userBatch);

    const profileBatch = insertedUsers.map((u, m) => ({
      tenantId: tenant._id,
      userId: u._id,
      branchId: branch._id,
      clientId: `C-${t + 1}-${String(m + 1).padStart(4, '0')}`,
      name: u.name,
      phone: u.phone,
      email: u.email,
      status: 'ACTIVE',
    }));
    const insertedProfiles = await ClientProfile.insertMany(profileBatch);

    const memBatch = insertedProfiles.map((p, m) => ({
      tenantId: tenant._id,
      userId: insertedUsers[m]._id,
      clientProfileId: p._id,
      branchId: branch._id,
      planId: plan._id,
      planName: plan.name,
      startDate: now,
      expiryDate: nextMonth,
      status: 'ACTIVE',
    }));
    const insertedMems = await Membership.insertMany(memBatch);

    for (let m = 0; m < Math.min(20, insertedProfiles.length); m += 1) {
      const p = insertedProfiles[m];
      const u = insertedUsers[m];
      invoices.push({
        tenantId: tenant._id,
        invoiceNumber: `INV-${t + 1}-${String(m + 1).padStart(5, '0')}`,
        clientId: u._id,
        clientProfileId: p._id,
        branchId: branch._id,
        membershipId: insertedMems[m]._id,
        description: plan.name,
        subtotal: 1500,
        totalAmount: 1500,
        paidAmount: 1500,
        balanceAmount: 0,
        status: 'PAID',
        invoiceDate: now,
      });
      payments.push({
        tenantId: tenant._id,
        userId: u._id,
        clientProfileId: p._id,
        branchId: branch._id,
        membershipId: insertedMems[m]._id,
        amount: 1500,
        paymentMethod: 'CASH',
        status: 'PAID',
        description: plan.name,
        transactionId: `TXN-LD-${t + 1}-${m + 1}`,
        date: now,
      });
    }

    for (let a = 0; a < attendancePerTenant; a += 1) {
      const idx = a % insertedProfiles.length;
      const dt = new Date(now.getTime() - (a % 30) * 86400000);
      attendances.push({
        tenantId: tenant._id,
        userId: insertedUsers[idx]._id,
        clientProfileId: insertedProfiles[idx]._id,
        branchId: branch._id,
        date: dt,
        checkInTime: dt,
        method: 'MANUAL',
      });
    }

    // Enroll first 20 members per tenant for biometric load tests
    for (let b = 0; b < Math.min(20, insertedProfiles.length); b += 1) {
      const pin = String(100 + b);
      enrollments.push({
        tenantId: tenant._id,
        clientProfileId: insertedProfiles[b]._id,
        userId: insertedUsers[b]._id,
        branchId: branch._id,
        biometricUserId: pin,
        status: 'ENROLLED',
        consentStatus: 'GRANTED',
      });
      mappings.push({
        tenantId: tenant._id,
        clientProfileId: insertedProfiles[b]._id,
        userId: insertedUsers[b]._id,
        branchId: branch._id,
        deviceId: device._id,
        biometricUserId: pin,
        isActive: true,
      });
    }

    clientUsers.push(...insertedUsers);
    clientProfiles.push(...insertedProfiles);
    memberships.push(...insertedMems);
  }

  if (invoices.length) await Invoice.insertMany(invoices);
  if (payments.length) await Payment.insertMany(payments);
  if (attendances.length) await Attendance.insertMany(attendances);
  if (enrollments.length) await BiometricEnrollment.insertMany(enrollments);
  if (mappings.length) await BiometricUserMapping.insertMany(mappings);

  const tenantContexts = createdTenants.map((tenant, idx) => ({
    tenant,
    branch: createdBranches[idx],
    admin: createdAdmins[idx],
    plan: createdPlans[idx],
    device: devices[idx],
    token: generateToken(createdAdmins[idx]._id, 0, tenant._id),
    bridgeKey: `load-bridge-key-${idx + 1}`,
  }));

  return { tenantContexts, totalMembers: clientProfiles.length, totalAttendances: attendances.length };
}

module.exports = { seedTenantsAndUsers };
