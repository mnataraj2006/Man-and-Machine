const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');
const { createTestEnvironment, assertFixture } = require('./testEnvironment');

(async () => {
  const fixture = await createTestEnvironment({ name: 'migration_rehearsal' });
  await assertFixture(fixture);
  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const ClientProfile = require('../models/ClientProfile');
  const MembershipPlan = require('../models/MembershipPlan');
  const Membership = require('../models/Membership');
  const User = require('../models/User');
  const Payment = require('../models/Payment');
  const Invoice = require('../models/Invoice');
  const Employee = require('../models/Employee');
  const TrainerProfile = require('../models/TrainerProfile');
  const Attendance = require('../models/Attendance');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricUserMapping = require('../models/BiometricUserMapping');
  const BiometricEnrollment = require('../models/BiometricEnrollment');
  const WebsiteContent = require('../models/WebsiteContent');
  const branchMigration = require('../scripts/migrateLegacyBranchOwnership');
  const websiteMigration = require('../scripts/migrateWebsiteContentTenancy');
  const { MIGRATIONS } = require('../scripts/migrationRunner');

  const tenantA = await Tenant.create({ name: 'Legacy Gym', slug: 'legacy-gym' });
  const tenantB = await Tenant.create({ name: 'Second Gym', slug: 'second-gym' });
  const branchId = new mongoose.Types.ObjectId();
  const conflictBranchId = new mongoose.Types.ObjectId();
  await Branch.collection.insertMany([
    { _id: branchId, name: 'Legacy Main', code: 'LM1', branchCode: 'LM1', city: 'Madurai', tenantId: null },
    { _id: conflictBranchId, name: 'Ambiguous', code: 'AMB1', branchCode: 'AMB1', city: 'Salem', tenantId: null },
  ]);

  const client = await ClientProfile.create({ tenantId: tenantA._id, branchId, name: 'Legacy Client', phone: '+15550000011' });
  const legacyUnownedClientId = new mongoose.Types.ObjectId();
  await ClientProfile.collection.insertOne({ _id: legacyUnownedClientId, tenantId: null, branchId, name: 'Legacy unowned client', phone: '+15550000014' });
  const plan = await MembershipPlan.create({ tenantId: tenantA._id, name: 'Legacy Plan', durationDays: 30, branchId, price: 100 });
  const member = await Membership.create({ tenantId: tenantA._id, branchId, clientProfileId: client._id, planId: plan._id, planName: plan.name, expiryDate: new Date(Date.now() + 86400000 * 30) });
  const invoice = await Invoice.create({ tenantId: tenantA._id, branchId, clientProfileId: client._id, invoiceNumber: 'LEG-001', description: 'Legacy membership invoice', totalAmount: 100, subtotal: 100, items: [{ title: 'Legacy Plan', quantity: 1, unitPrice: 100, amount: 100 }] });
  const payment = await Payment.create({ tenantId: tenantA._id, branchId, clientProfileId: client._id, invoiceId: invoice._id, membershipId: member._id, transactionId: 'MIG-REHEARSAL-1', description: 'Legacy membership payment', amount: 100, paymentMethod: 'CASH', status: 'PAID' });
  const user = await User.create({ tenantId: tenantA._id, branchId, name: 'Legacy Employee', email: 'legacy.employee@test.invalid', phone: '+15550000012', password: 'Rehearsal-pass-1', role: 'EMPLOYEE', status: 'ACTIVE' });
  const employee = await Employee.create({ tenantId: tenantA._id, branchId, userId: user._id, fullName: 'Legacy Employee', phone: '+15550000012', employeeId: 'EMP-MIG-1', designation: 'Coach', department: 'Fitness' });
  const trainerUser = await User.create({ tenantId: tenantA._id, branchId, name: 'Legacy Trainer', email: 'legacy.trainer@test.invalid', phone: '+15550000013', password: 'Rehearsal-pass-2', role: 'TRAINER', status: 'ACTIVE' });
  const trainer = await TrainerProfile.create({ tenantId: tenantA._id, branchId, userId: trainerUser._id });
  const device = await BiometricDevice.create({ tenantId: tenantA._id, branchId, deviceId: 9001, deviceName: 'Fixture Device', serialNumber: 'MIG-FIXTURE-1', communicationProtocol: 'ADMS' });
  const mapping = await BiometricUserMapping.create({ tenantId: tenantA._id, branchId, deviceId: device._id, biometricUserId: '9001', clientProfileId: client._id });
  const enrollment = await BiometricEnrollment.create({ tenantId: tenantA._id, branchId, deviceId: device._id, biometricUserId: '9001', clientProfileId: client._id });
  const attendance = await Attendance.create({ tenantId: tenantA._id, branchId, userId: user._id, date: new Date(), type: 'CHECK_IN' });

  await WebsiteContent.collection.insertOne({ _id: new mongoose.Types.ObjectId(), key: 'main', hero: { headline: 'Legacy tenant page' } });
  await WebsiteContent.collection.dropIndex('key_1');
  await WebsiteContent.collection.createIndex({ key: 1 }, { unique: true, name: 'key_1' });
  const contentId = (await WebsiteContent.collection.findOne({ key: 'main' }))._id;
  const websiteDry = await websiteMigration.run({ dryRun: true });
  assert.equal(websiteDry.unresolved.length, 1);
  const websiteApply = await websiteMigration.run({ dryRun: false, tenantId: String(tenantA._id), contentId: String(contentId) });
  assert.equal(websiteApply.assignedCount, 1);
  const indexMigration = MIGRATIONS.find((migration) => migration.id === '20261204_01_tenant_website_content_index');
  assert.ok(indexMigration);
  const indexResult = await indexMigration.run({ dryRun: false });
  assert.equal(indexResult.droppedGlobalIndex, true);
  await assert.rejects(() => WebsiteContent.collection.insertOne({ key: 'main', tenantId: tenantA._id }));
  await WebsiteContent.collection.insertOne({ key: 'main', tenantId: tenantB._id });
  const indexes = await WebsiteContent.collection.indexes();
  assert.equal(indexes.some((i) => i.name === 'key_1' && i.unique), false);
  assert.equal(indexes.some((i) => i.unique && i.key.tenantId === 1 && i.key.key === 1), true);
  await WebsiteContent.collection.dropIndex('tenantId_1_key_1'); // Simulate interruption after the old index drop but before replacement creation.
  const recoveredIndex = await indexMigration.run({ dryRun: false });
  assert.equal(recoveredIndex.tenantIndexEnsured, true, 'rerun completes an interrupted old-index transition');
  assert.equal((await WebsiteContent.collection.indexes()).some((i) => i.unique && i.key.tenantId === 1 && i.key.key === 1), true);

  const mappingPath = path.join(os.tmpdir(), `gymos-migration-${fixture.id}.json`);
  fs.writeFileSync(mappingPath, JSON.stringify([{ branchId: String(branchId), tenantId: String(tenantA._id), confirmedBy: 'Fixture Administrator' }]));
  assert.equal((await branchMigration.run({ mappingPath, dryRun: true })).results[0].status, 'READY');
  assert.equal((await branchMigration.run({ mappingPath, dryRun: true })).results[0].dependentTenantAssignments, 1);
  const applied = await branchMigration.run({ mappingPath, dryRun: false });
  assert.equal(applied.results[0].status, 'MIGRATED');
  assert.equal(String((await ClientProfile.collection.findOne({ _id: legacyUnownedClientId })).tenantId), String(tenantA._id), 'approved branch ownership is applied to previously unowned dependent data');
  assert.equal((await branchMigration.run({ mappingPath, dryRun: false })).results[0].status, 'ALREADY_OWNED');
  const ambiguousPath = path.join(os.tmpdir(), `gymos-migration-ambiguous-${fixture.id}.json`);
  fs.writeFileSync(ambiguousPath, JSON.stringify([{ branchId: String(conflictBranchId), tenantId: String(tenantA._id) }]));
  await assert.rejects(() => branchMigration.run({ mappingPath: ambiguousPath, dryRun: false }), /named administrative confirmation/);

  const recoveryBranchId = new mongoose.Types.ObjectId();
  await Branch.collection.insertOne({ _id: recoveryBranchId, name: 'Interrupted migration recovery', code: 'REC1', branchCode: 'REC1', city: 'Chennai', tenantId: null });
  const recoveryPath = path.join(os.tmpdir(), `gymos-migration-recovery-${fixture.id}.json`);
  fs.writeFileSync(recoveryPath, JSON.stringify([{ branchId: String(branchId), tenantId: String(tenantA._id), confirmedBy: 'Fixture Administrator' }, { branchId: String(recoveryBranchId), tenantId: String(tenantA._id), confirmedBy: 'Fixture Administrator' }]));
  await Branch.collection.updateOne({ _id: branchId }, { $set: { tenantId: tenantA._id } }); // Simulate a process interruption after the first branch commit.
  const recovered = await branchMigration.run({ mappingPath: recoveryPath, dryRun: false });
  assert.deepEqual(recovered.results.map((result) => result.status), ['ALREADY_OWNED', 'MIGRATED']);
  assert.equal(await Branch.countDocuments({ _id: { $in: [branchId, recoveryBranchId] }, tenantId: tenantA._id }), 2);
  fs.unlinkSync(recoveryPath);

  await Attendance.create({ tenantId: tenantB._id, branchId: conflictBranchId, userId: user._id, date: new Date(), type: 'CHECK_IN' });
  fs.writeFileSync(mappingPath, JSON.stringify([{ branchId: String(conflictBranchId), tenantId: String(tenantA._id), confirmedBy: 'Fixture Administrator' }]));
  await assert.rejects(() => branchMigration.run({ mappingPath, dryRun: false }), /Dependent tenant ownership conflicts/);
  assert.equal(await Branch.collection.countDocuments({ _id: conflictBranchId, tenantId: null }), 1);

  assert.equal(await ClientProfile.countDocuments({ _id: client._id, branchId }), 1);
  assert.equal(await Membership.countDocuments({ _id: member._id, branchId, planId: plan._id }), 1);
  assert.equal(await MembershipPlan.countDocuments({ _id: plan._id, branchId }), 1);
  assert.equal(await Payment.countDocuments({ _id: payment._id, invoiceId: invoice._id, membershipId: member._id, branchId }), 1);
  assert.equal(await Invoice.countDocuments({ _id: invoice._id, clientProfileId: client._id, branchId }), 1);
  assert.equal(await Employee.countDocuments({ _id: employee._id, branchId }), 1);
  assert.equal(await TrainerProfile.countDocuments({ _id: trainer._id, branchId }), 1);
  assert.equal(await Attendance.countDocuments({ _id: attendance._id, branchId }), 1);
  assert.equal(await BiometricDevice.countDocuments({ _id: device._id, branchId }), 1);
  assert.equal(await BiometricUserMapping.countDocuments({ _id: mapping._id, deviceId: device._id, branchId }), 1);
  assert.equal(await BiometricEnrollment.countDocuments({ _id: enrollment._id, branchId, clientProfileId: client._id }), 1);
  fs.unlinkSync(mappingPath);
  fs.unlinkSync(ambiguousPath);
  console.log('PASS: legacy content and branch ownership, global index replacement, dependency conflict rejection, repeated migration, and relationship preservation on isolated fixtures.');
  await fixture.cleanup();
})().catch((error) => { console.error(error); process.exit(1); });
