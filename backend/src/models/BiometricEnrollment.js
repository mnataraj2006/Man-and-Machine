const tenantPlugin = require('./plugins/tenantPlugin');
const mongoose = require('mongoose');

const enrollmentHistorySchema = new mongoose.Schema(
  {
    action: { type: String, required: true, trim: true },
    fromStatus: { type: String, default: null },
    toStatus: { type: String, default: null },
    actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    note: { type: String, trim: true, default: '' },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const ENROLLMENT_ORIGINS = Object.freeze(['NEW_ENROLLMENT', 'MIGRATED_EXISTING', 'MIGRATED_NEW']);

const biometricEnrollmentSchema = new mongoose.Schema(
  {
    subjectType: {
      type: String,
      enum: ['CLIENT', 'EMPLOYEE', 'TRAINER'],
      default: 'CLIENT',
      index: true,
    },
    clientProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClientProfile',
      default: null,
      index: true,
    },
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      default: null,
      index: true,
    },
    trainerProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TrainerProfile',
      default: null,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
      index: true,
    },
    assignedDeviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BiometricDevice',
      default: null,
      index: true,
    },
    biometricUserId: {
      type: String,
      trim: true,
      default: '',
    },
    mappingType: {
      type: String,
      enum: ['UNIFIED', 'LEGACY_MISMATCH', 'HARDWARE_EXCEPTION', 'MANUAL_OVERRIDE'],
      default: 'UNIFIED',
    },
    isHardwareException: {
      type: Boolean,
      default: false,
    },
    hardwareExceptionReason: {
      type: String,
      trim: true,
      default: '',
    },
    enrollmentOrigin: {
      type: String,
      enum: ENROLLMENT_ORIGINS,
      default: 'NEW_ENROLLMENT',
    },
    existingEnrollmentVerificationStatus: {
      type: String,
      enum: [
        'NOT_APPLICABLE',
        'DETECTED_UNVERIFIED',
        'AWAITING_VERIFICATION_SCAN',
        'VERIFIED',
        'REENROLLMENT_REQUIRED',
        'FAILED',
        'UNKNOWN',
      ],
      default: 'NOT_APPLICABLE',
    },
    enrollmentMethod: {
      type: String,
      enum: ['MANUAL_PHYSICAL', 'REMOTE_ADMIN', 'CLIENT_MOBILE'],
      default: 'MANUAL_PHYSICAL',
    },
    status: {
      type: String,
      enum: [
        'NOT_STARTED',
        'INVITED',
        'CAPTURE_IN_PROGRESS',
        'CAPTURE_SUBMITTED',
        'PENDING_REVIEW',
        'APPROVED',
        'DEVICE_USER_SYNCING',
        'DEVICE_USER_READY',
        'FACE_ENROLLMENT_PENDING',
        'FACE_ENROLLED',
        'REMOTE_ENROLLMENT_PENDING',
        'AWAITING_PHYSICAL_ENROLLMENT',
        'EXISTING_IDENTITY_MATCHED',
        'EXISTING_ENROLLMENT_AWAITING_VERIFICATION',
        'EXISTING_ENROLLMENT_VERIFIED',
        'VERIFICATION_FAILED',
        'DEVICE_ENROLLMENT_IN_PROGRESS',
        'ENROLLED',
        'FAILED',
        'CANCELLED',
        'REJECTED',
        'REVOKED',
      ],
      default: 'NOT_STARTED',
      index: true,
    },
    mobileCaptureStatus: {
      type: String,
      enum: ['NOT_STARTED', 'CAPTURED', 'FAILED', 'RESUBMIT_REQUIRED'],
      default: 'NOT_STARTED',
    },
    identityVerificationStatus: {
      type: String,
      enum: ['NOT_VERIFIED', 'PENDING_REVIEW', 'VERIFIED', 'REJECTED'],
      default: 'NOT_VERIFIED',
    },
    adminApprovalStatus: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
    },
    deviceEnrollmentStatus: {
      type: String,
      enum: ['NOT_STARTED', 'AWAITING_PHYSICAL', 'ADMIN_CONFIRMED', 'DEVICE_VERIFIED', 'FAILED'],
      default: 'NOT_STARTED',
    },
    faceEnrollmentStatus: {
      type: String,
      enum: ['NOT_ENROLLED', 'PENDING', 'ENROLLED', 'FAILED'],
      default: 'NOT_ENROLLED',
    },
    fingerprintEnrollmentStatus: {
      type: String,
      enum: ['NOT_ENROLLED', 'PENDING', 'ENROLLED', 'FAILED'],
      default: 'NOT_ENROLLED',
    },
    consentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BiometricConsent',
      default: null,
    },
    consentStatus: {
      type: String,
      enum: ['PENDING', 'GRANTED', 'WITHDRAWN'],
      default: 'PENDING',
    },
    captureQuality: {
      brightnessScore: { type: Number, default: 0 },
      sharpnessScore: { type: Number, default: 0 },
      livenessPassed: { type: Boolean, default: false },
      frameCount: { type: Number, default: 0 },
      capturedAt: { type: Date, default: null },
    },
    enrollmentRequestedAt: { type: Date, default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    enrolledAt: { type: Date, default: null },
    enrolledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    lastVerifiedAt: { type: Date, default: null },
    failureReason: { type: String, trim: true, default: '' },
    deviceUserSyncJobId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BiometricDeviceSyncJob',
      default: null,
    },
    deviceUserSyncStatus: {
      type: String,
      enum: ['NOT_STARTED', 'PENDING', 'SENT', 'ACKNOWLEDGED', 'VERIFIED', 'FAILED'],
      default: 'NOT_STARTED',
    },
    deviceUserSyncError: {
      type: String,
      trim: true,
      default: '',
    },
    accessState: {
      type: String,
      enum: ['ALLOWED', 'DENIED', 'PENDING'],
      default: 'PENDING',
      index: true,
    },
    accessDenialReason: {
      type: String,
      trim: true,
      default: '',
    },
    accessUpdatedAt: {
      type: Date,
      default: null,
    },
    desiredAccessState: {
      type: String,
      enum: ['ALLOWED', 'DENIED', 'PENDING'],
      default: 'PENDING',
      index: true,
    },
    desiredAccessGroup: {
      type: Number,
      enum: [0, 1, 2],
      default: 1,
    },
    desiredTimezone: {
      type: String,
      enum: ['0000000000000000', '0000000100000000'],
      default: '0000000100000000',
    },
    appliedAccessGroup: {
      type: Number,
      default: null,
    },
    appliedTimezone: {
      type: String,
      trim: true,
      default: '',
    },
    accessSyncStatus: {
      type: String,
      enum: ['NOT_SYNCED', 'QUEUED', 'DISPATCHED', 'ACKNOWLEDGED', 'CONFIRMED', 'OUT_OF_SYNC', 'FAILED', 'UNVERIFIED'],
      default: 'NOT_SYNCED',
      index: true,
    },
    lastAccessCommandId: {
      type: String,
      trim: true,
      default: '',
    },
    lastAccessCommandAt: {
      type: Date,
      default: null,
    },
    lastAccessAcknowledgedAt: {
      type: Date,
      default: null,
    },
    lastDeviceConfigReportedAt: {
      type: Date,
      default: null,
    },
    accessSyncError: {
      type: String,
      trim: true,
      default: '',
    },
    accessSyncRetryCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    accessStateReason: {
      type: String,
      trim: true,
      default: '',
    },
    accessStateUpdatedAt: {
      type: Date,
      default: null,
    },
    permissionVersion: {
      type: Number,
      default: 0,
      min: 0,
    },
    hardwarePermissionVerified: {
      type: Boolean,
      default: false,
    },
    deviceAccessStates: {
      type: [
        new mongoose.Schema(
          {
            deviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'BiometricDevice', required: true },
            biometricUserId: { type: String, trim: true, default: '' },
            desiredAccessState: { type: String, enum: ['ALLOWED', 'DENIED', 'PENDING'], default: 'PENDING' },
            desiredAccessGroup: { type: Number, enum: [0, 1, 2], default: 1 },
            desiredTimezone: { type: String, enum: ['0000000000000000', '0000000100000000'], default: '0000000100000000' },
            appliedAccessGroup: { type: Number, default: null },
            appliedTimezone: { type: String, trim: true, default: '' },
            accessSyncStatus: {
              type: String,
              enum: ['NOT_SYNCED', 'QUEUED', 'DISPATCHED', 'ACKNOWLEDGED', 'CONFIRMED', 'OUT_OF_SYNC', 'FAILED', 'UNVERIFIED'],
              default: 'NOT_SYNCED',
            },
            lastAccessCommandId: { type: String, trim: true, default: '' },
            lastAccessCommandAt: { type: Date, default: null },
            lastAccessAcknowledgedAt: { type: Date, default: null },
            lastDeviceConfigReportedAt: { type: Date, default: null },
            accessSyncError: { type: String, trim: true, default: '' },
            accessSyncRetryCount: { type: Number, default: 0, min: 0 },
            permissionVersion: { type: Number, default: 0, min: 0 },
            hardwarePermissionVerified: { type: Boolean, default: false },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    history: {
      type: [enrollmentHistorySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

biometricEnrollmentSchema.index(
  { clientProfileId: 1, branchId: 1 },
  { unique: true, partialFilterExpression: { clientProfileId: { $type: 'objectId' } } }
);
biometricEnrollmentSchema.index(
  { employeeId: 1, branchId: 1 },
  { unique: true, partialFilterExpression: { employeeId: { $type: 'objectId' } } }
);
biometricEnrollmentSchema.index(
  { trainerProfileId: 1, branchId: 1 },
  { unique: true, partialFilterExpression: { trainerProfileId: { $type: 'objectId' } } }
);
biometricEnrollmentSchema.index({ status: 1, branchId: 1, createdAt: -1 });
biometricEnrollmentSchema.index({ assignedDeviceId: 1, status: 1, accessSyncStatus: 1 });
biometricEnrollmentSchema.index({ status: 1, desiredAccessState: 1, accessSyncStatus: 1 });

biometricEnrollmentSchema.plugin(tenantPlugin, { compoundDateIndex: true });

const BiometricEnrollment = mongoose.model('BiometricEnrollment', biometricEnrollmentSchema);
BiometricEnrollment.ENROLLMENT_ORIGINS = ENROLLMENT_ORIGINS;

module.exports = BiometricEnrollment;
