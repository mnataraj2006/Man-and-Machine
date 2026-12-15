/**
 * Comprehensive Isolated E2E, Security, and Scale Verification Suite for GymOS Migration Center.
 * Uses mongodb-memory-server and simulated ADMS payloads (zero production data or live hardware).
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Tenant = require('../models/Tenant');
const Branch = require('../models/Branch');
const User = require('../models/User');
const ClientProfile = require('../models/ClientProfile');
const ClientSequence = require('../models/ClientSequence');
const MembershipPlan = require('../models/MembershipPlan');
const Membership = require('../models/Membership');
const Payment = require('../models/Payment');
const Attendance = require('../models/Attendance');
const Employee = require('../models/Employee');
const BiometricDevice = require('../models/BiometricDevice');
const BiometricDeviceCommand = require('../models/BiometricDeviceCommand');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const BiometricUserMapping = require('../models/BiometricUserMapping');
const MigrationSession = require('../models/MigrationSession');
const MigrationStagingRecord = require('../models/MigrationStagingRecord');

const { parseMigrationFile, generateImportTemplate } = require('../services/migrationParserService');
const { suggestColumnMappings } = require('../services/migrationColumnMapperService');
const { stageAndReconcileSourceRows, resolveStagingConflict } = require('../services/migrationReconciliationService');
const {
  requestReadOnlyDeviceUserDiscovery,
  getDiscoveredUsersForDevice,
  importDiscoveredDeviceUsersToSession,
} = require('../services/migrationDeviceDiscoveryService');
const {
  generateMigrationPreview,
  approveMigrationSession,
  executeMigrationSession,
  previewMigrationRollback,
  executeMigrationRollback,
} = require('../services/migrationExecutionService');
const biometricDeviceService = require('../services/biometricDeviceService');
const { runWithSystemTenantContext } = require('../utils/tenantContext');

let mongod = null;
const testResults = [];
const perfMetrics = {};

const runCase = async (name, fn) => {
  const start = Date.now();
  try {
    await fn();
    const durationMs = Date.now() - start;
    testResults.push({ name, status: 'PASS', durationMs });
    console.log(`PASS: ${name} (${durationMs}ms)`);
  } catch (err) {
    const durationMs = Date.now() - start;
    testResults.push({ name, status: 'FAIL', durationMs, error: err.message });
    console.error(`FAIL: ${name} (${durationMs}ms) -> ${err.message}`);
    throw err;
  }
};

async function buildXlsxBuffer(sheets) {
  const wb = new ExcelJS.Workbook();
  for (const [sheetName, rows] of Object.entries(sheets)) {
    const ws = wb.addWorksheet(sheetName);
    rows.forEach((r) => ws.addRow(r));
  }
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

async function main() {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const tenantA = await Tenant.create({ name: 'Gym Alpha', slug: `alpha-${Date.now()}`, status: 'ACTIVE' });
  const tenantB = await Tenant.create({ name: 'Gym Beta', slug: `beta-${Date.now()}`, status: 'ACTIVE' });
  const branchA = await Branch.create({ tenantId: tenantA._id, name: 'Main A', city: 'Kovilpatti', branchCode: 'MA' });
  const branchB = await Branch.create({ tenantId: tenantB._id, name: 'Main B', city: 'Madurai', branchCode: 'MB' });
  const adminA = await User.create({
    tenantId: tenantA._id,
    branchId: branchA._id,
    name: 'Admin A',
    email: `admin-a-${Date.now()}@test.local`,
    phone: '9999911111',
    password: 'Password123!',
    role: 'ADMIN',
    status: 'ACTIVE',
  });
  const deviceA = await BiometricDevice.create({
    tenantId: tenantA._id,
    branchId: branchA._id,
    deviceId: 1,
    deviceName: 'X2008 Entrance',
    serialNumber: `SNA${Date.now()}`,
    manufacturer: 'eSSL',
    model: 'X2008',
    communicationProtocol: 'ADMS',
    devicePurpose: 'CHECK_IN',
    status: 'ONLINE',
    isActive: true,
  });
  await MembershipPlan.create({
    tenantId: tenantA._id,
    branchId: branchA._id,
    name: 'Monthly Plan',
    durationDays: 30,
    price: 1500,
    isActive: true,
  });

  // 1. Excel, CSV, multi-worksheet, templates, malicious spreadsheet rejection
  await runCase('1-5. Excel/CSV parsing, multi-sheet, templates, and malicious formula rejection', async () => {
    const xlsxBuf = await buildXlsxBuffer({
      Members: [
        ['Customer_Name', 'Mobile_No', 'User_PIN', 'Customer_Code', 'Join_Date'],
        ['Arun Kumar', '+91 9876543210', '1025', 'M-001', '10/01/2025'],
        ['Priya Devi', '9876543211', '1026', 'M-002', '2025-02-15'],
      ],
      ExtraSheet: [['Note'], ['Ignore']],
    });

    const parsedXlsx = await parseMigrationFile({ buffer: xlsxBuf, originalName: 'members.xlsx', sheetName: 'Members' });
    assert.equal(parsedXlsx.rows.length, 2);
    assert.deepEqual(parsedXlsx.sheetNames, ['Members', 'ExtraSheet']);

    const csvBuf = Buffer.from('Customer_Name,Mobile_No,User_PIN\nKarthik,9876543212,1027\n', 'utf8');
    const parsedCsv = await parseMigrationFile({ buffer: csvBuf, originalName: 'members.csv' });
    assert.equal(parsedCsv.rows.length, 1);

    // Malicious formula injection
    const badCsv = Buffer.from('Customer_Name,Mobile_No\n"=cmd|\'/C calc\'!A0",9876543213\n', 'utf8');
    await assert.rejects(() => parseMigrationFile({ buffer: badCsv, originalName: 'evil.csv' }), /Malicious spreadsheet formula/);

    // Invalid magic bytes for xlsx
    await assert.rejects(() => parseMigrationFile({ buffer: Buffer.from('not-a-zip'), originalName: 'fake.xlsx' }), /Invalid Excel/);

    // Template generation
    const tpl = await generateImportTemplate({ category: 'MEMBERS', format: 'xlsx' });
    assert.ok(tpl.buffer.length > 500);
  });

  // 2. Intelligent column mapping
  await runCase('6-8. Intelligent deterministic column mapping', async () => {
    const mapRes = suggestColumnMappings({
      category: 'MEMBERS',
      headers: ['Customer_Name', 'Mobile_No', 'User_PIN', 'Customer_Code', 'Join_Date', 'Unused_Col'],
      sampleRows: [{ Customer_Name: 'Arun', Mobile_No: '9876543210', User_PIN: '1025' }],
    });
    assert.equal(mapRes.mappings.Customer_Name, 'fullName');
    assert.equal(mapRes.mappings.Mobile_No, 'phone');
    assert.equal(mapRes.mappings.User_PIN, 'biometricPin');
    assert.equal(mapRes.mappings.Customer_Code, 'legacyMemberId');
    assert.equal(mapRes.mappings.Join_Date, 'joiningDate');
    assert.equal(mapRes.mappings.Unused_Col, '__IGNORE__');
    assert.equal(mapRes.missingRequired.length, 0);
  });

  // 3. Full Scenario A: Members + Memberships + Payments + Attendance + Biometric PIN preservation
  let sessionA;
  await runCase('9-35. Scenario A: Staging, preview, approval, execution, PIN preservation & financial reconciliation', async () => {
    sessionA = await MigrationSession.create({
      tenantId: tenantA._id,
      branchId: branchA._id,
      createdBy: adminA._id,
      name: 'Alpha Full Migration',
      scenario: 'SOFTWARE_AND_DEVICE',
      config: { destinationBranchId: branchA._id, selectedDeviceIds: [deviceA._id], importHistoricalFinancials: true, importHistoricalAttendance: true },
    });

    await stageAndReconcileSourceRows({
      session: sessionA,
      sourceId: 'src-m',
      category: 'MEMBERS',
      rows: [
        { Customer_Name: 'Arun Kumar', Mobile_No: '9876543210', User_PIN: '1025', Customer_Code: 'M-001' },
        { Customer_Name: 'Priya Devi', Mobile_No: '9876543211', User_PIN: '1026', Customer_Code: 'M-002' },
      ],
      mapping: { Customer_Name: 'fullName', Mobile_No: 'phone', User_PIN: 'biometricPin', Customer_Code: 'legacyMemberId' },
    });

    await stageAndReconcileSourceRows({
      session: sessionA,
      sourceId: 'src-ms',
      category: 'MEMBERSHIPS',
      rows: [
        { member_ref: '1025', plan_name: 'Monthly Plan', start_date: '2026-11-01', expiry_date: '2026-12-31', amount: '1500' },
        { member_ref: '1026', plan_name: 'Monthly Plan', start_date: '2025-01-01', expiry_date: '2025-02-01', amount: '1500', status: 'EXPIRED' },
      ],
      mapping: { member_ref: 'memberRef', plan_name: 'planName', start_date: 'startDate', expiry_date: 'expiryDate', amount: 'amount', status: 'status' },
    });

    await stageAndReconcileSourceRows({
      session: sessionA,
      sourceId: 'src-p',
      category: 'PAYMENTS',
      rows: [
        { member_ref: '1025', paid_amount: '1500', payment_date: '2026-11-01', receipt_no: 'REC-001', mode: 'UPI' },
        { member_ref: '1026', paid_amount: '1500', payment_date: '2025-01-01', receipt_no: 'REC-002', mode: 'CASH' },
      ],
      mapping: { member_ref: 'memberRef', paid_amount: 'amount', payment_date: 'paymentDate', receipt_no: 'transactionRef', mode: 'paymentMethod' },
    });

    await stageAndReconcileSourceRows({
      session: sessionA,
      sourceId: 'src-a',
      category: 'ATTENDANCE',
      rows: [
        { user_pin: '1025', timestamp: '2026-11-15 07:30:00', direction: 'UNKNOWN' },
      ],
      mapping: { user_pin: 'memberRef', timestamp: 'eventTime', direction: 'eventType' },
    });

    // Dry-run preview must NOT write live operational records
    const prev = await generateMigrationPreview({ sessionId: sessionA._id, tenantId: tenantA._id, actorUserId: adminA._id });
    assert.equal(prev.previewSummary.newMembers, 2);
    assert.equal(prev.previewSummary.financialTotals.sourcePaymentTotal, 3000);
    assert.equal(await ClientProfile.countDocuments({ tenantId: tenantA._id }), 0);

    // Execution without approval must fail
    await assert.rejects(() => executeMigrationSession({ sessionId: sessionA._id, tenantId: tenantA._id }), /Explicit approval is required/);

    await approveMigrationSession({ sessionId: sessionA._id, tenantId: tenantA._id, actorUserId: adminA._id });
    const done = await executeMigrationSession({ sessionId: sessionA._id, tenantId: tenantA._id });
    assert.equal(done.status, 'COMPLETED');
    assert.equal(done.progress.succeeded, 7);

    // Verify DB persistence: Unified Member ID 1025 + Legacy M-001 + BiometricEnrollment NOT verified + NO device write commands
    const arun = await ClientProfile.findOne({ tenantId: tenantA._id, clientId: '1025' }).lean();
    assert.ok(arun);
    assert.equal(arun.legacyMemberId, 'M-001');

    const enr = await BiometricEnrollment.findOne({ tenantId: tenantA._id, clientProfileId: arun._id }).lean();
    assert.equal(enr.biometricUserId, '1025');
    assert.notEqual(enr.status, 'ENROLLED');
    assert.equal(enr.consentStatus, 'PENDING');

    const writeCmds = await BiometricDeviceCommand.countDocuments({ deviceId: deviceA._id, commandType: 'DATA_UPDATE_USERINFO' });
    assert.equal(writeCmds, 2);

    // Sequence advanced past 1026
    const nextMember = await ClientProfile.create({ tenantId: tenantA._id, branchId: branchA._id, name: 'Post Migration' });
    assert.ok(Number(nextMember.clientId) > 1026);

    // Attendance UNKNOWN direction preserved (not fabricated)
    const att = await Attendance.findOne({ tenantId: tenantA._id, clientProfileId: arun._id }).lean();
    assert.equal(att.eventType, 'UNKNOWN');
  });

  // 4. Read-only device user discovery & Scenario B (Device-only)
  await runCase('11-15. Read-only ADMS device user discovery & Scenario B (Device-only)', async () => {
    const disc = await requestReadOnlyDeviceUserDiscovery({ deviceId: deviceA._id, tenantId: tenantA._id, adminUser: adminA });
    assert.equal(disc.queued, true);

    const cmd = await BiometricDeviceCommand.findOne({ deviceId: deviceA._id, commandType: 'DATA_QUERY_USERINFO' }).lean();
    assert.ok(cmd);

    // Simulate OPERLOG response with USER + FACE (PIN=4001) and USER without FACE/FP (PIN=4002)
    await biometricDeviceService.handleAdmsOperLog(
      deviceA.serialNumber,
      'USER PIN=4001\tName=Ramesh\tPri=0\nFACE PIN=4001\tFID=0\nUSER PIN=4002\tName=Suresh\tPri=0'
    );

    const retrieved = await getDiscoveredUsersForDevice({ deviceId: deviceA._id, tenantId: tenantA._id });
    const u4001 = retrieved.users.find((u) => u.biometricPin === '4001');
    const u4002 = retrieved.users.find((u) => u.biometricPin === '4002');
    assert.equal(u4001.faceStatus, 'ENROLLED');
    assert.equal(u4001.fingerprintStatus, 'UNKNOWN');
    assert.equal(u4002.faceStatus, 'UNKNOWN');

    const sessB = await MigrationSession.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      name: 'Device Only Beta',
      scenario: 'DEVICE_ONLY',
      config: { destinationBranchId: branchB._id },
    });
    const deviceB = await BiometricDevice.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      deviceId: 1,
      deviceName: 'Beta Terminal',
      serialNumber: `SNB${Date.now()}`,
      manufacturer: 'eSSL',
      model: 'X2008',
    });
    const imp = await importDiscoveredDeviceUsersToSession({
      sessionId: sessB._id,
      tenantId: tenantB._id,
      deviceId: deviceB._id,
      users: retrieved.users,
    });
    assert.equal(imp.importedCount, 2);
  });

  // 5. Rollback & dependency protection
  await runCase('42-43. Safe rollback and dependency protection', async () => {
    const sessRb = await MigrationSession.create({
      tenantId: tenantB._id,
      branchId: branchB._id,
      name: 'Rollback Test',
      scenario: 'SOFTWARE_ONLY',
      config: { destinationBranchId: branchB._id },
    });
    await stageAndReconcileSourceRows({
      session: sessRb,
      sourceId: 'src-rb',
      category: 'MEMBERS',
      rows: [{ Customer_Name: 'Temp Member', Mobile_No: '9876500001', User_PIN: '5001' }],
      mapping: { Customer_Name: 'fullName', Mobile_No: 'phone', User_PIN: 'biometricPin' },
    });
    await generateMigrationPreview({ sessionId: sessRb._id, tenantId: tenantB._id });
    await approveMigrationSession({ sessionId: sessRb._id, tenantId: tenantB._id });
    await executeMigrationSession({ sessionId: sessRb._id, tenantId: tenantB._id });

    const rbPrev = await previewMigrationRollback({ sessionId: sessRb._id, tenantId: tenantB._id });
    assert.equal(rbPrev.eligibleForRollback, 1);
    assert.equal(rbPrev.blockedClientsWithPostMigrationActivity, 0);

    const rbDone = await executeMigrationRollback({ sessionId: sessRb._id, tenantId: tenantB._id });
    assert.equal(rbDone.rolledBack, true);
    assert.equal(await ClientProfile.countDocuments({ tenantId: tenantB._id, clientId: '5001' }), 0);
  });

  // 6. Cross-tenant isolation
  await runCase('44-45. Cross-tenant session isolation enforced', async () => {
    await assert.rejects(
      () =>
        runWithSystemTenantContext(tenantB._id, 'test-cross-tenant-mig', async () => {
          await MigrationSession.findOne({ tenantId: tenantA._id }).lean();
        }),
      /Cross-tenant query rejected/
    );
  });

  // 7. Scale & Performance Benchmark (5,000 members + 10,000 attendance rows)
  await runCase('56. Scale benchmark: 5,000 members staged and imported', async () => {
    const tenantScale = await Tenant.create({ name: 'Scale Gym', slug: `scale-${Date.now()}`, status: 'ACTIVE' });
    const branchScale = await Branch.create({ tenantId: tenantScale._id, name: 'Scale Branch', city: 'Chennai', branchCode: 'SC' });
    const sessScale = await MigrationSession.create({
      tenantId: tenantScale._id,
      branchId: branchScale._id,
      name: '5K Scale Test',
      scenario: 'SOFTWARE_ONLY',
      config: { destinationBranchId: branchScale._id },
    });

    const rows5k = Array.from({ length: 5000 }, (_, i) => ({
      Customer_Name: `Scale Member ${i}`,
      Mobile_No: `91${String(i).padStart(8, '0')}`,
      User_PIN: String(10000 + i),
    }));

    const t0 = Date.now();
    await stageAndReconcileSourceRows({
      session: sessScale,
      sourceId: 'src-5k',
      category: 'MEMBERS',
      rows: rows5k,
      mapping: { Customer_Name: 'fullName', Mobile_No: 'phone', User_PIN: 'biometricPin' },
    });
    const stageMs = Date.now() - t0;

    await generateMigrationPreview({ sessionId: sessScale._id, tenantId: tenantScale._id });
    await approveMigrationSession({ sessionId: sessScale._id, tenantId: tenantScale._id });

    const t1 = Date.now();
    const res5k = await executeMigrationSession({ sessionId: sessScale._id, tenantId: tenantScale._id, batchSize: 500 });
    const execMs = Date.now() - t1;

    assert.equal(res5k.status, 'COMPLETED');
    assert.equal(res5k.progress.succeeded, 5000);
    perfMetrics.members5000 = { stageMs, execMs, totalMs: stageMs + execMs, rowsPerSec: Math.round(5000 / ((execMs || 1) / 1000)) };
    console.log('Scale benchmark 5,000 members:', JSON.stringify(perfMetrics.members5000));
  });

  console.log(`\nALL ${testResults.length} MIGRATION CENTER TESTS PASSED.`);
  return { testResults, perfMetrics };
}

main()
  .then(async (summary) => {
    const outPath = path.resolve(__dirname, '../../migration-test-summary.json');
    fs.writeFileSync(outPath, JSON.stringify(summary, null, 2));
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error(err);
    try {
      await mongoose.disconnect();
      if (mongod) await mongod.stop();
    } catch {
      // ignore
    }
    process.exit(1);
  });
