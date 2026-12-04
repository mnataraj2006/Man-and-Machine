# Authentication Audit

protect verifies HS256, reloads the user, resolves tenant ownership, compares token versions and checks account and tenant status. The identity suite passed four groups including role separation, branch scope, invitations and TOTP primitives. MFA enrollment and challenge enforcement for every privileged login remain unverified. Revocation across sockets and all alternative authentication entry points remains open.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| SEC-001 | P2 | Auth throttling depends on process state and forwarded client identity | backend/src/middleware/rateLimitMiddleware.js:11 |
| AUTH-002 | P1 | MFA replacement deactivates the existing factor before confirmation | backend/src/controllers/authController.js:521 |
| SEC-002 | P1 | TOTP seed is persisted without application-level encryption | backend/src/controllers/authController.js:519 |
