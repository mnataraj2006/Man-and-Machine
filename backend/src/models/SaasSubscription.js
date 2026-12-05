const mongoose = require('mongoose');

const planChangeEntrySchema = new mongoose.Schema(
  {
    fromPlanId: { type: mongoose.Schema.Types.ObjectId, ref: 'SaasPlan', default: null },
    toPlanId: { type: mongoose.Schema.Types.ObjectId, ref: 'SaasPlan', required: true },
    action: {
      type: String,
      enum: ['INITIAL', 'UPGRADE', 'DOWNGRADE', 'SCHEDULED_DOWNGRADE', 'ADMIN_ASSIGN', 'CUSTOM_ASSIGN'],
      required: true,
    },
    reason: { type: String, trim: true, default: '' },
    actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    effectiveAt: { type: Date, default: Date.now },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const subscriptionAuditSchema = new mongoose.Schema(
  {
    action: { type: String, required: true, trim: true },
    previousStatus: { type: String, default: '' },
    newStatus: { type: String, default: '' },
    reason: { type: String, trim: true, default: '' },
    actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const featureOverrideEntrySchema = new mongoose.Schema(
  {
    featureKey: { type: String, required: true, uppercase: true, trim: true },
    mode: { type: String, enum: ['GRANT', 'RESTRICT'], required: true },
    reason: { type: String, required: true, trim: true },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const featureOverrideHistoryEntrySchema = new mongoose.Schema(
  {
    featureKey: { type: String, required: true, uppercase: true, trim: true },
    action: { type: String, enum: ['GRANTED', 'RESTRICTED', 'UPDATED', 'REMOVED', 'EXPIRED'], required: true },
    previousAccess: { type: String, default: '' },
    newAccess: { type: String, default: '' },
    reason: { type: String, trim: true, default: '' },
    actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: { type: String, trim: true, default: '' },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const saasSubscriptionSchema = new mongoose.Schema(
  {
    subscriptionNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
    },
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SaasPlan',
      required: true,
      index: true,
    },
    scheduledPlanId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SaasPlan',
      default: null,
    },
    scheduledBillingInterval: {
      type: String,
      enum: ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL', null],
      default: null,
    },
    status: {
      type: String,
      enum: ['TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD', 'SUSPENDED', 'CANCELLED', 'EXPIRED'],
      default: 'TRIALING',
      index: true,
    },
    billingInterval: {
      type: String,
      enum: ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL'],
      default: 'MONTHLY',
    },
    planVersion: {
      type: Number,
      default: 1,
      min: 1,
    },
    tenantOverrides: {
      customLimits: { type: mongoose.Schema.Types.Mixed, default: null },
      enabledFeatures: { type: [String], default: [] },
      disabledFeatures: { type: [String], default: [] },
      featureOverrides: { type: [featureOverrideEntrySchema], default: [] },
    },
    featureOverrideHistory: { type: [featureOverrideHistoryEntrySchema], default: [] },
    effectiveAt: { type: Date, default: null },
    planSnapshot: {
      planVersion: { type: Number, default: 1 },
      planName: { type: String, default: '' },
      agreedPrice: { type: Number, default: 0 },
      currency: { type: String, default: 'INR' },
      enabledFeatures: { type: [String], default: [] },
      limits: { type: mongoose.Schema.Types.Mixed, default: null },
      capturedAt: { type: Date, default: null },
    },
    startDate: { type: Date, default: Date.now },
    trialStartDate: { type: Date, default: null },
    trialEndDate: { type: Date, default: null },
    currentPeriodStart: { type: Date, default: Date.now },
    currentPeriodEnd: { type: Date, default: null },
    nextBillingDate: { type: Date, default: null },
    gracePeriodEnd: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    cancellationReason: { type: String, trim: true, default: '' },
    autoRenew: { type: Boolean, default: false },
    discountPercent: { type: Number, default: 0, min: 0, max: 100 },
    customPriceOverride: { type: Number, default: null, min: 0 },
    isLegacyArrangement: { type: Boolean, default: false },
    internalNotes: { type: String, trim: true, default: '' },
    lastRenewalAttemptAt: { type: Date, default: null },
    renewalRetryCount: { type: Number, default: 0, min: 0 },
    planChangeHistory: { type: [planChangeEntrySchema], default: [] },
    auditLogs: { type: [subscriptionAuditSchema], default: [] },
  },
  { timestamps: true }
);

// Only one active/in-flight subscription per tenant
saasSubscriptionSchema.index(
  { tenantId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ['TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD', 'SUSPENDED'] },
    },
  }
);
saasSubscriptionSchema.index({ tenantId: 1, createdAt: -1 });
saasSubscriptionSchema.index({ status: 1, nextBillingDate: 1 });
saasSubscriptionSchema.index({ status: 1, trialEndDate: 1 });
saasSubscriptionSchema.index({ status: 1, gracePeriodEnd: 1 });

const SaasSubscription = mongoose.model('SaasSubscription', saasSubscriptionSchema);

module.exports = SaasSubscription;
