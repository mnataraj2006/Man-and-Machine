const path = require('path');
const http = require('http');

const backendRoot = path.resolve(__dirname, '../../backend');
const { MongoMemoryServer } = require(path.join(backendRoot, 'node_modules/mongodb-memory-server'));
const mongoose = require(path.join(backendRoot, 'node_modules/mongoose'));

// Ensure isolated test environment variables before loading backend app
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'qa-playwright-isolated-jwt-secret';
process.env.ADMS_SHARED_SECRET = process.env.ADMS_SHARED_SECRET || 'qa-adms-test-secret';
process.env.PORT = process.env.QA_API_PORT || '5055';
process.env.CLIENT_URL = 'http://127.0.0.1:4173,http://localhost:4173';
process.env.FRONTEND_URL = 'http://127.0.0.1:4173';

const Tenant = require(path.join(backendRoot, 'src/models/Tenant'));
const SaasPlan = require(path.join(backendRoot, 'src/models/SaasPlan'));
const SaasSubscription = require(path.join(backendRoot, 'src/models/SaasSubscription'));
const saasSubscriptionService = require(path.join(backendRoot, 'src/services/saasSubscriptionService'));
const Branch = require(path.join(backendRoot, 'src/models/Branch'));
const User = require(path.join(backendRoot, 'src/models/User'));
const ClientProfile = require(path.join(backendRoot, 'src/models/ClientProfile'));
const TrainerProfile = require(path.join(backendRoot, 'src/models/TrainerProfile'));
const Employee = require(path.join(backendRoot, 'src/models/Employee'));
const MembershipPlan = require(path.join(backendRoot, 'src/models/MembershipPlan'));
const Membership = require(path.join(backendRoot, 'src/models/Membership'));
const BiometricDevice = require(path.join(backendRoot, 'src/models/BiometricDevice'));
const FinanceConfig = require(path.join(backendRoot, 'src/models/FinanceConfig'));
const SupportTicket = require(path.join(backendRoot, 'src/models/SupportTicket'));
const { initSocketServer } = require(path.join(backendRoot, 'src/services/socketService'));
const app = require(path.join(backendRoot, 'src/server'));

