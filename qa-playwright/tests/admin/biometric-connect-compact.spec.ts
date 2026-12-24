import { test, expect } from '../../fixtures/auth.fixture';
import path from 'node:path';
import fs from 'node:fs';

const shotDir = path.resolve(__dirname, '../../artifacts/biometric-compact');

test('GymOS Connect compact collapsed panel, View Details, three-dot menu, and 1366x768 / 1440x900 visibility', async ({ adminPage }) => {
  test.setTimeout(120_000);
  fs.mkdirSync(shotDir, { recursive: true });

  // 1440x900 Dark
  await adminPage.setViewportSize({ width: 1440, height: 900 });
  await adminPage.goto('/admin/biometric', { waitUntil: 'networkidle' });

  const connectBox = adminPage.locator('section[aria-label="GymOS Connect"]');
  await expect(connectBox).toBeVisible();
  const collapsedRect = await connectBox.boundingBox();
  console.log('[ConnectPanel collapsed 1440x900] height =', Math.round(collapsedRect?.height || 0), 'px');
  expect((collapsedRect?.height || 999)).toBeLessThanOrEqual(160);

  // Confirm device row is visible above the fold without scrolling
  const manageBtn = adminPage.getByRole('button', { name: 'Manage Device' }).first();
  await expect(manageBtn).toBeVisible();
  const manageRect1440 = await manageBtn.boundingBox();
  console.log('[ManageDevice bottom 1440x900] y =', Math.round((manageRect1440?.y || 0) + (manageRect1440?.height || 0)));
  await adminPage.screenshot({ path: path.join(shotDir, '01-biometric-dark-1440x900.png') });

  // Verify View Details expands & collapses cleanly
  const detailsBtn = adminPage.getByRole('button', { name: /View Details/i });
  await detailsBtn.click();
  await expect(adminPage.getByRole('button', { name: /Hide Details/i })).toBeVisible();
  await expect(adminPage.getByText(/Latest release:/i)).toBeVisible();
  await adminPage.screenshot({ path: path.join(shotDir, '02-biometric-expanded-dark-1440x900.png') });
  await adminPage.getByRole('button', { name: /Hide Details/i }).click();
  await expect(adminPage.getByText(/Latest release:/i)).toHaveCount(0);

  // Verify three-dot actions menu opens cleanly
  const menuBtn = adminPage.getByRole('button', { name: 'GymOS Connect actions' });
  await menuBtn.click();
  await expect(adminPage.getByRole('menuitem', { name: 'Installation Guide' })).toBeVisible();
  await expect(adminPage.getByRole('menuitem', { name: 'System Requirements' })).toBeVisible();
  await expect(adminPage.getByRole('menuitem', { name: 'Release Notes' })).toBeVisible();
  await menuBtn.click();

  // 1366x768 Dark (non-scrolled top of page)
  await adminPage.setViewportSize({ width: 1366, height: 768 });
  await adminPage.waitForTimeout(200);
  await adminPage.screenshot({ path: path.join(shotDir, '03-biometric-dark-1366x768.png') });
});
