const mongoose = require('mongoose');

const platformAnnouncementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    summary: { type: String, trim: true, maxlength: 400, default: '' },
    message: { type: String, required: true, trim: true, maxlength: 5000 },
    category: {
      type: String,
      enum: ['ANNOUNCEMENT', 'MAINTENANCE', 'UPDATE', 'BILLING', 'FEATURE', 'SECURITY', 'POLICY', 'NOTICE'],
      default: 'ANNOUNCEMENT',
      index: true,
    },
    priority: {
      type: String,
      enum: ['LOW', 'NORMAL', 'HIGH', 'CRITICAL'],
      default: 'NORMAL',
      index: true,
    },
    targetScope: {
      type: String,
      enum: ['ALL_ACTIVE', 'SPECIFIC_PLANS', 'SPECIFIC_TENANTS', 'SPECIFIC_BRANCHES', 'PLATFORM_ADMINS'],
      default: 'ALL_ACTIVE',
    },
    targetAudience: {
      type: String,
      enum: ['BRANCH_ADMINS', 'PLATFORM_ADMINS', 'ALL_STAFF'],
      default: 'BRANCH_ADMINS',
    },
    targetIds: {
      type: [mongoose.Schema.Types.ObjectId],
      default: [],
    },
    channels: {
      type: [String],
      default: ['IN_APP'],
    },
    recipientCount: { type: Number, default: 0 },
    deliveredCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'SENT', 'PARTIAL', 'FAILED', 'EXPIRED', 'ARCHIVED'],
      default: 'PUBLISHED',
      index: true,
    },
    scheduledAt: { type: Date, default: null, index: true },
    publishedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null, index: true },
    cancelledAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null },
    sentByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    editHistory: {
      type: [
        {
          editedByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
          editedAt: { type: Date, default: Date.now },
          note: { type: String, trim: true, default: '' },
        },
      ],
      default: [],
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

platformAnnouncementSchema.index({ status: 1, createdAt: -1 });
platformAnnouncementSchema.index({ status: 1, scheduledAt: 1 });
platformAnnouncementSchema.index({ status: 1, expiresAt: 1 });

const PlatformAnnouncement = mongoose.model('PlatformAnnouncement', platformAnnouncementSchema);

module.exports = PlatformAnnouncement;
