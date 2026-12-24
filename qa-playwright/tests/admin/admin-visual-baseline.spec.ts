import { test, expect } from '../../fixtures/auth.fixture';
import path from 'node:path';
import fs from 'node:fs';

const shotDir = path.resolve(__dirname, '../../test-results/admin-standardization');
const ROUTES = [
  { slug: 'all-invoices', path: '/admin/finance/invoices', waitFor: /All invoices/i },
  { slug: 'today-invoices', path: '/admin/finance/invoices/today', waitFor: /Today's invoices/i },
  { slug: 'daily-collections', path: '/admin/finance/collections/daily', waitFor: /Day-wise collections/i },
  { slug: 'monthly-collections', path: '/admin/finance/collections/monthly', waitFor: /Month-wise collections/i },
  { slug: 'payments', path: '/admin/payments', waitFor: /Payments & financial ledger/i },
];

test.describe('Gym Admin Visual Consistency Sweep (Independent Per-Route)', () => {
  for (const route of ROUTES) {
    test(`${route.slug} renders standardized header at 1440x900`, async ({ adminPage }) => {
      fs.mkdirSync(shotDir, { recursive: true });
      await adminPage.setViewportSize({ width: 1440, height: 900 });
      await adminPage.goto(route.path);
      await adminPage.waitForLoadState('networkidle');
      await expect(adminPage.locator('h1').filter({ hasText: route.waitFor }).first()).toBeVisible({ timeout: 15_000 });
      await adminPage.screenshot({ path: path.join(shotDir, `${route.slug}-dark-1440x900.png`) });
    });
  }
});
