const mongoose = require('mongoose');

const securityActivitySchema = new mongoose.Schema(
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
    eventType: {
      type: String,
      enum: [
        'LOGIN_SUCCESS',
        'LOGOUT',
        'PASSWORD_CHANGED',
        'MFA_ENABLED',
        'MFA_DISABLED',
        'SESSION_REVOKED',
        'OTHER_SESSIONS_REVOKED',
        'ACCOUNT_UPDATED',
      ],
      required: true,
    },
    summary: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
    ipAddress: {
      type: String,
      trim: true,
      default: '',
    },
    deviceLabel: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

securityActivitySchema.index({ userId: 1, createdAt: -1 });
securityActivitySchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });

module.exports = mongoose.model('SecurityActivity', securityActivitySchema);
