const mongoose = require('mongoose');

const migrationRecordSchema = new mongoose.Schema(
  {
    migrationId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ['RUNNING', 'COMPLETED', 'FAILED', 'ROLLED_BACK'],
      default: 'RUNNING',
      index: true,
    },
    dryRun: {
      type: Boolean,
      default: false,
    },
    executedAt: {
      type: Date,
      default: Date.now,
    },
    durationMs: {
      type: Number,
      default: 0,
    },
    summary: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    errorMessage: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

const MigrationRecord = mongoose.model('MigrationRecord', migrationRecordSchema);

module.exports = MigrationRecord;
