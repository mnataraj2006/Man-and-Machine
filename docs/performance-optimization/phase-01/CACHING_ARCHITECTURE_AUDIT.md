# Caching Architecture Audit

- **Backend** (`backend/src/utils/dashboardCache.js`): Process-local `Map` (max 1,000 keys, 30s TTL) with `inFlight` stampede coalescing. Cannot be shared across multiple API replicas.
- **Frontend** (`frontend/src/utils/requestCache.js`): Token-scoped `cachedFetch` (15s TTL `Map` + `inflightStore` deduplication).
- **Static Assets** (`backend/src/server.js`): `/uploads` served with 30-day static caching + `compression` middleware.
