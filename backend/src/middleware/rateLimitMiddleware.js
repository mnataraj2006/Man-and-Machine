const mongoose = require('mongoose');
const redisManager = require('../config/redis');

const rateLimitStats = {
  redisDecisions: 0,
  mongoFallbackDecisions: 0,
  memoryFallbackDecisions: 0,
  blockedCount: 0,
};

// Atomic fixed-window counter with guaranteed PEXPIRE on first increment
const LUA_FIXED_WINDOW = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
local pttl = redis.call("PTTL", KEYS[1])
if pttl < 0 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
  pttl = tonumber(ARGV[1])
end
return {current, pttl}
`;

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
      let usedRedis = false;
      const redisCfg = redisManager.getConfig();
      const redisClient = redisManager.getClient();

      if (redisCfg.rateLimitEnabled && redisClient && redisClient.status === 'ready') {
        try {
          const rKey = `${redisCfg.keyPrefix}rl:${key}`;
          const resArr = await redisClient.eval(LUA_FIXED_WINDOW, 1, rKey, String(windowMs));
          count = Number(resArr?.[0] || 1);
          usedRedis = true;
          rateLimitStats.redisDecisions += 1;
        } catch {
          // Fall through to MongoDB or in-memory fallback without silently disabling limits
        }
      }

      if (!usedRedis && mongoose.connection.readyState === 1) {
        rateLimitStats.mongoFallbackDecisions += 1;
        const nowDate = new Date(now);
        const expiresAt = new Date(now + windowMs);
        // Single atomic aggregation-pipeline upsert resets expired bucket or increments active bucket
        const doc = await RateLimitBucket.findOneAndUpdate(
          { key },
          [
            {
              $set: {
                count: {
                  $cond: [
                    {
                      $or: [
                        { $eq: [{ $ifNull: ['$expiresAt', null] }, null] },
                        { $lte: ['$expiresAt', nowDate] },
                      ],
                    },
                    1,
                    { $add: [{ $ifNull: ['$count', 0] }, 1] },
                  ],
                },
                expiresAt: {
                  $cond: [
                    {
                      $or: [
                        { $eq: [{ $ifNull: ['$expiresAt', null] }, null] },
                        { $lte: ['$expiresAt', nowDate] },
                      ],
                    },
                    expiresAt,
                    '$expiresAt',
                  ],
                },
              },
            },
          ],
          { upsert: true, returnDocument: 'after' }
        ).lean();
        count = doc?.count || 1;
      } else if (!usedRedis) {
        rateLimitStats.memoryFallbackDecisions += 1;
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
        rateLimitStats.blockedCount += 1;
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

const getRateLimitStats = () => ({ ...rateLimitStats });

module.exports = { createRateLimiter, RateLimitBucket, getRateLimitStats };
