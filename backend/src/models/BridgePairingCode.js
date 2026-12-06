const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const bridgePairingCodeSchema = new mongoose.Schema(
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
    codeHash: {
      type: String,
      required: true,
      unique: true,
      select: false,
      index: true,
    },
    codeHint: {
      type: String,
      trim: true,
      default: '',
    },
    pairingCode: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['PENDING', 'CONSUMED', 'CANCELLED', 'EXPIRED', 'LOCKED'],
      default: 'PENDING',
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxAttempts: {
      type: Number,
      default: 5,
      min: 1,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    consumedByBridgeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BridgeRegistration',
      default: null,
    },
    replaceBridgeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BridgeRegistration',
      default: null,
    },
    assignedDeviceIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'BiometricDevice',
      },
    ],
    label: {
      type: String,
      trim: true,
      default: '',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

bridgePairingCodeSchema.index({ tenantId: 1, status: 1, expiresAt: -1 });
bridgePairingCodeSchema.plugin(tenantPlugin);

const BridgePairingCode = mongoose.model('BridgePairingCode', bridgePairingCodeSchema);

module.exports = BridgePairingCode;
