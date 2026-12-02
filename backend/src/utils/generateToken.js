const jwt = require('jsonwebtoken');

/**
 * Generate a signed JWT embedding user ID, tokenVersion, and validated tenantId.
 */
const generateToken = (userId, tokenVersion = 0, tenantId = null) => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured in environment variables');
  }

  const expiresIn = process.env.JWT_EXPIRES_IN || '7d';
  const payload = { id: userId, tokenVersion };
  if (tenantId) {
    payload.tenantId = String(tenantId._id || tenantId);
  }

  return jwt.sign(payload, secret, {
    expiresIn,
  });
};

module.exports = generateToken;
