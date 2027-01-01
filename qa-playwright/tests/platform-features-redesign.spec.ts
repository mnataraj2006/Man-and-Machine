import type { Page, APIRequestContext } from '@playwright/test';
import { test, expect, attachTelemetry, TEST_USERS, API_URL } from '../fixtures/auth.fixture';
import { completeStepUpIfPrompted } from '../helpers/step-up';
import path from 'node:path';
import fs from 'node:fs';

const EVIDENCE_DIR = path.resolve(__dirname, '../../docs/platform-feature-management-redesign/evidence');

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

test.describe('Platform Feature Management Redesign', () => {
  test('Plan Access default tab, Feature Catalog, Gym Overrides, Routing & Mobile Responsiveness', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const telemetry = attachTelemetry(page);

    await loginAsPlatformOwner(page, request);

    // Ensure at least 2 SaaS plans exist in the isolated QA database for the Plan Access matrix
    const pToken = await page.evaluate(() => localStorage.getItem('mm_auth_token'));
    const existingPlansRes = await request.get(`${API_URL}/billing/platform/plans`, {
      headers: { Authorization: `Bearer ${pToken}` },
    });
    const existingPlansData = await existingPlansRes.json().catch(() => ({}));
    let basicPlanId = existingPlansData.plans?.[0]?._id;
    if (!Array.isArray(existingPlansData.plans) || existingPlansData.plans.length === 0) {
      const bRes = await request.post(`${API_URL}/billing/platform/plans`, {
        headers: { Authorization: `Bearer ${pToken}` },
        data: {
          code: 'QA_BASIC',
          name: 'Basic',
          status: 'PUBLISHED',
          isPublic: true,
          sortOrder: 1,
          pricing: { monthly: 1499, quarterly: 3999, halfYearly: 7499, annual: 14990, currency: 'INR' },
          enabledFeatures: ['GYM_ADMINISTRATION', 'CLIENT_MANAGEMENT', 'MEMBERSHIP_MANAGEMENT'],
        },
      });
      const bData = await bRes.json().catch(() => ({}));
      basicPlanId = bData.plan?._id;
      await request.post(`${API_URL}/billing/platform/plans`, {
        headers: { Authorization: `Bearer ${pToken}` },
        data: {
          code: 'QA_PRO',
          name: 'Pro',
          status: 'PUBLISHED',
          isPublic: true,
          sortOrder: 2,
          pricing: { monthly: 2999, quarterly: 7999, halfYearly: 14999, annual: 29990, currency: 'INR' },
          enabledFeatures: [
            'GYM_ADMINISTRATION',
            'CLIENT_MANAGEMENT',
            'MEMBERSHIP_MANAGEMENT',
            'ATTENDANCE_TRACKING',
            'BIOMETRIC_INTEGRATION',
            'FINANCIAL_ANALYTICS',
          ],
        },
      });
    }

    // Ensure the first QA gym has an active subscription for Gym Overrides E2E verification
    if (basicPlanId) {
      const gymsRes = await request.get(`${API_URL}/platform/features/gyms?limit=1`, {
        headers: { Authorization: `Bearer ${pToken}` },
      });
      const gymsData = await gymsRes.json().catch(() => ({}));
      const firstGym = gymsData.gyms?.[0];
      if (firstGym && firstGym.subscriptionStatus === 'NO_SUBSCRIPTION') {
        await request.post(`${API_URL}/billing/platform/tenants/${firstGym.tenantId}/assign-plan`, {
          headers: { Authorization: `Bearer ${pToken}` },
          data: { planId: basicPlanId, status: 'ACTIVE', billingInterval: 'MONTHLY', reason: 'QA E2E setup' },
        });
      }
    }

    // 1. Direct URL navigation to /platform/features
    await page.goto('/platform/features', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('h1', { hasText: 'Feature Management' })).toBeVisible();
    await expect(page.getByText(/Platform Owner|Platform Admin/i).first()).toBeVisible();
    await expect(page.getByText('PLATFORM_OWNER')).toHaveCount(0);

    // Compact summary cards visible
    await expect(page.getByText('Total Features')).toBeVisible();
    await expect(page.getByText('Active Features')).toBeVisible();
    await expect(page.getByText('Subscription Plans').first()).toBeVisible();
    await expect(page.getByText('Gyms with Overrides')).toBeVisible();

    // Plan Access is default active tab
    const planAccessTab = page.getByRole('tab', { name: /Plan Access/i });
    await expect(planAccessTab).toHaveAttribute('aria-selected', 'true');

    // Screenshot: Plan Access Matrix (Desktop)
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'plan-access-desktop.png'), fullPage: false });

    // 2. Plan Access Matrix interaction: toggle a feature, see sticky bar, Discard Changes
    const firstOptionalCheckbox = page
      .locator('tbody input[type="checkbox"]:not([disabled])')
      .first();
    await firstOptionalCheckbox.click();
    await expect(page.getByText(/unsaved/i)).toBeVisible();
    await page.getByRole('button', { name: /Discard Changes/i }).click();
    await expect(page.getByText(/Unsaved draft changes discarded/i)).toBeVisible();

    // Toggle again -> Review & Save Changes -> Impact Preview Modal
    await firstOptionalCheckbox.click();
    await page.getByRole('button', { name: /Review & Save Changes/i }).click();
    await expect(page.getByRole('dialog', { name: /Review plan feature changes/i })).toBeVisible();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'plan-impact-preview.png'), fullPage: false });
    await page.getByRole('button', { name: /Cancel/i }).click();
    await page.getByRole('button', { name: /Discard Changes/i }).click();

    // 3. Switch to Feature Catalog tab -> search -> open Details panel -> expand technical section
    await page.getByRole('tab', { name: /Feature Catalog/i }).click();
    await expect(page.getByRole('tab', { name: /Feature Catalog/i })).toHaveAttribute('aria-selected', 'true');
    await page.getByPlaceholder(/Search by feature name/i).fill('Biometric');
    await page.getByText('Biometric ADMS & Access Control').first().click();
    await expect(page.getByRole('dialog', { name: /Biometric ADMS & Access Control details/i })).toBeVisible();
    await page.getByRole('button', { name: /Advanced technical details/i }).click();
    await expect(page.getByText(/Feature Key: BIOMETRIC_INTEGRATION/i)).toBeVisible();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'feature-catalog-details.png'), fullPage: false });
    await page.getByRole('button', { name: /Close feature details/i }).click();

    // 4. Switch to Gym Overrides tab -> preserve tab across page reload
    await page.getByRole('tab', { name: /Gym Overrides/i }).click();
    await expect(page.getByRole('tab', { name: /Gym Overrides/i })).toHaveAttribute('aria-selected', 'true');
    const [gymsReloadRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/platform/features/gyms') && res.request().method() === 'GET',
        { timeout: 20_000 }
      ),
      page.reload({ waitUntil: 'domcontentloaded' }),
    ]);
    expect(
      gymsReloadRes.ok(),
      `Gym overrides list API failed (${gymsReloadRes.status()}): ${await gymsReloadRes.text()}`
    ).toBeTruthy();
    await expect(page.getByRole('tab', { name: /Gym Overrides/i })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Effective Feature Access')).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'gym-overrides-desktop.png'), fullPage: false });

    // Open Manage Override modal -> grant override -> verify audit history -> restore Plan Default
    const manageButtons = page.locator('table button', { hasText: /Manage|Edit/i });
    if ((await manageButtons.count()) > 0) {
      // Find a non-core feature row button (e.g. WhatsApp or SMS)
      const whatsappRow = page.locator('tr', { hasText: 'WhatsApp Business Alerts' }).first();
      await whatsappRow.locator('button', { hasText: /Manage|Edit/i }).click();
      await expect(page.getByRole('dialog', { name: /Manage override/i })).toBeVisible();
      await page.getByRole('button', { name: 'Grant Access' }).click();
      await page.getByPlaceholder(/Enter business reason/i).fill('Playwright E2E trial verification');
      await page.getByRole('button', { name: 'Save Override' }).click();
      await completeStepUpIfPrompted(page, TEST_USERS.PLATFORM_OWNER.password);
      await expect(page.getByText('Playwright E2E trial verification').first()).toBeVisible();

      // Restore Plan Default
      await whatsappRow.locator('button', { hasText: /Edit/i }).click();
      await page.getByRole('button', { name: 'Use Plan Default' }).click();
      await page.getByRole('button', { name: 'Save Override' }).click();
      await completeStepUpIfPrompted(page, TEST_USERS.PLATFORM_OWNER.password);
    }

    // 5. Routing check: switch to Plans & back to Features
    await page.locator('aside button', { hasText: /^Plans$/i }).first().click();
    await page.waitForURL('**/platform/plans');
    await page.locator('aside button', { hasText: /^Features$/i }).first().click();
    await page.waitForURL('**/platform/features');
    await expect(page.locator('h1', { hasText: 'Feature Management' })).toBeVisible();

    // 6. Mobile responsiveness check (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('tab', { name: /Plan Access/i }).click();
    await page.waitForTimeout(300);
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(hasHorizontalOverflow).toBeFalsy();
    await page.screenshot({ path: path.join(EVIDENCE_DIR, 'plan-access-mobile.png'), fullPage: false });

    expect(telemetry.pageErrors).toEqual([]);
    expect(telemetry.serverErrors).toEqual([]);

    await context.close();
  });
});
