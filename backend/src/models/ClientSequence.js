const mongoose = require('mongoose');
const tenantPlugin = require('./plugins/tenantPlugin');
const { getActiveTenantContext } = require('../utils/tenantContext');

const clientSequenceSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      required: true,
    },
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    sequenceKey: {
      type: String,
      trim: true,
      default: '',
    },
    sequence: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
  }
);

clientSequenceSchema.index(
  { tenantId: 1, sequenceKey: 1 },
  { unique: true, partialFilterExpression: { sequenceKey: { $type: 'string', $gt: '' } } }
);

const resolveSequenceArgs = (sessionOrOpts = null, maybeTenantId = null) => {
  let session = null;
  let tenantId = maybeTenantId;
  if (sessionOrOpts && typeof sessionOrOpts === 'object' && ('session' in sessionOrOpts || 'tenantId' in sessionOrOpts)) {
    session = sessionOrOpts.session || null;
    tenantId = sessionOrOpts.tenantId || tenantId;
  } else {
    session = sessionOrOpts;
  }
  if (!tenantId) {
    const ctx = getActiveTenantContext();
    if (ctx?.tenantId) tenantId = ctx.tenantId;
  }
  return {
    session,
    tenantId: tenantId ? String(tenantId) : null,
  };
};

/**
 * Atomically increments the tenant-scoped client sequence and returns the formatted permanent Client ID (e.g. MM000001).
 * Uses MongoDB findOneAndUpdate with $inc so concurrent registrations never collide.
 */
clientSequenceSchema.statics.getNextClientId = async function (sessionOrOpts = null, maybeTenantId = null) {
  const { session, tenantId } = resolveSequenceArgs(sessionOrOpts, maybeTenantId);
  const seqId = tenantId ? `${tenantId}:client` : 'client';
  const options = { returnDocument: 'after', upsert: true };
  if (session) options.session = session;

  const doc = await this.findByIdAndUpdate(
    seqId,
    {
      $inc: { sequence: 1 },
      $setOnInsert: {
        tenantId: tenantId ? new mongoose.Types.ObjectId(tenantId) : null,
        sequenceKey: 'client',
      },
    },
    options
  );
  return `MM${String(doc.sequence).padStart(6, '0')}`;
};

/**
 * Atomically increments the tenant-scoped employee sequence and returns the formatted Employee ID (e.g. EMP001).
 */
clientSequenceSchema.statics.getNextEmployeeId = async function (sessionOrOpts = null, maybeTenantId = null) {
  const { session, tenantId } = resolveSequenceArgs(sessionOrOpts, maybeTenantId);
  const seqId = tenantId ? `${tenantId}:employee` : 'employee';
  const options = { returnDocument: 'after', upsert: true };
  if (session) options.session = session;

  const doc = await this.findByIdAndUpdate(
    seqId,
    {
      $inc: { sequence: 1 },
      $setOnInsert: {
        tenantId: tenantId ? new mongoose.Types.ObjectId(tenantId) : null,
        sequenceKey: 'employee',
      },
    },
    options
  );
  return `EMP${String(doc.sequence).padStart(3, '0')}`;
};

clientSequenceSchema.plugin(tenantPlugin);

const ClientSequence = mongoose.model('ClientSequence', clientSequenceSchema);

module.exports = ClientSequence;
