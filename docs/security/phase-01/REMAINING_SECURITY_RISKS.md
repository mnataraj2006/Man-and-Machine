# REMAINING SECURITY RISKS

The following items have been reassessed for actual security impact and Phase 1 scope:

1. **Public `/uploads` Static Directory (`backend/src/server.js:169`) — P2 (Controlled Transition Required):**
   - **Reassessment:** `backend/uploads` stores `avatars/` (user profile photos), `tenants/` (gym logos/branding), `trainers/` (public trainer photos), and `employees/` (staff photos). It does **not** store migration CSVs/XLSX (processed in memory via `multer.memoryStorage()`), invoices, financial reports, or biometric templates. All files use non-guessable hex `.webp` filenames; however, non-guessable filenames alone are not an authorization mechanism for private staff/member photos.
   - **Controlled Transition Plan (Phase 2):** Serve `uploads/employees/` and private member avatars through tenant-authenticated download endpoints (or short-lived signed object storage URLs) so staff/member photos are never publicly fetchable even if a URL leaks, while keeping `tenants/` and public `trainers/` branding assets accessible.
2. **`ADMS_SHARED_SECRET` Global Scope (`backend/src/routes/admsRoutes.js:61`) — P2 (Controlled Transition Required):**
   - **Reassessment:** `admsRoutes.js` now enforces `findActiveDeviceBySN` + `isBridgeAuthorizedForDevice` before `handleAdmsHeartbeat` on all ADMS endpoints, preventing cross-tenant device status overwrites by unauthenticated callers. However, when the global `ADMS_SHARED_SECRET` is used instead of a per-bridge `BridgeRegistration` (`mmb_*`) credential, `req.admsTenantId` is `null`. Removing it immediately would break legacy eSSL/ZKTeco devices or older GymOS Connect installations not yet paired with `mmb_*` tokens.
   - **Controlled Transition Plan:** Rotate all deployed GymOS Connect bridges onto per-tenant `BridgeRegistration` (`mmb_*`) credentials via pairing, monitor ADMS logs for any remaining global-secret requests, and then enforce `ADMS_ALLOW_GLOBAL_SECRET=false` in production.
3. **Report Endpoint Permissions (`backend/src/routes/reportRoutes.js:26`) — Low / Verified Safe:**
   - `GET /api/reports/trainers` permits `TRAINER` (alongside `GYM_OWNER`, `ADMIN`, `GYM_ADMIN`, `BRANCH_MANAGER`) without `requireTenantPermission`, and `reportService.js` scopes `TRAINER` to their own trainer metrics.
4. **Communication Webhook Burst Rate Limit (`backend/src/routes/webhookRoutes.js`) — Low / Monitored:**
   - `/api/webhooks/communications` uses a `2000/min` burst limit (`10000/min` in `NODE_ENV=test`) to protect against abuse without dropping legitimate provider webhook bursts. Monitor `429` responses on webhook endpoints post-deployment.
5. **GymOS Connect Non-Windows Credential Fallback (`gymos-connect/bridge/src/config/credentialStore.js:41-44`) — P3 (Low):**
   - Production GymOS Connect targets Windows (`WIN_DPAPI_LOCAL_MACHINE`); `unprotectSecret` now validates strict Base64 before invoking PowerShell. Non-Windows fallback (`AES_256_GCM_FALLBACK`) derives its key from host metadata and should only be used in dev/test.
6. **Hardware & External Integration Verification:**
   - Physical eSSL/ZKTeco biometric device relays, live Razorpay/WhatsApp/SMTP callbacks, and live browser E2E runs require staging/production-equivalent external credentials or physical hardware.
