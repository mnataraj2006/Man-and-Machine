/**
 * Targeted Verification Suite for Strictly Monotonic Sequential Member ID Generation.
 * Verifies:
 * - No gap-filling or reuse of legacy RELEASED, retired, soft-deleted, or permanently deleted IDs
 * - High-water mark initialization (e.g., max 1861 with gap at 21 -> next 1862, 1863, 1864)
 * - Soft-delete preservation & restore
 * - Bulk permanent deletion & non-decreasing sequence counter
 * - Failed registrations never recycle allocated IDs
 * - Simultaneous/concurrent registrations produce unique sequential IDs
 * - Biometric quarantine safety -> RETIRED after device ack (never reused)
 * - Migration advancing sequence on higher IDs and never lowering on lower IDs
 * - Strict multi-tenant isolation
 * - Persistence across disconnect/reconnect (restart simulation)
 *
 * Uses mongodb-memory-server (zero impact on production data).
 */

const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const ClientSequence = require('../models/ClientSequence');
const IdentityReservation = require('../models/IdentityReservation');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');

const memberIdService = require('../services/memberIdService');
const memberDeletionService = require('../services/memberDeletionService');

async function createTenant(suffix) {
  const tenant = await Tenant.create({
    name: `Seq Gym ${suffix}`,
    slug: `seq-gym-${suffix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    status: 'ACTIVE',
  });
  const branch = await Branch.create({
    tenantId: tenant._id,
    name: `Main ${suffix}`,
    city: 'Chennai',
    branchCode: `M${suffix}`,
    isActive: true,
  });
  const admin = await User.create({
    tenantId: tenant._id,
    branchId: branch._id,
    name: `Admin ${suffix}`,
    email: `admin-${suffix}-${Date.now()}-${Math.floor(Math.random() * 1000)}@test.local`,
    phone: `98000${String(Math.floor(Math.random() * 90000) + 10000)}`,
    password: 'Password@123',
    role: 'ADMIN',
    status: 'ACTIVE',
  });
  return { tenant, branch, admin };
}

async function runCase(name, fn) {
  const start = Date.now();
  await fn();
  console.log(`PASS: ${name} (${Date.now() - start}ms)`);
}

async function main() {
  const mongod = await MongoMemoryServer.create();
  const mongoUri = mongod.getUri();
  await mongoose.connect(mongoUri);

  try {
    // Scenario 1: Exact reported bug regression (max 1861 with gap at 21 -> 1862, 1863, 1864)
    await runCase('Gap regression: max 1861 + legacy RELEASED ID 21 -> next members receive 1862, 1863, 1864', async () => {
      const { tenant, branch } = await createTenant('GAP');
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '20', name: 'M20' });
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '22', name: 'M22' });
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '1861', name: 'M1861' });
      // Simulate legacy RELEASED reservation at gap 21
      await IdentityReservation.findOneAndUpdate(
        { tenantId: tenant._id, numericId: '21' },
        { $set: { tenantId: tenant._id, numericId: '21', numericValue: 21, subjectType: 'CLIENT', status: 'RELEASED' } },
        { upsert: true }
      );

      const n1 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'New 1' });
      const n2 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'New 2' });
      const n3 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'New 3' });

      assert.equal(n1.clientId, '1862');
      assert.equal(n2.clientId, '1863');
      assert.equal(n3.clientId, '1864');
    });

    // Scenario 2: Normal sequential registration
    await runCase('Normal registration: existing 100, 101 -> next member receives 102', async () => {
      const { tenant, branch } = await createTenant('A');
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '100', name: 'M100' });
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '101', name: 'M101' });

      const m102 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'M102' });
      assert.equal(m102.clientId, '102');
    });

    // Scenario 3: Soft delete reserves ID 100 -> next receives 102
    await runCase('Soft-deleted 100 stays preserved; next member receives 102', async () => {
      const { tenant, branch, admin } = await createTenant('B');
      const m100 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '100', name: 'M100' });
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '101', name: 'M101' });

      await memberDeletionService.softDeleteMembers({
        tenantId: tenant._id,
        adminUser: admin,
        memberIds: [m100._id],
        reason: 'Soft delete test',
      });

      const m102 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'M102' });
      assert.equal(m102.clientId, '102');
    });

    // Scenario 4: Permanent delete 101, 102 -> RETIRED, never reused; next receives 103, 104
    await runCase('Permanently deleted 101, 102 are RETIRED and never reused; next receive 103, 104', async () => {
      const { tenant, branch, admin } = await createTenant('C');
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '100', name: 'M100' });
      const m101 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '101', name: 'M101' });
      const m102 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '102', name: 'M102' });

      await memberDeletionService.softDeleteMembers({
        tenantId: tenant._id,
        adminUser: admin,
        memberIds: [m101._id, m102._id],
        reason: 'Prepare permanent delete',
      });
      await memberDeletionService.permanentDeleteMember({
        tenantId: tenant._id,
        adminUser: admin,
        memberId: m101._id,
        confirmationText: 'PERMANENTLY DELETE',
      });
      await memberDeletionService.permanentDeleteMember({
        tenantId: tenant._id,
        adminUser: admin,
        memberId: m102._id,
        confirmationText: 'PERMANENTLY DELETE',
      });

      const r101 = await IdentityReservation.findOne({ tenantId: tenant._id, numericId: '101' }).lean();
      const r102 = await IdentityReservation.findOne({ tenantId: tenant._id, numericId: '102' }).lean();
      assert.equal(r101.status, 'RETIRED');
      assert.equal(r102.status, 'RETIRED');

      const next1 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'New 1' });
      const next2 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'New 2' });
      assert.equal(next1.clientId, '103');
      assert.equal(next2.clientId, '104');
    });

    // Scenario 5: Restore preserves original ID
    await runCase('Restoring soft-deleted member preserves original ID', async () => {
      const { tenant, branch, admin } = await createTenant('D');
      const m100 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '100', name: 'M100' });
      await memberDeletionService.softDeleteMembers({
        tenantId: tenant._id,
        adminUser: admin,
        memberIds: [m100._id],
      });
      const restored = await memberDeletionService.restoreMember({
        tenantId: tenant._id,
        adminUser: admin,
        memberId: m100._id,
      });
      assert.equal(restored.clientId, '100');
      const resv = await IdentityReservation.findOne({ tenantId: tenant._id, numericId: '100' }).lean();
      assert.equal(resv.status, 'COMMITTED');
      assert.equal(String(resv.targetId), String(m100._id));
    });

    // Scenario 6: Bulk permanent deletion retires IDs and never lowers counter
    await runCase('Bulk permanent deletion retires IDs and never decreases sequence counter', async () => {
      const { tenant, branch, admin } = await createTenant('E');
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '100', name: 'M1' });
      const m2 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '101', name: 'M2' });
      const m3 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '102', name: 'M3' });
      const m4 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '103', name: 'M4' });

      await ClientSequence.findOneAndUpdate(
        { _id: `${tenant._id}:member_numeric` },
        { $set: { tenantId: tenant._id, sequenceKey: 'member_numeric', sequence: 150 } },
        { upsert: true }
      );

      await memberDeletionService.softDeleteMembers({
        tenantId: tenant._id,
        adminUser: admin,
        memberIds: [m2._id, m3._id, m4._id],
      });
      const bulkRes = await memberDeletionService.bulkPermanentDeleteMembers({
        tenantId: tenant._id,
        adminUser: admin,
        memberIds: [m2._id, m3._id, m4._id],
        expectedCount: 3,
        confirmationText: 'DELETE 3 MEMBERS',
      });
      assert.equal(bulkRes.deletedCount, 3);

      const seqAfter = await ClientSequence.findById(`${tenant._id}:member_numeric`).lean();
      assert.equal(seqAfter.sequence, 150);

      const next = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'After Bulk' });
      assert.equal(next.clientId, '151');
    });

    // Scenario 7: Failed registration permanently retires allocated ID (never reused)
    await runCase('Failed registration retires allocated ID permanently without reuse', async () => {
      const { tenant, branch } = await createTenant('F');
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '100', name: 'M100' });

      const reservedId = await memberIdService.allocateNextMemberId({ tenantId: tenant._id });
      assert.equal(reservedId, '101');

      await memberIdService.releaseIdentityReservation({
        tenantId: tenant._id,
        numericId: reservedId,
      });

      const r101 = await IdentityReservation.findOne({ tenantId: tenant._id, numericId: '101' }).lean();
      assert.equal(r101.status, 'RETIRED');

      const nextMember = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'After Fail' });
      assert.equal(nextMember.clientId, '102');
    });

    // Scenario 8: Simultaneous registrations produce unique strictly sequential IDs above max
    await runCase('Concurrent registration allocates unique sequential IDs above max and skips gaps', async () => {
      const { tenant, branch } = await createTenant('G');
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '100', name: 'M100' });
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '105', name: 'M105' });

      const created = await Promise.all(
        Array.from({ length: 15 }, (_, i) =>
          ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: `Conc ${i}` })
        )
      );
      const ids = created.map((c) => Number(c.clientId)).sort((a, b) => a - b);
      assert.equal(new Set(ids).size, 15);
      assert.equal(ids[0], 106);
      assert.equal(ids[14], 120);
    });

    // Scenario 9: Biometric quarantine safety -> RETIRED after ack (never reused)
    await runCase('Biometric incomplete cleanup quarantines ID, then retires it on ack without reuse', async () => {
      const { tenant, branch, admin } = await createTenant('H');
      const device = await BiometricDevice.create({
        tenantId: tenant._id,
        branchId: branch._id,
        deviceId: 50,
        deviceName: 'Gate H',
        serialNumber: `SNH-${Date.now()}`,
        manufacturer: 'eSSL',
        model: 'X2008',
        supportsRemoteEnrollment: true,
        isActive: true,
        status: 'ONLINE',
      });
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '100', name: 'M100' });
      const m101 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '101', name: 'M101 Bio' });
      await BiometricEnrollment.create({
        tenantId: tenant._id,
        branchId: branch._id,
        clientProfileId: m101._id,
        assignedDeviceId: device._id,
        biometricUserId: '101',
        status: 'ENROLLED',
      });
      await BiometricUserMapping.create({
        tenantId: tenant._id,
        branchId: branch._id,
        deviceId: device._id,
        clientProfileId: m101._id,
        biometricUserId: '101',
        subjectType: 'CLIENT',
        status: 'ACTIVE',
      });

      await memberDeletionService.softDeleteMembers({
        tenantId: tenant._id,
        adminUser: admin,
        memberIds: [m101._id],
      });

      await BiometricDeviceCommand.updateMany(
        { tenantId: tenant._id, targetPin: '101', accessControlAction: 'DELETE_USER' },
        { $set: { status: 'FAILED', error: 'Device offline' } }
      );
      await ClientProfile.updateOne({ _id: m101._id }, { $set: { biometricRemovalStatus: 'FAILED' } });

      const permRes = await memberDeletionService.permanentDeleteMember({
        tenantId: tenant._id,
        adminUser: admin,
        memberId: m101._id,
        confirmationText: 'PERMANENTLY DELETE',
      });
      assert.equal(permRes.permanentlyDeleted, true);

      const qResv = await IdentityReservation.findOne({ tenantId: tenant._id, numericId: '101' }).lean();
      assert.equal(qResv.status, 'QUARANTINED');

      const mNext = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Skip Quarantined' });
      assert.equal(mNext.clientId, '102');

      await BiometricDeviceCommand.create({
        tenantId: tenant._id,
        deviceId: device._id,
        branchId: branch._id,
        commandId: `DEL-101-RETRY-${Date.now()}`,
        commandType: 'DATA_DELETE_USERINFO',
        commandPayload: 'DATA DELETE USERINFO PIN=101',
        targetPin: '101',
        accessControlAction: 'DELETE_USER',
        status: 'ACKNOWLEDGED',
      });
      const rel = await memberIdService.releaseQuarantinedIdIfClean({ tenantId: tenant._id, numericId: '101' });
      assert.equal(rel.retired, true);
      assert.equal(rel.released, false);

      const afterAckResv = await IdentityReservation.findOne({ tenantId: tenant._id, numericId: '101' }).lean();
      assert.equal(afterAckResv.status, 'RETIRED');

      // Next member MUST receive 103, NEVER reuse 101
      const mAfterAck = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'After Ack' });
      assert.equal(mAfterAck.clientId, '103');
    });

    // Scenario 10: Idempotent monotonic reconcileTenantIdPool
    await runCase('Idempotent reconcileTenantIdPool preserves gaps and never lowers counter', async () => {
      const { tenant, branch } = await createTenant('I');
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '100', name: 'M100' });
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '103', name: 'M103' });
      await ClientSequence.findOneAndUpdate(
        { _id: `${tenant._id}:member_numeric` },
        { $set: { tenantId: tenant._id, sequenceKey: 'member_numeric', sequence: 200 } },
        { upsert: true }
      );

      const rec1 = await memberIdService.reconcileTenantIdPool({ tenantId: tenant._id, dryRun: false });
      assert.equal(rec1.previousSequence, 200);
      assert.equal(rec1.reconciledSequence, 200);
      assert.equal(rec1.sequenceUpdated, false);
      assert.equal(rec1.newlyReleasedGapsCount, 0);
      assert.equal(rec1.nextAllocatedId, '201');

      const m1 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Next 201' });
      const m2 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Next 202' });
      assert.equal(m1.clientId, '201');
      assert.equal(m2.clientId, '202');
    });

    // Scenario 11: Migration advances on higher imported ID, never lowers on lower imported ID
    await runCase('Migration: higher imported ID advances sequence; lower imported ID never decreases it', async () => {
      const { tenant, branch } = await createTenant('M');
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '1861', name: 'Existing' });
      await memberIdService.advanceMemberIdSequence({ tenantId: tenant._id, minSequence: 1861 });

      // Lower import must NOT decrease counter
      await memberIdService.advanceMemberIdSequence({ tenantId: tenant._id, minSequence: 500 });
      let seq = await ClientSequence.findById(`${tenant._id}:member_numeric`).lean();
      assert.equal(seq.sequence, 1861);

      // Higher import MUST advance counter
      await memberIdService.advanceMemberIdSequence({ tenantId: tenant._id, minSequence: 2500 });
      seq = await ClientSequence.findById(`${tenant._id}:member_numeric`).lean();
      assert.equal(seq.sequence, 2500);

      const next = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Post Migration' });
      assert.equal(next.clientId, '2501');
    });

    // Scenario 12: Multi-tenant isolation
    await runCase('Multi-tenant isolation: Tenant A at 1862 does not affect Tenant B starting at 1001', async () => {
      const a = await createTenant('TA');
      const b = await createTenant('TB');
      await ClientProfile.create({ tenantId: a.tenant._id, branchId: a.branch._id, clientId: '1861', name: 'A1861' });
      const aNext = await ClientProfile.create({ tenantId: a.tenant._id, branchId: a.branch._id, name: 'A1862' });
      const bFirst = await ClientProfile.create({ tenantId: b.tenant._id, branchId: b.branch._id, name: 'B1001' });

      assert.equal(aNext.clientId, '1862');
      assert.equal(bFirst.clientId, '1001');
    });

    // Scenario 13: Application restart (Mongoose disconnect/reconnect) preserves sequence
    await runCase('Restart simulation: disconnect & reconnect preserves monotonic sequence', async () => {
      const { tenant, branch } = await createTenant('R');
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '1861', name: 'Before' });
      const before = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'M1862' });
      assert.equal(before.clientId, '1862');

      await mongoose.disconnect();
      await mongoose.connect(mongoUri);

      const after = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'M1863' });
      assert.equal(after.clientId, '1863');
    });

    console.log('\nALL TARGETED MONOTONIC MEMBER ID SEQUENCE TESTS PASSED.');
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
