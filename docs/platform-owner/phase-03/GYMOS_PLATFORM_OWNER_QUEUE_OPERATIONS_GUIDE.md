# GymOS — Queue Operations Guide (Phase 3B / PO-40)

Queues are discovered dynamically from `QUEUE_NAMES` and `QUEUE_POLICIES` in `backend/src/jobs/queueConfig.js`.

## Risk Classification

- **Routine (pause allowed):** `sms-scheduler`, `notifications`, `maintenance`, `migration`
- **Protected (routine pause blocked — `403`):** `biometric-retry` (`BIOMETRIC`), `membership-expiry` (`BUSINESS_CRITICAL`), `saas-renewal` (`FINANCIAL`), `outbox-events` (`OUTBOX`).

## Safety Semantics

- Pausing a queue stops waiting jobs from starting; active jobs continue running.
- Financial queues (`saas-renewal`) refuse blind failed-job retries (`403`).
- All pause, resume, and retry actions require `MANAGE_PLATFORM_SETTINGS`, step-up authentication (`QUEUE_PAUSE_RESUME`, `FAILED_JOB_RETRY`), and durable audit logging.
