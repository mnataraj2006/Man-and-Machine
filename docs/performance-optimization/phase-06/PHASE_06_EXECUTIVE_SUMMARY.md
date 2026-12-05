# GymOS Phase 6 — Executive Summary

## Objective
Move scheduled and heavy background workloads out of the main Express HTTP API process into durable **BullMQ (v6.7.12)** queues backed by Redis, enabling independent `api`, `worker`, and `scheduler` process roles without breaking membership, financial, or biometric correctness.

## Key Outcomes
- **7 BullMQ Queues** implemented with per-queue concurrency, rate limiters, exponential backoff + jitter, and Dead-Letter Queue (DLQ) retention.
- **5 Distributed Schedulers** migrated from local `setInterval` timers to idempotent `Queue.upsertJobScheduler(...)`.
- **Process Separation**: Separate entrypoints (`apiOnly.js`, `worker.js`, `scheduler.js`, `server.js`) controlled by `PROCESS_ROLE` and `BACKGROUND_PROCESSING_MODE`.
- **Measured Performance**:
  - Login burst `c=5` p95: `823.68 ms` -> `412.71 ms` (**-49.90%**)
  - Client list `c=10` p95: `307.89 ms` -> `236.31 ms` (**-23.25%**)
  - Client list `c=25` p95: `540.00 ms` -> `397.20 ms` (**-26.44%**)
  - Warm dashboard `c=10` p95: `177.31 ms` -> `91.74 ms` (**-48.26%**)
  - 1,000-job BullMQ backlog drained at `25.25 jobs/sec` while API p95 stayed `140.06 ms` (event-loop p95 lag `31.49 ms`).
