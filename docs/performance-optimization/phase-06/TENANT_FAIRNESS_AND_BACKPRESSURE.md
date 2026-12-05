# Tenant Fairness & Backpressure

- `backend/src/middleware/tenantConcurrencyGuard.js` upgraded to atomic Redis `INCR`/`DECR` across API instances with local `Map` fallback.
- Benchmark `tenantFairness`: noisy tenant (`c=10`, p95 `248.37 ms`) alongside normal tenant (`c=5`, p95 `364.11 ms`, `0` errors).
