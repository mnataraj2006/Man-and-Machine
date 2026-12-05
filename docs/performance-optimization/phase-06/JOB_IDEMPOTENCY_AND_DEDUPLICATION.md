# Job Idempotency & Deduplication

- Outbox jobs use deterministic `jobId: outbox-${doc._id}`.
- Schedulers use idempotent `upsertJobScheduler(schedulerId, ...)`.
- Pre-send renewal reminders and biometric commands perform state checks before side effects.
