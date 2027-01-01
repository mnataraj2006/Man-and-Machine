import { test, expect, attachTelemetry, assertRouteHealthy, TEST_USERS, API_URL } from '../../fixtures/auth.fixture';
import { issuePlatformStepUpToken } from '../../helpers/step-up';

test.describe('Authentication & Public Pages', () => {
  test('Public landing page loads with key sections, pricing, CTAs and zero JS/API errors', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await assertRouteHealthy(page, '/', telemetry);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('contentinfo')).toBeVisible();
    await expect(page.getByRole('button', { name: /get started|register your gym|start your gym/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /sign in/i }).first()).toBeVisible();
    await expect(page.locator('#pricing')).toBeVisible();
    expect(telemetry.consoleErrors).toEqual([]);
  });

  test('Login form validates invalid credentials and logs in Admin cleanly', async ({ page }) => {
    const telemetry = attachTelemetry(page);
    await page.goto('/login', { waitUntil: 'domcontentloaded' });

    await page.locator('input[type="email"]').fill('nonexistent@manandmachine.test');
    await page.locator('input[type="password"]').fill('WrongPassword@123');
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.locator('body')).toContainText(/invalid|incorrect|not found|failed/i);

    await page.locator('input[type="email"]').fill(TEST_USERS.ADMIN.email);
    await page.locator('input[type="password"]').fill(TEST_USERS.ADMIN.password);
    await page.getByRole('button', { name: /sign in/i }).click();

    await page.waitForURL(/\/admin/);
    await expect(page.locator('body')).toContainText(/dashboard|overview|branch/i);
    expect(telemetry.pageErrors).toEqual([]);
  });

  test('Signup, Forgot Password, and invalid Activation/Reset token pages render gracefully', async ({ page }) => {
    const telemetry = attachTelemetry(page);

    await assertRouteHealthy(page, '/signup', telemetry);
    await expect(page.locator('body')).toContainText(/register your gym/i);
    await expect(page.locator('body')).toContainText(/join your gym/i);

    await assertRouteHealthy(page, '/register-member', telemetry);
    await expect(page.locator('body')).toContainText(/find your gym/i);

    await assertRouteHealthy(page, '/forgot-password', telemetry);
    await expect(page.locator('input[type="email"]')).toBeVisible();

    await page.goto('/activate-account/invalid-qa-token-123', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    await expect(page.locator('body')).toContainText(/invalid|expired|activation/i);

    await page.goto('/reset-password/invalid-qa-token-123', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    await expect(page.locator('body')).toContainText(/invalid|expired|reset/i);

    expect(telemetry.pageErrors).toEqual([]);
  });

  test('Unauthenticated users are redirected to /login from protected routes and /platform/login', async ({ page }) => {
    for (const protectedPath of [
      '/admin/dashboard',
      '/client/dashboard',
      '/trainer/dashboard',
      '/account',
      '/platform/dashboard',
      '/platform/login',
    ]) {
      await page.goto(protectedPath, { waitUntil: 'domcontentloaded' });
      await page.waitForURL((url) => url.pathname === '/login');
    }
  });

  test('Unified /login authenticates Platform Owner, Trainer, and Client without role selector and handles logout back-nav', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);

    const signOutAndVerifyBackBlocked = async () => {
      await page.waitForLoadState('domcontentloaded');
      const visibleSignOut = page.locator('button:visible', { hasText: /log out|sign out/i });
      if ((await visibleSignOut.count()) === 0) {
        const menuBtn = page.getByRole('button', { name: /open navigation menu/i }).first();
        if (await menuBtn.isVisible().catch(() => false)) {
          await menuBtn.click();
          await page.locator('[role="dialog"] button', { hasText: /log out|sign out/i }).first().click();
        } else {
          await visibleSignOut.first().click();
        }
      } else {
        await visibleSignOut.first().click();
      }
      await page.waitForURL((url) => url.pathname === '/login');
      await expect(page.getByRole('heading', { name: /Welcome back|Sign In to Your Account/i })).toBeVisible();
      await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await expect(page).toHaveURL(/\/login(\/[a-z0-9-]+)?(\?.*)?$/);
      if (!new URL(page.url()).pathname.startsWith('/login')) {
        await page.goto('/login', { waitUntil: 'domcontentloaded' });
      }
      await expect(page.getByRole('heading', { name: /Welcome back|Sign In to Your Account/i })).toBeVisible();
    };

    // 1. No role selector or separate platform login button on /login
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('select')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /platform/i })).toHaveCount(0);

    // 2. Platform Owner login via unified /login -> /platform/dashboard
    await page.locator('input[type="email"]').fill(TEST_USERS.PLATFORM_OWNER.email);
    await page.locator('input[type="password"]').fill(TEST_USERS.PLATFORM_OWNER.password);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/platform\/dashboard/);
    await expect(page.locator('body')).toContainText(/Platform Overview/i);

    // Authenticated platform user visiting /platform/login redirects to /platform/dashboard
    await page.goto('/platform/login', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/platform\/dashboard/);

    // Sign out -> /login and browser back cannot return to /platform/dashboard
    await signOutAndVerifyBackBlocked();

    // 3. Trainer login via unified /login -> /trainer/dashboard
    await page.locator('input[type="email"]').fill(TEST_USERS.TRAINER.email);
    await page.locator('input[type="password"]').fill(TEST_USERS.TRAINER.password);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/trainer\/dashboard/);
    await signOutAndVerifyBackBlocked();

    // 4. Client login via unified /login -> /client/dashboard
    await page.locator('input[type="email"]').fill(TEST_USERS.CLIENT.email);
    await page.locator('input[type="password"]').fill(TEST_USERS.CLIENT.password);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/client\/dashboard/);
    await signOutAndVerifyBackBlocked();

    // 5. Tenant-specific login route /login/qa-gym works for tenant users & rejects platform user without leak
    await page.goto('/login/qa-gym', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/Man & Machine QA Gym/i);
    await page.locator('input[type="email"]').fill(TEST_USERS.PLATFORM_OWNER.email);
    await page.locator('input[type="password"]').fill(TEST_USERS.PLATFORM_OWNER.password);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.locator('[role="alert"]')).toContainText(/invalid email or password/i);
    await expect(page.locator('[role="alert"]')).not.toContainText(/platform/i);

    await page.locator('input[type="email"]').fill(TEST_USERS.ADMIN.email);
    await page.locator('input[type="password"]').fill(TEST_USERS.ADMIN.password);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/admin\/(dashboard|onboarding)/);
    await expect(page.locator('body')).toContainText(/dashboard|overview|branch/i);

    // 6. Expired JWT in localStorage is rejected on protected routes
    await signOutAndVerifyBackBlocked();
    await page.evaluate(() => {
      const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
      const payload = btoa(JSON.stringify({ id: '000000000000000000000001', exp: Math.floor(Date.now() / 1000) - 60 }));
      localStorage.setItem('mm_auth_token', `${header}.${payload}.invalidsig`);
      localStorage.setItem('mm_auth_user', JSON.stringify({ id: '000000000000000000000001', role: 'ADMIN' }));
    });
    await page.goto('/admin/dashboard', { waitUntil: 'domcontentloaded' });
    await page.waitForURL((url) => url.pathname === '/login');

    // 7. Verify platform MFA challenge + recovery code flow via /login
    const platLogin = await request.post(`${API_URL}/auth/login`, {
      data: { email: TEST_USERS.PLATFORM_OWNER.email, password: TEST_USERS.PLATFORM_OWNER.password },
    });
    expect(platLogin.ok()).toBeTruthy();
    const { token: platTok } = await platLogin.json();

    const uniqueMfaEmail = `qa.mfa.${Date.now()}@manandmachine.test`;
    const stepUpToken = await issuePlatformStepUpToken(request, {
      token: platTok,
      action: 'PLATFORM_USER_PRIVILEGE_CHANGE',
      password: TEST_USERS.PLATFORM_OWNER.password,
    });
    const createPlatRes = await request.post(`${API_URL}/platform/users`, {
      headers: {
        Authorization: `Bearer ${platTok}`,
        'x-step-up-token': stepUpToken,
      },
      data: {
        name: 'QA MFA Admin',
        email: uniqueMfaEmail,
        password: 'QaPassword@123',
        role: 'PLATFORM_ADMIN',
        reason: 'QA automated MFA verification',
      },
    });
    expect(
      createPlatRes.ok(),
      `Platform user creation failed (${createPlatRes.status()}): ${await createPlatRes.text()}`
    ).toBeTruthy();

    const mfaUserLogin = await request.post(`${API_URL}/auth/login`, {
      data: { email: uniqueMfaEmail, password: 'QaPassword@123' },
    });
    const { token: mfaTok } = await mfaUserLogin.json();

    const enrollRes = await request.post(`${API_URL}/auth/mfa/enroll`, {
      headers: { Authorization: `Bearer ${mfaTok}` },
    });
    const enrollData = await enrollRes.json();
    expect(enrollRes.ok()).toBeTruthy();

    // Generate valid TOTP using Node crypto inside test
    const crypto = await import('node:crypto');
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0;
    let value = 0;
    const out: number[] = [];
    for (const ch of enrollData.secret.toUpperCase()) {
      const idx = alphabet.indexOf(ch);
      if (idx === -1) continue;
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        out.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    const keyBuf = Buffer.from(out);
    const counter = Math.floor(Date.now() / 1000 / 30);
    const cBuf = Buffer.alloc(8);
    cBuf.writeBigUInt64BE(BigInt(counter));
    const hmac = crypto.createHmac('sha1', keyBuf).update(cBuf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const totp = String(
      (((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff)) %
        1000000
    ).padStart(6, '0');

    const verifyEnroll = await request.post(`${API_URL}/auth/mfa/verify`, {
      headers: { Authorization: `Bearer ${mfaTok}` },
      data: { code: totp },
    });
    expect(verifyEnroll.ok()).toBeTruthy();

    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await page.locator('input[type="email"]').fill(uniqueMfaEmail);
    await page.locator('input[type="password"]').fill('QaPassword@123');
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.getByText(/Two-Factor Authentication Required/i)).toBeVisible();

    await page.getByLabel('6-digit authenticator code').fill(totp);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/platform\/dashboard/);
    await signOutAndVerifyBackBlocked();

    // Recovery code single-use via UI
    await page.locator('input[type="email"]').fill(uniqueMfaEmail);
    await page.locator('input[type="password"]').fill('QaPassword@123');
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.getByText(/Two-Factor Authentication Required/i)).toBeVisible();
    await page.getByRole('button', { name: /use recovery code/i }).click();
    await page.getByLabel('Recovery code').fill(enrollData.recoveryCodes[0]);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL(/\/platform\/dashboard/);
    await signOutAndVerifyBackBlocked();
  });
});
