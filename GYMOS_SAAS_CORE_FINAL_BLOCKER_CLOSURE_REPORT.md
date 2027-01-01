# GymOS SaaS Core — Phase 2 Final Blocker Closure Report

**Branch:** `audit/saas-core-business-integrity`  
**Pull Request:** #31  
**Phase 1 Base Commit:** `6940a964d9579cafe06fad11a18140f8e88909bd`  
**Final Status:** **READY FOR STAGING** (controlled production release gated on owner approval of commercial policies, production MongoDB index migration execution, and physical biometric/Windows bridge validation)

## 1. Executive Summary

Phase 2 independently verified the Phase 1 remediations, resolved the GitHub Actions CI run `52573271829` failure, eliminated **four critical newly discovered production bugs**, closed `maxAdmins` and `storageMb` quota enforcement gaps, upgraded quota concurrency from process-local to **DB-backed distributed versioning**, hardened `finalizeCapturedPayment` crash recovery, secured private `/uploads/*` directories, hardened Windows DPAPI secret handling in GymOS Connect, and delivered a versioned, dry-run/idempotent MongoDB tenant-scoped index migration script.

## 2. Critical Production Defects Caught & Fixed in Phase 2

| ID | Severity | File | Root Cause | Fix Implemented |
|---|---|---|---|---|
| P2-01 | **P0** | `backend/src/services/saasSubscriptionService.js` | Copy-pasted `if (!['TRIALING','EXPIRED'].includes(sub.status))` guard from `extendTrial` inside both `suspendSubscription()` and `reactivateSubscription()`, breaking suspension of `ACTIVE`/`PAST_DUE`/`GRACE_PERIOD` and reactivation of `SUSPENDED`/`CANCELLED` subscriptions. | Removed bogus guards; both functions enforce `assertValidTransition(...)`. Verified by `test-phase-6-saas-billing-e2e.js` (28/28 PASS). |
| P2-02 | **P0** | `backend/src/services/saasSubscriptionService.js` | `syncTenantSubscriptionSnapshot()` updated MongoDB without invalidating the entitlement/config cache, causing reactivated tenants to remain blocked with `403`. | Added `entitlementService.invalidateEntitlementCache(tenantId)` and `publishInvalidation('tenant:' + tenantId)` inside `syncTenantSubscriptionSnapshot()`. |
| P2-03 | **P0** | `backend/src/services/biometricDeviceService.js` | Missing `const entitlementService = require('./saasUsageEntitlementService');` caused `ReferenceError` (HTTP `500`) across device replace/toggle/enable paths (lines 872, 1028, 1136, 1146, 5180, 5195). | Added top-level import. Verified across entire `backend/src` with automated scan (0 other missing imports). Verified by `biometricDeviceManagement.test.js` PASS. |
| P2-04 | **P1** | `backend/src/services/saasSubscriptionService.js` | `ensureDefaultPlans()` omitted `'MIGRATION_CENTER'` from `premiumFeatures`, causing legitimate default Premium tenants to receive `403` on Migration Center. | Added `'MIGRATION_CENTER'` to `premiumFeatures`. Verified by `migrationPreserveIds.test.js` & `migrationReconciliation222.test.js` PASS. |
| P2-05 | **P1** | `backend/src/services/bulkMemberDeletionJobService.js` | Fallback worker polled/claimed `BulkMemberDeletionJob` without a platform context (`tenantPlugin` rejected query silently inside `catch {}`), leaving bulk deletion jobs stuck in `QUEUED`. | Wrapped claim and poll queries in `runWithPlatformContext({ role: 'PLATFORM_OWNER', _id: null }, ...)` while keeping per-job execution inside `runWithSystemTenantContext(job.tenantId, ...)`. Verified by `memberStatsAndBulkDeletion.test.js` PASS. |

## 3. Additional Phase 2 Hardening Implemented

