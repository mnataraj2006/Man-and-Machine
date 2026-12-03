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

  test('Platform Owner Control Center workflow: dashboard cards, support reply/status, platform user toggle, 404', async ({
    page,
    request,
  }) => {
    const telemetry = attachTelemetry(page);
    await loginViaApiAndHydrate(page, request, 'PLATFORM_OWNER');

    await page.goto('/platform/dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/Platform Overview/i);
    await expect(page.locator('body')).toContainText(/Total Branches/i);
    await expect(page.locator('body')).toContainText(/Total Members/i);
    await expect(page.locator('body')).toContainText(/Active Memberships/i);
    await expect(page.locator('body')).toContainText(/Employees & Trainers/i);
    await expect(page.locator('body')).toContainText(/Today's Attendance/i);
    await expect(page.locator('body')).toContainText(/Revenue Collected/i);
    await expect(page.locator('body')).toContainText(/Platform Trends/i);
    await expect(page.locator('body')).toContainText(/Kovilpatti Main/i);
    await expect(page.locator('body')).toContainText(/Requires Attention/i);
    await expect(page.locator('body')).toContainText(/Recent Activity/i);
    await expect(page.locator('body')).toContainText(/Quick Actions/i);

    // Period filter toggle (7 days)
    await page.getByRole('button', { name: '7 days', exact: true }).click();
    await expect(page.locator('body')).toContainText(/\(7d\)/);

    // Clickable KPI card -> Tenants
    await page.getByRole('button', { name: /Total Gyms \/ Active/i }).click();
    await page.waitForURL(/\/platform\/tenants/);
    await expect(page.locator('body')).toContainText(/Registered Gym Tenants/i);

    // Back to Dashboard -> Click Open Support Tickets KPI card -> Support
    await page.goto('/platform/dashboard', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Open Support Tickets/i }).click();
    await page.waitForURL(/\/platform\/support/);
    await expect(page.locator('body')).toContainText(/TKT-QA001/);

    // Reply to ticket & update status
    await page.getByPlaceholder(/Write a platform support reply/i).fill('ADMS push interval verified at 30s.');
    await page.getByRole('button', { name: /Reply/i }).first().click();
    await expect(page.locator('body')).toContainText(/ADMS push interval verified at 30s\./);

    await page.getByLabel('Status for TKT-QA001').selectOption('RESOLVED');
    await expect(page.getByLabel('Status for TKT-QA001')).toHaveValue('RESOLVED');

    // Platform Users -> Create & Deactivate
    await page.goto('/platform/users', { waitUntil: 'domcontentloaded' });
    await page.getByPlaceholder('Full Name').fill('QA Support Agent');
    await page.getByPlaceholder('Email').fill('qa.support.agent@manandmachine.test');
    await page.getByPlaceholder(/Password/i).fill('QaPassword@123');
    await page.getByRole('button', { name: /Create Platform User/i }).click();
    await expect(page.locator('body')).toContainText('qa.support.agent@manandmachine.test');

    await page
      .locator('div', { hasText: 'qa.support.agent@manandmachine.test' })
      .getByRole('button', { name: 'Deactivate' })
      .first()
      .click();
    await expect(page.locator('body')).toContainText(/SUSPENDED/);

    // Unknown platform route -> 404 Not Found
    await page.goto('/platform/nonexistent-platform-404', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/404|route does not exist/i);

    // Sign Out from Platform Control Center -> Public Landing Page (/)
    await page.goto('/platform/dashboard', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Sign Out/i }).click();
    await page.waitForURL((url) => url.pathname === '/');
    await expect(page.locator('body')).toContainText(/Start Your Gym/i);

    expect(telemetry.pageErrors).toEqual([]);
    expect(telemetry.serverErrors).toEqual([]);
  });
});
