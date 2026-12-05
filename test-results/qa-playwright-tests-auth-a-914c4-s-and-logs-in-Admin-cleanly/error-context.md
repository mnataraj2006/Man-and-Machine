# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: qa-playwright\tests\auth\auth.spec.ts >> Authentication & Public Pages >> Login form validates invalid credentials and logs in Admin cleanly
- Location: qa-playwright\tests\auth\auth.spec.ts:15:3

# Error details

```
Error: page.goto: Protocol error (Page.navigate): Cannot navigate to invalid URL
Call log:
  - navigating to "/login", waiting until "domcontentloaded"

```

# Test source

```ts
  1   | import { test, expect, attachTelemetry, assertRouteHealthy, TEST_USERS, API_URL } from '../../fixtures/auth.fixture';
  2   | 
  3   | test.describe('Authentication & Public Pages', () => {
  4   |   test('Public landing page loads with key sections, pricing, CTAs and zero JS/API errors', async ({ page }) => {
  5   |     const telemetry = attachTelemetry(page);
  6   |     await assertRouteHealthy(page, '/', telemetry);
  7   |     await expect(page.locator('header')).toBeVisible();
  8   |     await expect(page.locator('footer')).toBeVisible();
  9   |     await expect(page.getByRole('button', { name: /start your gym/i }).first()).toBeVisible();
  10  |     await expect(page.getByRole('button', { name: /sign in/i }).first()).toBeVisible();
  11  |     await expect(page.locator('#pricing')).toBeVisible();
  12  |     expect(telemetry.consoleErrors).toEqual([]);
  13  |   });
  14  | 
  15  |   test('Login form validates invalid credentials and logs in Admin cleanly', async ({ page }) => {
  16  |     const telemetry = attachTelemetry(page);
> 17  |     await page.goto('/login', { waitUntil: 'domcontentloaded' });
      |                ^ Error: page.goto: Protocol error (Page.navigate): Cannot navigate to invalid URL
  18  | 
  19  |     await page.locator('input[type="email"]').fill('nonexistent@manandmachine.test');
  20  |     await page.locator('input[type="password"]').fill('WrongPassword@123');
  21  |     await page.getByRole('button', { name: /sign in/i }).click();
  22  |     await expect(page.locator('body')).toContainText(/invalid|incorrect|not found|failed/i);
  23  | 
  24  |     await page.locator('input[type="email"]').fill(TEST_USERS.ADMIN.email);
  25  |     await page.locator('input[type="password"]').fill(TEST_USERS.ADMIN.password);
  26  |     await page.getByRole('button', { name: /sign in/i }).click();
  27  | 
  28  |     await page.waitForURL(/\/admin/);
  29  |     await expect(page.locator('body')).toContainText(/dashboard|overview|branch/i);
  30  |     expect(telemetry.pageErrors).toEqual([]);
  31  |   });
  32  | 
  33  |   test('Signup, Forgot Password, and invalid Activation/Reset token pages render gracefully', async ({ page }) => {
  34  |     const telemetry = attachTelemetry(page);
  35  | 
  36  |     await assertRouteHealthy(page, '/signup', telemetry);
  37  |     await expect(page.locator('body')).toContainText(/register your gym/i);
  38  |     await expect(page.locator('body')).toContainText(/join your gym/i);
  39  | 
  40  |     await assertRouteHealthy(page, '/register-member', telemetry);
  41  |     await expect(page.locator('body')).toContainText(/find your gym/i);
  42  | 
  43  |     await assertRouteHealthy(page, '/forgot-password', telemetry);
  44  |     await expect(page.locator('input[type="email"]')).toBeVisible();
  45  | 
  46  |     await page.goto('/activate-account/invalid-qa-token-123', { waitUntil: 'domcontentloaded' });
  47  |     await page.waitForTimeout(500);
  48  |     await expect(page.locator('body')).toContainText(/invalid|expired|activation/i);
  49  | 
  50  |     await page.goto('/reset-password/invalid-qa-token-123', { waitUntil: 'domcontentloaded' });
  51  |     await page.waitForTimeout(500);
  52  |     await expect(page.locator('body')).toContainText(/invalid|expired|reset/i);
  53  | 
  54  |     expect(telemetry.pageErrors).toEqual([]);
  55  |   });
  56  | 
  57  |   test('Unauthenticated users are redirected to /login from protected routes and /platform/login', async ({ page }) => {
  58  |     for (const protectedPath of [
  59  |       '/admin/dashboard',
  60  |       '/client/dashboard',
  61  |       '/trainer/dashboard',
  62  |       '/account',
  63  |       '/platform/dashboard',
  64  |       '/platform/login',
  65  |     ]) {
  66  |       await page.goto(protectedPath, { waitUntil: 'domcontentloaded' });
  67  |       await page.waitForURL((url) => url.pathname === '/login');
  68  |     }
  69  |   });
  70  | 
  71  |   test('Unified /login authenticates Platform Owner, Trainer, and Client without role selector and handles logout back-nav', async ({
  72  |     page,
  73  |     request,
  74  |   }) => {
  75  |     test.setTimeout(90_000);
  76  | 
  77  |     const signOutAndVerifyBackBlocked = async () => {
  78  |       await page.waitForLoadState('domcontentloaded');
  79  |       const visibleSignOut = page.locator('button:visible', { hasText: /log out|sign out/i });
  80  |       if ((await visibleSignOut.count()) === 0) {
  81  |         const menuBtn = page.getByRole('button', { name: /open navigation menu/i }).first();
  82  |         if (await menuBtn.isVisible().catch(() => false)) {
  83  |           await menuBtn.click();
  84  |           await page.locator('[role="dialog"] button', { hasText: /log out|sign out/i }).first().click();
  85  |         } else {
  86  |           await visibleSignOut.first().click();
  87  |         }
  88  |       } else {
  89  |         await visibleSignOut.first().click();
  90  |       }
  91  |       await page.waitForURL((url) => url.pathname === '/login');
  92  |       await expect(page.getByRole('heading', { name: /Sign In to Your Account/i })).toBeVisible();
  93  |       await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
  94  |       await expect(page).toHaveURL(/\/login(\/[a-z0-9-]+)?$/);
  95  |       await page.goto('/login', { waitUntil: 'domcontentloaded' });
  96  |       await expect(page.getByRole('heading', { name: /Sign In to Your Account/i })).toBeVisible();
  97  |     };
  98  | 
  99  |     // 1. No role selector or separate platform login button on /login
  100 |     await page.goto('/login', { waitUntil: 'domcontentloaded' });
  101 |     await expect(page.locator('select')).toHaveCount(0);
  102 |     await expect(page.getByRole('button', { name: /platform/i })).toHaveCount(0);
  103 | 
  104 |     // 2. Platform Owner login via unified /login -> /platform/dashboard
  105 |     await page.locator('input[type="email"]').fill(TEST_USERS.PLATFORM_OWNER.email);
  106 |     await page.locator('input[type="password"]').fill(TEST_USERS.PLATFORM_OWNER.password);
  107 |     await page.getByRole('button', { name: /sign in/i }).click();
  108 |     await page.waitForURL(/\/platform\/dashboard/);
  109 |     await expect(page.locator('body')).toContainText(/Platform Overview/i);
  110 | 
  111 |     // Authenticated platform user visiting /platform/login redirects to /platform/dashboard
  112 |     await page.goto('/platform/login', { waitUntil: 'domcontentloaded' });
  113 |     await page.waitForURL(/\/platform\/dashboard/);
  114 | 
  115 |     // Sign out -> /login and browser back cannot return to /platform/dashboard
  116 |     await signOutAndVerifyBackBlocked();
  117 | 
```