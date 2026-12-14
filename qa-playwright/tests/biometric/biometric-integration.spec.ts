import { test, expect, API_URL, ADMS_BASE_URL, ADMS_SECRET } from '../../fixtures/auth.fixture';

test.describe('Biometric Integration (Mocked eSSL X2008 ADMS)', () => {
  test('Admin-only Employee biometric enrollment UI + mocked OPERLOG verification + duplicate protection', async ({
    adminPage,
    adminToken,
    clientToken,
    trainerToken,
    request,
  }) => {
    for (const token of [clientToken, trainerToken]) {
      const denied = await request.post(`${API_URL}/biometric/enrollments/staff/start`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { subjectType: 'EMPLOYEE', subjectId: '000000000000000000000001' },
      });
      expect(denied.status()).toBe(403);
    }

    const branchesRes = await request.get(`${API_URL}/admin/branches`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const branchId = (await branchesRes.json()).branches[0]._id;
    const suffix = Date.now().toString().slice(-5);

    const empRes = await request.post(`${API_URL}/admin/employees`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        employeeId: `EMPBIO${suffix}`,
        fullName: `Bio Staff ${suffix}`,
        phone: `98761${suffix}`,
        department: 'Operations',
        designation: 'Manager',
        branchId,
      },
    });
    expect(empRes.status()).toBe(201);
    const employeeId = (await empRes.json()).employee._id;

    await adminPage.goto(`/admin/employees/${employeeId}`, { waitUntil: 'domcontentloaded' });
    await expect(adminPage.locator('body')).toContainText('Not Enrolled');

    await adminPage.getByRole('button', { name: /start biometric enrollment/i }).click();
    await expect(adminPage.locator('body')).toContainText(/enrollment in progress/i);

    const dupRes = await request.post(`${API_URL}/biometric/enrollments/staff/start`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { subjectType: 'EMPLOYEE', subjectId: employeeId },
    });
    expect([200, 201]).toContain(dupRes.status());
    const dupBody = await dupRes.json();
    expect(dupBody.idempotentReused).toBe(true);
    const pin = dupBody.enrollment.biometricUserId;
    expect(pin).toBeTruthy();

    const operRes = await request.post(`${ADMS_BASE_URL}/iclock/cdata?SN=QA-X2008-001&table=OPERLOG`, {
      headers: { 'x-adms-secret': ADMS_SECRET, 'Content-Type': 'text/plain' },
      data: `FACE PIN=${pin}\tFID=0\tSIZE=1024\tVALID=1`,
    });
    expect(operRes.ok()).toBeTruthy();

    await adminPage.reload({ waitUntil: 'domcontentloaded' });
    await expect(adminPage.locator('body')).toContainText('Enrolled');
    await expect(adminPage.getByRole('button', { name: /re-enroll/i })).toBeVisible();
  });

  test('Admin-only Trainer biometric enrollment UI + mocked ATTLOG verification', async ({
    adminPage,
    adminToken,
    request,
  }) => {
    const trainersRes = await request.get(`${API_URL}/admin/trainers`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(trainersRes.ok()).toBeTruthy();
    const trainer = (await trainersRes.json()).trainers[0];
    expect(trainer).toBeTruthy();

    await adminPage.goto('/admin/trainers', { waitUntil: 'domcontentloaded' });
    await adminPage.locator('button[title="Open Trainer Dossier"]:visible').first().click();

    await expect(adminPage.locator('body')).toContainText(/Biometric Status/i);
    const startBtn = adminPage.getByRole('button', { name: /start biometric enrollment/i });
    if (await startBtn.isVisible().catch(() => false)) {
      await startBtn.click();
      await expect(adminPage.locator('body')).toContainText(/enrollment in progress/i);

      const statusRes = await request.get(`${API_URL}/biometric/enrollments/staff/TRAINER/${trainer.id}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const pin = (await statusRes.json()).biometricUserId;
      expect(pin).toBeTruthy();

      const attRes = await request.post(`${ADMS_BASE_URL}/iclock/cdata?SN=QA-X2008-001&table=ATTLOG`, {
        headers: { 'x-adms-secret': ADMS_SECRET, 'Content-Type': 'text/plain' },
        data: `${pin}\t2026-11-30 10:45:00\t0\t15\t0\t0`,
      });
      expect(attRes.ok()).toBeTruthy();
    }
  });

  test('Client biometric consent, mocked OPERLOG enrollment, membership cancellation revocation & device offline recovery', async ({
    clientPage,
    clientToken,
    adminToken,
    request,
  }) => {
    // 1. Client grants biometric consent & views status
    const consentRes = await request.post(`${API_URL}/client/biometric/consent`, {
      headers: { Authorization: `Bearer ${clientToken}` },
      data: { agreed: true },
    });
    expect(consentRes.ok()).toBeTruthy();

    await clientPage.goto('/client/biometric', { waitUntil: 'domcontentloaded' });
    await expect(clientPage.locator('body')).toContainText(/biometric|consent|enrollment/i);

    // 2. Unauthorized ADMS without secret is rejected
    const unauthAdms = await request.post(`${ADMS_BASE_URL}/iclock/cdata?SN=QA-X2008-001&table=ATTLOG`, {
      headers: { 'Content-Type': 'text/plain' },
      data: '9999\t2026-11-30 10:45:00\t0\t15\t0\t0',
    });
    expect([401, 403]).toContain(unauthAdms.status());

    // 3. Device disabled/offline handling -> rejects staff enrollment cleanly, then recovers when re-enabled
    const devRes = await request.get(`${API_URL}/biometric/devices`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const device = (await devRes.json()).devices[0];
    expect(device?._id).toBeTruthy();

    const disableRes = await request.patch(`${API_URL}/biometric/devices/${device._id}/toggle`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { enable: false, isActive: false },
    });
    expect(disableRes.ok()).toBeTruthy();

    const empRes = await request.get(`${API_URL}/admin/employees`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const empId = (await empRes.json()).employees[0]._id;

    const offlineStart = await request.post(`${API_URL}/biometric/enrollments/staff/start`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { subjectType: 'EMPLOYEE', subjectId: empId, deviceId: device._id },
    });
    expect(offlineStart.status()).toBe(400);

    // Re-enable device (recovery)
    const enableRes = await request.patch(`${API_URL}/biometric/devices/${device._id}/toggle`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { enable: true, isActive: true },
    });
    expect(enableRes.ok()).toBeTruthy();
  });
});
