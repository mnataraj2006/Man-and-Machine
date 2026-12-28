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
            // raw text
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
  const env = await createTestEnvironment('migration_reconciliation_222');
  let server;
  try {
    process.env.AUTO_SEED_DEFAULT_SAAS_PLANS = 'true';
    const Tenant = require('../models/Tenant');
    const Branch = require('../models/Branch');
    const User = require('../models/User');
    const ClientProfile = require('../models/ClientProfile');
    const SaasPlan = require('../models/SaasPlan');
    const SaasSubscription = require('../models/SaasSubscription');
    const saasSubscriptionService = require('../services/saasSubscriptionService');
    const MigrationSession = require('../models/MigrationSession');
    const { stageAndReconcileSourceRows, computeSessionReconciliationSummary } = require('../services/migrationReconciliationService');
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
        code: 'PRO_MIG',
        name: 'Pro Mig',
        monthlyPrice: 1000,
        annualPrice: 10000,
        status: 'PUBLISHED',
        enabledFeatures: ['MEMBERSHIP_MANAGEMENT', 'MIGRATION_CENTER'],
      }));

    const tenant = await Tenant.create({
      name: 'Migration QA Gym',
      slug: 'mig-qa-222',
      contactEmail: 'mig@test.local',
      contactPhone: '9000000100',
      city: 'Chennai',
      status: 'ACTIVE',
    });
    await SaasSubscription.create({
      subscriptionNumber: `SUB-MIG-${Date.now()}`,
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
      code: 'MB1',
      status: 'ACTIVE',
    });

    const admin = await User.create({
      name: 'Mig Admin',
      email: 'migadmin@test.local',
      phone: '9000000101',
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

    // 1. Seed 197 existing active members + 1 soft-deleted (archived) member
    const existingDocs = [];
    for (let i = 1; i <= 197; i++) {
      existingDocs.push({
        tenantId: tenant._id,
        branchId: branch._id,
        legacyMemberId: `OLD-${i}`,
        name: `Existing Member ${i}`,
        phone: `97000${String(i).padStart(5, '0')}`,
      });
    }
    // Insert sequentially or via create so clientId allocates cleanly
    for (const d of existingDocs) {
      await ClientProfile.create(d);
    }

    const archivedMember = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      legacyMemberId: 'OLD-ARCHIVED',
      name: 'Archived Member One',
      phone: '9799900001',
      isDeleted: true,
      deletedAt: new Date(),
      status: 'INACTIVE',
    });

    // 2. Build exact 222-record dataset:
    // - 197 existing matches (OLD-1 .. OLD-197)
    // - 10 genuinely new members (NEW-1 .. NEW-10)
    // - 5 within-file duplicate rows (repeating NEW-1 .. NEW-5)
    // - 5 invalid rows (missing name)
    // - 1 archived member match (OLD-ARCHIVED)
    // - 4 more genuinely new members (NEW-11 .. NEW-14)
    // Total = 197 + 10 + 5 + 5 + 1 + 4 = 222!
    const rows222 = [];
    for (let i = 1; i <= 197; i++) {
      rows222.push({
        'Member ID': `OLD-${i}`,
        'Full Name': `Existing Member ${i}`,
        Phone: `97000${String(i).padStart(5, '0')}`,
        Plan: 'Monthly',
      });
    }
    for (let i = 1; i <= 10; i++) {
      rows222.push({
        'Member ID': `NEW-${i}`,
        'Full Name': `New Member ${i}`,
        Phone: `98111${String(i).padStart(5, '0')}`,
        Plan: 'Monthly',
      });
    }
    for (let i = 1; i <= 5; i++) {
      rows222.push({
        'Member ID': `NEW-${i}`,
        'Full Name': `New Member ${i}`,
        Phone: `98111${String(i).padStart(5, '0')}`,
        Plan: 'Monthly',
      });
    }
    for (let i = 1; i <= 5; i++) {
      rows222.push({
        'Member ID': `INV-${i}`,
        'Full Name': '',
        Phone: `98222${String(i).padStart(5, '0')}`,
        Plan: 'Monthly',
      });
    }
    rows222.push({
      'Member ID': 'OLD-ARCHIVED',
      'Full Name': 'Archived Member One',
      Phone: '9799900001',
      Plan: 'Monthly',
    });
    for (let i = 11; i <= 14; i++) {
      rows222.push({
        'Member ID': `NEW-${i}`,
        'Full Name': `New Member ${i}`,
        Phone: `98111${String(i).padStart(5, '0')}`,
        Plan: 'Monthly',
      });
    }
    assert.strictEqual(rows222.length, 222);

    const session222 = await MigrationSession.create({
      name: 'QA 222 Migration',
      tenantId: tenant._id,
      createdBy: admin._id,
      status: 'MAPPING',
      scenario: 'SOFTWARE_ONLY',
      config: { destinationBranchId: branch._id, conflictPolicy: 'SKIP' },
    });

    const mapping = {
      'Member ID': 'legacyMemberId',
      'Full Name': 'fullName',
      Phone: 'phone',
      Plan: 'planName',
    };

    const stageRes = await stageAndReconcileSourceRows({
      session: session222,
      sourceId: 'src-222',
      category: 'MEMBERS',
      rows: rows222,
      mapping,
    });
    assert.strictEqual(stageRes.stagedCount, 222, 'All 222 records must be staged without truncation');

    // Verify API endpoint returns paginated 50 rows AND full 222 reconciliationSummary
    const listRes = await requestJson(
      baseUrl,
      'GET',
      `/api/migration/sessions/${session222._id}/staging?page=1&limit=50`,
      null,
      headers
    );
    assert.strictEqual(listRes.status, 200);
    assert.strictEqual(listRes.body.records.length, 50);
    assert.strictEqual(listRes.body.total, 222);
    assert.strictEqual(listRes.body.totalPages, 5);

    const rec = listRes.body.reconciliationSummary;
    assert.strictEqual(rec.totalUploaded, 222);
    assert.strictEqual(rec.existingMembers, 197, 'Existing matches must be 197');
    assert.strictEqual(rec.newMembers, 14, 'New members must be 14');
    assert.strictEqual(rec.duplicateRows, 5, 'Within-file duplicates must be 5 (NOT 197!)');
    assert.strictEqual(rec.invalidRecords, 5, 'Invalid records must be 5');
    assert.strictEqual(rec.archivedMatches, 1, 'Archived matches must be 1');
    assert.strictEqual(
      rec.needsReview,
      11,
      'Action-needed needsReview count must include 5 invalid + 5 pending duplicates + 1 pending archived'
    );
    assert.strictEqual(
      rec.newMembers + rec.existingMembers + rec.archivedMatches + rec.duplicateRows + rec.invalidRecords,
      222,
      'Primary mutually exclusive classifications must sum to 222'
    );
    assert.strictEqual(
      rec.decisionCounts.createNew +
        rec.decisionCounts.updateExisting +
        rec.decisionCounts.keepExisting +
        rec.decisionCounts.skipDuplicate +
        rec.decisionCounts.requiresReview +
        rec.decisionCounts.invalidBlocked,
      222,
      'Mutually exclusive decisionCounts must sum to 222'
    );

    // Verify page 5 contains records 201..222
    const page5 = await requestJson(
      baseUrl,
      'GET',
      `/api/migration/sessions/${session222._id}/staging?page=5&limit=50`,
      null,
      headers
    );
    assert.strictEqual(page5.body.records.length, 22);

    // 3. Large dataset test (1,000 records)
    const rows1000 = [];
    for (let i = 1; i <= 1000; i++) {
      rows1000.push({
        'Member ID': `BULK-${i}`,
        'Full Name': `Bulk Member ${i}`,
        Phone: `96000${String(i).padStart(5, '0')}`,
        Plan: 'Quarterly',
      });
    }
    const session1000 = await MigrationSession.create({
      name: 'QA 1000 Migration',
      tenantId: tenant._id,
      createdBy: admin._id,
      status: 'MAPPING',
      scenario: 'SOFTWARE_ONLY',
      config: { destinationBranchId: branch._id, conflictPolicy: 'SKIP' },
    });
    const stage1000 = await stageAndReconcileSourceRows({
      session: session1000,
      sourceId: 'src-1000',
      category: 'MEMBERS',
      rows: rows1000,
      mapping,
    });
    assert.strictEqual(stage1000.stagedCount, 1000);
    const sum1000 = await computeSessionReconciliationSummary(session1000._id, tenant._id);
    assert.strictEqual(sum1000.totalUploaded, 1000);
    assert.strictEqual(sum1000.newMembers, 1000);

    console.log('ALL 222-RECORD & 1000-RECORD MIGRATION RECONCILIATION TESTS PASSED!');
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
