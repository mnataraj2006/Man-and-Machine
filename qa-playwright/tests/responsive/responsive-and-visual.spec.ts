import { test, expect, attachTelemetry, API_URL } from '../../fixtures/auth.fixture';
import { RESPONSIVE_VIEWPORTS } from '../../helpers/navigation';
import {
  openRegisterMemberModal,
  getRegisterSubmitButton,
  setAssignMembershipNow,
} from '../../helpers/registration';

const VIEWPORTS = [
  { name: 'Mobile', width: 390, height: 844 },
  { name: 'Tablet', width: 768, height: 1024 },
  { name: 'Laptop', width: 1280, height: 800 },
  { name: 'Desktop', width: 1440, height: 900 },
  { name: 'LargeDesktop', width: 1920, height: 1080 },
];

test.describe('Responsive Layout, Modals & Performance Baselines', () => {
  test('Public & Auth pages have no horizontal overflow across 5 viewports and load within baseline', async ({
    page,
  }) => {
    const telemetry = attachTelemetry(page);

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of ['/', '/login']) {
        const start = Date.now();
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => document.body.innerText.trim().length > 10, { timeout: 10_000 });
        const loadMs = Date.now() - start;

        expect(loadMs, `${route} at ${vp.name} exceeded 10s load budget`).toBeLessThan(10_000);

        const overflow = await page.evaluate(() => {
          return document.documentElement.scrollWidth > window.innerWidth + 2;
        });
        expect(overflow, `Horizontal overflow on ${route} at ${vp.name} (${vp.width}x${vp.height})`).toBe(false);
      }
    }

    expect(telemetry.pageErrors).toEqual([]);
  });

  test('Admin, Client, and Trainer dashboards & modals fit viewport without horizontal overflow', async ({
    adminPage,
    clientPage,
    trainerPage,
  }) => {
    test.setTimeout(90_000);
    const checks = [
      { page: adminPage, route: '/admin/dashboard' },
      { page: clientPage, route: '/client/dashboard' },
      { page: trainerPage, route: '/trainer/dashboard' },
    ];

    for (const { page, route } of checks) {
      for (const vp of [
        { width: 390, height: 844 },
        { width: 1440, height: 900 },
      ]) {
        await page.setViewportSize(vp);
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => document.body.innerText.trim().length > 10, { timeout: 10_000 });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 2
        );
        expect(overflow, `Horizontal overflow on ${route} at ${vp.width}x${vp.height}`).toBe(false);
      }
    }

    // Verify Admin Register New Member modal fits inside desktop & mobile viewports
    await adminPage.goto('/admin/clients', { waitUntil: 'domcontentloaded' });
    for (const vp of RESPONSIVE_VIEWPORTS) {
      await adminPage.setViewportSize({ width: vp.width, height: vp.height });
      const dialog = await openRegisterMemberModal(adminPage);
      await setAssignMembershipNow(dialog, false);
      await expect(getRegisterSubmitButton(dialog).first()).toBeVisible();
      const overflow = await adminPage.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2
      );
      expect(overflow, `Horizontal overflow on Register Member modal at ${vp.width}x${vp.height}`).toBe(false);
      await adminPage.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden', timeout: 3_000 }).catch(async () => {
        const closeBtn = dialog.getByRole('button', { name: /close|cancel/i }).first();
        if (await closeBtn.isVisible().catch(() => false)) await closeBtn.click();
      });
    }
  });

  test('API response time baseline for critical endpoints', async ({ request, adminToken }) => {
    const endpoints = [
      { url: `${API_URL}/health`, auth: false, maxMs: 1500 },
      { url: `${API_URL}/public/trainers`, auth: false, maxMs: 2500 },
      { url: `${API_URL}/admin/dashboard`, auth: true, maxMs: 3000 },
    ];

    for (const ep of endpoints) {
      const start = Date.now();
      const res = await request.get(ep.url, {
        headers: ep.auth ? { Authorization: `Bearer ${adminToken}` } : undefined,
      });
      const elapsed = Date.now() - start;
      expect(res.ok(), `${ep.url} failed`).toBeTruthy();
      expect(elapsed, `${ep.url} took ${elapsed}ms (> ${ep.maxMs}ms)`).toBeLessThan(ep.maxMs);
    }
  });
});
