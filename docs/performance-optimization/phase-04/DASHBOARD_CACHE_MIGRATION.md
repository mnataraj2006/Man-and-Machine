# Dashboard Cache Migration

`dashboardCache.js` now delegates to `distributedCacheService` with Redis primary storage and bounded local fallback. Warm dashboard p95 improved from **116.50 ms** to **97.49 ms** (**138.37 rps**).
