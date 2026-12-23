const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const templateSectionSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: [
        'GYM_HEADER',
        'INVOICE_META',
        'MEMBER_INFO',
        'MEMBERSHIP_INFO',
        'LINE_ITEMS',
        'TOTALS',
        'PAYMENT_INFO',
        'NOTES',
        'SIGNATURE',
        'FOOTER',
        'DIVIDER',
        'CUSTOM_TEXT',
      ],
      required: true,
    },
    label: { type: String, trim: true, default: '' },
    visible: { type: Boolean, default: true },
    align: { type: String, enum: ['left', 'center', 'right'], default: 'left' },
    spacingTopMm: { type: Number, min: 0, max: 40, default: 2 },
    spacingBottomMm: { type: Number, min: 0, max: 40, default: 2 },
    customText: { type: String, trim: true, default: '', maxlength: 500 },
  },
  { _id: false }
);

const invoiceTemplateSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: { type: String, trim: true, default: '' },
    description: { type: String, trim: true, default: '', maxlength: 300 },
    builtInKey: { type: String, trim: true, default: '' },
    isBuiltIn: { type: Boolean, default: false },
    isDefault: { type: Boolean, default: false },
    isArchived: { type: Boolean, default: false },
    version: { type: Number, default: 1, min: 1 },
    schemaVersion: { type: Number, default: 1 },
    sections: { type: [templateSectionSchema], default: [] },
    tableColumns: {
      description: { type: Boolean, default: true },
      quantity: { type: Boolean, default: true },
      unitPrice: { type: Boolean, default: false },
      amount: { type: Boolean, default: true },
    },
    style: {
      logoWidthMm: { type: Number, min: 10, max: 120, default: 32 },
      borderThicknessPx: { type: Number, min: 0, max: 4, default: 1 },
      cellPaddingMm: { type: Number, min: 0.5, max: 6, default: 2 },
      sectionGapMm: { type: Number, min: 0, max: 12, default: 3 },
      dividerStyle: { type: String, enum: ['dashed', 'solid', 'none'], default: 'solid' },
    },
    content: {
      showLogo: { type: Boolean, default: true },
      showGymName: { type: Boolean, default: true },
      showBranchName: { type: Boolean, default: true },
      showAddress: { type: Boolean, default: true },
      showPhone: { type: Boolean, default: true },
      showEmail: { type: Boolean, default: true },
      showGstin: { type: Boolean, default: true },
      showInvoiceNumber: { type: Boolean, default: true },
      showInvoiceDate: { type: Boolean, default: true },
      showInvoiceStatus: { type: Boolean, default: true },
      showMemberId: { type: Boolean, default: true },
      showMemberPhone: { type: Boolean, default: true },
      showMembershipDates: { type: Boolean, default: true },
      showPaymentMethod: { type: Boolean, default: true },
      showReferenceNumber: { type: Boolean, default: true },
      showOutstandingBalance: { type: Boolean, default: true },
      showTaxBreakdown: { type: Boolean, default: true },
      showReceivedBy: { type: Boolean, default: true },
      showSignature: { type: Boolean, default: false },
      showPoweredBy: { type: Boolean, default: true },
      thankYouMessage: { type: String, trim: true, default: 'Thank you for training with us!', maxlength: 300 },
      termsAndConditions: { type: String, trim: true, default: '', maxlength: 600 },
      notes: { type: String, trim: true, default: '', maxlength: 400 },
    },
    preprinted: {
      enabled: { type: Boolean, default: false },
      guideImageDataUrl: { type: String, default: '' },
      hideHeaderText: { type: Boolean, default: false },
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

invoiceTemplateSchema.index({ tenantId: 1, isArchived: 1, isDefault: -1 });
invoiceTemplateSchema.plugin(tenantPlugin, { compoundDateIndex: false });

module.exports = mongoose.model('InvoiceTemplate', invoiceTemplateSchema);
