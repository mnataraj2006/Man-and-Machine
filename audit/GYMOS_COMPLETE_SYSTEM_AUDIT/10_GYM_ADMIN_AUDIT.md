# Gym Admin Audit

Admin routes cover onboarding, branches, client profiles, memberships, payments, finance, devices, employees and website management. Selected onboarding tests verified branch creation, optional steps, completion and rollback. Permission, index and delivery defects affect otherwise connected pages.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| DB-001 | P1 | Website content singleton prevents independent tenant configuration | backend/src/models/WebsiteContent.js:92 |
| DB-002 | P1 | API startup seeds legacy branches without tenant ownership | backend/src/config/seedBranches.js:39 |
| AUTH-001 | P1 | Gym owner billing permission is denied by the billing router | backend/src/routes/saasBillingRoutes.js:38 |
| JOB-001 | P1 | Outbox worker completes payment events without a handler | backend/src/services/outboxService.js:86 |
