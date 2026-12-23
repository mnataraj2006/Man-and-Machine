const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const printerProfileSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      default: null,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    printerType: {
      type: String,
      enum: ['STANDARD', 'THERMAL', 'CONTINUOUS', 'PREPRINTED'],
      default: 'STANDARD',
    },
    printerLabel: { type: String, trim: true, default: '', maxlength: 100 },
    paper: {
      format: {
        type: String,
        enum: ['A4', 'A5', 'A6', 'LETTER', 'LEGAL', 'THERMAL_80', 'THERMAL_58', 'CUSTOM'],
        default: 'CUSTOM',
      },
      widthMm: { type: Number, required: true, min: 40, max: 500, default: 150 },
      heightMm: { type: Number, min: 0, max: 1000, default: 180 },
      heightMode: { type: String, enum: ['FIXED', 'AUTO'], default: 'FIXED' },
      orientation: { type: String, enum: ['PORTRAIT', 'LANDSCAPE'], default: 'PORTRAIT' },
    },
    margins: {
      topMm: { type: Number, min: 0, max: 60, default: 8 },
      bottomMm: { type: Number, min: 0, max: 60, default: 8 },
      leftMm: { type: Number, min: 0, max: 60, default: 8 },
      rightMm: { type: Number, min: 0, max: 60, default: 8 },
      locked: { type: Boolean, default: true },
    },
    offsets: {
      horizontalMm: { type: Number, min: -40, max: 40, default: 0 },
      verticalMm: { type: Number, min: -40, max: 40, default: 0 },
    },
    typography: {
      fontFamily: { type: String, trim: true, default: 'Arial' },
      baseFontSizePt: { type: Number, min: 7, max: 20, default: 12 },
      lineHeight: { type: Number, min: 1.0, max: 2.2, default: 1.38 },
      textColor: { type: String, trim: true, default: '#000000' },
      gymNamePt: { type: Number, min: 10, max: 32, default: 20 },
      invoiceTitlePt: { type: Number, min: 9, max: 28, default: 18 },
      memberNamePt: { type: Number, min: 8, max: 22, default: 13 },
      infoPt: { type: Number, min: 7, max: 20, default: 12 },
      tableHeaderPt: { type: Number, min: 7, max: 18, default: 11 },
      tableBodyPt: { type: Number, min: 7, max: 18, default: 12 },
      totalPt: { type: Number, min: 10, max: 32, default: 20 },
      statusPt: { type: Number, min: 7, max: 18, default: 12 },
      footerPt: { type: Number, min: 6, max: 16, default: 10 },
    },
    printScale: { type: Number, min: 50, max: 150, default: 100 },
    copies: { type: Number, min: 1, max: 5, default: 1 },
    templateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'InvoiceTemplate',
      default: null,
    },
    isDefault: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    isSystemPreset: { type: Boolean, default: false },
    schemaVersion: { type: Number, default: 1 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

printerProfileSchema.index({ tenantId: 1, branchId: 1, isActive: 1, isDefault: -1 });
printerProfileSchema.index(
  { tenantId: 1, branchId: 1, isDefault: 1 },
  { unique: true, partialFilterExpression: { isDefault: true, isActive: true } }
);
printerProfileSchema.plugin(tenantPlugin, { compoundDateIndex: false });

module.exports = mongoose.model('PrinterProfile', printerProfileSchema);
