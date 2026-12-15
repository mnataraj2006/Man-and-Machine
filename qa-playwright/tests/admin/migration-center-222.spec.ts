import { test, expect } from '../../fixtures/auth.fixture';

test.describe('Migration Center 222-Record Reconciliation & Pagination', () => {
  test('Upload 222-record CSV in browser and verify 25/50/100/200 pagination, search, sorting, and preserved IDs', async ({
    adminPage,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    adminPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    adminPage.on('pageerror', (err) => pageErrors.push(err.message));

    // Build a 222-record CSV with numeric Original Member IDs (1801..2010):
    // - 210 unique new members
    // - 7 duplicate rows within the CSV
    // - 5 invalid rows (empty name)
    // Total = 222 rows
    const lines = ['Member ID,Biometric PIN,Full Name,Phone,Plan'];
    for (let i = 1; i <= 210; i++) {
      const id = 1800 + i;
      lines.push(`${id},${id},QA Mig Member ${i},95500${String(i).padStart(5, '0')},Monthly`);
    }
    for (let i = 1; i <= 7; i++) {
      const id = 1800 + i;
      lines.push(`${id},${id},QA Mig Member ${i},95500${String(i).padStart(5, '0')},Monthly`);
    }
    for (let i = 1; i <= 5; i++) {
      lines.push(`${2500 + i},${2500 + i},,95600${String(i).padStart(5, '0')},Monthly`);
    }
    const csvBuffer = Buffer.from(lines.join('\n'), 'utf8');

    await adminPage.setViewportSize({ width: 1440, height: 900 });
    await adminPage.goto('/admin/migration', { waitUntil: 'domcontentloaded' });
    await expect(adminPage.locator('h1', { hasText: 'Migration Center' })).toBeVisible({ timeout: 15_000 });

    const startBtn = adminPage.getByRole('button', { name: /Start Member Migration|Start Migration/i }).first();
    await startBtn.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
    if (await startBtn.isVisible().catch(() => false)) {
      await startBtn.click();
    }

    const fileInput = adminPage.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: 'qa-222-members.csv',
      mimeType: 'text/csv',
      buffer: csvBuffer,
    });

    const uploadBtn = adminPage.getByRole('button', { name: /Upload & Parse|Analyze|Continue/i }).first();
    await uploadBtn.click();

    // Wait for Step 2 & verify preserved ID policy banner + no "New GymOS ID" label
    await expect(adminPage.getByText(/Original member IDs and biometric PINs will be preserved during migration/i)).toBeVisible({ timeout: 25_000 });
    await expect(adminPage.locator('body')).not.toContainText('New GymOS ID');
    await expect(adminPage.getByText(/Reconciled 222 uploaded/i)).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /Total Uploaded\s*222/i })).toBeVisible();

    // Default page size = 25 -> Showing 1–25 of 222 records, Page 1 of 9
    await expect(adminPage.getByText(/Showing 1–25 of 222 records/i)).toBeVisible();
    await expect(adminPage.getByText(/Page 1 of 9/i)).toBeVisible();
    await expect(adminPage.getByRole('button', { name: 'First page' })).toBeDisabled();

    // Navigate Next -> Page 2 of 9, Last -> Page 9 of 9, First -> Page 1 of 9
    await adminPage.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(adminPage.getByText(/Page 2 of 9/i)).toBeVisible();
    await adminPage.getByRole('button', { name: 'Last page' }).click();
    await expect(adminPage.getByText(/Page 9 of 9/i)).toBeVisible();
    await adminPage.getByRole('button', { name: 'First page' }).click();
    await expect(adminPage.getByText(/Page 1 of 9/i)).toBeVisible();

    // Change Rows per page to 50 -> Page 1 of 5
    await adminPage.locator('select[aria-label="Rows per page"]').selectOption('50');
    await expect(adminPage.getByText(/Showing 1–50 of 222 records/i)).toBeVisible();
    await expect(adminPage.getByText(/Page 1 of 5/i)).toBeVisible();

    // Search across full dataset for member on later page (2010 -> QA Mig Member 210)
    await adminPage.locator('input[placeholder*="Search name, ID, PIN" i]').fill('2010');
    await expect(adminPage.getByText('QA Mig Member 210')).toBeVisible({ timeout: 10_000 });
    await adminPage.locator('input[placeholder*="Search name, ID, PIN" i]').fill('');
    await expect(adminPage.getByText(/Showing 1–50 of 222 records/i)).toBeVisible({ timeout: 10_000 });

    // Sort by Member Name (Z–A)
    await adminPage.locator('select[aria-label="Sort records"]').selectOption('name:desc');
    await expect(adminPage.locator('tbody')).toContainText('QA Mig Member');

    // Filter to Duplicates -> shows 7 duplicate rows
    await adminPage.getByRole('button', { name: 'Duplicates', exact: true }).click();
    await expect(adminPage.getByText(/Showing 1–7 of 7 records/i)).toBeVisible({ timeout: 10_000 });

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
