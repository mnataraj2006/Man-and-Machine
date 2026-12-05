# Distributed Rate Limiting

`rateLimitMiddleware.js` executes an atomic Lua `INCR + PEXPIRE + PTTL` script when Redis is ready (**0 MongoDB writes/req**, **395.2 rps**), falling back automatically to MongoDB `RateLimitBucket` on Redis outage.
