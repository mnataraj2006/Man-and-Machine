import { test, expect } from '@playwright/test';
import { attachTelemetry, assertRouteHealthy, loginViaApiAndHydrate } from '../../fixtures/auth.fixture';

test.describe('Page Connectivity, Role Protection & 404 Regressions', () => {
  test('Public routes (/pricing, /terms, /privacy, /signup, /forgot-password, /login banners) and unknown top-level 404', async ({
    page,
  }) => {
    const telemetry = attachTelemetry(page);

    for (const pub of ['/pricing', '/terms', '/privacy', '/signup', '/forgot-password']) {
      await assertRouteHealthy(page, pub, telemetry);
    }

    await page.goto('/login?activated=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/now active/i);

    await page.goto('/login?reset=1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/password updated/i);

    // Unknown top-level route renders 404 Not Found
    await page.goto('/this-page-does-not-exist-404', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/404|route does not exist|page not found/i);

    expect(telemetry.pageErrors).toEqual([]);
  });

  test('Unknown role-scoped routes show 404 instead of falling back to dashboards', async ({
    page,
    request,
  }) => {
    await loginViaApiAndHydrate(page, request, 'ADMIN');
    await page.goto('/admin/nonexistent-admin-route-404', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/404|route does not exist/i);
    await page.getByRole('button', { name: /return to dashboard/i }).click();
    await page.waitForURL(/\/admin\/dashboard/);

    await loginViaApiAndHydrate(page, request, 'CLIENT');
    await page.goto('/client/nonexistent-client-route-404', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/404|route does not exist/i);

    await loginViaApiAndHydrate(page, request, 'TRAINER');
    await page.goto('/trainer/nonexistent-trainer-route-404', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/404|route does not exist/i);
  });

  test('Cross-role route protection blocks unauthorized portals and /platform/*', async ({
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

    await page.goto('/client/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/admin\/dashboard/);

    await loginViaApiAndHydrate(page, request, 'CLIENT');
    await page.goto('/admin/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/client\/dashboard/);
    await page.goto('/trainer/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/client\/dashboard/);

    await loginViaApiAndHydrate(page, request, 'TRAINER');
    await page.goto('/admin/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/trainer\/dashboard/);
    await page.goto('/client/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/trainer\/dashboard/);
  });

  test('Browser Back/Forward, Refresh, and Settings Sign Out work cleanly', async ({ page, request }) => {
    await loginViaApiAndHydrate(page, request, 'ADMIN');
    await page.goto('/admin/clients', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/client|member/i);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/admin\/clients/);

    await page.goto('/admin/settings', { waitUntil: 'domcontentloaded' });
    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/clients/);
    await page.goForward();
    await expect(page).toHaveURL(/\/admin\/settings/);

    const tokenBefore = await page.evaluate(() => localStorage.getItem('mm_auth_token'));
    expect(tokenBefore).toBeTruthy();

    await page.getByRole('button', { name: /log out|sign out/i }).first().click();
    await page.waitForURL(/\/login/);

    const tokenAfter = await page.evaluate(() => localStorage.getItem('mm_auth_token'));
    expect(tokenAfter).toBeNull();
  });
});
