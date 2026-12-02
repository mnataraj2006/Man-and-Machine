const mongoose = require('mongoose');

const platformAnnouncementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 5000 },
    category: {
      type: String,
      enum: ['ANNOUNCEMENT', 'MAINTENANCE', 'BILLING', 'FEATURE', 'SECURITY'],
      default: 'ANNOUNCEMENT',
    },
    targetScope: {
      type: String,
      enum: ['ALL_ACTIVE', 'SPECIFIC_PLANS', 'SPECIFIC_TENANTS'],
      default: 'ALL_ACTIVE',
    },
    targetIds: {
      type: [mongoose.Schema.Types.ObjectId],
      default: [],
    },
    recipientCount: { type: Number, default: 0 },
    deliveredCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['SENT', 'PARTIAL', 'FAILED'],
      default: 'SENT',
    },
    sentByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      sparse: true,
      unique: true,
    },
  },
  { timestamps: true }
);

const PlatformAnnouncement = mongoose.model('PlatformAnnouncement', platformAnnouncementSchema);

module.exports = PlatformAnnouncement;
