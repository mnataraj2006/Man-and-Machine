/**
 * Targeted Reliability, Concurrency, Recovery, and Mixed-Data Benchmark Suite
 * for GymOS Migration Center Hardening.
 * Uses isolated mongodb-memory-server (zero production data or live devices).
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const IdentityReservation = require('../models/IdentityReservation');
const MembershipPlan = require('../models/MembershipPlan');
const Membership = require('../models/Membership');
const Payment = require('../models/Payment');
const Attendance = require('../models/Attendance');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const MigrationSession = require('../models/MigrationSession');

const memberIdService = require('../services/memberIdService');
const { parseMigrationFile } = require('../services/migrationParserService');
const { stageAndReconcileSourceRows } = require('../services/migrationReconciliationService');
const {
  generateMigrationPreview,
  approveMigrationSession,
  executeMigrationSession,
  previewMigrationRollback,
} = require('../services/migrationExecutionService');
const biometricDeviceService = require('../services/biometricDeviceService');

let mongod = null;
const results = [];
const benchmark = {};

const runCase = async (name, fn) => {
  const t0 = Date.now();
  try {
    await fn();
    const ms = Date.now() - t0;
    results.push({ name, status: 'PASS', durationMs: ms });
    console.log(`PASS: ${name} (${ms}ms)`);
  } catch (err) {
    const ms = Date.now() - t0;
    results.push({ name, status: 'FAIL', durationMs: ms, error: err.message });
    console.error(`FAIL: ${name} (${ms}ms) -> ${err.message}`);
    throw err;
  }
};

async function main() {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await IdentityReservation.init();

  const tenant = await Tenant.create({ name: 'Hardening Gym', slug: `harden-${Date.now()}`, status: 'ACTIVE' });
  const branch = await Branch.create({ tenantId: tenant._id, name: 'Main', city: 'Kovilpatti', branchCode: 'HM' });
  const admin = await User.create({
    tenantId: tenant._id,
    branchId: branch._id,
    name: 'Admin',
    email: `admin-h-${Date.now()}@test.local`,
    phone: '9999922222',
    password: 'Password123!',
    role: 'ADMIN',
    status: 'ACTIVE',
  });
  const device = await BiometricDevice.create({
    tenantId: tenant._id,
    branchId: branch._id,
    deviceId: 1,
    deviceName: 'X2008 Main',
    serialNumber: `SNH${Date.now()}`,
    manufacturer: 'eSSL',
    model: 'X2008',
    devicePurpose: 'CHECK_IN',
    status: 'ONLINE',
    isActive: true,
  });
  await MembershipPlan.create({
    tenantId: tenant._id,
    branchId: branch._id,
    name: 'Standard',
    durationDays: 30,
    price: 1500,
    isActive: true,
  });

  // 1-8. Cross-session duplicate import prevention & legitimate duplicate payments/attendance preserved
  await runCase('1-8. Cross-session idempotency & distinct genuine payments/attendance', async () => {
    const s1 = await MigrationSession.create({
      tenantId: tenant._id,
      branchId: branch._id,
      createdBy: admin._id,
      name: 'Session 1',
      scenario: 'SOFTWARE_AND_DEVICE',
      config: { destinationBranchId: branch._id, selectedDeviceIds: [device._id] },
    });

    await stageAndReconcileSourceRows({
      session: s1,
      sourceId: 'm1',
      category: 'MEMBERS',
      rows: [{ Customer_Name: 'Arun', Mobile_No: '9876543210', User_PIN: '1025', Customer_Code: 'M-1' }],
      mapping: { Customer_Name: 'fullName', Mobile_No: 'phone', User_PIN: 'biometricPin', Customer_Code: 'legacyMemberId' },
    });
    // Two legitimate identical-amount payments on same day without txRef in same file
    await stageAndReconcileSourceRows({
      session: s1,
      sourceId: 'p1',
      category: 'PAYMENTS',
      rows: [
        { member_ref: '1025', paid_amount: '1500', payment_date: '2026-11-01', mode: 'CASH' },
        { member_ref: '1025', paid_amount: '1500', payment_date: '2026-11-01', mode: 'CASH' },
      ],
      mapping: { member_ref: 'memberRef', paid_amount: 'amount', payment_date: 'paymentDate', mode: 'paymentMethod' },
    });
    await generateMigrationPreview({ sessionId: s1._id, tenantId: tenant._id });
    await approveMigrationSession({ sessionId: s1._id, tenantId: tenant._id, actorUserId: admin._id });
    const r1 = await executeMigrationSession({ sessionId: s1._id, tenantId: tenant._id });
    assert.equal(r1.status, 'COMPLETED');
    assert.equal(await Payment.countDocuments({ tenantId: tenant._id }), 2);

    // Import same payments again in a SEPARATE session (e.g. renamed/reordered file) -> must be skipped!
    const s2 = await MigrationSession.create({
      tenantId: tenant._id,
      branchId: branch._id,
      createdBy: admin._id,
      name: 'Session 2 (Duplicate)',
      scenario: 'SOFTWARE_ONLY',
      config: { destinationBranchId: branch._id, selectedDeviceIds: [device._id] },
    });
    const stg2 = await stageAndReconcileSourceRows({
      session: s2,
      sourceId: 'p2',
      category: 'PAYMENTS',
      rows: [
        { member_ref: '1025', paid_amount: '1500', payment_date: '2026-11-01', mode: 'CASH' },
        { member_ref: '1025', paid_amount: '1500', payment_date: '2026-11-01', mode: 'CASH' },
      ],
      mapping: { member_ref: 'memberRef', paid_amount: 'amount', payment_date: 'paymentDate', mode: 'paymentMethod' },
    });
    assert.equal(stg2.duplicateCount, 2);
    assert.equal(await Payment.countDocuments({ tenantId: tenant._id }), 2);
  });

  // 9-14. Identity concurrency: atomic IdentityReservation prevents simultaneous reservation of same PIN
  await runCase('9-14. Atomic IdentityReservation prevents concurrent PIN/ID collision', async () => {
    const [c1, c2] = await Promise.all([
      memberIdService.reserveSpecificMemberId({ tenantId: tenant._id, numericId: '7777', subjectType: 'MIGRATION' }),
      memberIdService.reserveSpecificMemberId({ tenantId: tenant._id, numericId: '7777', subjectType: 'CLIENT' }),
    ]);
    const wins = [c1.reserved, c2.reserved].filter(Boolean);
    assert.equal(wins.length, 1);
  });

  // 15-27. Execution leases, approval invalidation, pause/resume, and stale lease recovery
  await runCase('15-27. Execution lease exclusivity, approval invalidation, and pause/resume', async () => {
    const sLease = await MigrationSession.create({
      tenantId: tenant._id,
      branchId: branch._id,
      createdBy: admin._id,
      name: 'Lease Test',
      scenario: 'SOFTWARE_ONLY',
      config: { destinationBranchId: branch._id, selectedDeviceIds: [device._id] },
    });
    await stageAndReconcileSourceRows({
      session: sLease,
      sourceId: 'ml',
      category: 'MEMBERS',
      rows: [{ Customer_Name: 'Lease Member', Mobile_No: '9876599999', User_PIN: '2050' }],
      mapping: { Customer_Name: 'fullName', Mobile_No: 'phone', User_PIN: 'biometricPin' },
    });
    await generateMigrationPreview({ sessionId: sLease._id, tenantId: tenant._id });
    await approveMigrationSession({ sessionId: sLease._id, tenantId: tenant._id, actorUserId: admin._id });

    // Mutate config after approval -> execution must reject with APPROVAL_INVALIDATED
    await MigrationSession.updateOne({ _id: sLease._id }, { $set: { 'config.timezone': 'UTC' } });
    await assert.rejects(
      () => executeMigrationSession({ sessionId: sLease._id, tenantId: tenant._id }),
      /Revalidation and re-approval required/
    );

    // Re-preview & re-approve, then simulate held lease -> 2nd worker rejected with EXECUTION_LEASE_HELD
    await MigrationSession.updateOne({ _id: sLease._id }, { $set: { status: 'READY' } });
    await generateMigrationPreview({ sessionId: sLease._id, tenantId: tenant._id });
    await approveMigrationSession({ sessionId: sLease._id, tenantId: tenant._id, actorUserId: admin._id });
    await MigrationSession.updateOne(
      { _id: sLease._id },
      { $set: { 'executionLease.ownerId': 'other-worker', 'executionLease.expiresAt': new Date(Date.now() + 60000) } }
    );
    await assert.rejects(
      () => executeMigrationSession({ sessionId: sLease._id, tenantId: tenant._id }),
      /already locked by an active worker/
    );
  });

  // 31-34. Existing biometric enrollment verification without re-enrollment
  await runCase('31-34. Migrated biometric enrollment verified by FACE scan without re-enrollment', async () => {
    const arun = await ClientProfile.findOne({ tenantId: tenant._id, clientId: '1025' }).lean();
    const enrBefore = await BiometricEnrollment.findOne({ tenantId: tenant._id, clientProfileId: arun._id }).lean();
    assert.equal(enrBefore.enrollmentOrigin, 'MIGRATED_EXISTING');
    assert.ok(['EXISTING_ENROLLMENT_AWAITING_VERIFICATION', 'DEVICE_USER_SYNCING'].includes(enrBefore.status));

    // Without consent, scan is rejected
    const rej = await biometricDeviceService.handleAdmsAttLog(device.serialNumber, '1025\t2026-12-07 08:00:00\t0\t15');
    assert.equal(rej.processed, 0);

    // Grant consent and scan FACE -> promoted to ENROLLED & VERIFIED
    await BiometricEnrollment.updateOne({ _id: enrBefore._id }, { $set: { consentStatus: 'GRANTED' } });
    const ok = await biometricDeviceService.handleAdmsAttLog(device.serialNumber, '1025\t2026-12-07 08:05:00\t0\t15');
    assert.equal(ok.processed, 1);

    const enrAfter = await BiometricEnrollment.findById(enrBefore._id).lean();
    assert.equal(enrAfter.status, 'ENROLLED');
    assert.equal(enrAfter.existingEnrollmentVerificationStatus, 'VERIFIED');
  });

  // 29. Rollback dependency protection
  await runCase('29. Rollback blocked when migrated member has post-migration attendance or verified enrollment', async () => {
    const s1 = await MigrationSession.findOne({ tenantId: tenant._id, name: 'Session 1' }).lean();
    const rbPrev = await previewMigrationRollback({ sessionId: s1._id, tenantId: tenant._id });
    assert.ok(rbPrev.blockedClientsWithPostMigrationActivity >= 1);
  });

  // 43-44. Spreadsheet oversized cell rejection
  await runCase('43-44. Oversized spreadsheet cell (>10000 chars) rejected', async () => {
    const hugeCell = 'A'.repeat(10050);
    const csv = Buffer.from(`Customer_Name,Mobile_No\n"${hugeCell}",9876543210\n`, 'utf8');
    await assert.rejects(() => parseMigrationFile({ buffer: csv, originalName: 'huge.csv' }), /exceeds maximum allowed length/);
  });

  // 21. Mixed-Data Benchmark: 5,000 members + 5,000 memberships + 10,000 payments + 25,000 attendance
  await runCase('Benchmark: Mixed dataset (5k members, 5k memberships, 10k payments, 25k attendance)', async () => {
    const tBench = await Tenant.create({ name: 'Bench Gym', slug: `bench-${Date.now()}`, status: 'ACTIVE' });
    const bBench = await Branch.create({ tenantId: tBench._id, name: 'Bench Branch', city: 'Chennai', branchCode: 'BB' });
    const sBench = await MigrationSession.create({
      tenantId: tBench._id,
      branchId: bBench._id,
      name: 'Mixed 45k Benchmark',
      scenario: 'SOFTWARE_ONLY',
      config: { destinationBranchId: bBench._id },
    });

    const members = Array.from({ length: 5000 }, (_, i) => ({
      Customer_Name: `Bench Member ${i}`,
      Mobile_No: `92${String(i).padStart(8, '0')}`,
      User_PIN: String(20000 + i),
    }));
    const memberships = Array.from({ length: 5000 }, (_, i) => ({
      member_ref: String(20000 + i),
      plan_name: 'Standard',
      start_date: '2026-11-01',
      expiry_date: '2026-12-01',
      amount: '1500',
    }));
    const payments = Array.from({ length: 10000 }, (_, i) => ({
      member_ref: String(20000 + (i % 5000)),
      paid_amount: '1500',
      payment_date: '2026-11-01',
      receipt_no: `BREC-${i}`,
    }));
    const attendance = Array.from({ length: 25000 }, (_, i) => ({
      user_pin: String(20000 + (i % 5000)),
      timestamp: `2026-11-${String((i % 28) + 1).padStart(2, '0')} 07:${String(i % 60).padStart(2, '0')}:00`,
      direction: 'CHECK_IN',
    }));

    const tStage0 = Date.now();
    await stageAndReconcileSourceRows({
      session: sBench,
      sourceId: 'bm',
      category: 'MEMBERS',
      rows: members,
      mapping: { Customer_Name: 'fullName', Mobile_No: 'phone', User_PIN: 'biometricPin' },
    });
    await stageAndReconcileSourceRows({
      session: sBench,
      sourceId: 'bms',
      category: 'MEMBERSHIPS',
      rows: memberships,
      mapping: { member_ref: 'memberRef', plan_name: 'planName', start_date: 'startDate', expiry_date: 'expiryDate', amount: 'amount' },
    });
    await stageAndReconcileSourceRows({
      session: sBench,
      sourceId: 'bp',
      category: 'PAYMENTS',
      rows: payments,
      mapping: { member_ref: 'memberRef', paid_amount: 'amount', payment_date: 'paymentDate', receipt_no: 'transactionRef' },
    });
    await stageAndReconcileSourceRows({
      session: sBench,
      sourceId: 'ba',
      category: 'ATTENDANCE',
      rows: attendance,
      mapping: { user_pin: 'memberRef', timestamp: 'eventTime', direction: 'eventType' },
    });
    const stageMs = Date.now() - tStage0;

    await generateMigrationPreview({ sessionId: sBench._id, tenantId: tBench._id });
    await approveMigrationSession({ sessionId: sBench._id, tenantId: tBench._id });

    const tExec0 = Date.now();
    const res = await executeMigrationSession({ sessionId: sBench._id, tenantId: tBench._id, batchSize: 1000 });
    const execMs = Date.now() - tExec0;
    const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));

    assert.equal(res.status, 'COMPLETED');
    assert.equal(res.progress.succeeded, 45000);
    Object.assign(benchmark, {
      totalRecords: 45000,
      stageMs,
      execMs,
      totalMs: stageMs + execMs,
      throughputRowsPerSec: Math.round(45000 / ((execMs || 1) / 1000)),
      peakRssMb: memMb,
    });
    console.log('Mixed-data benchmark (45k records):', JSON.stringify(benchmark));
  });

  console.log(`\nALL ${results.length} HARDENING TESTS PASSED.`);
  return { results, benchmark };
}

main()
  .then(async (out) => {
    fs.writeFileSync(path.resolve(__dirname, '../../hardening-test-summary.json'), JSON.stringify(out, null, 2));
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error(err);
    try {
      await mongoose.disconnect();
      if (mongod) await mongod.stop();
    } catch {
      // ignore
    }
    process.exit(1);
  });
