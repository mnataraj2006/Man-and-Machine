const mongoose = require('mongoose');

const platformAuditLogSchema = new mongoose.Schema(
  {
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    actorName: {
      type: String,
      trim: true,
      default: '',
    },
    actorRole: {
      type: String,
      required: true,
      trim: true,
    },
    actorType: {
      type: String,
      enum: ['EMPLOYEE', 'ADMIN', 'OWNER', 'SYSTEM', ''],
      default: '',
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      default: null,
      index: true,
    },
    module: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    targetEntity: {
      type: String,
      required: true,
      trim: true,
    },
    targetId: {
      type: String,
      default: '',
      trim: true,
    },
    entityDisplayId: {
      type: String,
      default: '',
      trim: true,
    },
    entityName: {
      type: String,
      default: '',
      trim: true,
    },
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    changedFields: {
      type: [String],
      default: [],
    },
    previousState: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    newState: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    reason: {
      type: String,
      trim: true,
      default: '',
    },
    outcome: {
      type: String,
      enum: ['SUCCESS', 'FAILED'],
      default: 'SUCCESS',
    },
    severity: {
      type: String,
      enum: ['INFO', 'SENSITIVE', 'CRITICAL'],
      default: 'INFO',
      index: true,
    },
    correlationId: {
      type: String,
      trim: true,
      default: '',
    },
    relatedRef: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    ipAddress: {
      type: String,
      trim: true,
      default: '',
    },
    userAgent: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

platformAuditLogSchema.index({ createdAt: -1 });
platformAuditLogSchema.index({ tenantId: 1, createdAt: -1 });
platformAuditLogSchema.index({ tenantId: 1, branchId: 1, createdAt: -1 });
platformAuditLogSchema.index({ tenantId: 1, module: 1, createdAt: -1 });
platformAuditLogSchema.index({ tenantId: 1, action: 1, createdAt: -1 });
platformAuditLogSchema.index({ tenantId: 1, severity: 1, createdAt: -1 });
platformAuditLogSchema.index({ tenantId: 1, targetEntity: 1, targetId: 1, createdAt: -1 });
platformAuditLogSchema.index({ actorUserId: 1, createdAt: -1 });

platformAuditLogSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete'], function () {
  throw new Error('PlatformAuditLog records are immutable and append-only.');
});

const PlatformAuditLog = mongoose.model('PlatformAuditLog', platformAuditLogSchema);

module.exports = PlatformAuditLog;
