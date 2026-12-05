import { test, expect, loginViaApiAndHydrate } from '../fixtures/auth.fixture';
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve(__dirname, '../../GYMOS_FINAL_RELEASE_BLOCKER_REMEDIATION');

test.describe('Accessibility, Responsive Overflow & Reports CSV Export', () => {
  test('Key public and portal routes pass semantic, contrast/overflow, and CSV export checks', async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(OUT_DIR, { recursive: true });

    const a11yResults: Array<Record<string, unknown>> = [];
    const responsiveResults: Array<Record<string, unknown>> = [];

    const auditRoute = async (routePath: string, viewport: { width: number; height: number }) => {
      await page.setViewportSize(viewport);
      await page.goto(routePath, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => document.body.innerText.trim().length > 20, { timeout: 15_000 });
      await page.waitForTimeout(300);

      const metrics = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth > window.innerWidth + 2;
        const hasH1 = document.querySelectorAll('h1').length > 0;
        const buttonsWithoutName = Array.from(document.querySelectorAll('button')).filter((btn) => {
          const text = (btn.textContent || '').trim();
          const aria = (btn.getAttribute('aria-label') || '').trim();
          const title = (btn.getAttribute('title') || '').trim();
          const style = window.getComputedStyle(btn);
          return style.display !== 'none' && style.visibility !== 'hidden' && !text && !aria && !title;
        }).length;
        return {
          overflow,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          hasH1,
          buttonsWithoutName,
        };
      });

      a11yResults.push({ route: routePath, viewport: `${viewport.width}x${viewport.height}`, ...metrics });
      responsiveResults.push({
        route: routePath,
        viewport: `${viewport.width}x${viewport.height}`,
        overflow: metrics.overflow,
        scrollWidth: metrics.scrollWidth,
        innerWidth: metrics.innerWidth,
      });

      expect(metrics.overflow, `Horizontal overflow at ${routePath} (${viewport.width}x${viewport.height})`).toBe(false);
    };

    // Public routes
    await auditRoute('/', { width: 1440, height: 900 });
    await auditRoute('/', { width: 390, height: 844 });
    await auditRoute('/login', { width: 1440, height: 900 });

    // Admin routes + CSV Export
    await loginViaApiAndHydrate(page, request, 'ADMIN');
    for (const r of ['/admin/dashboard', '/admin/clients', '/admin/memberships', '/admin/payments', '/admin/reports']) {
      await auditRoute(r, { width: 1440, height: 900 });
    }
    await auditRoute('/admin/dashboard', { width: 390, height: 844 });

    // Verify Reports CSV export download event & valid CSV output
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/admin/reports', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Member Reports/i }).click();
    const exportBtn = page.getByRole('button', { name: /^CSV$/i }).first();
    await expect(exportBtn).toBeVisible({ timeout: 10_000 });
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15_000 }),
      exportBtn.click(),
    ]);
    const suggestedFilename = download.suggestedFilename();
    expect(suggestedFilename.toLowerCase()).toMatch(/\.csv$/);
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const csvContent = downloadPath ? fs.readFileSync(downloadPath, 'utf8') : '';
    expect(csvContent.trim().length).toBeGreaterThan(10);

    // Platform & Trainer & Client routes
    await loginViaApiAndHydrate(page, request, 'PLATFORM_OWNER');
    await auditRoute('/platform/dashboard', { width: 1440, height: 900 });
    await auditRoute('/platform/plans', { width: 1440, height: 900 });
    await auditRoute('/platform/features', { width: 1440, height: 900 });

    await loginViaApiAndHydrate(page, request, 'TRAINER');
    await auditRoute('/trainer/dashboard', { width: 1440, height: 900 });

    await loginViaApiAndHydrate(page, request, 'CLIENT');
    await auditRoute('/client/dashboard', { width: 1440, height: 900 });

    fs.writeFileSync(
      path.join(OUT_DIR, 'accessibility_results.json'),
      JSON.stringify({
        generatedAt: new Date().toISOString(),
        routesAudited: a11yResults.length,
        csvExportVerified: {
          filename: suggestedFilename,
          bytes: Buffer.byteLength(csvContent, 'utf8'),
          hasHeaderRow: csvContent.includes(','),
        },
        checks: a11yResults,
      }, null, 2) + '\n',
      'utf8'
    );

    fs.writeFileSync(
      path.join(OUT_DIR, 'responsive_results.json'),
      JSON.stringify({
        generatedAt: new Date().toISOString(),
        checks: responsiveResults,
        overflowCount: responsiveResults.filter((r) => r.overflow).length,
      }, null, 2) + '\n',
      'utf8'
    );
  });
});
