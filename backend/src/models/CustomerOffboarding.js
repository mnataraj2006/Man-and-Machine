const mongoose = require('mongoose');

const customerOffboardingSchema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true },
    stage: {
      type: String,
      enum: [
        'INITIATED',
        'REVIEWED',
        'SCHEDULED',
        'EXPORTED',
        'RESTRICTED',
        'ARCHIVED',
        'COMPLETED',
        'CANCELLED',
        'RESTORED',
      ],
      default: 'INITIATED',
      index: true,
    },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    requestedTerminationDate: { type: Date, default: null },
    retentionExpiresAt: { type: Date, default: null },
    retentionHold: { type: Boolean, default: false },
    retentionHoldReason: { type: String, trim: true, default: '' },
    recoveryEligible: { type: Boolean, default: true },
    exportJobId: { type: mongoose.Schema.Types.ObjectId, ref: 'TenantExportJob', default: null },
    ownerNotifiedAt: { type: Date, default: null },
    snapshot: {
      branchesCount: { type: Number, default: 0 },
      membersCount: { type: Number, default: 0 },
      employeesCount: { type: Number, default: 0 },
      devicesCount: { type: Number, default: 0 },
      subscriptionStatus: { type: String, default: '' },
      outstandingBalance: { type: Number, default: 0 },
      previousTenantStatus: { type: String, default: '' },
    },
    initiatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    restoredAt: { type: Date, default: null },
    timeline: [
      {
        stage: { type: String, required: true },
        actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        note: { type: String, default: '' },
        timestamp: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

customerOffboardingSchema.index(
  { tenantId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      stage: { $in: ['INITIATED', 'REVIEWED', 'SCHEDULED', 'EXPORTED', 'RESTRICTED', 'ARCHIVED'] },
    },
  }
);

module.exports = mongoose.model('CustomerOffboarding', customerOffboardingSchema);
