const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const bulkEmployeeResultSchema = new mongoose.Schema(
  {
    employeeObjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Employee', required: true },
    employeeId: { type: String, default: '' },
    fullName: { type: String, default: '' },
    success: { type: Boolean, required: true },
    message: { type: String, default: '' },
  },
  { _id: false }
);

const bulkEmployeeJobSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    action: {
      type: String,
      enum: ['SUSPEND', 'REACTIVATE', 'DELETE', 'RESTORE', 'PERMANENT_DELETE'],
      required: true,
    },
    status: {
      type: String,
      enum: ['QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED'],
      default: 'QUEUED',
      index: true,
    },
    employeeObjectIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Employee',
      },
    ],
    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    totalCount: { type: Number, default: 0 },
    processedCount: { type: Number, default: 0 },
    successCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    results: {
      type: [bulkEmployeeResultSchema],
      default: [],
    },
    error: { type: String, default: '' },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  }
);

bulkEmployeeJobSchema.index({ tenantId: 1, status: 1, createdAt: -1 });
bulkEmployeeJobSchema.plugin(tenantPlugin, { compoundDateIndex: true });

module.exports = mongoose.model('BulkEmployeeJob', bulkEmployeeJobSchema);
