# Database Write Optimization

`rateLimitMiddleware.js` now uses a single atomic aggregation-pipeline `findOneAndUpdate` instead of `deleteOne` + `findOneAndUpdate`, cutting rate-limiter MongoDB writes by **50%** (2 ops → 1 op).
