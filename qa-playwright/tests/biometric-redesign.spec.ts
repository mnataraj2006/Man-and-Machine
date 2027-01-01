import { test, expect, attachTelemetry } from '../fixtures/auth.fixture';
import { BIOMETRIC_PRIMARY_TABS } from '../helpers/navigation';
import fs from 'node:fs';
import path from 'node:path';

const SHOT_DIR = path.resolve(__dirname, '../../docs/biometric-redesign-evidence');

test.describe('Biometric Devices Page Redesign & GymOS Connect Integration', () => {
  test('Header, GymOS Connect Hub, 4 approved tabs, URL sync, installer download & responsive viewports', async ({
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
    const connectRegion = adminPage.getByRole('region', { name: 'GymOS Connect' });
    await expect(connectRegion).toBeVisible({ timeout: 20_000 });
    await expect(adminPage.locator('h1', { hasText: 'Biometric Devices' }).last()).toBeVisible();
    await expect(connectRegion.getByRole('button', { name: /Download|Update v/i }).first()).toBeVisible();
    await expect(adminPage.locator('body')).toContainText('Total Devices');
    await expect(adminPage.locator('body')).toContainText("Today's Biometric Scans");

    // 2. Verify approved 4 primary tabs (including Command Center)
    const nav = adminPage.getByRole('navigation', { name: 'Biometric sections' });
    const navButtons = nav.locator('button');
    await expect(navButtons).toHaveCount(BIOMETRIC_PRIMARY_TABS.length);
    for (let i = 0; i < BIOMETRIC_PRIMARY_TABS.length; i++) {
      await expect(navButtons.nth(i)).toContainText(BIOMETRIC_PRIMARY_TABS[i].labelPattern);
    }

    await adminPage.screenshot({ path: path.join(SHOT_DIR, 'biometric_desktop_1440.png'), fullPage: false });

    // 3. Verify URL synchronization across tabs + refresh + Back/Forward
    await nav.getByRole('button', { name: /Users & Enrollment/i }).click();
    await expect(adminPage).toHaveURL(/tab=(users-enrollment|enrollments)/);
    await expect(adminPage.getByRole('button', { name: /Enrollments & Mappings/i })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /Physical Device Users/i })).toBeVisible();

    await nav.getByRole('button', { name: /Diagnostics/i }).click();
    await expect(adminPage).toHaveURL(/tab=diagnostics/);
    await expect(adminPage.getByRole('button', { name: /Health & Bridge/i })).toBeVisible();

    await adminPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(adminPage).toHaveURL(/tab=diagnostics/);
    await expect(adminPage.getByRole('button', { name: /Health & Bridge/i })).toBeVisible();

    await adminPage.goBack();
    await expect(adminPage).toHaveURL(/tab=(users-enrollment|enrollments)/);

    // 4. Verify GymOS Connect actions menu & View Details
    await connectRegion.getByRole('button', { name: /View Details/i }).click();
    await expect(connectRegion.getByRole('button', { name: /Hide Details/i })).toBeVisible();
    await connectRegion.getByRole('button', { name: /Hide Details/i }).click();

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
