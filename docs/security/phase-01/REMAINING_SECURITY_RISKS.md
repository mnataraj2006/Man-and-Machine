# REMAINING SECURITY RISKS

The following lower-priority or infrastructure-dependent items remain outside the scope of Phase 1 code changes and should be tracked for Phase 2 or operational follow-up:

1. **Public `/uploads` Static Directory (`backend/src/server.js:169`):**
   - `express.static('../uploads')` serves user avatars, trainer photos, and tenant branding assets without authentication. Filenames are non-guessable hex `.webp` files, so enumeration risk is low, but moving sensitive/private uploads behind authenticated routes or signed object storage URLs is recommended for Phase 2.
2. **`ADMS_SHARED_SECRET` Global Scope (`backend/src/routes/admsRoutes.js:61`):**
   - When `ADMS_SHARED_SECRET` is used instead of a per-bridge `BridgeRegistration` credential, `req.admsTenantId` is `null` (global bridge secret). Phase-out of global `ADMS_SHARED_SECRET` in favor of per-tenant `BridgeRegistration` credentials is recommended once all legacy bridges are migrated.
3. **Additional Route Permission & Rate-Limit Granularity:**
   - `financeRoutes.js` (`POST /invoices`, `POST /invoices/:id/payments`, `GET /invoices*`) and `reportRoutes.js` (`GET /trainers`) rely on `authorizeTenantAdminPortal` / `authorize` without `requireTenantPermission(...)`.
   - Public read endpoints (`/api/public/trainers`, `/api/public/stats`, `/api/branches`, `/api/billing/plans`) and `/api/webhooks/communications` do not have route-specific rate limiters (rely on infrastructure/WAF rate limiting).
4. **GymOS Connect Non-Windows Credential Fallback (`gymos-connect/bridge/src/config/credentialStore.js:41-44`):**
   - On Windows (primary target), DPAPI `LocalMachine` is used. On non-Windows hosts without DPAPI, `AES_256_GCM_FALLBACK` derives its key deterministically from hostname/platform/arch.
5. **`UserSession.expiresAt` Duplicate Schema Index (P3):**
   - Emits a Mongoose startup warning; can be cleaned up in a dedicated index-hygiene pass.
6. **Pre-Existing Test Drift:**
   - `startupSmoke.test.js` (`2.0.9 !== 2.0.1`), `memberDeletion.test.js` (`202 !== 200`), and `test-multi-tenant-isolation-e2e.js` (step 5 legacy unowned branch) have pre-existing assertions that should be updated in a test-maintenance PR.
