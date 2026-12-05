# Biometric Retry BullMQ Migration

- Added `stopBiometricRetryScheduler()` to `backend/src/services/biometricDeviceSyncService.js`.
- Scheduled passes run via `sched-biometric-retry` on `biometric-retry` (concurrency 4, limiter 20/sec).
