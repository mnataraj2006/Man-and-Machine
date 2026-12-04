# Prioritized Remediation Roadmap

## 1. Tenant data and public publication

Resolve legacy record ownership and index migration before enabling tenant CMS. Rehearse with two independent gyms and an existing single-gym dataset.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| TENANT-001 | P1 | Public trainer directory ignores tenant publication eligibility | backend/src/server.js:252 |
| FLOW-001 | P2 | Membership preview chooses a legacy gym | backend/src/server.js:195 |
| UI-001 | P2 | Public trainer response invents experience and ratings | backend/src/server.js:270 |
| DB-001 | P1 | Website content singleton prevents independent tenant configuration | backend/src/models/WebsiteContent.js:92 |
| DB-002 | P1 | API startup seeds legacy branches without tenant ownership | backend/src/config/seedBranches.js:39 |

## 2. Billing access, caches and limits

Test the permission contract, empty snapshots and failed counters. Exercise revocation and ingress controls across two API processes.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| AUTH-001 | P1 | Gym owner billing permission is denied by the billing router | backend/src/routes/saasBillingRoutes.js:38 |
| SUB-001 | P2 | Integration usage is understated after a count error | backend/src/services/saasUsageEntitlementService.js:448 |
| SUB-002 | P2 | Empty grandfathered feature list falls back to current plan | backend/src/services/saasUsageEntitlementService.js:642 |
| PERF-001 | P2 | Entitlement invalidation is local to one API process | backend/src/services/saasUsageEntitlementService.js:322 |
| SEC-001 | P2 | Auth throttling depends on process state and forwarded client identity | backend/src/middleware/rateLimitMiddleware.js:11 |
| AUTH-002 | P1 | MFA replacement deactivates the existing factor before confirmation | backend/src/controllers/authController.js:521 |
| SEC-002 | P1 | TOTP seed is persisted without application-level encryption | backend/src/controllers/authController.js:519 |
| FLOW-002 | P1 | Two public provisioning flows disagree about subscription activation | backend/src/controllers/authController.js:461 |

## 3. Financial event recovery

Require a handled effect, retry, visible dead letter and successful replay. Reconcile invoice, payment and event records after a worker restart.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| JOB-001 | P1 | Outbox worker completes payment events without a handler | backend/src/services/outboxService.js:86 |

## 4. Acceptance fixtures and public usability

Require both original billing suites to complete using the current registry. Verify the gym search label across keyboard and screen-reader interaction.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| TEST-001 | P2 | Public registration acceptance fixture assumes retired plans | backend/test-public-registration-entitlements-e2e.js:32 |
| TEST-002 | P2 | Billing acceptance fixture omits feature prerequisites | backend/test-phase-6-saas-billing-e2e.js:173 |
| TEST-003 | P1 | Legacy integration scripts inherit the configured database | backend/test-membership-purchase-e2e.js:24 |
| UI-002 | P3 | Gym search lacks a persistent input label | frontend/src/pages/RegisterMember.jsx:299 |

Finish with witnessed hardware acceptance, a timed restore, authenticated portal walkthroughs and independent verification of each closed finding.
