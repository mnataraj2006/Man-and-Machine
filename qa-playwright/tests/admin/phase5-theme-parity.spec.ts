import { test, expect } from '../../fixtures/auth.fixture';
import path from 'node:path';
import fs from 'node:fs';

const shotDir = path.resolve(__dirname, '../../test-results/phase5-theme');

const PAGES = [
  { slug: 'membership-plans', path: '/admin/membership-plans' },
  { slug: 'memberships', path: '/admin/memberships' },
  { slug: 'attendance', path: '/admin/attendance' },
  { slug: 'migration', path: '/admin/migration' },
  { slug: 'reports', path: '/admin/reports' },
];

test.describe('Phase 5 Native Light & Dark Mode Parity', () => {
  for (const p of PAGES) {
    test(`${p.slug} renders cleanly in Dark and Light mode at 1440x900`, async ({ adminPage }) => {
      fs.mkdirSync(shotDir, { recursive: true });
      await adminPage.setViewportSize({ width: 1440, height: 900 });

      // Dark mode first (default)
      await adminPage.goto(p.path);
      await adminPage.waitForLoadState('networkidle');
      await adminPage.waitForTimeout(300);
      const darkOverflow = await adminPage.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
      );
      expect(darkOverflow, `${p.slug} dark horizontal overflow`).toBe(false);
      await adminPage.screenshot({ path: path.join(shotDir, `${p.slug}-dark-1440x900.png`) });

      // Switch to Light mode via native Appearance/Settings theme button or storage + reload
      await adminPage.evaluate(() => {
        localStorage.setItem('gymos-theme', 'light');
        localStorage.setItem('mm_theme', 'light');
        document.documentElement.setAttribute('data-theme', 'light');
        document.documentElement.classList.remove('dark');
        document.documentElement.classList.add('light');
      });
      await adminPage.reload({ waitUntil: 'networkidle' });
      await adminPage.waitForTimeout(300);
      const lightOverflow = await adminPage.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
      );
      expect(lightOverflow, `${p.slug} light horizontal overflow`).toBe(false);
      await adminPage.screenshot({ path: path.join(shotDir, `${p.slug}-light-1440x900.png`) });
    });
  }
});
