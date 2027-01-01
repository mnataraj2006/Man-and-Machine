const mongoose = require('mongoose');

const saasCouponSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, default: '', maxlength: 400 },
    discountType: { type: String, enum: ['PERCENTAGE', 'FIXED'], required: true },
    discountValue: { type: Number, required: true, min: 0.01 },
    maxDiscountAmount: { type: Number, default: null, min: 0 },
    minPurchaseAmount: { type: Number, default: 0, min: 0 },
    eligiblePlanIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'SaasPlan' }],
    eligibleBillingIntervals: {
      type: [String],
      enum: ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL'],
      default: [],
    },
    eligibleTenantIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tenant' }],
    newCustomersOnly: { type: Boolean, default: false },
    existingCustomersOnly: { type: Boolean, default: false },
    firstPurchaseOnly: { type: Boolean, default: false },
    allowRenewals: { type: Boolean, default: true },
    maxTotalRedemptions: { type: Number, default: null, min: 1 },
    maxRedemptionsPerGym: { type: Number, default: 1, min: 1 },
    redemptionCount: { type: Number, default: 0, min: 0 },
    totalDiscountGranted: { type: Number, default: 0, min: 0 },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE', 'ARCHIVED'], default: 'ACTIVE', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

const saasCouponRedemptionSchema = new mongoose.Schema(
  {
    couponId: { type: mongoose.Schema.Types.ObjectId, ref: 'SaasCoupon', required: true, index: true },
    couponCode: { type: String, required: true, uppercase: true, trim: true },
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', default: null, index: true },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: 'SaasPlan', default: null },
    invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'SaasInvoice', default: null },
    paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'SaasPayment', default: null },
    idempotencyKey: { type: String, trim: true, default: '' },
    originalAmount: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, required: true, min: 0 },
    finalAmount: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ['RESERVED', 'REDEEMED', 'RELEASED', 'EXPIRED'],
      default: 'RESERVED',
      index: true,
    },
    reservedUntil: { type: Date, default: () => new Date(Date.now() + 30 * 60 * 1000) },
    redeemedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

saasCouponRedemptionSchema.index(
  { couponId: 1, tenantId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } } }
);

const SaasCoupon = mongoose.model('SaasCoupon', saasCouponSchema);
const SaasCouponRedemption = mongoose.model('SaasCouponRedemption', saasCouponRedemptionSchema);

module.exports = { SaasCoupon, SaasCouponRedemption };
