const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const membershipUpgradeSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    clientProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClientProfile',
      required: true,
      index: true,
    },
    memberDisplayId: { type: String, trim: true, default: '' },
    memberName: { type: String, trim: true, default: '' },
    previousMembershipId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      required: true,
      index: true,
    },
    newMembershipId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      required: true,
      index: true,
    },
    previousPlanId: { type: mongoose.Schema.Types.ObjectId, ref: 'MembershipPlan', default: null },
    previousPlanName: { type: String, trim: true, default: '' },
    newPlanId: { type: mongoose.Schema.Types.ObjectId, ref: 'MembershipPlan', default: null },
    newPlanName: { type: String, trim: true, default: '' },
    upgradeType: {
      type: String,
      enum: ['SCHEDULED', 'IMMEDIATE'],
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['PENDING_PAYMENT', 'SCHEDULED', 'COMPLETED', 'CANCELLED', 'FAILED'],
      default: 'SCHEDULED',
      index: true,
    },
    effectiveDate: { type: Date, required: true, index: true },
    newExpiryDate: { type: Date, required: true },
    previousExpiryDate: { type: Date, default: null },
    remainingDaysAtUpgrade: { type: Number, default: 0, min: 0 },
    originalDurationDays: { type: Number, default: 0, min: 0 },
    originalAmountPaid: { type: Number, default: 0, min: 0 },
    newPlanPrice: { type: Number, default: 0, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    creditApplied: { type: Number, default: 0, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    finalPayableAmount: { type: Number, default: 0, min: 0 },
    amountCollected: { type: Number, default: 0, min: 0 },
    outstandingAmount: { type: Number, default: 0, min: 0 },
    paymentMethod: { type: String, trim: true, default: 'CASH' },
    paymentStatus: {
      type: String,
      enum: ['PAID', 'PARTIALLY_PAID', 'UNPAID', 'FREE'],
      default: 'UNPAID',
    },
    invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', default: null },
    invoiceNumber: { type: String, trim: true, default: '' },
    paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
    reason: { type: String, trim: true, required: true },
    notes: { type: String, trim: true, default: '' },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    performedByName: { type: String, trim: true, default: '' },
    performedByRole: { type: String, trim: true, default: '' },
    activatedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    cancelReason: { type: String, trim: true, default: '' },
    idempotencyKey: { type: String, trim: true, default: undefined },
  },
  { timestamps: true }
);

membershipUpgradeSchema.index({ tenantId: 1, createdAt: -1 });
membershipUpgradeSchema.index({ tenantId: 1, status: 1, effectiveDate: 1 });
membershipUpgradeSchema.index(
  { tenantId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } } }
);

membershipUpgradeSchema.plugin(tenantPlugin);

const MembershipUpgrade = mongoose.model('MembershipUpgrade', membershipUpgradeSchema);

module.exports = MembershipUpgrade;
