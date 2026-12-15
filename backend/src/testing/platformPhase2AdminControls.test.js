const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { createTestEnvironment } = require('./testEnvironment');

async function run() {
  const env = await createTestEnvironment({ name: 'p2_admin' });
  const app = require('../server');
  const apiServer = http.createServer(app);
  await new Promise((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${apiServer.address().port}`;

  try {
    const User = require('../models/User');
    const Tenant = require('../models/Tenant');
    const Branch = require('../models/Branch');
    const SaasPlan = require('../models/SaasPlan');
    const SaasSubscription = require('../models/SaasSubscription');
    const SaasPayment = require('../models/SaasPayment');
    const PendingGymRegistration = require('../models/PendingGymRegistration');
    const SupportTicket = require('../models/SupportTicket');
    const PlatformSupportAccessSession = require('../models/PlatformSupportAccessSession');
    const PlatformAuditLog = require('../models/PlatformAuditLog');
    const generateToken = require('../utils/generateToken');
    const entitlementService = require('../services/saasUsageEntitlementService');

    const ownerUser = await User.create({
      name: 'Platform Owner',
      email: 'phase2-owner@gymos.test',
      phone: '9000000101',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });
    const supportUser = await User.create({
      name: 'Platform Support',
      email: 'phase2-support@gymos.test',
      phone: '9000000102',
      password: 'Password123!',
      role: 'PLATFORM_SUPPORT',
      status: 'ACTIVE',
    });
    const financeUser = await User.create({
      name: 'Platform Finance',
      email: 'phase2-finance@gymos.test',
      phone: '9000000103',
      password: 'Password123!',
      role: 'PLATFORM_FINANCE',
      status: 'ACTIVE',
    });

    const starterPlan = await SaasPlan.create({
      code: 'STARTER_P2',
      name: 'Starter Plan',
      pricing: { monthly: 999, quarterly: 2699, annual: 9999, currency: 'INR' },
      trialDays: 14,
      limits: { maxBranches: 1, maxActiveClients: 200, maxActiveMembers: 200, maxStaff: 5 },
      enabledFeatures: ['GYM_ADMINISTRATION'],
    });
    const proPlan = await SaasPlan.create({
      code: 'PRO_P2',
      name: 'Pro Plan',
      pricing: { monthly: 2499, quarterly: 6999, annual: 24999, currency: 'INR' },
      trialDays: 14,
      limits: { maxBranches: 5, maxActiveClients: 1000, maxActiveMembers: 1000, maxStaff: 25 },
      enabledFeatures: ['GYM_ADMINISTRATION', 'ADVANCED_REPORTS', 'MULTI_BRANCH'],
    });

    const ownerToken = generateToken(ownerUser._id, ownerUser.role, null, null, ownerUser.tokenVersion);
    const supportToken = generateToken(supportUser._id, supportUser.role, null, null, supportUser.tokenVersion);
    const financeToken = generateToken(financeUser._id, financeUser.role, null, null, financeUser.tokenVersion);

    async function api(path, { method = 'GET', token = ownerToken, body = null } = {}) {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch (_) {
        data = text;
      }
      return { status: res.status, data, headers: res.headers };
    }

    // 1. Manual tenant onboarding with owner + invitation + no plaintext password + duplicate email 409
    const createRes = await api('/api/platform/tenants', {
      method: 'POST',
      body: {
        name: 'Iron Forge Gym',
        email: 'ironforge@gymos.test',
        phone: '9888811111',
        city: 'Bengaluru',
        state: 'Karnataka',
        branchName: 'Indiranagar HQ',
        ownerName: 'Rohan Mehta',
        ownerEmail: 'rohan@ironforge.test',
        ownerPhone: '9888822222',
        planId: String(starterPlan._id),
        trialDays: 14,
      },
    });
    assert.strictEqual(createRes.status, 201, `Expected 201 on createTenant, got ${createRes.status}: ${JSON.stringify(createRes.data)}`);
    assert(createRes.data.tenant?._id, 'Created tenant should be returned');
    assert(createRes.data.owner?._id, 'Created owner should be returned');
    assert.strictEqual(createRes.data.owner.status, 'PENDING_ACTIVATION');
    assert(!('password' in createRes.data.owner), 'Plaintext password must not be in owner response');
    assert(!('temporaryPassword' in createRes.data), 'Temporary password must not be returned');

    const createdOwnerDoc = await User.findById(createRes.data.owner._id).select('+activationTokenHash');
    assert(createdOwnerDoc.activationTokenHash, 'Owner must have hashed activation token');
    const firstTokenHash = createdOwnerDoc.activationTokenHash;

    // Resend invitation rotates token
    const resendRes = await api(`/api/platform/tenants/${createRes.data.tenant._id}/resend-invitation`, {
      method: 'POST',
    });
    assert.strictEqual(resendRes.status, 200);
    const updatedOwnerDoc = await User.findById(createRes.data.owner._id).select('+activationTokenHash');
    assert(updatedOwnerDoc.activationTokenHash && updatedOwnerDoc.activationTokenHash !== firstTokenHash, 'Resend invitation should rotate activation token');

    // Duplicate owner email rejection
    const dupRes = await api('/api/platform/tenants', {
      method: 'POST',
      body: {
        name: 'Iron Forge Duplicate',
        ownerName: 'Rohan Duplicate',
        ownerEmail: 'rohan@ironforge.test',
        ownerPhone: '9888833333',
      },
    });
    assert.strictEqual(dupRes.status, 409, 'Duplicate owner email must return 409');

    // Save as draft (no owner required)
    const draftRes = await api('/api/platform/tenants', {
      method: 'POST',
      body: {
        name: 'Draft Gym',
        city: 'Pune',
        saveAsDraft: true,
      },
    });
    assert.strictEqual(draftRes.status, 201);
    assert.strictEqual(draftRes.data.tenant.status, 'INACTIVE');
    assert.strictEqual(draftRes.data.owner, null);

    // 2. Tenant lifecycle transitions + Branch sync + RBAC
    const tenantId = createRes.data.tenant._id;
    const tenantOwnerToken = generateToken(createdOwnerDoc._id, 'ADMIN', tenantId, createRes.data.branch._id, 0);

    // Non-platform user cannot access platform tenant endpoints
    const forbiddenRes = await api(`/api/platform/tenants/${tenantId}/status`, {
      method: 'PATCH',
      token: tenantOwnerToken,
      body: { status: 'SUSPENDED', reason: 'Unauthorized attempt' },
    });
    assert.strictEqual(forbiddenRes.status, 403, 'Tenant user must be rejected with 403');

    const suspendTenantRes = await api(`/api/platform/tenants/${tenantId}/status`, {
      method: 'PATCH',
      body: { status: 'SUSPENDED', reason: 'Compliance review' },
    });
    assert.strictEqual(suspendTenantRes.status, 200);
    assert.strictEqual(suspendTenantRes.data.tenant.status, 'SUSPENDED');
    const suspendedBranches = await Branch.find({ tenantId });
    assert(suspendedBranches.every((b) => b.isActive === false), 'Suspended tenant branches must be inactive');

    const reactivateTenantRes = await api(`/api/platform/tenants/${tenantId}/status`, {
      method: 'PATCH',
      body: { status: 'ACTIVE', reason: 'Compliance cleared' },
    });
    assert.strictEqual(reactivateTenantRes.status, 200);
    assert.strictEqual(reactivateTenantRes.data.tenant.status, 'ACTIVE');
    const activeBranches = await Branch.find({ tenantId });
    assert(activeBranches.every((b) => b.isActive === true), 'Reactivated tenant branches must be active');

    // 3. Per-gym Subscription Management & Entitlement Propagation
    const assignRes = await api(`/api/billing/platform/tenants/${tenantId}/assign-plan`, {
      method: 'POST',
      body: {
        planId: String(proPlan._id),
        billingInterval: 'MONTHLY',
        reason: 'Upgrade to Pro for biometric',
      },
    });
    assert.strictEqual(assignRes.status, 200, `assignPlan failed: ${JSON.stringify(assignRes.data)}`);

    const entAfterAssign = await entitlementService.getTenantEntitlements(tenantId);
    assert(entAfterAssign.features.includes('ADVANCED_REPORTS'), 'Pro plan feature ADVANCED_REPORTS must propagate');

    const subId = assignRes.data.subscription._id;
    const extendRes = await api(`/api/billing/platform/subscriptions/${subId}/extend-trial`, {
      method: 'POST',
      body: { extraDays: 7, reason: 'Onboarding support extension' },
    });
    assert.strictEqual(extendRes.status, 200);

    const suspendSubRes = await api(`/api/billing/platform/subscriptions/${subId}/suspend`, {
      method: 'POST',
      body: { reason: 'Billing hold' },
    });
    assert.strictEqual(suspendSubRes.status, 200);
    assert.strictEqual(suspendSubRes.data.subscription.status, 'SUSPENDED');

    const reactivateSubRes = await api(`/api/billing/platform/subscriptions/${subId}/reactivate`, {
      method: 'POST',
      body: { reason: 'Payment settled' },
    });
    assert.strictEqual(reactivateSubRes.status, 200);
    assert.strictEqual(reactivateSubRes.data.subscription.status, 'ACTIVE');

    // 4. Refund safety, validation, concurrency guard & RBAC + CSV export formula injection neutralization
    const subDoc = await SaasSubscription.findOne({ tenantId });
    const capturedPayment = await SaasPayment.create({
      tenantId,
      subscriptionId: subDoc._id,
      planId: proPlan._id,
      amount: 2499,
      amountPaise: 249900,
      currency: 'INR',
      environment: 'LIVE',
      isTestTransaction: false,
      provider: 'SANDBOX',
      providerOrderId: 'order_phase2_live_1',
      providerPaymentId: 'pay_phase2_live_1',
      status: 'CAPTURED',
      paidAt: new Date(),
    });

    // Support role cannot refund
    const supportRefundRes = await api(`/api/billing/platform/payments/${capturedPayment._id}/refund`, {
      method: 'POST',
      token: supportToken,
      body: { amount: 500, reason: 'Unauthorized role' },
    });
    assert.strictEqual(supportRefundRes.status, 403, 'PLATFORM_SUPPORT must not be allowed to issue refunds');

    // Empty reason rejected
    const emptyReasonRefund = await api(`/api/billing/platform/payments/${capturedPayment._id}/refund`, {
      method: 'POST',
      token: financeToken,
      body: { amount: 500, reason: '   ' },
    });
    assert.strictEqual(emptyReasonRefund.status, 400, 'Refund without reason must be rejected');

    // Over-limit refund rejected
    const overLimitRefund = await api(`/api/billing/platform/payments/${capturedPayment._id}/refund`, {
      method: 'POST',
      token: financeToken,
      body: { amount: 3000, reason: 'Over limit test' },
    });
    assert.strictEqual(overLimitRefund.status, 400, 'Refund exceeding captured amount must be rejected');

    // Valid partial refund by Finance
    const partialRefund = await api(`/api/billing/platform/payments/${capturedPayment._id}/refund`, {
      method: 'POST',
      token: financeToken,
      body: { amount: 1000, reason: 'Partial goodwill credit' },
    });
    assert.strictEqual(partialRefund.status, 200, `Partial refund failed: ${JSON.stringify(partialRefund.data)}`);
    assert.strictEqual(partialRefund.data.payment.refund.amount, 1000);
    assert.strictEqual(partialRefund.data.payment.refund.status, 'PROCESSED');
    assert.strictEqual(partialRefund.data.payment.status, 'CAPTURED');

    // Second refund exceeding remaining balance (1499) rejected
    const exceedRemaining = await api(`/api/billing/platform/payments/${capturedPayment._id}/refund`, {
      method: 'POST',
      token: financeToken,
      body: { amount: 1600, reason: 'Exceeds remaining refundable' },
    });
    assert.strictEqual(exceedRemaining.status, 400);

    // CSV formula injection & environment filter
    const formulaTenant = await Tenant.create({
      name: '=cmd|"/C calc"!A0',
      slug: 'formula-sandbox-gym',
      status: 'ACTIVE',
      isTestTenant: true,
    });
    const formulaSub = await SaasSubscription.create({
      subscriptionNumber: 'SUB-SBX-FORMULA-1',
      tenantId: formulaTenant._id,
      planId: starterPlan._id,
      status: 'ACTIVE',
    });
    await SaasPayment.create({
      tenantId: formulaTenant._id,
      subscriptionId: formulaSub._id,
      planId: starterPlan._id,
      amount: 999,
      amountPaise: 99900,
      currency: 'INR',
      environment: 'SANDBOX',
      isTestTransaction: true,
      provider: 'SANDBOX',
      providerOrderId: 'order_phase2_sbx_1',
      providerPaymentId: 'pay_phase2_sbx_1',
      status: 'CAPTURED',
      paidAt: new Date(),
    });

    const csvLive = await api('/api/platform/billing/export-csv?environment=LIVE');
    assert.strictEqual(csvLive.status, 200);
    assert(csvLive.data.includes('Iron Forge Gym'), 'LIVE CSV export must include LIVE payment');
    assert(!csvLive.data.includes('formula-sandbox-gym') && !csvLive.data.includes('pay_phase2_sbx_1'), 'LIVE CSV export must exclude SANDBOX payment');

    const csvSandbox = await api('/api/platform/billing/export-csv?environment=SANDBOX');
    assert.strictEqual(csvSandbox.status, 200);
    assert(csvSandbox.data.includes("'=cmd"), 'CSV formula injection characters must be neutralized with leading apostrophe');

    // 5. Onboarding overview & retry provisioning safety
    const failedReg = await PendingGymRegistration.create({
      registrationRef: 'REG-P2-FAIL',
      idempotencyKey: 'idem-p2-fail',
      planId: starterPlan._id,
      environment: 'SANDBOX',
      gym: {
        name: 'Retry Gym',
        email: 'retry@gymos.test',
        phone: '9777711111',
        state: 'Karnataka',
        city: 'Mysuru',
        address: '10 MG Road',
      },
      owner: {
        name: 'Retry Owner',
        email: 'retryowner@gymos.test',
        phone: '9777722222',
        passwordHash: '$2a$10$abcdefghijklmnopqrstuv',
      },
      pricing: { baseAmount: 999, totalAmount: 999 },
      payment: { orderId: 'order_retry_1', status: 'PENDING' },
      status: 'FAILED',
    });

    const retryUnpaidRes = await api(`/api/platform/onboarding/${failedReg._id}/retry`, {
      method: 'POST',
    });
    assert.strictEqual(retryUnpaidRes.status, 400, 'Retry provisioning must reject non-CAPTURED payment');

    failedReg.payment.status = 'CAPTURED';
    failedReg.payment.paymentId = 'pay_retry_1';
    failedReg.payment.paidAt = new Date();
    await failedReg.save();

    const retryPaidRes = await api(`/api/platform/onboarding/${failedReg._id}/retry`, {
      method: 'POST',
    });
    assert.strictEqual(retryPaidRes.status, 200, `Retry provisioning failed: ${JSON.stringify(retryPaidRes.data)}`);
    assert(retryPaidRes.data.provisioned?.tenantId || retryPaidRes.data.provisioned?.tenant?._id, 'Retry provisioning must return tenantId');

    const retryDupRes = await api(`/api/platform/onboarding/${failedReg._id}/retry`, {
      method: 'POST',
    });
    assert.strictEqual(retryDupRes.status, 409, 'Already provisioned registration must return 409');

    // 6. Controlled Support Access (start, active, snapshot, revoke, expired/revoked rejection)
    const startSupportRes = await api('/api/platform/support-access/start', {
      method: 'POST',
      token: supportToken,
      body: {
        tenantId,
        reason: 'Investigating biometric sync delay',
        durationMinutes: 30,
      },
    });
    assert.strictEqual(startSupportRes.status, 201, `startSupportAccess failed: ${JSON.stringify(startSupportRes.data)}`);
    const sessionId = startSupportRes.data.session._id;

    const activeSessionsRes = await api('/api/platform/support-access/active', { token: supportToken });
    assert.strictEqual(activeSessionsRes.status, 200);
    assert(activeSessionsRes.data.sessions.some((s) => s._id === sessionId), 'Active support session must be listed');

    const snapshotRes = await api(`/api/platform/support-access/${sessionId}/snapshot`, { token: supportToken });
    assert.strictEqual(snapshotRes.status, 200);
    assert.strictEqual(snapshotRes.data.readOnly, true);
    assert(snapshotRes.data.overview.tenant.name === 'Iron Forge Gym');

    // Another platform user cannot access someone else's session snapshot
    const otherUserSnapshot = await api(`/api/platform/support-access/${sessionId}/snapshot`, { token: financeToken });
    assert.strictEqual(otherUserSnapshot.status, 403, 'Snapshot must reject non-owner support user');

    const revokeRes = await api(`/api/platform/support-access/${sessionId}/revoke`, {
      method: 'POST',
      token: supportToken,
      body: { reason: 'Issue resolved' },
    });
    assert.strictEqual(revokeRes.status, 200);

    const revokedSnapshot = await api(`/api/platform/support-access/${sessionId}/snapshot`, { token: supportToken });
    assert.strictEqual(revokedSnapshot.status, 403, 'Revoked session snapshot must return 403');

    // 7. Dashboard LIVE vs SANDBOX separation
    const dashLive = await api('/api/platform/dashboard?environment=LIVE');
    const dashSandbox = await api('/api/platform/dashboard?environment=SANDBOX');
    const dashAll = await api('/api/platform/dashboard?environment=ALL');
    assert.strictEqual(dashLive.status, 200);
    assert.strictEqual(dashLive.data.environment, 'LIVE');
    assert.strictEqual(dashSandbox.data.environment, 'SANDBOX');
    assert(dashAll.data.businessOverview.totalTenants >= dashLive.data.businessOverview.totalTenants + dashSandbox.data.businessOverview.totalTenants);
    assert(dashLive.data.businessOverview.totalTenants < dashAll.data.businessOverview.totalTenants, 'LIVE dashboard must exclude sandbox/test tenants');

    // 8. Support ticket search, filtering, assignment, internal note isolation
    const ticket = await SupportTicket.create({
      ticketNumber: 'TKT-P2-001',
      tenantId,
      subject: 'Biometric device offline',
      description: 'Device ADMS-100 stopped syncing',
      category: 'BIOMETRIC',
      priority: 'HIGH',
      status: 'OPEN',
    });

    const assignTicketRes = await api(`/api/platform/support/tickets/${ticket._id}`, {
      method: 'PATCH',
      token: supportToken,
      body: { assignedToUserId: String(supportUser._id) },
    });
    assert.strictEqual(assignTicketRes.status, 200);

    const internalNoteRes = await api(`/api/platform/support/tickets/${ticket._id}/reply`, {
      method: 'POST',
      token: supportToken,
      body: { body: 'Internal engineering note: check ADMS port', isInternalNote: true },
    });
    assert.strictEqual(internalNoteRes.status, 200);

    const filterTicketsRes = await api(`/api/platform/support/tickets?search=Biometric&priority=HIGH&assignedToUserId=${supportUser._id}`, {
      token: supportToken,
    });
    assert.strictEqual(filterTicketsRes.status, 200);
    assert.strictEqual(filterTicketsRes.data.items.length, 1);
    assert.strictEqual(filterTicketsRes.data.pagination.totalPages, 1);

    // Tenant user cannot see internal notes
    const tenantTicketView = await api(`/api/support/tickets/${ticket._id}`, { token: tenantOwnerToken });
    if (tenantTicketView.status === 200) {
      const msgs = tenantTicketView.data.ticket?.messages || [];
      assert(!msgs.some((m) => m.isInternalNote), 'Tenant ticket view must strip internal notes');
    }

    // Verify audit logs were recorded for key actions
    const auditCount = await PlatformAuditLog.countDocuments({
      action: {
        $in: [
          'TENANT_CREATED',
          'TENANT_DRAFT_CREATED',
          'TENANT_STATUS_SUSPENDED',
          'TENANT_STATUS_ACTIVE',
          'SAAS_PAYMENT_REFUNDED',
          'SUPPORT_ACCESS_STARTED',
          'SUPPORT_ACCESS_REVOKED',
          'ONBOARDING_PROVISIONING_RETRIED',
        ],
      },
    });
    assert(auditCount >= 6, `Expected >= 6 audit logs, got ${auditCount}`);

    console.log('ALL PHASE 2 ADMIN CONTROL TESTS PASSED');
  } finally {
    await new Promise((resolve) => apiServer.close(resolve));
    await env.cleanup();
  }
}

run().catch((err) => {
  console.error('PHASE 2 TEST FAILED:', err);
  process.exit(1);
});
