const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

/**
 * Generate a signed JWT embedding user ID, tokenVersion, jti, and validated tenantId.
 * Accepts either `(userId, tokenVersion, tenantId)` or `(userDocument)`.
 */
const generateToken = (userOrId, tokenVersion, tenantId, expiresInOverride = null) => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured in environment variables');
  }

  let resolvedId = userOrId;
  let resolvedVersion = tokenVersion;
  let resolvedTenantId = tenantId;

  if (
    userOrId &&
    typeof userOrId === 'object' &&
    userOrId._id &&
    !(userOrId instanceof mongoose.Types.ObjectId)
  ) {
    resolvedId = userOrId._id;
    if (resolvedVersion === undefined) resolvedVersion = userOrId.tokenVersion || 0;
    if (resolvedTenantId === undefined) {
      resolvedTenantId = userOrId.tenantId?._id || userOrId.tenantId || null;
    }
  }

  const isValidExpiresIn =
    (typeof expiresInOverride === 'number' && Number.isFinite(expiresInOverride) && expiresInOverride > 0) ||
    (typeof expiresInOverride === 'string' && /^\d+(ms|[smhdwy])$/i.test(expiresInOverride.trim()));
  const expiresIn = isValidExpiresIn ? expiresInOverride : (process.env.JWT_EXPIRES_IN || '7d');
  const payload = {
    id: String(resolvedId),
    tokenVersion: Number(resolvedVersion || 0),
    jti: crypto.randomUUID(),
  };
  if (resolvedTenantId) {
    payload.tenantId = String(resolvedTenantId._id || resolvedTenantId);
  }

  return jwt.sign(payload, secret, {
    algorithm: 'HS256',
    expiresIn,
  });
};

module.exports = generateToken;
