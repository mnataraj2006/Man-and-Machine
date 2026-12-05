const assert = require('assert');
const { createTestEnvironment } = require('./testEnvironment');
const FinanceConfig = require('../models/FinanceConfig');
const Tenant = require('../models/Tenant');

/**
 * Regression test definition for Task 1:
 * Verifies concurrent cold-start initialization of FinanceConfig.getOrCreateConfig
 * never throws E11000 duplicate-key errors and preserves a single document per tenant.
 */
async function run() {
  const env = await createTestEnvironment({ name: 'dashboard_concurrency' });
  try {
    const tenant = await Tenant.create({
      name: 'Concurrency Gym',
      slug: `conc-gym-${Date.now()}`,
      ownerName: 'Owner',
      ownerEmail: `owner-${Date.now()}@gymos.local`,
      ownerPhone: '9000000001',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
    });

    const results = await Promise.all(
      Array.from({ length: 20 }, () => FinanceConfig.getOrCreateConfig(tenant._id))
    );
    assert.strictEqual(results.length, 20);
    const ids = new Set(results.map((r) => String(r._id)));
    assert.strictEqual(ids.size, 1, 'All concurrent calls must resolve to the same FinanceConfig document');
    const count = await FinanceConfig.countDocuments({ tenantId: tenant._id, key: 'default' });
    assert.strictEqual(count, 1, 'Only one FinanceConfig document may exist per tenant');
    console.log('PASS: Concurrent FinanceConfig.getOrCreateConfig is idempotent and race-free.');
  } finally {
    await env.cleanup();
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { run };
