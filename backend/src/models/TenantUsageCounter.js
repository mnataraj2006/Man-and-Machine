const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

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
    trainers: { type: Number, default: 0, min: 0 },
    employees: { type: Number, default: 0, min: 0 },
    admins: { type: Number, default: 0, min: 0 },
    biometricDevices: { type: Number, default: 0, min: 0 },
    integrations: { type: Number, default: 0, min: 0 },
    storageMb: { type: Number, default: 0, min: 0 },
    storageBytes: { type: Number, default: 0, min: 0 },
    usageMonth: { type: String, default: '' }, // YYYY-MM
    smsSentThisMonth: { type: Number, default: 0, min: 0 },
    whatsappSentThisMonth: { type: Number, default: 0, min: 0 },
    emailsSentThisMonth: { type: Number, default: 0, min: 0 },
    reservationVersion: { type: Number, default: 0 },
    lastReservedAt: { type: Date, default: null },
    lastReconciledAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

tenantUsageCounterSchema.plugin(tenantPlugin);

const TenantUsageCounter = mongoose.model('TenantUsageCounter', tenantUsageCounterSchema);

module.exports = TenantUsageCounter;
