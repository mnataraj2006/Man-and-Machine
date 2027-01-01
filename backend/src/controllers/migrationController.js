const mongoose = require('mongoose');
const MigrationSession = require('../models/MigrationSession');
const MigrationStagingRecord = require('../models/MigrationStagingRecord');
const MigrationTemplatePreset = require('../models/MigrationTemplatePreset');
const BiometricDevice = require('../models/BiometricDevice');
const {
  MAX_FILES_PER_SESSION,
  parseMigrationFile,
  inspectFinancialWorkbook,
  generateImportTemplate,
  neutralizeFormulaForExport,
} = require('../services/migrationParserService');
const { suggestColumnMappings, detectFileCategory, FIELD_DEFINITIONS } = require('../services/migrationColumnMapperService');
const {
  FINANCIAL_CATEGORIES,
  stageAndReconcileFinancialRows,
  buildFinancialPreviewSummary,
  executeFinancialSession,
  previewFinancialRollback,
  executeFinancialRollback,
} = require('../services/migrationFinancialService');
const ClientProfile = require('../models/ClientProfile');
const {
  BLOCKING_MATCH_STATUSES,
  stageAndReconcileSourceRows,
  recalculateSessionTotals,
  getStagingConflictDetail,
  resolveStagingConflict,
  undoStagingResolution,
  bulkResolveStagingConflicts,
  validateCandidateIdentifier,
  extractUniquePlansFromStaging,
  extractOrganizationEntitiesFromStaging,
  computeSessionReconciliationSummary,
  diagnoseAndRepairStaleMemberReferences,
} = require('../services/migrationReconciliationService');
const {
  getDeviceDiscoveryCapabilityMatrix,
  requestReadOnlyDeviceUserDiscovery,
  getDiscoveredUsersForDevice,
  importDiscoveredDeviceUsersToSession,
} = require('../services/migrationDeviceDiscoveryService');
const {
  classifyStagingFailure,
  generateMigrationPreview,
  approveMigrationSession,
  executeMigrationSession,
  previewMigrationRollback,
  executeMigrationRollback,
  computeSessionBiometricSyncSummary,
  retrySessionBiometricSync,
  getSessionBiometricSyncDetails,
  retryFailedMigrationRecords,
  recoverStaffMigrationSession,
  reconcileSessionSourceToDatabase,
  recoverMissingStagedMembers,
} = require('../services/migrationExecutionService');
const {
  getMigrationExecutionAvailability,
  enqueueMigrationJob,
} = require('../services/migrationJobRunnerService');

const getTenantId = (req) => req.user?.tenantId?._id || req.user?.tenantId || null;

// Unified staging router: only legacy FINANCE sessions use stageAndReconcileFinancialRows;
// all unified sessions route every category through stageAndReconcileSourceRows consistently.
const shouldUseLegacyFinancialPipeline = (session, category) =>
  String(session?.migrationType || '').toUpperCase() === 'FINANCE' &&
  FINANCIAL_CATEGORIES.includes(String(category || '').toUpperCase());

function computeReconciledCounts(session, excludedOverride = null) {
  const prog = session?.progress || {};
  const sourceTotal = Array.isArray(session?.sources)
    ? session.sources.reduce((sum, src) => sum + Number(src.rowCount || 0), 0)
    : 0;
  const total = Math.max(0, Number(prog.total || sourceTotal || 0));
  const imported = Math.max(0, Number(prog.succeeded || 0));
  const failed = Math.max(0, Number(prog.failed || 0));
  const skipped = Math.max(0, Number(prog.skipped || 0));
  const rawExcluded =
    excludedOverride !== null && excludedOverride !== undefined
      ? Number(excludedOverride)
      : Number(session?.previewSummary?.excludedCount || 0);
  const excluded = Math.max(0, rawExcluded);
  const pending = Math.max(0, total - imported - failed - skipped - excluded);
  const accounted = imported + failed + skipped + excluded;
  const processingPct = total > 0 ? Math.round((Math.min(total, accounted) / total) * 10000) / 100 : 0;
  const importSuccessRate = total > 0 ? Math.round((imported / total) * 10000) / 100 : 0;
  return { total, imported, failed, skipped, excluded, pending, processingPct, importSuccessRate };
}

async function computeHistoricalExcludedCountsMap(sessions = []) {
  const eligible = sessions.filter((s) => {
    const isFinished = ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'ROLLED_BACK'].includes(s.status);
    const missingExcluded = s?.previewSummary?.excludedCount === undefined || s?.previewSummary?.excludedCount === null;
    if (!isFinished || !missingExcluded) return false;
    const base = computeReconciledCounts(s);
    return base.pending > 0;
  });
  const map = new Map();
  if (eligible.length === 0) return map;
  const rows = await MigrationStagingRecord.aggregate([
    {
      $match: {
        sessionId: { $in: eligible.map((s) => s._id) },
        executionStatus: 'PENDING',
        validationStatus: { $in: ['DUPLICATE', 'INVALID', 'SKIPPED'] },
      },
    },
    { $group: { _id: '$sessionId', count: { $sum: 1 } } },
  ]);
  for (const r of rows) map.set(String(r._id), r.count);
  return map;
}

