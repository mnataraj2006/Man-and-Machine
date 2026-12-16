const mongoose = require('mongoose');
const passwordService = require('../services/passwordService');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Please provide your full name'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [80, 'Name cannot exceed 80 characters'],
    },
    email: {
      type: String,
      required: [true, 'Please provide an email address'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
        'Please provide a valid email address',
      ],
      index: true,
    },
    phone: {
      type: String,
      required: [
        function () {
          return this.status !== 'PENDING_ACTIVATION';
        },
        'Please provide your mobile number',
      ],
      trim: true,
      default: '',
    },
    password: {
      type: String,
      required: [
        function () {
          return this.status !== 'PENDING_ACTIVATION';
        },
        'Please provide a password',
      ],
      minlength: [8, 'Password must be at least 8 characters'],
      default: undefined,
      select: false,
    },
    role: {
      type: String,
      enum: [
        'PLATFORM_OWNER',
        'PLATFORM_ADMIN',
        'PLATFORM_SUPPORT',
        'PLATFORM_FINANCE',
        'PLATFORM_TECHNICAL_SUPPORT',
        'GYM_OWNER',
        'ADMIN',
        'GYM_ADMIN',
        'BRANCH_MANAGER',
        'RECEPTIONIST',
        'ACCOUNTANT',
        'TRAINER',
        'EMPLOYEE',
        'CLIENT',
      ],
      default: 'CLIENT',
      index: true,
    },
    lastLoginAt: {
      type: Date,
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
      default: null,
      index: true,
    },
    authorizedBranchIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Branch',
      },
    ],
    branchAccessScope: {
      type: String,
      enum: ['ALL_BRANCHES', 'SELECTED_BRANCHES', 'OWN_RECORD'],
      default: 'ALL_BRANCHES',
    },
    customRoleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CustomRole',
      default: null,
    },
    permissions: {
      type: [String],
      default: [],
    },
    mfa: {
      enabled: { type: Boolean, default: false },
      secretEncrypted: { type: String, default: '', select: false },
      recoveryCodeHashes: { type: [String], default: [], select: false },
      enrolledAt: { type: Date, default: null },
      pendingSecretEncrypted: { type: String, default: '', select: false },
      pendingRecoveryCodeHashes: { type: [String], default: [], select: false },
      pendingExpiresAt: { type: Date, default: null },
    },
    status: {
      type: String,
      enum: ['PENDING_ACTIVATION', 'ACTIVE', 'PENDING', 'SUSPENDED', 'INACTIVE'],
      default: 'ACTIVE',
      index: true,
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
    tokenVersion: {
      type: Number,
      default: 0,
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
    },
    lockUntil: {
      type: Date,
      default: null,
    },
    lastActivityAt: {
      type: Date,
      default: null,
    },
    activationTokenHash: {
      type: String,
      default: null,
      select: false,
    },
    activationTokenExpiresAt: {
      type: Date,
      default: null,
    },
    activationSentAt: {
      type: Date,
      default: null,
    },
    activationUsedAt: {
      type: Date,
      default: null,
    },
    passwordResetTokenHash: {
      type: String,
      default: null,
      select: false,
    },
    passwordResetTokenExpiresAt: {
      type: Date,
      default: null,
      select: false,
    },
    passwordResetRequestedAt: {
      type: Date,
      default: null,
    },
    profilePhoto: {
      type: String,
      trim: true,
      default: '',
    },
    preferences: {
      theme: {
        type: String,
        enum: ['dark', 'light', 'system'],
        default: 'dark',
      },
      language: {
        type: String,
        enum: ['en', 'ta'],
        default: 'en',
      },
      timezone: {
        type: String,
        trim: true,
        default: '',
      },
      appearance: {
        preset: {
          type: String,
          enum: ['classic', 'executive-blue', 'forest-green', 'midnight', 'graphite', 'copper', 'royal-violet'],
          default: 'classic',
        },
        customAccentColor: { type: String, trim: true, default: '' },
        sidebarAppearance: { type: String, enum: ['match', 'light', 'dark'], default: 'match' },
        density: { type: String, enum: ['comfortable', 'compact'], default: 'comfortable' },
        sidebarCollapsed: { type: Boolean, default: false },
        reducedMotion: { type: Boolean, default: false },
        fontSize: { type: String, enum: ['small', 'default', 'large'], default: 'default' },
      },
      notifications: {
        desktopAttendance: { type: Boolean, default: true },
        memberCheckIn: { type: Boolean, default: true },
        employeeCheckInOut: { type: Boolean, default: true },
        membershipExpiry: { type: Boolean, default: true },
        paymentReminders: { type: Boolean, default: true },
        biometricOffline: { type: Boolean, default: true },
        syncFailure: { type: Boolean, default: true },
        subscriptionRenewal: { type: Boolean, default: true },
        platformAnnouncements: { type: Boolean, default: true },
        channels: {
          inApp: { type: Boolean, default: true },
          email: { type: Boolean, default: true },
          desktop: { type: Boolean, default: true },
        },
      },
      sidebarPreferences: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
      },
    },
    // Consent is deliberately stored with the client identity, not with a provider account.
    whatsappOptIn: { type: Boolean, default: false },
    whatsappOptInAt: { type: Date, default: null },
    whatsappOptOutAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  }
);

