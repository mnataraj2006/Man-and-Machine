/**
 * Targeted Verification Suite for Centralized Employee Activity & Audit Reports.
 * Verifies:
 * - Append-only immutability
 * - Sensitive data redaction
 * - Exact before/after diff calculation
 * - Mandatory reason validation for sensitive actions
 * - Member modification, plan price change, extension & deletion report views
 * - Server-side RBAC (RECEPTIONIST blocked from audit reports; ADMIN/OWNER allowed)
 * - Tenant isolation
 * - Audit export logging
 */

const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const { createTestEnvironment } = require('./testEnvironment');
const { markTestServer } = require('../scripts/testSafetyGuard');

async function run() {
  const env = await createTestEnvironment({ name: 'reports_employee_audit' });
  const app = require('../server');

  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const User = require('../models/User');
  const SaasPlan = require('../models/SaasPlan');
  const SaasSubscription = require('../models/SaasSubscription');
  const ClientProfile = require('../models/ClientProfile');
  const MembershipPlan = require('../models/MembershipPlan');
  const PlatformAuditLog = require('../models/PlatformAuditLog');
  const employeeAuditService = require('../services/employeeAuditService');

  const server = markTestServer(http.createServer(app), env);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const signToken = (u) =>
    jwt.sign(
      { id: String(u._id), role: u.role, tenantId: String(u.tenantId), tokenVersion: u.tokenVersion || 0 },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );

  const api = async (path, { method = 'GET', token, body } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  try {
    const saasPlan = await SaasPlan.create({
      name: 'Audit Test Plan',
      code: 'AUDIT_TEST_PLAN',
      pricing: { monthly: 1500, quarterly: 4000, annual: 15000 },
      enabledFeatures: ['MEMBER_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT', 'FINANCIAL_ANALYTICS', 'ADVANCED_REPORTS'],
      limits: { maxMembers: 1000, maxBranches: 5, maxDevices: 5, maxEmployees: 20 },
    });

    const tenantA = await Tenant.create({ name: 'Audit Gym A', slug: `audit-a-${Date.now()}`, status: 'ACTIVE', saasPlanId: saasPlan._id });
    const tenantB = await Tenant.create({ name: 'Audit Gym B', slug: `audit-b-${Date.now()}`, status: 'ACTIVE', saasPlanId: saasPlan._id });
    await Promise.all([
      SaasSubscription.create({ subscriptionNumber: `SUB-AA-${Date.now()}`, tenantId: tenantA._id, planId: saasPlan._id, status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86400000) }),
      SaasSubscription.create({ subscriptionNumber: `SUB-AB-${Date.now()}`, tenantId: tenantB._id, planId: saasPlan._id, status: 'ACTIVE', billingCycle: 'MONTHLY', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86400000) }),
    ]);

    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Main A', city: 'Chennai', code: 'MA', isActive: true });
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Main B', city: 'Madurai', code: 'MB', isActive: true });

    const ownerA = await User.create({ tenantId: tenantA._id, name: 'Owner A', email: 'ownera@audit.local', phone: '9100000001', password: 'Password@123', role: 'GYM_OWNER', status: 'ACTIVE' });
    const recepA = await User.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Reception A', email: 'recepa@audit.local', phone: '9100000002', password: 'Password@123', role: 'RECEPTIONIST', status: 'ACTIVE' });
    const ownerB = await User.create({ tenantId: tenantB._id, name: 'Owner B', email: 'ownerb@audit.local', phone: '9100000003', password: 'Password@123', role: 'GYM_OWNER', status: 'ACTIVE' });

    const tokenOwnerA = signToken(ownerA);
    const tokenRecepA = signToken(recepA);
    const tokenOwnerB = signToken(ownerB);

    // 1. Sensitive data redaction + exact diff calculation
    const memberA = await ClientProfile.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Arun', phone: '9999988888' });
    await employeeAuditService.recordAuditEvent({
      tenantId: tenantA._id,
      branchId: branchA._id,
      actor: ownerA,
      module: 'MEMBERS',
      action: 'MEMBER_PROFILE_UPDATED',
      targetEntity: 'ClientProfile',
      targetId: String(memberA._id),
      entityDisplayId: memberA.clientId,
      entityName: 'Arun',
      previousState: { phone: '9999988888', password: 'old-secret-value', notes: 'a' },
      newState: { phone: '9999977777', password: 'new-secret-value', notes: 'a' },
      reason: 'Updated contact number',
      computeDiff: true,
    });
    const storedLog = await PlatformAuditLog.findOne({ tenantId: tenantA._id, action: 'MEMBER_PROFILE_UPDATED' }).lean();
    assert.ok(storedLog.changedFields.includes('phone'));
    assert.ok(!storedLog.changedFields.includes('notes'));
    assert.equal(storedLog.previousState.password, '[REDACTED]');
    assert.equal(storedLog.newState.password, '[REDACTED]');
    console.log('PASS: 1. Diff captures only changed fields and redacts sensitive keys');

    // 2. Append-only immutability
    let immutableBlocked = false;
    try {
      await PlatformAuditLog.updateOne({ _id: storedLog._id }, { $set: { reason: 'tampered' } });
    } catch {
      immutableBlocked = true;
    }
    assert.equal(immutableBlocked, true);
    console.log('PASS: 2. Audit log records are immutable and append-only');

    // 3. Mandatory reason validation
    assert.throws(() => employeeAuditService.assertReasonProvided('   ', 'Delete member'), { code: 'AUDIT_REASON_REQUIRED' });
    assert.equal(employeeAuditService.assertReasonProvided('Medical leave', 'Extension'), 'Medical leave');
    console.log('PASS: 3. Mandatory reason validation rejects whitespace-only reasons');

    // 4. Dedicated audit report events
    await employeeAuditService.recordAuditEvent({
      tenantId: tenantA._id,
      branchId: branchA._id,
      actor: ownerA,
      module: 'MEMBERSHIP_EXTENSIONS',
      action: 'MEMBERSHIP_COMPLIMENTARY_EXTENSION',
      targetEntity: 'Membership',
      targetId: 'mem-1',
      entityDisplayId: memberA.clientId,
      entityName: 'Arun',
      previousState: { expiryDate: '2026-12-31' },
      newState: { expiryDate: '2027-01-30', additionalDays: 30, extensionType: 'Complimentary' },
      reason: 'Medical leave extension',
    });

    const plan = await MembershipPlan.create({ tenantId: tenantA._id, name: 'Silver', durationDays: 30, price: 1500, isActive: true });
    await employeeAuditService.recordAuditEvent({
      tenantId: tenantA._id,
      actor: ownerA,
      module: 'PLANS',
      action: 'PLAN_PRICE_CHANGED',
      targetEntity: 'MembershipPlan',
      targetId: String(plan._id),
      entityName: 'Silver',
      previousState: { price: 1500 },
      newState: { price: 1800 },
      reason: 'Annual pricing update',
    });

    // 5. RBAC: Receptionist MUST be denied access to audit reports
    const recepAudit = await api('/api/reports/audit', { token: tokenRecepA });
    assert.equal(recepAudit.status, 403);
    console.log('PASS: 4. Receptionist denied access to audit reports (403)');

    // 6. Owner A can query centralized audit + specialized views
    const ownerAudit = await api('/api/reports/audit?preset=last_30_days', { token: tokenOwnerA });
    assert.equal(ownerAudit.status, 200, `ownerAudit failed: ${JSON.stringify(ownerAudit.data)}`);
    assert.ok(ownerAudit.data.rows.length >= 3);
    assert.ok(ownerAudit.data.kpis.totalActivities >= 3);
    assert.ok(ownerAudit.data.kpis.membershipExtensions >= 1);

    const extReport = await api('/api/reports/membership-extensions?preset=last_30_days', { token: tokenOwnerA });
    assert.equal(extReport.status, 200);
    assert.equal(extReport.data.rows.length, 1);

    const planReport = await api('/api/reports/plan-changes?preset=last_30_days', { token: tokenOwnerA });
    assert.equal(planReport.status, 200);
    assert.equal(planReport.data.rows.length, 1);

    const modReport = await api('/api/reports/member-modifications?preset=last_30_days', { token: tokenOwnerA });
    assert.equal(modReport.status, 200);
    assert.equal(modReport.data.rows.length, 1);
    console.log('PASS: 5. Centralized & specialized audit report endpoints return accurate scoped data');

    // 7. Tenant isolation: Owner B sees 0 events from Tenant A
    const ownerBAudit = await api('/api/reports/audit?preset=last_30_days', { token: tokenOwnerB });
    assert.equal(ownerBAudit.status, 200);
    assert.equal(ownerBAudit.data.rows.length, 0);
    console.log('PASS: 6. Tenant isolation strictly enforced on audit reports');

    // 8. Export audit logging endpoint
    const expLog = await api('/api/reports/audit/export-log', {
      method: 'POST',
      token: tokenOwnerA,
      body: { reportKey: 'audit', format: 'CSV', rowCount: 3 },
    });
    assert.equal(expLog.status, 200);
    const expEvent = await PlatformAuditLog.findOne({ tenantId: tenantA._id, action: 'AUDIT_EXPORTED' }).lean();
    assert.ok(expEvent);
    console.log('PASS: 7. Sensitive report exports are themselves audited');

    console.log('\nALL 7 REPORTS & EMPLOYEE AUDIT TESTS PASSED.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await env.cleanup();
  }
  process.exit(0);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
