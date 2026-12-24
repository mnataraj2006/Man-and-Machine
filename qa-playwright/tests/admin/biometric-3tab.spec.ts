import { test, expect } from '../../fixtures/auth.fixture';
import path from 'node:path';
import fs from 'node:fs';

const shotDir = path.resolve(__dirname, '../../artifacts/biometric-3tab');

test.describe('Biometric Devices 3-Tab Simplification Verification', () => {
  test('renders exactly 3 primary tabs, working sub-views, View Attendance, and legacy deep links', async ({ adminPage }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(shotDir, { recursive: true });
    await adminPage.setViewportSize({ width: 1440, height: 900 });

    const pageErrors: string[] = [];
    adminPage.on('pageerror', (e) => pageErrors.push(e.message));

    await adminPage.goto('/admin/biometric', { waitUntil: 'domcontentloaded' });
    await adminPage.waitForLoadState('networkidle');

    // Verify exactly 3 primary tabs inside nav[aria-label="Biometric sections"]
    const navButtons = adminPage.locator('nav[aria-label="Biometric sections"] button');
    await expect(navButtons).toHaveCount(3);
    await expect(navButtons.nth(0)).toContainText('Devices');
    await expect(navButtons.nth(1)).toContainText('Users & Enrollment');
    await expect(navButtons.nth(2)).toContainText('Diagnostics');
    await expect(adminPage.getByRole('button', { name: /View Attendance/i })).toBeVisible();
    await adminPage.screenshot({ path: path.join(shotDir, '01-devices-tab-dark.png') });

    // Tab 2: Users & Enrollment
    await navButtons.nth(1).click();
    await expect(adminPage.getByRole('button', { name: /Enrollments & Mappings/i })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /Physical Device Users/i })).toBeVisible();
    await adminPage.screenshot({ path: path.join(shotDir, '02-users-enrollment-tab-dark.png') });

    // Switch to Physical Device Users sub-view
    await adminPage.getByRole('button', { name: /Physical Device Users/i }).click();
    await adminPage.waitForTimeout(300);
    await expect(adminPage.getByText(/Physical Device User Inventory/i)).toBeVisible();

    // Tab 3: Diagnostics
    await navButtons.nth(2).click();
    await expect(adminPage.getByRole('button', { name: /Health & Bridge/i })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /Failed Deletions/i })).toBeVisible();
    await adminPage.screenshot({ path: path.join(shotDir, '03-diagnostics-tab-dark.png') });

    // Switch to Failed Deletions sub-view
    await adminPage.getByRole('button', { name: /Failed Deletions/i }).click();
    await adminPage.waitForTimeout(300);
    await expect(adminPage.getByText(/Failed & Incomplete Employee Biometric Deletions/i)).toBeVisible();

    // Legacy deep links backward compatibility
    await adminPage.goto('/admin/biometric?tab=device-users', { waitUntil: 'networkidle' });
    await expect(adminPage.getByText(/Physical Device User Inventory/i)).toBeVisible();

    await adminPage.goto('/admin/biometric?tab=failed-deletions', { waitUntil: 'networkidle' });
    await expect(adminPage.getByText(/Failed & Incomplete Employee Biometric Deletions/i)).toBeVisible();

    await adminPage.goto('/admin/biometric?tab=access-control', { waitUntil: 'networkidle' });
    await expect(adminPage.locator('nav[aria-label="Biometric sections"] button').nth(2)).toHaveAttribute('aria-current', 'page');

    // View Attendance button navigates to /admin/attendance
    await adminPage.goto('/admin/biometric', { waitUntil: 'networkidle' });
    await adminPage.getByRole('button', { name: /View Attendance/i }).click();
    await adminPage.waitForURL(/\/admin\/attendance/);

    expect(pageErrors, `Unexpected page errors: ${pageErrors.join(', ')}`).toEqual([]);
  });
});
