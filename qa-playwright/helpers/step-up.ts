import { expect, type Page, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../fixtures/auth.fixture';

export interface StepUpParams {
  token: string;
  action: string;
  password: string;
  targetId?: string;
  mfaCode?: string;
  recoveryCode?: string;
}

/**
 * Requests a legitimate, short-lived step-up authorization token from
 * POST /api/platform/auth/step-up for high-risk Platform Control Center actions.
 */
export async function issuePlatformStepUpToken(
  request: APIRequestContext,
  params: StepUpParams
): Promise<string> {
  const res = await request.post(`${API_URL}/platform/auth/step-up`, {
    headers: { Authorization: `Bearer ${params.token}` },
    data: {
      action: params.action,
      targetId: params.targetId || '',
      password: params.password,
      ...(params.mfaCode ? { mfaCode: params.mfaCode } : {}),
      ...(params.recoveryCode ? { recoveryCode: params.recoveryCode } : {}),
    },
  });
  const bodyText = await res.text();
  expect(
    res.ok(),
    `Step-up auth failed for action=${params.action} (status=${res.status()}): ${bodyText}`
  ).toBeTruthy();
  const data = JSON.parse(bodyText);
  expect(data.stepUpToken, 'Missing stepUpToken in step-up response').toBeTruthy();
  return data.stepUpToken as string;
}

/**
 * Completes the UI Step-Up Auth modal if prompted after a high-risk Platform action.
 * Uses the real backend verification dialog — never bypasses authentication.
 */
export async function completeStepUpIfPrompted(page: Page, password: string): Promise<void> {
  const modal = page.getByRole('dialog', { name: /Additional Verification Required/i });
  const appeared = await modal.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true).catch(() => false);
  if (!appeared) return;
  await modal.locator('#step-up-input').fill(password);
  await modal.locator('button[type="submit"]').click();
  await expect(modal).toBeHidden({ timeout: 10_000 });
}
