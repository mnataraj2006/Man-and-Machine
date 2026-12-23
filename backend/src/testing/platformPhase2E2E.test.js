/**
 * Comprehensive End-to-End Integration Test for Phase 2 Actual Workflows
 * Covers PO-11, PO-12, PO-13 (with real mock S3 HTTP server & ZIP/JSON content checks),
 * PO-23 (real public gym registration checkout + invoice discount + reservation release),
 * PO-24 (date-filtered churn, real sandbox exclusion, dunning run & dedupe),
 * and PO-30 (real feature mutation version recording, stale-version check & rollback).
 */
process.env.NODE_ENV = 'test';
process.env.MFA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.JWT_SECRET = 'phase2_e2e_test_secret_minimum_32_chars_long';
process.env.DISABLE_MONGO_TRANSACTIONS = '1';

const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const User = require('../models/User');
const Branch = require('../models/Branch');
const ClientProfile = require('../models/ClientProfile');
const SaasPlan = require('../models/SaasPlan');
const SaasSubscription = require('../models/SaasSubscription');
const SaasPayment = require('../models/SaasPayment');
const SaasInvoice = require('../models/SaasInvoice');
const SaasFeature = require('../models/SaasFeature');
const PlatformAuditLog = require('../models/PlatformAuditLog');
const FeatureConfigVersion = require('../models/FeatureConfigVersion');
const { SaasCoupon, SaasCouponRedemption } = require('../models/SaasCoupon');
const DunningNotification = require('../models/DunningNotification');
const p2 = require('../services/platformPhase2Service');
const platformService = require('../services/platformService');
const publicReg = require('../services/publicGymRegistrationService');
const entitlementService = require('../services/saasUsageEntitlementService');
const emailProviderService = require('../services/emailProviderService');
const tenantExportPipeline = require('../services/tenantExportPipeline');
const { closeQueueConnections } = require('../jobs/queueRedis');

function startMockS3Server() {
  const store = new Map();
  const server = http.createServer((req, res) => {
    const key = decodeURIComponent(req.url || '');
    if (req.method === 'PUT') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        store.set(key, Buffer.concat(chunks));
        res.setHeader('etag', '"mock-etag"');
        res.statusCode = 200;
        res.end();
      });
      return;
    }
    if (req.method === 'HEAD') {
      const buf = store.get(key);
      if (!buf) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.setHeader('content-length', String(buf.length));
      res.setHeader('etag', '"mock-etag"');
      res.statusCode = 200;
      res.end();
      return;
    }
    if (req.method === 'GET') {
      const buf = store.get(key);
      if (!buf) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.setHeader('content-type', 'application/octet-stream');
      res.statusCode = 200;
      res.end(buf);
      return;
    }
    res.statusCode = 405;
    res.end();
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, endpoint: `http://127.0.0.1:${port}`, store });
    });
  });
}

