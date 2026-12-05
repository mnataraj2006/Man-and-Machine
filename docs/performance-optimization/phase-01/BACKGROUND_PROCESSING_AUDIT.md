# Background Processing Audit

`backend/src/server.js` starts 5 in-process schedulers alongside HTTP traffic:
1. `startSmsScheduler`
2. `startBiometricRetryScheduler`
3. `startMembershipExpiryScheduler`
4. `startSaasRenewalScheduler`
5. `startOutboxWorker`

**Risk**: Scaling the API horizontally beyond 1 instance without distributed locks/BullMQ will cause duplicate job execution.
