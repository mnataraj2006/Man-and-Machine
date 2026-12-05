# High Backlog Drain & API Isolation

From `raw_phase6_benchmark.json`:
- Enqueued `1000` jobs in `173.93 ms` (`5749.44 jobs/sec`).
- Drained `1000` jobs in `39597.83 ms` (`25.25 jobs/sec` under `25/sec` rate limiter).
- Concurrent API p95 latency during backlog drain: `140.06 ms`, `0` errors.
