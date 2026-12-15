const mongoose = require('mongoose');

const operationalAlertSchema = new mongoose.Schema(
  {
    alertKey: { type: String, required: true, unique: true, trim: true, index: true },
    code: { type: String, required: true, trim: true, index: true },
    severity: { type: String, enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'], default: 'MEDIUM', index: true },
    service: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true, maxlength: 500 },
    affectedTenantIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tenant' }],
    status: { type: String, enum: ['FIRING', 'ACKNOWLEDGED', 'RESOLVED'], default: 'FIRING', index: true },
    occurrenceCount: { type: Number, default: 1 },
    firstTriggeredAt: { type: Date, default: Date.now },
    lastTriggeredAt: { type: Date, default: Date.now },
    cooldownUntil: { type: Date, default: null },
    acknowledgedAt: { type: Date, default: null },
    acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
    incidentId: { type: mongoose.Schema.Types.ObjectId, ref: 'OperationalIncident', default: null },
  },
  { timestamps: true }
);

operationalAlertSchema.index({ status: 1, lastTriggeredAt: -1 });

module.exports = mongoose.model('OperationalAlert', operationalAlertSchema);
