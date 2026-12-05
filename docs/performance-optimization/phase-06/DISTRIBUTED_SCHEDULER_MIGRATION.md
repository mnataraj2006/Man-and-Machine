# Distributed Scheduler Migration

Implemented in `backend/src/jobs/schedulers/registerSchedulers.js` using BullMQ v6 `Queue.upsertJobScheduler`:
- `sched-sms-pass` -> `sms-scheduler` (every 3,600,000 ms)
- `sched-biometric-retry` -> `biometric-retry` (every 300,000 ms)
- `sched-membership-expiry` -> `membership-expiry` (every 3,600,000 ms)
- `sched-saas-renewal` -> `saas-renewal` (every 3,600,000 ms)
- `sched-outbox-relay` -> `outbox-events` (every 30,000 ms)

Multi-instance integration tests verified that only one job fires per interval when multiple scheduler/worker processes register concurrently.
