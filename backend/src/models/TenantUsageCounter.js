const mongoose = require('mongoose');

const tenantUsageCounterSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      unique: true,
      index: true,
    },
    activeMembers: { type: Number, default: 0, min: 0 },
    branches: { type: Number, default: 0, min: 0 },
    employees: { type: Number, default: 0, min: 0 },
    biometricDevices: { type: Number, default: 0, min: 0 },
    storageMb: { type: Number, default: 0, min: 0 },
    lastReconciledAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

const TenantUsageCounter = mongoose.model('TenantUsageCounter', tenantUsageCounterSchema);

module.exports = TenantUsageCounter;
