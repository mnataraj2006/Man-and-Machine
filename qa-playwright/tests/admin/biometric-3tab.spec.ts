import { test, expect } from '../../fixtures/auth.fixture';
import { BIOMETRIC_PRIMARY_TABS } from '../../helpers/navigation';
import path from 'node:path';
import fs from 'node:fs';

const shotDir = path.resolve(__dirname, '../../artifacts/biometric-3tab');

test.describe('Biometric Devices Primary Navigation Verification', () => {
  test('renders 4 approved primary tabs (including Command Center), working sub-views, View Attendance, and legacy deep links', async ({ adminPage }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(shotDir, { recursive: true });
    await adminPage.setViewportSize({ width: 1440, height: 900 });

    const pageErrors: string[] = [];
    adminPage.on('pageerror', (e) => pageErrors.push(e.message));

    await adminPage.goto('/admin/biometric', { waitUntil: 'domcontentloaded' });
    await adminPage.waitForLoadState('networkidle');

    // Verify approved primary tabs inside nav[aria-label="Biometric sections"]
    const navButtons = adminPage.locator('nav[aria-label="Biometric sections"] button');
    await expect(navButtons).toHaveCount(BIOMETRIC_PRIMARY_TABS.length);
    for (let i = 0; i < BIOMETRIC_PRIMARY_TABS.length; i++) {
      await expect(navButtons.nth(i)).toContainText(BIOMETRIC_PRIMARY_TABS[i].labelPattern);
    }
    await expect(adminPage.getByRole('button', { name: /View Attendance/i })).toBeVisible();
    await adminPage.screenshot({ path: path.join(shotDir, '01-devices-tab-dark.png') });

    // Tab 2: Command Center
    await navButtons.nth(1).click();
    await expect(navButtons.nth(1)).toHaveAttribute('aria-current', 'page');

    // Tab 3: Users & Enrollment
    await navButtons.nth(2).click();
    await expect(adminPage.getByRole('button', { name: /Enrollments & Mappings/i })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /Physical Device Users/i })).toBeVisible();
    await adminPage.screenshot({ path: path.join(shotDir, '02-users-enrollment-tab-dark.png') });

    // Switch to Physical Device Users sub-view
    await adminPage.getByRole('button', { name: /Physical Device Users/i }).click();
    await adminPage.waitForTimeout(300);
    await expect(adminPage.getByText(/Physical Device User Inventory/i)).toBeVisible();

    // Tab 4: Diagnostics
    await navButtons.nth(3).click();
    await expect(adminPage.getByRole('button', { name: /Health & Bridge/i })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /Failed Deletions/i })).toBeVisible();
    await adminPage.screenshot({ path: path.join(shotDir, '03-diagnostics-tab-dark.png') });

    // Switch to Failed Deletions sub-view
    await adminPage.getByRole('button', { name: /Failed Deletions/i }).click();
    await adminPage.waitForTimeout(300);
    await expect(adminPage.getByRole('heading', { name: /Failed & Incomplete( Employee)? Biometric Deletions/i })).toBeVisible();

    // Legacy deep links backward compatibility
    await adminPage.goto('/admin/biometric?tab=device-users', { waitUntil: 'networkidle' });
    await expect(adminPage.getByText(/Physical Device User Inventory/i)).toBeVisible();

    await adminPage.goto('/admin/biometric?tab=failed-deletions', { waitUntil: 'networkidle' });
    await expect(adminPage.getByRole('heading', { name: /Failed & Incomplete( Employee)? Biometric Deletions/i })).toBeVisible();

    await adminPage.goto('/admin/biometric?tab=access-control', { waitUntil: 'networkidle' });
    await expect(adminPage.locator('nav[aria-label="Biometric sections"] button').nth(3)).toHaveAttribute('aria-current', 'page');

    // View Attendance button navigates to /admin/attendance
    await adminPage.goto('/admin/biometric', { waitUntil: 'networkidle' });
    await adminPage.getByRole('button', { name: /View Attendance/i }).click();
    await adminPage.waitForURL(/\/admin\/attendance/);

    // Verify horizontal overflow check in Dark Mode
    const darkOverflow = await adminPage.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(darkOverflow, 'Dark mode horizontal overflow').toBe(false);

    // Check Mobile 390x844 (Dark)
    await adminPage.setViewportSize({ width: 390, height: 844 });
    await adminPage.goto('/admin/biometric', { waitUntil: 'networkidle' });
    const mobileOverflow = await adminPage.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(mobileOverflow, 'Mobile horizontal overflow').toBe(false);
    await adminPage.screenshot({ path: path.join(shotDir, '04-devices-mobile-dark.png') });

    // Switch natively to Light Mode via Settings -> Appearance
    await adminPage.setViewportSize({ width: 1440, height: 900 });
    await adminPage.goto('/admin/settings?section=appearance', { waitUntil: 'networkidle' });
    const lightBtn = adminPage.getByRole('radio', { name: /Clean daylight surfaces/i }).first();
    await expect(lightBtn).toBeVisible({ timeout: 10_000 });
    const putLight = adminPage.waitForResponse((r) => r.url().includes('/api/settings') && r.request().method() === 'PUT');
    await lightBtn.click();
    await putLight;
    await adminPage.goto('/admin/biometric', { waitUntil: 'networkidle' });
    await expect(adminPage.locator('html')).toHaveAttribute('data-theme', 'light');
    await adminPage.screenshot({ path: path.join(shotDir, '05-devices-tab-light.png') });

    // Restore Dark Mode cleanly
    await adminPage.goto('/admin/settings?section=appearance', { waitUntil: 'networkidle' });
    const darkBtn = adminPage.getByRole('radio', { name: /Low-light charcoal surfaces/i }).first();
    const putDark = adminPage.waitForResponse((r) => r.url().includes('/api/settings') && r.request().method() === 'PUT');
    await darkBtn.click();
    await putDark;

    expect(pageErrors, `Unexpected page errors: ${pageErrors.join(', ')}`).toEqual([]);
  });
});