async function seedTestData() {
  await saasSubscriptionService.ensureDefaultPlans();
  const proPlan =
    (await SaasPlan.findOne({ enabledFeatures: 'CLIENT_PORTAL', status: 'PUBLISHED' }).sort({ sortOrder: -1 }).lean()) ||
    (await SaasPlan.findOne({ code: { $in: ['PREMIUM', 'ENTERPRISE', 'PROFESSIONAL'] } }).lean()) ||
    (await SaasPlan.findOne().lean());

  const tenant = await Tenant.create({
    name: 'Man & Machine QA Gym',
    slug: 'qa-gym',
    contactEmail: 'qa.admin@manandmachine.test',
    contactPhone: '9876500010',
    city: 'Kovilpatti',
    status: 'ACTIVE',
  });

  if (proPlan) {
    await SaasSubscription.create({
      subscriptionNumber: `SUB-QA-${Date.now()}`,
      tenantId: tenant._id,
      planId: proPlan._id,
      billingInterval: 'ANNUAL',
      status: 'ACTIVE',
      startDate: new Date(),
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 365 * 86400000),
      nextBillingDate: new Date(Date.now() + 365 * 86400000),
    });
  }

  const branch = await Branch.create({
    tenantId: tenant._id,
    name: 'Kovilpatti Main',
    city: 'Kovilpatti',
    code: 'KVP',
    address: '100 QA Fitness Road, Kovilpatti',
    phone: '9876500001',
    isActive: true,
  });

  await Branch.create({
    tenantId: tenant._id,
    name: 'Karur Branch',
    city: 'Karur',
    code: 'KRR',
    address: '200 QA Fitness Road, Karur',
    phone: '9876500002',
    isActive: true,
  });

  await FinanceConfig.create({
    tenantId: tenant._id,
    branchId: branch._id,
    gstEnabled: false,
    gstRate: 18,
    invoicePrefix: 'MM-QA',
  }).catch(() => {});

  const password = 'QaPassword@123';

  const adminUser = await User.create({
    tenantId: tenant._id,
    name: 'QA Super Admin',
    email: 'qa.admin@manandmachine.test',
    phone: '9876500010',
    password,
    role: 'ADMIN',
    status: 'ACTIVE',
    branchId: null,
  });

  const platformOwner = await User.create({
    name: 'QA Platform Owner',
    email: 'qa.platform@manandmachine.test',
    phone: '9876500099',
    password,
    role: 'PLATFORM_OWNER',
    status: 'ACTIVE',
    tenantId: null,
    branchId: null,
  });

  const trainerUser = await User.create({
    tenantId: tenant._id,
    name: 'QA Coach Vikram',
    email: 'qa.trainer@manandmachine.test',
    phone: '9876500011',
    password,
    role: 'TRAINER',
    status: 'ACTIVE',
    branchId: branch._id,
  });

  const trainerProfile = await TrainerProfile.create({
    tenantId: tenant._id,
    userId: trainerUser._id,
    branchId: branch._id,
    specialization: 'Strength & Conditioning',
    experienceYears: 6,
    qualification: 'CSCS',
    employmentStatus: 'FULL_TIME',
  });

  const clientUser = await User.create({
    tenantId: tenant._id,
    name: 'QA Client Arjun',
    email: 'qa.client@manandmachine.test',
    phone: '9876500012',
    password,
    role: 'CLIENT',
    status: 'ACTIVE',
    branchId: branch._id,
  });

  const clientProfile = await ClientProfile.create({
    tenantId: tenant._id,
    userId: clientUser._id,
    name: 'QA Client Arjun',
    email: 'qa.client@manandmachine.test',
    phone: '9876500012',
    branchId: branch._id,
    trainerId: trainerUser._id,
    registrationSource: 'SELF_REGISTERED',
    accountAccessStatus: 'ACTIVE',
  });

  const plan = await MembershipPlan.create({
    tenantId: tenant._id,
    name: 'QA Pro Monthly',
    code: 'QA-M1',
    description: 'Isolated QA Monthly Plan',
    durationDays: 30,
    durationMonths: 1,
    price: 2000,
    isActive: true,
    isFeatured: true,
    benefits: ['Gym Access', 'Biometric Entry'],
    branchPricing: [
      {
        branchId: branch._id,
        isAvailable: true,
        basePrice: 2000,
        joiningFee: 0,
        discountType: 'NONE',
        discountValue: 0,
        finalPrice: 2000,
      },
    ],
  });

  await Membership.create({
    tenantId: tenant._id,
    userId: clientUser._id,
    clientProfileId: clientProfile._id,
    branchId: branch._id,
    planId: plan._id,
    planName: plan.name,
    durationDays: 30,
    amount: 2000,
    status: 'ACTIVE',
    startDate: new Date(),
    expiryDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    paymentStatus: 'PAID',
  });

  const employee = await Employee.create({
    tenantId: tenant._id,
    employeeId: 'EMP001',
    fullName: 'QA Employee Suresh',
    phone: '9876500013',
    email: 'qa.employee@manandmachine.test',
    department: 'Operations',
    designation: 'Front Desk',
    branchId: branch._id,
    employmentStatus: 'ACTIVE',
    createdBy: adminUser._id,
  });

  await BiometricDevice.create({
    tenantId: tenant._id,
    deviceId: 1,
    deviceName: 'Kovilpatti QA X2008',
    serialNumber: 'QA-X2008-001',
    branchId: branch._id,
    model: 'eSSL X2008',
    isActive: true,
    status: 'ONLINE',
    lastSeenAt: new Date(),
  });

  await SupportTicket.create({
    ticketNumber: 'TKT-QA001',
    tenantId: tenant._id,
    createdByUserId: adminUser._id,
    subject: 'QA Biometric Sync Inquiry',
    description: 'Need verification on X2008 ADMS push interval.',
    category: 'BIOMETRIC',
    priority: 'MEDIUM',
    status: 'OPEN',
    messages: [
      {
        senderUserId: adminUser._id,
        senderRole: 'ADMIN',
        senderName: adminUser.name,
        body: 'Need verification on X2008 ADMS push interval.',
        isInternalNote: false,
      },
    ],
  });

  return { branch, adminUser, platformOwner, trainerUser, trainerProfile, clientUser, clientProfile, employee, plan };
}

async function start() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await seedTestData();

  const port = Number(process.env.PORT || 5055);
  const server = http.createServer(app);
  initSocketServer(server, { origin: true, credentials: true });

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  console.log(`[QA-TEST-SERVER] Isolated API + MongoMemoryServer listening on http://127.0.0.1:${port}`);

  const shutdown = async () => {
    await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    await mongod.stop();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('[QA-TEST-SERVER] Failed to start:', err);
  process.exit(1);
});
