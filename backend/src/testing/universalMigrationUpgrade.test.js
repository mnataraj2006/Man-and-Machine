const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ExcelJS = require('exceljs');
const {
  parseMigrationFile,
  parseFlexibleDate,
  normalizePhone,
  normalizeGender,
  normalizePlanName,
} = require('../services/migrationParserService');
const { suggestColumnMappings } = require('../services/migrationColumnMapperService');
const {
  applyMappingToRow,
  validateNormalizedRow,
} = require('../services/migrationReconciliationService');

test('1. Intelligent header-row detection handles title rows, merged cells, blank rows, and summary footers', async () => {
  const wb = new ExcelJS.Workbook();
  const ws1 = wb.addWorksheet('Cover');
  ws1.addRow(['Exported from Legacy Gym Software']);
  const ws2 = wb.addWorksheet('Members');
  ws2.addRow(['GymOS Competitor — Active Members Report']);
  ws2.mergeCells('A1:J1');
  ws2.addRow([]); // blank row 2
  ws2.addRow([
    'MEMBER ID',
    'MEMBER NAME',
    'GENDER',
    'CONTACT',
    'GROUP',
    'MEMBERSHIP',
    'START DATE',
    'END DATE',
    'TRAINER',
    'REMARK',
  ]);
  ws2.addRow(['1001', 'Aarav Demo', 'M', '9876543210', 'Morning', 'PERSONAL TRAINING  1 MONTH', '04-Dec-2026', '04-Jan-2027', 'Coach Raj', 'Migrated']);
  ws2.addRow(['1002', 'Meera Demo', 'Female', '+91 9876500001', 'Evening', 'WEIGHT TRAINING 1 MONTH', '15/11/2026', '15/12/2026', '', '']);
  ws2.addRow(['Number of records: 2']);

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const parsed = await parseMigrationFile({
    buffer: buf,
    originalName: 'anonymized-export.xlsx',
    sheetName: 'Members',
    category: 'MEMBERS',
  });

  assert.equal(parsed.selectedSheet, 'Members');
  assert.equal(parsed.detectedHeaderRow, 3);
  assert.equal(parsed.headerConfidence, 'HIGH');
  assert.equal(parsed.headers.length, 10);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.skippedSummaryRows.length, 1);

  const mapping = suggestColumnMappings({
    category: 'MEMBERS',
    headers: parsed.headers,
    sampleRows: parsed.rows,
  });
  assert.equal(mapping.mappedCount, 10);
  assert.equal(mapping.hasBiometricPinColumn, false);
  assert.equal(mapping.missingRequired.length, 0);

  const norm1 = applyMappingToRow({ rawRow: parsed.rows[0], mapping: mapping.mappings, category: 'MEMBERS' });
  assert.equal(norm1.legacyMemberId, '1001');
  assert.equal(norm1.gender, 'MALE');
  assert.equal(norm1.planName, 'PERSONAL TRAINING 1 MONTH');
  assert.ok(norm1.startDate instanceof Date);
  assert.ok(norm1.expiryDate instanceof Date);
  assert.deepEqual(validateNormalizedRow({ category: 'MEMBERS', normalized: norm1 }), []);
});

test('2. Universal column mapper recognizes competing platform aliases without false positives', () => {
  const headers = [
    'CLIENT ID',
    'FULL NAME',
    'MOBILE NUMBER',
    'PACKAGE',
    'ACTIVATION DATE',
    'VALID UNTIL',
    'BIO ID',
    'CUSTOM TAG',
  ];
  const mapping = suggestColumnMappings({ category: 'MEMBERS', headers, sampleRows: [] });
  assert.equal(mapping.mappings['CLIENT ID'], 'legacyMemberId');
  assert.equal(mapping.mappings['FULL NAME'], 'fullName');
  assert.equal(mapping.mappings['MOBILE NUMBER'], 'phone');
  assert.equal(mapping.mappings['PACKAGE'], 'planName');
  assert.equal(mapping.mappings['ACTIVATION DATE'], 'startDate');
  assert.equal(mapping.mappings['VALID UNTIL'], 'expiryDate');
  assert.equal(mapping.mappings['BIO ID'], 'biometricPin');
  assert.equal(mapping.mappings['CUSTOM TAG'], '__IGNORE__');
  assert.equal(mapping.hasBiometricPinColumn, true);
});

