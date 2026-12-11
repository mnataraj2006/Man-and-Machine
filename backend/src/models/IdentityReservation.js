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
    subjectType: {
      type: String,
      enum: ['CLIENT', 'TRAINER', 'EMPLOYEE', 'MIGRATION'],
      default: 'CLIENT',
    },
    status: {
      type: String,
      enum: ['RESERVED', 'COMMITTED', 'RELEASED'],
      default: 'RESERVED',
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

identityReservationSchema.index({ tenantId: 1, numericId: 1 }, { unique: true });

identityReservationSchema.plugin(tenantPlugin);

const IdentityReservation = mongoose.model('IdentityReservation', identityReservationSchema);

module.exports = IdentityReservation;
