const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const migrationJobSchema = new mongoose.Schema(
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
    },
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    batchSize: {
      type: Number,
      default: 200,
      min: 10,
      max: 1000,
    },
    status: {
      type: String,
      enum: ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'],
      default: 'QUEUED',
      index: true,
    },
    dispatchMode: {
      type: String,
      enum: ['BULLMQ', 'MONGODB_FALLBACK'],
      default: 'MONGODB_FALLBACK',
    },
    bullmqJobId: {
      type: String,
      trim: true,
      default: '',
    },
    attemptCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxAttempts: {
      type: Number,
      default: 3,
      min: 1,
    },
    nextRunAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    leaseOwnerId: {
      type: String,
      trim: true,
      default: null,
    },
    leaseExpiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    fencingToken: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastError: {
      type: String,
      trim: true,
      default: '',
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

// Guarantees at most one active (QUEUED or RUNNING) job per migration session
migrationJobSchema.index(
  { sessionId: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['QUEUED', 'RUNNING'] } } }
);
migrationJobSchema.index({ status: 1, nextRunAt: 1, leaseExpiresAt: 1 });

migrationJobSchema.plugin(tenantPlugin, { compoundDateIndex: true });

const MigrationJob = mongoose.model('MigrationJob', migrationJobSchema);

module.exports = MigrationJob;
