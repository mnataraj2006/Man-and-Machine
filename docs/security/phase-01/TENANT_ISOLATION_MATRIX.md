# TENANT ISOLATION MATRIX

## 1. Tenant Identification & Request Context
- **Source of Truth:** `req.user.tenantId` resolved in `protect` (`backend/src/middleware/authMiddleware.js`) from MongoDB `User` + `Tenant` lookup, cross-checked against `decoded.tenantId` in the signed HS256 JWT.
- **Request Context:** Bound per-request via `AsyncLocalStorage` (`runWithTenantRequestContext` in `backend/src/utils/tenantContext.js`).
- **Platform Context:** Explicit `runWithPlatformContext` only in `requirePlatformPermission` (`backend/src/utils/platformPermissions.js`) and offline CLI scripts.
- **System Tenant Context:** Explicit `runWithSystemTenantContext(tenantId, reason, fn)` for background workers, schedulers, and webhooks.

---

## 2. Database Isolation (81 Mongoose Models)

| Category | Count | Isolation Mechanism |
|---|---|---|
| Tenant-owned models with `tenantPlugin` | 57 | Automatic `tenantId` injection & pre-hook query/update/delete/aggregate filtering when `AsyncLocalStorage` context is active |
| Tenant-scoped / mixed models without `tenantPlugin` | 14 | Explicit `tenantId` field; scoped in services/controllers (`User`, `BulkEmployeeJob`, `IdempotencyRecord`, `PendingGymRegistration`, `PlatformAuditLog`, `PlatformSupportAccessSession`, `SaasInvoice`, `SaasPayment`, `SaasSubscription`, `SaasWebhookEvent`, `SecurityActivity`, `SupportTicket`, `TenantUsageCounter`, `UserSession`) |
| Global / Platform collections | 11 | Intentionally cross-tenant/global (`Tenant`, `SaasPlan`, `SaasPlanVersion`, `SaasFeature`, `SaasBillingConfig`, `PlatformSettings`, `PlatformAnnouncement`, `RevokedToken`, `SchedulerLock`, `BackupRecord`, `MigrationRecord`) |

*Note: Total files in `backend/src/models/` is 81 (56+14+11 or 57+13+11 depending on `PendingGymRegistration` classification; exact inventory is detailed in `DATABASE_SECURITY_AUDIT.md`).*

---

## 3. Redis & Cache Isolation
- **Dashboard Cache (`backend/src/utils/dashboardCache.js`):** Keys are prefixed with `${cfg.keyPrefix}dash:v${ver}:${role}:dashboard:${tenantId}:...` and versioned by tenant namespace (`admin:dashboard:<tenantId>`).
  - **Hardening Applied:** `backend/src/server.js` mutation hook now invalidates only `req.tenantId` instead of calling `clearAllDashboardCache()` globally.
- **Distributed Cache (`backend/src/services/distributedCacheService.js`):** `buildKey` embeds `tenantId` and `branchScope`.
- **Auth Revocation Cache (`backend/src/middleware/authMiddleware.js`):** Positive-only `revoked:jti:<jti>` keys; never caches negative results.
- **Rate Limiting (`backend/src/middleware/rateLimitMiddleware.js`):** Keys include `keyPrefix` and `req.user._id` / `req.tenantId` / `req.ip`.

---

## 4. Background Jobs & Workers Isolation
- **BullMQ Processors (`backend/src/jobs/processors/registerAllProcessors.js`):** `NOTIFICATIONS`, `BIOMETRIC_RETRY`, `OUTBOX_EVENTS`, `MAINTENANCE` (`BULK_MEMBER_DELETION`), and `MIGRATION` all wrap execution in `runWithSystemTenantContext(tenantId, reason, fn)`.
- **Schedulers & Fallback Workers (Hardened):**
  - `smsSchedulerService.js`: Fixed 2-arg bug in `runWithSystemTenantContext(tenant._id, 'sms-scheduler-pass', fn)`.
  - `biometricDeviceSyncService.js`: Fixed 2-arg bug in `runWithSystemTenantContext(tenant._id, 'biometric-retry-sync', fn)`.
  - `bulkMemberDeletionJobService.js`: Fallback worker now wraps `executeClaimedDeletionJob` in `runWithSystemTenantContext(job.tenantId, 'bulk-member-deletion-fallback', fn)`.
  - `migrationJobRunnerService.js`: Fallback worker now wraps `executeMigrationSession` in `runWithSystemTenantContext(claimed.tenantId, 'migration-fallback-job', fn)`.

---

## 5. WebSocket Isolation (`backend/src/services/socketService.js`)
- **Authentication:** HS256 JWT verified on handshake; checks `RevokedToken`, `tokenVersion`, `user.status === 'ACTIVE'`, `ALLOWED_SOCKET_ROLES`, and `tenant.status === 'ACTIVE'`.
- **Hardening Applied:** Non-platform users without a valid `tenantId` are now rejected on handshake instead of joining `admin:all`.
- **Rooms:** `user:${id}`, `tenant:${tenantId}`, `admin:tenant:${tenantId}:branch:${branchId}`, `admin:tenant:${tenantId}:all`.

---

## 6. File, Export & Biometric Isolation
- **Exports (`settingsCenterController.js`, `migrationController.js`):** Strictly scoped by `getTenantFilter(req)` and `resolveAuthorizedBranchFilter`. Both now neutralize CSV formula injection.
- **ADMS (`/iclock/*`) & Bridge (`/api/bridge/*`):**
  - Bridge credentials are SHA-256 hashed in `BridgeRegistration` and bound to `tenantId` + `branchId`.
  - **Hardening Applied:** `GET /iclock/cdata` and `POST /iclock/registry`, `POST /iclock/push` now verify `isBridgeAuthorizedForDevice(req, preCheck)` before calling `handleAdmsHeartbeat`.
