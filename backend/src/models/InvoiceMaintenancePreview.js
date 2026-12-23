const mongoose = require('mongoose');

const invoiceMaintenancePreviewSchema = new mongoose.Schema(
  {
    previewId: { type: String, required: true, unique: true, index: true },
    previewHash: { type: String, required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    environment: { type: String, enum: ['ALL', 'LIVE', 'SANDBOX'], default: 'ALL' },
    inspectedCount: { type: Number, default: 0 },
    affectedCount: { type: Number, default: 0 },
    unchangedCount: { type: Number, default: 0 },
    candidates: { type: [mongoose.Schema.Types.Mixed], default: [] },
    consumedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { timestamps: true }
);

module.exports = mongoose.model('InvoiceMaintenancePreview', invoiceMaintenancePreviewSchema);
