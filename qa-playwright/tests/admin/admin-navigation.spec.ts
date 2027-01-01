import { test, expect, attachTelemetry, assertRouteHealthy } from '../../fixtures/auth.fixture';
import { ADMIN_PRIMARY_ROUTES } from '../../helpers/navigation';

test.describe('Admin Complete Route & Navigation Audit', () => {
  test('All Admin routes load with essential content and zero JS or 5xx errors', async ({ adminPage }) => {
    test.setTimeout(120_000);
    const telemetry = attachTelemetry(adminPage);

    for (const route of ADMIN_PRIMARY_ROUTES) {
      await assertRouteHealthy(adminPage, route, telemetry);
      expect(adminPage.url()).toContain('/admin');
    }

    expect(telemetry.consoleErrors, 'Unexpected console errors across Admin routes').toEqual([]);
  });

  test('Client and Trainer cannot access /admin/* routes via direct URL', async ({ clientPage, trainerPage }) => {
    await clientPage.goto('/admin/dashboard', { waitUntil: 'domcontentloaded' });
    await clientPage.waitForURL(/\/client/);

    await trainerPage.goto('/admin/employees', { waitUntil: 'domcontentloaded' });
    await trainerPage.waitForURL(/\/trainer/);
  });
});