// Hash password before saving if modified and present
userSchema.pre('save', async function () {
  if (!this.isModified('password') || !this.password) {
    return;
  }
  if (
    this.$locals?.skipPasswordHash === true &&
    /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(this.password)
  ) {
    return;
  }
  this.password = await passwordService.hashPassword(this.password);
});

// Compare entered password with hashed password safely
userSchema.methods.matchPassword = async function (enteredPassword) {
  if (!this.password || !enteredPassword) return false;
  return await passwordService.verifyPassword(enteredPassword, this.password);
};

// Derive public invitation status without exposing token hashes
userSchema.methods.getInvitationStatus = function () {
  if (this.activationUsedAt || this.status === 'ACTIVE') {
    return 'ACTIVATED';
  }
  if (this.status === 'PENDING_ACTIVATION') {
    if (this.activationTokenExpiresAt && new Date(this.activationTokenExpiresAt) < new Date()) {
      return 'EXPIRED';
    }
    return 'PENDING';
  }
  return this.status;
};

function sanitizeUserTransform(_doc, ret) {
  if (ret && typeof ret === 'object') {
    delete ret.password;
    delete ret.activationTokenHash;
    delete ret.passwordResetTokenHash;
    delete ret.passwordResetTokenExpiresAt;
  }
  return ret;
}

userSchema.set('toJSON', { transform: sanitizeUserTransform });
userSchema.set('toObject', { transform: sanitizeUserTransform });

// Safe JSON representation: never include password or cryptographic token hashes
userSchema.methods.toSafeObject = function () {
  return {
    id: this._id,
    name: this.name,
    email: this.email,
    phone: this.phone,
    role: this.role,
    branchId: this.branchId,
    status: this.status,
    invitationStatus: this.getInvitationStatus(),
    activationSentAt: this.activationSentAt,
    activationUsedAt: this.activationUsedAt,
    profilePhoto: this.profilePhoto || '',
    mfaEnabled: Boolean(this.mfa?.enabled),
    preferences: {
      theme: this.preferences?.theme || 'dark',
      language: this.preferences?.language || 'en',
      timezone: this.preferences?.timezone || '',
      appearance: {
        preset: this.preferences?.appearance?.preset || 'classic',
        customAccentColor: this.preferences?.appearance?.customAccentColor || '',
        sidebarAppearance: this.preferences?.appearance?.sidebarAppearance || 'match',
        density: this.preferences?.appearance?.density || 'comfortable',
        sidebarCollapsed: Boolean(this.preferences?.appearance?.sidebarCollapsed),
        reducedMotion: Boolean(this.preferences?.appearance?.reducedMotion),
        fontSize: this.preferences?.appearance?.fontSize || 'default',
      },
      notifications: this.preferences?.notifications || null,
      sidebarPreferences: this.preferences?.sidebarPreferences || null,
    },
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

userSchema.index({ role: 1, branchId: 1, status: 1 });
userSchema.index({ role: 1, branchId: 1, createdAt: -1 });
userSchema.index({ role: 1, createdAt: -1 });
userSchema.index({ tenantId: 1, role: 1, isDeleted: 1, createdAt: -1 });
userSchema.index({ tenantId: 1, role: 1, isDeleted: 1, name: 1 });

const User = mongoose.model('User', userSchema);

module.exports = User;
