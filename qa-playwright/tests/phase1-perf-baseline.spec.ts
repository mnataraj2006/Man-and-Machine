import { test, expect } from '../fixtures/auth.fixture';
import fs from 'node:fs';
import path from 'node:path';

test('Measure Phase 1 Frontend Browser Performance Baseline', async ({ adminPage }) => {
  test.setTimeout(90_000);
  const routes = ['/admin/dashboard', '/admin/clients', '/admin/branches', '/admin/payments', '/admin/memberships'];
  const metrics: any[] = [];

  for (const route of routes) {
    const t0 = Date.now();
    await adminPage.goto(route, { waitUntil: 'networkidle' });
    const routeLoadMs = Date.now() - t0;

    const perf = await adminPage.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const paints = performance.getEntriesByType('paint');
      const fcp = paints.find((p) => p.name === 'first-contentful-paint')?.startTime ?? null;
      const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const transferBytes = resources.reduce((sum, r) => sum + (r.transferSize || 0), 0);
      return {
        ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : null,
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd - nav.startTime) : null,
        fcpMs: fcp !== null ? Math.round(fcp) : null,
        domNodes: document.querySelectorAll('*').length,
        resourceCount: resources.length,
        transferBytes,
      };
    });

    metrics.push({ route, routeLoadMs, ...perf });
    await expect(adminPage.locator('header h1')).toBeVisible();
  }

  const outPath = path.resolve(__dirname, '../../docs/performance-optimization/phase-01/evidence/frontend_browser_metrics.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ measuredAt: new Date().toISOString(), viewport: '1440x900', metrics }, null, 2));
});
