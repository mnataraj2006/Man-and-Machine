import { test, expect } from '@playwright/test';
import { attachTelemetry } from '../../fixtures/auth.fixture';

test.describe('Public Landing, Gym Registration, Payment & Entitlements', () => {
  test('New gym owner registers on Basic plan, pays in sandbox, and sees plan-gated features', async ({
    page,
  }) => {
    const telemetry = attachTelemetry(page);
    const uniq = Date.now();
    const ownerEmail = `owner.${uniq}@ironpeak.test`;

    // 1. Open Landing Page
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: /get started|register your gym|start your gym/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /sign in/i }).first()).toBeVisible();
    await expect(page.locator('#pricing')).toContainText(/basic/i);

    // 2. Choose Basic plan (navigates to /register-gym?plan=basic which advances directly to Step 2)
    const basicCard = page.locator('#pricing article', { hasText: /Basic/i }).first();
    await basicCard.getByRole('button', { name: /get started|choose/i }).click();
    await page.waitForURL(/\/register/);
    const continueToGymBtn = page.getByRole('button', { name: /continue to gym details/i });
    if (await continueToGymBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
      await continueToGymBtn.click();
    }

    // Step 2: Gym & Location
    await expect(page.getByLabel('Gym / business name *')).toBeVisible();
    await page.getByLabel('Gym / business name *').fill(`Iron Peak ${uniq}`);
    await page.getByLabel('Business email *').fill(`gym.${uniq}@ironpeak.test`);
    await page.getByLabel('Business phone *').fill('9876543210');
    await page.getByLabel('State / region *').selectOption('Tamil Nadu');
    await page.getByLabel('City / town *').fill('Chennai');
    await page.getByLabel('Street address *').fill('45 Mount Road');
    await page.getByRole('button', { name: /continue to owner account/i }).click();

    // 4. Step 3: Owner & Branch
    await page.getByPlaceholder('e.g. Rajesh Kumar').fill('Karthik Raja');
    await page.getByPlaceholder('owner@yourgym.com').fill(ownerEmail);
    await page.getByLabel('Owner mobile number *').fill('9876543211');
    await page.getByPlaceholder('At least 8 characters').fill('Password123');
    await page.getByPlaceholder('Re-enter password').fill('Password123');
    await page.getByRole('button', { name: /review subscription/i }).click();

    // 5. Step 4: Review & Sandbox Payment
    await expect(page.locator('body')).toContainText(/Basic/i);
    await page.locator('input[type="checkbox"]').first().check();
    await page.getByRole('button', { name: /pay .* securely|activate gym workspace/i }).click();
    const sandboxCompleteBtn = page.getByRole('button', { name: /simulate payment & activate gym|complete payment & activate gym/i });
    await sandboxCompleteBtn.waitFor({ state: 'visible', timeout: 15000 });
    const sandboxCodeInput = page.locator('#sandbox-access-code');
    if (await sandboxCodeInput.isVisible({ timeout: 1000 }).catch(() => false)) {
      await sandboxCodeInput.fill('QaSandboxCode2026');
    }
    await sandboxCompleteBtn.click();

    // 6. Step 5: Registration Success -> Complete gym setup
    await expect(page.locator('body')).toContainText(/your gym workspace is ready|registered successfully/i);
    await page.getByRole('button', { name: 'Complete gym setup' }).click();
    await page.waitForURL(/\/admin\/(onboarding|dashboard)/);

    // 7. Basic includes biometric access controls; verify the entitled route remains available.
    await expect(page.locator('aside').getByRole('button', { name: /biometric devices/i })).toHaveCount(1);
    await page.goto('/admin/biometric', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/biometric devices/i);

    expect(telemetry.pageErrors).toEqual([]);
  });

  test('Member discovers a listed gym, explicitly selects a branch, and completes registration', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    const suffix = Date.now();
    await page.goto('/register-member', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Find Your Gym' })).toBeVisible();
    const gym = page.getByRole('button', { name: /Man & Machine QA Gym/i });
    await expect(gym).toBeVisible();
    await gym.click();
    const branch = page.getByLabel('Select Gym Branch *');
    await expect(branch).toBeVisible();
    await expect(branch).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
    await branch.selectOption(await branch.locator('option').nth(1).getAttribute('value') || '');
    await page.getByRole('button', { name: 'Continue' }).click();

    await page.getByLabel('Full Name *').fill(`QA Browser Member ${suffix}`);
    await page.getByLabel('Email Address *').fill(`qa.browser.member.${suffix}@example.test`);
    await page.getByLabel('Mobile Number *').fill('9876500991');
    await page.getByLabel('Password *', { exact: true }).fill('BrowserPass123');
    await page.getByLabel('Confirm Password *').fill('BrowserPass123');
    await page.locator('input[type="checkbox"]').check();
    await page.getByRole('button', { name: 'Complete Member Registration' }).click();
    await expect(page.getByRole('heading', { name: /Welcome to Man & Machine QA Gym|Registration Pending Approval/i })).toBeVisible();
    expect(telemetry.pageErrors).toEqual([]);
  });
});
