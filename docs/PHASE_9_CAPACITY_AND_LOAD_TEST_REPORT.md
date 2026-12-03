# Man & Machine — Phase 9 Capacity & Load Test Report

- **Acceptable Operating Capacity (p95 <= 500 ms, < 1% errors)**: **10 concurrent active users** on local 4-core i3-10110U + `MongoMemoryServer` (`42.17 RPS`, `p95 = 289.03 ms`, `0%` errors).
- **Zero-Error Sustained Throughput**: **50 concurrent users** (`87.63 RPS`, `p95 = 675.01 ms`, `0%` errors).
- **Primary Bottleneck**: Local CPU/MongoDB single-node query execution & bcrypt/JWT/ALS per-request overhead at higher concurrency.
