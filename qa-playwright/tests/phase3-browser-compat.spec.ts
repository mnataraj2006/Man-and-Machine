import { test, expect } from '../fixtures/auth.fixture';
import fs from 'node:fs';
import path from 'node:path';

test('Phase 3 Browser Compatibility Verification (Desktop & Mobile)', async ({ adminPage }) => {
  test.setTimeout(120_000);
  const routes = ['/admin/dashboard', '/admin/clients', '/admin/memberships', '/admin/payments', '/admin/trainers', '/admin/enquiries'];
  const viewports = [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'mobile', width: 390, height: 844 },
  ];
  const results: any[] = [];
  const pageErrors: string[] = [];

  adminPage.on('pageerror', (err) => pageErrors.push(err.message));

  for (const vp of viewports) {
    await adminPage.setViewportSize({ width: vp.width, height: vp.height });
    for (const route of routes) {
      const t0 = Date.now();
      await adminPage.goto(route, { waitUntil: 'networkidle' });
      const loadMs = Date.now() - t0;
      await expect(adminPage.locator('header h1')).toBeVisible();
      results.push({ viewport: vp.name, route, loadMs, status: 'PASS' });
    }
  }

  expect(pageErrors).toEqual([]);

  const outPath = path.resolve(__dirname, '../../docs/performance-optimization/phase-03/evidence/browser_compat_metrics.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ measuredAt: new Date().toISOString(), pageErrors, results }, null, 2) + '\n');
});
