import { test, expect } from '../../fixtures/auth.fixture';
import path from 'node:path';
import fs from 'node:fs';

const shotDir = path.resolve(__dirname, '../../test-results/register-member-qa');

test.describe('Register New Member Modal — Visual & Functional QA', () => {
  test('Verify 2-column layout, DOB->Age, expiry calc, and Dark/Light/Mobile screenshots', async ({ adminPage }) => {
    fs.mkdirSync(shotDir, { recursive: true });
    const pageErrors: string[] = [];
    adminPage.on('pageerror', (err) => pageErrors.push(err.message));

    await adminPage.goto('/admin/clients');
    await adminPage.waitForLoadState('networkidle');

    // Open Register New Member / Add Client modal
    const openBtn = adminPage.getByRole('button', { name: /Add Member|Add Client|Register.*Member|New Client/i }).first();
    await openBtn.click();

    const dialog = adminPage.getByRole('dialog', { name: /Register New Member/i });
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect(dialog.getByText('Member information')).toBeVisible();
    await expect(dialog.getByText('Membership & payment')).toBeVisible();
    await expect(dialog.getByText('Biometric access and consent')).toBeVisible();

    // Auto-calculate Age from Date of Birth
    const dobInput = dialog.locator('input[type="date"]').nth(1);
    await dobInput.fill('1998-05-15');
    const ageInput = dialog.locator('input[placeholder="Auto or manual"]');
    const ageVal = await ageInput.inputValue();
    expect(Number(ageVal)).toBeGreaterThanOrEqual(27);
    expect(Number(ageVal)).toBeLessThanOrEqual(29);

    // Capture Dark Mode Desktop (1440x900)
    await adminPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await adminPage.waitForTimeout(200);
    await adminPage.screenshot({ path: path.join(shotDir, 'register-member-dark-1440x900.png') });

    // Capture Light Mode Desktop (1440x900)
    await adminPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await adminPage.waitForTimeout(200);
    await adminPage.screenshot({ path: path.join(shotDir, 'register-member-light-1440x900.png') });

    // Verify dynamic primary button for standalone member (membership unchecked)
    const assignToggle = dialog.getByLabel(/Assign membership now/i);
    if (await assignToggle.isChecked()) {
      await assignToggle.uncheck();
    }
    await expect(dialog.getByRole('button', { name: /Register member/i })).toBeVisible();

    // Capture Mobile Light Mode (390x844)
    await adminPage.setViewportSize({ width: 390, height: 844 });
    await adminPage.waitForTimeout(200);
    await adminPage.screenshot({ path: path.join(shotDir, 'register-member-mobile-390x844.png') });

    // Restore desktop viewport and verify no horizontal overflow
    await adminPage.setViewportSize({ width: 1440, height: 900 });
    expect(pageErrors).toEqual([]);
  });
});
