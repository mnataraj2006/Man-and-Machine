const path = require('path');
const http = require('http');

const backendRoot = path.resolve(__dirname, '../../backend');
const mongoose = require(path.join(backendRoot, 'node_modules/mongoose'));
const { createTestEnvironment, assertFixture, markTestServer } = require(path.join(backendRoot, 'src/testing/testEnvironment'));

// Ensure isolated test environment variables before loading backend app
process.env.NODE_ENV = 'test';
process.env.AUTO_SEED_DEFAULT_SAAS_PLANS = 'true';
process.env.MFA_ENCRYPTION_KEY =
  process.env.MFA_ENCRYPTION_KEY || '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
let Tenant, SaasPlan, SaasSubscription, saasSubscriptionService, sandboxPaymentPolicyService, Branch, User, ClientProfile, TrainerProfile;
let Employee, MembershipPlan, Membership, BiometricDevice, FinanceConfig, SupportTicket, initSocketServer, app;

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

  if (sandboxPaymentPolicyService) {
    await sandboxPaymentPolicyService.setReusableAccessCode({
      accessCode: 'QaSandboxCode2026',
      enabled: true,
      actorUser: platformOwner,
    }).catch(() => {});
  }

  return { branch, adminUser, platformOwner, trainerUser, trainerProfile, clientUser, clientProfile, employee, plan };
}

async function start() {
  const fixture = await createTestEnvironment({ name: 'playwright_browser' });
  await assertFixture(fixture);
  process.env.ADMS_SHARED_SECRET = 'qa-adms-test-secret';
  process.env.BIOMETRIC_REMOTE_USER_SYNC = 'true';
  process.env.ALLOW_SANDBOX_PAYMENTS = 'true';
  process.env.PORT = process.env.QA_API_PORT || '5055';
  process.env.CLIENT_URL = 'http://127.0.0.1:4173,http://localhost:4173';
  process.env.FRONTEND_URL = 'http://127.0.0.1:4173';
  Tenant = require(path.join(backendRoot, 'src/models/Tenant'));
  SaasPlan = require(path.join(backendRoot, 'src/models/SaasPlan'));
  SaasSubscription = require(path.join(backendRoot, 'src/models/SaasSubscription'));
  saasSubscriptionService = require(path.join(backendRoot, 'src/services/saasSubscriptionService'));
  sandboxPaymentPolicyService = require(path.join(backendRoot, 'src/services/sandboxPaymentPolicyService'));
  Branch = require(path.join(backendRoot, 'src/models/Branch'));
  User = require(path.join(backendRoot, 'src/models/User'));
  ClientProfile = require(path.join(backendRoot, 'src/models/ClientProfile'));
  TrainerProfile = require(path.join(backendRoot, 'src/models/TrainerProfile'));
  Employee = require(path.join(backendRoot, 'src/models/Employee'));
  MembershipPlan = require(path.join(backendRoot, 'src/models/MembershipPlan'));
  Membership = require(path.join(backendRoot, 'src/models/Membership'));
  BiometricDevice = require(path.join(backendRoot, 'src/models/BiometricDevice'));
  FinanceConfig = require(path.join(backendRoot, 'src/models/FinanceConfig'));
  SupportTicket = require(path.join(backendRoot, 'src/models/SupportTicket'));
  initSocketServer = require(path.join(backendRoot, 'src/services/socketService')).initSocketServer;
  app = require(path.join(backendRoot, 'src/server'));
  await seedTestData();

  const port = Number(process.env.PORT || 5055);
  const server = markTestServer(http.createServer(app), fixture);
  initSocketServer(server, { origin: true, credentials: true });

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  await fixture.verifyServer(server);
  const health = await fetch(`http://127.0.0.1:${port}/api/health`);
  if (!health.ok) throw new Error('Isolated API fixture identity check failed before browser tests.');
  console.log(`[QA-TEST-SERVER] Isolated API + MongoMemoryServer listening on http://127.0.0.1:${port}`);

  const shutdown = async () => {
    await new Promise((resolve) => server.close(resolve));
    await fixture.cleanup();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start().catch((err) => {
  console.error('[QA-TEST-SERVER] Failed to start:', err);
  process.exit(1);
});
