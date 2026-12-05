const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const branchSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Branch name is required'],
      trim: true,
    },
    code: {
      type: String,
      trim: true,
      default: '',
    },
    branchCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    city: {
      type: String,
      required: [true, 'Branch city is required'],
      trim: true,
    },
    address: {
      type: String,
      trim: true,
      default: '',
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    email: {
      type: String,
      trim: true,
      default: '',
    },
    openingHours: {
      type: String,
      trim: true,
      default: '',
    },
    operatingSchedule: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    weeklyHolidays: {
      type: [String],
      default: [],
    },
    timezone: {
      type: String,
      trim: true,
      default: '',
    },
    operationalSettings: {
      allowWalkIns: { type: Boolean, default: true },
      requireBiometricCheckIn: { type: Boolean, default: false },
      notes: { type: String, trim: true, default: '' },
    },
    facilities: {
      type: [String],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

branchSchema.pre('validate', function syncBranchCode() {
  if (!this.tenantId) {
    this.invalidate('tenantId', 'Branch must belong to a gym tenant.');
  }
  const raw = String(this.branchCode || this.code || '').trim().toUpperCase();
  if (raw) {
    this.branchCode = raw;
    if (!this.code) this.code = raw;
  }
});

branchSchema.index(
  { tenantId: 1, branchCode: 1 },
  { unique: true, partialFilterExpression: { branchCode: { $type: 'string', $gt: '' } } }
);
branchSchema.index({ tenantId: 1, city: 1 });

branchSchema.plugin(tenantPlugin);

const Branch = mongoose.model('Branch', branchSchema);

module.exports = Branch;
