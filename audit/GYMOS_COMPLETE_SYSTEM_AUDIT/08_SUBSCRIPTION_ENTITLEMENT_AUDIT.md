# Subscription Entitlement Audit

Basic seeds operational capabilities. Premium adds CLIENT_LOGIN, CLIENT_PORTAL and CLIENT_SELF_REGISTRATION. The seed uses $setOnInsert. The entitlement service resolves subscription status, policy, feature dependencies, global disablement, tenant overrides and limits. The dynamic suite passed plan editing, supported-feature validation, existing-client activation, downgrade denial and concurrent trainer quota checks. Other quota boundaries and multiple processes remain unverified.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| SUB-001 | P2 | Integration usage is understated after a count error | backend/src/services/saasUsageEntitlementService.js:448 |
| SUB-002 | P2 | Empty grandfathered feature list falls back to current plan | backend/src/services/saasUsageEntitlementService.js:642 |
| PERF-001 | P2 | Entitlement invalidation is local to one API process | backend/src/services/saasUsageEntitlementService.js:322 |
