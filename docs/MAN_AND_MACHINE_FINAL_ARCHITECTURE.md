# MAN & MACHINE — FINAL MULTI-TENANT SAAS ARCHITECTURE

This document captures the verified runtime architecture of Man & Machine after Phase 10 integration hardening.

---

## 1. High-Level System Topology

```mermaid
flowchart TB
    Browser["Web Portals (React + Vite)\nPublic / Admin / Client / Trainer / Platform"] -->|"HTTPS JSON + JWT"| API["Express 5 API + Socket.IO\n(backend/src/server.js)"]
    Device["eSSL X2008 Terminal\n(LAN TCP/HTTP ADMS)"] -->|"LAN /iclock/*"| Bridge["Windows ADMS Bridge\n(ManAndMachine-ADMS-Bridge)"]
    Bridge -->|"HTTPS Batched Forward + SQLite Queue"| API
    API -->|"Mongoose 9 + Replica-Set Tx"| Atlas["MongoDB Atlas Replica Set\n(70 Models, Tenant-Isolated)"]
    API -->|"HMAC Razorpay Checkout/Webhook"| Razorpay["Razorpay Billing"]
    API -->|"OutboxWorker + SMTP/WhatsApp/SMS"| Comms["Transactional Communications"]
    API -->|"Encrypted SHA-256 Backups"| S3["S3 Backup Target"]
```

---

## 2. Backend Layer Architecture (`backend/src`)

- **Entry & Lifecycle ([server.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/server.js))**:
  - Validates environment security (`validateEnvironment` in [envValidator.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/config/envValidator.js)) so staging/production fail fast if `JWT_SECRET` is weak/default, `MONGODB_URI` is local/missing, or live Razorpay keys are incomplete.
  - Exposes `/api/health` and `/api/health/ready` readiness probes.
  - Mounts **18** domain route files covering **383** endpoints (`auth`, `branches`, `client`, `admin`, `admin/employees`, `admin/finance`, `admin/sms`, `admin/website`, `trainer`, `settings`, `reports`, `biometric`, `billing`, `platform`, `support`, `iclock`, `whatsapp`, `webhooks/communications`).
  - Runs background schedulers including the durable `startOutboxWorker()` polling loop, with graceful `stopOutboxWorker()` termination on shutdown.
  - Forwards application string error codes (`typeof err.code === 'string'`) such as `MFA_REQUIRED` and `IDEMPOTENCY_KEY_CONFLICT` from centralized Express error middleware.

- **Security, Identity & RBAC**:
  - `protect` middleware ([authMiddleware.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/middleware/authMiddleware.js)) verifies JWT session state, per-session token invalidation, tenant isolation (`tenantContext.js`), and attaches `req.customRole` when `user.customRoleId` is configured.
  - **Tenant RBAC** ([tenantPermissions.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/utils/tenantPermissions.js)): 36 granular permissions across `GYM_OWNER`, `ADMIN`, `GYM_ADMIN`, `BRANCH_MANAGER`, `RECEPTIONIST`, `ACCOUNTANT`, `TRAINER`, `EMPLOYEE`, and `CLIENT`, plus per-tenant `CustomRole` overrides and branch scoping.
  - **Platform RBAC** ([platformPermissions.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/utils/platformPermissions.js)): 16 permissions partitioned across `PLATFORM_OWNER`, `PLATFORM_ADMIN`, `PLATFORM_SUPPORT`, `PLATFORM_FINANCE`, and `PLATFORM_TECHNICAL_SUPPORT` using AsyncLocalStorage platform context.
  - **TOTP MFA** ([totpMfa.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/utils/totpMfa.js)): `/api/auth/mfa/enroll`, `/api/auth/mfa/verify`, enforced TOTP verification on `/api/auth/login`, and single-use hashed recovery codes.

- **Financial Integrity & SaaS Billing**:
  - All monetary arithmetic uses integer paise ([money.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/utils/money.js)).
  - Multi-document mutations use `runStrictTransaction` and production fail-closed `runWithOptionalTransaction` ([membershipSync.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/utils/membershipSync.js)).
  - Operations use `executeIdempotentOperation` + `IdempotencyRecord`, immutable `logFinancialAudit` entries, `RefundRecord`, and atomic `OutboxEvent` emission (e.g., `recordInvoicePayment` -> `PAYMENT_CONFIRMED`).
  - SaaS subscriptions lock terms inside `SaasSubscription.planSnapshot` at trial/activation and keep `SaasPayment`/`SaasInvoice` strictly separated from gym-member `Payment`/`Invoice` collections.

---

## 3. Frontend Architecture (`frontend/src`)

- **71** lazy-loaded page modules partitioned cleanly via [App.jsx](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/frontend/src/App.jsx) into Public, Admin (`/admin/*`), Client (`/client/*`), Trainer (`/trainer/*`), and Platform Owner Control Center (`/platform/*`) experiences.
- Strict role segmentation enforced in [auth.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/frontend/src/services/auth.js) and `App.jsx`: `EMPLOYEE` staff cannot cross into `/trainer/*`.
- Production bundle built via Vite 9.89s code splitting cleanly per portal.

---

## 4. Biometric & Infrastructure Subsystems

- **ADMS Bridge (`ManAndMachine-ADMS-Bridge`)**: Windows Node service hosting local ADMS HTTP listener (`/iclock/cdata`, `/iclock/getrequest`, `/iclock/devicecmd`), SQLite durable event queue (`schema_migrations`), exponential retry manager, and localhost monitoring dashboard (25/25 unit tests passing).
- **Infrastructure & CI/CD**: AWS ECS Fargate + ALB + KMS + CloudWatch CloudFormation template ([cloudformation-ecs-fargate.yaml](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/infra/aws/cloudformation-ecs-fargate.yaml)) and GitHub Actions CI/CD & Playwright QA workflows ([ci-cd.yml](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/.github/workflows/ci-cd.yml), [playwright-qa.yml](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/.github/workflows/playwright-qa.yml)).
