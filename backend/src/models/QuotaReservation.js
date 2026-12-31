const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

const quotaReservationSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    resourceKey: {
      type: String,
      required: true,
      trim: true,
    },
    counterField: {
      type: String,
      required: true,
      trim: true,
    },
    amount: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'COMMITTED', 'RELEASED', 'EXPIRED'],
      default: 'ACTIVE',
      index: true,
    },
    ownerId: {
      type: String,
      default: '',
      trim: true,
    },
    usageMonth: {
      type: String,
      default: '',
    },
    idempotencyKey: {
      type: String,
      default: undefined,
      trim: true,
    },
    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    committedAt: {
      type: Date,
      default: null,
    },
    releasedAt: {
      type: Date,
      default: null,
    },
    expiredAt: {
      type: Date,
      default: null,
    },
    lastHeartbeatAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

quotaReservationSchema.index({ tenantId: 1, counterField: 1, status: 1 });
quotaReservationSchema.index({ status: 1, expiresAt: 1 });
quotaReservationSchema.index(
  { tenantId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

quotaReservationSchema.plugin(tenantPlugin);

const QuotaReservation = mongoose.model('QuotaReservation', quotaReservationSchema);

module.exports = QuotaReservation;
