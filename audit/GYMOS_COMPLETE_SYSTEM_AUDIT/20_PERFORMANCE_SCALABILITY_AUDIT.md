# Performance Scalability Audit

The production build split portal pages. The main asset was 326.22 kB (94.89 kB gzip); PlatformControlCenter was 243.24 kB (43.64 kB gzip). The public trainer handler reads all active trainers and all corresponding profiles with no pagination. MongoDB connections use maxPoolSize 20 per API process. Deployment capacity, query execution plans, queue lag and multi-instance invalidation still require representative staging measurements.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| PERF-001 | P2 | Entitlement invalidation is local to one API process | backend/src/services/saasUsageEntitlementService.js:322 |
| SEC-001 | P2 | Auth throttling depends on process state and forwarded client identity | backend/src/middleware/rateLimitMiddleware.js:11 |
