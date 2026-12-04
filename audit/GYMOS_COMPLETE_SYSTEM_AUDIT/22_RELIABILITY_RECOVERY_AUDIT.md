# Reliability Recovery Audit

The bridge restart test recovered queued and stuck events from local storage. The onboarding integration suite passed rollback after partial failure. The outbox worker and usage reconciliation each contain an observed or source-confirmed path where a failed operation is presented as successful work. Restore of tenant documents, indexes, uploaded media and bridge state as a consistent system remains unverified.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| JOB-001 | P1 | Outbox worker completes payment events without a handler | backend/src/services/outboxService.js:86 |
| SUB-001 | P2 | Integration usage is understated after a count error | backend/src/services/saasUsageEntitlementService.js:448 |
