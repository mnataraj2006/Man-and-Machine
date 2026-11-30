import { test, expect, API_URL, attachTelemetry, assertRouteHealthy } from '../../fixtures/auth.fixture';

test.describe('Employee Management (Admin-Managed HR & Biometric)', () => {
  test('Admin Employees directory, search, and Employee Profile load cleanly', async ({ adminPage, adminToken, request }) => {
    const telemetry = attachTelemetry(adminPage);
    await assertRouteHealthy(adminPage, '/admin/employees', telemetry);
    await expect(adminPage.locator('body')).toContainText(/QA Employee Suresh|EMP001/i);

    const empRes = await request.get(`${API_URL}/admin/employees`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(empRes.ok()).toBeTruthy();
    const empData = await empRes.json();
    const firstEmp = (empData.employees || [])[0];
    expect(firstEmp?._id).toBeTruthy();

    await assertRouteHealthy(adminPage, `/admin/employees/${firstEmp._id}`, telemetry);
    await expect(adminPage.locator('body')).toContainText(/Biometric Status|Biometric Terminal Mapping/i);
    expect(telemetry.consoleErrors).toEqual([]);
  });

  test('Admin can create, deactivate, and reactivate an Employee via API & verify in UI', async ({
    adminPage,
    adminToken,
    request,
  }) => {
    const branchesRes = await request.get(`${API_URL}/admin/branches`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const branchId = (await branchesRes.json()).branches[0]._id;

    const suffix = Date.now().toString().slice(-5);
    const createRes = await request.post(`${API_URL}/admin/employees`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        employeeId: `EMPQA${suffix}`,
        fullName: `QA Staff ${suffix}`,
        phone: `98760${suffix}`,
        department: 'Operations',
        designation: 'Reception',
        branchId,
      },
    });
    expect(createRes.status()).toBe(201);
    const created = await createRes.json();
    const empId = created.employee._id;

    const deactRes = await request.patch(`${API_URL}/admin/employees/${empId}/deactivate`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { reason: 'QA test deactivation' },
    });
    expect(deactRes.ok()).toBeTruthy();
    expect((await deactRes.json()).employee.employmentStatus).toBe('INACTIVE');

    const reactRes = await request.patch(`${API_URL}/admin/employees/${empId}/reactivate`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(reactRes.ok()).toBeTruthy();
    expect((await reactRes.json()).employee.employmentStatus).toBe('ACTIVE');

    await adminPage.goto(`/admin/employees/${empId}`, { waitUntil: 'domcontentloaded' });
    await expect(adminPage.locator('body')).toContainText(`QA Staff ${suffix}`);
  });

  test('No standalone /employee self-service login exists; non-admin cannot access /api/admin/employees', async ({
    clientToken,
    trainerToken,
    request,
  }) => {
    for (const token of [clientToken, trainerToken]) {
      const res = await request.get(`${API_URL}/admin/employees`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status()).toBe(403);
    }
  });
});