exports.getOverview = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const sessionsRaw = await MigrationSession.find({ tenantId })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('createdBy', 'name email')
      .populate('branchId', 'name city')
      .lean();
    const excludedMap = await computeHistoricalExcludedCountsMap(sessionsRaw);
    const sessions = sessionsRaw.map((s) => ({
      ...s,
      reconciledCounts: computeReconciledCounts(
        s,
        excludedMap.has(String(s._id)) ? excludedMap.get(String(s._id)) : null
      ),
    }));

    const Employee = require('../models/Employee');
    const activeCount = sessions.filter((s) => !['COMPLETED', 'FAILED', 'CANCELLED', 'ROLLED_BACK'].includes(s.status)).length;
    const completedCount = sessions.filter((s) => s.status === 'COMPLETED').length;
    const failedCount = sessions.filter((s) => s.status === 'FAILED').length;
    const totalImported = sessions
      .filter((s) => s.status !== 'ROLLED_BACK')
      .reduce((acc, s) => acc + (s.progress?.succeeded || 0), 0);
    const activeMigratedEmployees = await Employee.countDocuments({
      tenantId,
      isDeleted: { $ne: true },
      legacyEmployeeId: { $nin: ['', null] },
    });
    const pendingConflicts = await MigrationStagingRecord.countDocuments({
      tenantId,
      matchStatus: {
        $in: [
          'EXISTING_CONFLICT',
          'PIN_CONFLICT',
          'DEVICE_CONFLICT',
          'DEVICE_PIN_INCOMPATIBLE',
          'DEVICE_PIN_ALREADY_EXISTS',
          'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
          'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
          'STALE_DEVICE_ASSOCIATION',
          'SUGGESTED_MATCH',
          'MANUAL_REVIEW',
        ],
      },
      resolutionAction: 'PENDING',
    });

    res.json({
      success: true,
      executionAvailability: getMigrationExecutionAvailability(),
      overview: {
        activeMigrations: activeCount,
        completedMigrations: completedCount,
        failedMigrations: failedCount,
        totalRecordsImported: totalImported,
        activeMigratedEmployees,
        pendingConflicts,
      },
      sessions,
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.createSession = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { name, scenario = 'SOFTWARE_ONLY', migrationType = 'MEMBERS', branchId = null } = req.body;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Migration session name is required.' });
    }
    const cleanType = ['MEMBERS', 'STAFF', 'FINANCE'].includes(String(migrationType).toUpperCase())
      ? String(migrationType).toUpperCase()
      : 'MEMBERS';
    const targetBranchId = branchId || req.user?.branchId || null;
    const session = await MigrationSession.create({
      tenantId,
      branchId: targetBranchId,
      createdBy: req.user._id,
      name: String(name).trim(),
      migrationType: cleanType,
      scenario,
      sourcePlatform: req.body?.sourcePlatform || 'GENERIC_SPREADSHEET',
      status: 'DRAFT',
      config: {
        destinationBranchId: targetBranchId,
        timezone: 'Asia/Kolkata',
        dateFormat: 'AUTO',
        conflictPolicy: 'FLAG_REVIEW',
        preserveLegacyIds: true,
        importHistoricalFinancials: cleanType === 'MEMBERS' || cleanType === 'FINANCE',
        importHistoricalAttendance: cleanType === 'MEMBERS',
        staffBiometricMode: 'IMPORT_ONLY',
        sourcePlatform: req.body?.sourcePlatform || 'GENERIC_SPREADSHEET',
        financialImportMode: req.body?.financialImportMode || 'COMBINED',
        currency: req.body?.currency || 'INR',
      },
      auditLogs: [{ action: 'SESSION_CREATED', actorUserId: req.user._id, timestamp: new Date(), details: { scenario, migrationType: cleanType } }],
    });
    res.status(201).json({ success: true, session });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.getSessionStaffOptions = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const Employee = require('../models/Employee');
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId }).lean();
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });

    const [stagedRows, existingDepts, existingDesigs] = await Promise.all([
      MigrationStagingRecord.find({ sessionId: session._id, tenantId, category: 'EMPLOYEES' })
        .select('normalizedData')
        .lean(),
      Employee.distinct('department', { tenantId }),
      Employee.distinct('designation', { tenantId }),
    ]);

    const deptSet = new Set();
    const desigSet = new Set();
    const branchSet = new Set();
    for (const r of stagedRows) {
      const d = r.normalizedData || {};
      if (d.department) deptSet.add(String(d.department).trim());
      if (d.designation) desigSet.add(String(d.designation).trim());
      if (d.branchName) branchSet.add(String(d.branchName).trim());
    }

    res.json({
      success: true,
      extractedDepartments: Array.from(deptSet).sort((a, b) => a.localeCompare(b)),
      extractedDesignations: Array.from(desigSet).sort((a, b) => a.localeCompare(b)),
      extractedBranches: Array.from(branchSet).sort((a, b) => a.localeCompare(b)),
      existingDepartments: existingDepts.filter(Boolean).sort((a, b) => a.localeCompare(b)),
      existingDesignations: existingDesigs.filter(Boolean).sort((a, b) => a.localeCompare(b)),
      departmentMappings: session.config?.departmentMappings || {},
      designationMappings: session.config?.designationMappings || {},
      branchMappings: session.config?.branchMappings || {},
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.getSession = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const sessionDoc = await MigrationSession.findOne({ _id: req.params.id, tenantId })
      .populate('createdBy', 'name email')
      .populate('branchId', 'name city')
      .lean();
    if (!sessionDoc) return res.status(404).json({ success: false, message: 'Migration session not found.' });
    const excludedMap = await computeHistoricalExcludedCountsMap([sessionDoc]);
    const session = {
      ...sessionDoc,
      reconciledCounts: computeReconciledCounts(
        sessionDoc,
        excludedMap.has(String(sessionDoc._id)) ? excludedMap.get(String(sessionDoc._id)) : null
      ),
    };
    res.json({ success: true, session });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.uploadSourceFile = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId });
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });
    if (!req.file) return res.status(400).json({ success: false, message: 'No file uploaded.' });

    const category = String(req.body.category || (session.migrationType === 'FINANCE' ? 'FINANCIAL_COMBINED' : 'MEMBERS')).toUpperCase();
    const sheetName = String(req.body.sheetName || '');
    const headerRow = req.body.headerRow ? Number(req.body.headerRow) : null;
    const importAllSheets = String(req.body.importAllSheets || '').toLowerCase() === 'true';

    // Multi-sheet financial workbook inspection & staging
    if (session.migrationType === 'FINANCE') {
      const inspection = await inspectFinancialWorkbook({
        buffer: req.file.buffer,
        originalName: req.file.originalname,
        headerRow,
      });

      const sheetsToImport =
        importAllSheets && inspection.sheets.length > 1
          ? inspection.sheets
          : [
              sheetName
                ? { sheetName, detectedCategory: category }
                : inspection.sheets[0] || { sheetName: '', detectedCategory: category },
            ];

      const importedSources = [];
      let totalRowCount = 0;
      let lastMappingSuggestion = null;
      let lastStaged = null;
      let firstParsed = null;

      for (const sh of sheetsToImport) {
        const effectiveCat = importAllSheets ? sh.detectedCategory : category;
        const parsed = await parseMigrationFile({
          buffer: req.file.buffer,
          originalName: req.file.originalname,
          sheetName: sh.sheetName === 'CSV' ? '' : sh.sheetName,
          headerRow,
          category: effectiveCat,
        });
        if (!firstParsed) firstParsed = parsed;

        const sourceId = `src-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const mappingSuggestion = suggestColumnMappings({
          category: effectiveCat,
          scenario: session.scenario,
          headers: parsed.headers,
          sampleRows: parsed.rows.slice(0, 5),
        });
        lastMappingSuggestion = mappingSuggestion;

        session.sources.push({
          sourceId,
          category: effectiveCat,
          sourceType: parsed.sourceType,
          fileName: parsed.fileName,
          sheetName: parsed.selectedSheet,
          checksumSha256: parsed.checksumSha256,
          rowCount: parsed.rows.length,
          detectedHeaderRow: parsed.detectedHeaderRow || 1,
          headerConfidence: parsed.headerConfidence || 'HIGH',
          candidateHeaderRows: parsed.candidateHeaderRows || [],
          skippedSummaryRows: parsed.skippedSummaryRows || [],
          headers: parsed.headers,
          sampleRows: parsed.rows.slice(0, 5),
        });

        const currentMappings = session.columnMappings || {};
        currentMappings[sourceId] = mappingSuggestion.mappings;
        session.columnMappings = currentMappings;
        totalRowCount += parsed.rows.length;

        const staged = await stageAndReconcileFinancialRows({
          session,
          sourceId,
          category: effectiveCat,
          rows: parsed.rows,
          mapping: mappingSuggestion.mappings,
        });
        lastStaged = staged;
        importedSources.push({
          sourceId,
          category: effectiveCat,
          sheetName: parsed.selectedSheet,
          rowCount: parsed.rows.length,
          mappingSuggestion,
          staged,
        });
      }

      if (session.status === 'RUNNING') {
        return res.status(409).json({ success: false, message: 'Cannot upload source data while migration is running.' });
      }
      if (['DRAFT', 'UPLOADING', 'APPROVED', 'READY', 'REVIEW_REQUIRED'].includes(session.status)) {
        session.status = 'MAPPING';
        session.approval = { approvedBy: null, approvedAt: null, note: '', configHash: '', previewHash: '' };
      }
      session.currentStep = Math.max(session.currentStep || 1, 2);
      session.auditLogs.push({
        action: 'FINANCIAL_SOURCE_UPLOADED',
        actorUserId: req.user._id,
        timestamp: new Date(),
        details: {
          fileName: req.file.originalname,
          sheetsCount: importedSources.length,
          totalRowCount,
        },
      });
      await session.save();

      return res.json({
        success: true,
        sourceId: importedSources[0]?.sourceId,
        importedSources,
        detectedSheets: inspection.sheets,
        sheetNames: firstParsed?.sheetNames || inspection.sheets.map((s) => s.sheetName),
        selectedSheet: firstParsed?.selectedSheet || '',
        detectedHeaderRow: firstParsed?.detectedHeaderRow || 1,
        headerConfidence: firstParsed?.headerConfidence || 'HIGH',
        rowCount: totalRowCount,
        mappingSuggestion: lastMappingSuggestion,
        staged: lastStaged,
        session,
      });
    }

    const parsed = await parseMigrationFile({
      buffer: req.file.buffer,
      originalName: req.file.originalname,
      sheetName,
      headerRow,
      category: category === 'AUTO' ? 'MEMBERS' : category,
    });

    if ((session.sources || []).length >= MAX_FILES_PER_SESSION) {
      return res.status(400).json({
        success: false,
        code: 'MAX_FILES_PER_SESSION_EXCEEDED',
        message: `Maximum of ${MAX_FILES_PER_SESSION} files per migration session reached.`,
      });
    }

    if (session.status === 'RUNNING') {
      return res.status(409).json({ success: false, message: 'Cannot upload source data while migration is running.' });
    }

    // Checksum duplicate detection within the same session and across tenant sessions
    const allowDuplicateFile = String(req.body.allowDuplicateFile || '').toLowerCase() === 'true';
    const sameSessionDup = (session.sources || []).find(
      (s) => s.checksumSha256 && s.checksumSha256 === parsed.checksumSha256
    );
    const otherSessionDup = !sameSessionDup
      ? await MigrationSession.findOne({
          _id: { $ne: session._id },
          tenantId,
          status: { $nin: ['CANCELLED', 'ROLLED_BACK'] },
          'sources.checksumSha256': parsed.checksumSha256,
        })
          .select('_id name status')
          .lean()
      : null;

    if (sameSessionDup && !allowDuplicateFile) {
      return res.status(409).json({
        success: false,
        code: 'DUPLICATE_FILE_UPLOAD',
        duplicateFile: true,
        duplicateOfSourceId: sameSessionDup.sourceId,
        duplicateOfFileName: sameSessionDup.fileName,
        message: `File "${req.file.originalname}" is identical to already uploaded file "${sameSessionDup.fileName}" in this session.`,
      });
    }

    const autoDetect =
      req.body.autoDetectCategory !== undefined
        ? String(req.body.autoDetectCategory).toLowerCase() !== 'false'
        : category === 'AUTO';
    const fileCategory =
      autoDetect || category === 'AUTO'
        ? detectFileCategory({
            headers: parsed.headers,
            fileName: req.file.originalname,
            fallbackCategory: category === 'AUTO' ? 'MEMBERS' : category,
          })
        : category;

    const sourceId = `src-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const mappingSuggestion = suggestColumnMappings({
      category: fileCategory,
      scenario: session.scenario,
      headers: parsed.headers,
      sampleRows: parsed.rows.slice(0, 5),
    });

    const sourceValidationStatus = sameSessionDup || otherSessionDup ? 'DUPLICATE' : 'VALID';
    const sourceValidationMessage = sameSessionDup
      ? `Identical content to "${sameSessionDup.fileName}" in this session.`
      : otherSessionDup
        ? `Identical file was previously uploaded in session "${otherSessionDup.name}".`
        : '';

    session.sources.push({
      sourceId,
      category: fileCategory,
      sourceType: parsed.sourceType,
      fileName: parsed.fileName,
      fileSizeBytes: parsed.fileSizeBytes || req.file.size || req.file.buffer?.length || 0,
      sheetName: parsed.selectedSheet,
      checksumSha256: parsed.checksumSha256,
      rowCount: parsed.rows.length,
      validationStatus: sourceValidationStatus,
      validationMessage: sourceValidationMessage,
      duplicateOfSourceId: sameSessionDup?.sourceId || '',
      duplicateOfSessionId: otherSessionDup?._id || null,
      detectedHeaderRow: parsed.detectedHeaderRow || 1,
      headerConfidence: parsed.headerConfidence || 'HIGH',
      candidateHeaderRows: parsed.candidateHeaderRows || [],
      skippedSummaryRows: parsed.skippedSummaryRows || [],
      headers: parsed.headers,
      sampleRows: parsed.rows.slice(0, 5),
    });

    const currentMappings = session.columnMappings || {};
    currentMappings[sourceId] = mappingSuggestion.mappings;
    session.columnMappings = currentMappings;
    session.markModified('columnMappings');
    if (['DRAFT', 'UPLOADING', 'APPROVED', 'READY', 'REVIEW_REQUIRED'].includes(session.status)) {
      session.status = 'MAPPING';
      session.approval = { approvedBy: null, approvedAt: null, note: '', configHash: '', previewHash: '' };
    }
    session.currentStep = Math.max(session.currentStep || 1, 2);
    session.auditLogs.push({
      action: 'SOURCE_UPLOADED',
      actorUserId: req.user._id,
      timestamp: new Date(),
      details: {
        sourceId,
        category: fileCategory,
        fileName: parsed.fileName,
        rowCount: parsed.rows.length,
        detectedHeaderRow: parsed.detectedHeaderRow,
        duplicateFile: Boolean(sameSessionDup || otherSessionDup),
      },
    });
    await session.save();

    // Stage initial rows immediately with suggested mapping (can be re-staged on mapping update)
    const staged = await stageAndReconcileSourceRows({
      session,
      sourceId,
      sourceFileName: parsed.fileName,
      rowNumbers: parsed.rowNumbers || [],
      headerRowOffset: parsed.detectedHeaderRow || 1,
      category: fileCategory,
      rows: parsed.rows,
      mapping: mappingSuggestion.mappings,
    });

    await recalculateSessionTotals(session, tenantId);

    const [planRecon, orgEntities] = await Promise.all([
      extractUniquePlansFromStaging({ sessionId: session._id, tenantId }),
      extractOrganizationEntitiesFromStaging({ sessionId: session._id, tenantId }),
    ]);

    res.json({
      success: true,
      sourceId,
      sheetNames: parsed.sheetNames,
      selectedSheet: parsed.selectedSheet,
      detectedHeaderRow: parsed.detectedHeaderRow,
      headerConfidence: parsed.headerConfidence,
      candidateHeaderRows: parsed.candidateHeaderRows,
      skippedSummaryRows: parsed.skippedSummaryRows,
      rowCount: parsed.rows.length,
      duplicateFile: Boolean(sameSessionDup || otherSessionDup),
      duplicateWarning: sourceValidationMessage || '',
      mappingSuggestion,
      staged,
      extractedPlans: planRecon.extractedPlans,
      existingPlans: planRecon.existingPlans,
      organizationEntities: orgEntities,
      session,
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message, code: err.code });
  }
};

