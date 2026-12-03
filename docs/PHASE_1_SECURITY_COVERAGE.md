# Man & Machine — Phase 1 Endpoint & Data Access Security Coverage

This matrix reflects the **actual route definitions, middleware stacks, and ALS/controller tenant guards** verified in `backend/src/server.js` and `backend/src/routes/*.js` after Phase 1 remediation.

---

## 1. Global Application Middleware (`backend/src/server.js`)

- **CORS**: Explicit origin allowlist (`ALLOWED_ORIGINS` / `FRONTEND_URL` / `CLIENT_URL`); wildcard `*.vercel.app` previews disabled in production unless `ALLOW_VERCEL_PREVIEWS === 'true'`.
- **Body Parsing & NoSQL Injection Sanitization**: `express.json({ limit: '1mb' })` + recursive key sanitizer stripping `$`-prefixed operators and `__proto__`/`constructor`/`prototype` pollution keys on `req.body`, `req.query`, and `req.params`.
- **Authentication (`protect`)**: Verifies `HS256` JWT signature, `tokenVersion`, and `RevokedToken` `jti` blacklist; rejects non-platform users missing `tenantId` (`403`); binds `AsyncLocalStorage` tenant context (`runWithTenantRequestContext`).
- **Database Layer (`tenantPlugin.js`)**: Active ALS `pre` hooks on `find`, `findOne`, `countDocuments`, `exists`, `distinct`, `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `deleteOne`, `deleteMany`, `findOneAndDelete`, `aggregate`, `save`, and `insertMany` enforce `ctx.tenantId` scoping and block `$ne`/`$in` operator bypasses and `tenantId` mutation.

---

## 2. Route Group Security Matrix

| Mount Prefix | Route File | Auth Middleware | Role / Permission Guard | Feature / Entitlement Guard | Tenant Isolation Mechanism | Verification Status |
|---|---|---|---|---|---|---|
| `/api/health`, `/api/health/ready` | `server.js` | Public | None | None | Non-tenant health probes | Verified (`test-phase-9`, Playwright) |
| `/api/membership-plans/available`, `/api/public/trainers`, `/api/public/gallery`, `/api/public/website-content`, `/api/public/stats` | `server.js` | Public | None | None | Public landing storefront data (no PII/secrets) | Verified (`api-and-security.spec.ts`) |
| `/api/branches` | `branchRoutes.js` | Public (`GET /`) | None | None | Public branch listing | Verified (`api-and-security.spec.ts`) |
| `/api/auth/*` (`/register`, `/signup`, `/register-gym`, `/login`, `/logout`, `/activate/:token`, `/forgot-password`, `/reset-password/:token`, `/tenant/:slug`) | `authRoutes.js` | Public (rate-limited on login/reset/register-gym); `GET /me` uses `protect`; `POST /logout` revokes `jti` | Role-checked on login/activation | N/A | Tenant slug resolution + `assertSameTenant` on tenant-bound login/signup; `User.password` `select: false` | Verified (`test-phase-1-security-remediation-e2e.js`, `test-phase-3-onboarding-e2e.js`, `api-and-security.spec.ts`) |
| `/api/admin/*` | `adminRoutes.js` | `protect` | `authorize('ADMIN')` | `TRAINER_MANAGEMENT` on `/trainers`, `/trainer-bookings`; `ADVANCED_REPORTS` on `/reports` | `protect` ALS + `tenantFilter` + `assertBranchBelongsToTenant` + `assertAdminBranchAccess` | Verified (`test-phase-1-security-remediation-e2e.js`, `test-multi-tenant-isolation-e2e.js`, `test-phase-9`) |
| `/api/admin/finance/*` | `financeRoutes.js` | `protect` | `authorize('ADMIN')` | `requireFeature('FINANCIAL_ANALYTICS')` | `protect` ALS + `assertSameTenant` | Verified (`test-phase-9`, `test-multi-tenant-security-audit-e2e.js`) |
| `/api/admin/employees/*` | `employeeRoutes.js` | `protect` (via `adminRoutes`) | `authorize('ADMIN')` | `requireFeature('EMPLOYEE_MANAGEMENT')` | `protect` ALS + `tenantFilter` | Static + `test-phase-9` |
| `/api/admin/website/*` | `websiteAdminRoutes.js` | `protect` | `authorize('ADMIN')` | None | `protect` ALS | Static inspection |
| `/api/admin/sms/*`, `/api/admin/communications/*` | `smsRoutes.js` | `protect` (via `adminRoutes`) | `authorize('ADMIN')` | None | `protect` ALS + `runWithSystemTenantContext` in `smsSchedulerService` | Verified (`smsRoutes` + `smsSchedulerService.js` fix) |
| `/api/client/*` | `clientRoutes.js` | `protect` | `authorize('CLIENT', 'ADMIN')` (`CLIENT`-only on biometric consent) | None | `protect` ALS + `req.user._id` / `ClientProfile` ownership | Verified (`test-multi-tenant-isolation-e2e.js`, `api-and-security.spec.ts`) |
| `/api/trainer/*` | `trainerRoutes.js` | `protect` | `authorize('TRAINER', 'ADMIN')` | None | `protect` ALS + trainer-client assignment checks + `select('+password')` on `changePassword` | Verified (`test-phase-1-security-remediation-e2e.js`) |
| `/api/reports/*` | `reportRoutes.js` | `protect` | `authorize('ADMIN')` (`/trainers` allows `TRAINER`) | `requireFeature('ADVANCED_REPORTS')` | `protect` ALS + tenant-scoped aggregations | Verified (`test-phase-1-security-remediation-e2e.js`) |
| `/api/settings/*` | `settingsRoutes.js` | `protect` | User-scoped (`/`); `authorize('ADMIN')` on `/value-configuration*` | None | `protect` ALS + `req.user._id` | Verified (`api-and-security.spec.ts`) |
| `/api/biometric/platform/fleet` | `biometricRoutes.js` | `protect` | `requirePlatformPermission('VIEW_DEVICE_FLEET')` | N/A | `runWithPlatformContext` | Static + `test-phase-7` |
| `/api/biometric/*` | `biometricRoutes.js` | `protect` | `authorize('ADMIN')` | `requireFeature('BIOMETRIC_INTEGRATION')` | `protect` ALS + `tenantFilter` on devices, enrollments, access controllers | Verified (`test-phase-9`, `test-multi-tenant-isolation-e2e.js`, `biometric-integration.spec.ts`) |
| `/api/billing/webhook`, `/api/billing/plans`, `/api/billing/public/register/*` | `saasBillingRoutes.js` | Public (`publicRegLimiter` on public registration; HMAC signature on `/webhook`) | None | N/A | Signature verified before `COMPLETED` check; `PROCESSING` -> `COMPLETED` / `RECOVERY_REQUIRED` | Verified (`test-phase-1-security-remediation-e2e.js`, `test-public-registration-entitlements-e2e.js`, `landing-and-registration.spec.ts`) |
| `/api/billing/*` (tenant checkout/overview/invoices) | `saasBillingRoutes.js` | `protect` | `authorize('ADMIN')` | N/A | `protect` ALS + `req.user.tenantId` | Verified (`test-phase-6-saas-billing-e2e.js`, `test-phase-9`) |
| `/api/billing/platform/*` | `saasBillingRoutes.js` | `protect` | `requirePlatformPermission(...)` | N/A | `runWithPlatformContext` | Verified (`test-platform-owner-control-e2e.js`) |
| `/api/platform/auth/login` | `platformRoutes.js` | Public (`platformLoginLimiter`) | Platform roles verified in controller | N/A | Platform-level | Verified (`test-phase-7`, `connectivity-regression.spec.ts`) |
| `/api/platform/*` | `platformRoutes.js` | `protect` | `requirePlatformPermission(...)` | N/A | `runWithPlatformContext(req.user, next)` + immutable `PlatformAuditLog` | Verified (`test-phase-1-security-remediation-e2e.js`, `test-phase-7`, `test-platform-owner-control-e2e.js`) |
| `/api/support/*` | `supportRoutes.js` | `protect` | `authorize('ADMIN')` | None | `protect` ALS + `tenantId` | Verified (`test-phase-7`) |
| `/iclock/*` | `admsRoutes.js` | `verifyAdmsAuth` (HMAC/bridge credential + `isBridgeAuthorizedForDevice`) | Device/Bridge auth | N/A | `runWithSystemTenantContext(device.tenantId, ...)` | Verified (`test-phase-9`, `ManAndMachine-ADMS-Bridge` 25/25 tests) |
| `/api/whatsapp/webhook` | `whatsappRoutes.js` | Public (Meta webhook verification/rate-limited) | None | N/A | Webhook payload | Static inspection |
| `/api/whatsapp/*` | `whatsappRoutes.js` | `protect` | `authorize('ADMIN')` | `requireFeature('WHATSAPP_NOTIFICATIONS')` | `protect` ALS | Static inspection |
| `/api/webhooks/communications/*` | `webhookRoutes.js` | Public (HMAC-SHA256 provider signature) | None | N/A | Delivery receipt update | Static inspection |
