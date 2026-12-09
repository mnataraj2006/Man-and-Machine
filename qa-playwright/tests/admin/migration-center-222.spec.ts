import { test, expect, API_URL } from '../../fixtures/auth.fixture';

test.describe('Migration Center 222-Record Reconciliation & Pagination', () => {
  test('Upload 222-record CSV in browser and verify full reconciliation without 200-row truncation', async ({
    adminPage,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    adminPage.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    adminPage.on('pageerror', (err) => pageErrors.push(err.message));

    // Build a 222-record CSV:
    // - 210 unique new members
    // - 7 duplicate rows within the CSV
    // - 5 invalid rows (empty name)
    // Total = 222 rows
    const lines = ['Member ID,Full Name,Phone,Plan'];
    for (let i = 1; i <= 210; i++) {
      lines.push(`MIG-${i},QA Mig Member ${i},95500${String(i).padStart(5, '0')},Monthly`);
    }
    for (let i = 1; i <= 7; i++) {
      lines.push(`MIG-${i},QA Mig Member ${i},95500${String(i).padStart(5, '0')},Monthly`);
    }
    for (let i = 1; i <= 5; i++) {
      lines.push(`INV-${i},,95600${String(i).padStart(5, '0')},Monthly`);
    }
    const csvBuffer = Buffer.from(lines.join('\n'), 'utf8');

    await adminPage.setViewportSize({ width: 1440, height: 900 });
    await adminPage.goto('/admin/migration', { waitUntil: 'domcontentloaded' });
    await expect(adminPage.locator('h1', { hasText: 'Migration Center' })).toBeVisible({ timeout: 15_000 });

    // Upload CSV on Step 1
    const fileInput = adminPage.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: 'qa-222-members.csv',
      mimeType: 'text/csv',
      buffer: csvBuffer,
    });

    const uploadBtn = adminPage.getByRole('button', { name: /Upload & Parse|Analyze|Continue/i }).first();
    await uploadBtn.click();

    // Wait for Step 2 (Member Preview & Reconciliation)
    await expect(adminPage.getByText(/Reconciled 222 uploaded/i)).toBeVisible({ timeout: 25_000 });
    await expect(adminPage.getByRole('button', { name: /Total Uploaded\s*222/i })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /New Members\s*210/i })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /Duplicate Rows\s*7/i })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /Invalid Records\s*5/i })).toBeVisible();

    // Verify pagination shows Page 1 of 5 (50 rows per page, 222 total)
    await expect(adminPage.getByText(/Page 1 of 5 \(222 records\)/i)).toBeVisible();
    await adminPage.getByRole('button', { name: 'Next' }).click();
    await expect(adminPage.getByText(/Page 2 of 5 \(222 records\)/i)).toBeVisible();

    // Filter to Duplicates -> shows 7 duplicate rows
    await adminPage.getByRole('button', { name: 'Duplicates', exact: true }).click();
    await expect(adminPage.getByText(/Showing 7 of 7/i)).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
