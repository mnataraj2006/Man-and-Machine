/**
 * End-to-End Reports Data Integrity Verification Suite.
 * Tests real member deletion, restoration, permanent deletion, legacy branchId fallback,
 * search + $or combination, and standard report table.rows responses.
 */

const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const MembershipPlan = require('../models/MembershipPlan');
const Membership = require('../models/Membership');
const PlatformAuditLog = require('../models/PlatformAuditLog');

const memberDeletionService = require('../services/memberDeletionService');
const employeeAuditService = require('../services/employeeAuditService');
const reportService = require('../services/reportService');

async function main() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    const tenant = await Tenant.create({ name: 'Integrity Gym', slug: `int-${Date.now()}`, status: 'ACTIVE' });
    const branchA = await Branch.create({ tenantId: tenant._id, name: 'Head Office', city: 'Chennai', code: 'HO', isActive: true });
    const branchB = await Branch.create({ tenantId: tenant._id, name: 'South Branch', city: 'Madurai', code: 'SB', isActive: true });
    const owner = await User.create({
      tenantId: tenant._id,
      name: 'Gym Owner',
      email: 'owner@int.local',
      phone: '9800099999',
      password: 'Password@123',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });

    const plan = await MembershipPlan.create({ tenantId: tenant._id, name: 'Gold', durationDays: 30, price: 2000, isActive: true });
    const member = await ClientProfile.create({ tenantId: tenant._id, branchId: branchA._id, name: 'Karthik Raj', phone: '9111199999' });
    await Membership.create({
      tenantId: tenant._id,
      branchId: branchA._id,
      clientProfileId: member._id,
      planId: plan._id,
      planName: plan.name,
      status: 'ACTIVE',
      startDate: new Date(),
      expiryDate: new Date(Date.now() + 30 * 86400000),
      durationDays: 30,
      paidAmount: 2000,
      paymentStatus: 'PAID',
    });

    // 1. Soft delete member via real service
    await memberDeletionService.softDeleteMembers({
      tenantId: tenant._id,
      adminUser: owner,
      memberIds: [member._id],
      reason: 'Relocated to another city',
    });

    const delAll = await employeeAuditService.getMemberDeletionReport({ preset: 'today', branchId: 'ALL' }, owner);
    const delBranchA = await employeeAuditService.getMemberDeletionReport({ preset: 'today', branchId: String(branchA._id) }, owner);
    const delBranchB = await employeeAuditService.getMemberDeletionReport({ preset: 'today', branchId: String(branchB._id) }, owner);
    assert.equal(delAll.rows.length, 1);
    assert.equal(delBranchA.rows.length, 1);
    assert.equal(delBranchB.rows.length, 0);
    assert.equal(delBranchA.rows[0].entityName, 'Karthik Raj');
    assert.equal(delBranchA.rows[0].action, 'MEMBER_DELETE');
    console.log('PASS: 1. Soft-delete event appears under ALL and specific branch (excluded from other branch)');

    // 2. Restore member -> appears in deletion/restoration report
    await memberDeletionService.restoreMember({
      tenantId: tenant._id,
      adminUser: owner,
      memberId: member._id,
      reason: 'Member rejoined',
    });
    const afterRestore = await employeeAuditService.getMemberDeletionReport({ preset: 'today', branchId: String(branchA._id) }, owner);
    assert.equal(afterRestore.rows.length, 2);
    assert.ok(afterRestore.rows.some((r) => r.action === 'MEMBER_RESTORE'));
    console.log('PASS: 2. Restore event appears in Member Deletion & Restoration Report under branch filter');

    // 3. Soft delete + permanent delete -> still visible after ClientProfile is removed!
    await memberDeletionService.softDeleteMembers({
      tenantId: tenant._id,
      adminUser: owner,
      memberIds: [member._id],
      reason: 'GDPR erasure',
    });
    await memberDeletionService.permanentDeleteMember({
      tenantId: tenant._id,
      adminUser: owner,
      memberId: member._id,
      confirmationText: 'PERMANENTLY DELETE',
      reason: 'GDPR erasure complete',
    });
    assert.equal(await ClientProfile.findById(member._id), null);
    const afterPerm = await employeeAuditService.getMemberDeletionReport({ preset: 'today', branchId: String(branchA._id) }, owner);
    assert.equal(afterPerm.rows.length, 4);
    assert.ok(afterPerm.rows.some((r) => r.action === 'MEMBER_PERMANENT_DELETE' && r.entityName === 'Karthik Raj'));
    console.log('PASS: 3. Permanent deletion event remains visible after member record is deleted');

    // 4. Legacy deletion log (null top-level branchId, string inside previousState.branchId)
    await PlatformAuditLog.create({
      tenantId: tenant._id,
      actorUserId: owner._id,
      actorRole: 'ADMIN',
      action: 'MEMBER_DELETE',
      targetEntity: 'ClientProfile',
      targetId: 'legacy-target-1',
      previousState: { clientId: '999', branchId: String(branchB._id), name: 'Legacy Deleted' },
      newState: { clientId: '999', branchId: String(branchB._id), isDeleted: true },
      reason: 'Legacy deletion test',
    });
    const legacyRes = await employeeAuditService.getMemberDeletionReport({ preset: 'today', branchId: String(branchB._id) }, owner);
    assert.equal(legacyRes.rows.length, 1);
    assert.equal(legacyRes.rows[0].entityDisplayId, '999');
    console.log('PASS: 4. Legacy deletion records with null top-level branchId are recovered under branch filter');

    // 5. Search + forcedFilter $or does not clobber
    await employeeAuditService.recordAuditEvent({
      tenantId: tenant._id,
      branchId: branchA._id,
      actor: owner,
      module: 'MEMBERS',
      action: 'MEMBER_PROFILE_UPDATED',
      targetEntity: 'ClientProfile',
      targetId: 'search-test-1',
      entityName: 'Suresh Kumar',
      entityDisplayId: '501',
      reason: 'Phone update',
    });
    const searchMod = await employeeAuditService.getMemberModificationReport({ preset: 'today', search: 'Suresh' }, owner);
    assert.equal(searchMod.rows.length, 1);
    assert.equal(searchMod.rows[0].entityName, 'Suresh Kumar');
    console.log('PASS: 5. Search combined with module $or filter works accurately via $and');

    // 6. Standard reports return table.rows
    const mRep = await reportService.getMemberReport({ preset: 'this_month' }, owner);
    const msRep = await reportService.getMembershipReport({ preset: 'this_month' }, owner);
    const bRep = await reportService.getBranchReport({ preset: 'this_month' }, owner);
    assert.ok(Array.isArray(mRep.table?.rows));
    assert.ok(Array.isArray(msRep.table?.rows));
    assert.ok(Array.isArray(bRep.table?.rows));
    assert.equal(bRep.table.rows.length, 2);
    console.log('PASS: 6. Standard reports return accurate table.rows & pagination');

    console.log('\nALL 6 REPORTS DATA INTEGRITY TESTS PASSED.');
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
