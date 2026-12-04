# Public Registration Audit

Signup.jsx exposes separate Register Your Gym and Join Your Gym buttons. RegisterMember.jsx calls getPublicGyms and requestMemberActivation. The dynamic entitlement suite verified eligibility and branch checks. In the isolated registration variant, quote, pending record, retry, signature rejection and idempotent provisioning passed. The legacy membership preview still defaults to a named city.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| FLOW-001 | P2 | Membership preview chooses a legacy gym | backend/src/server.js:195 |
| DB-002 | P1 | API startup seeds legacy branches without tenant ownership | backend/src/config/seedBranches.js:39 |
| TEST-001 | P2 | Public registration acceptance fixture assumes retired plans | backend/test-public-registration-entitlements-e2e.js:32 |
| FLOW-002 | P1 | Two public provisioning flows disagree about subscription activation | backend/src/controllers/authController.js:461 |
