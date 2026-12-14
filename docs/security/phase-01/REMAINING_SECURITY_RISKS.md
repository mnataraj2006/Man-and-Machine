# REMAINING SECURITY RISKS

The following items have been reassessed for actual security impact and Phase 1 scope:

1. **Public `/uploads` Static Directory (`backend/src/server.js:169`) — P2/P3 (Controlled):**
   - **Reassessment:** `backend/uploads` stores `avatars/` (user profile photos), `tenants/` (gym logos/branding), `trainers/` (public trainer photos), and `employees/` (staff photos). It does **not** store migration CSVs/XLSX (processed in memory via `multer.memoryStorage()`), invoices, financial reports, or biometric templates. All files use non-guessable hex `.webp` filenames.
   - **Controlled Transition Plan (Phase 2):** Migrate `uploads/employees/` and private avatars behind authenticated endpoints or signed object storage URLs so staff photos are not publicly fetchable even if a URL leaks.
2. **`ADMS_SHARED_SECRET` Global Scope (`backend/src/routes/admsRoutes.js:61`) — P2 (Controlled):**
   - **Reassessment:** When `ADMS_SHARED_SECRET` is used instead of a per-bridge `BridgeRegistration` (`mmb_*`) credential, `req.admsTenantId` is `null`. Removing it immediately would break legacy eSSL/ZKTeco devices or older GymOS Connect installations not yet paired with `mmb_*` tokens.
   - **Controlled Transition Plan:** Rotate legacy bridges onto per-tenant `BridgeRegistration` credentials via GymOS Connect pairing, then introduce `ADMS_ALLOW_GLOBAL_SECRET=false` in production.
3. **Report Endpoint Permissions (`backend/src/routes/reportRoutes.js:26`) — Low / Verified Safe:**
   - `GET /api/reports/trainers` permits `TRAINER` (alongside `GYM_OWNER`, `ADMIN`, `GYM_ADMIN`, `BRANCH_MANAGER`) without `requireTenantPermission`, and `reportService.js` scopes `TRAINER` to their own trainer metrics.
4. **GymOS Connect Non-Windows Credential Fallback (`gymos-connect/bridge/src/config/credentialStore.js:41-44`) — P3 (Low):**
   - Production GymOS Connect targets Windows (`WIN_DPAPI_LOCAL_MACHINE`); `unprotectSecret` now validates strict Base64 before invoking PowerShell. Non-Windows fallback (`AES_256_GCM_FALLBACK`) derives its key from host metadata and should only be used in dev/test.
5. **Hardware & External Integration Verification:**
   - Physical eSSL/ZKTeco biometric device relays, live Razorpay/WhatsApp/SMTP callbacks, and live browser E2E runs require staging/production-equivalent external credentials or physical hardware.
