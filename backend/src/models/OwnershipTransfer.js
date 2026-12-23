const mongoose = require('mongoose');

const ownershipTransferSchema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    currentOwnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    newOwnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    recipientEmail: { type: String, required: true, trim: true, lowercase: true },
    recipientName: { type: String, trim: true, default: '' },
    previousOwnerNextRole: {
      type: String,
      enum: ['GYM_ADMIN', 'ADMIN', 'MANAGER', 'INACTIVE'],
      default: 'GYM_ADMIN',
    },
    status: {
      type: String,
      enum: [
        'DRAFT',
        'AWAITING_CONFIRMATION',
        'AWAITING_RECIPIENT_ACCEPTANCE',
        'READY_FOR_TRANSFER',
        'COMPLETED',
        'REJECTED',
        'CANCELLED',
        'EXPIRED',
        'FAILED',
      ],
      default: 'AWAITING_RECIPIENT_ACCEPTANCE',
      index: true,
    },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    isRecoveryTransfer: { type: Boolean, default: false },
    currentOwnerConfirmedAt: { type: Date, default: null },
    recipientAcceptedAt: { type: Date, default: null },
    initiatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    executedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    expiresAt: { type: Date, default: () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) },
    failureReason: { type: String, trim: true, default: '' },
    timeline: [
      {
        action: { type: String, required: true },
        actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        note: { type: String, default: '' },
        timestamp: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

// Prevent concurrent active ownership transfers for the same gym
ownershipTransferSchema.index(
  { tenantId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: {
        $in: ['DRAFT', 'AWAITING_CONFIRMATION', 'AWAITING_RECIPIENT_ACCEPTANCE', 'READY_FOR_TRANSFER'],
      },
    },
  }
);

module.exports = mongoose.model('OwnershipTransfer', ownershipTransferSchema);
