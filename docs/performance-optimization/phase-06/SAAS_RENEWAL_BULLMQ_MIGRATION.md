# SaaS Renewal BullMQ Migration

- Added `stopSaasRenewalScheduler()` to `backend/src/services/saasRenewalSchedulerService.js`.
- Runs via `sched-saas-renewal` on `saas-renewal` (concurrency 2, lockDuration 120s).
