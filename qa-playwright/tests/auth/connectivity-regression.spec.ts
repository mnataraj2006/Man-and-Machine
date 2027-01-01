import { test, expect } from '@playwright/test';
import { API_URL, attachTelemetry, assertRouteHealthy, loginViaApiAndHydrate, TEST_USERS } from '../../fixtures/auth.fixture';
import { completeStepUpIfPrompted } from '../../helpers/step-up';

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
    await page.waitForURL(/\/admin\/(dashboard|onboarding)/);

    await loginViaApiAndHydrate(page, request, 'CLIENT');
    await page.goto('/client/nonexistent-client-route-404', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/404|route does not exist/i);

    await loginViaApiAndHydrate(page, request, 'TRAINER');
    await page.goto('/trainer/nonexistent-trainer-route-404', { waitUntil: 'load' });
    await expect(page.locator('body')).toContainText(/404|route does not exist/i, { timeout: 15_000 });
  });

  test('Cross-role route protection blocks unauthorized portals and /platform/*', async ({
    page,
    request,
  }) => {
    for (const p of ['/platform/login', '/platform/dashboard', '/platform/tenants', '/platform/plans']) {
      await page.goto(p, { waitUntil: 'domcontentloaded' });
      await page.waitForURL((url) => url.pathname === '/login');
    }

    await loginViaApiAndHydrate(page, request, 'ADMIN');
    await page.goto('/platform/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/admin\/(dashboard|onboarding)/);

    await page.goto('/admin/platform-billing', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/admin\/(dashboard|onboarding)/);

    await page.goto('/client/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/admin\/(dashboard|onboarding)/);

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
    await loginViaApiAndHydrate(page, request, 'ADMIN', true);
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

    // Verify revoked JWT cannot access protected /api/auth/me or protected routes after reload
    const meAfterLogout = await request.get(`${API_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${tokenBefore}` },
    });
    expect(meAfterLogout.status()).toBe(401);
    await page.goto('/admin/clients', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/login/);
  });

  test('Platform Owner Control Center workflow: dashboard cards, support reply/status, platform user toggle, 404', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const qaTenantName = `QA Fitness Hub ${Date.now().toString().slice(-6)}`;
    const telemetry = attachTelemetry(page);
    const platformToken = await loginViaApiAndHydrate(page, request, 'PLATFORM_OWNER');

    const [dashRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/platform/dashboard') && res.request().method() === 'GET',
        { timeout: 20_000 }
      ),
      page.goto('/platform/dashboard', { waitUntil: 'domcontentloaded' }),
    ]);
    expect(dashRes.ok(), `Platform dashboard API failed (${dashRes.status()}): ${await dashRes.text()}`).toBeTruthy();
    await expect(page.locator('body')).toContainText(/Platform Overview/i);
    await expect(page.locator('body')).toContainText(/Monthly recurring revenue/i, { timeout: 15_000 });
    await expect(page.locator('body')).toContainText(/Annual recurring revenue/i);
    await expect(page.locator('body')).toContainText(/Registered gyms/i);
    await expect(page.locator('body')).toContainText(/Active gyms/i);
    await expect(page.locator('body')).toContainText(/Paying gyms/i);
    await expect(page.locator('body')).toContainText(/Revenue & growth/i);
    await expect(page.getByRole('region', { name: /Operational command center/i })).toBeVisible();

    // Verify environment filter selector (Production / Sandbox / All)
    const envSelect = page.locator('select').filter({ hasText: /Production gyms/i }).first();
    if (await envSelect.isVisible().catch(() => false)) {
      await expect(envSelect).toHaveValue(/LIVE|SANDBOX|ALL/);
    }

    // Navigate to Tenants / Gym Management via sidebar or metric
    await page.getByRole('button', { name: /Registered gyms|Gyms/i }).first().click();
    await page.waitForURL(/\/platform\/tenants/);
    await expect(page.getByRole('heading', { name: /Gym Management/i })).toBeVisible();

    // Open redesigned 6-step Onboard New Gym wizard & verify step 1 controls
    await page.getByRole('button', { name: /Onboard gym/i }).click();
    await expect(page.getByRole('heading', { name: /Onboard New Gym/i })).toBeVisible();
    await expect(page.getByPlaceholder('Gym Organization Name *')).toBeVisible();
    await page.getByPlaceholder('Gym Organization Name *').fill(qaTenantName);
    await page.getByPlaceholder('City / Location').fill('Madurai');
    await page.locator('div.fixed button').first().click();

    // Search no-results + clear search
    const gymSearch = page.getByPlaceholder(/Search gym, owner, email/i);
    await gymSearch.fill('nonexistent-xyz-999');
    await expect(page.locator('body')).toContainText(/No gyms match your search|No gyms found|No matching gyms/i, { timeout: 10_000 });
    await gymSearch.fill('');
    await expect(page.locator('body')).toContainText(/Man & Machine QA Gym/i, { timeout: 10_000 });

    // View Tenant Details (/platform/tenants/:tenantId) -> Back
    const existingRow = page.locator('tr', { hasText: 'Man & Machine QA Gym' }).first();
    await existingRow.getByRole('button', { name: /View/i }).first().click();
    await page.waitForURL(/\/platform\/tenants\/[a-f0-9]{24}/i);
    await expect(page.locator('body')).toContainText(/Connected Branches|Branches/i);
    await page.getByRole('button', { name: /^Back$/i }).first().click();
    await page.waitForURL(/\/platform\/tenants$/);

    // /platform/plans -> redesigned Plans & Subscriptions page
    await page.goto('/platform/plans', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/Plans & Subscriptions/i);
    await expect(page.locator('body')).toContainText(/Total Plans/i);
    await expect(page.locator('body')).toContainText(/Active Plans/i);
    await expect(page.getByRole('button', { name: /Add Plan/i })).toBeVisible();

    // /platform/features -> redesigned Feature Management page
    await page.goto('/platform/features', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/Feature Management/i);
    await expect(page.locator('body')).toContainText(/Total Features/i);
    await expect(page.getByRole('tab', { name: /Plan Access/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Feature Catalog/i })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Gym Overrides/i })).toBeVisible();

    // /platform/revenue -> header, KPI cards, date range switch, transactions
    await page.goto('/platform/revenue', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/Platform Revenue/i);
    await expect(page.locator('body')).toContainText(/Total Revenue/i);
    await expect(page.locator('body')).toContainText(/Net Revenue/i);
    await expect(page.locator('body')).toContainText(/Transactions/i);
    await page.getByLabel('Revenue date range').selectOption('thisYear');
    await expect(page.getByLabel('Revenue date range')).toHaveValue('thisYear');

    // /platform/devices -> inventory, search/reset, device detail, safe INFO command
    await page.goto('/platform/devices', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/Device Management/i);
    await expect(page.locator('body')).toContainText(/Total Devices/i);
    await expect(page.locator('body')).toContainText('QA-X2008-001');

    await page.getByPlaceholder(/Search device name/i).fill('NO-SUCH-DEVICE-999');
    await expect(page.locator('body')).toContainText(/No devices match your search\./i);
    await page.getByRole('button', { name: /Reset search/i }).click();
    await expect(page.locator('body')).toContainText('QA-X2008-001');

    const devRow = page.locator('tr', { hasText: 'QA-X2008-001' });
    await devRow.getByRole('button', { name: 'View' }).click();
    await expect(page.locator('body')).toContainText(/Connectivity & ADMS/i);
    await page.getByRole('button', { name: /Request Device Info/i }).click();
    await expect(page.locator('body')).toContainText(/Queued INFO command/i);
    await page.locator('div.fixed button').first().click();

    // Platform Announcements (/platform/announcements)
    await page.goto('/platform/announcements', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/Total Announcements/i);
    await page.getByRole('button', { name: /Create Announcement/i }).first().click();
    await page.getByPlaceholder(/Announcement Title \*/i).fill('QA Scheduled Maintenance Notice');
    await page.getByPlaceholder(/Full announcement message \*/i).fill('Biometric ADMS maintenance window tonight at 02:00 IST.');
    await page.getByRole('button', { name: /Save as Draft/i }).click();
    await expect(page.locator('body')).toContainText('QA Scheduled Maintenance Notice');

    const annRow = page.locator('tr', { hasText: 'QA Scheduled Maintenance Notice' });
    await annRow.getByRole('button', { name: 'Publish' }).click();
    await expect(page.locator('body')).toContainText(/Announcement published/i);

    await annRow.getByTitle('Duplicate').first().click();
    await expect(page.locator('body')).toContainText('QA Scheduled Maintenance Notice (Copy)');

    const copyRow = page.locator('tr', { hasText: 'QA Scheduled Maintenance Notice (Copy)' });
    await copyRow.getByRole('button', { name: /Delete QA Scheduled Maintenance Notice \(Copy\)/i }).click();
    await page.getByRole('button', { name: /^Delete$/i }).click();
    await expect(page.locator('body')).toContainText(/Announcement deleted/i);

    await page.getByPlaceholder(/Search announcement title or message/i).fill('NO-SUCH-ANN-999');
    await expect(page.locator('body')).toContainText(/No announcements found/i);
    await page.waitForTimeout(350);
    await page.getByRole('button', { name: /Reset filters/i }).click();
    await expect(page.locator('body')).toContainText('QA Scheduled Maintenance Notice');

    // Back to Dashboard -> Navigate to Support via sidebar
    await page.goto('/platform/dashboard', { waitUntil: 'domcontentloaded' });
    await page.locator('aside button', { hasText: /^Support$/i }).first().click();
    await page.waitForURL(/\/platform\/support/);
    await expect(page.locator('body')).toContainText(/TKT-QA001/, { timeout: 20_000 });

    // Reply to ticket & update status
    await page.getByPlaceholder(/Write reply to|Write a platform support reply/i).first().fill('ADMS push interval verified at 30s.');
    await page.getByRole('button', { name: /Reply/i }).first().click();
    await expect(page.locator('body')).toContainText(/ADMS push interval verified at 30s\./);

    await page.getByLabel('Status for TKT-QA001').selectOption('RESOLVED');
    await expect(page.getByLabel('Status for TKT-QA001')).toHaveValue('RESOLVED');

    // Platform Users -> Create & verify in directory
    await page.goto('/platform/users', { waitUntil: 'domcontentloaded' });
    const inviteToggle = page.getByLabel(/Send secure 72h activation invite/i);
    if (await inviteToggle.isChecked().catch(() => false)) {
      await inviteToggle.uncheck();
    }
    await page.getByPlaceholder('Full Name').fill('QA Support Agent');
    await page.getByPlaceholder('Email').fill('qa.support.agent@manandmachine.test');
    await page.getByPlaceholder(/Password/i).fill('QaPassword@123');
    await page.getByRole('button', { name: /Create Platform User/i }).click();
    await completeStepUpIfPrompted(page, TEST_USERS.PLATFORM_OWNER.password);
    await expect(page.locator('body')).toContainText('qa.support.agent@manandmachine.test', { timeout: 10_000 });

    const agentRow = page.locator('tr', { hasText: 'qa.support.agent@manandmachine.test' }).first();
    await expect(agentRow).toBeVisible();

    // Platform Settings (/platform/settings)
    await page.goto('/platform/settings', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/General Platform Settings/i);
    await expect(page.locator('body')).toContainText(/Config v1/i);

    await page.getByRole('button', { name: /^Light$/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: /^Dark$/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    const phoneInput = page.getByPlaceholder('+91 98765 43210');
    await phoneInput.fill('+91 98765 00001');
    await expect(page.locator('body')).toContainText(/Unsaved Changes/i);
    await page.getByRole('button', { name: /Reset Unsaved Changes/i }).click();
    await expect(page.locator('body')).not.toContainText(/Unsaved Changes/i);

    await phoneInput.fill('+91 98765 00002');
    await page.getByRole('button', { name: /Save Changes/i }).click();
    await completeStepUpIfPrompted(page, TEST_USERS.PLATFORM_OWNER.password);
    await expect(page.locator('body')).toContainText(/Platform settings updated/i);
    await expect(page.locator('body')).toContainText(/Config v2/i);

    await page.getByRole('button', { name: 'Integrations' }).click();
    await expect(page.locator('body')).toContainText(/Biometric & ADMS Infrastructure/i);
    await page.getByRole('button', { name: 'Advanced' }).click();
    await expect(page.locator('body')).toContainText(/Environment-Managed Secrets/i);

    await page.getByRole('button', { name: /Configuration History/i }).click();
    await expect(page.locator('body')).toContainText(/PLATFORM_SETTINGS_UPDATED/i);
    await page.locator('div.fixed button').first().click();

    // Unknown platform route -> 404 Not Found
    await page.goto('/platform/nonexistent-platform-404', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/404|route does not exist/i);

    // Sign Out from Platform Control Center -> Unified Login (/login)
    await page.goto('/platform/dashboard', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Sign Out/i }).click();
    await page.waitForURL((url) => url.pathname === '/login');
    await expect(page.locator('body')).toContainText(/Welcome back|Sign In to Your Account/i);
    expect(await page.evaluate(() => localStorage.getItem('mm_auth_token'))).toBeNull();

    // Verify revoked token fails server auth & refresh/protected/back navigation stay denied
    const platformMeAfterLogout = await request.get(`${API_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${platformToken}` },
    });
    expect(platformMeAfterLogout.status()).toBe(401);
    await page.goBack();
    await page.waitForURL((url) => url.pathname === '/login');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL((url) => url.pathname === '/login');
    await page.goto('/platform/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForURL((url) => url.pathname === '/login');

    expect(telemetry.pageErrors).toEqual([]);
    expect(telemetry.serverErrors).toEqual([]);
  });
});
