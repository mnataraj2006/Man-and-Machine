# Application Security Audit

The confirmed issue with the broadest public exposure is the trainer directory: staff are selected by role and active account status alone. The same handler substitutes experience and rating defaults. Platform middleware and signed webhook verification exist. Deployed proxy identity, key rotation, storage permissions and real account data remain outside the evidence.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| TENANT-001 | P1 | Public trainer directory ignores tenant publication eligibility | backend/src/server.js:252 |
| AUTH-001 | P1 | Gym owner billing permission is denied by the billing router | backend/src/routes/saasBillingRoutes.js:38 |
| SEC-001 | P2 | Auth throttling depends on process state and forwarded client identity | backend/src/middleware/rateLimitMiddleware.js:11 |
| AUTH-002 | P1 | MFA replacement deactivates the existing factor before confirmation | backend/src/controllers/authController.js:521 |
| SEC-002 | P1 | TOTP seed is persisted without application-level encryption | backend/src/controllers/authController.js:519 |
