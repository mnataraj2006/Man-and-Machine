# Existing Technology Audit

| Layer | Implemented Technology | Status | Assessment |
|---|---|---|---|
| Runtime | Node.js `v22.18.0` | Active | Adequate; requires worker offloading for bcrypt |
| Web Framework | Express + `compression` + `helmet` | Active | Solid; bottlenecked by controller queries & middleware |
| Database | MongoDB + Mongoose (`maxPoolSize: 20`, `minPoolSize: 2`) | Active | Good pool config; needs compound index & `.lean()` fixes |
| Auth | JWT + `RevokedToken` + `bcryptjs` | Active | 4 DB queries/req + CPU-bound hashing |
| Rate Limiting | MongoDB `RateLimitBucket` + memory fallback | Needs Upgrade | Move to Redis to avoid 2 DB ops/request |
| Caching | `dashboardCache.js` (local `Map`, 30s TTL) + FE `cachedFetch` (15s TTL) | Needs Upgrade | Process-local only; blocks multi-instance scaling |
| Realtime | Socket.IO | Active | Needs Redis adapter for horizontal scaling |
| Background Jobs | 5 in-process schedulers + `OutboxWorker` | Needs Upgrade | Extract to BullMQ worker processes |
| Desktop Bridge | `gymos-connect` (Electron) | Active | 4/4 unit tests pass |
