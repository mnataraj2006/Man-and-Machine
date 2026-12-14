# API SECURITY MATRIX

This matrix covers all 18 backend route modules and inline routes in `backend/src/server.js`.

| Mount / File | Auth Mechanism | Authorization / Tenant Scope | Rate Limiting | Findings & Status |
|---|---|---|---|---|
| `server.js` (`/api/health`, `/api/health/ready`, `/`) | Public | Health & release metadata | None | Verified (no sensitive data exposed) |
| `server.js` (`/api/membership-plans/available`, `/api/public/trainers`, `/api/public/stats`) | Public | Active & publicly listed tenants only | None | Verified |
| `server.js` (`/uploads`) | Public (`express.static`) | Non-guessable `.webp` filenames | None | P3: Public static dir (see Remaining Risks) |
| `/api/auth` (`authRoutes.js`) | Public (login/register/reset) + `protect` (`/me`, `/mfa/*`) | `role: 'CLIENT'` locked on `/register`; `protect` on MFA | `loginLimiter` (30/15m), `resetLimiter` (20/15m), **`registerLimiter` (25/15m, added)**, **`mfaLimiter` (15/15m, added)** | Hardened |
| `/api/branches` (`branchRoutes.js`) | Public | Requires `tenantSlug`, returns active branches for that tenant only | **`publicBranchLimiter` (120/min, added)** | Hardened |
| `/api/admin` (`adminRoutes.js`) | `protect` (router-level) | `authorizeTenantAdminPortal(...)` + **`requireTenantPermission(...)` added to destructive/config/payment/trainer/login-reset routes** | **`adminPasswordLimiter` (15/15m), `adminExportLimiter` (20/15m) added**; `createTenantConcurrencyGuard` on `/reports` | Hardened (BFLA fixed) |
| `/api/admin/finance` (`financeRoutes.js`) | Inherited `protect` + `authorizeTenantAdminPortal` | `requireFeature('FINANCIAL_ANALYTICS')` + **`requireTenantPermission` enforced on all summary, invoice, payment, receipt, cash-approval, collection, expense & config routes** | None | Hardened (BFLA fixed) |
| `/api/admin/employees` (`employeeRoutes.js`) | Inherited `protect` + `authorizeTenantAdminPortal` | `requireFeature('EMPLOYEE_MANAGEMENT')` + `requireTenantPermission('employees.read' / 'employees.manage')` | None | Verified |
| `/api/admin/sms` & `/communications` (`smsRoutes.js`) | Inherited `protect` + `authorizeTenantAdminPortal` | **`requireTenantPermission('settings.manage')` added** to settings/templates/logs/test routes | **`commsActionLimiter` (20/min) added** to `/test`, `/email/send-test`, `/email/test-connection`, `/scheduler/run` | Hardened |
| `/api/client` (`clientRoutes.js`) | `protect` (router-level) | `authorize('CLIENT', 'ADMIN')` + `CLIENT_LOGIN` + `CLIENT_PORTAL` + per-module features + **`requireFeature('BIOMETRIC_INTEGRATION')` added to `/biometric/capture`** | `clientBioLimiter` (30/m), `clientCaptureLimiter` (10/m), **`clientPasswordLimiter` (15/15m) added** | Hardened |
| `/api/trainer` (`trainerRoutes.js`) | `protect` (router-level) | `authorize('TRAINER', 'ADMIN')` + `requireFeature('TRAINER_MANAGEMENT')` | **`trainerPasswordLimiter` (15/15m) added** | Hardened |
| `/api/settings` (`settingsRoutes.js`) | `protect` (router-level) | `authorize(...)` + `requireTenantPermission('settings.manage')` on value-configuration | None | Verified |
| `/api/reports` (`reportRoutes.js`) | `protect` (router-level) | `requireFeature('ADVANCED_REPORTS')` + `authorize(...)` + `requireTenantPermission(...)` | None | Verified |
| `/api/biometric` (`biometricRoutes.js`) | `protect` (router-level) | `requirePlatformPermission('VIEW_DEVICE_FLEET')` on `/platform/fleet`; `authorize('GYM_OWNER','GYM_ADMIN','ADMIN')` + `BIOMETRIC_INTEGRATION` on tenant routes | `120/min` router-level | Verified |
| `/api/bridge` (`bridgeRoutes.js`) | Pairing code (`/pair`) + `requireBridgeAuth` (`x-adms-secret` / `Bearer`) | `BridgeRegistration` SHA-256 lookup + `ACTIVE` tenant + `BIOMETRIC_INTEGRATION` | `pairingLimiter` (10/15m), `bridgeApiLimiter` (120/m) | Verified |
| `/iclock` (`admsRoutes.js`) | `verifyAdmsAuth` (`x-adms-secret` vs `ADMS_SHARED_SECRET` / `BridgeRegistration` / `Tenant.config.admsBridgeKey`) | `isBridgeAuthorizedForDevice` (**now enforced BEFORE `handleAdmsHeartbeat` on all routes**); `req.ip` allowlist | `3000/min` router-level | Hardened (P1 overwrite fixed) |
| `/api/billing` (`saasBillingRoutes.js`) | Signed webhook (`/webhook`), Public (`/plans`, `/public/register/*`), `protect` (tenant & platform) | `requireTenantPermission('subscription.manage')` on tenant billing; `requirePlatformPermission(...)` on platform billing | `publicRegLimiter` (60/15m), `sandboxCompleteLimiter` (15/15m), `120/min` authenticated | Verified |
| `/api/platform` (`platformRoutes.js`) | `POST /auth/login` + `protect` (router-level) | `requirePlatformPermission(...)` on every route | `platformLoginLimiter` (25/15m), `150/min` authenticated | Verified |
| `/api/support` (`supportRoutes.js`) | `protect` (router-level) | `authorize('GYM_OWNER', 'GYM_ADMIN', 'ADMIN', ...)` + `tenantId` scoping | None | Verified |
| `/api/migration` (`migrationRoutes.js`) | `protect` (router-level) | `authorize('GYM_OWNER', 'GYM_ADMIN', 'ADMIN')` + `requireMigrationEntitlement` | **`migrationHeavyLimiter` (30/15m) added** to `/upload` and `/execute` | Hardened |
| `/api/whatsapp` (`whatsappRoutes.js`) | Meta `verifyWebhook` (**hardened**) + `x-hub-signature-256` (`receiveWebhook`) + `protect` | `authorize('GYM_OWNER', 'GYM_ADMIN', 'ADMIN')` + `WHATSAPP_NOTIFICATIONS` | `300/min` webhook POST, `10/min` connection test | Hardened |
| `/api/webhooks/communications` (`webhookRoutes.js`) | HMAC-SHA256 `verifySignature` on `req.rawBody` | Delivery receipt lookup by `providerMessageId` | **`300/min` router-level (added)** | Hardened |
