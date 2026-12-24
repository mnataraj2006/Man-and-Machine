const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const MIGRATION_STATUSES = [
  'DRAFT',
  'UPLOADING',
  'DISCOVERING',
  'MAPPING',
  'VALIDATING',
  'REVIEW_REQUIRED',
  'READY',
  'APPROVED',
  'RUNNING',
  'PAUSED',
  'PARTIALLY_COMPLETED',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'ROLLBACK_IN_PROGRESS',
  'ROLLED_BACK',
];

const MIGRATION_SCENARIOS = [
  'SOFTWARE_AND_DEVICE',
  'DEVICE_ONLY',
  'SOFTWARE_ONLY',
  'SOFTWARE_AND_NEW_DEVICE',
  'ADDITIONAL_MEMBERS',
];

const MIGRATION_CATEGORIES = [
  'MEMBERS',
  'ACTIVE_MEMBERS',
  'ALL_MEMBERS',
  'MEMBERSHIPS',
  'EMPLOYEES',
  'MEMBERSHIP_PLANS',
  'PAYMENTS',
  'INVOICES',
  'REFUNDS',
  'FINANCIAL_COMBINED',
  'ATTENDANCE',
  'TRAINERS',
  'BIOMETRIC_MAPPINGS',
];

const migrationSourceSchema = new mongoose.Schema(
  {
    sourceId: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: MIGRATION_CATEGORIES,
      required: true,
    },
    sourceType: { type: String, enum: ['CSV', 'XLS', 'XLSX', 'BIOMETRIC_DEVICE'], required: true },
    fileName: { type: String, trim: true, default: '' },
    fileSizeBytes: { type: Number, default: 0, min: 0 },
    sheetName: { type: String, trim: true, default: '' },
    checksumSha256: { type: String, trim: true, default: '' },
    deviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'BiometricDevice', default: null },
    serialNumber: { type: String, trim: true, default: '' },
    rowCount: { type: Number, default: 0, min: 0 },
    validCount: { type: Number, default: 0, min: 0 },
    invalidCount: { type: Number, default: 0, min: 0 },
    duplicateCount: { type: Number, default: 0, min: 0 },
    conflictCount: { type: Number, default: 0, min: 0 },
    validationStatus: {
      type: String,
      enum: ['VALID', 'WARNING', 'DUPLICATE', 'INVALID'],
      default: 'VALID',
    },
    validationMessage: { type: String, trim: true, default: '' },
    duplicateOfSourceId: { type: String, trim: true, default: '' },
    duplicateOfSessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'MigrationSession', default: null },
    detectedHeaderRow: { type: Number, default: 1, min: 1 },
    headerConfidence: { type: String, enum: ['HIGH', 'MEDIUM', 'LOW'], default: 'HIGH' },
    candidateHeaderRows: { type: [mongoose.Schema.Types.Mixed], default: [] },
    skippedSummaryRows: { type: [mongoose.Schema.Types.Mixed], default: [] },
    headers: { type: [String], default: [] },
    sampleRows: { type: [mongoose.Schema.Types.Mixed], default: [] },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const migrationAuditEntrySchema = new mongoose.Schema(
  {
    action: { type: String, required: true, trim: true },
    actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    timestamp: { type: Date, default: Date.now },
    details: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { _id: false }
);

const migrationSessionSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      default: null,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    migrationType: {
      type: String,
      enum: ['MEMBERS', 'STAFF', 'FINANCE'],
      default: 'MEMBERS',
      index: true,
    },
    scenario: {
      type: String,
      enum: MIGRATION_SCENARIOS,
      default: 'SOFTWARE_ONLY',
    },
    sourcePlatform: {
      type: String,
      trim: true,
      default: 'GENERIC_SPREADSHEET',
    },
    status: {
      type: String,
      enum: MIGRATION_STATUSES,
      default: 'DRAFT',
      index: true,
    },
    currentStep: {
      type: Number,
      default: 1,
      min: 1,
      max: 11,
    },
    sources: {
      type: [migrationSourceSchema],
      default: [],
    },
    columnMappings: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    config: {
      destinationBranchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', default: null },
      timezone: { type: String, trim: true, default: 'Asia/Kolkata' },
      dateFormat: { type: String, trim: true, default: 'AUTO' },
      conflictPolicy: {
        type: String,
        enum: ['SKIP', 'LINK_EXISTING', 'FLAG_REVIEW'],
        default: 'FLAG_REVIEW',
      },
      preserveLegacyIds: { type: Boolean, default: true },
      biometricMode: {
        type: String,
        enum: ['MEMBER_ONLY', 'SAME_AS_MEMBER_ID', 'SEPARATE_EXPORT'],
        default: 'MEMBER_ONLY',
      },
      sendWelcomeNotifications: { type: Boolean, default: false },
      importHistoricalFinancials: { type: Boolean, default: true },
      importHistoricalAttendance: { type: Boolean, default: true },
      planMappings: { type: mongoose.Schema.Types.Mixed, default: {} },
      trainerMappings: { type: mongoose.Schema.Types.Mixed, default: {} },
      groupMappings: { type: mongoose.Schema.Types.Mixed, default: {} },
      branchMappings: { type: mongoose.Schema.Types.Mixed, default: {} },
      selectedDeviceIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'BiometricDevice' }],
      syncBiometricsAfterMigration: { type: Boolean, default: true },
      deviceReplacementMode: { type: Boolean, default: false },
      staffBiometricMode: {
        type: String,
        enum: ['IMPORT_ONLY', 'LINK_EXISTING', 'CREATE_NEW'],
        default: 'IMPORT_ONLY',
      },
      departmentMappings: { type: mongoose.Schema.Types.Mixed, default: {} },
      designationMappings: { type: mongoose.Schema.Types.Mixed, default: {} },
      createMissingDepartments: { type: Boolean, default: true },
      createMissingDesignations: { type: Boolean, default: true },
      staffBiometricConsentConfirmed: { type: Boolean, default: false },
      useEmployeeIdAsBiometricPin: { type: Boolean, default: true },
      sourcePlatform: { type: String, trim: true, default: 'GENERIC_SPREADSHEET' },
      financialImportMode: {
        type: String,
        enum: ['PAYMENTS_ONLY', 'INVOICES_ONLY', 'COMBINED', 'REFUNDS'],
        default: 'COMBINED',
      },
      currency: { type: String, trim: true, uppercase: true, default: 'INR' },
      allowOpeningBalances: { type: Boolean, default: true },
      financialConfirmedNoCharge: { type: Boolean, default: false },
    },
    biometricSyncSummary: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    previewSummary: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    destinationFingerprint: {
      type: String,
      trim: true,
      default: '',
    },
    progress: {
      stage: { type: String, trim: true, default: 'IDLE' },
      total: { type: Number, default: 0, min: 0 },
      processed: { type: Number, default: 0, min: 0 },
      succeeded: { type: Number, default: 0, min: 0 },
      failed: { type: Number, default: 0, min: 0 },
      skipped: { type: Number, default: 0, min: 0 },
      lastCheckpointBatch: { type: Number, default: 0, min: 0 },
      startedAt: { type: Date, default: null },
      completedAt: { type: Date, default: null },
      estimatedSecondsRemaining: { type: Number, default: null },
      recentErrors: { type: [String], default: [] },
    },
    totals: {
      fileCount: { type: Number, default: 0, min: 0 },
      duplicateFileCount: { type: Number, default: 0, min: 0 },
      totalRecords: { type: Number, default: 0, min: 0 },
      validRecords: { type: Number, default: 0, min: 0 },
      invalidRecords: { type: Number, default: 0, min: 0 },
      duplicateRecords: { type: Number, default: 0, min: 0 },
      processedRecords: { type: Number, default: 0, min: 0 },
      successfulRecords: { type: Number, default: 0, min: 0 },
      failedRecords: { type: Number, default: 0, min: 0 },
      skippedRecords: { type: Number, default: 0, min: 0 },
    },
    approval: {
      approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      approvedAt: { type: Date, default: null },
      note: { type: String, trim: true, default: '' },
      configHash: { type: String, trim: true, default: '' },
      previewHash: { type: String, trim: true, default: '' },
    },
    executionLease: {
      ownerId: { type: String, trim: true, default: null },
      fencingToken: { type: Number, default: 0, min: 0 },
      acquiredAt: { type: Date, default: null },
      expiresAt: { type: Date, default: null },
      heartbeatAt: { type: Date, default: null },
    },
    cutoverChecklist: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    reconciliationReport: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    rollback: {
      rolledBackBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      rolledBackAt: { type: Date, default: null },
      summary: { type: mongoose.Schema.Types.Mixed, default: null },
    },
    auditLogs: {
      type: [migrationAuditEntrySchema],
      default: [],
    },
    retentionExpiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 30 * 86400000),
    },
  },
  { timestamps: true }
);

migrationSessionSchema.index({ tenantId: 1, status: 1, createdAt: -1 });
migrationSessionSchema.index({ tenantId: 1, 'sources.checksumSha256': 1 });

migrationSessionSchema.plugin(tenantPlugin, { compoundDateIndex: true });

const MigrationSession = mongoose.model('MigrationSession', migrationSessionSchema);

module.exports = MigrationSession;
module.exports.MIGRATION_STATUSES = MIGRATION_STATUSES;
module.exports.MIGRATION_SCENARIOS = MIGRATION_SCENARIOS;
module.exports.MIGRATION_CATEGORIES = MIGRATION_CATEGORIES;
