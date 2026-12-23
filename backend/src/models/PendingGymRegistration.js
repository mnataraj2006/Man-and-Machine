const mongoose = require('mongoose');

const pendingGymRegistrationSchema = new mongoose.Schema(
  {
    registrationRef: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SaasPlan',
      required: true,
    },
    billingInterval: {
      type: String,
      enum: ['MONTHLY', 'QUARTERLY', 'ANNUAL'],
      default: 'MONTHLY',
    },
    environment: {
      type: String,
      enum: ['SANDBOX', 'LIVE', 'UNKNOWN'],
      default: 'SANDBOX',
      index: true,
    },
    isSandboxAuthorized: {
      type: Boolean,
      default: false,
    },
    sandboxAuthMethod: {
      type: String,
      trim: true,
      default: '',
    },
    gym: {
      name: { type: String, required: true, trim: true },
      legalName: { type: String, trim: true, default: '' },
      gymType: { type: String, trim: true, default: 'Fitness & Strength' },
      description: { type: String, trim: true, default: '' },
      email: { type: String, required: true, lowercase: true, trim: true },
      phone: { type: String, required: true, trim: true },
      website: { type: String, trim: true, default: '' },
      gstin: { type: String, trim: true, uppercase: true, default: '' },
      slug: { type: String, trim: true, lowercase: true, default: '' },
      country: { type: String, required: true, trim: true, default: 'India' },
      state: { type: String, required: true, trim: true },
      district: { type: String, trim: true, default: '' },
      city: { type: String, required: true, trim: true },
      area: { type: String, trim: true, default: '' },
      address: { type: String, required: true, trim: true },
      addressLine2: { type: String, trim: true, default: '' },
      postalCode: { type: String, trim: true, default: '' },
      landmark: { type: String, trim: true, default: '' },
    },
    owner: {
      name: { type: String, required: true, trim: true },
      email: { type: String, required: true, lowercase: true, trim: true, index: true },
      phone: { type: String, required: true, trim: true },
      passwordHash: { type: String, required: true, select: false },
    },
    branch: {
      name: { type: String, required: true, trim: true, default: 'Main Branch' },
      address: { type: String, trim: true, default: '' },
      phone: { type: String, trim: true, default: '' },
      openingHours: {
        type: String,
        trim: true,
        default: 'Mon-Sat: 5:30 AM - 9:30 PM | Sun: 6:00 AM - 12:00 PM',
      },
      operatingSchedule: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
      },
      timezone: { type: String, trim: true, default: 'Asia/Kolkata' },
      currency: { type: String, trim: true, default: 'INR' },
    },
    pricing: {
      baseAmount: { type: Number, required: true, min: 0 },
      couponCode: { type: String, trim: true, uppercase: true, default: '' },
      couponDiscountAmount: { type: Number, default: 0, min: 0 },
      couponRedemptionId: { type: mongoose.Schema.Types.ObjectId, ref: 'SaasCouponRedemption', default: null },
      taxRate: { type: Number, default: 0 },
      taxAmount: { type: Number, default: 0 },
      totalAmount: { type: Number, required: true, min: 0 },
      currency: { type: String, default: 'INR' },
    },
    payment: {
      provider: { type: String, enum: ['RAZORPAY', 'SANDBOX'], default: 'SANDBOX' },
      orderId: { type: String, required: true, unique: true, index: true },
      paymentId: { type: String, default: '' },
      signature: { type: String, default: '' },
      status: {
        type: String,
        enum: ['PENDING', 'CAPTURED', 'FAILED', 'CANCELLED'],
        default: 'PENDING',
      },
      failureReason: { type: String, default: '' },
      paidAt: { type: Date, default: null },
    },
    status: {
      type: String,
      enum: [
        'PENDING_PAYMENT',
        'PAYMENT_VERIFIED',
        'PROCESSING',
        'COMPLETED',
        'FAILED',
        'RECOVERY_REQUIRED',
        'CANCELLED',
        'EXPIRED',
      ],
      default: 'PENDING_PAYMENT',
      index: true,
    },
    activatedTenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', default: null },
    activatedOwnerUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    activatedBranchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', default: null },
    activatedSubscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: 'SaasSubscription', default: null },
    activatedInvoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'SaasInvoice', default: null },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
      index: true,
    },
  },
  { timestamps: true }
);

const PendingGymRegistration = mongoose.model('PendingGymRegistration', pendingGymRegistrationSchema);

module.exports = PendingGymRegistration;
