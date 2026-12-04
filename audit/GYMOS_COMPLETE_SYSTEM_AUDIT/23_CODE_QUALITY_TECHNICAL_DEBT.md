# Code Quality Technical Debt

Legacy dependencies with operational effects include city-based seeding and preview selection, global CMS uniqueness, and the branded default content in WebsiteContent.js:4–67. Tenant ownership and data migration matter more than package renaming. The drift between seed configuration and test fixtures reduces regression coverage each time a test exits at its first assertion.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| FLOW-001 | P2 | Membership preview chooses a legacy gym | backend/src/server.js:195 |
| DB-001 | P1 | Website content singleton prevents independent tenant configuration | backend/src/models/WebsiteContent.js:92 |
| DB-002 | P1 | API startup seeds legacy branches without tenant ownership | backend/src/config/seedBranches.js:39 |
| TEST-001 | P2 | Public registration acceptance fixture assumes retired plans | backend/test-public-registration-entitlements-e2e.js:32 |
| TEST-002 | P2 | Billing acceptance fixture omits feature prerequisites | backend/test-phase-6-saas-billing-e2e.js:173 |
