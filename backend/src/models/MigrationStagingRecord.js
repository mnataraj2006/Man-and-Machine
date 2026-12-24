const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');
const { MIGRATION_CATEGORIES } = require('./MigrationSession');

const migrationStagingRecordSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    sessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MigrationSession',
      required: true,
      index: true,
    },
    sourceId: {
      type: String,
      trim: true,
      default: '',
    },
    sourceFileName: {
      type: String,
      trim: true,
      default: '',
    },
    sourceRowNumber: {
      type: Number,
      default: null,
      min: 1,
    },
    category: {
      type: String,
      enum: MIGRATION_CATEGORIES,
      required: true,
      index: true,
    },
    rowIndex: {
      type: Number,
      required: true,
      min: 0,
    },
    fingerprint: {
      type: String,
      required: true,
      trim: true,
    },
    sourceIdentityKey: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    rawRow: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    normalizedData: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    validationStatus: {
      type: String,
      enum: ['VALID', 'INVALID', 'DUPLICATE', 'SKIPPED'],
      default: 'VALID',
      index: true,
    },
    validationErrors: {
      type: [String],
      default: [],
    },
    duplicateOfRecordId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MigrationStagingRecord',
      default: null,
    },
    duplicateOfSourceId: {
      type: String,
      trim: true,
      default: '',
    },
    duplicateOfFileName: {
      type: String,
      trim: true,
      default: '',
    },
    duplicateOfRowNumber: {
      type: Number,
      default: null,
    },
    matchStatus: {
      type: String,
      enum: [
        'NEW_MEMBER',
        'VERIFIED_MATCH',
        'SUGGESTED_MATCH',
        'ARCHIVED_MATCH',
        'UNMATCHED_MEMBER',
        'UNMATCHED_BIOMETRIC',
        'EXISTING_CONFLICT',
        'PIN_CONFLICT',
        'DEVICE_CONFLICT',
        'DEVICE_PIN_INCOMPATIBLE',
        'DEVICE_PIN_ALREADY_EXISTS',
        'PIN_ASSIGNED_TO_ACTIVE_MEMBER',
        'PIN_ASSIGNED_TO_ACTIVE_EMPLOYEE',
        'EXISTING_DEVICE_USER_MATCH',
        'STALE_DEVICE_ASSOCIATION',
        'DUPLICATE_SOURCE_PIN',
        'DUPLICATE_CONFLICT',
        'SHARED_CONTACT_MATCH',
        'PLAN_CONFLICT',
        'RECONCILIATION_MISMATCH',
        'MANUAL_REVIEW',
      ],
      default: 'NEW_MEMBER',
      index: true,
    },
    matchEvidence: {
      type: [String],
      default: [],
    },
    matchedClientProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClientProfile',
      default: null,
    },
    matchedEmployeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      default: null,
    },
    matchedInvoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      default: null,
    },
    matchedBiometricPin: {
      type: String,
      trim: true,
      default: '',
    },
    resolutionAction: {
      type: String,
      enum: [
        'PENDING',
        'CREATE_NEW',
        'LINK_EXISTING',
        'UPDATE_EXISTING',
        'MERGE_EXISTING',
        'CONFIRM_MATCH',
        'REJECT_MATCH',
        'PRESERVE_LEGACY',
        'RESTORE_ARCHIVED',
        'RESOLVE_IDENTIFIER',
        'ASSOCIATE_DEVICE_USER',
        'EDIT_RECORD',
        'SKIP',
        'DEFER',
      ],
      default: 'PENDING',
    },
    originalMatchStatus: {
      type: String,
      trim: true,
      default: '',
    },
    originalMatchEvidence: {
      type: [String],
      default: [],
    },
    originalMatchedClientProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClientProfile',
      default: null,
    },
    originalMatchedEmployeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      default: null,
    },
    resolutionNote: {
      type: String,
      trim: true,
      default: '',
    },
    mergeChoices: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    resolvedIdentifiers: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    correctedFields: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    resolutionValidationStatus: {
      type: String,
      enum: ['NONE', 'VALID', 'STALE', 'INVALID'],
      default: 'NONE',
    },
    resolutionValidationMessage: {
      type: String,
      trim: true,
      default: '',
    },
    resolvedAgainstVersion: {
      type: Date,
      default: null,
    },
    resolutionHistory: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    executionStatus: {
      type: String,
      enum: ['PENDING', 'PROCESSED', 'FAILED', 'SKIPPED', 'ROLLED_BACK'],
      default: 'PENDING',
      index: true,
    },
    executionError: {
      type: String,
      trim: true,
      default: '',
    },
    affectedField: {
      type: String,
      trim: true,
      default: '',
    },
    suggestedResolution: {
      type: String,
      trim: true,
      default: '',
    },
    retryEligible: {
      type: Boolean,
      default: true,
    },
    createdTargetModel: {
      type: String,
      trim: true,
      default: '',
    },
    createdTargetId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    previousSnapshot: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    batchNumber: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { timestamps: true }
);

migrationStagingRecordSchema.index({ sessionId: 1, category: 1, rowIndex: 1 });
migrationStagingRecordSchema.index({ sessionId: 1, sourceId: 1, rowIndex: 1 });
migrationStagingRecordSchema.index({ sessionId: 1, executionStatus: 1, batchNumber: 1 });
migrationStagingRecordSchema.index({ sessionId: 1, matchStatus: 1 });
migrationStagingRecordSchema.index({ tenantId: 1, sessionId: 1, fingerprint: 1 }, { unique: true });
migrationStagingRecordSchema.index({ tenantId: 1, sourceIdentityKey: 1, executionStatus: 1 });

migrationStagingRecordSchema.plugin(tenantPlugin, { compoundDateIndex: true });

const MigrationStagingRecord = mongoose.model('MigrationStagingRecord', migrationStagingRecordSchema);

module.exports = MigrationStagingRecord;
