const path = require('path');
const crypto = require('crypto');

const backendNodeModules = path.resolve(__dirname, '../../../backend/node_modules');
if (!module.paths.includes(backendNodeModules)) {
  module.paths.unshift(backendNodeModules);
}

const passwordService = require('../../../backend/src/services/passwordService');

const SaasPlan = require('../../../backend/src/models/SaasPlan');
const SaasSubscription = require('../../../backend/src/models/SaasSubscription');
const Tenant = require('../../../backend/src/models/Tenant');
const Branch = require('../../../backend/src/models/Branch');
const User = require('../../../backend/src/models/User');
const ClientProfile = require('../../../backend/src/models/ClientProfile');
const MembershipPlan = require('../../../backend/src/models/MembershipPlan');
const Membership = require('../../../backend/src/models/Membership');
const Invoice = require('../../../backend/src/models/Invoice');
const Payment = require('../../../backend/src/models/Payment');
const Expense = require('../../../backend/src/models/Expense');
const Employee = require('../../../backend/src/models/Employee');
const Attendance = require('../../../backend/src/models/Attendance');
const BiometricDevice = require('../../../backend/src/models/BiometricDevice');

const HIST_DAYS = Number(process.env.HIST_DAYS || 0);
const DATASET_PROFILES = {
  small: { gyms: 10, clientsPerGym: 100, branchesPerGym: 2, devicesPerGym: 2, histDays: HIST_DAYS || 30 },
  medium: { gyms: 50, clientsPerGym: 200, branchesPerGym: 2, devicesPerGym: 2, histDays: HIST_DAYS || 90 },
  growing: { gyms: 100, clientsPerGym: 300, branchesPerGym: 2, devicesPerGym: 2, histDays: HIST_DAYS || 365 },
  large: { gyms: 250, clientsPerGym: 500, branchesPerGym: 2, devicesPerGym: 2, histDays: HIST_DAYS || 365 },
  enterprise: { gyms: 500, clientsPerGym: 500, branchesPerGym: 2, devicesPerGym: 2, histDays: HIST_DAYS || 365 },
  extended: { gyms: 1000, clientsPerGym: 500, branchesPerGym: 2, devicesPerGym: 2, histDays: HIST_DAYS || 730 },
};

