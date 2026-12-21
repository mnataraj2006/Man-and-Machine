const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');

/**
 * Authoritative MongoDB-backed atomic reservation table for numeric Member IDs & Biometric PINs.
 * Enforces database-level uniqueness on { tenantId, numericId } across members, trainers,
 * employees, and concurrent migration sessions without relying on Redis.
 */
const identityReservationSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    numericId: {
      type: String,
      required: true,
      trim: true,
    },
    numericValue: {
      type: Number,
      default: null,
      index: true,
    },
    subjectType: {
      type: String,
      enum: ['CLIENT', 'TRAINER', 'EMPLOYEE', 'MIGRATION'],
      default: 'CLIENT',
    },
    status: {
      type: String,
      enum: ['RESERVED', 'COMMITTED', 'RELEASED', 'QUARANTINED', 'RETIRED'],
      default: 'RESERVED',
    },
    quarantineReason: {
      type: String,
      trim: true,
      default: '',
    },
    quarantinedAt: {
      type: Date,
      default: null,
    },
    sessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MigrationSession',
      default: null,
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
  },
  { timestamps: true }
);

identityReservationSchema.pre('validate', function () {
  if (this.numericId && /^[1-9]\d{0,8}$/.test(String(this.numericId).trim())) {
    const parsed = parseInt(String(this.numericId).trim(), 10);
    if (Number.isSafeInteger(parsed) && parsed >= 1) {
      this.numericValue = parsed;
    }
  }
});

identityReservationSchema.index({ tenantId: 1, numericId: 1 }, { unique: true });
identityReservationSchema.index({ tenantId: 1, status: 1, numericValue: 1 });

identityReservationSchema.plugin(tenantPlugin);

const IdentityReservation = mongoose.model('IdentityReservation', identityReservationSchema);

module.exports = IdentityReservation;
