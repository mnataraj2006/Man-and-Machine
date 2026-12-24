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
  { slug: 'expenses', path: '/admin/finance/expenses', waitFor: /Expenses/i },
  { slug: 'finance-summary', path: '/admin/finance/summary', waitFor: /Finance summary/i },
  { slug: 'attendance', path: '/admin/attendance', waitFor: /Attendance/i },
  { slug: 'membership-plans', path: '/admin/membership-plans', waitFor: /Membership Plans|Plans/i },
  { slug: 'biometric', path: '/admin/biometric', waitFor: /Biometric/i },
  { slug: 'branches', path: '/admin/branches', waitFor: /Branches/i },
];

test.describe('Gym Admin UI Standardization Sweep (Independent Per-Route)', () => {
  for (const route of ROUTES) {
    test(`${route.slug} renders cleanly at 1440x900 dark`, async ({ adminPage }) => {
      fs.mkdirSync(shotDir, { recursive: true });
      await adminPage.setViewportSize({ width: 1440, height: 900 });
      await adminPage.goto(route.path);
      await adminPage.waitForLoadState('networkidle');
      await expect(adminPage.locator('h1, h2').filter({ hasText: route.waitFor }).first()).toBeVisible({ timeout: 20_000 });
      const overflow = await adminPage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
      expect(overflow, `${route.slug} horizontal page overflow at 1440x900`).toBe(false);
      await adminPage.screenshot({ path: path.join(shotDir, `phase4-${route.slug}-dark-1440x900.png`) });
    });
  }

  test('expenses and today-invoices native mobile 390x844 no overflow', async ({ adminPage }) => {
    fs.mkdirSync(shotDir, { recursive: true });
    await adminPage.setViewportSize({ width: 390, height: 844 });
    for (const r of [
      { slug: 'today-invoices', path: '/admin/finance/invoices/today' },
      { slug: 'expenses', path: '/admin/finance/expenses' },
    ]) {
      await adminPage.goto(r.path);
      await adminPage.waitForLoadState('networkidle');
      const overflow = await adminPage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
      expect(overflow, `${r.slug} horizontal page overflow at 390x844`).toBe(false);
      await adminPage.screenshot({ path: path.join(shotDir, `phase4-${r.slug}-mobile-390x844.png`) });
    }
  });

  test('all-invoices and finance-summary 1366x768 laptop', async ({ adminPage }) => {
    fs.mkdirSync(shotDir, { recursive: true });
    await adminPage.setViewportSize({ width: 1366, height: 768 });
    for (const r of [
      { slug: 'all-invoices', path: '/admin/finance/invoices' },
      { slug: 'finance-summary', path: '/admin/finance/summary' },
    ]) {
      await adminPage.goto(r.path);
      await adminPage.waitForLoadState('networkidle');
      const overflow = await adminPage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
      expect(overflow, `${r.slug} horizontal page overflow at 1366x768`).toBe(false);
      await adminPage.screenshot({ path: path.join(shotDir, `phase4-${r.slug}-laptop-1366x768.png`) });
    }
  });
});
