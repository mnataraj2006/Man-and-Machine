const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const migrationTemplatePresetSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    category: {
      type: String,
      enum: ['MEMBERS', 'MEMBERSHIPS', 'PAYMENTS', 'INVOICES', 'REFUNDS', 'FINANCIAL_COMBINED', 'ATTENDANCE', 'TRAINERS', 'EMPLOYEES', 'BIOMETRIC_MAPPINGS'],
      required: true,
    },
    mappings: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

migrationTemplatePresetSchema.index({ tenantId: 1, category: 1, name: 1 }, { unique: true });
migrationTemplatePresetSchema.plugin(tenantPlugin);

const MigrationTemplatePreset = mongoose.model('MigrationTemplatePreset', migrationTemplatePresetSchema);

module.exports = MigrationTemplatePreset;
