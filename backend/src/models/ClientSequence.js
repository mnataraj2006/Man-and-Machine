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
 * Atomically ensures the sequence counter is at least `minSequence` without overwriting higher values.
 */
clientSequenceSchema.statics.ensureSequenceFloor = async function ({
  seqId,
  tenantId = null,
  sequenceKey = 'member_numeric',
  minSequence = 1000,
  session = null,
}) {
  const safeMin = Math.max(0, Number(minSequence) || 0);
  const options = { returnDocument: 'after', upsert: true };
  if (session) options.session = session;

  try {
    await this.findOneAndUpdate(
      { _id: seqId },
      {
        $setOnInsert: {
          tenantId: tenantId ? new mongoose.Types.ObjectId(String(tenantId)) : null,
          sequenceKey,
          sequence: safeMin,
        },
      },
      options
    );
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }

  const updateOpts = session ? { session } : {};
  await this.updateOne(
    { _id: seqId, sequence: { $lt: safeMin } },
    { $set: { sequence: safeMin } },
    updateOpts
  );

  const readQ = this.findById(seqId);
  if (session) readQ.session(session);
  return readQ.lean();
};

/**
 * Atomically increments the tenant-scoped unified numeric Member ID sequence (e.g. 1001, 1002, ...).
 * Uses MongoDB findOneAndUpdate with $inc so concurrent registrations never collide.
 */
clientSequenceSchema.statics.getNextMemberNumericId = async function (
  sessionOrOpts = null,
  maybeTenantId = null,
  seedMin = 1000
) {
  const { session, tenantId } = resolveSequenceArgs(sessionOrOpts, maybeTenantId);
  const seqId = tenantId ? `${tenantId}:member_numeric` : 'member_numeric';
  const safeSeed = Math.max(1000, Number(seedMin) || 1000);
  const options = { returnDocument: 'after', upsert: true };
  if (session) options.session = session;

  try {
    await this.findOneAndUpdate(
      { _id: seqId },
      {
        $setOnInsert: {
          tenantId: tenantId ? new mongoose.Types.ObjectId(tenantId) : null,
          sequenceKey: 'member_numeric',
          sequence: safeSeed,
        },
      },
      options
    );
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }

  const doc = await this.findOneAndUpdate(
    { _id: seqId },
    { $inc: { sequence: 1 } },
    { returnDocument: 'after', ...(session ? { session } : {}) }
  );
  return String(doc.sequence);
};

/**
 * Atomically increments the tenant-scoped client sequence and returns the canonical numeric Member ID (e.g. 1001).
 * Uses MongoDB findOneAndUpdate with $inc so concurrent registrations never collide.
 */
clientSequenceSchema.statics.getNextClientId = async function (sessionOrOpts = null, maybeTenantId = null) {
  return this.getNextMemberNumericId(sessionOrOpts, maybeTenantId, 1000);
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
