const mongoose = require('mongoose');

const saasBillingConfigSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      default: 'PLATFORM_SAAS_CONFIG',
      unique: true,
    },
    invoiceSequence: {
      type: Number,
      default: 0,
      min: 0,
    },
    defaultTrialDays: {
      type: Number,
      default: 14,
      min: 0,
      max: 90,
    },
    defaultGracePeriodDays: {
      type: Number,
      default: 7,
      min: 0,
      max: 60,
    },
    retentionDaysAfterCancel: {
      type: Number,
      default: 90,
      min: 7,
      max: 3650,
    },
    billingTimezone: {
      type: String,
      default: 'Asia/Kolkata',
    },
    billingEmail: {
      type: String,
      default: 'billing@manandmachine.in',
      trim: true,
      lowercase: true,
    },
    sellerInfo: {
      legalName: { type: String, default: 'Man & Machine Fitness SaaS' },
      address: { type: String, default: 'Tamil Nadu, India' },
      state: { type: String, default: 'Tamil Nadu' },
      gstin: { type: String, default: '' },
      email: { type: String, default: 'billing@manandmachine.in' },
    },
    taxConfig: {
      gstEnabled: { type: Boolean, default: false },
      gstRatePercent: { type: Number, default: 18, min: 0, max: 28 },
      sellerState: { type: String, default: 'Tamil Nadu' },
    },
  },
  { timestamps: true }
);

saasBillingConfigSchema.statics.getConfig = async function () {
  return this.findOneAndUpdate(
    { key: 'PLATFORM_SAAS_CONFIG' },
    { $setOnInsert: { key: 'PLATFORM_SAAS_CONFIG' } },
    { upsert: true, returnDocument: 'after' }
  );
};

saasBillingConfigSchema.statics.allocateNextInvoiceNumber = async function () {
  const year = new Date().getFullYear();
  const doc = await this.findOneAndUpdate(
    { key: 'PLATFORM_SAAS_CONFIG' },
    { $inc: { invoiceSequence: 1 } },
    { upsert: true, returnDocument: 'after' }
  );
  return `MM-SAAS-${year}-${String(doc.invoiceSequence).padStart(5, '0')}`;
};

const SaasBillingConfig = mongoose.model('SaasBillingConfig', saasBillingConfigSchema);

module.exports = SaasBillingConfig;
