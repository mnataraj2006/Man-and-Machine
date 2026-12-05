const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const pendingBiometricDeviceSchema = new mongoose.Schema(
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
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BridgeRegistration',
      required: true,
      index: true,
    },
    serialNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    localIp: {
      type: String,
      trim: true,
      default: '',
    },
    manufacturer: {
      type: String,
      trim: true,
      default: '',
    },
    model: {
      type: String,
      trim: true,
      default: '',
    },
    firmwareVersion: {
      type: String,
      trim: true,
      default: '',
    },
    macAddress: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    communicationProtocol: {
      type: String,
      enum: ['ADMS', 'TCP'],
      default: 'ADMS',
    },
    lastRequestPath: {
      type: String,
      trim: true,
      default: '',
    },
    observationCount: {
      type: Number,
      default: 1,
      min: 1,
    },
    firstSeenAt: {
      type: Date,
      default: Date.now,
    },
    lastSeenAt: {
      type: Date,
      default: Date.now,
    },
    status: {
      type: String,
      enum: ['PENDING_APPROVAL', 'APPROVED', 'DISMISSED'],
      default: 'PENDING_APPROVAL',
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expireAfterSeconds: 0 },
    },
  },
  { timestamps: true }
);

pendingBiometricDeviceSchema.index({ bridgeId: 1, serialNumber: 1 }, { unique: true });

pendingBiometricDeviceSchema.plugin(tenantPlugin);

const PendingBiometricDevice = mongoose.model('PendingBiometricDevice', pendingBiometricDeviceSchema);

module.exports = PendingBiometricDevice;
