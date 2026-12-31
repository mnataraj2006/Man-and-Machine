const mongoose = require('mongoose');

const saasPaymentSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    subscriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SaasSubscription',
      required: true,
      index: true,
    },
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SaasPlan',
      required: true,
    },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SaasInvoice',
      default: null,
    },
    amount: { type: Number, required: true, min: 0 },
    amountPaise: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR', uppercase: true },
    environment: {
      type: String,
      enum: ['SANDBOX', 'LIVE', 'UNKNOWN'],
      default: 'SANDBOX',
      index: true,
    },
    isTestTransaction: {
      type: Boolean,
      default: false,
      index: true,
    },
    billingInterval: {
      type: String,
      enum: ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL'],
      default: 'MONTHLY',
    },
    provider: {
      type: String,
      enum: ['RAZORPAY', 'SANDBOX', 'MANUAL'],
      default: 'SANDBOX',
    },
    providerOrderId: {
      type: String,
      trim: true,
      sparse: true,
      unique: true,
    },
    providerPaymentId: {
      type: String,
      trim: true,
      sparse: true,
      unique: true,
    },
    providerSignature: {
      type: String,
      trim: true,
      select: false,
      default: '',
    },
    status: {
      type: String,
      enum: ['CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED', 'CANCELLED'],
      default: 'CREATED',
      index: true,
    },
    activationStatus: {
      type: String,
      enum: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'],
      default: 'PENDING',
    },
    failureReason: { type: String, trim: true, default: '' },
    paidAt: { type: Date, default: null },
    refund: {
      refundId: { type: String, trim: true, default: '' },
      amount: { type: Number, default: 0 },
      reason: { type: String, trim: true, default: '' },
      status: { type: String, enum: ['', 'REQUESTED', 'PENDING', 'PROCESSED', 'FAILED'], default: '' },
      refundedAt: { type: Date, default: null },
      actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    },
    webhookEventsProcessed: { type: [String], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

saasPaymentSchema.index({ tenantId: 1, createdAt: -1 });
saasPaymentSchema.index({ subscriptionId: 1, status: 1 });

const SaasPayment = mongoose.model('SaasPayment', saasPaymentSchema);

module.exports = SaasPayment;