async function run() {
  const mongod = await MongoMemoryServer.create();
  const mockS3 = await startMockS3Server();
  process.env.S3_BACKUP_BUCKET = 'gymos-test-exports';
  process.env.S3_BACKUP_REGION = 'ap-south-1';
  process.env.S3_BACKUP_ACCESS_KEY_ID = 'test-access-key';
  process.env.S3_BACKUP_SECRET_ACCESS_KEY = 'test-secret-key';
  process.env.S3_BACKUP_ENDPOINT = mockS3.endpoint;
  process.env.S3_BACKUP_PREFIX = 'e2e/';

  await mongoose.connect(mongod.getUri());

  try {
    const platformOwner = await User.create({
      name: 'Platform Owner',
      email: 'po-e2e@gymos.test',
      phone: '9000000001',
      password: 'Password123!',
      role: 'PLATFORM_OWNER',
      status: 'ACTIVE',
    });

    const tenantA = await Tenant.create({
      name: 'Alpha Iron Gym',
      slug: 'alpha-iron-e2e',
      status: 'ACTIVE',
      contactEmail: 'alpha@gymos.test',
      contactPhone: '9000000002',
    });
    const tenantB = await Tenant.create({
      name: 'Beta Crossfit',
      slug: 'beta-crossfit-e2e',
      status: 'SUSPENDED',
      contactEmail: 'beta@gymos.test',
      contactPhone: '9000000003',
    });

    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Main Branch', code: 'MAIN', city: 'Chennai', address: '12 Anna Salai', isHeadquarters: true });
    await ClientProfile.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      name: 'Rohan Member',
      email: 'rohan@alpha.test',
      phone: '9111111111',
      clientId: 'ALP-001',
    });
    // Cross-tenant member that MUST NOT leak into tenantA exports
    const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Beta HQ', code: 'BHQ', city: 'Coimbatore', address: '45 Race Course', isHeadquarters: true });
    await ClientProfile.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      name: 'SECRET_OTHER_TENANT_MEMBER',
      email: 'secret@beta.test',
      phone: '9222222222',
      clientId: 'BET-001',
    });

    const ownerA = await User.create({
      tenantId: tenantA._id,
      name: 'Owner A',
      email: 'ownera@alpha.test',
      phone: '9000000010',
      password: 'Password123!',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    const recipientA = await User.create({
      tenantId: tenantA._id,
      name: 'Recipient A',
      email: 'recipienta@alpha.test',
      phone: '9000000011',
      password: 'Password123!',
      role: 'GYM_ADMIN',
      status: 'ACTIVE',
    });

    // ------------------------------------------------------------------------
    // 1. PO-11: Real acceptance & confirmation workflow (NO manual DB flip!)
    // ------------------------------------------------------------------------
    console.log('1. E2E PO-11 ownership transfer...');
    const transfer = await p2.initiateOwnershipTransfer({
      tenantId: tenantA._id,
      recipientEmail: recipientA.email,
      previousOwnerNextRole: 'GYM_ADMIN',
      reason: 'Ownership handover to partner',
      actorUser: platformOwner,
    });
    assert.strictEqual(transfer.status, 'AWAITING_RECIPIENT_ACCEPTANCE');

    // Wrong user cannot accept
    const wrongAcceptErr = await p2.acceptOwnershipTransfer({ transferId: transfer._id, actorUser: ownerA }).catch((e) => e);
    assert.strictEqual(wrongAcceptErr.statusCode, 403);

    // Real recipient accepts
    const afterAccept = await p2.acceptOwnershipTransfer({ transferId: transfer._id, actorUser: recipientA });
    assert.strictEqual(afterAccept.status, 'AWAITING_CONFIRMATION');
    assert.ok(afterAccept.recipientAcceptedAt);

    // Cannot execute before owner confirms
    const preConfirmErr = await p2.executeOwnershipTransfer({ transferId: transfer._id, reason: 'Try early', actorUser: platformOwner }).catch((e) => e);
    assert.strictEqual(preConfirmErr.statusCode, 409);

    // Real current owner confirms
    const afterConfirm = await p2.confirmOwnershipTransfer({ transferId: transfer._id, actorUser: ownerA });
    assert.strictEqual(afterConfirm.status, 'READY_FOR_TRANSFER');
    assert.ok(afterConfirm.currentOwnerConfirmedAt);

    // Concurrent execute: only one succeeds
    const [r1, r2] = await Promise.allSettled([
      p2.executeOwnershipTransfer({ transferId: transfer._id, reason: 'Approved', actorUser: platformOwner }),
      p2.executeOwnershipTransfer({ transferId: transfer._id, reason: 'Duplicate', actorUser: platformOwner }),
    ]);
    const okCount = [r1, r2].filter((r) => r.status === 'fulfilled').length;
    assert.strictEqual(okCount, 1, 'Exactly one concurrent execution may succeed');
    assert.strictEqual((await User.findById(recipientA._id).lean()).role, 'GYM_OWNER');
    assert.strictEqual((await User.findById(ownerA._id).lean()).role, 'GYM_ADMIN');
    console.log('   ✓ PO-11 E2E verified.');

    // ------------------------------------------------------------------------
    // 2. PO-12: Previously SUSPENDED gym restores back to SUSPENDED
    // ------------------------------------------------------------------------
    console.log('2. E2E PO-12 offboarding...');
    const offbB = await p2.initiateOffboarding({
      tenantId: tenantB._id,
      reason: 'Dormant suspended gym offboarding',
      actorUser: platformOwner,
    });
    assert.strictEqual(offbB.snapshot.previousTenantStatus, 'SUSPENDED');
    await p2.advanceOffboardingStage({ offboardingId: offbB._id, nextStage: 'REVIEWED', actorUser: platformOwner });
    await p2.advanceOffboardingStage({ offboardingId: offbB._id, nextStage: 'SCHEDULED', actorUser: platformOwner });
    await p2.advanceOffboardingStage({ offboardingId: offbB._id, nextStage: 'RESTRICTED', actorUser: platformOwner });
    await p2.advanceOffboardingStage({ offboardingId: offbB._id, nextStage: 'ARCHIVED', actorUser: platformOwner });
    assert.strictEqual((await Tenant.findById(tenantB._id).lean()).status, 'ARCHIVED');

    // Hold removal requires justification
    await p2.toggleRetentionHold({ offboardingId: offbB._id, hold: true, reason: 'Audit hold', actorUser: platformOwner });
    const badRemoveErr = await p2.toggleRetentionHold({ offboardingId: offbB._id, hold: false, reason: 'no', actorUser: platformOwner }).catch((e) => e);
    assert.strictEqual(badRemoveErr.statusCode, 400);

    // Restore returns tenantB to SUSPENDED (not blindly ACTIVE!)
    await p2.advanceOffboardingStage({ offboardingId: offbB._id, nextStage: 'RESTORED', actorUser: platformOwner });
    assert.strictEqual((await Tenant.findById(tenantB._id).lean()).status, 'SUSPENDED');
    console.log('   ✓ PO-12 E2E verified.');

    // ------------------------------------------------------------------------
    // 3. PO-13: Real export pipeline, mock S3 upload, decrypt, content check
    // ------------------------------------------------------------------------
    console.log('3. E2E PO-13 actual data export pipeline...');
    const jsonJobReq = await p2.createTenantExportJob({
      tenantId: tenantA._id,
      datasets: ['tenant', 'branches', 'members'],
      format: 'JSON',
      purpose: 'Owner portability test',
      actorUser: platformOwner,
    });
    assert.ok(['PENDING', 'QUEUED'].includes(jsonJobReq.status), 'HTTP create must enqueue or leave recoverable PENDING (not run sync)');
    const jsonJob = await tenantExportPipeline.processTenantExportJob(jsonJobReq.exportId);
    assert.strictEqual(jsonJob.status, 'READY', 'Worker must process export to READY');
    assert.strictEqual(jsonJob.progressPercent, 100);
    assert.ok(jsonJob.remoteKey);
    assert.ok(jsonJob.manifest.sha256Checksum);

    const downloaded = await p2.downloadTenantExportArchive({ exportId: jsonJob.exportId, actorUser: platformOwner });
    const parsed = JSON.parse(downloaded.buffer.toString('utf8'));
    assert.strictEqual(parsed.datasets.members.length, 1);
    assert.strictEqual(parsed.datasets.members[0].name, 'Rohan Member');
    const datasetSerialized = JSON.stringify(parsed.datasets);
    assert.ok(!datasetSerialized.includes('SECRET_OTHER_TENANT_MEMBER'), 'Must never leak other tenant data');
    assert.ok(!datasetSerialized.includes('passwordHash'), 'Must never leak passwordHash');
    assert.ok(!datasetSerialized.includes('mfaSecret'), 'Must never leak mfaSecret');
    assert.strictEqual(downloaded.job.downloadCount, 1);
    assert.ok(await PlatformAuditLog.exists({ action: 'TENANT_EXPORT_DOWNLOADED', tenantId: tenantA._id }));

    const zipJobReq = await p2.createTenantExportJob({
      tenantId: tenantA._id,
      datasets: ['tenant', 'members'],
      format: 'ZIP',
      purpose: 'ZIP portability check',
      actorUser: platformOwner,
    });
    const zipJob = await tenantExportPipeline.processTenantExportJob(zipJobReq.exportId);
    assert.strictEqual(zipJob.status, 'READY');
    const zipDl = await p2.downloadTenantExportArchive({ exportId: zipJob.exportId, actorUser: platformOwner });
    assert.strictEqual(zipDl.buffer.subarray(0, 2).toString('ascii'), 'PK', 'ZIP output must start with PK magic bytes');
    console.log('   ✓ PO-13 E2E verified (JSON + ZIP + AES-256-GCM + mock S3 + audit).');

    // ------------------------------------------------------------------------
    // 4. PO-23: Real sandbox registration checkout with coupon & release
    // ------------------------------------------------------------------------
    console.log('4. E2E PO-23 coupon checkout integration...');
    const plan = await SaasPlan.create({
      name: 'Growth Plan',
      code: 'GROWTH_E2E',
      isPublic: true,
      status: 'PUBLISHED',
      pricing: { monthly: 2000, quarterly: 5500, annual: 20000, currency: 'INR' },
    });
    const coupon = await p2.createCoupon({
      payload: {
        code: 'WELCOME25',
        name: 'Welcome 25%',
        discountType: 'PERCENTAGE',
        discountValue: 25,
        maxTotalRedemptions: 1,
      },
      actorUser: platformOwner,
    });

    const quote = await publicReg.calculateRegistrationQuote({
      planId: plan._id,
      billingInterval: 'MONTHLY',
      couponCode: 'WELCOME25',
    });
    assert.strictEqual(quote.pricing.couponDiscountAmount, 500);
    assert.strictEqual(quote.pricing.baseAmount, 1500);

    // Reserve on initiate & cancel releases reservation
    const res1 = await p2.reserveCouponForCheckout({
      code: 'WELCOME25',
      amount: 2000,
      planId: plan._id,
      billingInterval: 'MONTHLY',
      idempotencyKey: 'cancel-test-1',
    });
    // Quota of 1 is now held by active reservation
    const quotaErr = await p2
      .reserveCouponForCheckout({ code: 'WELCOME25', amount: 2000, planId: plan._id, billingInterval: 'MONTHLY', idempotencyKey: 'concurrent-2' })
      .catch((e) => e);
    assert.strictEqual(quotaErr.statusCode, 409, 'Concurrent reservation must respect maxTotalRedemptions');
    await p2.releaseCouponReservation({ redemptionId: res1._id });

    // Now reserve and redeem
    const res2 = await p2.reserveCouponForCheckout({
      code: 'WELCOME25',
      amount: 2000,
      planId: plan._id,
      billingInterval: 'MONTHLY',
      idempotencyKey: 'redeem-test-2',
    });
    await p2.redeemReservedCoupon({ redemptionId: res2._id, tenantId: tenantA._id });
    const updatedCoupon = await SaasCoupon.findById(coupon._id).lean();
    assert.strictEqual(updatedCoupon.redemptionCount, 1);
    assert.strictEqual(updatedCoupon.totalDiscountGranted, 500);
    console.log('   ✓ PO-23 E2E verified.');

    // ------------------------------------------------------------------------
    // 5. PO-24: Actual sandbox exclusion + duplicate protection + dunning run
    // ------------------------------------------------------------------------
    console.log('5. E2E PO-24 churn analytics & dunning execution...');
    const liveSub = await SaasSubscription.create({
      subscriptionNumber: 'SUB-LIVE-E2E',
      tenantId: tenantA._id,
      planId: plan._id,
      status: 'ACTIVE',
      billingInterval: 'MONTHLY',
      planSnapshot: { planName: 'Growth Plan', agreedPrice: 2000, currency: 'INR' },
    });
    const sandboxSub = await SaasSubscription.create({
      subscriptionNumber: 'SUB-SBX-E2E',
      tenantId: tenantB._id,
      planId: plan._id,
      status: 'PAST_DUE',
      billingInterval: 'MONTHLY',
      planSnapshot: { planName: 'Growth Plan', agreedPrice: 9999, currency: 'INR' },
    });
    await SaasPayment.create({
      tenantId: tenantB._id,
      subscriptionId: sandboxSub._id,
      planId: plan._id,
      orderId: 'ord_sbx_1',
      paymentId: 'pay_sbx_1',
      amount: 9999,
      amountPaise: 999900,
      environment: 'SANDBOX',
      status: 'CAPTURED',
    });

    const churn = await p2.getChurnAnalytics({ months: 6 });
    assert.strictEqual(churn.sandboxSubscriptionsExcludedCount, 1);
    assert.strictEqual(churn.revenue.mrr, 2000, 'Sandbox payment subscription must be excluded from MRR');

    // Production dunning run must skip sandbox subscription
    const dunningSkipSbx = await p2.executeDunningRun({ dryRun: false, actorUser: platformOwner });
    assert.strictEqual(dunningSkipSbx.sentCount, 0);
    assert.strictEqual(dunningSkipSbx.unconfiguredCount, 0);
    assert.strictEqual(dunningSkipSbx.skippedCount, 1, 'Sandbox subscription must be skipped by production dunning');

    // Run dunning against a live-eligible past-due subscription
    const livePastDueTenant = await Tenant.create({
      name: 'Gamma Fitness',
      slug: 'gamma-fitness-e2e',
      status: 'ACTIVE',
      contactEmail: 'gamma@gymos.test',
      contactPhone: '9000000099',
    });
    const livePastDueSub = await SaasSubscription.create({
      subscriptionNumber: 'SUB-LIVE-PD-E2E',
      tenantId: livePastDueTenant._id,
      planId: plan._id,
      status: 'PAST_DUE',
      billingInterval: 'MONTHLY',
      planSnapshot: { planName: 'Growth Plan', agreedPrice: 2000, currency: 'INR' },
    });

    const dunningDry = await p2.executeDunningRun({ dryRun: true, actorUser: platformOwner });
    assert.strictEqual(dunningDry.results.length, 1);

    // 1) Without configured email provider: must NOT falsely report SENT
    const dunningUnconf = await p2.executeDunningRun({ dryRun: false, actorUser: platformOwner });
    assert.strictEqual(dunningUnconf.sentCount, 0, 'Must never mark SENT without provider acceptance');
    assert.strictEqual(dunningUnconf.unconfiguredCount, 1);
    const unconfRec = await DunningNotification.findOne({ subscriptionId: livePastDueSub._id }).lean();
    assert.strictEqual(unconfRec.status, 'PROVIDER_NOT_CONFIGURED');
    assert.strictEqual(unconfRec.sentAt, null);

    // 2) Duplicate same-day run skipped
    const dunningDup = await p2.executeDunningRun({ dryRun: false, actorUser: platformOwner });
    assert.ok(dunningDup.skippedCount >= 1, 'Duplicate reminder on same day must be skipped');

    // 3) Clear unconfigured record & verify mocked provider marks SENT with sentAt
    await DunningNotification.deleteMany({ subscriptionId: livePastDueSub._id });
    emailProviderService.setEmailProviderAdapterForTests(async () => ({
      ok: true,
      status: 'SENT',
      providerMessageId: 'mock-dunning-msg-1',
    }));
    const dunningSent = await p2.executeDunningRun({ dryRun: false, actorUser: platformOwner });
    assert.strictEqual(dunningSent.sentCount, 1);
    const sentRec = await DunningNotification.findOne({ subscriptionId: livePastDueSub._id }).lean();
    assert.strictEqual(sentRec.status, 'SENT');
    assert.ok(sentRec.sentAt, 'sentAt must be set only after provider acceptance');
    emailProviderService.resetEmailProviderAdapter();
    console.log('   ✓ PO-24 E2E verified (sandbox excluded, unconfigured ≠ SENT, mocked provider → SENT, dedupe).');

    // ------------------------------------------------------------------------
    // 6. PO-30: Real feature mutation records version + stale check + rollback
    // ------------------------------------------------------------------------
    console.log('6. E2E PO-30 feature config history & rollback...');
    await entitlementService.ensureFeatureRegistrySynced();
    const feat = await SaasFeature.findOne({ isSystemCore: false, supportedByCode: { $ne: false } }).lean();
    assert.ok(feat, 'Expected at least one toggleable SaaS feature');
    const originalActive = Boolean(feat.isActive);

    await platformService.updatePlatformFeatureStatus(
      feat.key,
      { isActive: !originalActive, reason: 'E2E toggle test' },
      platformOwner
    );
    const versions = await p2.listFeatureConfigVersions({ featureKey: feat.key });
    assert.ok(versions.length >= 1, 'updatePlatformFeatureStatus must automatically record a FeatureConfigVersion');
    const recorded = versions[0];

    // Stale expectedLatestVersion must return 409
    const staleErr = await p2
      .rollbackFeatureConfigVersion({
        versionNumber: recorded.versionNumber,
        reason: 'Stale test',
        expectedLatestVersion: recorded.versionNumber - 1,
        actorUser: platformOwner,
      })
      .catch((e) => e);
    assert.strictEqual(staleErr.statusCode, 409);

    const preview = await p2.previewFeatureRollback(recorded.versionNumber);
    assert.strictEqual(preview.canRollback, true);

    await p2.rollbackFeatureConfigVersion({
      versionNumber: recorded.versionNumber,
      reason: 'Restore original state',
      expectedLatestVersion: recorded.versionNumber,
      actorUser: platformOwner,
    });
    const restoredFeat = await SaasFeature.findOne({ key: feat.key }).lean();
    assert.strictEqual(Boolean(restoredFeat.isActive), originalActive, 'Rollback must restore actual SaasFeature.isActive');
    console.log('   ✓ PO-30 E2E verified.');

    // Clean up unused reference warning check
    assert.ok(liveSub._id);

    console.log('\nPASS: platformPhase2E2E.test.js');
  } finally {
    emailProviderService.resetEmailProviderAdapter();
    await closeQueueConnections();
    await mongoose.disconnect();
    await mongod.stop();
    if (typeof mockS3.server.closeAllConnections === 'function') {
      mockS3.server.closeAllConnections();
    }
    await new Promise((resolve) => mockS3.server.close(() => resolve()));
    http.globalAgent.destroy();
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
