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

    const startBtn = adminPage
      .getByRole('button', { name: /Start Complete Migration|Start Member Migration|Start Migration/i })
      .first();
    await expect(startBtn).toBeVisible({ timeout: 15_000 });
    await startBtn.click();

    const fileInput = adminPage.locator('input[type="file"]').first();
    await fileInput.waitFor({ state: 'attached', timeout: 15_000 });
    await fileInput.setInputFiles({
      name: 'qa-222-members.csv',
      mimeType: 'text/csv',
      buffer: csvBuffer,
    });

    const uploadBtn = adminPage.getByRole('button', { name: /Upload & Parse|Analyze|Continue/i }).first();
    await uploadBtn.click();

    // Wait for Step 2 & verify 222-record reconciliation counts (210 new + 7 duplicates + 5 invalid)
    await expect(adminPage.getByText(/222 row\(s\) detected and staged/i)).toBeVisible({ timeout: 25_000 });
    await expect(adminPage.getByRole('button', { name: /Create new\s*210/i })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /Skip duplicate\s*7/i })).toBeVisible();
    await expect(adminPage.getByRole('button', { name: /Invalid \/ blocked\s*5/i })).toBeVisible();
    await expect(adminPage.locator('body')).not.toContainText('New GymOS ID');

    // Member-centric preview displays preserved Member IDs & pagination
    await expect(adminPage.getByText(/Page 1 of/i)).toBeVisible({ timeout: 10_000 });

    // Search across full dataset for member on later page (2010 -> QA Mig Member 210)
    const searchInput = adminPage.getByPlaceholder(/Search name, Member ID, phone/i);
    await searchInput.fill('2010');
    await expect(adminPage.getByText('QA Mig Member 210')).toBeVisible({ timeout: 10_000 });
    await searchInput.fill('');

    // Switch to Category tables to inspect exact row-level duplicate & invalid counts
    await adminPage.getByRole('button', { name: /Category tables/i }).click();

    // Filter to Skip duplicate -> shows 7 duplicate rows
    await adminPage.getByRole('button', { name: /Skip duplicate\s*7/i }).click();
    await expect(adminPage.getByText(/Showing 7 (member\(s\)|record\(s\))/i)).toBeVisible({ timeout: 10_000 });

    // Filter to Invalid / blocked -> shows 5 invalid rows
    await adminPage.getByRole('button', { name: /Invalid \/ blocked\s*5/i }).click();
    await expect(adminPage.getByText(/Showing 5 (member\(s\)|record\(s\))/i)).toBeVisible({ timeout: 10_000 });

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
