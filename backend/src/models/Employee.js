const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const statusHistorySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: ['CREATED', 'UPDATED', 'SUSPENDED', 'DEACTIVATED', 'REACTIVATED', 'TERMINATED', 'DELETED', 'RESTORED', 'BIOMETRIC_UPDATED'],
      required: true,
    },
    fromStatus: {
      type: String,
      default: '',
    },
    toStatus: {
      type: String,
      default: '',
    },
    actorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reason: {
      type: String,
      trim: true,
      default: '',
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const employeeSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    // Company Employee ID (e.g. EMP001) — separate from MongoDB _id and physical Biometric User ID
    employeeId: {
      type: String,
      required: [true, 'Employee ID is required'],
      trim: true,
      uppercase: true,
      index: true,
    },
    legacyEmployeeId: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },

    // Personal Information
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      minlength: [2, 'Full name must be at least 2 characters'],
      maxlength: [100, 'Full name cannot exceed 100 characters'],
    },
    gender: {
      type: String,
      enum: ['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY', ''],
      default: '',
    },
    dateOfBirth: {
      type: Date,
      default: null,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    address: {
      type: String,
      trim: true,
      default: '',
    },
    profilePhoto: {
      type: String,
      trim: true,
      default: '',
    },

    // Employment Information
    department: {
      type: String,
      required: [true, 'Department is required'],
      trim: true,
      index: true,
    },
    designation: {
      type: String,
      required: [true, 'Designation is required'],
      trim: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      required: [true, 'Branch is required'],
      index: true,
    },
    joiningDate: {
      type: Date,
      required: [true, 'Joining date is required'],
      default: Date.now,
    },
    employmentType: {
      type: String,
      enum: ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY', 'INTERN', 'OTHER'],
      default: 'FULL_TIME',
    },
    employmentStatus: {
      type: String,
      enum: ['ACTIVE', 'SUSPENDED', 'INACTIVE', 'ON_LEAVE', 'RESIGNED', 'TERMINATED'],
      default: 'ACTIVE',
      index: true,
    },
    exitDate: {
      type: Date,
      default: null,
    },
    suspensionDetails: {
      reason: { type: String, trim: true, default: '' },
      effectiveDate: { type: Date, default: null },
      endDate: { type: Date, default: null },
      notes: { type: String, trim: true, default: '' },
      suspendedAt: { type: Date, default: null },
      suspendedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    },
    terminationDetails: {
      terminationDate: { type: Date, default: null },
      reason: { type: String, trim: true, default: '' },
      notes: { type: String, trim: true, default: '' },
      terminatedAt: { type: Date, default: null },
      terminatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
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
    previousEmploymentStatus: {
      type: String,
      default: '',
    },
    biometricAccessStatus: {
      type: String,
      enum: [
        'NOT_CONFIGURED',
        'AUTHORIZED',
        'PENDING_RESTRICTION',
        'RESTRICTED',
        'PENDING_REVOCATION',
        'REVOKED',
        'PENDING_RESTORATION',
        'UNSUPPORTED_DEVICE',
        'SYNC_FAILED',
      ],
      default: 'NOT_CONFIGURED',
    },
    biometricAccessNote: {
      type: String,
      trim: true,
      default: '',
    },
    biometricAccessUpdatedAt: {
      type: Date,
      default: null,
    },

    // Biometric Information (stored as string to preserve leading zeros)
    biometricUserId: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    assignedDeviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BiometricDevice',
      default: null,
      index: true,
    },
    assignedDeviceIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'BiometricDevice',
      },
    ],
    biometricConfigMode: {
      type: String,
      enum: ['CONFIGURE_LATER', 'CREATE_NEW', 'LINK_EXISTING'],
      default: 'CONFIGURE_LATER',
    },
    biometricConsentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BiometricConsent',
      default: null,
    },
    biometricConsentGranted: {
      type: Boolean,
      default: false,
    },
    biometricEnrollmentStatus: {
      type: String,
      enum: ['NOT_LINKED', 'LINKED', 'PENDING_VERIFICATION', 'VERIFIED', 'ERROR'],
      default: 'NOT_LINKED',
      index: true,
    },
    biometricError: {
      type: String,
      trim: true,
      default: '',
    },
    biometricLinkedAt: {
      type: Date,
      default: null,
    },
    biometricVerifiedAt: {
      type: Date,
      default: null,
    },
    migrationMetadata: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },

    // Safe Deactivation / Reactivation Audit Fields
    deactivatedAt: {
      type: Date,
      default: null,
    },
    deactivatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    deactivationReason: {
      type: String,
      trim: true,
      default: '',
    },
    reactivatedAt: {
      type: Date,
      default: null,
    },
    reactivatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Compound indexes for filtering and device-scoped active biometric uniqueness
employeeSchema.index({ tenantId: 1, employeeId: 1 }, { unique: true });
employeeSchema.index({ tenantId: 1, branchId: 1, employmentStatus: 1, department: 1 });
employeeSchema.index({ branchId: 1, employmentStatus: 1, department: 1 });
employeeSchema.index({ tenantId: 1, isDeleted: 1, createdAt: -1 });
employeeSchema.index({ tenantId: 1, isDeleted: 1, deletedAt: -1 });
employeeSchema.index({ tenantId: 1, isDeleted: 1, fullName: 1 });
employeeSchema.index({ tenantId: 1, isDeleted: 1, joiningDate: -1 });
employeeSchema.index({ tenantId: 1, isDeleted: 1, department: 1 });
employeeSchema.index(
  { assignedDeviceId: 1, biometricUserId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      employmentStatus: 'ACTIVE',
      biometricUserId: { $gt: '' },
      assignedDeviceId: { $type: 'objectId' },
    },
  }
);

employeeSchema.plugin(tenantPlugin);

const Employee = mongoose.model('Employee', employeeSchema);

module.exports = Employee;
