const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const ClientProfile = require('./src/models/ClientProfile');
const Employee = require('./src/models/Employee');
const MembershipPlan = require('./src/models/MembershipPlan');
const ClientSequence = require('./src/models/ClientSequence');
const BiometricEnrollment = require('./src/models/BiometricEnrollment');
const SaasPayment = require('./src/models/SaasPayment');
const SaasSubscription = require('./src/models/SaasSubscription');
const SaasPlan = require('./src/models/SaasPlan');
const MigrationRecord = require('./src/models/MigrationRecord');
const { runWithSystemTenantContext } = require('./src/utils/tenantContext');
const {
  validateBranchInTenant,
  validateClientProfileInTenant,
  validateMembershipPlanInTenant,
} = require('./src/utils/referentialIntegrity');
const { runMigrations } = require('./src/scripts/migrationRunner');
const { compareSchemaVsDbIndexes } = require('./src/scripts/indexAudit');

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  try {
    let passed = 0;
    const check = async (name, fn) => {
      await fn();
      passed += 1;
      console.log(`PASS [${passed}]: ${name}`);
    };

    const [tenantA, tenantB, tenantC] = await Tenant.create([
      { name: 'Gym Alpha', slug: 'gym-alpha', status: 'ACTIVE' },
      { name: 'Gym Beta', slug: 'gym-beta', status: 'ACTIVE' },
      { name: 'Gym Gamma', slug: 'gym-gamma', status: 'ACTIVE' },
    ]);

    await check('1. Multiple branches in the same city across tenants & within same tenant', async () => {
      const b1 = await Branch.create({ tenantId: tenantA._id, name: 'Alpha Anna Nagar', city: 'Chennai', code: 'CHN1' });
      const b2 = await Branch.create({ tenantId: tenantA._id, name: 'Alpha Velachery', city: 'Chennai', code: 'CHN2' });
      const b3 = await Branch.create({ tenantId: tenantA._id, name: 'Alpha Adyar', city: 'Chennai', code: 'CHN3' });
      const b4 = await Branch.create({ tenantId: tenantB._id, name: 'Beta Anna Nagar', city: 'Chennai', code: 'CHN1' });
      assert.strictEqual(b1.branchCode, 'CHN1');
      assert.strictEqual(b2.branchCode, 'CHN2');
      assert.strictEqual(b3.branchCode, 'CHN3');
      assert.strictEqual(b4.branchCode, 'CHN1');
    });

    await check('2. Tenant-scoped ClientSequence concurrency & independent tenant numbering', async () => {
      const [aIds, bIds] = await Promise.all([
        Promise.all(Array.from({ length: 5 }, () => ClientSequence.getNextClientId({ tenantId: tenantA._id }))),
        Promise.all(Array.from({ length: 5 }, () => ClientSequence.getNextClientId({ tenantId: tenantB._id }))),
      ]);
      assert.strictEqual(new Set(aIds).size, 5);
      assert.strictEqual(new Set(bIds).size, 5);
      assert.ok(aIds.includes('MM000001'));
      assert.ok(bIds.includes('MM000001'));

      const empA = await ClientSequence.getNextEmployeeId({ tenantId: tenantA._id });
      const empB = await ClientSequence.getNextEmployeeId({ tenantId: tenantB._id });
      assert.strictEqual(empA, 'EMP001');
      assert.strictEqual(empB, 'EMP001');
    });

    await check('3. Referential integrity validators reject cross-tenant references', async () => {
      const branchA = await Branch.findOne({ tenantId: tenantA._id, branchCode: 'CHN1' });
      const branchB = await Branch.findOne({ tenantId: tenantB._id, branchCode: 'CHN1' });

      const valid = await validateBranchInTenant(branchA._id, tenantA._id);
      assert.strictEqual(String(valid._id), String(branchA._id));

      await assert.rejects(
        () => validateBranchInTenant(branchB._id, tenantA._id),
        (err) => err.statusCode === 403
      );

      const clientA = await runWithSystemTenantContext(tenantA._id, 'phase2-test', () =>
        ClientProfile.create({
          tenantId: tenantA._id,
          branchId: branchA._id,
          clientId: 'MM000099',
          name: 'Ref Test',
          phone: '9000011111',
        })
      );
      await assert.rejects(
        () => validateClientProfileInTenant(clientA._id, tenantB._id),
        (err) => err.statusCode === 403
      );

      const planA = await runWithSystemTenantContext(tenantA._id, 'phase2-test', () =>
        MembershipPlan.create({
          tenantId: tenantA._id,
          name: 'Gold Monthly',
          code: 'GOLD_M',
          durationDays: 30,
        })
      );
      await assert.rejects(
        () => validateMembershipPlanInTenant(planA._id, tenantB._id),
        (err) => err.statusCode === 403
      );
    });

    await check('4. Legacy migration dry-run, apply, idempotency, and historical preservation', async () => {
      const branchC = await Branch.collection.insertOne({
        tenantId: tenantC._id,
        name: 'Legacy Gamma',
        city: 'Madurai',
        code: '',
        branchCode: '',
        isActive: true,
      });
      await ClientProfile.collection.insertOne({
        tenantId: tenantC._id,
        branchId: branchC.insertedId,
        clientId: 'MM000042',
        name: 'Legacy Member',
        phone: '9000022222',
        status: 'ACTIVE',
      });
      await Employee.collection.insertOne({
        tenantId: tenantC._id,
        branchId: branchC.insertedId,
        employeeId: 'EMP007',
        name: 'Legacy Staff',
        phone: '9000033333',
        role: 'STAFF',
      });

      const dryRes = await runMigrations({ dryRun: true });
      assert.ok(dryRes.length >= 5);
      const branchAfterDry = await Branch.collection.findOne({ _id: branchC.insertedId });
      assert.strictEqual(branchAfterDry.branchCode, '');

      const applyRes = await runMigrations({ dryRun: false });
      assert.ok(applyRes.some((r) => r.migrationId === '20261203_01_branch_code_backfill_and_city_index' && r.status === 'COMPLETED'));

      const branchAfterApply = await Branch.collection.findOne({ _id: branchC.insertedId });
      assert.strictEqual(branchAfterApply.branchCode, 'BR01');

      // Sequence initialized from MM000042 -> next is MM000043
      const nextC = await ClientSequence.getNextClientId({ tenantId: tenantC._id });
      assert.strictEqual(nextC, 'MM000043');
      const nextEmpC = await ClientSequence.getNextEmployeeId({ tenantId: tenantC._id });
      assert.strictEqual(nextEmpC, 'EMP008');

      // Second run is idempotent
      const secondRes = await runMigrations({ dryRun: false });
      assert.ok(secondRes.every((r) => r.skipped && r.reason === 'ALREADY_COMPLETED'));

      const completedCount = await MigrationRecord.countDocuments({ status: 'COMPLETED' });
      assert.ok(completedCount >= 5);
    });

    await check('5. Read-only schema-vs-DB index audit executes cleanly', async () => {
      const audit = await compareSchemaVsDbIndexes(mongoose.connection);
      assert.ok(audit.modelsChecked >= 60);
      assert.strictEqual(typeof audit.summary.missingCount, 'number');
    });

    console.log(`\nALL ${passed} PHASE 2 DATABASE ARCHITECTURE & MIGRATION TESTS PASSED!`);
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
})();
