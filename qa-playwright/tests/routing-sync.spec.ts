import { test, expect, attachTelemetry } from '../fixtures/auth.fixture';

const ADMIN_ROUTE_MATRIX = [
  { path: '/admin/dashboard', heading: 'Dashboard', sidebarLabel: 'Dashboard', contentText: /Business Overview/i },
  { path: '/admin/branches', heading: 'Branches', sidebarLabel: 'Branches', contentText: /BRANCH/i },
  { path: '/admin/clients', heading: 'Members', sidebarLabel: 'Members', contentText: /Member|Client/i },
  { path: '/admin/membership-plans', heading: 'Membership Plans', sidebarLabel: 'Membership Plans', contentText: /Plan/i },
  { path: '/admin/memberships', heading: 'Memberships', sidebarLabel: 'Memberships', contentText: /MEMBERSHIP/i },
  { path: '/admin/payments', heading: 'Payments', sidebarLabel: 'Payments', contentText: /Payment/i },
  { path: '/admin/trainers', heading: 'Trainers', sidebarLabel: 'Trainers', contentText: /Trainer/i },
  { path: '/admin/settings?section=gym-profile', heading: 'Settings', sidebarLabel: 'Settings', contentText: /Configuration|Branding|Identity|Gym/i },
  { path: '/admin/settings', heading: 'Settings', sidebarLabel: 'Settings', contentText: /Setting/i },
];

test.describe('Complete Platform Routing & Navigation Synchronization', () => {
  test('Sidebar navigation, rapid switching, refresh, Back/Forward stay 100% synchronized across Admin routes', async ({ adminPage }) => {
    test.setTimeout(120_000);
    const telemetry = attachTelemetry(adminPage);

    // 1. Navigate to Branches via sidebar click
    await adminPage.goto('/admin/dashboard', { waitUntil: 'domcontentloaded' });
    await adminPage.locator('aside button', { hasText: 'Branches' }).first().click();
    await adminPage.waitForURL('**/admin/branches');
    await expect(adminPage.locator('header h1')).toHaveText('Branches');
    await expect(adminPage.locator('aside button[aria-current="page"]', { hasText: 'Branches' }).first()).toBeVisible();
    await expect(adminPage).toHaveTitle(/Branches \|/);

    // 2. Navigate to Membership Plans via sidebar click (and Biometric Devices if entitled)
    await adminPage.locator('aside button', { hasText: 'Membership Plans' }).first().click();
    await adminPage.waitForURL('**/admin/membership-plans');
    await expect(adminPage.locator('header h1')).toHaveText('Membership Plans');
    await expect(adminPage.locator('aside button[aria-current="page"]', { hasText: 'Membership Plans' }).first()).toBeVisible();
    await expect(adminPage).toHaveTitle(/Membership Plans \|/);

    // 3. Rapidly switch back and forth multiple times
    for (let i = 0; i < 3; i += 1) {
      await adminPage.locator('aside button', { hasText: 'Branches' }).first().click();
      await adminPage.waitForURL('**/admin/branches');
      await expect(adminPage.locator('header h1')).toHaveText('Branches');

      await adminPage.locator('aside button', { hasText: 'Membership Plans' }).first().click();
      await adminPage.waitForURL('**/admin/membership-plans');
      await expect(adminPage.locator('header h1')).toHaveText('Membership Plans');
    }

    // 4. Direct navigation to /admin/biometric -> must always show Biometric Devices in breadcrumb & title (never Branches!)
    await adminPage.goto('/admin/biometric', { waitUntil: 'domcontentloaded' });
    await expect(adminPage).toHaveURL(/\/admin\/biometric$/);
    await expect(adminPage.locator('header h1')).toHaveText('Biometric Devices');
    await expect(adminPage).toHaveTitle(/Biometric Devices \|/);

    // 5. Browser Back -> must return to /admin/membership-plans AND render Membership Plans
    await adminPage.goBack();
    await adminPage.waitForURL('**/admin/membership-plans');
    await expect(adminPage.locator('header h1')).toHaveText('Membership Plans');
    await expect(adminPage.locator('aside button[aria-current="page"]', { hasText: 'Membership Plans' }).first()).toBeVisible();

    // 6. Browser Back again -> must return to /admin/branches AND render Branches
    await adminPage.goBack();
    await adminPage.waitForURL('**/admin/branches');
    await expect(adminPage.locator('header h1')).toHaveText('Branches');
    await expect(adminPage.locator('aside button[aria-current="page"]', { hasText: 'Branches' }).first()).toBeVisible();
    await expect(adminPage).toHaveTitle(/Branches \|/);

    // 7. Browser Forward -> /admin/membership-plans
    await adminPage.goForward();
    await adminPage.waitForURL('**/admin/membership-plans');
    await expect(adminPage.locator('header h1')).toHaveText('Membership Plans');

    // 8. Browser Reload on /admin/branches -> preserves Branches
    await adminPage.goto('/admin/branches', { waitUntil: 'domcontentloaded' });
    await adminPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(adminPage).toHaveURL(/\/admin\/branches$/);
    await expect(adminPage.locator('header h1')).toHaveText('Branches');
    await expect(adminPage).toHaveTitle(/Branches \|/);

    expect(telemetry.consoleErrors).toEqual([]);
  });

  test('Direct URL access synchronizes URL, rendered page, sidebar, breadcrumb, and document title across Admin routes', async ({ adminPage }) => {
    test.setTimeout(120_000);
    const telemetry = attachTelemetry(adminPage);

    for (const item of ADMIN_ROUTE_MATRIX) {
      await adminPage.goto(item.path, { waitUntil: 'domcontentloaded' });
      await expect(adminPage).toHaveURL(new RegExp(`${item.path.replace(/[/?]/g, (m) => `\\${m}`)}$`));
      await expect(adminPage.locator('header h1')).toHaveText(item.heading);
      const sidebarMatches = await adminPage.locator('aside button', { hasText: item.sidebarLabel }).count();
      if (sidebarMatches > 0) {
        await expect(adminPage.locator('aside button[aria-current="page"]', { hasText: item.sidebarLabel }).first()).toBeVisible();
      }
      await expect(adminPage).toHaveTitle(new RegExp(item.heading));
      await expect(adminPage.locator('main')).toContainText(item.contentText);
    }

    expect(telemetry.consoleErrors).toEqual([]);
  });
});
