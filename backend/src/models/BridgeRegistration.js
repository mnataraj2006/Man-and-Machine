const tenantPlugin = require('./plugins/tenantPlugin');
const mongoose = require('mongoose');

const bridgeAuditEntrySchema = new mongoose.Schema(
  {
    action: { type: String, required: true, trim: true },
    actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    note: { type: String, trim: true, default: '' },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const bridgeRegistrationSchema = new mongoose.Schema(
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
      required: true,
      index: true,
    },
    bridgeId: {
      type: String,
      required: true,
      trim: true,
    },
    bridgeName: {
      type: String,
      required: [true, 'Bridge name is required'],
      trim: true,
    },
    credentialHash: {
      type: String,
      required: true,
      select: false,
      index: true,
    },
    credentialPrefix: {
      type: String,
      trim: true,
      default: '',
    },
    assignedDeviceIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'BiometricDevice',
      },
    ],
    status: {
      type: String,
      enum: ['ACTIVE', 'REVOKED'],
      default: 'ACTIVE',
      index: true,
    },
    softwareVersion: {
      type: String,
      trim: true,
      default: '2.0.0',
    },
    hostName: {
      type: String,
      trim: true,
      default: '',
    },
    localIp: {
      type: String,
      trim: true,
      default: '',
    },
    bridgePort: {
      type: Number,
      default: 8081,
    },
    backendUrl: {
      type: String,
      trim: true,
      default: '',
    },
    lastHeartbeatAt: {
      type: Date,
      default: null,
    },
    lastSyncAt: {
      type: Date,
      default: null,
    },
    queuePending: {
      type: Number,
      default: 0,
      min: 0,
    },
    queueFailed: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastError: {
      type: String,
      trim: true,
      default: '',
    },
    recentErrors: {
      type: [
        {
          message: { type: String, trim: true },
          timestamp: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    rotatedAt: {
      type: Date,
      default: null,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    auditLogs: {
      type: [bridgeAuditEntrySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

bridgeRegistrationSchema.index({ tenantId: 1, bridgeId: 1 }, { unique: true });
bridgeRegistrationSchema.index({ tenantId: 1, branchId: 1, status: 1 });

bridgeRegistrationSchema.plugin(tenantPlugin, { compoundDateIndex: true });

const BridgeRegistration = mongoose.model('BridgeRegistration', bridgeRegistrationSchema);

module.exports = BridgeRegistration;
