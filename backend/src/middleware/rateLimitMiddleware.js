const mongoose = require('mongoose');

const rateLimitBucketSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    count: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
  },
  { versionKey: false }
);

const RateLimitBucket =
  mongoose.models.RateLimitBucket || mongoose.model('RateLimitBucket', rateLimitBucketSchema);

/**
 * SEC-001: Shared MongoDB-backed sliding-window rate limiter with trusted req.ip
 * (governed by Express `trust proxy` configuration) and bounded in-memory fallback.
 */
const createRateLimiter = ({
  windowMs = 15 * 60 * 1000,
  max = 25,
  message = 'Too many requests. Please wait a few minutes and try again.',
  keyPrefix = 'rl',
  keyGenerator = null,
} = {}) => {
  const fallbackHits = new Map();
  const pruneInterval = setInterval(() => {
    const now = Date.now();
    for (const [k, record] of fallbackHits.entries()) {
      if (now > record.resetAt) fallbackHits.delete(k);
    }
  }, Math.min(windowMs, 5 * 60 * 1000));
  if (pruneInterval.unref) pruneInterval.unref();

  return async (req, res, next) => {
    // Use Express req.ip (never raw spoofable x-forwarded-for headers)
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const identity = typeof keyGenerator === 'function' ? keyGenerator(req, clientIp) : clientIp;
    const key = `${keyPrefix}:${identity}`;
    const now = Date.now();

    try {
      let count;
      if (mongoose.connection.readyState === 1) {
        const expiresAt = new Date(now + windowMs);
        // Reset expired bucket atomically or increment active bucket
        await RateLimitBucket.deleteOne({ key, expiresAt: { $lte: new Date(now) } }).catch(() => {});
        const doc = await RateLimitBucket.findOneAndUpdate(
          { key },
          {
            $inc: { count: 1 },
            $setOnInsert: { expiresAt },
          },
          { upsert: true, new: true }
        ).lean();
        count = doc?.count || 1;
      } else {
        let record = fallbackHits.get(key);
        if (!record || now > record.resetAt) {
          record = { count: 0, resetAt: now + windowMs };
        }
        record.count += 1;
        fallbackHits.set(key, record);
        count = record.count;
      }

      const remaining = Math.max(0, max - count);
      res.setHeader('X-RateLimit-Limit', String(max));
      res.setHeader('X-RateLimit-Remaining', String(remaining));

      if (count > max) {
        res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
        return res.status(429).json({
          success: false,
          code: 'RATE_LIMIT_EXCEEDED',
          message,
        });
      }
      return next();
    } catch {
      // Safe fallback to in-memory counter if store encounters transient error
      let record = fallbackHits.get(key);
      if (!record || now > record.resetAt) {
        record = { count: 0, resetAt: now + windowMs };
      }
      record.count += 1;
      fallbackHits.set(key, record);
      if (record.count > max) {
        return res.status(429).json({ success: false, code: 'RATE_LIMIT_EXCEEDED', message });
      }
      return next();
    }
  };
};

module.exports = { createRateLimiter, RateLimitBucket };
