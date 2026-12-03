import { test, expect, attachTelemetry, assertRouteHealthy, TEST_USERS } from '../../fixtures/auth.fixture';

test.describe('Authentication & Public Pages', () => {
  test('Public landing page loads with key sections, pricing, CTAs and zero JS/API errors', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await assertRouteHealthy(page, '/', telemetry);
    await expect(page.locator('header')).toBeVisible();
    await expect(page.locator('footer')).toBeVisible();
    await expect(page.getByRole('button', { name: /start your gym/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /sign in/i }).first()).toBeVisible();
    await expect(page.locator('#pricing')).toBeVisible();
    expect(telemetry.consoleErrors).toEqual([]);
  });

  test('Login form validates invalid credentials and logs in Admin cleanly', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await page.goto('/login', { waitUntil: 'domcontentloaded' });

    await page.locator('input[type="email"]').fill('nonexistent@manandmachine.test');
    await page.locator('input[type="password"]').fill('WrongPassword@123');
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.locator('body')).toContainText(/invalid|incorrect|not found|failed/i);

    await page.locator('input[type="email"]').fill(TEST_USERS.ADMIN.email);
    await page.locator('input[type="password"]').fill(TEST_USERS.ADMIN.password);
    await page.getByRole('button', { name: /sign in/i }).click();

    await page.waitForURL(/\/admin/);
    await expect(page.locator('body')).toContainText(/dashboard|overview|branch/i);
    expect(telemetry.pageErrors).toEqual([]);
  });

  test('Signup, Forgot Password, and invalid Activation/Reset token pages render gracefully', async ({ page }) => {
    const telemetry = attachTelemetry(page);

    await assertRouteHealthy(page, '/signup', telemetry);
    await expect(page.locator('form')).toBeVisible();

    await assertRouteHealthy(page, '/forgot-password', telemetry);
    await expect(page.locator('input[type="email"]')).toBeVisible();

    await page.goto('/activate-account/invalid-qa-token-123', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    await expect(page.locator('body')).toContainText(/invalid|expired|activation/i);

    await page.goto('/reset-password/invalid-qa-token-123', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    await expect(page.locator('body')).toContainText(/invalid|expired|reset/i);

    expect(telemetry.pageErrors).toEqual([]);
  });

  test('Unauthenticated users are redirected to /login from protected routes', async ({ page }) => {
    for (const protectedPath of ['/admin/dashboard', '/client/dashboard', '/trainer/dashboard', '/account']) {
      await page.goto(protectedPath, { waitUntil: 'domcontentloaded' });
      await page.waitForURL(/\/login/);
    }
  });
});
