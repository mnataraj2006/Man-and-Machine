const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const DEFAULT_PAYMENT_METHODS = [
  { code: 'CASH', label: 'Cash', isActive: true },
  { code: 'UPI', label: 'UPI', isActive: true },
  { code: 'CARD', label: 'Card', isActive: true },
  { code: 'BANK_TRANSFER', label: 'Bank Transfer', isActive: true },
  { code: 'ONLINE', label: 'Online Payment', isActive: true },
  { code: 'OTHER', label: 'Other', isActive: true },
];

const DEFAULT_EXPENSE_CATEGORIES = [
  { name: 'Electricity', isActive: true },
  { name: 'Rent', isActive: true },
  { name: 'Equipment', isActive: true },
  { name: 'Maintenance', isActive: true },
  { name: 'Cleaning', isActive: true },
  { name: 'Staff', isActive: true },
  { name: 'Marketing', isActive: true },
  { name: 'Internet', isActive: true },
  { name: 'Water', isActive: true },
  { name: 'Supplies', isActive: true },
  { name: 'Other', isActive: true },
];

const paymentMethodConfigSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, uppercase: true, trim: true },
    label: { type: String, required: true, trim: true },
    isActive: { type: Boolean, default: true },
  },
  { _id: true }
);

const expenseCategoryConfigSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    isActive: { type: Boolean, default: true },
  },
  { _id: true }
);

const financeConfigSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    key: {
      type: String,
      default: 'default',
    },
    paymentMethods: {
      type: [paymentMethodConfigSchema],
      default: () => DEFAULT_PAYMENT_METHODS,
    },
    expenseCategories: {
      type: [expenseCategoryConfigSchema],
      default: () => DEFAULT_EXPENSE_CATEGORIES,
    },
    invoiceSettings: {
      prefix: { type: String, trim: true, uppercase: true, default: 'MM' },
      receiptPrefix: { type: String, trim: true, uppercase: true, default: 'RCP' },
      expensePrefix: { type: String, trim: true, uppercase: true, default: 'EXP' },
      sequenceStart: { type: Number, min: 1, default: 1 },
      defaultDueDays: { type: Number, min: 0, default: 7 },
      gstEnabled: { type: Boolean, default: false },
      gstRate: { type: Number, min: 0, max: 100, default: 0 },
      gstNumber: { type: String, trim: true, default: '' },
      receiptFooter: {
        type: String,
        trim: true,
        default: 'Thank you for training with MAN & MACHINE FITNESS GYM.',
      },
      showBranchAddress: { type: Boolean, default: true },
      printerSettings: {
        defaultPaperWidth: { type: String, enum: ['80mm', '58mm', 'A4'], default: '80mm' },
        showLogo: { type: Boolean, default: true },
        showAddress: { type: Boolean, default: true },
        showContact: { type: Boolean, default: true },
        showMemberPhone: { type: Boolean, default: true },
        showMembershipValidity: { type: Boolean, default: true },
        showTaxBreakdown: { type: Boolean, default: true },
        showPaymentMethod: { type: Boolean, default: true },
        showOutstandingBalance: { type: Boolean, default: true },
        showPoweredBy: { type: Boolean, default: true },
        termsAndConditions: { type: String, trim: true, default: '', maxlength: 500 },
        copies: { type: Number, min: 1, max: 5, default: 1 },
        branchOverrides: { type: mongoose.Schema.Types.Mixed, default: {} },
      },
    },
    defaults: {
      timezone: { type: String, default: 'Asia/Kolkata' },
      currency: { type: String, default: 'INR' },
      currencySymbol: { type: String, default: '₹' },
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

financeConfigSchema.index({ tenantId: 1, key: 1 }, { unique: true });

financeConfigSchema.statics.getOrCreateConfig = async function (tenantId = null) {
  const normalizedTenantId = tenantId || null;
  const filter = normalizedTenantId
    ? { tenantId: normalizedTenantId, key: 'default' }
    : { tenantId: null, key: 'default' };
  try {
    return await this.findOneAndUpdate(
      filter,
      { $setOnInsert: { tenantId: normalizedTenantId, key: 'default' } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );
  } catch (err) {
    if (err && err.code === 11000) {
      const existing = await this.findOne(filter);
      if (existing) return existing;
    }
    throw err;
  }
};

financeConfigSchema.plugin(tenantPlugin);

const FinanceConfig = mongoose.model('FinanceConfig', financeConfigSchema);

module.exports = FinanceConfig;
