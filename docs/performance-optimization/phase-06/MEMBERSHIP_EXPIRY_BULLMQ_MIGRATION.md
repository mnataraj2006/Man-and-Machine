# Membership Expiry BullMQ Migration

- Added `stopMembershipExpiryScheduler()` to `backend/src/services/membershipEligibilityService.js`.
- Runs via `sched-membership-expiry` on `membership-expiry` (concurrency 2, lockDuration 120s).
