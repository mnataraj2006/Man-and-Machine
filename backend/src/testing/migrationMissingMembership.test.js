const assert = require('assert');
const http = require('http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'migration_missing_membership' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const ClientProfile = require('../models/ClientProfile');
  const Membership = require('../models/Membership');
  const MembershipPlan = require('../models/MembershipPlan');
  const Payment = require('../models/Payment');
  const migrationExecutionService = require('../services/migrationExecutionService');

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

  const api = async (path, { method = 'GET', token, body, formData } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(formData ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: formData || (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  try {
    const saasPlan = await SaasPlan.create({
      name: 'Ent Mig Mem',
      code: 'ENT_MIG_MEM',
      pricing: { monthly: 4999, quarterly: 13999, annual: 49999 },
      enabledFeatures: ['MIGRATION_CENTER', 'BIOMETRIC_INTEGRATION'],
      limits: { maxMembers: 1000, maxBranches: 10, maxDevices: 20, maxEmployees: 200 },
    });
    const tenant = await Tenant.create({ name: 'MemFix Gym', slug: 'memfix-gym', code: 'MEMFIX', email: 'o@memfix.test', status: 'ACTIVE' });
    await SaasSubscription.create({
      tenantId: tenant._id,
      planId: saasPlan._id,
      subscriptionNumber: 'SUB-MEM-1',
      status: 'ACTIVE',
      billingCycle: 'MONTHLY',
      startDate: new Date(),
      endDate: new Date(Date.now() + 86400000 * 30),
    });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main', code: 'M1', city: 'Chennai', isActive: true });
    const admin = await User.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Admin',
      email: 'a@memfix.test',
      phone: '9876500099',
      password: 'Password123!',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    const token = signToken(admin);

    const plan = await MembershipPlan.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Annual Pro',
      durationDays: 365,
      price: 10000,
      isActive: true,
    });

    // Simulate 158 already-imported members: 4 have memberships, 154 have NO membership
    const csvRows = ['Original Member ID,Full Name,Phone Number,Plan Name,Joining Date,Expiry Date'];
    for (let i = 1; i <= 158; i += 1) {
      const idStr = String(1000 + i);
      const phone = `97${String(10000000 + i)}`;
      const expiry = i === 158 ? '2024-01-01' : '2027-06-01'; // 158 is expired, 1..157 are active
      csvRows.push(`${idStr},Member ${i},${phone},Annual Pro,2026-06-01,${expiry}`);

      const cp = await ClientProfile.create({
        tenantId: tenant._id,
        branchId: branch._id,
        clientId: idStr,
        legacyMemberId: idStr,
        name: `Member ${i}`,
        phone,
        status: 'ACTIVE',
      });
      if (i <= 4) {
        await Membership.create({
          tenantId: tenant._id,
          branchId: branch._id,
          clientProfileId: cp._id,
          planId: plan._id,
          planName: 'Annual Pro',
          startDate: new Date('2026-06-01'),
          expiryDate: new Date(expiry),
          durationDays: 365,
          status: 'ACTIVE',
        });
      }
    }

    // Re-upload the 158-member CSV with conflictPolicy: 'SKIP' and Joining Date (no Start Date!)
    const cr = await api('/api/migration/sessions', {
      method: 'POST',
      token,
      body: { name: 'Restore 154 Memberships', migrationType: 'MEMBERS', branchId: branch._id },
    });
    assert.strictEqual(cr.status, 201);
    const sid = cr.data.session._id;

    const form = new FormData();
    form.append('category', 'MEMBERS');
    form.append('file', new Blob([csvRows.join('\n')], { type: 'text/csv' }), '158.csv');
    const up = await api(`/api/migration/sessions/${sid}/upload`, { method: 'POST', token, formData: form });
    assert.strictEqual(up.status, 200);
    const sourceId = up.data.sourceId;

    await api(`/api/migration/sessions/${sid}/config`, {
      method: 'PUT',
      token,
      body: {
        config: { destinationBranchId: branch._id, conflictPolicy: 'SKIP' },
        columnMappings: {
          [sourceId]: {
            'Original Member ID': 'legacyMemberId',
            'Full Name': 'fullName',
            'Phone Number': 'phone',
            'Plan Name': 'planName',
            'Joining Date': 'joiningDate',
            'Expiry Date': 'expiryDate',
          },
        },
      },
    });
    await api(`/api/migration/sessions/${sid}/restage`, { method: 'POST', token });
    const pv = await api(`/api/migration/sessions/${sid}/preview`, { method: 'POST', token });
    assert.strictEqual(pv.status, 200);
    const preview = pv.data.summary || pv.data.previewSummary || pv.data.session?.previewSummary;
    assert.strictEqual(preview.membershipsToImport, 154, '154 existing members missing a membership should be queued for restoration');

    await api(`/api/migration/sessions/${sid}/approve`, { method: 'POST', token });
    await migrationExecutionService.executeMigrationSession({
      sessionId: sid,
      tenantId: tenant._id,
      actorUserId: admin._id,
      batchSize: 100,
    });

    const totalProfiles = await ClientProfile.countDocuments({ tenantId: tenant._id });
    const totalMemberships = await Membership.countDocuments({ tenantId: tenant._id });
    const activeMemberships = await Membership.countDocuments({ tenantId: tenant._id, status: 'ACTIVE' });
    const expiredMemberships = await Membership.countDocuments({ tenantId: tenant._id, status: 'EXPIRED' });
    const totalPayments = await Payment.countDocuments({ tenantId: tenant._id });

    assert.strictEqual(totalProfiles, 158, 'Must not create duplicate member profiles');
    assert.strictEqual(totalMemberships, 158, 'All 158 members must now have 1 membership (4 untouched + 154 restored)');
    assert.strictEqual(activeMemberships, 157, '157 future-expiry memberships must be ACTIVE');
    assert.strictEqual(expiredMemberships, 1, 'Past-expiry membership must be EXPIRED, not ACTIVE');
    assert.strictEqual(totalPayments, 0, 'Must not generate artificial payment records');

    console.log('✅ Missing memberships restored cleanly for all 154/158 members!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('❌ migrationMissingMembership.test.js failed:', err);
  process.exit(1);
});
