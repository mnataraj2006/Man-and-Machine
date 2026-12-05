# Connection Pool Optimization

`backend/src/config/db.js` now exposes env-configurable `maxPoolSize` (default 50 prod / 20 dev), `minPoolSize` (5 prod / 2 dev), `maxIdleTimeMS: 60000`, `waitQueueTimeoutMS: 10000`, `connectTimeoutMS: 10000`, `socketTimeoutMS: 45000`, and `retryWrites: true`.
