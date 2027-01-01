const mongoose = require('mongoose');

const saasInvoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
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
    paymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SaasPayment',
      default: null,
    },
    planName: { type: String, required: true, trim: true },
    environment: {
      type: String,
      enum: ['SANDBOX', 'LIVE', 'UNKNOWN'],
      default: 'SANDBOX',
      index: true,
    },
    isTestInvoice: {
      type: Boolean,
      default: false,
      index: true,
    },
    billingInterval: {
      type: String,
      enum: ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUAL'],
      default: 'MONTHLY',
    },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    sellerInfo: {
      legalName: { type: String, default: 'Man & Machine Fitness SaaS' },
      address: { type: String, default: '' },
      state: { type: String, default: 'Tamil Nadu' },
      gstin: { type: String, default: '' },
      email: { type: String, default: 'billing@manandmachine.in' },
    },
    customerInfo: {
      name: { type: String, default: '' },
      email: { type: String, default: '' },
      phone: { type: String, default: '' },
      address: { type: String, default: '' },
      city: { type: String, default: '' },
      state: { type: String, default: '' },
      country: { type: String, default: 'India' },
      gstin: { type: String, default: '' },
    },
    subtotal: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    taxableAmount: { type: Number, required: true, min: 0 },
    taxConfig: {
      gstEnabled: { type: Boolean, default: false },
      gstRatePercent: { type: Number, default: 0 },
      cgstAmount: { type: Number, default: 0 },
      sgstAmount: { type: Number, default: 0 },
      igstAmount: { type: Number, default: 0 },
      placeOfSupply: { type: String, default: '' },
      taxExemptReason: { type: String, default: '' },
    },
    totalAmount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: ['DRAFT', 'ISSUED', 'PAID', 'OVERDUE', 'VOID', 'REFUNDED'],
      default: 'ISSUED',
      index: true,
    },
    issuedAt: { type: Date, default: Date.now },
    dueDate: { type: Date, default: Date.now },
    paidAt: { type: Date, default: null },
    paymentReference: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

saasInvoiceSchema.index({ tenantId: 1, issuedAt: -1 });
saasInvoiceSchema.index({ tenantId: 1, status: 1 });

const SaasInvoice = mongoose.model('SaasInvoice', saasInvoiceSchema);

module.exports = SaasInvoice;
