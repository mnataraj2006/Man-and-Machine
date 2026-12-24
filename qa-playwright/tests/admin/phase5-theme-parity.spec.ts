import { test, expect } from '../../fixtures/auth.fixture';
import path from 'node:path';
import fs from 'node:fs';

const shotDir = path.resolve(__dirname, '../../artifacts/phase5-final');

const PAGES = [
  { slug: 'membership-plans', path: '/admin/membership-plans' },
  { slug: 'memberships', path: '/admin/memberships' },
  { slug: 'attendance', path: '/admin/attendance' },
  { slug: 'migration', path: '/admin/migration' },
  { slug: 'reports', path: '/admin/reports' },
  { slug: 'dashboard', path: '/admin/dashboard' },
  { slug: 'subscription-billing', path: '/admin/settings/billing' },
  { slug: 'value-configuration', path: '/admin/settings/value-configuration' },
  { slug: 'sms-settings', path: '/admin/settings/sms' },
];

async function switchThemeViaNativeUI(page: any, target: 'light' | 'dark') {
  await page.goto('/admin/settings?section=appearance', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle');
  const btn = page.getByRole('radio', {
    name: target === 'light' ? /Clean daylight surfaces/i : /Low-light charcoal surfaces/i,
  }).first();
  await expect(btn).toBeVisible({ timeout: 15_000 });
  const putPromise = page.waitForResponse(
    (res: any) => res.url().includes('/api/settings') && res.request().method() === 'PUT',
    { timeout: 10_000 }
  );
  await btn.click();
  await page.waitForFunction(
    (t: string) => document.documentElement.getAttribute('data-theme') === t,
    target,
    { timeout: 10_000 }
  );
  const putRes = await putPromise;
  const putBody = await putRes.text().catch(() => '');
  console.log(`[ThemeSwitch ${target}] PUT /api/settings => ${putRes.status()} ${putBody.slice(0, 160)}`);
  expect(putRes.status(), `PUT /api/settings failed for ${target}`).toBe(200);
  await page.waitForTimeout(300);
}

test.describe('Phase 5 Final Verification — Native Light Mode (All 9 Pages) + Responsive', () => {
  test('Switch to Light Mode via Settings -> Appearance, persist on reload, sweep all 9 pages, check responsive, and restore Dark', async ({ adminPage }) => {
    test.setTimeout(180_000);
    fs.mkdirSync(shotDir, { recursive: true });
    await adminPage.setViewportSize({ width: 1440, height: 900 });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    adminPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    adminPage.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Switch natively to Light Mode
    await switchThemeViaNativeUI(adminPage, 'light');

    // Verify immediate persistence across reload
    const getPromise = adminPage.waitForResponse(
      (res: any) => res.url().includes('/api/settings') && res.request().method() === 'GET',
      { timeout: 10_000 }
    ).catch(() => null);
    await adminPage.reload({ waitUntil: 'networkidle' });
    const getRes = await getPromise;
    const getBody = getRes ? await getRes.text().catch(() => '') : 'NO_GET';
    console.log(`[AfterReload] GET /api/settings => ${getRes?.status()} ${getBody.slice(0, 160)}`);
    const afterReload = await adminPage.evaluate(() => ({
      dataTheme: document.documentElement.getAttribute('data-theme'),
      bg: window.getComputedStyle(document.body).backgroundColor,
      color: window.getComputedStyle(document.body).color,
      lsUserThemes: localStorage.getItem('mm_user_themes'),
      lsUserThemePref: (() => { try { return JSON.parse(localStorage.getItem('mm_auth_user') || '{}')?.preferences?.theme; } catch { return null; } })(),
    }));
    console.log('[AfterReload] DOM/LS:', JSON.stringify(afterReload));
    expect(afterReload.dataTheme).toBe('light');

    // 2. Sweep all 9 target pages in Light Mode
    const results: any[] = [];
    for (const p of PAGES) {
      await adminPage.goto(p.path, { waitUntil: 'domcontentloaded' });
      await adminPage.waitForLoadState('networkidle');
      await adminPage.waitForTimeout(300);
      const metrics = await adminPage.evaluate(() => {
        const doc = document.documentElement;
        const cs = window.getComputedStyle(document.body);
        return {
          dataTheme: doc.getAttribute('data-theme'),
          bg: cs.backgroundColor,
          color: cs.color,
          overflow: doc.scrollWidth > doc.clientWidth + 2,
          scrollWidth: doc.scrollWidth,
          clientWidth: doc.clientWidth,
        };
      });
      expect(metrics.dataTheme, `${p.slug} data-theme should be light`).toBe('light');
      expect(metrics.overflow, `${p.slug} (light) horizontal overflow`).toBe(false);
      await adminPage.screenshot({ path: path.join(shotDir, `${p.slug}-light-1440x900.png`) });
      results.push({ slug: p.slug, mode: 'light', ...metrics });
    }

    // 3. Representative responsive checks in Light Mode
    const viewports = [
      { name: 'laptop-1366x768', width: 1366, height: 768, path: '/admin/memberships', slug: 'memberships' },
      { name: 'tablet-768x1024', width: 768, height: 1024, path: '/admin/membership-plans', slug: 'membership-plans' },
      { name: 'mobile-390x844', width: 390, height: 844, path: '/admin/attendance', slug: 'attendance' },
    ];
    for (const vp of viewports) {
      await adminPage.setViewportSize({ width: vp.width, height: vp.height });
      await adminPage.goto(vp.path, { waitUntil: 'domcontentloaded' });
      await adminPage.waitForLoadState('networkidle');
      await adminPage.waitForTimeout(300);
      const overflow = await adminPage.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
      );
      expect(overflow, `${vp.slug} ${vp.name} horizontal overflow`).toBe(false);
      await adminPage.screenshot({ path: path.join(shotDir, `${vp.slug}-light-${vp.name}.png`) });
    }

    // 4. Restore Dark Mode cleanly via native UI and capture all 9 Dark Mode pages too
    await adminPage.setViewportSize({ width: 1440, height: 900 });
    await switchThemeViaNativeUI(adminPage, 'dark');
    const restored = await adminPage.evaluate(() => document.documentElement.getAttribute('data-theme'));
    expect(restored).toBe('dark');

    const darkResults: any[] = [];
    for (const p of PAGES) {
      await adminPage.goto(p.path, { waitUntil: 'domcontentloaded' });
      await adminPage.waitForLoadState('networkidle');
      await adminPage.waitForTimeout(300);
      const metrics = await adminPage.evaluate(() => {
        const doc = document.documentElement;
        const cs = window.getComputedStyle(document.body);
        return {
          dataTheme: doc.getAttribute('data-theme'),
          bg: cs.backgroundColor,
          color: cs.color,
          overflow: doc.scrollWidth > doc.clientWidth + 2,
        };
      });
      expect(metrics.dataTheme, `${p.slug} data-theme should be dark`).toBe('dark');
      expect(metrics.overflow, `${p.slug} (dark) horizontal overflow`).toBe(false);
      await adminPage.screenshot({ path: path.join(shotDir, `${p.slug}-dark-1440x900.png`) });
      darkResults.push({ slug: p.slug, mode: 'dark', ...metrics });
    }

    fs.writeFileSync(
      path.join(shotDir, 'phase5-18combo-metrics.json'),
      JSON.stringify({ afterReload, lightResults: results, darkResults, consoleErrorsCount: consoleErrors.length, consoleErrors: consoleErrors.slice(0, 15), pageErrors }, null, 2)
    );
  });
});
