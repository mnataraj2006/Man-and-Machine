const assert = require('assert');
const { createTestEnvironment } = require('./testEnvironment');
const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const dashboardConfigService = require('../services/dashboardConfigService');
const dashboardMetricsService = require('../services/dashboardMetricsService');

async function run() {
  const env = await createTestEnvironment({ name: 'dash_custom' });
  try {
    const tenant = await Tenant.create({
      name: 'Custom Gym',
      slug: `custom-gym-${Date.now()}`,
      ownerName: 'Owner',
      ownerEmail: `owner-${Date.now()}@custom.local`,
      ownerPhone: '9000000055',
      status: 'ACTIVE',
      subscriptionStatus: 'ACTIVE',
    });
    const branch1 = await Branch.create({ tenantId: tenant._id, name: 'HQ', city: 'Chennai', code: 'CHN', isActive: true });
    const branch2 = await Branch.create({ tenantId: tenant._id, name: 'South', city: 'Madurai', code: 'MDU', isActive: true });

    const ownerUser = await User.create({
      tenantId: tenant._id,
      name: 'Gym Owner',
      email: `owner-u-${Date.now()}@custom.local`,
      phone: '9000000056',
      password: 'hashedpassword123',
      role: 'GYM_OWNER',
      status: 'ACTIVE',
    });
    const branchAdmin = await User.create({
      tenantId: tenant._id,
      branchId: branch1._id,
      name: 'Branch Admin',
      email: `branch-a-${Date.now()}@custom.local`,
      phone: '9000000057',
      password: 'hashedpassword123',
      role: 'ADMIN',
      status: 'ACTIVE',
    });

    // 1. Default config creation
    const { config: initial } = await dashboardConfigService.getOrCreateConfiguration({
      reqUser: ownerUser,
      requestedBranchId: 'ALL',
    });
    assert.strictEqual(initial.activePreset, 'recommended');
    assert(Array.isArray(initial.kpiOrder) && initial.kpiOrder.length > 0);
    assert.strictEqual(initial.charts.revenueTrend, true);
    assert.strictEqual(initial.sections.biometricHealth, true);

    // 2. All 33 KPIs and 11 reminders compute cleanly
    assert.strictEqual(dashboardConfigService.KPI_KEYS.length, 33, 'Expected 33 KPI keys');
    assert.strictEqual(dashboardConfigService.REMINDER_KEYS.length, 11, 'Expected 11 reminder keys');

    const allRemindersEnabled = {};
    for (const rk of dashboardConfigService.REMINDER_KEYS) {
      const wf = dashboardConfigService.REMINDER_WINDOW_FIELD[rk];
      allRemindersEnabled[rk] = { enabled: true, [wf]: 7, limit: 10 };
    }
    const computed = await dashboardMetricsService.computeConfiguredMetrics({
      tenantId: tenant._id,
      branchId: null,
      enabledKpis: dashboardConfigService.KPI_KEYS,
      reminderConfig: allRemindersEnabled,
    });
    for (const k of dashboardConfigService.KPI_KEYS) {
      assert.strictEqual(typeof computed.values[k], 'number', `KPI ${k} must compute to a number`);
    }
    for (const rk of dashboardConfigService.REMINDER_KEYS) {
      assert(Array.isArray(computed.reminders[rk]), `Reminder ${rk} must return an array`);
    }

    // 3. Persist kpiOrder, charts, sections, activePreset
    const { config: updated } = await dashboardConfigService.updateConfiguration({
      reqUser: ownerUser,
      requestedBranchId: 'ALL',
      payload: {
        dashboardValues: { todayCollection: true, monthCollection: false },
        kpiOrder: ['todayCollection', 'totalMemberCount', 'activeMemberCount'],
        charts: { revenueTrend: false, order: ['attendanceTrend', 'membershipStatus', 'branchComparison', 'revenueTrend'] },
        sections: { biometricHealth: false },
        activePreset: 'custom',
      },
    });
    assert.strictEqual(updated.dashboardValues.todayCollection, true);
    assert.strictEqual(updated.dashboardValues.monthCollection, false);
    assert.deepStrictEqual(updated.kpiOrder, ['todayCollection', 'totalMemberCount', 'activeMemberCount']);
    assert.strictEqual(updated.charts.revenueTrend, false);
    assert.strictEqual(updated.charts.order[0], 'attendanceTrend');
    assert.strictEqual(updated.sections.biometricHealth, false);
    assert.strictEqual(updated.activePreset, 'custom');

    // 4. Optimistic concurrency check (stale expectedUpdatedAt -> 409)
    const staleDate = new Date(new Date(updated.updatedAt).getTime() - 10000).toISOString();
    await assert.rejects(
      () =>
        dashboardConfigService.updateConfiguration({
          reqUser: ownerUser,
          requestedBranchId: 'ALL',
          payload: { activePreset: 'minimal', expectedUpdatedAt: staleDate },
        }),
      (err) => err.statusCode === 409
    );

    // 5. Validation bounds (limit > 100 or days < 0 -> 400)
    await assert.rejects(
      () =>
        dashboardConfigService.updateConfiguration({
          reqUser: ownerUser,
          requestedBranchId: 'ALL',
          payload: { reminderLists: { membershipExpiry7: { enabled: true, daysBefore: -1, limit: 10 } } },
        }),
      (err) => err.statusCode === 400
    );

    // 6. Branch-restricted admin cannot access branch2
    await assert.rejects(
      () =>
        dashboardConfigService.getOrCreateConfiguration({
          reqUser: branchAdmin,
          requestedBranchId: String(branch2._id),
        }),
      (err) => err.statusCode === 403
    );

    // 7. Reset to default
    const { config: reset } = await dashboardConfigService.resetConfiguration({
      reqUser: ownerUser,
      requestedBranchId: 'ALL',
    });
    assert.strictEqual(reset.activePreset, 'recommended');
    assert.strictEqual(reset.charts.revenueTrend, true);
    assert.strictEqual(reset.sections.biometricHealth, true);

    console.log('PASS: All 33 KPIs, 11 reminders, layout/chart/section persistence, concurrency, validation, and branch isolation assertions passed.');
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
