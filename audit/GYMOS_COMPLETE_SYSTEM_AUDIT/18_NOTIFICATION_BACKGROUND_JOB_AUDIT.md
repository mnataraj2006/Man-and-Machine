# Notification Background Job Audit

The API starts SMS, biometric retry, membership expiry, SaaS renewal and outbox workers at listen time. Outbox claims are leased with findOneAndUpdate. Startup supplies no handlers, and missing handlers complete the event. A synthetic payment event reproduced that outcome. Membership payment communication also has a separate immediate path; this audit did not observe a real notification being lost or delivered.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| JOB-001 | P1 | Outbox worker completes payment events without a handler | backend/src/services/outboxService.js:86 |
