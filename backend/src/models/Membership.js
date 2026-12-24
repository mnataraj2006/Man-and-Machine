const tenantPlugin = require('./plugins/tenantPlugin');
const mongoose = require('mongoose');

const extensionHistorySchema = new mongoose.Schema(
  {
    previousExpiryDate: { type: Date, default: null },
    newExpiryDate: { type: Date, default: null },
    daysAdded: { type: Number, default: 0 },
    reason: { type: String, trim: true, default: '' },
    isComplimentary: { type: Boolean, default: true },
    extendedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    extendedAt: { type: Date, default: Date.now },
  },
  { _id: true, strict: false }
);

const freezeHistorySchema = new mongoose.Schema(
  {
    action: { type: String, trim: true, default: 'FREEZE' },
    frozenAt: { type: Date, default: null },
    resumedAt: { type: Date, default: null },
    reason: { type: String, trim: true, default: '' },
    daysFrozen: { type: Number, default: 0 },
    extendedExpiryDate: { type: Date, default: null },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { _id: true, strict: false }
);

const membershipSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    clientProfileId: { type: mongoose.Schema.Types.ObjectId, ref: 'ClientProfile', default: null, index: true },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
      index: true,
    },
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MembershipPlan',
      default: null,
      index: true,
    },
    planName: {
      type: String,
      required: [true, 'Plan name is required'],
      trim: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'EXPIRED', 'PAUSED', 'FROZEN', 'CANCELLED', 'PENDING', 'PENDING_PAYMENT', 'UPCOMING', 'UPGRADED'],
      default: 'ACTIVE',
      index: true,
    },
    startDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    expiryDate: {
      type: Date,
      required: true,
    },
    durationDays: {
      type: Number,
      default: 30,
    },
    durationMonths: {
      type: Number,
      default: 1,
    },
    // Historical pricing snapshot fields
    basePrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    joiningFee: {
      type: Number,
      default: 0,
      min: 0,
    },
    discountType: {
      type: String,
      enum: ['NONE', 'FIXED', 'PERCENTAGE'],
      default: 'NONE',
    },
    discountValue: {
      type: Number,
      default: 0,
      min: 0,
    },
    finalAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    amount: {
      type: Number,
      default: 0,
      min: 0,
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    trainingPreference: {
      type: String,
      enum: ['SELF_TRAINED', 'PERSONAL_TRAINER'],
      default: 'SELF_TRAINED',
    },
    trainerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    paymentMethod: {
      type: String,
      default: 'UPI',
    },
    paymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment',
      default: null,
    },
    renewalRequested: {
      type: Boolean,
      default: false,
    },
    renewalRequestedAt: {
      type: Date,
      default: null,
    },
    previousMembershipId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      default: null,
      index: true,
    },
    transactionType: {
      type: String,
      enum: ['INITIAL', 'RENEWAL', 'UPGRADE', 'DOWNGRADE', 'REACTIVATION'],
      default: 'INITIAL',
      index: true,
    },
    discountAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    discountReason: {
      type: String,
      trim: true,
      default: '',
    },
    taxRate: {
      type: Number,
      default: 0,
      min: 0,
    },
    taxAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      default: null,
      index: true,
    },
    invoiceNumber: {
      type: String,
      trim: true,
      default: '',
    },
    paymentStatus: {
      type: String,
      enum: ['PAID', 'PARTIALLY_PAID', 'PARTIAL', 'UNPAID', 'FREE', 'NOT_RECORDED', 'PENDING_APPROVAL'],
      default: 'PAID',
    },
    feeStatus: {
      type: String,
      enum: ['RECORDED', 'FREE', 'DISCOUNTED_ZERO', 'NOT_RECORDED'],
      default: undefined,
      index: true,
    },
    isFree: {
      type: Boolean,
      default: false,
    },
    feeNotRecorded: {
      type: Boolean,
      default: false,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      default: undefined,
    },
    sourceMembershipId: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    sourceMemberId: {
      type: String,
      trim: true,
      default: '',
    },
    sourcePlatform: {
      type: String,
      trim: true,
      default: '',
    },
    migrationSessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MigrationSession',
      default: null,
    },
    eligibilityStatus: {
      type: String,
      enum: ['ACTIVE', 'EXPIRED', 'FUTURE', 'FROZEN', 'SUSPENDED', 'CANCELLED', 'UNKNOWN', ''],
      default: '',
    },
    paidAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    outstandingAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    renewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    renewedAt: {
      type: Date,
      default: null,
    },
    extensionHistory: {
      type: [extensionHistorySchema],
      default: [],
    },
    freezeHistory: {
      type: [freezeHistorySchema],
      default: [],
    },
    lastReminderSentAt: {
      type: Date,
      default: null,
    },
    pricingSnapshot: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    reversal: {
      isReversed: { type: Boolean, default: false },
      reversedAt: { type: Date, default: null },
      reversedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      reason: { type: String, trim: true, default: '' },
    },
    upgradeDetails: {
      isUpgrade: { type: Boolean, default: false },
      upgradeId: { type: mongoose.Schema.Types.ObjectId, ref: 'MembershipUpgrade', default: null },
      upgradeType: { type: String, enum: ['SCHEDULED', 'IMMEDIATE', ''], default: '' },
      previousPlanId: { type: mongoose.Schema.Types.ObjectId, ref: 'MembershipPlan', default: null },
      previousPlanName: { type: String, trim: true, default: '' },
      creditApplied: { type: Number, default: 0, min: 0 },
      remainingDaysAtUpgrade: { type: Number, default: 0, min: 0 },
      originalDurationDays: { type: Number, default: 0, min: 0 },
      supersededByMembershipId: { type: mongoose.Schema.Types.ObjectId, ref: 'Membership', default: null },
      upgradedAt: { type: Date, default: null },
      upgradedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    },
  },
  {
    timestamps: true,
  }
);

membershipSchema.index({ tenantId: 1, status: 1, startDate: 1 });

// Pre-save hook to ensure amount and finalAmount stay synchronized
membershipSchema.pre('save', function () {
  if (this.feeStatus === 'NOT_RECORDED' || this.feeNotRecorded === true) {
    return;
  }
  if (this.finalAmount !== undefined && this.finalAmount !== null && this.amount === 0) {
    this.amount = this.finalAmount;
  } else if (this.amount !== undefined && this.amount !== null && this.finalAmount === 0) {
    this.finalAmount = this.amount;
  }
});

membershipSchema.index({ branchId: 1, status: 1, expiryDate: -1 });
membershipSchema.index({ tenantId: 1, branchId: 1, status: 1, expiryDate: -1 });
membershipSchema.index({ tenantId: 1, clientProfileId: 1, expiryDate: -1 });
membershipSchema.index({ tenantId: 1, planId: 1, status: 1 });
membershipSchema.index({ tenantId: 1, status: 1, expiryDate: 1 });
membershipSchema.index({ tenantId: 1, expiryDate: 1 });
membershipSchema.index({ userId: 1, status: 1, expiryDate: -1 });
membershipSchema.index({ userId: 1, createdAt: -1 });
membershipSchema.index({ clientProfileId: 1, status: 1, expiryDate: -1 });
membershipSchema.index({ clientProfileId: 1, createdAt: -1 });
membershipSchema.index({ startDate: -1, createdAt: -1 });
membershipSchema.index(
  { tenantId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } } }
);

membershipSchema.plugin(tenantPlugin, { compoundDateIndex: true });

const Membership = mongoose.model('Membership', membershipSchema);

module.exports = Membership;
