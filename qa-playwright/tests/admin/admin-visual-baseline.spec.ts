import { test, expect } from '../../fixtures/auth.fixture';
import path from 'node:path';
import fs from 'node:fs';

const shotDir = path.resolve(__dirname, '../../test-results/admin-standardization');

test.describe('Gym Admin Visual Benchmark — Computed Styles & Screenshots', () => {
  test('Measure /admin/clients baseline and capture key Admin routes', async ({ adminPage }) => {
    fs.mkdirSync(shotDir, { recursive: true });
    await adminPage.setViewportSize({ width: 1440, height: 900 });

    // 1. Approved Members page baseline
    await adminPage.goto('/admin/clients');
    await adminPage.waitForLoadState('networkidle');
    await adminPage.screenshot({ path: path.join(shotDir, '01-members-baseline-dark-1440x900.png') });

    const baseline = await adminPage.evaluate(() => {
      const h1 = document.querySelector('h1');
      const btn = Array.from(document.querySelectorAll('button')).find((b) => /Add Member/i.test(b.textContent || ''));
      const totalLabel = Array.from(document.querySelectorAll('div,span,p')).find((el) => el.textContent?.trim() === 'Total Members');
      const totalVal = totalLabel?.nextElementSibling;
      const pick = (el) => {
        if (!el) return null;
        const cs = getComputedStyle(el);
        return {
          fontFamily: cs.fontFamily,
          fontSize: cs.fontSize,
          fontWeight: cs.fontWeight,
          lineHeight: cs.lineHeight,
          letterSpacing: cs.letterSpacing,
          borderRadius: cs.borderRadius,
          height: Math.round(el.getBoundingClientRect().height),
        };
      };
      return {
        h1: pick(h1),
        primaryButton: pick(btn),
        summaryLabel: pick(totalLabel),
        summaryValue: pick(totalVal),
      };
    });
    fs.writeFileSync(path.join(shotDir, 'members-computed-styles.json'), JSON.stringify(baseline, null, 2));

    // 2. Capture key Admin pages for comparison
    const routes = [
      { slug: '02-employees-dark', path: '/admin/employees' },
      { slug: '03-memberships-dark', path: '/admin/memberships' },
      { slug: '04-all-invoices-dark', path: '/admin/finance/invoices' },
      { slug: '05-today-invoices-dark', path: '/admin/finance/invoices/today' },
      { slug: '06-payments-dark', path: '/admin/payments' },
    ];
    for (const r of routes) {
      await adminPage.goto(r.path);
      await adminPage.waitForLoadState('networkidle');
      await adminPage.waitForTimeout(300);
      await adminPage.screenshot({ path: path.join(shotDir, `${r.slug}-1440x900.png`) });
    }

    expect(baseline.h1).toBeTruthy();
  });
});
