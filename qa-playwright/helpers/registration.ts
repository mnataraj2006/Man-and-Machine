import { expect, type Page, type Locator } from '@playwright/test';

/**
 * Shared helpers for the redesigned "Register New Member" modal.
 * Uses semantic role/label locators rather than brittle styling selectors.
 */

export async function openRegisterMemberModal(page: Page): Promise<Locator> {
  const addBtn = page
    .getByRole('button', { name: /add\s+(member|client)|new\s+(member|client)/i })
    .first();
  await expect(addBtn).toBeVisible({ timeout: 15_000 });
  await addBtn.click();

  const dialog = page.getByRole('dialog', { name: /register new member/i });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  return dialog;
}

export function getRegisterSubmitButton(dialog: Locator): Locator {
  return dialog.getByRole('button', {
    name: /register member|register & activate membership|register with outstanding balance|record .+ & register|confirm .+ cash & register/i,
  });
}

export async function setAssignMembershipNow(dialog: Locator, checked: boolean): Promise<void> {
  const toggle = dialog.getByLabel(/assign membership now/i);
  if (await toggle.isVisible().catch(() => false)) {
    const isChecked = await toggle.isChecked();
    if (isChecked !== checked) {
      if (checked) await toggle.check();
      else await toggle.uncheck();
    }
  }
}
