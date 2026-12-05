# Redis Queue Connection Architecture

Implemented in `backend/src/jobs/queueRedis.js`:
- **Producer Connections**: `maxRetriesPerRequest: 2`, `enableOfflineQueue: false`, bounded `commandTimeout` so HTTP API routes fail fast when Queue Redis is unavailable.
- **Worker Connections**: `maxRetriesPerRequest: null`, `enableOfflineQueue: true` as required by BullMQ blocking commands (`BZPOPMIN`/`BRPOPLPUSH`).
- **Clean Shutdown**: `closeQueueConnections()` checks `status === 'ready'` / `status !== 'end'` to avoid hanging sockets on exit.
