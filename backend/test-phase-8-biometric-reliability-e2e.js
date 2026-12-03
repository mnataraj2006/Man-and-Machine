const assert = require('assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { openDatabase } = require('../ManAndMachine-ADMS-Bridge/src/storage/database');

const Tenant = require('./src/models/Tenant');
const Branch = require('./src/models/Branch');
const BiometricDevice = require('./src/models/BiometricDevice');
const BiometricUserMapping = require('./src/models/BiometricUserMapping');
const ClientProfile = require('./src/models/ClientProfile');
const { runWithSystemTenantContext } = require('./src/utils/tenantContext');

(async () => {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([BiometricDevice.init(), BiometricUserMapping.init()]);

  try {
    let passed = 0;
    const check = async (name, fn) => {
      await fn();
      passed += 1;
      console.log(`PASS [${passed}]: ${name}`);
    };

    const [tenantA, tenantB] = await Tenant.create([
      { name: 'Bio Gym A', slug: 'bio-gym-a', status: 'ACTIVE' },
      { name: 'Bio Gym B', slug: 'bio-gym-b', status: 'ACTIVE' },
    ]);
    const branchA = await Branch.create({ tenantId: tenantA._id, name: 'A Main', city: 'Chennai', code: 'ABM' });

    await check('1. Multiple CHECK_IN and CHECK_OUT devices supported on the same branch', async () => {
      await runWithSystemTenantContext(tenantA._id, 'p8-test', async () => {
        const d1 = await BiometricDevice.create({
          tenantId: tenantA._id,
          branchId: branchA._id,
          deviceId: 1,
          deviceName: 'Gate 1 Entry',
          serialNumber: 'P8_SN_1',
          devicePurpose: 'CHECK_IN',
        });
        const d2 = await BiometricDevice.create({
          tenantId: tenantA._id,
          branchId: branchA._id,
          deviceId: 2,
          deviceName: 'Gate 2 Entry',
          serialNumber: 'P8_SN_2',
          devicePurpose: 'CHECK_IN',
        });
        const d3 = await BiometricDevice.create({
          tenantId: tenantA._id,
          branchId: branchA._id,
          deviceId: 3,
          deviceName: 'Gate 1 Exit',
          serialNumber: 'P8_SN_3',
          devicePurpose: 'CHECK_OUT',
        });
        assert.strictEqual(d1.devicePurpose, 'CHECK_IN');
        assert.strictEqual(d2.devicePurpose, 'CHECK_IN');
        assert.strictEqual(d3.devicePurpose, 'CHECK_OUT');
      });
    });

    await check('2. Device-scoped PIN uniqueness enforced & same PIN allowed across different devices', async () => {
      await runWithSystemTenantContext(tenantA._id, 'p8-test', async () => {
        const d1 = await BiometricDevice.findOne({ serialNumber: 'P8_SN_1' });
        const d2 = await BiometricDevice.findOne({ serialNumber: 'P8_SN_2' });
        const c1 = await ClientProfile.create({ tenantId: tenantA._id, branchId: branchA._id, clientId: 'MM000001', name: 'M1', phone: '9000000001' });
        const c2 = await ClientProfile.create({ tenantId: tenantA._id, branchId: branchA._id, clientId: 'MM000002', name: 'M2', phone: '9000000002' });

        await BiometricUserMapping.create({ tenantId: tenantA._id, branchId: branchA._id, deviceId: d1._id, clientProfileId: c1._id, biometricUserId: '1001' });
        await assert.rejects(
          () => BiometricUserMapping.create({ tenantId: tenantA._id, branchId: branchA._id, deviceId: d1._id, clientProfileId: c2._id, biometricUserId: '1001' }),
          (err) => err.code === 11000
        );
        // Same PIN on second device is permitted
        const m2 = await BiometricUserMapping.create({ tenantId: tenantA._id, branchId: branchA._id, deviceId: d2._id, clientProfileId: c2._id, biometricUserId: '1001' });
        assert.strictEqual(m2.biometricUserId, '1001');
      });
    });

    await check('3. SQLite ADMS Bridge schema_migrations applies v1_registry_tenant_id cleanly', async () => {
      const db = openDatabase(':memory:');
      const mig = db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get('v1_registry_tenant_id');
      assert.strictEqual(mig.version, 'v1_registry_tenant_id');
      const cols = db.prepare('PRAGMA table_info(registry_cache)').all();
      assert.ok(cols.some((c) => c.name === 'tenant_id'));
      db.close();
    });

    console.log(`\nALL ${passed} PHASE 8 BIOMETRIC RELIABILITY TESTS PASSED!`);
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
})();
