import { test, expect, API_URL } from '../../fixtures/auth.fixture';

test.describe('Admin Individual & Bulk Member Deletion + Restoration', () => {
  test('Individual delete, cancel confirmation, Deleted Members view, Restore, and Bulk delete', async ({
    adminPage,
    adminToken,
    request,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    adminPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    adminPage.on('pageerror', (err) => pageErrors.push(err.message));

    // Seed 3 isolated QA members via API
    const branchesRes = await request.get(`${API_URL}/admin/branches`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(branchesRes.ok()).toBeTruthy();
    const branch = (await branchesRes.json()).branches[0];
    const suffix = Date.now().toString().slice(-5);

    const names = [
      `QA Del One ${suffix}`,
      `QA Del Two ${suffix}`,
      `QA Del Three ${suffix}`,
    ];
    for (let i = 0; i < names.length; i++) {
      const res = await request.post(`${API_URL}/admin/clients`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        data: {
          name: names[i],
          phone: `988${i}1${suffix}`,
          branchId: branch._id,
          createLoginAccess: false,
        },
      });
      expect(res.status()).toBe(201);
    }

    await adminPage.setViewportSize({ width: 1440, height: 900 });
    await adminPage.goto('/admin/clients', { waitUntil: 'domcontentloaded' });
    await expect(adminPage.locator('h1', { hasText: 'Members' }).first()).toBeVisible({ timeout: 15_000 });

    // Search for our QA Del members
    const searchInput = adminPage.locator('input[placeholder*="Search" i]').first();
    await searchInput.fill(`QA Del`);
    await adminPage.waitForTimeout(500);
    await expect(adminPage.locator('body')).toContainText(names[0]);

    // 1. Open three-dot menu on first row -> verify single menu + Delete Member -> Cancel confirmation
    const rowActionBtn = adminPage.locator(`button[aria-label="More actions for ${names[0]}"]`).first();
    await rowActionBtn.click();
    await expect(adminPage.locator('[role="menu"]')).toHaveCount(1);
    await adminPage.getByRole('menuitem', { name: 'Delete Member' }).click();

    const deleteDialog = adminPage.locator('[role="dialog"][aria-label="Confirm Member Deletion"]');
    await expect(deleteDialog).toBeVisible();
    await expect(deleteDialog).toContainText(names[0]);
    await deleteDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(deleteDialog).toHaveCount(0);
    await expect(adminPage.locator('body')).toContainText(names[0]);

    // 2. Confirm Individual Delete
    await rowActionBtn.click();
    await adminPage.getByRole('menuitem', { name: 'Delete Member' }).click();
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.locator('input[placeholder*="Duplicate" i]').fill('QA individual delete');
    await deleteDialog.getByRole('button', { name: 'Confirm Delete Member' }).click();
    await expect(deleteDialog).toHaveCount(0);
    await expect(adminPage.locator('body')).toContainText(/deleted safely/i, { timeout: 10_000 });

    // 3. Switch to Deleted Members tab -> verify member appears -> Restore it
    await adminPage.getByRole('button', { name: 'Deleted Members' }).click();
    await expect(adminPage.locator('body')).toContainText(names[0], { timeout: 10_000 });
    await expect(adminPage.locator('body')).toContainText('QA individual delete');

    const restoreBtn = adminPage.locator('tr', { hasText: names[0] }).getByRole('button', { name: 'Restore' });
    await restoreBtn.click();
    const restoreDialog = adminPage.locator('[role="dialog"]').filter({ hasText: `Restore ${names[0]}` });
    await expect(restoreDialog).toBeVisible();
    await restoreDialog.getByRole('button', { name: 'Restore Member' }).click();
    await expect(adminPage.locator('body')).toContainText(/restored/i, { timeout: 10_000 });

    // 4. Switch back to Members tab -> bulk select remaining 2 members -> Delete Selected
    await adminPage.getByRole('button', { name: /^Members\s+\d+/i }).click();
    await expect(adminPage.locator('body')).toContainText(names[0], { timeout: 10_000 });

    const cb1 = adminPage.locator(`input[aria-label="Select ${names[1]}"]`).first();
    const cb2 = adminPage.locator(`input[aria-label="Select ${names[2]}"]`).first();
    await cb1.check();
    await cb2.check();

    await expect(adminPage.getByText(/2 member\(s\) selected/i)).toBeVisible();
    await adminPage.getByRole('button', { name: 'Delete Selected' }).click();

    await expect(deleteDialog).toBeVisible();
    await expect(deleteDialog).toContainText('Delete 2 Member(s)');
    await deleteDialog.getByRole('button', { name: 'Delete 2 Member(s)' }).click();
    await expect(deleteDialog).toHaveCount(0);
    await expect(adminPage.locator('body')).toContainText(/2 member\(s\) deleted/i, { timeout: 10_000 });

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
