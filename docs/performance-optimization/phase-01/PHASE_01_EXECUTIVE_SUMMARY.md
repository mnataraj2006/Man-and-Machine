# GymOS — Phase 1 Executive Summary

- **Commit**: `468f882`
- **Audit Mode**: Read-only codebase inspection + isolated localhost benchmark (`MongoMemoryReplSet 7.0.14`, 10 gyms, 5,000 members, 20 devices) + Playwright Chromium browser baseline.
- **Production DB Untouched**: Yes (`man_and_machine` was never accessed).
- **Verdict**: **SIGNIFICANT OPTIMIZATION REQUIRED**

## Key Findings
1. **Unbounded `getClients` Query (P0)**: `backend/src/controllers/adminController.js:971-975` ignores `?limit=25` for walk-in queries, returning **2.84 MB** payloads at **8,891.14 ms p95** and **1.24 rps** under 10 concurrent users.
2. **Heavy `getClientMemberships` Payload (P0)**: `GET /api/admin/memberships` averages **702.9 KB** and **2,130.86 ms p95** at `c=10`.
3. **4x DB Queries per Auth Request (P1)**: `authMiddleware.protect` runs `RevokedToken.exists`, `User.findById`, and 2 `.populate()` queries without `.lean()` on every authenticated API call.
4. **MongoDB Rate-Limiter Write Amplification (P1)**: `rateLimitMiddleware.js` performs 2 MongoDB ops (`deleteOne` + `findOneAndUpdate`) per rate-limited request.
5. **Blocking Sort on Active Membership Expiry (P1)**: `Membership` expiry query examines 500 docs for 20 returned with `hasBlockingSort: true` (40 ms).
6. **Event-Loop Blocking on Login (P1)**: `bcryptjs` saturates the 2-core CPU at `c=5` (**3,176.23 ms p95**, **660.08 ms** event-loop lag p95).
7. **Pre-existing Test Regression (P1)**: `npm run test:renewal` fails at `membershipRenewal.test.js:303` with HTTP `409 Duplicate record`.
