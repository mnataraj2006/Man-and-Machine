const mongoose = require('mongoose');

const saasPlanVersionSchema = new mongoose.Schema(
  {
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SaasPlan',
      required: true,
      index: true,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
    },
    code: { type: String, required: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    displayLabel: { type: String, trim: true, default: '' },
    description: { type: String, trim: true, default: '' },
    pricing: { type: mongoose.Schema.Types.Mixed, required: true },
    trialDays: { type: Number, default: 14 },
    limits: { type: mongoose.Schema.Types.Mixed, required: true },
    enabledFeatures: { type: [String], default: [] },
    disabledFeatures: { type: [String], default: [] },
    isPublic: { type: Boolean, default: true },
    isRecommended: { type: Boolean, default: false },
    isCustom: { type: Boolean, default: false },
    status: { type: String, default: 'DRAFT' },
    subscriberPolicy: { type: String, default: 'GRANDFATHER_EXISTING' },
    effectiveFrom: { type: Date, default: null },
    changeSummary: { type: String, trim: true, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

saasPlanVersionSchema.index({ planId: 1, version: 1 }, { unique: true });

const SaasPlanVersion = mongoose.model('SaasPlanVersion', saasPlanVersionSchema);

module.exports = SaasPlanVersion;
