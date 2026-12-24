const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const clientProfileSchema = new mongoose.Schema(
  {
    clientId: {
      type: String,
      trim: true,
      uppercase: true,
      immutable: true,
    },
    legacyMemberId: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    sourcePlatform: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    memberIdSource: {
      type: String,
      enum: ['UNIFIED_SEQUENCE', 'LEGACY_RETAINED', 'RECONCILED_FROM_PIN', 'IMPORTED'],
      default: 'UNIFIED_SEQUENCE',
    },
    idReconciliationStatus: {
      type: String,
      enum: ['UNIFIED', 'LEGACY_MISMATCH', 'HARDWARE_EXCEPTION', 'CONFLICT_FLAGGED', 'RECONCILED'],
      default: 'UNIFIED',
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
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
      required: true,
      index: true,
    },
    fitnessGoal: {
      type: String,
      enum: [
        'Muscle Building',
        'Weight Loss',
        'Strength Training',
        'General Fitness',
        'Stamina & Conditioning',
        'Other',
        'MUSCLE_BUILDING',
        'WEIGHT_LOSS',
        'STRENGTH_TRAINING',
        'GENERAL_FITNESS',
        'STAMINA_CONDITIONING',
        'OTHER',
      ],
      default: 'General Fitness',
    },
    experienceLevel: {
      type: String,
      enum: [
        'Beginner',
        'Intermediate',
        'Advanced',
        'BEGINNER',
        'INTERMEDIATE',
        'ADVANCED',
      ],
      default: 'Beginner',
    },
    joiningDate: {
      type: Date,
      default: Date.now,
    },
    trainerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    trainingPreference: {
      type: String,
      enum: ['SELF_TRAINED', 'PERSONAL_TRAINER'],
      default: 'SELF_TRAINED',
    },
    membershipId: {
      type: String,
      trim: true,
      default: '',
    },
    name: { type: String, trim: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    alternatePhone: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, lowercase: true, default: '' },
    gender: { type: String, trim: true, default: '' },
    age: { type: Number, min: 1, max: 120, default: null },
    dateOfBirth: { type: Date, default: null },
    address: { type: String, trim: true, default: '' },
    emergencyContactName: { type: String, trim: true, default: '' },
    emergencyContact: { type: String, trim: true, default: '' },
    memberGroup: { type: String, trim: true, default: '' },
    notes: { type: String, trim: true, default: '' },
    biometricMappingStatus: {
      type: String,
      enum: ['UNMAPPED', 'PENDING_BIOMETRIC_MAPPING', 'MAPPED', 'VERIFIED'],
      default: 'UNMAPPED',
    },
    migrationMetadata: { type: mongoose.Schema.Types.Mixed, default: null },
    registrationSource: { type: String, enum: ['SELF_REGISTERED', 'ADMIN_REGISTERED'], default: 'SELF_REGISTERED' },
    status: { type: String, enum: ['ACTIVE', 'SUSPENDED', 'INACTIVE'], default: 'ACTIVE', index: true },
    accountAccessStatus: { type: String, enum: ['ACTIVE', 'NOT_CREATED', 'INVITATION_PENDING'], default: 'ACTIVE', index: true },
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date, default: null, index: true },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    deletionReason: { type: String, trim: true, default: '' },
    preDeletionStatus: { type: String, enum: ['ACTIVE', 'SUSPENDED', 'INACTIVE', ''], default: '' },
    biometricRemovalStatus: {
      type: String,
      enum: ['NONE', 'PENDING', 'PARTIAL', 'ACKNOWLEDGED', 'VERIFIED', 'FAILED', 'UNSUPPORTED_HARDWARE'],
      default: 'NONE',
    },
    biometricRemovalUpdatedAt: { type: Date, default: null },
    biometricRemovalSummary: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  {
    timestamps: true,
  }
);

clientProfileSchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { userId: { $type: 'objectId' } } }
);
clientProfileSchema.index(
  { tenantId: 1, clientId: 1 },
  { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } }
);
clientProfileSchema.index(
  { tenantId: 1, legacyMemberId: 1 },
  { partialFilterExpression: { legacyMemberId: { $type: 'string', $gt: '' } } }
);
clientProfileSchema.index({ tenantId: 1, branchId: 1, createdAt: -1 });
clientProfileSchema.index({ tenantId: 1, userId: 1, createdAt: -1 });
clientProfileSchema.index({ branchId: 1, trainerId: 1, createdAt: -1 });
clientProfileSchema.index({ trainerId: 1 });
clientProfileSchema.index({ tenantId: 1, isDeleted: 1, deletedAt: -1 });
clientProfileSchema.index({ tenantId: 1, isDeleted: 1, createdAt: -1 });
clientProfileSchema.index({ tenantId: 1, isDeleted: 1, name: 1 });

// Automatically assign permanent sequential numeric Member ID on creation
clientProfileSchema.pre('save', async function () {
  const session = typeof this.$session === 'function' ? this.$session() : null;
  const { allocateNextMemberId, commitIdentityReservation, isValidNumericMemberId } = require('../services/memberIdService');
  if (this.isNew && !this.clientId) {
    const allocated = await allocateNextMemberId({ session, tenantId: this.tenantId || null });
    this.clientId = allocated;
    this.$locals = this.$locals || {};
    this.$locals._allocatedClientId = allocated;
  }
  if (this.isNew && this.clientId && isValidNumericMemberId(this.clientId)) {
    await commitIdentityReservation({
      tenantId: this.tenantId || null,
      numericId: this.clientId,
      targetId: this._id,
      session,
    }).catch(() => {});
  }
});

// If saving a newly created ClientProfile fails after an ID was allocated, permanently retire
// that reservation so failed registrations never cause previously allocated IDs to be reused.
clientProfileSchema.post('save', async function (error, doc, next) {
  try {
    const allocatedId = this?.$locals?._allocatedClientId || doc?.$locals?._allocatedClientId;
    if (error && allocatedId) {
      const { releaseIdentityReservation } = require('../services/memberIdService');
      const session = typeof this?.$session === 'function' ? this.$session() : null;
      await releaseIdentityReservation({
        tenantId: this?.tenantId || doc?.tenantId || null,
        numericId: allocatedId,
        targetId: this?._id || doc?._id || null,
        session,
      }).catch(() => {});
    }
  } catch {
    // Non-fatal: never mask the original save error
  }
  next(error);
});

// Prevent clientId modification via findOneAndUpdate / updateOne unless authorized reconciliation
clientProfileSchema.pre(['findOneAndUpdate', 'updateOne'], function () {
  const opts = typeof this.getOptions === 'function' ? this.getOptions() : {};
  if (opts?.allowIdReconciliation === true) return;
  const update = this.getUpdate();
  if (!update) return;
  if (update.clientId !== undefined) delete update.clientId;
  if (update.$set && update.$set.clientId !== undefined) delete update.$set.clientId;
});

clientProfileSchema.plugin(tenantPlugin);

const ClientProfile = mongoose.model('ClientProfile', clientProfileSchema);

module.exports = ClientProfile;
