# CPU Profiling & Hotspot Analysis

1. `financeService.computeFinanceSummary` -> `ensureLegacyInvoicesSynced()` caused **31.6s** cold-dashboard spikes.
2. `bcryptjs` main-thread hashing caused **330.04 ms** event-loop lag at `c=5` logins and **1,963.49 ms** p95 on concurrent `/api/admin/clients`.
3. `computeFinanceSummary` ran 14+ full-doc `find()` + N+1 per-branch queries.
