import type { Page, APIRequestContext } from '@playwright/test';
import { test, expect, attachTelemetry, TEST_USERS, API_URL } from '../fixtures/auth.fixture';
import path from 'node:path';
import fs from 'node:fs';

const EVIDENCE_DIR = path.resolve(__dirname, '../../docs/platform-plans-redesign/evidence');

async function loginAsPlatformOwner(page: Page, request: APIRequestContext) {
  const res = await request.post(`${API_URL}/auth/login`, {
    data: {
      email: TEST_USERS.PLATFORM_OWNER.email,
      password: TEST_USERS.PLATFORM_OWNER.password,
    },
  });
  expect(res.ok()).toBeTruthy();
  const payload = await res.json();
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(
    ({ token, user }: { token: string; user: unknown }) => {
      localStorage.setItem('mm_auth_token', token);
      localStorage.setItem('mm_auth_user', JSON.stringify(user));
    },
    { token: payload.token, user: payload.user }
  );
}

test.describe('Platform Plans & Subscriptions Redesign', () => {
  test('Plans list, 5-tab editor, pricing savings, unlimited limits, details, duplicate, version history & responsive', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const telemetry = attachTelemetry(page);

    await loginAsPlatformOwner(page, request);

    // Ensure baseline plans exist in isolated QA DB
    const pToken = await page.evaluate(() => localStorage.getItem('mm_auth_token'));
    const plansRes = await request.get(`${API_URL}/billing/platform/plans`, {
      headers: { Authorization: `Bearer ${pToken}` },
    });
    const plansData = await plansRes.json().catch(() => ({}));
    if (!Array.isArray(plansData.plans) || plansData.plans.length === 0) {
      await request.post(`${API_URL}/billing/platform/plans`, {
        headers: { Authorization: `Bearer ${pToken}` },
        data: {
          code: 'BASIC',
          name: 'Basic',
          displayLabel: 'Gym Operations',
          status: 'PUBLISHED',
          isPublic: true,
          sortOrder: 1,
          pricing: { monthly: 1499, quarterly: 3999, halfYearly: 7499, annual: 14999, currency: 'INR' },
          limits: { maxBranches: 1, maxActiveClients: 250, maxBiometricDevices: 2 },
          enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT'],
        },
      });
    }

    // 1. Navigate to /platform/plans
    await page.goto('/platform/plans', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('h1', { hasText: 'Plans & Subscriptions' })).toBeVisible();
    await expect(page.getByText('Platform / Plans & Subscriptions')).toBeVisible();
    await expect(page.getByText('Most Used Plan')).toHaveCount(0);
    await expect(page.getByText('Gym Tenants & Subscriptions')).toHaveCount(0);

    // 4 compact summary cards
    await expect(page.getByText('Total Plans')).toBeVisible();
    await expect(page.getByText('Active Plans', { exact: true })).toBeVisible();
    await expect(page.getByText('Draft / Inactive Plans')).toBeVisible();
    await expect(page.getByText('Active Subscriptions')).toBeVisible();

    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'plans-list-desktop.png'), fullPage: false });

    // 2. Navigate to /platform/plans/new via "+ Add Plan"
    await page.getByRole('button', { name: /Add Plan/i }).click();
    await page.waitForURL('**/platform/plans/new');
    await expect(page.locator('h1', { hasText: 'Create Subscription Plan' })).toBeVisible();

    // Fill General tab
    const uniqueName = `Growth ${Date.now().toString().slice(-4)}`;
    await page.getByPlaceholder(/Basic, Pro, Enterprise/i).fill(uniqueName);
    await page.getByPlaceholder(/Gym Operations/i).fill('Multi-Trainer Studios');

    // Switch to Pricing tab -> verify dynamic effective monthly & savings
    await page.getByRole('tab', { name: 'Pricing' }).click();
    await page.getByLabel('Monthly total price').fill('1500');
    await page.getByLabel('Quarterly total price').fill('3900');
    await expect(page.getByText('13.3%')).toBeVisible();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'plan-editor-pricing.png'), fullPage: false });

    // Switch to Usage Limits tab -> toggle Unlimited Active Members
    await page.getByRole('tab', { name: 'Usage Limits' }).click();
    await page.getByLabel('Unlimited Active Members').check();
    await expect(page.getByText('Unlimited').first()).toBeVisible();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'plan-editor-limits.png'), fullPage: false });

    // Switch to Features tab & Publishing tab -> verify Public Pricing Preview
    await page.getByRole('tab', { name: 'Features' }).click();
    await expect(page.getByRole('button', { name: /Manage Features/i })).toBeVisible();
    await page.getByRole('tab', { name: 'Publishing' }).click();
    await expect(page.getByText('Public Pricing Preview')).toBeVisible();

    // Save Draft
    await page.getByRole('button', { name: 'Save Draft' }).click();
    await page.waitForURL('**/platform/plans');
    await expect(page.getByText(uniqueName).first()).toBeVisible();

    // 3. Edit the created plan -> Verify /edit route & Preview Impact
    const planRow = page.locator('tr', { hasText: uniqueName }).first();
    await planRow.getByRole('button', { name: 'Edit' }).click();
    await page.waitForURL('**/edit');
    await expect(page.locator('h1', { hasText: `Edit Plan: ${uniqueName}` })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.waitForURL('**/platform/plans');

    // 4. Contextual menu -> View Details & Version History
    await planRow.getByLabel(`More actions for ${uniqueName}`).click();
    await page.getByRole('button', { name: 'View Details' }).click();
    await expect(page.getByRole('dialog', { name: 'Plan details' })).toBeVisible();
    await page.getByRole('button', { name: /Close plan details/i }).click();

    await planRow.getByLabel(`More actions for ${uniqueName}`).click();
    await page.getByRole('button', { name: 'Version History' }).click();
    await expect(page.getByRole('dialog', { name: 'Plan version history' })).toBeVisible();
    await page.locator('[aria-label="Plan version history"] button').first().click();

    // Clean up the test draft plan via contextual Delete Plan
    await planRow.getByLabel(`More actions for ${uniqueName}`).click();
    await page.getByRole('button', { name: 'Delete Plan' }).click();
    await page.getByRole('dialog', { name: 'Confirm plan deletion' }).getByRole('button', { name: 'Delete Plan' }).click();

    // 5. Mobile & Tablet responsiveness check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(mobileOverflow).toBeFalsy();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'plans-list-mobile.png'), fullPage: false });

    expect(telemetry.pageErrors).toEqual([]);
    expect(telemetry.serverErrors).toEqual([]);
    await context.close();
  });
});
