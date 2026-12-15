const mongoose = require('mongoose');

const incidentTimelineSchema = new mongoose.Schema(
  {
    action: { type: String, required: true, trim: true },
    actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: { type: String, trim: true, default: 'System' },
    note: { type: String, trim: true, default: '' },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const operationalIncidentSchema = new mongoose.Schema(
  {
    incidentNumber: { type: String, required: true, unique: true, trim: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    severity: { type: String, enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'], default: 'MEDIUM', index: true },
    affectedService: { type: String, required: true, trim: true, index: true },
    affectedTenantIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Tenant' }],
    detectionSource: { type: String, enum: ['AUTO_HEALTH_EVALUATOR', 'MANUAL'], default: 'MANUAL' },
    detectedAt: { type: Date, default: Date.now, index: true },
    status: {
      type: String,
      enum: ['DETECTED', 'ACKNOWLEDGED', 'INVESTIGATING', 'MITIGATING', 'MONITORING', 'RESOLVED'],
      default: 'DETECTED',
      index: true,
    },
    assignedToUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    operationalImpact: { type: String, trim: true, default: '', maxlength: 1000 },
    investigationNotes: { type: String, trim: true, default: '', maxlength: 4000 },
    recoveryActions: { type: [String], default: [] },
    relatedAlertCodes: { type: [String], default: [] },
    timeline: { type: [incidentTimelineSchema], default: [] },
    resolutionSummary: { type: String, trim: true, default: '', maxlength: 2000 },
    resolvedAt: { type: Date, default: null },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

operationalIncidentSchema.index({ status: 1, severity: 1, detectedAt: -1 });

module.exports = mongoose.model('OperationalIncident', operationalIncidentSchema);
