import { test, expect, API_URL, invalidateRoleSession } from '../../fixtures/auth.fixture';

test.describe('API Contracts, Validation & Security Baseline', () => {
  test('Public endpoints return 200 and expected schema without sensitive fields', async ({ request }) => {
    const health = await request.get(`${API_URL}/health`);
    expect(health.status()).toBe(200);
    expect((await health.json()).success).toBe(true);

    const trainers = await request.get(`${API_URL}/public/trainers`);
    expect(trainers.status()).toBe(200);
    const trainersBody = await trainers.json();
    expect(Array.isArray(trainersBody.trainers)).toBe(true);
    for (const t of trainersBody.trainers) {
      expect(t.password).toBeUndefined();
      expect(t.passwordResetTokenHash).toBeUndefined();
    }
  });

  test('RBAC & Authentication: unauthenticated and cross-role requests are rejected', async ({
    request,
    clientToken,
    trainerToken,
  }) => {
    const protectedEndpoints = [
      '/admin/dashboard',
      '/admin/clients',
      '/admin/employees',
      '/biometric/devices',
      '/reports/summary',
      '/admin/finance/summary',
    ];

    for (const ep of protectedEndpoints) {
      const noAuth = await request.get(`${API_URL}${ep}`);
      expect(noAuth.status(), `${ep} without token`).toBe(401);

      const clientAuth = await request.get(`${API_URL}${ep}`, {
        headers: { Authorization: `Bearer ${clientToken}` },
      });
      expect(clientAuth.status(), `${ep} with CLIENT token`).toBe(403);

      const trainerAuth = await request.get(`${API_URL}${ep}`, {
        headers: { Authorization: `Bearer ${trainerToken}` },
      });
      expect(trainerAuth.status(), `${ep} with TRAINER token`).toBe(403);
    }
  });

  test('ID & Input Validation Regression: invalid ObjectId -> 400, nonexistent valid ID -> 404, missing fields -> 400', async ({
    request,
    adminToken,
  }) => {
    // 1. Invalid ObjectId / malformed IDs must return 400 (not 500 CastError)
    for (const badPath of [
      '/admin/clients/invalid-id-123',
      '/admin/employees/not-an-object-id',
      '/admin/branches/malformed_id',
    ]) {
      const res = await request.get(`${API_URL}${badPath}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(res.status(), `${badPath} should return 400`).toBe(400);
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(body.stack).toBeUndefined();
    }

    // 2. Nonexistent but syntactically valid ObjectId must return 404
    const notFoundRes = await request.get(`${API_URL}/admin/clients/507f1f77bcf86cd799439011`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(notFoundRes.status()).toBe(404);

    // 3. Invalid login & missing required fields must return 400
    const badLogin = await request.post(`${API_URL}/auth/login`, {
      data: { email: 'not-an-email', password: '' },
    });
    expect(badLogin.status()).toBeGreaterThanOrEqual(400);
    expect(badLogin.status()).toBeLessThan(500);

    const badEmp = await request.post(`${API_URL}/admin/employees`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { fullName: 'Incomplete' },
    });
    expect(badEmp.status()).toBeGreaterThanOrEqual(400);
    expect(badEmp.status()).toBeLessThan(500);
  });

  test('Security: /api/settings per-user isolation, IDOR protection, invalid JWT & logout', async ({
    request,
    adminToken,
    clientToken,
    clientPage,
  }) => {
    // 1. Verify /api/settings is per-user isolated (Client cannot alter Admin settings via userId injection)
    const adminBefore = await request.get(`${API_URL}/settings`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(adminBefore.status()).toBe(200);
    const adminThemeBefore = (await adminBefore.json()).preferences?.theme;

    const clientUpdate = await request.put(`${API_URL}/settings`, {
      headers: { Authorization: `Bearer ${clientToken}` },
      data: { userId: '507f1f77bcf86cd799439011', theme: 'light' },
    });
    expect(clientUpdate.status()).toBe(200);

    const adminAfter = await request.get(`${API_URL}/settings`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect((await adminAfter.json()).preferences?.theme).toBe(adminThemeBefore);

    // Reset client theme back to dark
    await request.put(`${API_URL}/settings`, {
      headers: { Authorization: `Bearer ${clientToken}` },
      data: { theme: 'dark' },
    });

    // 2. Invalid / tampered JWT rejected with 401
    const badJwt = await request.get(`${API_URL}/auth/me`, {
      headers: { Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJpZCI6IjEyMyJ9.tampered' },
    });
    expect(badJwt.status()).toBe(401);

    // 3. Logout clears auth state and blocks protected routes
    await clientPage.goto('/client/dashboard', { waitUntil: 'domcontentloaded' });
    await clientPage.getByRole('button', { name: /log out/i }).first().click();
    invalidateRoleSession('CLIENT');
    await expect(clientPage).toHaveURL(/\/login/);
    await clientPage.goto('/client/dashboard', { waitUntil: 'domcontentloaded' });
    await expect(clientPage).toHaveURL(/\/login/);
  });
});
