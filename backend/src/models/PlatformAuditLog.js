const mongoose = require('mongoose');

const platformAuditLogSchema = new mongoose.Schema(
  {
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    actorRole: {
      type: String,
      required: true,
      trim: true,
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
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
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
platformAuditLogSchema.index({ actorUserId: 1, createdAt: -1 });

// Enforce append-only semantics from application layer
platformAuditLogSchema.pre('updateOne', function () {
  throw new Error('PlatformAuditLog records are immutable and append-only.');
});
platformAuditLogSchema.pre('findOneAndUpdate', function () {
  throw new Error('PlatformAuditLog records are immutable and append-only.');
});
platformAuditLogSchema.pre('deleteOne', function () {
  throw new Error('PlatformAuditLog records are immutable and append-only.');
});

const PlatformAuditLog = mongoose.model('PlatformAuditLog', platformAuditLogSchema);

module.exports = PlatformAuditLog;
