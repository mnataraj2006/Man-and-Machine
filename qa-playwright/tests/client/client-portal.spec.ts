import { test, expect, attachTelemetry, assertRouteHealthy, API_URL } from '../../fixtures/auth.fixture';

const CLIENT_ROUTES = [
  '/client/dashboard',
  '/client/workouts',
  '/client/attendance',
  '/client/biometric',
  '/client/progress',
  '/client/membership',
  '/client/payments',
  '/client/my-trainer',
  '/client/notifications',
  '/client/profile',
  '/client/settings',
];

test.describe('Client Portal & Role Enforcement', () => {
  test('Trainer information displays recorded experience and honest rating availability', async ({ clientPage }) => {
    await clientPage.goto('/client/my-trainer', { waitUntil: 'domcontentloaded' });
    await expect(clientPage.getByText('QA Coach Vikram', { exact: true })).toBeVisible();
    await expect(clientPage.getByText(/6 Years Experience/)).toBeVisible();
    await expect(clientPage.getByText('No rating recorded', { exact: true })).toBeVisible();
    await expect(clientPage.getByText(/Biomechanical Progressive Overload|Form Calibration & Hypertrophy/)).toHaveCount(0);
  });

  test('All Client routes load cleanly with zero JS or 5xx errors', async ({ clientPage }) => {
    const telemetry = attachTelemetry(clientPage);

    for (const route of CLIENT_ROUTES) {
      await assertRouteHealthy(clientPage, route, telemetry);
      expect(clientPage.url()).toContain('/client');
    }

    expect(telemetry.consoleErrors).toEqual([]);
  });

  test('Client can view active membership & biometric status and cannot access Admin/Trainer portals', async ({
    clientPage,
    clientToken,
    request,
  }) => {
    await clientPage.goto('/client/membership', { waitUntil: 'domcontentloaded' });
    await expect(clientPage.locator('body')).toContainText(/QA Pro Monthly|ACTIVE/i);

    await clientPage.goto('/admin/clients', { waitUntil: 'domcontentloaded' });
    await clientPage.waitForURL(/\/client/);

    await clientPage.goto('/trainer/dashboard', { waitUntil: 'domcontentloaded' });
    await clientPage.waitForURL(/\/client/);

    const adminRes = await request.get(`${API_URL}/admin/clients`, {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    expect(adminRes.status()).toBe(403);

    const trainerRes = await request.get(`${API_URL}/trainer/dashboard`, {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    expect(trainerRes.status()).toBe(403);
  });
});
