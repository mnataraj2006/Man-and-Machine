const mongoose = require('mongoose');

const dunningNotificationSchema = new mongoose.Schema(
  {
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    subscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: 'SaasSubscription', required: true, index: true },
    channel: { type: String, enum: ['EMAIL', 'WHATSAPP'], default: 'EMAIL' },
    attemptNumber: { type: Number, required: true, min: 1 },
    stage: { type: String, enum: ['PAST_DUE', 'GRACE_PERIOD', 'SUSPENDED'], required: true },
    dedupeKey: { type: String, required: true, unique: true, index: true },
    status: {
      type: String,
      enum: ['QUEUED', 'SENT', 'DELIVERED', 'FAILED', 'PROVIDER_NOT_CONFIGURED', 'CANCELLED_PAID', 'DRY_RUN'],
      default: 'QUEUED',
      index: true,
    },
    providerMessageId: { type: String, trim: true, default: '' },
    recipientEmail: { type: String, trim: true, default: '' },
    recipientPhone: { type: String, trim: true, default: '' },
    messageSummary: { type: String, trim: true, default: '' },
    errorReason: { type: String, trim: true, default: '' },
    sentAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    triggeredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

dunningNotificationSchema.index({ subscriptionId: 1, createdAt: -1 });

module.exports = mongoose.model('DunningNotification', dunningNotificationSchema);
