import { test, expect } from '@playwright/test';
import { attachTelemetry, assertRouteHealthy, loginViaApiAndHydrate } from '../../fixtures/auth.fixture';

test.describe('Page Connectivity & Routing Regressions', () => {
  test('Signup, Forgot Password, and Login query banners render without runtime errors', async ({ page }) => {
    const telemetry = attachTelemetry(page);

    await assertRouteHealthy(page, '/signup', telemetry);
    await expect(page.locator('form')).toBeVisible();

    await assertRouteHealthy(page, '/forgot-password', telemetry);
    await expect(page.locator('input[type="email"]')).toBeVisible();

    await page.goto('/login?activated=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/now active/i);

    await page.goto('/login?reset=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/password updated/i);

    expect(telemetry.pageErrors).toEqual([]);
  });

  test('Unauthenticated and non-platform users are blocked from /platform/* and /admin/platform-billing', async ({
    page,
    request,
  }) => {
    for (const p of ['/platform/dashboard', '/platform/tenants', '/platform/plans']) {
      await page.goto(p, { waitUntil: 'domcontentloaded' });
      await page.waitForURL(/\/platform\/login/);
    }

    await loginViaApiAndHydrate(page, request, 'ADMIN');
    await page.goto('/platform/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/admin\/dashboard/);

    await page.goto('/admin/platform-billing', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/admin\/dashboard/);
  });

  test('Settings Sign Out clears auth token from localStorage', async ({ page, request }) => {
    await loginViaApiAndHydrate(page, request, 'ADMIN');
    await page.goto('/admin/settings', { waitUntil: 'domcontentloaded' });

    const tokenBefore = await page.evaluate(() => localStorage.getItem('mm_auth_token'));
    expect(tokenBefore).toBeTruthy();

    await page.getByRole('button', { name: /log out|sign out/i }).first().click();
    await page.waitForURL(/\/login/);

    const tokenAfter = await page.evaluate(() => localStorage.getItem('mm_auth_token'));
    expect(tokenAfter).toBeNull();
  });
});