test('3. Date, phone, gender, and plan normalization handle all required formats', () => {
  assert.ok(parseFlexibleDate('04-Dec-2026') instanceof Date);
  assert.ok(parseFlexibleDate('15-11-2026', 'DD/MM/YYYY') instanceof Date);
  assert.ok(parseFlexibleDate('2026-12-07') instanceof Date);
  assert.ok(parseFlexibleDate(46360) instanceof Date); // Excel serial date

  assert.equal(normalizePhone('+91 98765-43210'), '9876543210');
  assert.equal(normalizePhone('+1 415-555-0199'), '+14155550199');
  assert.equal(normalizePhone('09876543210'), '9876543210');

  assert.equal(normalizeGender('M'), 'MALE');
  assert.equal(normalizeGender('Female'), 'FEMALE');
  assert.equal(normalizeGender(''), '');

  assert.equal(normalizePlanName('  PERSONAL   TRAINING  1   MONTH '), 'PERSONAL TRAINING 1 MONTH');
});

test('4. Large dataset (1,200 rows) parses and maps quickly without blocking', async () => {
  const lines = ['Report Title: Large Gym Export', 'MEMBER ID,MEMBER NAME,CONTACT,MEMBERSHIP,START DATE,END DATE'];
  for (let i = 1; i <= 1200; i += 1) {
    lines.push(`MEM-${i},Member ${i},98765${String(i).padStart(5, '0')},FITNESS 12M,01-Dec-2026,01-Dec-2027`);
  }
  lines.push('Total: 1200');
  const buf = Buffer.from(lines.join('\n'), 'utf8');
  const parsed = await parseMigrationFile({ buffer: buf, originalName: 'large-export.csv', category: 'MEMBERS' });
  assert.equal(parsed.detectedHeaderRow, 2);
  assert.equal(parsed.rows.length, 1200);
  assert.equal(parsed.skippedSummaryRows.length, 1);
});

test('5. Real-world Active Members.xlsx compatibility verification (local non-committed fixture)', async (t) => {
  const realPath = 'C:/Users/DELL/Downloads/Active Members.xlsx';
  if (!fs.existsSync(realPath)) {
    t.skip('Local Active Members.xlsx fixture not present');
    return;
  }
  const buf = fs.readFileSync(realPath);
  const parsed = await parseMigrationFile({ buffer: buf, originalName: 'Active Members.xlsx', category: 'MEMBERS' });
  assert.equal(parsed.detectedHeaderRow, 2);
  assert.equal(parsed.headers.length, 10);
  assert.equal(parsed.rows.length, 222);

  const mapping = suggestColumnMappings({ category: 'MEMBERS', headers: parsed.headers, sampleRows: parsed.rows.slice(0, 3) });
  assert.equal(mapping.mappedCount, 10);
  assert.equal(mapping.hasBiometricPinColumn, false);
  assert.equal(mapping.missingRequired.length, 0);

  const planCounts = new Map();
  const seenIds = new Set();
  let duplicateIds = 0;
  let validStarts = 0;
  let validEnds = 0;
  let validPhones = 0;
  let validForMemberOnly = 0;

  for (const row of parsed.rows) {
    const norm = applyMappingToRow({ rawRow: row, mapping: mapping.mappings, category: 'MEMBERS' });
    if (seenIds.has(norm.legacyMemberId)) duplicateIds += 1;
    else seenIds.add(norm.legacyMemberId);

    if (norm.startDate instanceof Date) validStarts += 1;
    if (norm.expiryDate instanceof Date) validEnds += 1;
    if (norm.phone) validPhones += 1;
    if (norm.planName) planCounts.set(norm.planName, (planCounts.get(norm.planName) || 0) + 1);

    const errs = validateNormalizedRow({ category: 'MEMBERS', normalized: norm });
    if (errs.length === 0) validForMemberOnly += 1;
  }

  assert.equal(duplicateIds, 0);
  assert.equal(validStarts, 222);
  assert.equal(validEnds, 222);
  assert.equal(validPhones, 222);
  assert.equal(validForMemberOnly, 222);
  assert.equal(planCounts.size, 5);
  assert.equal(planCounts.get('WEIGHT TRAINING 1 MONTH'), 184);
  assert.equal(planCounts.get('WEIGHT TRAINING 6 MONTH'), 16);
  assert.equal(planCounts.get('FITNESS 12M'), 14);
  assert.equal(planCounts.get('WEIGHT TRAINING 3 MONTH'), 7);
  assert.equal(planCounts.get('PERSONAL TRAINING 1 MONTH'), 1);
});
