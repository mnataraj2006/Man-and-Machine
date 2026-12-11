const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const failedRecordSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    clientId: { type: String, default: '' },
    name: { type: String, default: '' },
    reason: { type: String, default: '' },
    retryEligible: { type: Boolean, default: true },
  },
  { _id: false }
);

const bulkMemberDeletionJobSchema = new mongoose.Schema(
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
    },
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    actorRole: {
      type: String,
      trim: true,
      default: 'ADMIN',
    },
    operation: {
      type: String,
      enum: ['SOFT_DELETE', 'PERMANENT_DELETE'],
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['QUEUED', 'RUNNING', 'COMPLETED', 'PARTIAL_FAILURE', 'FAILED'],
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
    memberIds: {
      type: [mongoose.Schema.Types.ObjectId],
      default: [],
    },
    reason: {
      type: String,
      trim: true,
      default: '',
    },
    total: {
      type: Number,
      default: 0,
      min: 0,
    },
    processed: {
      type: Number,
      default: 0,
      min: 0,
    },
    succeeded: {
      type: Number,
      default: 0,
      min: 0,
    },
    skipped: {
      type: Number,
      default: 0,
      min: 0,
    },
    pendingBiometricCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    failed: {
      type: Number,
      default: 0,
      min: 0,
    },
    percentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    failedRecords: {
      type: [failedRecordSchema],
      default: [],
    },
    errorMessage: {
      type: String,
      trim: true,
      default: '',
    },
    leaseOwnerId: {
      type: String,
      trim: true,
      default: null,
    },
    fencingToken: {
      type: Number,
      default: 0,
      min: 0,
    },
    leaseExpiresAt: {
      type: Date,
      default: null,
    },
    nextRunAt: {
      type: Date,
      default: Date.now,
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

bulkMemberDeletionJobSchema.index({ tenantId: 1, operation: 1, status: 1, createdAt: -1 });
bulkMemberDeletionJobSchema.plugin(tenantPlugin, { compoundDateIndex: true });

const BulkMemberDeletionJob = mongoose.model('BulkMemberDeletionJob', bulkMemberDeletionJobSchema);

module.exports = BulkMemberDeletionJob;
