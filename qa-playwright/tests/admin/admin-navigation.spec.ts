import { test, expect, attachTelemetry, assertRouteHealthy } from '../../fixtures/auth.fixture';

const ADMIN_ROUTES = [
  '/admin/dashboard',
  '/admin/branches',
  '/admin/clients',
  '/admin/trainers',
  '/admin/employees',
  '/admin/membership-plans',
  '/admin/memberships',
  '/admin/attendance',
  '/admin/biometric',
  '/admin/payments',
  '/admin/finance/summary',
  '/admin/finance/cash-approvals',
  '/admin/finance/invoices/today',
  '/admin/finance/invoices',
  '/admin/finance/collections/daily',
  '/admin/finance/collections/monthly',
  '/admin/finance/expenses',
  '/admin/finance/config',
  '/admin/reports',
  '/admin/notifications',
  '/admin/website/gallery',
  '/admin/website/content',
  '/admin/settings',
  '/admin/settings/sms',
  '/admin/settings/whatsapp',
  '/admin/settings/whatsapp/templates',
  '/admin/settings/whatsapp/automation',
  '/admin/settings/whatsapp/logs',
];

test.describe('Admin Complete Route & Navigation Audit', () => {
  test('All Admin routes load with essential content and zero JS or 5xx errors', async ({ adminPage }) => {
    test.setTimeout(120_000);
    const telemetry = attachTelemetry(adminPage);

    for (const route of ADMIN_ROUTES) {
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
