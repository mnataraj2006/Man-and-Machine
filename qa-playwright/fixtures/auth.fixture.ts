import { test as base, expect, type Page, type APIRequestContext } from '@playwright/test';

export const API_URL =
  process.env.E2E_API_URL || `http://127.0.0.1:${process.env.QA_API_PORT || '5055'}/api`;

export const ADMS_BASE_URL = API_URL.replace(/\/api\/?$/, '');
export const ADMS_SECRET = process.env.ADMS_SHARED_SECRET || 'qa-adms-test-secret';

export const TEST_USERS = {
  ADMIN: {
    email: process.env.E2E_ADMIN_EMAIL || 'qa.admin@manandmachine.test',
    password: process.env.E2E_ADMIN_PASSWORD || 'QaPassword@123',
  },
  TRAINER: {
    email: process.env.E2E_TRAINER_EMAIL || 'qa.trainer@manandmachine.test',
    password: process.env.E2E_TRAINER_PASSWORD || 'QaPassword@123',
  },
  CLIENT: {
    email: process.env.E2E_CLIENT_EMAIL || 'qa.client@manandmachine.test',
    password: process.env.E2E_CLIENT_PASSWORD || 'QaPassword@123',
  },
  PLATFORM_OWNER: {
    email: process.env.E2E_PLATFORM_EMAIL || 'qa.platform@manandmachine.test',
    password: process.env.E2E_PLATFORM_PASSWORD || 'QaPassword@123',
  },
};

export interface PageTelemetry {
  pageErrors: string[];
  consoleErrors: string[];
  serverErrors: { url: string; status: number }[];
}

export function attachTelemetry(page: Page): PageTelemetry {
  const telemetry: PageTelemetry = {
    pageErrors: [],
    consoleErrors: [],
    serverErrors: [],
  };

  page.on('pageerror', (err) => {
    telemetry.pageErrors.push(err.message);
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore noisy third-party font/avatar/socket reconnect logs if any
      if (!text.includes('favicon.ico')) {
        telemetry.consoleErrors.push(text);
      }
    }
  });

  page.on('response', (res) => {
    if (res.url().includes('/api/') && res.status() >= 500) {
      telemetry.serverErrors.push({ url: res.url(), status: res.status() });
    }
  });

  return telemetry;
}

const authCache = new Map<keyof typeof TEST_USERS, { token: string; user: unknown }>();

async function getRoleSession(
  request: APIRequestContext,
  role: keyof typeof TEST_USERS,
  forceFresh = false
): Promise<{ token: string; user: unknown }> {
  const cached = !forceFresh ? authCache.get(role) : null;
  if (cached) return cached;

  const creds = TEST_USERS[role];
  const res = await request.post(`${API_URL}/auth/login`, {
    data: { email: creds.email, password: creds.password },
  });
  expect(res.ok(), `API login failed for ${role}: ${res.status()}`).toBeTruthy();
  const data = await res.json();
  expect(data.token).toBeTruthy();
  const session = { token: data.token as string, user: data.user };
  if (!forceFresh) {
    authCache.set(role, session);
  }
  return session;
}

export function invalidateRoleSession(role?: keyof typeof TEST_USERS): void {
  if (role) authCache.delete(role);
  else authCache.clear();
}

export async function loginViaApiAndHydrate(
  page: Page,
  request: APIRequestContext,
  role: keyof typeof TEST_USERS,
  forceFresh = false
): Promise<string> {
  const session = await getRoleSession(request, role, forceFresh);

  // Hydrate localStorage matching frontend/src/services/auth.js (mm_auth_token / mm_auth_user)
  await page.goto('/login', { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.evaluate(
    ({ token, user }) => {
      localStorage.setItem('mm_auth_token', token);
      localStorage.setItem('mm_auth_user', JSON.stringify(user));
    },
    session
  );
  return session.token;
}

export async function assertRouteHealthy(
  page: Page,
  routePath: string,
  telemetry: PageTelemetry
): Promise<void> {
  await page.goto(routePath, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.body.innerText.trim().length > 10, { timeout: 10_000 });
  const bodyText = await page.locator('body').innerText();
  expect(bodyText.trim().length, `Blank page rendered at ${routePath}`).toBeGreaterThan(10);
  expect(telemetry.pageErrors, `Uncaught JS errors at ${routePath}`).toEqual([]);
  expect(telemetry.serverErrors, `5xx API errors at ${routePath}`).toEqual([]);
}

type RoleFixtures = {
  adminPage: Page;
  trainerPage: Page;
  clientPage: Page;
  adminToken: string;
  trainerToken: string;
  clientToken: string;
};

export const test = base.extend<RoleFixtures>({
  adminPage: async ({ browser, request }, use) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await loginViaApiAndHydrate(page, request, 'ADMIN');
    await use(page);
    await context.close();
  },
  trainerPage: async ({ browser, request }, use) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await loginViaApiAndHydrate(page, request, 'TRAINER');
    await use(page);
    await context.close();
  },
  clientPage: async ({ browser, request }, use) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await loginViaApiAndHydrate(page, request, 'CLIENT');
    await use(page);
    await context.close();
  },
  adminToken: async ({ request }, use) => {
    const { token } = await getRoleSession(request, 'ADMIN');
    await use(token);
  },
  trainerToken: async ({ request }, use) => {
    const { token } = await getRoleSession(request, 'TRAINER');
    await use(token);
  },
  clientToken: async ({ request }, use) => {
    const { token } = await getRoleSession(request, 'CLIENT');
    await use(token);
  },
});

export { expect };
