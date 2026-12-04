const mongoose = require('mongoose');

const saasPlanSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Plan name is required'],
      trim: true,
    },
    displayLabel: {
      type: String,
      trim: true,
      default: '',
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    pricing: {
      monthly: { type: Number, required: true, min: 0 },
      quarterly: { type: Number, required: true, min: 0 },
      halfYearly: { type: Number, default: 0, min: 0 },
      annual: { type: Number, required: true, min: 0 },
      currency: { type: String, default: 'INR', uppercase: true, trim: true },
      setupFee: { type: Number, default: 0, min: 0 },
      discounts: {
        monthly: { type: Number, default: 0, min: 0, max: 100 },
        quarterly: { type: Number, default: 0, min: 0, max: 100 },
        halfYearly: { type: Number, default: 0, min: 0, max: 100 },
        annual: { type: Number, default: 0, min: 0, max: 100 },
      },
      taxSettings: {
        taxMode: {
          type: String,
          enum: ['PLATFORM_DEFAULT', 'EXEMPT', 'CUSTOM_RATE'],
          default: 'PLATFORM_DEFAULT',
        },
        customTaxRatePercent: { type: Number, default: 0, min: 0, max: 28 },
        taxInclusive: { type: Boolean, default: false },
      },
    },
    trialDays: {
      type: Number,
      default: 14,
      min: 0,
      max: 365,
    },
    limits: {
      maxBranches: { type: Number, default: 1, min: -1 }, // -1 = unlimited
      maxActiveMembers: { type: Number, default: 250, min: -1 }, // legacy alias synced with maxActiveClients
      maxActiveClients: { type: Number, default: 250, min: -1 },
      maxTrainers: { type: Number, default: 5, min: -1 },
      maxEmployees: { type: Number, default: 10, min: -1 },
      maxAdmins: { type: Number, default: 3, min: -1 },
      maxBiometricDevices: { type: Number, default: 2, min: -1 },
      maxSmsPerMonth: { type: Number, default: 500, min: -1 },
      maxWhatsappPerMonth: { type: Number, default: 0, min: -1 },
      maxEmailsPerMonth: { type: Number, default: 1000, min: -1 },
      maxStorageMb: { type: Number, default: 1024, min: -1 },
      maxIntegrations: { type: Number, default: 2, min: -1 },
    },
    enabledFeatures: {
      type: [String],
      default: [],
    },
    disabledFeatures: {
      type: [String],
      default: [],
    },
    isPublic: {
      type: Boolean,
      default: true,
      index: true,
    },
    isRecommended: {
      type: Boolean,
      default: false,
    },
    isDefault: {
      type: Boolean,
      default: false,
    },
    isCustom: {
      type: Boolean,
      default: false,
    },
    assignedTenantIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tenant' }],
      default: [],
    },
    duplicatedFromPlanId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SaasPlan',
      default: null,
    },
    effectiveFrom: {
      type: Date,
      default: null,
    },
    subscriberPolicy: {
      type: String,
      enum: ['GRANDFATHER_EXISTING', 'APPLY_ON_RENEWAL', 'APPLY_IMMEDIATELY'],
      default: 'GRANDFATHER_EXISTING',
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    status: {
      type: String,
      enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED', 'INACTIVE'],
      default: 'DRAFT',
      index: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

saasPlanSchema.pre('validate', function syncClientLimitAliases() {
  if (this.limits) {
    if (this.limits.maxActiveClients !== undefined && this.limits.maxActiveMembers === undefined) {
      this.limits.maxActiveMembers = this.limits.maxActiveClients;
    } else if (this.limits.maxActiveMembers !== undefined && this.limits.maxActiveClients === undefined) {
      this.limits.maxActiveClients = this.limits.maxActiveMembers;
    }
  }
});

const SaasPlan = mongoose.model('SaasPlan', saasPlanSchema);

module.exports = SaasPlan;
