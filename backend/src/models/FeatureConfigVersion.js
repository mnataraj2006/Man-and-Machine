const mongoose = require('mongoose');

const featureConfigVersionSchema = new mongoose.Schema(
  {
    versionNumber: { type: Number, required: true, unique: true, index: true },
    scope: {
      type: String,
      enum: ['GLOBAL_FEATURE', 'PLAN_MATRIX', 'TENANT_OVERRIDE', 'ROLLBACK'],
      required: true,
      index: true,
    },
    featureKey: { type: String, uppercase: true, trim: true, default: '', index: true },
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', default: null, index: true },
    affectedPlanIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'SaasPlan' }],
    previousState: { type: mongoose.Schema.Types.Mixed, default: null },
    newState: { type: mongoose.Schema.Types.Mixed, default: null },
    affectedGymsCount: { type: Number, default: 0 },
    reason: { type: String, trim: true, default: '', maxlength: 500 },
    rolledBackFromVersion: { type: Number, default: null },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    changedByName: { type: String, trim: true, default: '' },
    status: { type: String, enum: ['APPLIED', 'ROLLED_BACK'], default: 'APPLIED' },
  },
  { timestamps: true }
);

featureConfigVersionSchema.index({ createdAt: -1 });

module.exports = mongoose.model('FeatureConfigVersion', featureConfigVersionSchema);
