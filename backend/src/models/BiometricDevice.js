const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const biometricDeviceSchema = new mongoose.Schema(
  {
    deviceId: {
      type: Number,
      required: [true, 'Device ID is required'],
      min: 1,
    },
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      required: [true, 'Branch is required'],
      index: true,
    },
    deviceName: {
      type: String,
      required: [true, 'Device name is required'],
      trim: true,
    },
    devicePurpose: {
      type: String,
      enum: ['CHECK_IN', 'CHECK_OUT'],
      default: 'CHECK_IN',
      index: true,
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
    bridgeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BridgeRegistration',
      default: null,
      index: true,
    },
    registrationSource: {
      type: String,
      enum: ['ASSISTED_WIZARD', 'MANUAL_FALLBACK', 'BRIDGE_CONNECT', 'LEGACY'],
      default: 'MANUAL_FALLBACK',
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    serialNumber: {
      type: String,
      required: [true, 'Serial number is required'],
      trim: true,
      uppercase: true,
    },
    macAddress: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    localIp: {
      type: String,
      trim: true,
      default: '',
    },
    lastKnownNetworkAddress: {
      type: String,
      trim: true,
      default: '',
    },
    tcpPort: {
      type: Number,
      default: 4370,
    },
    communicationProtocol: {
      type: String,
      enum: ['ADMS', 'TCP'],
      default: 'ADMS',
    },
    connectionType: {
      type: String,
      enum: ['BRIDGE_ADMS', 'DIRECT_ADMS', 'TCP_LOCAL'],
      default: 'BRIDGE_ADMS',
    },
    deviceTimezone: {
      type: String,
      trim: true,
      default: 'Asia/Kolkata',
    },
    admsServerAddress: {
      type: String,
      trim: true,
      default: '',
    },
    admsServerPort: {
      type: Number,
      default: 8081,
    },
    status: {
      type: String,
      enum: ['ONLINE', 'OFFLINE', 'CONNECTING', 'SYNCING', 'ERROR', 'DISABLED', 'REPLACED', 'DELETED'],
      default: 'OFFLINE',
      index: true,
    },
    lastSeenAt: {
      type: Date,
      default: null,
    },
    lastDeviceHeartbeatAt: {
      type: Date,
      default: null,
    },
    lastAdmsRequest: {
      type: String,
      trim: true,
      default: '',
    },
    lastAdmsRequestAt: {
      type: Date,
      default: null,
    },
    lastAdmsError: {
      type: String,
      trim: true,
      default: '',
    },
    lastSyncAt: {
      type: Date,
      default: null,
    },
    lastEventAt: {
      type: Date,
      default: null,
    },
    firmwareVersion: {
      type: String,
      trim: true,
      default: '',
    },
    userCapacity: { type: Number, default: 1000 },
    fingerprintCapacity: { type: Number, default: 5000 },
    faceCapacity: { type: Number, default: 1500 },
    userCount: { type: Number, default: 0 },
    fingerprintCount: { type: Number, default: 0 },
    faceCount: { type: Number, default: 0 },
    heartbeatTimeoutSeconds: {
      type: Number,
      default: 180,
    },
    errorMessage: {
      type: String,
      trim: true,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    commandQueuePaused: {
      type: Boolean,
      default: false,
      index: true,
    },
    commandQueuePausedAt: {
      type: Date,
      default: null,
    },
    commandQueuePausedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    supportsRemoteEnrollment: {
      type: Boolean,
      default: false,
    },
    accessControlSyncManuallyConfigured: {
      type: Boolean,
      default: false,
    },
    accessControlSyncEnabled: {
      type: Boolean,
      default: false,
    },
    hardwareRelayVerified: {
      type: Boolean,
      default: false,
    },
    hardwareRelayVerifiedAt: {
      type: Date,
      default: null,
    },
    hardwareRelayVerifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    hardwareRelayVerificationNotes: {
      type: String,
      trim: true,
      default: '',
    },
    hardwareRelayTestPin: {
      type: String,
      trim: true,
      default: '',
    },
    replacedByDeviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BiometricDevice',
      default: null,
    },
    replacesDeviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BiometricDevice',
      default: null,
    },
    replacedAt: {
      type: Date,
      default: null,
    },
    replacedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    replacementReason: {
      type: String,
      trim: true,
      default: '',
    },
    // Non-sensitive user IDs discovered via ADMS OPERLOG (for non-destructive migration)
    discoveredUsers: {
      type: [
        {
          biometricUserId: { type: String, trim: true, required: true },
          name: { type: String, trim: true, default: '' },
          privilege: { type: String, trim: true, default: '0' },
          accessGroup: { type: Number, default: null },
          timezone: { type: String, trim: true, default: '' },
          faceEnrolled: { type: Boolean, default: null },
          fingerprintEnrolled: { type: Boolean, default: null },
          firstSeenAt: { type: Date, default: Date.now },
          seenAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    lastInventoryFetchedAt: {
      type: Date,
      default: null,
    },
    // Server-side ADMS key (never exposed to frontend)
    admsSecretKey: {
      type: String,
      select: false,
      default: '',
    },
    capabilities: {
      supportsAdms: { type: Boolean, default: true },
      supportsFace: { type: Boolean, default: true },
      supportsFingerprint: { type: Boolean, default: true },
      supportsCard: { type: Boolean, default: true },
      supportsAccessControl: { type: Boolean, default: false },
      supportsRelayControl: { type: Boolean, default: false },
      supportsRemoteUserSync: { type: Boolean, default: true },
      supportsRemoteEnrollment: { type: Boolean, default: false },
      pinConstraints: {
        pinFormat: { type: String, enum: ['NUMERIC_ONLY', 'ALPHANUMERIC'], default: 'NUMERIC_ONLY' },
        minPinLength: { type: Number, default: 1, min: 1 },
        maxPinLength: { type: Number, default: 9, min: 1 },
        maxPinValue: { type: Number, default: 999999999, min: 1 },
        allowLeadingZeros: { type: Boolean, default: false },
        allowAlphanumeric: { type: Boolean, default: false },
      },
    },
    onboarding: {
      currentStep: { type: Number, default: 8, min: 1, max: 8 },
      isDraft: { type: Boolean, default: false },
      communicationVerifiedAt: { type: Date, default: null },
      usersSyncedAt: { type: Date, default: null },
      functionalityTestedAt: { type: Date, default: null },
      activatedAt: { type: Date, default: null },
    },
    lastCommandSuccessAt: {
      type: Date,
      default: null,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    deletionReason: {
      type: String,
      trim: true,
      default: '',
    },
    lastSyncSuccessAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

biometricDeviceSchema.index({ serialNumber: 1 }, { unique: true, partialFilterExpression: { isDeleted: false } });
biometricDeviceSchema.index({ tenantId: 1, serialNumber: 1 }, { unique: true, partialFilterExpression: { isDeleted: false } });
biometricDeviceSchema.index({ branchId: 1, deviceId: 1 }, { unique: true, partialFilterExpression: { isDeleted: false } });
biometricDeviceSchema.index({ branchId: 1, devicePurpose: 1 });

biometricDeviceSchema.plugin(tenantPlugin);

const BiometricDevice = mongoose.model('BiometricDevice', biometricDeviceSchema);

module.exports = BiometricDevice;
