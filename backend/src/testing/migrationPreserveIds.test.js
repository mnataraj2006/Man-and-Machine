const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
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
            // raw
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
  const env = await createTestEnvironment('migration_preserve_ids');
  let server;
  try {
    process.env.AUTO_SEED_DEFAULT_SAAS_PLANS = 'true';
    const Tenant = require('../models/Tenant');
    const Branch = require('../models/Branch');
    const User = require('../models/User');
    const ClientProfile = require('../models/ClientProfile');
    const Membership = require('../models/Membership');
    const BiometricDevice = require('../models/BiometricDevice');
    const BiometricEnrollment = require('../models/BiometricEnrollment');
    const BiometricUserMapping = require('../models/BiometricUserMapping');
    const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
    const SaasPlan = require('../models/SaasPlan');
    const SaasSubscription = require('../models/SaasSubscription');
    const saasSubscriptionService = require('../services/saasSubscriptionService');
    const MigrationSession = require('../models/MigrationSession');
    const { stageAndReconcileSourceRows } = require('../services/migrationReconciliationService');
    const { generateMigrationPreview, executeMigrationSession } = require('../services/migrationExecutionService');
    const app = require('../server');

    server = await new Promise((resolve) => {
      const s = http.createServer(app);
      s.listen(0, '127.0.0.1', () => resolve(s));
    });
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    await saasSubscriptionService.ensureDefaultPlans();
    const proPlan =
      (await SaasPlan.findOne({ status: 'PUBLISHED' }).sort({ sortOrder: -1 }).lean()) ||
      (await SaasPlan.create({
        code: 'PRO_PRESERVE',
        name: 'Pro Preserve',
        monthlyPrice: 1000,
        annualPrice: 10000,
        status: 'PUBLISHED',
        enabledFeatures: ['MEMBERSHIP_MANAGEMENT', 'MIGRATION_CENTER', 'BIOMETRIC_DEVICE'],
      }));

    const tenant = await Tenant.create({
      name: 'Preserve IDs Gym',
      slug: 'preserve-ids-gym',
      contactEmail: 'preserve@test.local',
      contactPhone: '9000000200',
      city: 'Chennai',
      status: 'ACTIVE',
    });
    await SaasSubscription.create({
      subscriptionNumber: `SUB-PRES-${Date.now()}`,
      tenantId: tenant._id,
      planId: proPlan._id,
      billingInterval: 'ANNUAL',
      status: 'ACTIVE',
      startDate: new Date(),
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 365 * 86400000),
      nextBillingDate: new Date(Date.now() + 365 * 86400000),
    });

    const branch = await Branch.create({
      tenantId: tenant._id,
      name: 'Main Branch',
      city: 'Chennai',
      code: 'MBP',
      status: 'ACTIVE',
    });

    const admin = await User.create({
      name: 'Preserve Admin',
      email: 'presadmin@test.local',
      phone: '9000000201',
      password: 'Password@123',
      role: 'ADMIN',
      tenantId: tenant._id,
      status: 'ACTIVE',
    });
    const token = jwt.sign(
      { id: String(admin._id), role: admin.role, tenantId: String(tenant._id), tokenVersion: 0 },
      process.env.JWT_SECRET || 'test-jwt-secret-key',
      { expiresIn: '1h' }
    );
    const headers = { Authorization: `Bearer ${token}` };

    // Device already has physical user PIN 1208 enrolled with face template
    const device = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 201,
      deviceName: 'Entry Gate',
      serialNumber: 'SN-PRES-01',
      manufacturer: 'eSSL',
      model: 'X2008',
      supportsRemoteEnrollment: true,
      lastSeenAt: new Date(),
      isActive: true,
      discoveredUsers: [
        { biometricUserId: '1208', name: 'Member 1208', faceEnrolled: true, fingerprintEnrolled: false },
      ],
    });

    // 1. Migrate non-continuous original IDs: 101, 205, 507, 1208, 1450
    const importedIds = ['101', '205', '507', '1208', '1450'];
    const rows = importedIds.map((id, idx) => ({
      'Member ID': id,
      'Biometric PIN': id,
      'Full Name': `Member ${id}`,
      Phone: `944000010${idx}`,
      Plan: 'Monthly',
      'Start Date': new Date().toISOString().slice(0, 10),
      'Expiry Date': new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    }));

    const session = await MigrationSession.create({
      name: 'Preserve IDs Migration',
      tenantId: tenant._id,
      createdBy: admin._id,
      status: 'MAPPING',
      scenario: 'SOFTWARE_AND_DEVICE',
      config: {
        destinationBranchId: branch._id,
        selectedDeviceIds: [device._id],
        syncBiometricsAfterMigration: true,
        conflictPolicy: 'SKIP',
      },
    });

    const mapping = {
      'Member ID': 'legacyMemberId',
      'Biometric PIN': 'biometricPin',
      'Full Name': 'fullName',
      Phone: 'phone',
      Plan: 'planName',
      'Start Date': 'startDate',
      'Expiry Date': 'expiryDate',
    };

    await stageAndReconcileSourceRows({
      session,
      sourceId: 'src-preserve',
      category: 'MEMBERS',
      rows,
      mapping,
    });
    await generateMigrationPreview({ sessionId: session._id, tenantId: tenant._id, actorUserId: admin._id });
    await MigrationSession.updateOne({ _id: session._id }, { $set: { status: 'APPROVED' } });
    await executeMigrationSession({ sessionId: session._id, tenantId: tenant._id, actorUserId: admin._id, batchSize: 50 });

    // Verify all 5 members retained their exact original IDs & PINs
    for (const id of importedIds) {
      const prof = await ClientProfile.findOne({ tenantId: tenant._id, clientId: id }).lean();
      assert.ok(prof, `Member with preserved ID ${id} must exist`);
      assert.strictEqual(prof.memberIdSource, 'LEGACY_RETAINED');
      const enr = await BiometricEnrollment.findOne({ tenantId: tenant._id, clientProfileId: prof._id }).lean();
      assert.ok(enr);
      assert.strictEqual(enr.biometricUserId, id);
    }

    // Verify physical user 1208 was reused (EXISTING_ENROLLMENT_VERIFIED + faceEnrollmentStatus=ENROLLED) and NOT overwritten!
    const prof1208 = await ClientProfile.findOne({ tenantId: tenant._id, clientId: '1208' }).lean();
    const enr1208 = await BiometricEnrollment.findOne({ tenantId: tenant._id, clientProfileId: prof1208._id }).lean();
    assert.strictEqual(enr1208.status, 'EXISTING_ENROLLMENT_VERIFIED');
    assert.strictEqual(enr1208.faceEnrollmentStatus, 'ENROLLED');
    const overwriteCmd1208 = await BiometricDeviceCommand.countDocuments({
      deviceId: device._id,
      targetPin: '1208',
      commandType: 'DATA_UPDATE_USERINFO',
    });
    assert.strictEqual(overwriteCmd1208, 0, 'Existing physical user 1208 must NOT be overwritten');

    // 2. Register a new member directly in GymOS -> must receive 1451 (next sequential ID above 1450)
    const regRes = await requestJson(
      baseUrl,
      'POST',
      '/api/admin/clients',
      { name: 'New Post Mig', phone: '9440000999', branchId: String(branch._id), createLoginAccess: false },
      headers
    );
    assert.strictEqual(regRes.status, 201);
    assert.strictEqual(regRes.body.client.clientId, '1451', 'Next sequential ID after 1450 must be 1451');

    // 3. Test Scenario B (Same ID 101, different phone) & Scenario C (Same phone, different ID 999)
    const conflictSession = await MigrationSession.create({
      name: 'Conflict Check',
      tenantId: tenant._id,
      createdBy: admin._id,
      status: 'MAPPING',
      scenario: 'SOFTWARE_ONLY',
      config: { destinationBranchId: branch._id, conflictPolicy: 'SKIP' },
    });
    const conflictStage = await stageAndReconcileSourceRows({
      session: conflictSession,
      sourceId: 'src-conflict',
      category: 'MEMBERS',
      rows: [
        { 'Member ID': '101', 'Biometric PIN': '101', 'Full Name': 'Impostor 101', Phone: '9111111111' },
        { 'Member ID': '999', 'Biometric PIN': '999', 'Full Name': 'Member 205', Phone: '9440000101' },
      ],
      mapping,
    });
    assert.strictEqual(conflictStage.conflictCount, 2, 'Scenario B and Scenario C must both be flagged for review');

    // 4. Test Legacy ID Recovery for a previously migrated member (clientId: 1452, legacyMemberId: 305)
    const oldMigrated = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      legacyMemberId: '305',
      memberIdSource: 'UNIFIED_SEQUENCE',
      name: 'Old Sequenced Member',
      phone: '9440000305',
    });
    const previewRec = await requestJson(baseUrl, 'GET', '/api/migration/reconcile-legacy-ids/preview', null, headers);
    assert.strictEqual(previewRec.status, 200);
    const item305 = previewRec.body.items.find((i) => i.profileId === String(oldMigrated._id));
    assert.ok(item305);
    assert.strictEqual(item305.originalExternalId, '305');
    assert.strictEqual(item305.conflictStatus, 'READY');

    const applyRec = await requestJson(
      baseUrl,
      'POST',
      '/api/migration/reconcile-legacy-ids/apply',
      { profileIds: [String(oldMigrated._id)] },
      headers
    );
    assert.strictEqual(applyRec.status, 200);
    assert.strictEqual(applyRec.body.updatedCount, 1);

    const recovered = await ClientProfile.findById(oldMigrated._id).lean();
    assert.strictEqual(recovered.clientId, '305');
    assert.strictEqual(recovered.memberIdSource, 'RECONCILED_FROM_PIN');

    console.log('ALL ORIGINAL MEMBER ID & BIOMETRIC PIN PRESERVATION TESTS PASSED!');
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
