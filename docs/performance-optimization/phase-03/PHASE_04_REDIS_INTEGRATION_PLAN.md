# Phase 4 Redis Integration Plan

1. Migrate `rateLimitMiddleware.js` from MongoDB `RateLimitBucket` to Redis.
2. Migrate `dashboardCache.js` from process-local `Map` to Redis.
3. Add Redis `jti` revocation cache in `authMiddleware.js`.
4. Add `@socket.io/redis-adapter` for multi-instance Socket.IO.
