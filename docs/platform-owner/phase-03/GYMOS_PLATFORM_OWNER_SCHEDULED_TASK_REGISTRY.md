# GymOS — Scheduled Task Registry (Phase 3B / PO-41)

Registered tasks combine `RECURRING_SCHEDULES` from `backend/src/jobs/schedulers/registerSchedulers.js` with Phase 3 allowlisted manual tasks:

1. `tenant-export-expiry` — Hourly cleanup marking expired tenant export archives as `EXPIRED`.
2. `dunning-follow-up` — Daily failed-payment follow-up evaluation (supports dry-run; excludes sandbox subscriptions).
3. `financial-reconciliation-scan` — Daily read-only discrepancy scan across payments, invoices, and coupons.

No arbitrary shell or JavaScript execution is permitted. Manual task execution requires `SCHEDULED_TASK_RUN` step-up authentication and durable audit logging.
