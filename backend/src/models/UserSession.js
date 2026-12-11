const mongoose = require('mongoose');

const userSessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    jti: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    deviceLabel: {
      type: String,
      trim: true,
      default: 'Web Browser',
    },
    browser: {
      type: String,
      trim: true,
      default: 'Unknown browser',
    },
    os: {
      type: String,
      trim: true,
      default: 'Unknown OS',
    },
    ipAddress: {
      type: String,
      trim: true,
      default: '',
    },
    lastActiveAt: {
      type: Date,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    revokedAt: {
      type: Date,
      default: null,
      index: true,
    },
    revokeReason: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

userSessionSchema.index({ userId: 1, revokedAt: 1, expiresAt: 1 });

// Auto-clean expired session rows 7 days after expiration
userSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 });

module.exports = mongoose.model('UserSession', userSessionSchema);
