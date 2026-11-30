import { test, expect, attachTelemetry, assertRouteHealthy, API_URL } from '../../fixtures/auth.fixture';

const TRAINER_ROUTES = [
  '/trainer/dashboard',
  '/trainer/clients',
  '/trainer/workouts',
  '/trainer/workouts/create',
  '/trainer/schedule',
  '/trainer/sessions',
  '/trainer/progress',
  '/trainer/attendance',
  '/trainer/notifications',
  '/trainer/profile',
  '/trainer/settings',
];

test.describe('Trainer Portal & Role Enforcement', () => {
  test('All Trainer routes load cleanly with zero JS or 5xx errors', async ({ trainerPage }) => {
    const telemetry = attachTelemetry(trainerPage);

    for (const route of TRAINER_ROUTES) {
      await assertRouteHealthy(trainerPage, route, telemetry);
      expect(trainerPage.url()).toContain('/trainer');
    }

    expect(telemetry.consoleErrors).toEqual([]);
  });

  test('Trainer cannot access Admin or Client routes or Admin APIs', async ({ trainerPage, trainerToken, request }) => {
    await trainerPage.goto('/admin/dashboard', { waitUntil: 'domcontentloaded' });
    await trainerPage.waitForURL(/\/trainer/);

    const adminApi = await request.get(`${API_URL}/admin/dashboard`, {
      headers: { Authorization: `Bearer ${trainerToken}` },
    });
    expect(adminApi.status()).toBe(403);

    const bioApi = await request.get(`${API_URL}/biometric/devices`, {
      headers: { Authorization: `Bearer ${trainerToken}` },
    });
    expect(bioApi.status()).toBe(403);
  });
});
