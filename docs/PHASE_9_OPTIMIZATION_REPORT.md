# Man & Machine — Phase 9 Optimization Report

- **`backend/src/utils/dashboardCache.js`**: Added `getOrSetCached(key, ttlMs, fetcher)` single-flight promise coalescing for cache stampede protection, plus `hits`, `misses`, and `hitRatePct` telemetry in `getCacheStats()`. Verified `10` concurrent identical cache misses execute `fetcher` exactly `1` time.
- **`backend/src/models/BiometricDevice.js` (Phase 8/9)**: Eliminated duplicate `serialNumber` index definition and removed unique constraint on `{ branchId: 1, devicePurpose: 1 }`.
- **`backend/Dockerfile` & `frontend/Dockerfile`**: Added multi-stage container builds with non-root `appuser` and `/api/health/ready` healthcheck.
