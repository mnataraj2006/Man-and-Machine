/**
 * Targeted Verification Suite for Centralized Member ID Allocation, Reuse,
 * Biometric Quarantine Safety, Restoration, and Reconciliation.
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
    name: `Reuse Gym ${suffix}`,
    slug: `reuse-gym-${suffix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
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
  await mongoose.connect(mongod.getUri());

  try {
    // Scenario A: Normal sequential registration with existing 100, 101 -> 102
    await runCase('Scenario A: Existing 100, 101 -> next member receives 102', async () => {
      const { tenant, branch } = await createTenant('A');
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '100', name: 'M100' });
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '101', name: 'M101' });

      const m102 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'M102' });
      assert.equal(m102.clientId, '102');
    });

    // Scenario B: Soft delete reserves ID 100 -> next receives 102
    await runCase('Scenario B: Soft-deleted 100 stays reserved; next member receives 102', async () => {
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

    // Scenario C: Permanent delete 101, 102 -> next receives 101, then 102, then 103
    await runCase('Scenario C: Permanently deleted 101, 102 reused in lowest-first order, then 103', async () => {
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

      const next1 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'New 1' });
      const next2 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'New 2' });
      const next3 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'New 3' });

      assert.equal(next1.clientId, '101');
      assert.equal(next2.clientId, '102');
      assert.equal(next3.clientId, '103');
    });

    // Scenario D: Restore preserves original ID
    await runCase('Scenario D: Restoring soft-deleted member preserves original ID', async () => {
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

    // Scenario E: Bulk permanent deletion releases IDs & reconciles counter
    await runCase('Scenario E: Bulk permanent deletion releases IDs and reconciles stale counter', async () => {
      const { tenant, branch, admin } = await createTenant('E');
      const m1 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '100', name: 'M1' });
      const m2 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '101', name: 'M2' });
      const m3 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '102', name: 'M3' });
      const m4 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '103', name: 'M4' });

      // Artificially inflate counter to simulate stale counter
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
      assert.equal(seqAfter.sequence, 100);

      const next = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'After Bulk' });
      assert.equal(next.clientId, '101');
      assert.ok(m1.clientId === '100');
    });

    // Failed registration releases ID back to pool
    await runCase('Failed registration releases allocated ID immediately for reuse', async () => {
      const { tenant, branch } = await createTenant('F');
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '100', name: 'M100' });

      const reservedId = await memberIdService.allocateNextMemberId({ tenantId: tenant._id });
      assert.equal(reservedId, '101');

      // Simulate validation/DB failure before commit
      await memberIdService.releaseIdentityReservation({
        tenantId: tenant._id,
        numericId: reservedId,
        markReusable: true,
      });

      const nextMember = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'After Fail' });
      assert.equal(nextMember.clientId, '101');
    });

    // Concurrent registration produces zero duplicates and fills gaps safely
    await runCase('Concurrent registration fills released gaps with zero duplicates', async () => {
      const { tenant, branch } = await createTenant('G');
      await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, clientId: '100', name: 'M100' });
      await memberIdService.releaseMemberIdForReuse({ tenantId: tenant._id, numericId: '101' });
      await memberIdService.releaseMemberIdForReuse({ tenantId: tenant._id, numericId: '102' });

      const created = await Promise.all(
        Array.from({ length: 15 }, (_, i) =>
          ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: `Conc ${i}` })
        )
      );
      const ids = created.map((c) => Number(c.clientId)).sort((a, b) => a - b);
      assert.equal(new Set(ids).size, 15);
      assert.equal(ids[0], 101);
      assert.equal(ids[1], 102);
    });

    // Biometric quarantine safety
    await runCase('Biometric incomplete cleanup quarantines ID until device deletion verified', async () => {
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

      // Simulate FAILED delete command on device
      await BiometricDeviceCommand.updateMany(
        { tenantId: tenant._id, targetPin: '101', accessControlAction: 'DELETE_USER' },
        { $set: { status: 'FAILED', error: 'Device offline' } }
      );
      await ClientProfile.updateOne({ _id: m101._id }, { $set: { biometricRemovalStatus: 'FAILED' } });

      // Permanent delete succeeds record-wise, but ID 101 must be QUARANTINED
      const permRes = await memberDeletionService.permanentDeleteMember({
        tenantId: tenant._id,
        adminUser: admin,
        memberId: m101._id,
        confirmationText: 'PERMANENTLY DELETE',
      });
      assert.equal(permRes.permanentlyDeleted, true);

      const qResv = await IdentityReservation.findOne({ tenantId: tenant._id, numericId: '101' }).lean();
      assert.equal(qResv.status, 'QUARANTINED');

      // Next member MUST skip quarantined 101 and get 102
      const mNext = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Skip Quarantined' });
      assert.equal(mNext.clientId, '102');

      // Simulate later device acknowledgement -> releases quarantine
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
      assert.equal(rel.released, true);

      // Now next member safely reuses 101!
      const mReused = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Reuse After Ack' });
      assert.equal(mReused.clientId, '101');
    });

    // Idempotent reconciliation repairs gaps and stale counters
    await runCase('Idempotent reconcileTenantIdPool repairs gaps and stale counters without renumbering', async () => {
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
      assert.equal(rec1.reconciledSequence, 103);
      assert.equal(rec1.nextAllocatedId, '101');

      // Idempotent second run
      const rec2 = await memberIdService.reconcileTenantIdPool({ tenantId: tenant._id, dryRun: false });
      assert.equal(rec2.sequenceUpdated, false);
      assert.equal(rec2.nextAllocatedId, '101');

      const m1 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Fill 101' });
      const m2 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Fill 102' });
      const m3 = await ClientProfile.create({ tenantId: tenant._id, branchId: branch._id, name: 'Next 104' });
      assert.equal(m1.clientId, '101');
      assert.equal(m2.clientId, '102');
      assert.equal(m3.clientId, '104');
    });

    console.log('\nALL TARGETED MEMBER ID ALLOCATION & REUSE TESTS PASSED.');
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
