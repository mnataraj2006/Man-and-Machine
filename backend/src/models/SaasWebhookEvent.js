const mongoose = require('mongoose');

const saasWebhookEventSchema = new mongoose.Schema(
  {
    provider: {
      type: String,
      enum: ['RAZORPAY', 'SANDBOX'],
      required: true,
    },
    environment: {
      type: String,
      enum: ['SANDBOX', 'LIVE', 'UNKNOWN'],
      default: 'SANDBOX',
      index: true,
    },
    eventId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    eventType: {
      type: String,
      required: true,
      trim: true,
    },
    payloadHash: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['PROCESSING', 'PROCESSED', 'IGNORED', 'FAILED'],
      default: 'PROCESSING',
      index: true,
    },
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    providerOrderId: { type: String, trim: true, default: '' },
    providerPaymentId: { type: String, trim: true, default: '' },
    errorMessage: { type: String, trim: true, default: '' },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

saasWebhookEventSchema.index({ providerOrderId: 1 });
saasWebhookEventSchema.index({ providerPaymentId: 1 });

const SaasWebhookEvent = mongoose.model('SaasWebhookEvent', saasWebhookEventSchema);

module.exports = SaasWebhookEvent;
