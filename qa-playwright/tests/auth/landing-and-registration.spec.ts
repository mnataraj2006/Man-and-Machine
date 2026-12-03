import { test, expect } from '@playwright/test';
import { attachTelemetry } from '../../fixtures/auth.fixture';

test.describe('Public Landing, Gym Registration, Payment & Entitlements', () => {
  test('New gym owner registers on Starter plan, pays in sandbox, and sees plan-gated features', async ({
    page,
  }) => {
    const telemetry = attachTelemetry(page);
    const uniq = Date.now();
    const ownerEmail = `owner.${uniq}@ironpeak.test`;

    // 1. Open Landing Page
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: /start your gym/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /sign in/i }).first()).toBeVisible();
    await expect(page.locator('#pricing')).toContainText(/starter/i);

    // 2. Choose Starter plan
    const starterCard = page.getByTestId('plan-card-STARTER');
    await starterCard.getByRole('button', { name: /choose plan/i }).click();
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
    await expect(page.locator('body')).toContainText(/Starter/i);
    await page.getByRole('button', { name: /proceed to payment/i }).click();
    await page.getByRole('button', { name: /complete payment & activate gym/i }).click();

    // 6. Step 5: Registration Success -> Continue to Your Gym
    await expect(page.locator('body')).toContainText(/registered successfully/i);
    await page.getByRole('button', { name: /continue to your gym/i }).click();
    await page.waitForURL(/\/admin\/onboarding/);

    // 7. Verify Starter entitlements: Biometric Devices nav is hidden, direct URL shows Upgrade Gate
    await expect(page.locator('aside').getByRole('button', { name: /biometric devices/i })).toHaveCount(0);
    await page.goto('/admin/biometric', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/not included in your current plan/i);
    await expect(page.getByRole('button', { name: /upgrade plan/i })).toBeVisible();

    expect(telemetry.pageErrors).toEqual([]);
  });
});
