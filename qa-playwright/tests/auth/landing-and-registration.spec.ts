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
    await expect(page.getByRole('button', { name: /start your gym/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /sign in/i }).first()).toBeVisible();
    await expect(page.locator('#pricing')).toContainText(/basic/i);

    // 2. Choose Basic plan
    const basicCard = page.getByTestId('plan-card-BASIC');
    await basicCard.getByRole('button', { name: /choose plan/i }).click();
    await page.waitForURL(/\/register/);

    // Step 2: Gym & Location (pre-selected plan from landing page advances directly to Step 2)
    await expect(page.getByPlaceholder('e.g. Iron Peak Fitness', { exact: true })).toBeVisible();
    await page.getByPlaceholder('e.g. Iron Peak Fitness', { exact: true }).fill(`Iron Peak ${uniq}`);
    await page.getByPlaceholder('contact@yourgym.com').fill(`gym.${uniq}@ironpeak.test`);
    await page.getByPlaceholder('+91 98765 43210').first().fill('9876543210');
    await page.getByPlaceholder('Tamil Nadu').fill('Tamil Nadu');
    await page.getByPlaceholder('Chennai').fill('Chennai');
    await page.getByPlaceholder('123 Anna Salai, Teynampet').fill('45 Mount Road');
    await page.getByRole('button', { name: /owner & branch/i }).click();

    // 4. Step 3: Owner & Branch
    await page.getByPlaceholder('Karthik Raja').fill('Karthik Raja');
    await page.getByPlaceholder('owner@yourgym.com').fill(ownerEmail);
    await page.getByPlaceholder('Min 8 chars, letter + number').fill('Password123');
    await page.getByPlaceholder('Re-enter password').fill('Password123');
    await page.getByRole('button', { name: /review & pay/i }).click();

    // 5. Step 4: Review & Sandbox Payment
    await expect(page.locator('body')).toContainText(/Basic/i);
    await page.getByRole('button', { name: /proceed to payment/i }).click();
    await page.getByRole('button', { name: /complete payment & activate gym/i }).click();

    // 6. Step 5: Registration Success -> Continue to Your Gym
    await expect(page.locator('body')).toContainText(/registered successfully/i);
    await page.getByRole('button', { name: /continue to your gym/i }).click();
    await page.waitForURL(/\/admin\/onboarding/);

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
