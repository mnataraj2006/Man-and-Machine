const mongoose = require('mongoose');

const backupRecordSchema = new mongoose.Schema(
  {
    backupId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    databaseName: {
      type: String,
      required: true,
      trim: true,
    },
    storageTarget: {
      type: String,
      enum: ['ATLAS_SNAPSHOT', 'LOCAL_ENCRYPTED_ARCHIVE', 'S3_OBJECT_STORAGE'],
      default: 'LOCAL_ENCRYPTED_ARCHIVE',
    },
    archivePath: {
      type: String,
      select: false,
      default: '',
    },
    status: {
      type: String,
      enum: ['RUNNING', 'VERIFIED', 'FAILED'],
      default: 'RUNNING',
      index: true,
    },
    encrypted: {
      type: Boolean,
      default: true,
    },
    sha256Checksum: {
      type: String,
      default: '',
    },
    sizeBytes: {
      type: Number,
      default: 0,
    },
    durationMs: {
      type: Number,
      default: 0,
    },
    retentionDays: {
      type: Number,
      default: 30,
    },
    collectionCounts: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    lastRestoreTestAt: {
      type: Date,
      default: null,
    },
    lastRestoreTestStatus: {
      type: String,
      enum: ['', 'PASSED', 'FAILED'],
      default: '',
    },
    errorMessage: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

backupRecordSchema.index({ createdAt: -1 });

const BackupRecord = mongoose.model('BackupRecord', backupRecordSchema);

module.exports = BackupRecord;
