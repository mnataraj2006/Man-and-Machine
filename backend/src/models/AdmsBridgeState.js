const mongoose = require('mongoose');

const admsBridgeStateSchema = new mongoose.Schema(
  {
    bridgeId: {
      type: String,
      required: true,
      unique: true,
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

const AdmsBridgeState = mongoose.model('AdmsBridgeState', admsBridgeStateSchema);

module.exports = AdmsBridgeState;
