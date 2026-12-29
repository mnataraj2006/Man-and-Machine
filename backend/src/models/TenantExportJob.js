const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const tenantExportJobSchema = new mongoose.Schema(
  {
    exportId: { type: String, required: true, unique: true, trim: true, index: true },
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    status: {
      type: String,
      enum: [
        'PENDING',
        'QUEUED',
        'PROCESSING',
        'UPLOADING',
        'VERIFYING',
        'READY',
        'STORAGE_REQUIRED',
        'FAILED',
        'CANCELLED',
        'EXPIRED',
      ],
      default: 'PENDING',
      index: true,
    },
    progressPercent: { type: Number, default: 0, min: 0, max: 100 },
    bullJobId: { type: String, trim: true, default: '' },
    format: { type: String, enum: ['JSON', 'CSV', 'ZIP'], default: 'JSON' },
    datasets: { type: [String], default: [] },
    dateRange: {
      from: { type: Date, default: null },
      to: { type: Date, default: null },
    },
    purpose: { type: String, required: true, trim: true, maxlength: 400 },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    manifest: {
      schemaVersion: { type: String, default: '1.0' },
      recordCounts: { type: mongoose.Schema.Types.Mixed, default: {} },
      totalRecords: { type: Number, default: 0 },
      sha256Checksum: { type: String, default: '' },
      encryptedSha256: { type: String, default: '' },
      fileChecksums: { type: mongoose.Schema.Types.Mixed, default: {} },
      sizeBytes: { type: Number, default: 0 },
      excludedCategories: {
        type: [String],
        default: [
          'passwords',
          'sessionTokens',
          'mfaSecrets',
          'recoveryCodes',
          'apiCredentials',
          'bridgeCredentials',
          'encryptionKeys',
          'biometricTemplates',
          'otherTenants',
        ],
      },
      generatedAt: { type: Date, default: null },
    },
    storageTarget: { type: String, default: 'NONE' },
    remoteKey: { type: String, default: '' },
    remoteCleanupPending: { type: Boolean, default: false, index: true },
    leaseExpiresAt: { type: Date, default: null, index: true },
    expiresAt: { type: Date, default: () => new Date(Date.now() + 24 * 60 * 60 * 1000) },
    downloadCount: { type: Number, default: 0 },
    lastDownloadedAt: { type: Date, default: null },
    failureReason: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

tenantExportJobSchema.index({ tenantId: 1, createdAt: -1 });
tenantExportJobSchema.plugin(tenantPlugin);

module.exports = mongoose.model('TenantExportJob', tenantExportJobSchema);
