const tenantPlugin = require('./plugins/tenantPlugin');
const mongoose = require('mongoose');

const biometricDeviceCommandSchema = new mongoose.Schema(
  {
    deviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BiometricDevice',
      required: true,
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
      index: true,
    },
    commandId: {
      type: String,
      required: true,
      trim: true,
    },
    commandType: {
      type: String,
      enum: ['INFO', 'CHECK', 'DATA_QUERY_USERINFO', 'DATA_UPDATE_USERINFO', 'DATA_DELETE_USERINFO'],
      required: true,
    },
    commandPayload: {
      type: String,
      required: true,
      trim: true,
    },
    syncJobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BiometricDeviceSyncJob',
      default: null,
      index: true,
    },
    subjectType: {
      type: String,
      enum: ['', 'CLIENT', 'EMPLOYEE', 'TRAINER'],
      default: '',
    },
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      default: null,
      index: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    targetPin: {
      type: String,
      trim: true,
      default: '',
    },
    accessControlAction: {
      type: String,
      enum: ['', 'REVOKE_ACCESS', 'RESTORE_ACCESS', 'USER_SYNC', 'DELETE_USER'],
      default: '',
    },
    desiredAccessGroup: {
      type: Number,
      default: null,
    },
    desiredTimezone: {
      type: String,
      trim: true,
      default: '',
    },
    permissionVersion: {
      type: Number,
      default: null,
    },
    supersededByCommandId: {
      type: String,
      trim: true,
      default: '',
    },
    isTestCommand: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: ['PENDING', 'SENT', 'ACKNOWLEDGED', 'COMPLETED', 'FAILED', 'EXPIRED', 'CANCELLED', 'SUPERSEDED'],
      default: 'PENDING',
      index: true,
    },
    sentAt: { type: Date, default: null },
    acknowledgedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
    retryCount: { type: Number, default: 0, min: 0 },
    maxRetries: { type: Number, default: 3, min: 0 },
    response: { type: String, trim: true, default: '' },
    error: { type: String, trim: true, default: '' },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

biometricDeviceCommandSchema.index({ deviceId: 1, commandId: 1 }, { unique: true });
biometricDeviceCommandSchema.index({ deviceId: 1, status: 1, createdAt: 1 });
biometricDeviceCommandSchema.index({ branchId: 1, createdAt: -1 });
biometricDeviceCommandSchema.index(
  { deviceId: 1, targetPin: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: 'PENDING',
      commandType: 'DATA_UPDATE_USERINFO',
    },
  }
);

biometricDeviceCommandSchema.plugin(tenantPlugin, { compoundDateIndex: true });

const BiometricDeviceCommand = mongoose.model('BiometricDeviceCommand', biometricDeviceCommandSchema);

module.exports = BiometricDeviceCommand;