exports.uploadMultipleSourceFiles = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId });
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });
    if (session.status === 'RUNNING') {
      return res.status(409).json({ success: false, message: 'Cannot upload source data while migration is running.' });
    }

    const files = Array.isArray(req.files) ? req.files : (req.file ? [req.file] : []);
    if (files.length === 0) {
      return res.status(400).json({ success: false, message: 'No files uploaded.' });
    }

    if ((session.sources || []).length + files.length > MAX_FILES_PER_SESSION) {
      return res.status(400).json({
        success: false,
        code: 'MAX_FILES_PER_SESSION_EXCEEDED',
        message: `Adding ${files.length} file(s) would exceed the limit of ${MAX_FILES_PER_SESSION} files per migration session.`,
      });
    }

    const requestedCategory = String(req.body.category || (session.migrationType === 'FINANCE' ? 'FINANCIAL_COMBINED' : 'AUTO')).toUpperCase();
    const autoDetect =
      req.body.autoDetectCategory !== undefined
        ? String(req.body.autoDetectCategory).toLowerCase() !== 'false'
        : requestedCategory === 'AUTO';
    const sheetName = String(req.body.sheetName || '');
    const headerRow = req.body.headerRow ? Number(req.body.headerRow) : null;
    const allowDuplicateFile = String(req.body.allowDuplicateFile || '').toLowerCase() === 'true';

    const uploadedFiles = [];
    const failedFiles = [];
    let lastMappingSuggestion = null;

    for (const file of files) {
      try {
        const parsed = await parseMigrationFile({
          buffer: file.buffer,
          originalName: file.originalname,
          sheetName,
          headerRow,
          category: requestedCategory === 'AUTO' ? 'MEMBERS' : requestedCategory,
        });

        // Auto-detect each file's true category from its headers & structure so mixed uploads never misclassify!
        const fileCategory =
          autoDetect || requestedCategory === 'AUTO'
            ? detectFileCategory({
                headers: parsed.headers,
                fileName: file.originalname,
                fallbackCategory: requestedCategory === 'AUTO' ? 'MEMBERS' : requestedCategory,
              })
            : requestedCategory;

        const sameSessionDup = (session.sources || []).find(
          (s) => s.checksumSha256 && s.checksumSha256 === parsed.checksumSha256
        );
        const otherSessionDup = !sameSessionDup
          ? await MigrationSession.findOne({
              _id: { $ne: session._id },
              tenantId,
              status: { $nin: ['CANCELLED', 'ROLLED_BACK'] },
              'sources.checksumSha256': parsed.checksumSha256,
            })
              .select('_id name status')
              .lean()
          : null;

        if (sameSessionDup && !allowDuplicateFile) {
          failedFiles.push({
            fileName: file.originalname,
            code: 'DUPLICATE_FILE_UPLOAD',
            duplicateFile: true,
            duplicateOfSourceId: sameSessionDup.sourceId,
            message: `Skipped duplicate file "${file.originalname}" — identical content to "${sameSessionDup.fileName}" already in this session.`,
          });
          continue;
        }

        const sourceId = `src-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const mappingSuggestion = suggestColumnMappings({
          category: fileCategory,
          scenario: session.scenario,
          headers: parsed.headers,
          sampleRows: parsed.rows.slice(0, 5),
        });
        lastMappingSuggestion = mappingSuggestion;

        const sourceValidationStatus = sameSessionDup || otherSessionDup ? 'DUPLICATE' : 'VALID';
        const sourceValidationMessage = sameSessionDup
          ? `Identical content to "${sameSessionDup.fileName}" in this session.`
          : otherSessionDup
            ? `Identical file was previously uploaded in session "${otherSessionDup.name}".`
            : '';

        session.sources.push({
          sourceId,
          category: fileCategory,
          sourceType: parsed.sourceType,
          fileName: parsed.fileName,
          fileSizeBytes: parsed.fileSizeBytes || file.size || file.buffer?.length || 0,
          sheetName: parsed.selectedSheet,
          checksumSha256: parsed.checksumSha256,
          rowCount: parsed.rows.length,
          validationStatus: sourceValidationStatus,
          validationMessage: sourceValidationMessage,
          duplicateOfSourceId: sameSessionDup?.sourceId || '',
          duplicateOfSessionId: otherSessionDup?._id || null,
          detectedHeaderRow: parsed.detectedHeaderRow || 1,
          headerConfidence: parsed.headerConfidence || 'HIGH',
          candidateHeaderRows: parsed.candidateHeaderRows || [],
          skippedSummaryRows: parsed.skippedSummaryRows || [],
          headers: parsed.headers,
          sampleRows: parsed.rows.slice(0, 5),
        });

        const currentMappings = session.columnMappings || {};
        currentMappings[sourceId] = mappingSuggestion.mappings;
        session.columnMappings = currentMappings;
        session.markModified('columnMappings');

        if (['DRAFT', 'UPLOADING', 'APPROVED', 'READY', 'REVIEW_REQUIRED'].includes(session.status)) {
          session.status = 'MAPPING';
          session.approval = { approvedBy: null, approvedAt: null, note: '', configHash: '', previewHash: '' };
        }
        session.currentStep = Math.max(session.currentStep || 1, 2);
        await session.save();

        const staged = await stageAndReconcileSourceRows({
          session,
          sourceId,
          sourceFileName: parsed.fileName,
          rowNumbers: parsed.rowNumbers || [],
          headerRowOffset: parsed.detectedHeaderRow || 1,
          category: fileCategory,
          rows: parsed.rows,
          mapping: mappingSuggestion.mappings,
        });

        uploadedFiles.push({
          sourceId,
          fileName: parsed.fileName,
          sourceType: parsed.sourceType,
          category: fileCategory,
          selectedSheet: parsed.selectedSheet,
          detectedHeaderRow: parsed.detectedHeaderRow,
          headerConfidence: parsed.headerConfidence,
          rowCount: parsed.rows.length,
          duplicateFile: Boolean(sameSessionDup || otherSessionDup),
          duplicateWarning: sourceValidationMessage,
          mappingSuggestion,
          staged,
        });

        session.auditLogs.push({
          action: 'SOURCE_UPLOADED',
          actorUserId: req.user._id,
          timestamp: new Date(),
          details: {
            sourceId,
            category: fileCategory,
            fileName: parsed.fileName,
            rowCount: parsed.rows.length,
            detectedHeaderRow: parsed.detectedHeaderRow,
            duplicateFile: Boolean(sameSessionDup || otherSessionDup),
          },
        });
      } catch (fileErr) {
        failedFiles.push({
          fileName: file.originalname,
          code: fileErr.code || 'FILE_PARSE_ERROR',
          message: fileErr.message || `Failed to process "${file.originalname}".`,
        });
      }
    }

    await recalculateSessionTotals(session, tenantId);

    const [planRecon, orgEntities] = await Promise.all([
      extractUniquePlansFromStaging({ sessionId: session._id, tenantId }),
      extractOrganizationEntitiesFromStaging({ sessionId: session._id, tenantId }),
    ]);

    const statusCode = uploadedFiles.length === 0 && failedFiles.length > 0 ? 400 : 200;
    return res.status(statusCode).json({
      success: uploadedFiles.length > 0,
      uploadedFiles,
      failedFiles,
      totalUploadedRows: uploadedFiles.reduce((acc, f) => acc + (f.rowCount || 0), 0),
      mappingSuggestion: lastMappingSuggestion,
      extractedPlans: planRecon.extractedPlans,
      existingPlans: planRecon.existingPlans,
      organizationEntities: orgEntities,
      session,
      message:
        failedFiles.length > 0
          ? `Uploaded ${uploadedFiles.length} file(s); ${failedFiles.length} failed or skipped.`
          : `Successfully uploaded ${uploadedFiles.length} file(s).`,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message, code: err.code });
  }
};

exports.updateSourceCategory = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { id: sessionId, sourceId } = req.params;
    const nextCategory = String(req.body?.category || '').trim().toUpperCase();
    const { MIGRATION_CATEGORIES } = require('../models/MigrationSession');
    if (!MIGRATION_CATEGORIES.includes(nextCategory)) {
      return res.status(400).json({ success: false, message: `Unsupported migration category "${nextCategory}".` });
    }

    const session = await MigrationSession.findOne({ _id: sessionId, tenantId });
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });
    if (['RUNNING', 'COMPLETED', 'PARTIALLY_COMPLETED', 'ROLLBACK_IN_PROGRESS', 'ROLLED_BACK'].includes(session.status)) {
      return res.status(409).json({
        success: false,
        message: 'Cannot change file category after migration execution has started or completed.',
      });
    }

    const src = (session.sources || []).find((s) => s.sourceId === sourceId);
    if (!src) return res.status(404).json({ success: false, message: 'Uploaded file not found in this session.' });

    const existingRows = await MigrationStagingRecord.find({
      sessionId: session._id,
      tenantId,
      sourceId,
    })
      .sort({ rowIndex: 1 })
      .select('rowIndex sourceRowNumber sourceFileName rawRow')
      .lean();

    src.category = nextCategory;
    const mappingSuggestion = suggestColumnMappings({
      category: nextCategory,
      scenario: session.scenario,
      headers: src.headers || (existingRows[0]?.rawRow ? Object.keys(existingRows[0].rawRow) : []),
      sampleRows: src.sampleRows?.length ? src.sampleRows : existingRows.slice(0, 5).map((r) => r.rawRow),
    });
    const nextMapping = req.body?.columnMappings || mappingSuggestion.mappings;
    session.columnMappings = { ...(session.columnMappings || {}), [sourceId]: nextMapping };
    session.markModified('columnMappings');
    if (['APPROVED', 'READY', 'REVIEW_REQUIRED'].includes(session.status)) {
      session.status = 'MAPPING';
      session.approval = { approvedBy: null, approvedAt: null, note: '', configHash: '', previewHash: '' };
    }
    session.auditLogs.push({
      action: 'SOURCE_CATEGORY_CHANGED',
      actorUserId: req.user._id,
      timestamp: new Date(),
      details: { sourceId, fileName: src.fileName, category: nextCategory },
    });
    await session.save();

    await MigrationStagingRecord.deleteMany({
      sessionId: session._id,
      tenantId,
      sourceId,
      executionStatus: 'PENDING',
    });

    const staged = existingRows.length > 0
      ? (session.migrationType === 'FINANCE' && FINANCIAL_CATEGORIES.includes(nextCategory)
          ? await stageAndReconcileFinancialRows({
              session,
              sourceId,
              category: nextCategory,
              rows: existingRows.map((r) => r.rawRow),
              mapping: nextMapping,
            })
          : await stageAndReconcileSourceRows({
              session,
              sourceId,
              sourceFileName: src.fileName || existingRows[0]?.sourceFileName || '',
              rowNumbers: existingRows.map((r) => r.sourceRowNumber || 0),
              headerRowOffset: src.detectedHeaderRow || 1,
              category: nextCategory,
              rows: existingRows.map((r) => r.rawRow),
              mapping: nextMapping,
            }))
      : null;

    await recalculateSessionTotals(session, tenantId);
    return res.json({
      success: true,
      sourceId,
      category: nextCategory,
      mappingSuggestion,
      staged,
      session,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.removeSourceFile = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { id: sessionId, sourceId } = req.params;
    const session = await MigrationSession.findOne({ _id: sessionId, tenantId });
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });

    if (['RUNNING', 'COMPLETED', 'PARTIALLY_COMPLETED', 'ROLLBACK_IN_PROGRESS', 'ROLLED_BACK'].includes(session.status)) {
      return res.status(409).json({
        success: false,
        message: 'Files cannot be removed after migration execution has started or completed.',
      });
    }

    const srcIndex = (session.sources || []).findIndex((s) => s.sourceId === sourceId);
    if (srcIndex === -1) {
      return res.status(404).json({ success: false, message: 'Uploaded file not found in this session.' });
    }

    const processedCount = await MigrationStagingRecord.countDocuments({
      sessionId: session._id,
      tenantId,
      sourceId,
      executionStatus: 'PROCESSED',
    });
    if (processedCount > 0) {
      return res.status(409).json({
        success: false,
        message: 'Cannot remove a file that already has processed records.',
      });
    }

    const removedSource = session.sources[srcIndex];
    session.sources.splice(srcIndex, 1);

    if (session.columnMappings && session.columnMappings[sourceId]) {
      const nextMappings = { ...session.columnMappings };
      delete nextMappings[sourceId];
      session.columnMappings = nextMappings;
      session.markModified('columnMappings');
    }

    await MigrationStagingRecord.deleteMany({
      sessionId: session._id,
      tenantId,
      sourceId,
    });

    if (['APPROVED', 'READY', 'REVIEW_REQUIRED'].includes(session.status)) {
      session.status = session.sources.length > 0 ? 'MAPPING' : 'DRAFT';
      session.approval = { approvedBy: null, approvedAt: null, note: '', configHash: '', previewHash: '' };
    }
    if (session.sources.length === 0) {
      session.currentStep = 1;
    }

    session.auditLogs.push({
      action: 'SOURCE_REMOVED',
      actorUserId: req.user._id,
      timestamp: new Date(),
      details: { sourceId, fileName: removedSource.fileName },
    });

    await recalculateSessionTotals(session, tenantId);
    const planRecon = await extractUniquePlansFromStaging({ sessionId: session._id, tenantId });

    return res.json({
      success: true,
      removedSourceId: sourceId,
      removedFileName: removedSource.fileName,
      extractedPlans: planRecon.extractedPlans,
      existingPlans: planRecon.existingPlans,
      session,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.updateMappingsAndConfig = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId });
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });

    const { columnMappings, config, currentStep, savePresetName, presetCategory } = req.body;
    if (session.status === 'RUNNING') {
      return res.status(409).json({ success: false, message: 'Cannot modify configuration while migration is running.' });
    }

    if (columnMappings && typeof columnMappings === 'object') {
      session.columnMappings = { ...(session.columnMappings || {}), ...columnMappings };
    }
    if (config && typeof config === 'object') {
      session.config = { ...(session.config || {}), ...config };
    }
    if (['APPROVED', 'READY'].includes(session.status)) {
      session.status = 'MAPPING';
      session.approval = { approvedBy: null, approvedAt: null, note: '', configHash: '', previewHash: '' };
    }
    if (currentStep) session.currentStep = Number(currentStep);

    if (savePresetName && presetCategory && columnMappings) {
      await MigrationTemplatePreset.findOneAndUpdate(
        { tenantId, category: presetCategory, name: String(savePresetName).trim() },
        {
          $set: {
            mappings: columnMappings[Object.keys(columnMappings)[0]] || columnMappings,
            createdBy: req.user._id,
          },
        },
        { upsert: true, new: true }
      );
    }

    await session.save();
    res.json({ success: true, session });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.getFieldDefinitions = (req, res) => {
  const raw = String(req.params.category || 'MEMBERS').toUpperCase();
  const canonical = ['ACTIVE_MEMBERS', 'ALL_MEMBERS'].includes(raw) ? 'MEMBERS' : raw;
  const fields = FIELD_DEFINITIONS[canonical] || FIELD_DEFINITIONS.MEMBERS || [];
  return res.json({ success: true, category: raw, canonicalCategory: canonical, fields });
};

exports.listStagingRecords = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const {
      category,
      sourceId,
      matchStatus,
      validationStatus,
      executionStatus,
      classification,
      search,
      sortBy = 'rowIndex',
      sortOrder = 'asc',
      exportType,
      page = 1,
      limit = 25,
    } = req.query;
    const filter = { sessionId: req.params.id, tenantId };
    if (category && category !== 'ALL') filter.category = category;
    if (sourceId && sourceId !== 'ALL') filter.sourceId = String(sourceId);
    if (matchStatus) filter.matchStatus = matchStatus;
    if (validationStatus) filter.validationStatus = validationStatus;
    if (executionStatus) filter.executionStatus = executionStatus;

    if (classification && classification !== 'ALL') {
      switch (String(classification).toUpperCase()) {
        case 'NEW_MEMBER':
          filter.validationStatus = 'VALID';
          filter.matchStatus = 'NEW_MEMBER';
          break;
        case 'EXISTING_MATCH':
          filter.validationStatus = 'VALID';
          filter.matchStatus = { $in: ['VERIFIED_MATCH', 'SUGGESTED_MATCH'] };
          break;
        case 'ARCHIVED_MATCH':
          filter.validationStatus = 'VALID';
          filter.matchStatus = 'ARCHIVED_MATCH';
          break;
        case 'ID_CONFLICT':
          filter.validationStatus = 'VALID';
          filter.matchStatus = { $in: ['EXISTING_CONFLICT', 'MANUAL_REVIEW'] };
          break;
        case 'SHARED_CONTACT':
          filter.validationStatus = 'VALID';
          filter.matchStatus = 'SHARED_CONTACT_MATCH';
          break;
        case 'PLAN_CONFLICT':
          filter.validationStatus = 'VALID';
          filter.matchStatus = 'PLAN_CONFLICT';
          break;
        case 'BIOMETRIC_CONFLICT':
          filter.validationStatus = 'VALID';
          filter.matchStatus = {
            $in: [
              'PIN_CONFLICT',
              'DEVICE_CONFLICT',
              'DEVICE_PIN_INCOMPATIBLE',
              'DEVICE_PIN_ALREADY_EXISTS',
              'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
              'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
              'STALE_DEVICE_ASSOCIATION',
            ],
          };
          break;
        case 'EXISTING_DEVICE_USER':
          filter.validationStatus = 'VALID';
          filter.matchStatus = { $in: ['UNMATCHED_BIOMETRIC', 'EXISTING_DEVICE_USER_MATCH'] };
          break;
        case 'DUPLICATE':
          filter.validationStatus = 'DUPLICATE';
          break;
        case 'INVALID':
          filter.validationStatus = 'INVALID';
          break;
        case 'READY_TO_IMPORT':
          filter.validationStatus = 'VALID';
          filter.resolutionAction = {
            $in: [
              'CREATE_NEW',
              'LINK_EXISTING',
              'UPDATE_EXISTING',
              'MERGE_EXISTING',
              'CONFIRM_MATCH',
              'PRESERVE_LEGACY',
              'RESTORE_ARCHIVED',
              'RESOLVE_IDENTIFIER',
              'ASSOCIATE_DEVICE_USER',
              'EDIT_RECORD',
            ],
          };
          break;
        case 'RESOLVED':
          filter.resolvedAt = { $ne: null };
          filter.resolutionAction = { $ne: 'PENDING' };
          break;
        case 'SKIPPED':
          filter.resolutionAction = { $in: ['SKIP', 'DEFER'] };
          break;
        case 'BLOCKED':
          filter.$or = [
            { validationStatus: 'INVALID', resolutionAction: { $nin: ['SKIP', 'DEFER'] } },
            {
              validationStatus: 'VALID',
              matchStatus: { $in: BLOCKING_MATCH_STATUSES },
              resolutionAction: 'PENDING',
            },
          ];
          break;
        case 'NEEDS_REVIEW':
          filter.$or = [
            { validationStatus: { $in: ['INVALID', 'DUPLICATE'] }, resolutionAction: 'PENDING' },
            {
              validationStatus: 'VALID',
              matchStatus: { $in: [...BLOCKING_MATCH_STATUSES, 'SUGGESTED_MATCH'] },
              resolutionAction: 'PENDING',
            },
          ];
          break;
        case 'FAILED':
          filter.executionStatus = 'FAILED';
          break;
        default:
          break;
      }
    }

    if (exportType === 'issues') {
      filter.$or = [
        { validationStatus: { $in: ['INVALID', 'DUPLICATE'] } },
        { resolutionAction: 'SKIP' },
        { executionStatus: 'FAILED' },
        {
          matchStatus: {
            $in: [
              'EXISTING_CONFLICT',
              'PIN_CONFLICT',
              'DEVICE_CONFLICT',
              'DEVICE_PIN_INCOMPATIBLE',
              'DEVICE_PIN_ALREADY_EXISTS',
              'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
              'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
              'STALE_DEVICE_ASSOCIATION',
              'MANUAL_REVIEW',
              'ARCHIVED_MATCH',
            ],
          },
          resolutionAction: 'PENDING',
        },
      ];
    }

    if (search && String(search).trim()) {
      const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const searchOr = [
        { 'normalizedData.fullName': rx },
        { 'normalizedData.legacyMemberId': rx },
        { 'normalizedData.biometricPin': rx },
        { 'normalizedData.phone': rx },
        { 'normalizedData.planName': rx },
      ];
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, { $or: searchOr }];
        delete filter.$or;
      } else {
        filter.$or = searchOr;
      }
    }

    const sortDir = String(sortOrder).toLowerCase() === 'desc' ? -1 : 1;
    const sortMap = {
      rowIndex: { rowIndex: sortDir },
      memberId: { 'normalizedData.legacyMemberId': sortDir, rowIndex: 1 },
      name: { 'normalizedData.fullName': sortDir, rowIndex: 1 },
      startDate: { 'normalizedData.startDate': sortDir, rowIndex: 1 },
      expiryDate: { 'normalizedData.expiryDate': sortDir, rowIndex: 1 },
    };
    const sortSpec = sortMap[sortBy] || sortMap.rowIndex;

    const pageSize = exportType === 'issues' ? 10000 : Math.min(500, Math.max(1, Number(limit) || 25));
    const skip = exportType === 'issues' ? 0 : (Math.max(1, Number(page) || 1) - 1) * pageSize;
    const [records, total, reconciliationSummary] = await Promise.all([
      MigrationStagingRecord.find(filter)
        .sort(sortSpec)
        .skip(skip)
        .limit(pageSize)
        .populate('matchedClientProfileId', 'clientId legacyMemberId name phone email isDeleted status')
        .populate('matchedEmployeeId', 'employeeId legacyEmployeeId fullName phone email biometricUserId isDeleted employmentStatus')
        .lean(),
      MigrationStagingRecord.countDocuments(filter),
      computeSessionReconciliationSummary(req.params.id, tenantId),
    ]);

    res.json({
      success: true,
      records,
      total,
      page: Number(page) || 1,
      limit: pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      reconciliationSummary,
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.resolveConflict = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const {
      action,
      resolutionAction,
      targetClientProfileId = null,
      targetEmployeeId = null,
      correctedData = null,
      mergeChoices = null,
      resolvedIdentifiers = null,
      resolutionNote = '',
      deviceConfirmed = false,
    } = req.body;
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId }).lean();
    if (session && session.migrationType === 'FINANCE') {
      const rec = await MigrationStagingRecord.findOne({
        _id: req.params.recordId,
        sessionId: session._id,
        tenantId,
      });
      if (!rec) return res.status(404).json({ success: false, message: 'Staging record not found.' });
      const chosenAction = action || resolutionAction || rec.resolutionAction;
      if (targetClientProfileId && mongoose.Types.ObjectId.isValid(targetClientProfileId)) {
        const profile = await ClientProfile.findOne({ _id: targetClientProfileId, tenantId }).lean();
        if (!profile) return res.status(404).json({ success: false, message: 'Selected member not found in this gym.' });
        rec.matchedClientProfileId = profile._id;
        rec.matchedBiometricPin = profile.biometricUserId || '';
        rec.matchStatus = profile.isDeleted ? 'ARCHIVED_MATCH' : 'VERIFIED_MATCH';
        rec.matchEvidence = [`Manually matched to ${profile.fullName} (${profile.clientId || profile.phone || 'Member'})`];
        if (!action && !resolutionAction) rec.resolutionAction = 'CREATE_NEW';
      }
      if (correctedData && typeof correctedData === 'object') {
        rec.normalizedData = { ...(rec.normalizedData || {}), ...correctedData };
        rec.validationStatus = 'VALID';
        rec.validationErrors = [];
      }
      if (chosenAction) rec.resolutionAction = chosenAction;
      if (chosenAction === 'CREATE_NEW' && rec.validationStatus === 'DUPLICATE') {
        rec.validationStatus = 'VALID';
      }
      rec.resolutionNote = String(resolutionNote || '').trim();
      rec.resolvedBy = req.user._id;
      rec.resolvedAt = new Date();
      await rec.save();
      return res.json({ success: true, record: rec });
    }
    const record = await resolveStagingConflict({
      sessionId: req.params.id,
      recordId: req.params.recordId,
      tenantId,
      action: action || resolutionAction,
      targetClientProfileId,
      targetEmployeeId,
      correctedData,
      mergeChoices,
      resolvedIdentifiers,
      resolutionNote,
      deviceConfirmed,
      actorUserId: req.user._id,
    });
    res.json({ success: true, record });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      success: false,
      message: err.message,
      validationIssues: err.validationIssues || undefined,
    });
  }
};

exports.getConflictDetail = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const detail = await getStagingConflictDetail({
      sessionId: req.params.id,
      recordId: req.params.recordId,
      tenantId,
    });
    res.json({ success: true, ...detail });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.validateConflictIdentifier = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId }).select('config').lean();
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });
    const record = await MigrationStagingRecord.findOne({
      _id: req.params.recordId,
      sessionId: req.params.id,
      tenantId,
    }).select('category matchedClientProfileId matchedEmployeeId').lean();
    if (!record) return res.status(404).json({ success: false, message: 'Staging record not found.' });
    const result = await validateCandidateIdentifier({
      tenantId,
      sessionId: req.params.id,
      excludeRecordId: record._id,
      excludeClientProfileId: req.body?.excludeClientProfileId || null,
      excludeEmployeeId: req.body?.excludeEmployeeId || null,
      candidateId: req.body?.gymosMemberId || '',
      candidatePin: req.body?.biometricPin || '',
      category: record.category,
      selectedDeviceIds: session.config?.selectedDeviceIds || [],
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.undoConflictResolution = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const record = await undoStagingResolution({
      sessionId: req.params.id,
      recordId: req.params.recordId,
      tenantId,
      actorUserId: req.user._id,
    });
    res.json({ success: true, record });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.bulkResolveConflicts = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const result = await bulkResolveStagingConflicts({
      sessionId: req.params.id,
      tenantId,
      recordIds: req.body?.recordIds || [],
      action: req.body?.action,
      resolutionNote: req.body?.resolutionNote || '',
      actorUserId: req.user._id,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.generatePreview = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId });
    if (session && session.migrationType === 'FINANCE') {
      const summary = await buildFinancialPreviewSummary(session);
      session.previewSummary = summary;
      session.status = summary.recordsRequiringCorrection > 0 ? 'REVIEW_REQUIRED' : 'READY';
      await session.save();
      return res.json({ success: true, previewSummary: summary, session });
    }
    const result = await generateMigrationPreview({
      sessionId: req.params.id,
      tenantId,
      actorUserId: req.user._id,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.approveSession = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await approveMigrationSession({
      sessionId: req.params.id,
      tenantId,
      actorUserId: req.user._id,
      note: req.body?.note || '',
    });
    res.json({ success: true, session });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message, code: err.code });
  }
};

exports.executeSession = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId });
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });

    const leaseActive = Boolean(
      session.status === 'RUNNING' &&
      session.executionLease?.ownerId &&
      session.executionLease?.expiresAt &&
      new Date(session.executionLease.expiresAt).getTime() > Date.now()
    );
    if (leaseActive) {
      return res.status(200).json({
        success: true,
        alreadyRunning: true,
        sessionId: String(session._id),
        progress: session.progress,
        message: 'Migration execution is already in progress.',
      });
    }

    if (session.migrationType === 'FINANCE') {
      if (!session.config?.financialConfirmedNoCharge && !req.body?.confirmNoCharge) {
        return res.status(400).json({
          success: false,
          message: 'Please confirm that importing historical financial records will not charge members.',
        });
      }
      const leaseOwnerId = `http-finance-${process.pid}-${Date.now()}`;
      const leaseNow = new Date();
      const leaseExpiresAt = new Date(leaseNow.getTime() + 10 * 60 * 1000);
      const claimed = await MigrationSession.findOneAndUpdate(
        {
          _id: session._id,
          tenantId: session.tenantId,
          $or: [
            { 'executionLease.expiresAt': null },
            { 'executionLease.expiresAt': { $lt: leaseNow } },
          ],
        },
        {
          $set: {
            status: 'RUNNING',
            'executionLease.ownerId': leaseOwnerId,
            'executionLease.acquiredAt': leaseNow,
            'executionLease.expiresAt': leaseExpiresAt,
            'progress.stage': 'IMPORTING_FINANCIAL_RECORDS',
            'progress.startedAt': leaseNow,
            ...(req.body?.confirmNoCharge ? { 'config.financialConfirmedNoCharge': true } : {}),
          },
        },
        { returnDocument: 'after' }
      );
      if (!claimed) {
        return res.status(200).json({
          success: true,
          alreadyRunning: true,
          sessionId: String(session._id),
          progress: session.progress,
          message: 'Financial migration execution is already in progress.',
        });
      }

      try {
        const updatedSession = await executeFinancialSession({ session: claimed, actorUserId: req.user._id });
        return res.status(200).json({
          success: true,
          session: updatedSession,
          sessionId: String(updatedSession._id),
          progress: updatedSession.progress,
          reconciliationReport: updatedSession.reconciliationReport,
          message: 'Financial migration execution completed.',
        });
      } finally {
        await MigrationSession.updateOne(
          { _id: claimed._id, 'executionLease.ownerId': leaseOwnerId },
          { $set: { 'executionLease.ownerId': null, 'executionLease.expiresAt': null } }
        ).catch(() => {});
      }
    }

    const availability = getMigrationExecutionAvailability();
    if (!availability.available) {
      return res.status(503).json({
        success: false,
        code: 'EXECUTION_SERVICE_UNAVAILABLE',
        message: availability.userMessage,
      });
    }

    const dispatch = await enqueueMigrationJob({
      sessionId: session._id,
      tenantId,
      actorUserId: req.user._id,
      batchSize: Number(req.body?.batchSize) || 200,
    });

    if (dispatch.alreadyQueued) {
      return res.status(200).json({
        success: true,
        alreadyRunning: true,
        sessionId: String(session._id),
        progress: session.progress,
        message: 'Migration execution is already in progress.',
      });
    }

    res.status(202).json({
      success: true,
      queuedViaBullMQ: dispatch.queuedVia === 'BULLMQ',
      executionMode: dispatch.queuedVia,
      sessionId: String(session._id),
      message: 'Migration execution started in background.',
    });
  } catch (err) {
    const safeMsg = /redis|bullmq/i.test(String(err?.message || ''))
      ? 'Background migration processor is temporarily busy. Please try again in a few moments.'
      : err.message;
    res.status(err.statusCode || 500).json({ success: false, message: safeMsg });
  }
};

exports.pauseSession = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOneAndUpdate(
      { _id: req.params.id, tenantId, status: 'RUNNING' },
      { $set: { status: 'PAUSED' } },
      { returnDocument: 'after' }
    );
    if (!session) return res.status(409).json({ success: false, message: 'Only RUNNING migrations can be paused.' });
    res.json({ success: true, session });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.cancelSession = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOneAndUpdate(
      { _id: req.params.id, tenantId, status: { $nin: ['COMPLETED', 'ROLLED_BACK'] } },
      { $set: { status: 'CANCELLED' } },
      { returnDocument: 'after' }
    );
    if (!session) return res.status(409).json({ success: false, message: 'Migration session cannot be cancelled.' });
    res.json({ success: true, session });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.deleteDraftSession = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId });
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });

    const protectedStatuses = ['COMPLETED', 'PARTIALLY_COMPLETED', 'RUNNING', 'ROLLBACK_IN_PROGRESS', 'ROLLED_BACK'];
    if (protectedStatuses.includes(session.status)) {
      return res.status(409).json({
        success: false,
        message: 'Completed, active, or rolled-back migration sessions cannot be deleted.',
      });
    }

    const committedCount = await MigrationStagingRecord.countDocuments({
      sessionId: session._id,
      tenantId,
      $or: [
        { executionStatus: 'PROCESSED' },
        { createdTargetId: { $ne: null } },
      ],
    });
    if (committedCount > 0 || Number(session?.progress?.successCount || 0) > 0) {
      return res.status(409).json({
        success: false,
        message: 'Sessions with committed business records cannot be deleted.',
      });
    }

    await MigrationStagingRecord.deleteMany({ sessionId: session._id, tenantId });
    await MigrationSession.deleteOne({ _id: session._id, tenantId });
    res.json({ success: true, deletedSessionId: String(session._id) });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.previewRollback = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId });
    if (session && session.migrationType === 'FINANCE') {
      const preview = await previewFinancialRollback({ session });
      return res.json({ success: true, preview });
    }
    const preview = await previewMigrationRollback({ sessionId: req.params.id, tenantId });
    res.json({ success: true, preview });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.executeRollback = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId });
    if (session && session.migrationType === 'FINANCE') {
      const updated = await executeFinancialRollback({ session, actorUserId: req.user._id });
      return res.json({ success: true, session: updated });
    }
    const result = await executeMigrationRollback({
      sessionId: req.params.id,
      tenantId,
      actorUserId: req.user._id,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.updateCutoverChecklist = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOneAndUpdate(
      { _id: req.params.id, tenantId },
      { $set: { cutoverChecklist: req.body?.checklist || {} } },
      { returnDocument: 'after' }
    );
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });
    res.json({ success: true, session });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.downloadTemplate = async (req, res) => {
  try {
    const category = String(req.params.category || 'MEMBERS').toUpperCase();
    const format = String(req.query.format || 'xlsx').toLowerCase();
    const tpl = await generateImportTemplate({ category, format });
    res.setHeader('Content-Type', tpl.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${tpl.fileName}"`);
    res.send(tpl.buffer);
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.listDeviceCapabilities = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const devices = await BiometricDevice.find({ tenantId, isActive: true }).lean();
    res.json({
      success: true,
      devices: devices.map(getDeviceDiscoveryCapabilityMatrix),
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.requestDeviceDiscovery = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const result = await requestReadOnlyDeviceUserDiscovery({
      deviceId: req.params.deviceId,
      tenantId,
      adminUser: req.user,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.getDeviceDiscoveredUsers = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const result = await getDiscoveredUsersForDevice({
      deviceId: req.params.deviceId,
      tenantId,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.importDeviceUsersToSession = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const result = await importDiscoveredDeviceUsersToSession({
      sessionId: req.params.id,
      tenantId,
      deviceId: req.body.deviceId,
      users: req.body.users || null,
      actorUserId: req.user._id,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.listPresets = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { category } = req.query;
    const filter = { tenantId };
    if (category) filter.category = String(category).toUpperCase();
    const presets = await MigrationTemplatePreset.find(filter).sort({ createdAt: -1 }).lean();
    res.json({ success: true, presets });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.savePreset = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { name, category, mappings } = req.body || {};
    if (!name || !category || !mappings || typeof mappings !== 'object') {
      return res.status(400).json({ success: false, message: 'Preset name, category, and mappings are required.' });
    }
    const preset = await MigrationTemplatePreset.findOneAndUpdate(
      { tenantId, category: String(category).toUpperCase(), name: String(name).trim() },
      { $set: { mappings, createdBy: req.user._id } },
      { upsert: true, returnDocument: 'after' }
    );
    res.json({ success: true, preset });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.searchSessionMembers = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const q = String(req.query.q || '').trim();
    const filter = { tenantId };
    if (q) {
      const safe = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { fullName: { $regex: safe, $options: 'i' } },
        { phone: { $regex: safe, $options: 'i' } },
        { email: { $regex: safe, $options: 'i' } },
        { clientId: { $regex: safe, $options: 'i' } },
        { legacyMemberId: { $regex: safe, $options: 'i' } },
        { biometricUserId: { $regex: safe, $options: 'i' } },
      ];
    }
    const members = await ClientProfile.find(filter)
      .select('_id fullName phone email clientId legacyMemberId biometricUserId branchId status isDeleted')
      .sort({ isDeleted: 1, fullName: 1 })
      .limit(20)
      .lean();
    res.json({ success: true, members });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.getSessionPlans = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId }).lean();
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });
    const [planRecon, orgEntities] = await Promise.all([
      extractUniquePlansFromStaging({ sessionId: session._id, tenantId }),
      extractOrganizationEntitiesFromStaging({ sessionId: session._id, tenantId }),
    ]);
    res.json({
      success: true,
      ...planRecon,
      organizationEntities: orgEntities,
      planMappings: session.config?.planMappings || {},
      trainerMappings: session.config?.trainerMappings || {},
      branchMappings: session.config?.branchMappings || {},
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.restageSession = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId });
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });
    if (session.status === 'RUNNING') {
      return res.status(409).json({ success: false, message: 'Cannot re-stage while migration is running.' });
    }

    const { sourceId } = req.body || {};
    const targetSources = sourceId
      ? session.sources.filter((s) => s.sourceId === sourceId)
      : session.sources;

    const results = [];
    for (const src of targetSources) {
      const existingRows = await MigrationStagingRecord.find({
        sessionId: session._id,
        tenantId,
        sourceId: src.sourceId,
      })
        .sort({ rowIndex: 1 })
        .select('rowIndex sourceRowNumber sourceFileName rawRow resolutionAction resolvedAt resolvedBy executionStatus')
        .lean();
      if (existingRows.length === 0) continue;
      const priorManualResolutions = new Map();
      for (const er of existingRows) {
        if (er.executionStatus === 'PENDING' && er.resolvedAt && er.resolutionAction && er.resolutionAction !== 'PENDING') {
          priorManualResolutions.set(er.rowIndex, {
            resolutionAction: er.resolutionAction,
            resolvedAt: er.resolvedAt,
            resolvedBy: er.resolvedBy || null,
          });
        }
      }
      await MigrationStagingRecord.deleteMany({
        sessionId: session._id,
        tenantId,
        sourceId: src.sourceId,
        executionStatus: 'PENDING',
      });
      const mapping = (session.columnMappings && session.columnMappings[src.sourceId]) || {};
      const staged = shouldUseLegacyFinancialPipeline(session, src.category)
        ? await stageAndReconcileFinancialRows({
            session,
            sourceId: src.sourceId,
            category: src.category,
            rows: existingRows.map((r) => r.rawRow),
            mapping,
          })
        : await stageAndReconcileSourceRows({
            session,
            sourceId: src.sourceId,
            sourceFileName: src.fileName || existingRows[0]?.sourceFileName || '',
            rowNumbers: existingRows.map((r) => r.sourceRowNumber || 0),
            headerRowOffset: src.detectedHeaderRow || 1,
            category: src.category,
            rows: existingRows.map((r) => r.rawRow),
            mapping,
          });
      if (priorManualResolutions.size > 0) {
        const blockingStatuses = [
          'DEVICE_PIN_INCOMPATIBLE',
          'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
          'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
          'STALE_DEVICE_ASSOCIATION',
        ];
        const ops = [];
        for (const [rowIdx, resInfo] of priorManualResolutions.entries()) {
          ops.push({
            updateOne: {
              filter: {
                sessionId: session._id,
                tenantId,
                sourceId: src.sourceId,
                rowIndex: rowIdx,
                validationStatus: 'VALID',
                matchStatus: { $nin: blockingStatuses },
              },
              update: {
                $set: {
                  resolutionAction: resInfo.resolutionAction,
                  resolvedAt: resInfo.resolvedAt,
                  resolvedBy: resInfo.resolvedBy,
                },
              },
            },
          });
        }
        if (ops.length > 0) await MigrationStagingRecord.bulkWrite(ops, { ordered: false });
      }
      results.push({ sourceId: src.sourceId, ...staged });
    }

    await recalculateSessionTotals(session, tenantId);
    const planRecon = await extractUniquePlansFromStaging({ sessionId: session._id, tenantId });
    res.json({ success: true, results, totals: session.totals, ...planRecon });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.downloadErrorReport = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const scope = String(req.query.scope || 'failed').toLowerCase();
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId })
      .populate('branchId', 'name code')
      .lean();
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });

    const baseFilter = { sessionId: req.params.id, tenantId };
    if (scope !== 'all') {
      baseFilter.$or = [
        { validationStatus: { $in: ['INVALID', 'DUPLICATE'] } },
        { executionStatus: 'FAILED' },
        { matchStatus: { $in: ['EXISTING_CONFLICT', 'PIN_CONFLICT', 'DEVICE_CONFLICT', 'MANUAL_REVIEW'] }, resolutionAction: 'PENDING' },
      ];
    }

    const [records, syncSummary, syncDetails] = await Promise.all([
      MigrationStagingRecord.find(baseFilter).sort({ rowIndex: 1 }).lean(),
      computeSessionBiometricSyncSummary({ sessionId: session._id, tenantId }),
      getSessionBiometricSyncDetails({ sessionId: session._id, tenantId, page: 1, limit: 10000 }).catch(() => ({ records: [] })),
    ]);

    const syncByPin = new Map();
    const syncByTargetId = new Map();
    for (const sr of syncDetails.records || []) {
      if (sr.biometricUserId && !syncByPin.has(sr.biometricUserId)) {
        syncByPin.set(sr.biometricUserId, sr);
      }
      if (sr.clientProfileId && !syncByTargetId.has(String(sr.clientProfileId))) {
        syncByTargetId.set(String(sr.clientProfileId), sr);
      }
    }

    const csvEscape = (v) => `"${String(neutralizeFormulaForExport(v ?? '')).replace(/"/g, '""')}"`;
    const lines = [];

    if (scope === 'all') {
      lines.push(['Migration Report', session.name, `Type: ${session.migrationType || 'MEMBERS'}`, `Status: ${session.status}`, `Branch: ${session.branchId?.name || 'Default'}`, `Generated: ${new Date().toISOString()}`].map(csvEscape).join(','));
      lines.push(['Summary', `Total: ${session.progress?.total || records.length}`, `Imported/Reconciled: ${session.progress?.succeeded || 0}`, `Skipped: ${session.progress?.skipped || 0}`, `Failed: ${session.progress?.failed || 0}`, `Biometric Associations: ${syncSummary.totalAssociations || 0}`, `Biometric Synchronized: ${syncSummary.acknowledged || 0}`, `Biometric Failed: ${syncSummary.failed || 0}`].map(csvEscape).join(','));
      lines.push('');
    }

    const headers = [
      'Row',
      'Category',
      'Name',
      'OriginalId',
      'BiometricPIN',
      'Phone',
      'Email',
      'ValidationStatus',
      'MatchStatus',
      'ExecutionStatus',
      'FailureReason',
      'AffectedField',
      'SuggestedResolution',
      'RetryEligible',
      'BiometricSyncStatus',
      'BiometricDevice',
      'BiometricError',
    ];
    lines.push(headers.join(','));

    for (const r of records) {
      const d = r.normalizedData || {};
      const isFailed = r.executionStatus === 'FAILED' || ['INVALID', 'DUPLICATE'].includes(r.validationStatus);
      const classified = isFailed
        ? classifyStagingFailure({
            errorMessage: r.executionError,
            validationErrors: r.validationErrors,
            matchStatus: r.matchStatus,
            matchEvidence: r.matchEvidence,
            record: r,
            sessionRecentErrors: session.progress?.recentErrors || [],
          })
        : { failureReason: '', affectedField: '', suggestedResolution: '', retryEligible: false };

      const resolvedPin = String(
        d.biometricPin ||
        d.proposedBiometricPin ||
        (session.config?.biometricMode === 'SAME_AS_MEMBER_ID' ? d.legacyMemberId : '') ||
        ''
      ).trim();
      const bioInfo =
        (r.createdTargetId ? syncByTargetId.get(String(r.createdTargetId)) : null) ||
        (resolvedPin ? syncByPin.get(resolvedPin) : null) ||
        null;

      const cols = [
        r.rowIndex + 1,
        r.category,
        d.fullName || '',
        d.legacyMemberId || d.legacyEmployeeId || d.memberRef || '',
        resolvedPin || bioInfo?.biometricUserId || '',
        d.phone || '',
        d.email || '',
        r.validationStatus,
        r.matchStatus,
        r.executionStatus,
        r.executionStatus === 'PROCESSED' ? '' : classified.failureReason,
        r.affectedField || classified.affectedField,
        r.suggestedResolution || classified.suggestedResolution,
        isFailed ? (r.retryEligible !== false ? 'Yes' : 'No') : 'N/A',
        bioInfo?.syncStatus || '',
        bioInfo?.deviceName || '',
        bioInfo?.failureReason || '',
      ].map(csvEscape);
      lines.push(cols.join(','));
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="migration-${scope === 'all' ? 'report' : 'errors'}-${req.params.id}.csv"`
    );
    res.send(lines.join('\n'));
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.getBranchesAndDevices = async (req, res) => {
  try {
    const Branch = require('../models/Branch');
    const BridgeRegistration = require('../models/BridgeRegistration');
    const { getDeviceConnectivityInfo } = require('../services/biometricDeviceService');
    const tenantId = getTenantId(req);

    const [branches, devices, bridges] = await Promise.all([
      Branch.find({ tenantId }).select('_id name city branchCode code').lean(),
      BiometricDevice.find({
        tenantId,
        isDeleted: { $ne: true },
        status: { $nin: ['DELETED', 'REPLACED'] },
        isActive: { $ne: false },
      }).lean(),
      BridgeRegistration.find({ tenantId, status: { $ne: 'REVOKED' } })
        .select('branchId bridgeName status lastHeartbeatAt')
        .lean(),
    ]);

    const bridgeByBranch = new Map();
    for (const br of bridges) {
      if (br.branchId) bridgeByBranch.set(String(br.branchId), br);
    }

    const enrichedDevices = devices.map((d) => {
      const cap = getDeviceDiscoveryCapabilityMatrix(d);
      const bridge = bridgeByBranch.get(String(d.branchId)) || null;
      const conn = getDeviceConnectivityInfo(d, bridge);
      return {
        _id: String(d._id),
        branchId: String(d.branchId),
        deviceName: d.deviceName,
        serialNumber: d.serialNumber,
        manufacturer: d.manufacturer,
        model: d.model,
        devicePurpose: d.devicePurpose || 'CHECK_IN',
        status: conn.effectiveStatus,
        effectiveStatus: conn.effectiveStatus,
        connectivityState: conn.connectivityState,
        connectionStatus: conn.effectiveStatus,
        isOnline: conn.isOnline,
        lastSeenAt: conn.lastSeenAt,
        lastHeartbeatAt: conn.lastHeartbeatAt,
        gymosConnectAvailable: conn.bridgeOnline,
        bridgeName: bridge?.bridgeName || null,
        capability: cap,
        discoveredUsersCount: (d.discoveredUsers || []).length,
      };
    });

    res.json({
      success: true,
      branches: branches.map((b) => {
        const br = bridgeByBranch.get(String(b._id));
        const brHbMs = br?.lastHeartbeatAt ? new Date(br.lastHeartbeatAt).getTime() : 0;
        const brOnline = Boolean(br && br.status === 'ONLINE' && (!brHbMs || Date.now() - brHbMs <= 5 * 60 * 1000));
        return {
          _id: String(b._id),
          name: b.name,
          city: b.city || '',
          code: b.branchCode || b.code || '',
          gymosConnectOnline: brOnline,
        };
      }),
      devices: enrichedDevices,
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.getBiometricSyncStatus = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const summary = await computeSessionBiometricSyncSummary({ sessionId: req.params.id, tenantId });
    res.json({ success: true, biometricSyncSummary: summary });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.retryBiometricSync = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const result = await retrySessionBiometricSync({
      sessionId: req.params.id,
      tenantId,
      actorUserId: req.user._id,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.listBiometricSyncRecords = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { search = '', status = 'ALL', page = 1, limit = 25 } = req.query;
    const result = await getSessionBiometricSyncDetails({
      sessionId: req.params.id,
      tenantId,
      search,
      status,
      page,
      limit,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.listFailedRecords = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { search = '', page = 1, limit = 25 } = req.query;
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId }).lean();
    if (!session) return res.status(404).json({ success: false, message: 'Migration session not found.' });

    // Auto-mark verified DUPLICATE rows as intentionally SKIPPED when their original row
    // is already PROCESSED or the duplicate is explicitly marked SKIP (prevents false failures).
    const dupCandidates = await MigrationStagingRecord.find({
      sessionId: session._id,
      tenantId,
      validationStatus: 'DUPLICATE',
      executionStatus: { $ne: 'SKIPPED' },
    })
      .select('_id resolutionAction duplicateOfRecordId')
      .lean();
    if (dupCandidates.length > 0) {
      const origIds = dupCandidates.map((d) => d.duplicateOfRecordId).filter(Boolean);
      const processedOrigs = origIds.length > 0
        ? await MigrationStagingRecord.find({
            _id: { $in: origIds },
            tenantId,
            executionStatus: 'PROCESSED',
          }).select('_id').lean()
        : [];
      const processedOrigSet = new Set(processedOrigs.map((p) => String(p._id)));
      const toSkipIds = dupCandidates
        .filter((d) => d.resolutionAction === 'SKIP' || (d.duplicateOfRecordId && processedOrigSet.has(String(d.duplicateOfRecordId))))
        .map((d) => d._id);
      if (toSkipIds.length > 0) {
        await MigrationStagingRecord.updateMany(
          { _id: { $in: toSkipIds }, tenantId, executionStatus: { $ne: 'PROCESSED' } },
          {
            $set: {
              executionStatus: 'SKIPPED',
              retryEligible: false,
              executionError: 'Duplicate row intentionally skipped (original record already imported).',
            },
          }
        );
      }
    }

    const baseOr = [
      { executionStatus: 'FAILED' },
      { validationStatus: { $in: ['INVALID', 'DUPLICATE'] }, executionStatus: { $ne: 'SKIPPED' } },
      {
        matchStatus: { $in: ['EXISTING_CONFLICT', 'PIN_CONFLICT', 'DEVICE_CONFLICT', 'MANUAL_REVIEW'] },
        resolutionAction: 'PENDING',
        executionStatus: { $ne: 'PROCESSED' },
      },
    ];
    const filter = { sessionId: session._id, tenantId, $or: baseOr };
    if (search && String(search).trim()) {
      const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$and = [
        { $or: baseOr },
        {
          $or: [
            { 'normalizedData.fullName': rx },
            { 'normalizedData.legacyMemberId': rx },
            { 'normalizedData.legacyEmployeeId': rx },
            { 'normalizedData.biometricPin': rx },
            { 'normalizedData.phone': rx },
            { executionError: rx },
            { validationErrors: rx },
          ],
        },
      ];
      delete filter.$or;
    }

    const pageSize = Math.min(200, Math.max(1, Number(limit) || 25));
    const pageNum = Math.max(1, Number(page) || 1);
    const skip = (pageNum - 1) * pageSize;

    // Dynamically revalidate stale retryEligible:false records against live MongoDB
    // quarantine reservations and parent ClientProfiles so cleared blockers immediately
    // become selectable and retry-eligible without requiring manual flags reset.
    const staleBlocked = await MigrationStagingRecord.find({
      sessionId: session._id,
      tenantId,
      executionStatus: 'FAILED',
      validationStatus: 'VALID',
      retryEligible: false,
    })
      .select('_id category executionError normalizedData.legacyMemberId normalizedData.memberRef normalizedData.biometricPin')
      .lean();

    if (staleBlocked.length > 0) {
      const IdentityReservation = mongoose.models.IdentityReservation || require('../models/IdentityReservation');
      const [qDocs, failedMembers] = await Promise.all([
        IdentityReservation.find({ tenantId, status: 'QUARANTINED' }).select('numericId').lean(),
        MigrationStagingRecord.find({
          sessionId: session._id,
          tenantId,
          category: { $in: ['MEMBERS', 'ACTIVE_MEMBERS', 'ALL_MEMBERS'] },
          executionStatus: 'FAILED',
          validationStatus: 'VALID',
        })
          .select('normalizedData.legacyMemberId normalizedData.biometricPin')
          .lean(),
      ]);
      const quarantinedPins = new Set(qDocs.map((q) => String(q.numericId || '').trim()).filter(Boolean));
      const recoverableParentRefs = new Set();
      for (const fm of failedMembers) {
        const lid = String(fm.normalizedData?.legacyMemberId || '').trim();
        const pin = String(fm.normalizedData?.biometricPin || '').trim();
        if ((lid && !quarantinedPins.has(lid)) || (pin && !quarantinedPins.has(pin))) {
          if (lid) recoverableParentRefs.add(lid.toUpperCase());
          if (pin) recoverableParentRefs.add(pin.toUpperCase());
        }
      }

      const depRefs = staleBlocked
        .map((r) => String(r.normalizedData?.legacyMemberId || r.normalizedData?.memberRef || '').trim())
        .filter(Boolean);
      const liveProfiles = depRefs.length > 0
        ? await ClientProfile.find({
            tenantId,
            $or: [{ legacyMemberId: { $in: depRefs } }, { clientId: { $in: depRefs } }],
          })
            .select('legacyMemberId clientId')
            .lean()
        : [];
      const liveRefSet = new Set();
      for (const lp of liveProfiles) {
        if (lp.legacyMemberId) liveRefSet.add(String(lp.legacyMemberId).trim().toUpperCase());
        if (lp.clientId) liveRefSet.add(String(lp.clientId).trim().toUpperCase());
      }

      const reenableOps = [];
      for (const sb of staleBlocked) {
        const errText = String(sb.executionError || '');
        const lid = String(sb.normalizedData?.legacyMemberId || sb.normalizedData?.memberRef || '').trim();
        const pin = String(sb.normalizedData?.biometricPin || '').trim();

        if (/QUARANTINED_BIOMETRIC_ID/i.test(errText)) {
          const stillQuarantined = (lid && quarantinedPins.has(lid)) || (pin && quarantinedPins.has(pin));
          if (!stillQuarantined) {
            reenableOps.push({
              updateOne: {
                filter: { _id: sb._id, tenantId },
                update: {
                  $set: {
                    retryEligible: true,
                    executionError: 'Quarantine cleared — ready to retry.',
                    suggestedResolution: 'Run Recover Failed Migration to import this member with original ID/PIN.',
                  },
                },
              },
            });
          }
        } else if (/Waiting for parent member recovery|member not found/i.test(errText)) {
          const refUpper = lid.toUpperCase();
          if (refUpper && liveRefSet.has(refUpper)) {
            reenableOps.push({
              updateOne: {
                filter: { _id: sb._id, tenantId },
                update: {
                  $set: {
                    retryEligible: true,
                    executionError: 'Parent member now exists — ready to retry.',
                    suggestedResolution: 'Run Recover Failed Migration to link this record to its recovered parent.',
                  },
                },
              },
            });
          } else if (refUpper && recoverableParentRefs.has(refUpper)) {
            reenableOps.push({
              updateOne: {
                filter: { _id: sb._id, tenantId },
                update: {
                  $set: {
                    retryEligible: true,
                    executionError: 'Parent member is now eligible — run Recover Failed Migration.',
                    suggestedResolution: 'Recover parent member and dependent records together.',
                  },
                },
              },
            });
          }
        }
      }

      if (reenableOps.length > 0) {
        await MigrationStagingRecord.bulkWrite(reenableOps, { ordered: false });
      }
    }

    const [records, total, allEligibleDocs] = await Promise.all([
      MigrationStagingRecord.find(filter).sort({ rowIndex: 1 }).skip(skip).limit(pageSize).lean(),
      MigrationStagingRecord.countDocuments(filter),
      MigrationStagingRecord.find({ sessionId: session._id, tenantId, $or: baseOr, retryEligible: { $ne: false } })
        .select('_id')
        .limit(5000)
        .lean(),
    ]);

    const recentErrors = session.progress?.recentErrors || [];
    const formatted = records.map((r) => {
      const d = r.normalizedData || {};
      const classified = classifyStagingFailure({
        errorMessage: r.executionError,
        validationErrors: r.validationErrors,
        matchStatus: r.matchStatus,
        matchEvidence: r.matchEvidence,
        record: r,
        sessionRecentErrors: recentErrors,
      });
      return {
        _id: String(r._id),
        rowNumber: r.rowIndex + 1,
        category: r.category,
        name: d.fullName || [d.firstName, d.lastName].filter(Boolean).join(' ').trim() || 'Unnamed record',
        originalId: d.legacyMemberId || d.legacyEmployeeId || d.memberRef || '',
        biometricPin: d.biometricPin || '',
        phone: d.phone || '',
        email: d.email || '',
        branchName: d.branchName || '',
        failureReason: classified.failureReason,
        affectedField: r.affectedField || classified.affectedField,
        suggestedResolution: r.suggestedResolution || classified.suggestedResolution,
        retryEligible: r.retryEligible !== false,
        executionStatus: r.executionStatus,
        validationStatus: r.validationStatus,
        matchStatus: r.matchStatus,
        normalizedData: d,
      };
    });

    res.json({
      success: true,
      records: formatted,
      total,
      page: pageNum,
      limit: pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      allEligibleIds: allEligibleDocs.map((d) => String(d._id)),
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.updateAndResolveFailedRecord = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { updates = {}, retryNow = false } = req.body || {};
    const record = await MigrationStagingRecord.findOne({
      _id: req.params.recordId,
      sessionId: req.params.id,
      tenantId,
    });
    if (!record) return res.status(404).json({ success: false, message: 'Staging record not found.' });
    if (record.executionStatus === 'PROCESSED') {
      return res.status(409).json({ success: false, message: 'Already processed records cannot be modified here.' });
    }

    const nextData = { ...(record.normalizedData || {}) };
    const allowedFields = [
      'fullName',
      'phone',
      'email',
      'legacyMemberId',
      'legacyEmployeeId',
      'biometricPin',
      'dateOfBirth',
      'joiningDate',
      'startDate',
      'expiryDate',
      'branchName',
      'planName',
      'department',
      'designation',
      'memberRef',
      'amount',
    ];
    for (const key of allowedFields) {
      if (updates[key] !== undefined) {
        nextData[key] = typeof updates[key] === 'string' ? updates[key].trim() : updates[key];
      }
    }

    const errors = [];
    if (['MEMBERS', 'EMPLOYEES', 'TRAINERS'].includes(record.category) && !nextData.fullName) {
      errors.push('Full name is required.');
    }
    if (nextData.phone) {
      const digits = String(nextData.phone).replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 15) {
        errors.push(`Invalid phone number "${nextData.phone}".`);
      }
    }
    if (nextData.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(nextData.email))) {
      errors.push(`Invalid email address "${nextData.email}".`);
    }

    record.normalizedData = nextData;
    record.markModified('normalizedData');
    record.validationErrors = errors;
    record.validationStatus = errors.length === 0 ? 'VALID' : 'INVALID';
    record.executionStatus = errors.length === 0 ? 'PENDING' : 'FAILED';
    record.executionError = errors.join('; ');
    record.affectedField = errors.length === 0 ? '' : 'record';
    record.suggestedResolution = errors.length === 0 ? '' : 'Fix the validation error and retry.';
    record.retryEligible = true;
    if (
      [
        'EXISTING_CONFLICT',
        'PIN_CONFLICT',
        'DEVICE_CONFLICT',
        'DEVICE_PIN_INCOMPATIBLE',
        'DEVICE_PIN_ALREADY_EXISTS',
        'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
        'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
        'STALE_DEVICE_ASSOCIATION',
        'MANUAL_REVIEW',
      ].includes(record.matchStatus) &&
      errors.length === 0
    ) {
      record.resolutionAction = 'CREATE_NEW';
    }
    record.resolvedBy = req.user._id;
    record.resolvedAt = new Date();
    await record.save();

    if (retryNow && errors.length === 0) {
      const retryRes = await retryFailedMigrationRecords({
        sessionId: req.params.id,
        tenantId,
        recordIds: [String(record._id)],
        actorUserId: req.user._id,
      });
      const updatedRec = await MigrationStagingRecord.findById(record._id).lean();
      return res.json({ success: true, record: updatedRec, retryResult: retryRes });
    }

    res.json({ success: true, record });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.retryFailedImports = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const session = await MigrationSession.findOne({ _id: req.params.id, tenantId });
    if (session && session.migrationType === 'FINANCE') {
      const { recordIds = [] } = req.body || {};
      if (Array.isArray(recordIds) && recordIds.length > 0) {
        await MigrationStagingRecord.updateMany(
          { _id: { $in: recordIds }, sessionId: session._id, tenantId, executionStatus: 'FAILED' },
          { $set: { executionStatus: 'PENDING', executionError: '' } }
        );
      }
      const updatedSession = await executeFinancialSession({ session, actorUserId: req.user._id });
      return res.json({ success: true, session: updatedSession, progress: updatedSession.progress });
    }
    const { recordIds = [], retryAllEligible = false } = req.body || {};
    const result = await retryFailedMigrationRecords({
      sessionId: req.params.id,
      tenantId,
      recordIds,
      retryAllEligible: Boolean(retryAllEligible),
      actorUserId: req.user._id,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.recoverStaffMigration = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const result = await recoverStaffMigrationSession({
      sessionId: req.params.id,
      tenantId,
      actorUserId: req.user._id,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.reconcileSourceToDatabase = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    if (!tenantId) {
      return res.status(400).json({ success: false, message: 'Tenant context is required.' });
    }
    const result = await reconcileSessionSourceToDatabase({
      sessionId: req.params.id,
      tenantId,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.recoverMissingMembers = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    if (!tenantId) {
      return res.status(400).json({ success: false, message: 'Tenant context is required.' });
    }
    const { recordIds = [] } = req.body || {};
    const result = await recoverMissingStagedMembers({
      sessionId: req.params.id,
      tenantId,
      recordIds: Array.isArray(recordIds) ? recordIds : [],
      actorUserId: req.user._id,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.previewLegacyIdRecoveryHandler = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { previewLegacyIdRecovery } = require('../services/migrationLegacyIdRecoveryService');
    const preview = await previewLegacyIdRecovery({
      tenantId,
      branchId: req.query.branchId || null,
    });
    res.json({ success: true, ...preview });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.applyLegacyIdRecoveryHandler = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { applyLegacyIdRecovery } = require('../services/migrationLegacyIdRecoveryService');
    const result = await applyLegacyIdRecovery({
      tenantId,
      adminUser: req.user,
      profileIds: req.body?.profileIds || [],
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.previewEmployeePinRecoveryHandler = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { previewEmployeePinRecovery } = require('../services/migrationLegacyIdRecoveryService');
    const result = await previewEmployeePinRecovery({
      tenantId,
      branchId: req.query.branchId || null,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.applyEmployeePinRecoveryHandler = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const { applyEmployeePinRecovery } = require('../services/migrationLegacyIdRecoveryService');
    const result = await applyEmployeePinRecovery({
      tenantId,
      employeeIds: Array.isArray(req.body?.employeeIds) ? req.body.employeeIds : [],
      adminUser: req.user,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.diagnoseStaleReferences = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const report = await diagnoseAndRepairStaleMemberReferences({ tenantId, dryRun: true });
    res.json({ success: true, ...report });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.repairStaleReferences = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const report = await diagnoseAndRepairStaleMemberReferences({ tenantId, dryRun: false });
    res.json({ success: true, ...report });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

const classifyRecordDecisionBackend = (r) => {
  if (!r) return 'REQUIRES_REVIEW';
  if (r.validationStatus === 'INVALID') return 'INVALID_BLOCKED';
  if (r.validationStatus === 'DUPLICATE') return 'SKIP_DUPLICATE';
  if (r.resolutionAction === 'SKIP' || r.resolutionAction === 'DEFER') return 'KEEP_EXISTING';
  if (
    r.resolutionAction === 'PENDING' &&
    (BLOCKING_MATCH_STATUSES.includes(r.matchStatus) || r.matchStatus === 'SUGGESTED_MATCH')
  ) {
    return 'REQUIRES_REVIEW';
  }
  if (
    ['UPDATE_EXISTING', 'MERGE_EXISTING', 'LINK_EXISTING', 'CONFIRM_MATCH', 'RESTORE_ARCHIVED', 'ASSOCIATE_DEVICE_USER'].includes(r.resolutionAction) ||
    (r.matchedClientProfileId && r.resolutionAction !== 'CREATE_NEW')
  ) {
    return 'UPDATE_EXISTING';
  }
  return 'CREATE_NEW';
};

exports.getMemberCentricPreview = async (req, res) => {
  try {
    const tenantId = getTenantId(req);
    const {
      search = '',
      decision = 'ALL',
      sourceId = 'ALL',
      page = 1,
      limit = 25,
    } = req.query;

    const allRows = await MigrationStagingRecord.find({
      sessionId: req.params.id,
      tenantId,
      category: { $in: ['MEMBERS', 'ACTIVE_MEMBERS', 'ALL_MEMBERS', 'MEMBERSHIPS', 'PAYMENTS', 'ATTENDANCE', 'BIOMETRIC_MAPPINGS'] },
    })
      .sort({ rowIndex: 1 })
      .populate('matchedClientProfileId', 'clientId legacyMemberId name phone email biometricUserId status isDeleted')
      .lean();

    const memberMap = new Map();
    const unlinkedMembers = [];

    const getJoinKey = (d) => {
      const id = String(d?.legacyMemberId || d?.memberRef || '').trim();
      return id ? id.toUpperCase() : '';
    };

    const ensureEntry = (key, fallbackId) => {
      if (!memberMap.has(key)) {
        memberMap.set(key, {
          memberId: fallbackId || key,
          joinKey: key,
          memberRecord: null,
          memberships: [],
          payments: [],
          attendanceCount: 0,
          biometricPins: [],
          sourceFiles: new Set(),
        });
      }
      return memberMap.get(key);
    };

    for (const r of allRows) {
      const d = r.normalizedData || {};
      const cat = String(r.category || '').toUpperCase();
      const rawId = String(d.legacyMemberId || d.memberRef || '').trim();
      const key = getJoinKey(d);
      const srcName = r.sourceFileName || r.sourceId || '';

      if (['MEMBERS', 'ACTIVE_MEMBERS', 'ALL_MEMBERS'].includes(cat)) {
        if (!key) {
          unlinkedMembers.push(r);
          continue;
        }
        const entry = ensureEntry(key, rawId);
        if (!entry.memberRecord || (r.validationStatus === 'VALID' && entry.memberRecord.validationStatus !== 'VALID')) {
          entry.memberRecord = r;
          entry.memberId = rawId;
        }
        if (d.biometricPin) entry.biometricPins.push(String(d.biometricPin).trim());
        if (srcName) entry.sourceFiles.add(srcName);
      } else if (cat === 'MEMBERSHIPS') {
        if (!key) continue;
        const entry = ensureEntry(key, rawId);
        entry.memberships.push({
          _id: r._id,
          planName: d.planName || '',
          startDate: d.startDate || null,
          expiryDate: d.expiryDate || null,
          status: d.membershipStatus || d.status || '',
          eligibilityStatus: d.eligibilityStatus || '',
          statusConflict: Boolean(d.statusConflict),
          statusConflictReason: d.statusConflictReason || '',
          amount: Number(d.amount || d.paidAmount || 0) || 0,
          outstandingAmount: Number(d.outstandingAmount || 0) || 0,
          decision: classifyRecordDecisionBackend(r),
          sourceFileName: srcName,
        });
        if (srcName) entry.sourceFiles.add(srcName);
      } else if (cat === 'PAYMENTS') {
        if (!key) continue;
        const entry = ensureEntry(key, rawId);
        entry.payments.push({
          _id: r._id,
          paymentId: d.sourcePaymentId || d.receiptNumber || '',
          amount: Number(d.amount || 0) || 0,
          refundedAmount: Number(d.refundedAmount || 0) || 0,
          outstandingAmount: Number(d.outstandingAmount || 0) || 0,
          paymentDate: d.paymentDate || d.transactionDate || null,
          method: d.paymentMethod || d.method || '',
          planName: d.planName || '',
          decision: classifyRecordDecisionBackend(r),
          sourceFileName: srcName,
        });
        if (srcName) entry.sourceFiles.add(srcName);
      } else if (cat === 'ATTENDANCE') {
        if (!key) continue;
        const entry = ensureEntry(key, rawId);
        entry.attendanceCount += 1;
        if (srcName) entry.sourceFiles.add(srcName);
      } else if (cat === 'BIOMETRIC_MAPPINGS') {
        if (!key) continue;
        const entry = ensureEntry(key, rawId);
        if (d.biometricPin) entry.biometricPins.push(String(d.biometricPin).trim());
        if (srcName) entry.sourceFiles.add(srcName);
      }
    }

    const combined = [];
    const buildMemberView = (entry, rawRec = null) => {
      const rec = rawRec || entry?.memberRecord;
      const d = rec?.normalizedData || {};
      const matched = rec?.matchedClientProfileId || null;
      const memberships = entry?.memberships || [];
      const payments = entry?.payments || [];
      const uniquePins = [...new Set([...(entry?.biometricPins || []), ...(d.biometricPin ? [String(d.biometricPin).trim()] : []), ...(matched?.biometricUserId ? [String(matched.biometricUserId).trim()] : [])].filter(Boolean))];

      // Determine expected access eligibility from linked memberships or member row itself
      const now = Date.now();
      let accessEligible = false;
      let accessReason = 'No active membership';
      if (memberships.length > 0) {
        const hasActive = memberships.some((m) => {
          const es = String(m.eligibilityStatus || '').toUpperCase();
          if (es === 'ACTIVE') return true;
          if (['EXPIRED', 'CANCELLED', 'FROZEN', 'SUSPENDED', 'FUTURE'].includes(es)) return false;
          if (m.expiryDate) return new Date(m.expiryDate).getTime() >= now;
          return false;
        });
        accessEligible = hasActive;
        if (hasActive) {
          accessReason = 'Active membership valid';
        } else {
          const latest = memberships
            .filter((m) => m.expiryDate)
            .sort((a, b) => new Date(b.expiryDate).getTime() - new Date(a.expiryDate).getTime())[0];
          accessReason = latest
            ? `Expired ${new Date(latest.expiryDate).toISOString().slice(0, 10)}`
            : (memberships[0].eligibilityStatus || 'Inactive');
        }
      } else if (d.eligibilityStatus) {
        const es = String(d.eligibilityStatus).toUpperCase();
        accessEligible = es === 'ACTIVE';
        accessReason = es === 'ACTIVE' ? 'Active membership valid' : es;
      } else if (d.expiryDate) {
        const expMs = new Date(d.expiryDate).getTime();
        if (!Number.isNaN(expMs)) {
          accessEligible = expMs >= now;
          accessReason = accessEligible
            ? `Valid until ${new Date(expMs).toISOString().slice(0, 10)}`
            : `Expired ${new Date(expMs).toISOString().slice(0, 10)}`;
        }
      }

      const totalPaid = Math.round(payments.reduce((s, p) => s + (p.amount || 0), 0) * 100) / 100;
      const totalRefunded = Math.round(payments.reduce((s, p) => s + (p.refundedAmount || 0), 0) * 100) / 100;
      const totalOutstanding = Math.round(
        (payments.reduce((s, p) => s + (p.outstandingAmount || 0), 0) ||
          memberships.reduce((s, m) => s + (m.outstandingAmount || 0), 0)) * 100
      ) / 100;

      const decision = rec ? classifyRecordDecisionBackend(rec) : 'REQUIRES_REVIEW';
      const reasons = [
        ...(rec?.validationErrors || []),
        ...(rec?.matchEvidence || []),
      ].filter(Boolean);
      const primaryReason = reasons[0] || (rec ? 'Ready to import' : 'No master member record found for this MEMBER ID.');

      return {
        _id: rec?._id || `unlinked-${entry?.joinKey}`,
        recordId: rec?._id || null,
        hasMasterRecord: Boolean(rec),
        memberId: entry?.memberId || d.legacyMemberId || '—',
        gymosId: matched?.clientId || '',
        fullName: d.fullName || matched?.name || 'Unknown Member',
        phone: d.phone || matched?.phone || '',
        email: d.email || matched?.email || '',
        biometricPin: uniquePins[0] || '',
        sourceId: rec?.sourceId || '',
        sourceFileName: rec?.sourceFileName || [...(entry?.sourceFiles || [])][0] || '',
        sourceFiles: [...(entry?.sourceFiles || [])],
        memberships,
        payments,
        paymentSummary: {
          count: payments.length,
          totalPaid,
          totalRefunded,
          totalOutstanding,
        },
        attendanceCount: entry?.attendanceCount || 0,
        expectedAccess: accessEligible ? 'VALID' : 'INVALID',
        accessReason,
        decision,
        decisionReason: primaryReason,
        validationStatus: rec?.validationStatus || 'MISSING',
        matchStatus: rec?.matchStatus || 'UNMATCHED_MEMBER',
        resolutionAction: rec?.resolutionAction || 'PENDING',
        matchedExisting: matched
          ? {
              _id: matched._id,
              clientId: matched.clientId,
              name: matched.name,
              phone: matched.phone,
              isDeleted: matched.isDeleted,
            }
          : null,
      };
    };

    for (const entry of memberMap.values()) {
      combined.push(buildMemberView(entry));
    }
    for (const r of unlinkedMembers) {
      combined.push(buildMemberView(null, r));
    }

    const q = String(search || '').trim().toLowerCase();
    const filtered = combined.filter((m) => {
      if (decision && decision !== 'ALL' && m.decision !== decision) return false;
      if (sourceId && sourceId !== 'ALL') {
        const matchesSource =
          String(m.sourceId) === String(sourceId) ||
          m.sourceFiles.some((f) => f === sourceId);
        if (!matchesSource) return false;
      }
      if (q) {
        const hay = `${m.memberId} ${m.gymosId} ${m.fullName} ${m.phone} ${m.email} ${m.biometricPin}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const p = Math.max(1, Number(page) || 1);
    const lim = Math.min(100, Math.max(1, Number(limit) || 25));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / lim));
    const slice = filtered.slice((p - 1) * lim, p * lim);

    res.json({
      success: true,
      members: slice,
      total,
      page: p,
      limit: lim,
      totalPages,
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};