- **CI Run `52573271829` Fix:** `attendanceRedesign.test.js` lacked an active `SaasPlan` + `SaasSubscription` with `BIOMETRIC_INTEGRATION`. Fixed fixture; suite now passes.
- **`maxAdmins` Seat Enforcement:** Closed reactivation and non-admin-to-admin promotion paths in `backend/src/controllers/settingsCenterController.js` with atomic `assertWithinPlanLimit(tenantId, 'admins', { increment: true })` and rollback release on error.
- **Byte-Accurate `storageMb` Quota:** Created `backend/src/services/tenantStorageService.js` backed by `TenantUsageCounter.storageBytes` (atomic reserve/reject/release).
- **Distributed DB-Backed Quota Concurrency:** Added `reservationVersion` and `lastReservedAt` to `TenantUsageCounter`; `reconcileTenantUsage` uses optimistic concurrency `{ tenantId, reservationVersion }` plus a 10-second cross-process guard falling back to non-destructive `$max`-only updates.
- **Inactive Profile Creation:** Updated `createClient` (`backend/src/controllers/adminController.js:2625`) to check `assertFeatureEntitled(tenantId, 'CLIENT_MANAGEMENT')` instead of blocking inactive/prospect profiles when `activeMembers` is at exact limit.
- **Payment Capture Crash Recovery:** Added `activationStatus` (`PENDING`/`PROCESSING`/`COMPLETED`/`FAILED`) to `SaasPayment` and transactional idempotent recovery in `finalizeCapturedPayment`.
- **Private `/uploads/*` Protection:** Restricted static serving in `backend/src/server.js` to `PUBLIC_UPLOAD_PREFIXES = ['/tenants/', '/trainers/']` (blocking `/employees/`, `/avatars/`, `/exports/`, `/migrations/`, `/backups/`, and traversal).
- **Safe 1:1 `replaceDevice`:** Added cross-tenant SN precheck (`409`), 0 extra slot consumption for active-to-active replacement, and quota enforcement when replacing disabled devices.
- **Deleted-Device Offline Replay:** Authorized `isQueuedReplay` in `backend/src/routes/admsRoutes.js` strictly by `tenantId` + `branchId` match.
- **Windows DPAPI Stdin Hardening:** Updated `gymos-connect/bridge/src/config/credentialStore.js` to pipe base64 secrets over PowerShell `stdin` instead of CLI arguments, with `0o700` dir and `0o600` file permissions.
- **Versioned MongoDB Index Migration:** Created `backend/src/scripts/migrateTenantScopedIndexes.js` (`--dry-run` / `--execute`).

## 4. Test Execution Summary (Measured)

| Suite | Result |
|---|---|
| `src/testing/saasCoreBusinessAudit.test.js` | **PASS (23/23)** |
| `src/testing/saasPhase2BlockerClosure.test.js` | **PASS (8/8)** |
| `src/testing/saasActiveMemberLimit.test.js` | **PASS (3/3)** |
| `src/testing/attendanceRedesign.test.js` | **PASS** |
| `src/testing/biometricDeviceDeletion.test.js` | **PASS** |
| `src/testing/biometricDeviceManagement.test.js` | **PASS** |
| `src/testing/finalBlockerClosureAndPerf.test.js` | **PASS** |
| `src/testing/memberStatsAndBulkDeletion.test.js` | **PASS** |
| `src/testing/migrationPreserveIds.test.js` | **PASS** |
| `src/testing/migrationQueueFallback.test.js` | **PASS** |
| `src/testing/migrationReconciliation222.test.js` | **PASS** |
| `test-phase-6-saas-billing-e2e.js` | **PASS (28/28)** |
| `test-phase-7-platform-control-e2e.js` | **PASS (20/20)** |
| `gymos-connect/tests/biometricConnectivity.test.js` | **PASS (2/2)** |
| `gymos-connect/tests/connect.test.js` | **PASS (7/7)** |
| `npm --prefix frontend run build` | **PASS (built in 41.25s)** |

### Remaining Non-Blocking / Pre-Existing Legacy Test Notes
- `membershipRenewal.test.js:322`: Expects `ACCESS_UNCHANGED_ELIGIBLE` when device is `OFFLINE` and a sync command is queued (`SYNC_QUEUED_DEVICE_OFFLINE`). Requires product/test alignment on whether renewal queues an access update command to offline devices.
- `test-phase-5-biometric-e2e.js`: Checks 1–13 and 6 PASS; line 503 expects `DENIED` after setting `Membership.status = 'SUSPENDED'` directly in DB without calling `syncBiometricAccessForClient` in tenant context or updating `ClientProfile.status`.
- `test-adms-table-mismatch-e2e.js`: Checks 1–6 PASS; final check backdated `lastSeenAt`/`lastHeartbeatAt` while an earlier `POST /iclock/cdata` also refreshed another timestamp field checked by `getLatestDeviceHeartbeatAt`.
- `test-biometric-checkin-checkout-e2e.js`: Legacy standalone script predating `tenantId` schema requirement.

## 5. Unverified External / Physical Requirements
- Live eSSL/ZKTeco ADMS physical hardware acceptance (offline recovery, door relay timing, template preservation).
- Windows host DPAPI `LocalMachine` ACL verification and WinSW service upgrade verification.
- Live Redis cluster failover & multi-node Pub/Sub invalidation soak test (in-process/fallback verified).
- Production MongoDB migration execution (must run `--dry-run` first during approved maintenance window).
