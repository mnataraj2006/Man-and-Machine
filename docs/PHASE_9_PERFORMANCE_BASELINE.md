# Man & Machine — Phase 9 Performance Baseline

## 1. Benchmark Environment
- **CPU**: `Intel(R) Core(TM) i3-10110U CPU @ 2.10GHz` (`4` logical cores)
- **RAM**: `7.76 GB`
- **Node.js**: `v22.18.0` (`win32`)
- **Database**: Isolated `MongoMemoryServer`

## 2. Measured Progressive Concurrency (`GET /api/admin/clients?limit=20` with full Phase 1 JWT + ALS + `tenantPlugin`)
| Concurrency | Total Requests | RPS | Error Rate | p50 (ms) | p95 (ms) | p99 (ms) |
|---|---|---|---|---|---|---|
| 1 | 4 | 17.74 | 0% | 31.92 | 42.93 | 42.93 |
| 5 | 20 | 35.27 | 0% | 151.29 | 178.93 | 178.93 |
| 10 | 40 | 42.17 | 0% | 230.09 | 289.03 | 289.74 |
| 25 | 100 | 52.77 | 0% | 445.69 | 622.05 | 637.27 |
| 50 | 200 | 87.63 | 0% | 567.25 | 675.01 | 690.08 |
