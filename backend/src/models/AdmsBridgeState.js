const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const admsBridgeStateSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    bridgeId: {
      type: String,
      required: true,
      trim: true,
      default: 'default',
    },
    lastBridgeHeartbeatAt: {
      type: Date,
      default: null,
    },
    backendUrl: {
      type: String,
      trim: true,
      default: '',
    },
    bridgeHost: {
      type: String,
      trim: true,
      default: '',
    },
    bridgePort: {
      type: Number,
      default: 8081,
    },
    queuePending: {
      type: Number,
      default: 0,
    },
    queueFailed: {
      type: Number,
      default: 0,
    },
    lastUnregisteredSerial: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    lastUnregisteredAt: {
      type: Date,
      default: null,
    },
    lastUnregisteredIp: {
      type: String,
      trim: true,
      default: '',
    },
    lastError: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

admsBridgeStateSchema.index({ tenantId: 1, bridgeId: 1 }, { unique: true });

admsBridgeStateSchema.plugin(tenantPlugin);

const AdmsBridgeState = mongoose.model('AdmsBridgeState', admsBridgeStateSchema);

module.exports = AdmsBridgeState;
