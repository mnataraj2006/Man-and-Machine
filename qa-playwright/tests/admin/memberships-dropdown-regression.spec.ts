import { test, expect, API_URL } from '../../fixtures/auth.fixture';
import path from 'node:path';

const ARTIFACT_SCRATCH =
  'C:\\Users\\DELL\\.gemini\\antigravity\\brain\\d2e31fc6-2e8a-47cd-8932-274670cd9544\\scratch';

test.describe('Memberships & Platform-Wide Action Dropdown Regression', () => {
  test('Full browser verification of /admin/memberships dropdowns, actions, viewports, zoom, and other portals', async ({
    adminPage,
    adminToken,
    request,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    adminPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    adminPage.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    // 1. Fetch existing plans, branches, clients from isolated in-memory test server and seed 2 isolated memberships
    const [plansRes, branchesRes, clientsRes] = await Promise.all([
      request.get(`${API_URL}/admin/membership-plans`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      request.get(`${API_URL}/admin/branches`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      request.get(`${API_URL}/admin/clients`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
    ]);
    expect(plansRes.ok()).toBeTruthy();
    expect(branchesRes.ok()).toBeTruthy();
    expect(clientsRes.ok()).toBeTruthy();

    const plans = (await plansRes.json()).plans || [];
    const branches = (await branchesRes.json()).branches || [];
    const clients = (await clientsRes.json()).clients || [];
    expect(plans.length).toBeGreaterThan(0);
    expect(branches.length).toBeGreaterThan(0);
    expect(clients.length).toBeGreaterThan(0);

    const plan = plans[0];
    const branch = branches[0];
    const suffix = Date.now().toString().slice(-5);

    const [c1Res, c2Res] = await Promise.all([
      request.post(`${API_URL}/admin/clients`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        data: { name: `QA Dropdown A ${suffix}`, phone: `98761${suffix}`, branchId: branch._id, createLoginAccess: false },
      }),
      request.post(`${API_URL}/admin/clients`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        data: { name: `QA Dropdown B ${suffix}`, phone: `98763${suffix}`, branchId: branch._id, createLoginAccess: false },
      }),
    ]);
    expect(c1Res.status()).toBe(201);
    expect(c2Res.status()).toBe(201);
    const client1 = (await c1Res.json()).client;
    const client2 = (await c2Res.json()).client;

    // Create 2 isolated test memberships: one PARTIAL (for Record Payment) and one PAID
    const createRes1 = await request.post(`${API_URL}/admin/memberships`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        clientProfileId: client1.profileId || client1.id,
        branchId: branch._id,
        planId: plan._id,
        planName: plan.name,
        durationDays: plan.durationDays || 30,
        amount: 2000,
        paidAmount: 500,
        paymentStatus: 'PARTIAL',
        paymentMethod: 'CASH',
        startDate: new Date().toISOString().slice(0, 10),
      },
    });
    expect(createRes1.ok(), `createRes1 failed: ${createRes1.status()}`).toBeTruthy();

    const createRes2 = await request.post(`${API_URL}/admin/memberships`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        clientProfileId: client2.profileId || client2.id,
        branchId: branch._id,
        planId: plan._id,
        planName: plan.name,
        durationDays: plan.durationDays || 30,
        amount: 1500,
        paidAmount: 1500,
        paymentStatus: 'PAID',
        paymentMethod: 'UPI',
        startDate: new Date().toISOString().slice(0, 10),
      },
    });
    expect(createRes2.ok(), `createRes2 failed: ${createRes2.status()}`).toBeTruthy();

    // 2. Navigate to /admin/memberships at 1920x1080
    await adminPage.setViewportSize({ width: 1920, height: 1080 });
    await adminPage.goto('/admin/memberships', { waitUntil: 'domcontentloaded' });
    await expect(adminPage.locator('h1', { hasText: 'Memberships' }).first()).toBeVisible({ timeout: 15_000 });

    const actionButtons = adminPage.locator('button[aria-label="Membership actions"]');
    await expect(actionButtons.first()).toBeVisible({ timeout: 10_000 });
    const rowCount = await actionButtons.count();
    expect(rowCount).toBeGreaterThanOrEqual(2);

    // Click second row's action button (so its downward menu doesn't cover row 0's button)
    const secondTriggerBox = await actionButtons.nth(1).boundingBox();
    expect(secondTriggerBox).toBeTruthy();
    await actionButtons.nth(1).click();

    // Verify EXACTLY ONE visible dropdown exists
    const menus = adminPage.locator('[role="menu"]');
    await expect(menus).toHaveCount(1);
    await expect(menus.first()).toBeVisible();

    // Verify it is anchored near the trigger row and NOT at top-left (6, 8)
    const menuBox = await menus.first().boundingBox();
    expect(menuBox).toBeTruthy();
    expect(menuBox!.x).toBeGreaterThan(300); // Not overlapping left sidebar
    expect(Math.abs(menuBox!.y - (secondTriggerBox!.y + secondTriggerBox!.height)) < 450).toBeTruthy();

    await adminPage.screenshot({
      path: path.join(ARTIFACT_SCRATCH, 'after-memberships-dropdown-1920.png'),
    });

    // Click first row's action button while second row's menu is open -> previous closes, only 1 menu open, anchored to first row
    await actionButtons.nth(0).click();
    await expect(menus).toHaveCount(1);
    const firstMenuBox = await menus.first().boundingBox();
    expect(firstMenuBox).toBeTruthy();
    expect(firstMenuBox!.x).toBeGreaterThan(300);
    expect(firstMenuBox!.y).not.toBe(menuBox!.y);

    // Test Escape closes menu
    await adminPage.keyboard.press('Escape');
    await expect(menus).toHaveCount(0);

    // Test outside click closes menu
    await actionButtons.nth(0).click();
    await expect(menus).toHaveCount(1);
    await adminPage.locator('h1', { hasText: 'Memberships' }).first().click();
    await expect(menus).toHaveCount(0);

    // 3. Test every menu action on /admin/memberships
    // 3a. View Membership
    await actionButtons.nth(0).click();
    await adminPage.getByRole('button', { name: 'View Membership' }).click();
    await expect(menus).toHaveCount(0);
    const drawer = adminPage.locator('[aria-label="Membership details"]');
    await expect(drawer).toBeVisible();
    await adminPage.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);

    // 3b. View Biometric Access Status
    await actionButtons.nth(0).click();
    await adminPage.getByRole('button', { name: 'View Biometric Access Status' }).click();
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText(/Biometric/i);
    await adminPage.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);

    // 3c. Extend Membership
    await actionButtons.nth(0).click();
    await adminPage.getByRole('button', { name: 'Extend Membership' }).click();
    await expect(adminPage.locator('[role="dialog"]:not([aria-hidden="true"])')).toContainText('Extend Membership');
    await expect(adminPage.locator('[role="dialog"]:not([aria-hidden="true"])')).toContainText('New expiry:');
    await adminPage.getByRole('button', { name: 'Save Extension' }).click();
    await expect(adminPage.locator('body')).toContainText(/extended/i, { timeout: 10_000 });

    // 3d. Freeze & Resume Membership
    await actionButtons.nth(0).click();
    await adminPage.getByRole('button', { name: 'Freeze Membership' }).click();
    await expect(adminPage.locator('[role="dialog"]:not([aria-hidden="true"])')).toContainText('Freeze Membership');
    await adminPage.getByRole('button', { name: 'Confirm Freeze' }).click();
    await expect(adminPage.locator('body')).toContainText(/frozen/i, { timeout: 10_000 });

    await actionButtons.nth(0).click();
    await adminPage.getByRole('button', { name: 'Resume Membership' }).click();
    await expect(adminPage.locator('[role="dialog"]:not([aria-hidden="true"])')).toContainText('Resume Membership');
    await adminPage.getByRole('button', { name: 'Confirm Resume' }).click();
    await expect(adminPage.locator('body')).toContainText(/resumed/i, { timeout: 10_000 });

    // 3e. Send Renewal Reminder (verify single request on click)
    let reminderRequests = 0;
    adminPage.on('request', (req) => {
      if (req.url().includes('/reminder') && req.method() === 'POST') reminderRequests++;
    });
    await actionButtons.nth(0).click();
    await adminPage.getByRole('button', { name: 'Send Renewal Reminder' }).click();
    await expect(adminPage.locator('body')).toContainText(/reminder/i, { timeout: 10_000 });
    expect(reminderRequests).toBe(1);

    // 3f. Record Payment: verify disabled on paid-in-full row or enabled on partial/unpaid row
    await actionButtons.nth(0).click();
    const recordPayBtn = menus.locator('button', { hasText: 'Record Payment' });
    const isDisabled = await recordPayBtn.isDisabled();
    if (!isDisabled) {
      await recordPayBtn.click();
      await expect(adminPage.locator('[role="dialog"]:not([aria-hidden="true"])')).toContainText('Record Membership Payment');
      await adminPage.getByRole('button', { name: 'Save Payment' }).click();
      await expect(adminPage.locator('body')).toContainText(/payment.*recorded/i, { timeout: 10_000 });
    } else {
      await expect(recordPayBtn).toContainText(/Paid in full|no balance due|no payment due/i);
      await adminPage.keyboard.press('Escape');
    }

    // 3g. Renew Membership
    await actionButtons.nth(0).click();
    await adminPage.getByRole('button', { name: 'Renew Membership' }).click();
    await expect(adminPage.locator('[role="dialog"]:not([aria-hidden="true"])')).toBeVisible();
    await adminPage.keyboard.press('Escape');

    // 3h. Change Membership Plan
    await actionButtons.nth(0).click();
    await adminPage.getByRole('button', { name: 'Change Membership Plan' }).click();
    await expect(adminPage.locator('[role="dialog"]:not([aria-hidden="true"])')).toContainText('Change Membership Plan');
    await adminPage.getByRole('button', { name: 'Cancel' }).click();

    // 3i. Cancel Membership
    await actionButtons.nth(0).click();
    await adminPage.getByRole('button', { name: 'Cancel Membership' }).click();
    await expect(adminPage.locator('[role="dialog"]:not([aria-hidden="true"])')).toContainText('Cancel Membership');
    await adminPage.getByRole('button', { name: 'Confirm Cancellation' }).click();
    await expect(adminPage.locator('body')).toContainText(/cancelled/i, { timeout: 10_000 });

    // 4. Test other controls on /admin/memberships
    await adminPage.getByRole('button', { name: 'Filters' }).click();
    await expect(adminPage.getByText('Payment Status', { exact: true })).toBeVisible();
    await adminPage.getByRole('button', { name: 'Columns' }).click();
    await expect(adminPage.getByText('Customize Columns')).toBeVisible();
    await adminPage.getByRole('button', { name: 'Columns' }).click();

    // Select a row checkbox and verify Bulk Bar appears
    await adminPage.locator('input[aria-label="Select membership"]').first().check();
    await expect(adminPage.getByText(/1 membership\(s\) selected/)).toBeVisible();
    await adminPage.getByRole('button', { name: 'Clear selection' }).click();

    // 5. Test View Member Profile & navigation cleanup
    await actionButtons.nth(0).click();
    await expect(menus).toHaveCount(1);
    await adminPage.getByRole('button', { name: 'View Member Profile' }).click();
    await adminPage.waitForURL(/\/admin\/clients/);
    await expect(menus).toHaveCount(0);

    // 6. Test /admin/clients (MemberDirectoryView) single dropdown
    await adminPage.goto('/admin/clients', { waitUntil: 'domcontentloaded' });
    const clientActionBtn = adminPage.locator('button[aria-label^="More actions for"], button[aria-label^="Actions for"]').first();
    if (await clientActionBtn.isVisible().catch(() => false)) {
      await clientActionBtn.click();
      await expect(adminPage.locator('[role="menu"]')).toHaveCount(1);
      await adminPage.keyboard.press('Escape');
      await expect(adminPage.locator('[role="menu"]')).toHaveCount(0);
    }

    // 7. Test /admin/membership-plans single dropdown
    await adminPage.goto('/admin/membership-plans', { waitUntil: 'domcontentloaded' });
    const planActionBtn = adminPage.locator('button[aria-label="Plan actions"]').first();
    if (await planActionBtn.isVisible().catch(() => false)) {
      await planActionBtn.click();
      await expect(adminPage.locator('[role="menu"]')).toHaveCount(1);
      await adminPage.keyboard.press('Escape');
      await expect(adminPage.locator('[role="menu"]')).toHaveCount(0);
    }

    // 8. Test representative screen resolutions on /admin/memberships
    const viewports = [
      { width: 1920, height: 1080 },
      { width: 1366, height: 768 },
      { width: 1280, height: 720 },
      { width: 1024, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ];

    for (const vp of viewports) {
      await adminPage.setViewportSize(vp);
      await adminPage.goto('/admin/memberships', { waitUntil: 'domcontentloaded' });
      const btn = adminPage.locator('button[aria-label="Membership actions"]').first();
      await expect(btn).toBeVisible({ timeout: 10_000 });
      await btn.click();
      const vpMenus = adminPage.locator('[role="menu"]');
      await expect(vpMenus).toHaveCount(1);
      const box = await vpMenus.first().boundingBox();
      expect(box).toBeTruthy();
      expect(box!.x).toBeGreaterThanOrEqual(4);
      expect(box!.y).toBeGreaterThanOrEqual(4);
      expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width);
      expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height);

      if (vp.width === 390) {
        await adminPage.screenshot({
          path: path.join(ARTIFACT_SCRATCH, 'after-memberships-dropdown-390.png'),
        });
      }
      await adminPage.keyboard.press('Escape');
      await expect(vpMenus).toHaveCount(0);
    }

    // 9. Test browser zoom levels (80%, 100%, 125%, 150%) at 1366x768
    await adminPage.setViewportSize({ width: 1366, height: 768 });
    for (const zoom of ['0.8', '1', '1.25', '1.5']) {
      await adminPage.evaluate((z) => {
        document.documentElement.style.zoom = z;
      }, zoom);
      const btn = adminPage.locator('button[aria-label="Membership actions"]').first();
      await btn.click();
      await expect(adminPage.locator('[role="menu"]')).toHaveCount(1);
      await adminPage.keyboard.press('Escape');
      await expect(adminPage.locator('[role="menu"]')).toHaveCount(0);
    }
    await adminPage.evaluate(() => {
      document.documentElement.style.zoom = '1';
    });

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