async function seedDataset(size = 'small') {
  const profile = DATASET_PROFILES[size] || DATASET_PROFILES.small;
  const t0 = Date.now();
  const passwordPlain = 'GymOSPerf!2026';
  const passwordHash = await passwordService.hashPassword(passwordPlain);

  const plan = await SaasPlan.create({
    name: 'Growth SaaS',
    code: `PERF_GROWTH_${Date.now()}`,
    pricing: { monthly: 2999, quarterly: 7999, annual: 29990 },
    maxBranches: 10,
    maxClients: 5000,
    maxDevices: 20,
    enabledFeatures: [
      'CLIENT_LOGIN',
      'CLIENT_PORTAL',
      'MEMBERSHIP_MANAGEMENT',
      'FINANCIAL_ANALYTICS',
      'ADVANCED_REPORTS',
      'BIOMETRIC_INTEGRATION',
      'TRAINER_MANAGEMENT',
      'WORKOUT_MANAGEMENT',
      'ATTENDANCE_TRACKING',
      'FITNESS_PROGRESS',
    ],
    isActive: true,
  });

  const platformOwner = await User.create({
    name: 'Platform Perf Owner',
    email: 'perf.owner@gymos.local',
    phone: '9999999999',
    password: passwordPlain,
    role: 'PLATFORM_OWNER',
    isActive: true,
    status: 'ACTIVE',
  });

  const manifestTenants = [];
  const devices = [];
  const allClientCreds = [];
  const allTrainerCreds = [];

  for (let g = 0; g < profile.gyms; g++) {
    const slug = `perf-gym-${g + 1}`;
    const isNoisyLarge = g === 0 && profile.gyms >= 10;
    const clientTarget = isNoisyLarge ? profile.clientsPerGym * 2 : profile.clientsPerGym;

    const tenant = await Tenant.create({
      name: `Perf Gym ${g + 1}`,
      slug,
      ownerName: `Owner ${g + 1}`,
      ownerEmail: `admin.${slug}@gymos.local`,
      ownerPhone: `90000${String(g + 1).padStart(5, '0')}`,
      planId: plan._id,
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
      enabledFeatures: plan.enabledFeatures,
      limits: { maxBranches: 10, maxClients: 5000, maxDevices: 20 },
    });

    await SaasSubscription.create({
      tenantId: tenant._id,
      planId: plan._id,
      subscriptionNumber: `SUB-PERF-${g + 1}-${crypto.randomBytes(2).toString('hex')}`,
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
    });

    const branches = [];
    for (let b = 0; b < profile.branchesPerGym; b++) {
      branches.push({
        tenantId: tenant._id,
        name: `${tenant.name} Branch ${b + 1}`,
        city: b === 0 ? 'Chennai' : 'Coimbatore',
        code: `G${g + 1}B${b + 1}`,
        address: `${b + 1}00 Perf Ave`,
        phone: `91000${String(g * 10 + b).padStart(5, '0')}`,
        isActive: true,
      });
    }
    const insertedBranches = await Branch.insertMany(branches);

    const adminUser = await User.create({
      tenantId: tenant._id,
      branchId: insertedBranches[0]._id,
      name: `Admin ${g + 1}`,
      email: `admin.${slug}@gymos.local`,
      phone: `92000${String(g + 1).padStart(5, '0')}`,
      password: passwordPlain,
      role: 'ADMIN',
      isActive: true,
      status: 'ACTIVE',
    });

    const trainerUser = await User.create({
      tenantId: tenant._id,
      branchId: insertedBranches[0]._id,
      name: `Trainer ${g + 1}`,
      email: `trainer.${slug}@gymos.local`,
      phone: `93000${String(g + 1).padStart(5, '0')}`,
      password: passwordPlain,
      role: 'TRAINER',
      isActive: true,
      status: 'ACTIVE',
    });

    const mPlan = await MembershipPlan.create({
      tenantId: tenant._id,
      name: 'Monthly Pro',
      durationDays: 30,
      price: 1500,
      isActive: true,
      branchPricing: insertedBranches.map((br) => ({
        branchId: br._id,
        basePrice: 1500,
        registrationFee: 0,
        finalPrice: 1500,
      })),
    });

    // Biometric devices
    for (let d = 0; d < profile.devicesPerGym; d++) {
      const serial = `K6DEV-${String(g + 1).padStart(4, '0')}-${d + 1}`;
      const dev = await BiometricDevice.create({
        tenantId: tenant._id,
        branchId: insertedBranches[d % insertedBranches.length]._id,
        deviceId: g * 10 + d + 1,
        serialNumber: serial,
        deviceName: `Gate ${d + 1}`,
        manufacturer: 'ZKTeco',
        model: 'X2008',
        status: 'ONLINE',
        isActive: true,
        purpose: 'ATTENDANCE',
        lastHeartbeatAt: new Date(),
      });
      devices.push({ tenantId: String(tenant._id), branchId: String(dev.branchId), serialNumber: serial });
    }

    // Batch-insert clients, memberships, invoices, payments, attendance
    const userDocs = [];
    const clientDocs = [];
    const membershipDocs = [];
    const invoiceDocs = [];
    const paymentDocs = [];
    const attendanceDocs = [];

    const now = Date.now();
    for (let c = 0; c < clientTarget; c++) {
      const br = insertedBranches[c % insertedBranches.length];
      const uId = new (require('mongoose').Types.ObjectId)();
      const cId = new (require('mongoose').Types.ObjectId)();
      const bioUserId = String(1000 + c);
      const email = `client.${g + 1}.${c + 1}@gymos.local`;
      const statusRoll = c % 10;
      const mStatus = statusRoll === 0 ? 'EXPIRED' : statusRoll === 9 ? 'SUSPENDED' : 'ACTIVE';

      userDocs.push({
        _id: uId,
        tenantId: tenant._id,
        branchId: br._id,
        name: `Member ${g + 1}-${c + 1}`,
        email,
        phone: `8${String((g * 1000 + c) % 1000000000).padStart(9, '0')}`,
        password: passwordHash,
        role: 'CLIENT',
        isActive: mStatus !== 'SUSPENDED',
        status: mStatus === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
      });

      clientDocs.push({
        _id: cId,
        tenantId: tenant._id,
        branchId: br._id,
        userId: uId,
        clientId: `G${g + 1}-C${String(c + 1).padStart(4, '0')}`,
        name: `Member ${g + 1}-${c + 1}`,
        email,
        phone: `8${String((g * 1000 + c) % 1000000000).padStart(9, '0')}`,
        status: mStatus === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
        biometricUserId: bioUserId,
        biometricEnrolled: true,
        biometricConsentGiven: true,
        assignedTrainerId: trainerUser._id,
      });

      const start = new Date(now - (c % profile.histDays) * 86400000);
      const end = new Date(start.getTime() + (mStatus === 'EXPIRED' ? -2 : 30) * 86400000);
      const mId = new (require('mongoose').Types.ObjectId)();
      membershipDocs.push({
        _id: mId,
        tenantId: tenant._id,
        branchId: br._id,
        clientId: cId,
        planId: mPlan._id,
        planName: mPlan.name,
        durationDays: 30,
        startDate: start,
        endDate: end,
        amount: 1500,
        status: mStatus,
      });

      const invId = new (require('mongoose').Types.ObjectId)();
      const isPending = c % 5 === 0;
      const paid = isPending ? 700 : 1500;
      const bal = 1500 - paid;
      invoiceDocs.push({
        _id: invId,
        tenantId: tenant._id,
        branchId: br._id,
        clientId: cId,
        membershipId: mId,
        invoiceNumber: `INV-${g + 1}-${c + 1}-${crypto.randomBytes(2).toString('hex')}`,
        category: 'MEMBERSHIP_PURCHASE',
        description: 'Monthly Pro Membership',
        subtotal: 1500,
        totalAmount: 1500,
        paidAmount: paid,
        balanceAmount: bal,
        status: isPending ? 'PARTIALLY_PAID' : 'PAID',
        issuedAt: start,
      });

      paymentDocs.push({
        tenantId: tenant._id,
        branchId: br._id,
        userId: uId,
        clientProfileId: cId,
        invoiceId: invId,
        membershipId: mId,
        amount: paid,
        paymentMethod: 'CASH',
        status: 'PAID',
        date: start,
      });

      // 2 historical attendance records per client
      for (let a = 0; a < 2; a++) {
        attendanceDocs.push({
          tenantId: tenant._id,
          branchId: br._id,
          clientId: cId,
          userId: uId,
          checkInTime: new Date(now - (a + 1) * 86400000),
          source: 'BIOMETRIC',
          status: 'PRESENT',
          biometricUserId: bioUserId,
        });
      }

      if (c < 5) {
        allClientCreds.push({ tenantId: String(tenant._id), branchId: String(br._id), email, password: passwordPlain, clientId: String(cId) });
      }
    }

    for (let i = 0; i < userDocs.length; i += 1000) {
      await User.insertMany(userDocs.slice(i, i + 1000), { ordered: false });
      await ClientProfile.insertMany(clientDocs.slice(i, i + 1000), { ordered: false });
      await Membership.insertMany(membershipDocs.slice(i, i + 1000), { ordered: false });
      await Invoice.insertMany(invoiceDocs.slice(i, i + 1000), { ordered: false });
      await Payment.insertMany(paymentDocs.slice(i, i + 1000), { ordered: false });
    }
    for (let i = 0; i < attendanceDocs.length; i += 2000) {
      await Attendance.insertMany(attendanceDocs.slice(i, i + 2000), { ordered: false });
    }
    await Employee.create({
      tenantId: tenant._id,
      branchId: insertedBranches[0]._id,
      name: `Staff ${g + 1}`,
      phone: `94000${String(g + 1).padStart(5, '0')}`,
      role: 'RECEPTIONIST',
      status: 'ACTIVE',
    }).catch(() => {});
    await Expense.create({
      tenantId: tenant._id,
      branchId: insertedBranches[0]._id,
      title: 'Electricity & Maintenance',
      category: 'UTILITIES',
      amount: 4500,
      paymentMethod: 'UPI',
      date: new Date(),
      createdBy: adminUser._id,
    }).catch(() => {});

    allTrainerCreds.push({ tenantId: String(tenant._id), branchId: String(insertedBranches[0]._id), email: trainerUser.email, password: passwordPlain });
    manifestTenants.push({
      tenantId: String(tenant._id),
      slug,
      branchIds: insertedBranches.map((b) => String(b._id)),
      adminEmail: adminUser.email,
      password: passwordPlain,
      planId: String(mPlan._id),
      sampleClientIds: clientDocs.slice(0, 10).map((c) => String(c._id)),
      sampleInvoiceIds: invoiceDocs.filter((i) => i.balanceAmount > 0).slice(0, 10).map((i) => String(i._id)),
      sampleBioPins: clientDocs.slice(0, 10).map((c) => c.biometricUserId),
    });
  }

  return {
    datasetSize: size,
    profile,
    seedDurationMs: Date.now() - t0,
    platformOwner: { email: platformOwner.email, password: passwordPlain },
    tenants: manifestTenants,
    trainers: allTrainerCreds,
    clients: allClientCreds,
    devices,
  };
}

module.exports = { seedDataset, DATASET_PROFILES };
