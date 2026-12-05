# Top Performance Bottlenecks

| ID | Severity | Title | Evidence | Target |
|---|---|---|---|---|
| PERF-001 | **P0** | Unbounded ClientProfile query in adminController.getClients | p95 8891.14ms, 1.24 rps, 2,842,833 B (2.84 MB) avg payload, eventLoopP95Ms 823.13ms at c=10 even with ?limit=25. | Phase 2 |
| PERF-002 | **P0** | Unbounded/heavy payload in GET /api/admin/memberships | p95 2130.86ms, 6.28 rps, 702,896 B (~703 KB) avg payload, eventLoopP95Ms 308.54ms at c=10. | Phase 2 |
| PERF-003 | **P1** | 4 MongoDB queries per authenticated request in authMiddleware.protect | RevokedToken.exists + User.findById + 2 populate() queries without .lean() on every protected API call. | Phase 3 |
| PERF-004 | **P1** | MongoDB-backed rate limiter executes 2 DB ops per request | deleteOne + findOneAndUpdate per rate-limited request. | Phase 4 |
| PERF-005 | **P1** | Blocking SORT stage on Membership active expiry query | hasBlockingSort: true, totalDocsExamined: 500, nReturned: 20, executionTimeMillis: 40. | Phase 3 |
| PERF-006 | **P1** | CPU-bound bcryptjs hashing saturates Node event loop on login | authLogin at c=5: 1.96 rps, p50 2228.16ms, p95 3176.23ms, eventLoopP95Ms 660.08ms. | Phase 5 |
| PERF-007 | **P1** | Process-local dashboardCache and in-process background schedulers block horizontal scaling | Local Map (max 1000 keys, 30s TTL) + 5 schedulers running in web server process. | Phase 4 & Phase 6 |
| REL-001 | **P1** | Pre-existing test:renewal regression failure (409 Duplicate record) | npm run test:renewal failed: Expected 200, got 409: Duplicate record violates a unique constraint. | Phase 2 |
| PERF-008 | **P2** | Large frontend JS bundles and 3.0s initial dashboard route load | index-xBlTt7Rr.js (364.62 KB), PlatformControlCenter (287.93 KB), BiometricDevices (157.99 KB), Clients (142.52 KB); /admin/dashboard routeLoadMs: 3004ms. | Phase 7 |
