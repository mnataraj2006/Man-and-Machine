# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: qa-playwright\tests\auth\auth.spec.ts >> Authentication & Public Pages >> Signup, Forgot Password, and invalid Activation/Reset token pages render gracefully
- Location: qa-playwright\tests\auth\auth.spec.ts:33:3

# Error details

```
Error: page.goto: Protocol error (Page.navigate): Cannot navigate to invalid URL
Call log:
  - navigating to "/signup", waiting until "domcontentloaded"

```

# Test source

```ts
  18  |   CLIENT: {
  19  |     email: process.env.E2E_CLIENT_EMAIL || 'qa.client@manandmachine.test',
  20  |     password: process.env.E2E_CLIENT_PASSWORD || 'QaPassword@123',
  21  |   },
  22  |   PLATFORM_OWNER: {
  23  |     email: process.env.E2E_PLATFORM_EMAIL || 'qa.platform@manandmachine.test',
  24  |     password: process.env.E2E_PLATFORM_PASSWORD || 'QaPassword@123',
  25  |   },
  26  | };
  27  | 
  28  | export interface PageTelemetry {
  29  |   pageErrors: string[];
  30  |   consoleErrors: string[];
  31  |   serverErrors: { url: string; status: number }[];
  32  | }
  33  | 
  34  | export function attachTelemetry(page: Page): PageTelemetry {
  35  |   const telemetry: PageTelemetry = {
  36  |     pageErrors: [],
  37  |     consoleErrors: [],
  38  |     serverErrors: [],
  39  |   };
  40  | 
  41  |   page.on('pageerror', (err) => {
  42  |     telemetry.pageErrors.push(err.message);
  43  |   });
  44  | 
  45  |   page.on('console', (msg) => {
  46  |     if (msg.type() === 'error') {
  47  |       const text = msg.text();
  48  |       // Ignore noisy third-party font/avatar/socket reconnect logs if any
  49  |       if (!text.includes('favicon.ico')) {
  50  |         telemetry.consoleErrors.push(text);
  51  |       }
  52  |     }
  53  |   });
  54  | 
  55  |   page.on('response', (res) => {
  56  |     if (res.url().includes('/api/') && res.status() >= 500) {
  57  |       telemetry.serverErrors.push({ url: res.url(), status: res.status() });
  58  |     }
  59  |   });
  60  | 
  61  |   return telemetry;
  62  | }
  63  | 
  64  | const authCache = new Map<keyof typeof TEST_USERS, { token: string; user: unknown }>();
  65  | 
  66  | async function getRoleSession(
  67  |   request: APIRequestContext,
  68  |   role: keyof typeof TEST_USERS,
  69  |   forceFresh = false
  70  | ): Promise<{ token: string; user: unknown }> {
  71  |   const cached = !forceFresh ? authCache.get(role) : null;
  72  |   if (cached) return cached;
  73  | 
  74  |   const creds = TEST_USERS[role];
  75  |   const res = await request.post(`${API_URL}/auth/login`, {
  76  |     data: { email: creds.email, password: creds.password },
  77  |   });
  78  |   expect(res.ok(), `API login failed for ${role}: ${res.status()}`).toBeTruthy();
  79  |   const data = await res.json();
  80  |   expect(data.token).toBeTruthy();
  81  |   const session = { token: data.token as string, user: data.user };
  82  |   if (!forceFresh) {
  83  |     authCache.set(role, session);
  84  |   }
  85  |   return session;
  86  | }
  87  | 
  88  | export function invalidateRoleSession(role?: keyof typeof TEST_USERS): void {
  89  |   if (role) authCache.delete(role);
  90  |   else authCache.clear();
  91  | }
  92  | 
  93  | export async function loginViaApiAndHydrate(
  94  |   page: Page,
  95  |   request: APIRequestContext,
  96  |   role: keyof typeof TEST_USERS,
  97  |   forceFresh = false
  98  | ): Promise<string> {
  99  |   const session = await getRoleSession(request, role, forceFresh);
  100 | 
  101 |   // Hydrate localStorage matching frontend/src/services/auth.js (mm_auth_token / mm_auth_user)
  102 |   await page.goto('/login', { waitUntil: 'load' });
  103 |   await page.evaluate(
  104 |     ({ token, user }) => {
  105 |       localStorage.setItem('mm_auth_token', token);
  106 |       localStorage.setItem('mm_auth_user', JSON.stringify(user));
  107 |     },
  108 |     session
  109 |   );
  110 |   return session.token;
  111 | }
  112 | 
  113 | export async function assertRouteHealthy(
  114 |   page: Page,
  115 |   routePath: string,
  116 |   telemetry: PageTelemetry
  117 | ): Promise<void> {
> 118 |   await page.goto(routePath, { waitUntil: 'domcontentloaded' });
      |              ^ Error: page.goto: Protocol error (Page.navigate): Cannot navigate to invalid URL
  119 |   await page.waitForFunction(() => document.body.innerText.trim().length > 10, { timeout: 10_000 });
  120 |   const bodyText = await page.locator('body').innerText();
  121 |   expect(bodyText.trim().length, `Blank page rendered at ${routePath}`).toBeGreaterThan(10);
  122 |   expect(telemetry.pageErrors, `Uncaught JS errors at ${routePath}`).toEqual([]);
  123 |   expect(telemetry.serverErrors, `5xx API errors at ${routePath}`).toEqual([]);
  124 | }
  125 | 
  126 | type RoleFixtures = {
  127 |   adminPage: Page;
  128 |   trainerPage: Page;
  129 |   clientPage: Page;
  130 |   adminToken: string;
  131 |   trainerToken: string;
  132 |   clientToken: string;
  133 | };
  134 | 
  135 | export const test = base.extend<RoleFixtures>({
  136 |   adminPage: async ({ browser, request }, use) => {
  137 |     const context = await browser.newContext();
  138 |     const page = await context.newPage();
  139 |     await loginViaApiAndHydrate(page, request, 'ADMIN');
  140 |     await use(page);
  141 |     await context.close();
  142 |   },
  143 |   trainerPage: async ({ browser, request }, use) => {
  144 |     const context = await browser.newContext();
  145 |     const page = await context.newPage();
  146 |     await loginViaApiAndHydrate(page, request, 'TRAINER');
  147 |     await use(page);
  148 |     await context.close();
  149 |   },
  150 |   clientPage: async ({ browser, request }, use) => {
  151 |     const context = await browser.newContext();
  152 |     const page = await context.newPage();
  153 |     await loginViaApiAndHydrate(page, request, 'CLIENT');
  154 |     await use(page);
  155 |     await context.close();
  156 |   },
  157 |   adminToken: async ({ request }, use) => {
  158 |     const { token } = await getRoleSession(request, 'ADMIN');
  159 |     await use(token);
  160 |   },
  161 |   trainerToken: async ({ request }, use) => {
  162 |     const { token } = await getRoleSession(request, 'TRAINER');
  163 |     await use(token);
  164 |   },
  165 |   clientToken: async ({ request }, use) => {
  166 |     const { token } = await getRoleSession(request, 'CLIENT');
  167 |     await use(token);
  168 |   },
  169 | });
  170 | 
  171 | export { expect };
  172 | 
```