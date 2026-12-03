const crypto = require('crypto');
const IdempotencyRecord = require('../models/IdempotencyRecord');

const computeFingerprint = (payload) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify(payload || {}))
    .digest('hex');

const makeIdempotencyError = (statusCode, message, code) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
};

/**
 * Execute a business operation with tenant-scoped idempotency protection.
 * Prevents duplicate execution on retries, double-clicks, or interrupted responses.
 */
async function executeIdempotentOperation({
  tenantId = null,
  operationType,
  idempotencyKey,
  actorUserId = null,
  payload = {},
  handler,
}) {
  if (!idempotencyKey || !String(idempotencyKey).trim()) {
    const result = await handler();
    return { replayed: false, result };
  }

  const cleanKey = String(idempotencyKey).trim();
  const fingerprint = computeFingerprint(payload);
  let record = null;

  try {
    record = await IdempotencyRecord.create({
      tenantId: tenantId || null,
      operationType,
      idempotencyKey: cleanKey,
      actorUserId: actorUserId || null,
      requestFingerprint: fingerprint,
      status: 'PROCESSING',
    });
  } catch (err) {
    if (err.code !== 11000) throw err;

    const existing = await IdempotencyRecord.findOne({
      tenantId: tenantId || null,
      operationType,
      idempotencyKey: cleanKey,
    });
    if (!existing) throw err;

    if (existing.requestFingerprint !== fingerprint) {
      throw makeIdempotencyError(
        409,
        'Idempotency key reused with conflicting request parameters.',
        'IDEMPOTENCY_KEY_CONFLICT'
      );
    }

    if (existing.status === 'COMPLETED') {
      return { replayed: true, result: existing.responseBody };
    }

    if (existing.status === 'PROCESSING') {
      throw makeIdempotencyError(
        409,
        'An identical operation is currently in progress.',
        'OPERATION_IN_PROGRESS'
      );
    }

    // Reclaim FAILED record atomically for safe retry
    record = await IdempotencyRecord.findOneAndUpdate(
      { _id: existing._id, status: 'FAILED' },
      { $set: { status: 'PROCESSING', errorMessage: '' } },
      { returnDocument: 'after' }
    );
    if (!record) {
      throw makeIdempotencyError(
        409,
        'Operation is already being retried.',
        'OPERATION_IN_PROGRESS'
      );
    }
  }

  try {
    const result = await handler();
    await IdempotencyRecord.updateOne(
      { _id: record._id },
      {
        $set: {
          status: 'COMPLETED',
          responseBody: result,
          completedAt: new Date(),
          errorMessage: '',
        },
      }
    );
    return { replayed: false, result };
  } catch (opErr) {
    await IdempotencyRecord.updateOne(
      { _id: record._id },
      {
        $set: {
          status: 'FAILED',
          errorMessage: String(opErr.message || 'Operation failed').slice(0, 500),
        },
      }
    ).catch(() => {});
    throw opErr;
  }
}

module.exports = {
  computeFingerprint,
  executeIdempotentOperation,
};
