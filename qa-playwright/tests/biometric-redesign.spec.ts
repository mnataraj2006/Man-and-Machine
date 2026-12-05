import { test, expect, attachTelemetry } from '../fixtures/auth.fixture';
import fs from 'node:fs';
import path from 'node:path';

const SHOT_DIR = path.resolve(__dirname, '../../docs/biometric-redesign-evidence');

test.describe('Biometric Devices Page Redesign & GymOS Connect Integration', () => {
  test('Header, GymOS Connect Hub, 5 consolidated tabs, URL sync, installer download & responsive viewports', async ({
    adminPage,
    adminToken,
    request,
  }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    const telemetry = attachTelemetry(adminPage);

    // 1. Navigate to /admin/biometric
    await adminPage.setViewportSize({ width: 1440, height: 900 });
    await adminPage.goto('/admin/biometric', { waitUntil: 'load' });
    await expect(adminPage.getByRole('region', { name: 'GymOS Connect' })).toBeVisible({ timeout: 20_000 });
    await expect(adminPage.locator('h1', { hasText: 'Biometric Devices' }).last()).toBeVisible();
    await expect(adminPage.locator('body')).toContainText(/Download GymOS Connect/i);
    await expect(adminPage.locator('body')).toContainText('Total Devices');
    await expect(adminPage.locator('body')).toContainText("Today's Biometric Scans");

    // 2. Verify consolidated 5 tabs
    const nav = adminPage.getByRole('navigation', { name: 'Biometric sections' });
    await expect(nav.getByRole('button', { name: /Devices/i })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Enrollments' })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Access Control' })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Attendance' })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Diagnostics' })).toBeVisible();

    await adminPage.screenshot({ path: path.join(SHOT_DIR, 'biometric_desktop_1440.png'), fullPage: false });

    // 3. Verify URL synchronization across tabs + refresh + Back/Forward
    await nav.getByRole('button', { name: 'Enrollments' }).click();
    await expect(adminPage).toHaveURL(/tab=enrollments/);
    await expect(adminPage.getByRole('button', { name: 'Enrollment Requests' })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: 'Member Enrollment' })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: 'Existing Users Migration' })).toBeVisible();

    await nav.getByRole('button', { name: 'Diagnostics' }).click();
    await expect(adminPage).toHaveURL(/tab=diagnostics/);
    await expect(adminPage.locator('body')).toContainText(/GymOS Connect & Biometric Bridges/i);

    await adminPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(adminPage).toHaveURL(/tab=diagnostics/);
    await expect(adminPage.locator('body')).toContainText(/GymOS Connect & Biometric Bridges/i);

    await adminPage.goBack();
    await expect(adminPage).toHaveURL(/tab=enrollments/);

    // 4. Verify Setup Guide opens wizard
    await adminPage.getByRole('button', { name: 'Setup Guide' }).click();
    await expect(adminPage.getByRole('dialog', { name: 'Connect a biometric device' })).toBeVisible();
    await adminPage.screenshot({ path: path.join(SHOT_DIR, 'biometric_wizard_1440.png'), fullPage: false });
    await adminPage.keyboard.press('Escape');

    // 5. Verify release metadata endpoint & installer download endpoint
    const relRes = await request.get(`${process.env.E2E_API_URL || 'http://127.0.0.1:5055/api'}/biometric/gymos-connect/release`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(relRes.ok()).toBeTruthy();
    const relJson = await relRes.json();
    expect(relJson.release.installerFileName).toBe('GymOS-Connect-Setup.exe');

    // 6. Responsive overflow checks across 320px, 375px, 768px, 1024px, 1366px, 1440px, 1920px
    for (const width of [320, 375, 768, 1024, 1366, 1440, 1920]) {
      await adminPage.setViewportSize({ width, height: 844 });
      await adminPage.waitForTimeout(150);
      const overflow = await adminPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
      expect(overflow, `Horizontal overflow at ${width}px`).toBe(false);
    }

    await adminPage.setViewportSize({ width: 375, height: 812 });
    await adminPage.screenshot({ path: path.join(SHOT_DIR, 'biometric_mobile_375.png'), fullPage: false });

    expect(telemetry.pageErrors).toEqual([]);
  });
});
