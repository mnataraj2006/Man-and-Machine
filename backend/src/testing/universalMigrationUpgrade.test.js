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

  // Also verify MEMBERSHIPS category maps all 10 columns identically (never 4/10)
  const msMapping = suggestColumnMappings({ category: 'MEMBERSHIPS', headers: parsed.headers, sampleRows: parsed.rows.slice(0, 3) });
  assert.equal(msMapping.mappedCount, 10);
  assert.equal(msMapping.mappings['MEMBER ID'], 'legacyMemberId');
  assert.equal(msMapping.mappings['MEMBER NAME'], 'fullName');
  assert.equal(msMapping.mappings.GENDER, 'gender');
  assert.equal(msMapping.mappings.CONTACT, 'phone');
  assert.equal(msMapping.mappings.GROUP, 'group');
  assert.equal(msMapping.mappings.MEMBERSHIP, 'planName');
  assert.equal(msMapping.mappings['START DATE'], 'startDate');
  assert.equal(msMapping.mappings['END DATE'], 'expiryDate');
  assert.equal(msMapping.mappings.TRAINER, 'trainerName');
  assert.equal(msMapping.mappings.REMARK, 'remark');
});

test('6. Isolated MongoDB end-to-end persistence, idempotency, and rollback for Active Members.xlsx', async (t) => {
  const realPath = 'C:/Users/DELL/Downloads/Active Members.xlsx';
  if (!fs.existsSync(realPath)) {
    t.skip('Local Active Members.xlsx fixture not present');
    return;
  }
  const mongoose = require('mongoose');
  const { MongoMemoryServer } = require('mongodb-memory-server');
  const Tenant = require('../models/Tenant');
  const Branch = require('../models/Branch');
  const BiometricDevice = require('../models/BiometricDevice');
  const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
  const BiometricDeviceSyncJob = require('../models/BiometricDeviceSyncJob');
  const ClientSequence = require('../models/ClientSequence');
  const ClientProfile = require('../models/ClientProfile');
  const Membership = require('../models/Membership');
  const MembershipPlan = require('../models/MembershipPlan');
  const Payment = require('../models/Payment');
  const MigrationSession = require('../models/MigrationSession');
  const { stageAndReconcileSourceRows } = require('../services/migrationReconciliationService');
  const {
    generateMigrationPreview,
    approveMigrationSession,
    executeMigrationSession,
    executeMigrationRollback,
  } = require('../services/migrationExecutionService');

  const prevRemoteSync = process.env.BIOMETRIC_REMOTE_USER_SYNC;
  process.env.BIOMETRIC_REMOTE_USER_SYNC = 'true';
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  try {
    const tenant = await Tenant.create({ name: 'Test Migration Gym', slug: `mig-test-${Date.now()}` });
    const branch = await Branch.create({ tenantId: tenant._id, name: 'Main Branch', city: 'Chennai' });
    // Seed sequence at 105 (so 222 migrated members get 106..327, next regular registration gets 328)
    await ClientSequence.ensureSequenceFloor({
      seqId: `${tenant._id}:member_numeric`,
      tenantId: tenant._id,
      sequenceKey: 'member_numeric',
      minSequence: 105,
    });

    // Register 2 branch biometric devices (one offline, one online)
    const dev1 = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 1,
      deviceName: 'Entrance X2008',
      serialNumber: 'X2008-ENT-01',
      devicePurpose: 'CHECK_IN',
      supportsRemoteEnrollment: true,
      status: 'OFFLINE',
      isActive: true,
    });
    const dev2 = await BiometricDevice.create({
      tenantId: tenant._id,
      branchId: branch._id,
      deviceId: 2,
      deviceName: 'Exit X2008',
      serialNumber: 'X2008-EXT-02',
      devicePurpose: 'CHECK_OUT',
      supportsRemoteEnrollment: true,
      status: 'ONLINE',
      isActive: true,
    });

    const buf = fs.readFileSync(realPath);
    const parsed = await parseMigrationFile({ buffer: buf, originalName: 'Active Members.xlsx', category: 'MEMBERS' });
    const mapping = suggestColumnMappings({ category: 'MEMBERS', headers: parsed.headers, sampleRows: parsed.rows.slice(0, 3) });

    const session = await MigrationSession.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Active Members E2E',
      scenario: 'SOFTWARE_AND_DEVICE',
      config: {
        destinationBranchId: branch._id,
        selectedDeviceIds: [dev1._id, dev2._id],
        syncBiometricsAfterMigration: true,
        biometricMode: 'MEMBER_ONLY',
      },
      columnMappings: { src1: mapping.mappings },
    });

    await stageAndReconcileSourceRows({
      session,
      sourceId: 'src1',
      category: 'MEMBERS',
      rows: parsed.rows,
      mapping: mapping.mappings,
    });

    const previewRes = await generateMigrationPreview({ sessionId: session._id, tenantId: tenant._id });
    assert.equal(previewRes.previewSummary.totalRecords, 222);
    assert.equal(previewRes.previewSummary.validRecords, 222);
    assert.equal(previewRes.previewSummary.newMembers, 222);
    assert.equal(previewRes.previewSummary.membershipsToImport, 222);

    await approveMigrationSession({ sessionId: session._id, tenantId: tenant._id });
    const execRes = await executeMigrationSession({ sessionId: session._id, tenantId: tenant._id });
    assert.equal(execRes.status, 'COMPLETED');
    assert.equal(execRes.progress.succeeded, 222);
    assert.ok(execRes.biometricSyncSummary);
    assert.equal(execRes.biometricSyncSummary.totalAssociations, 444); // 222 members x 2 devices

    const [clientCount, memCount, planCount, payCount, cmdCount, jobCount] = await Promise.all([
      ClientProfile.countDocuments({ tenantId: tenant._id }),
      Membership.countDocuments({ tenantId: tenant._id }),
      MembershipPlan.countDocuments({ tenantId: tenant._id }),
      Payment.countDocuments({ tenantId: tenant._id }),
      BiometricDeviceCommand.countDocuments({ tenantId: tenant._id, status: 'PENDING' }),
      BiometricDeviceSyncJob.countDocuments({ deviceId: { $in: [dev1._id, dev2._id] } }),
    ]);
    assert.equal(clientCount, 222);
    assert.equal(memCount, 222);
    assert.equal(planCount, 5);
    assert.equal(payCount, 0);
    assert.ok(cmdCount > 0);
    assert.ok(jobCount > 0);

    // Verify continuous sequential GymOS IDs 106..327 and next regular registration gets 328
    const allClients = await ClientProfile.find({ tenantId: tenant._id }).select('clientId legacyMemberId name').lean();
    const numericIds = allClients.map((c) => Number(c.clientId)).sort((a, b) => a - b);
    assert.equal(numericIds[0], 106);
    assert.equal(numericIds[numericIds.length - 1], 327);
    assert.equal(new Set(numericIds).size, 222);

    const regularMember = await ClientProfile.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Regular Walkin Member',
      phone: '9999988888',
    });
    assert.equal(regularMember.clientId, '328');
    await ClientProfile.deleteOne({ _id: regularMember._id });

    // Sample persisted fields check
    const sampleClient = await ClientProfile.findOne({ tenantId: tenant._id }).lean();
    assert.ok(sampleClient.legacyMemberId);
    assert.ok(sampleClient.name);
    assert.equal(sampleClient.biometricMappingStatus, 'PENDING_BIOMETRIC_MAPPING');

    // Repeated import must NOT create duplicate members
    const session2 = await MigrationSession.create({
      tenantId: tenant._id,
      branchId: branch._id,
      name: 'Active Members Repeat',
      scenario: 'SOFTWARE_ONLY',
      config: { destinationBranchId: branch._id, biometricMode: 'MEMBER_ONLY' },
    });
    const staged2 = await stageAndReconcileSourceRows({
      session: session2,
      sourceId: 'src2',
      category: 'MEMBERS',
      rows: parsed.rows,
      mapping: mapping.mappings,
    });
    assert.equal(staged2.duplicateCount, 222);

    // Rollback cleans up all 222 created members & memberships
    const rb = await executeMigrationRollback({ sessionId: session._id, tenantId: tenant._id });
    assert.equal(rb.rolledBackCount, 222);
    assert.equal(await ClientProfile.countDocuments({ tenantId: tenant._id }), 0);
    assert.equal(await Membership.countDocuments({ tenantId: tenant._id }), 0);
  } finally {
    if (prevRemoteSync === undefined) delete process.env.BIOMETRIC_REMOTE_USER_SYNC;
    else process.env.BIOMETRIC_REMOTE_USER_SYNC = prevRemoteSync;
    await mongoose.disconnect();
    await mongod.stop();
  }
});
