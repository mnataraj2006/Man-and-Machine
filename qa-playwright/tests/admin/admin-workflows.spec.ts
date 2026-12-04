import { test, expect, API_URL } from '../../fixtures/auth.fixture';

test.describe('Admin Business Workflows (CRUD & Persistence)', () => {
  test('Website content configuration loads, saves, and persists through the tenant admin UI', async ({ adminPage, adminToken, request }) => {
    const headline = `Fixture CMS ${Date.now()}`;
    await adminPage.goto('/admin/website/content', { waitUntil: 'domcontentloaded' });
    await expect(adminPage.getByRole('heading', { name: /WEBSITE CONTENT MANAGER/i })).toBeVisible();
    const headlineInput = adminPage.locator('form input[type="text"]').nth(1);
    await expect(headlineInput).toBeVisible();
    await headlineInput.fill(headline);
    await adminPage.getByRole('button', { name: /Publish Hero/i }).click();
    await expect(adminPage.getByText(/Hero section saved and published/i)).toBeVisible();

    const persisted = await request.get(`${API_URL}/admin/website/content`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(persisted.ok()).toBeTruthy();
    const { content } = await persisted.json();
    expect(content.hero.headline).toBe(headline);
    expect(content.tenantId).toBeTruthy();
  });

  test('Create walk-in client, verify in table, search, and persist across reload', async ({ adminPage }) => {
    const uniqueSuffix = Date.now().toString().slice(-6);
    const clientName = `QA WalkIn ${uniqueSuffix}`;
    const clientPhone = `98765${uniqueSuffix.slice(0, 5)}`.padEnd(10, '1').slice(0, 10);

    await adminPage.goto('/admin/clients', { waitUntil: 'load' });
    await expect(adminPage.getByText(/CLIENT MANAGEMENT DIRECTORY/i)).toBeVisible();
    const addClientBtn = adminPage.getByRole('button', { name: /add.*client/i }).first();
    await expect(addClientBtn).toBeVisible();
    await addClientBtn.click();

    const nameField = adminPage.locator('input[placeholder*="Karthik" i]').first();
    await expect(nameField).toBeVisible();
    await nameField.fill(clientName);
    await adminPage.locator('input[type="tel"]').first().fill(clientPhone);

    const assignCheckbox = adminPage.locator('label', { hasText: /assign membership & record payment now/i }).locator('input[type="checkbox"]');
    if (await assignCheckbox.isVisible().catch(() => false)) {
      if (await assignCheckbox.isChecked()) {
        await assignCheckbox.uncheck();
      }
    }

    const submitBtn = adminPage.getByRole('button', { name: /^register client$/i }).last();
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    await expect(adminPage.locator('body')).toContainText(/registration complete|client registered|created/i, { timeout: 15_000 });

    const doneBtn = adminPage.getByRole('button', { name: /^done/i }).first();
    if (await doneBtn.isVisible().catch(() => false)) {
      await doneBtn.click();
    }

    await adminPage.reload({ waitUntil: 'domcontentloaded' });
    const searchInput = adminPage.locator('input[placeholder*="Search" i]').first();
    await searchInput.fill(clientName);
    await adminPage.waitForTimeout(500);
    await expect(adminPage.locator('body')).toContainText(clientName);
  });

  test('Membership lifecycle: create, pause, resume, and cancel via Admin API + UI verification', async ({
    adminPage,
    adminToken,
    request,
  }) => {
    const [plansRes, branchesRes] = await Promise.all([
      request.get(`${API_URL}/admin/membership-plans`, { headers: { Authorization: `Bearer ${adminToken}` } }),
      request.get(`${API_URL}/admin/branches`, { headers: { Authorization: `Bearer ${adminToken}` } }),
    ]);
    expect(plansRes.ok()).toBeTruthy();
    expect(branchesRes.ok()).toBeTruthy();

    const plan = (await plansRes.json()).plans[0];
    const branch = (await branchesRes.json()).branches[0];
    expect(plan && branch).toBeTruthy();

    const suffix = Date.now().toString().slice(-5);
    const clientName = `QA Member ${suffix}`;
    const newClientRes = await request.post(`${API_URL}/admin/clients`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        name: clientName,
        phone: `98762${suffix}`,
        branchId: branch._id,
        createLoginAccess: false,
      },
    });
    expect(newClientRes.status()).toBe(201);
    const newClient = (await newClientRes.json()).client;

    const createRes = await request.post(`${API_URL}/admin/memberships`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        clientProfileId: newClient.profileId || newClient.id,
        branchId: branch._id,
        planId: plan._id,
        durationDays: 30,
        amount: 2000,
        startDate: new Date().toISOString().slice(0, 10),
        paymentMethod: 'UPI',
        paymentStatus: 'PAID',
        paidAmount: 2000,
      },
    });
    expect(createRes.ok(), `Membership create failed: ${createRes.status()}`).toBeTruthy();
    const membershipId = (await createRes.json()).membership?._id;
    expect(membershipId).toBeTruthy();

    for (const nextStatus of ['PAUSED', 'ACTIVE', 'CANCELLED']) {
      const upd = await request.put(`${API_URL}/admin/memberships/${membershipId}/status`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        data: { status: nextStatus, reason: `QA lifecycle test -> ${nextStatus}` },
      });
      expect(upd.ok(), `Transition to ${nextStatus} failed`).toBeTruthy();
    }

    await adminPage.goto('/admin/memberships', { waitUntil: 'domcontentloaded' });
    await expect(adminPage.locator('body')).toContainText(clientName);
  });

  test('Branch, Finance Expense, Attendance, Notifications & Reports functional verification', async ({
    adminPage,
    adminToken,
    request,
  }) => {
    const branchesRes = await request.get(`${API_URL}/admin/branches`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(branchesRes.ok()).toBeTruthy();
    const branches = (await branchesRes.json()).branches;
    expect(branches.length).toBeGreaterThanOrEqual(2);
    const branchId = branches[0]._id;

    // 1. Finance Expense creation & persistence
    const expRes = await request.post(`${API_URL}/admin/finance/expenses`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        branchId,
        category: 'UTILITIES',
        description: 'QA Electricity Bill',
        amount: 1500,
        paymentMethod: 'UPI',
        expenseDate: new Date().toISOString().slice(0, 10),
      },
    });
    expect([200, 201]).toContain(expRes.status());

    await adminPage.goto('/admin/finance/expenses', { waitUntil: 'domcontentloaded' });
    await expect(adminPage.locator('body')).toContainText(/QA Electricity Bill/i);

    // 2. Reports & Dashboard statistics
    const repSummary = await request.get(`${API_URL}/reports/summary`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(repSummary.ok()).toBeTruthy();

    await adminPage.goto('/admin/dashboard', { waitUntil: 'domcontentloaded' });
    await expect(adminPage.locator('body')).toContainText(/active|revenue|members|attendance/i);

    await adminPage.goto('/admin/reports', { waitUntil: 'domcontentloaded' });
    await expect(adminPage.locator('body')).toContainText(/report|revenue|attendance|membership/i);

    // 3. Notifications & Announcements list + broadcast creation
    const notifRes = await request.get(`${API_URL}/admin/notifications/announcements`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(notifRes.ok()).toBeTruthy();

    const broadcastTitle = `QA Broadcast ${Date.now().toString().slice(-4)}`;
    const broadcastRes = await request.post(`${API_URL}/admin/notifications/announcements`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        title: broadcastTitle,
        message: 'Gym will open at 5:00 AM tomorrow.',
        branchId: 'ALL',
      },
    });
    expect(broadcastRes.status()).toBe(201);
    const broadcastData = await broadcastRes.json();
    expect(broadcastData.recipientCount).toBeGreaterThanOrEqual(1);
    expect(typeof broadcastData.emailRecipientCount).toBe('number');
  });

  test('Branch lifecycle: create, deactivate, reactivate, block unsafe delete, and delete empty branch via UI', async ({
    adminPage,
    adminToken,
    request,
  }) => {
    const uniqueCity = `QACity${Date.now().toString().slice(-5)}`;
    const createRes = await request.post(`${API_URL}/admin/branches`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        name: 'Man & Machine QA Hub',
        city: uniqueCity,
        code: `QA${Date.now().toString().slice(-3)}`,
      },
    });
    expect(createRes.status()).toBe(201);

    // Existing primary branch with records must NOT be deletable
    const listRes = await request.get(`${API_URL}/admin/branches`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const allBranches = (await listRes.json()).branches;
    const primaryBranch = allBranches.find((b: any) => (b.stats?.clientCount || 0) > 0);
    if (primaryBranch) {
      const unsafeDel = await request.delete(`${API_URL}/admin/branches/${primaryBranch._id}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(unsafeDel.status()).toBe(400);
    }

    await adminPage.goto('/admin/branches', { waitUntil: 'domcontentloaded' });
    await expect(adminPage.locator('body')).toContainText(uniqueCity);

    adminPage.on('dialog', (dialog) => dialog.accept());

    // Deactivate branch
    await adminPage.getByRole('button', { name: `Deactivate ${uniqueCity} branch` }).click();
    await expect(adminPage.locator('body')).toContainText(`Branch ${uniqueCity} deactivated successfully`);
    await expect(adminPage.getByRole('button', { name: `Activate ${uniqueCity} branch` })).toBeVisible();

    // Reactivate branch
    await adminPage.getByRole('button', { name: `Activate ${uniqueCity} branch` }).click();
    await expect(adminPage.locator('body')).toContainText(`Branch ${uniqueCity} activated successfully`);
    await expect(adminPage.getByRole('button', { name: `Deactivate ${uniqueCity} branch` })).toBeVisible();

    // Delete empty branch
    await adminPage.getByRole('button', { name: `Delete ${uniqueCity} branch` }).click();
    await expect(adminPage.locator('body')).toContainText(`Branch ${uniqueCity} deleted permanently`);
    await expect(adminPage.getByRole('button', { name: `Delete ${uniqueCity} branch` })).toHaveCount(0);
  });
});
