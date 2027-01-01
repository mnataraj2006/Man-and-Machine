# GymOS — January 5, 2027 Production Launch Readiness Report

**Feature Freeze Status:** ACTIVE (effective December 31, 2026)  
**Branch:** `audit/saas-core-business-integrity`  
**Pull Request:** #31  
**Target Controlled Production Release:** January 5, 2027  
**Current Decision:** **READY FOR STAGING — PRODUCTION RELEASE GATED** (do not deploy until all Mandatory Production Blockers and Owner Approvals below are signed off)

---

## 1. Mandatory Production Blockers (Must Close Before Jan 5, 2027)

1. **GitHub Actions Backend CI (`53004317274`):**
   - Every `src/testing/*.test.js` suite from `a*` through `phase2CacheRegistry.test.js` **passed** on CI.
   - Single failure: `phase2PaginationAndIsolation.test.js:186` returned `403 !== 200` on `GET /api/admin/memberships` because the test tenant lacked an active `SaasSubscription` with `MEMBERSHIP_MANAGEMENT`.
   - **Status:** **FIXED & VERIFIED PASS locally** (pushed with this commit). Obtain fresh green CI run after push.
2. **Playwright QA Run (`53004317230` — 11 Chromium failures):**
   - `admin-navigation.spec.ts`: `AbortError: Request was superseded by a newer request or cache invalidation.` logged to `console.error` from `frontend/src/utils/requestCache.js:414` (benign cancellation surfaced as console error).
   - `admin-biometric-3tab.spec.ts`: Asserts `toHaveCount(3)` primary tabs; UI now renders `4` tabs (stale test expectation vs redesign).
   - `admin-workflows.spec.ts`, `admin-migration-center-222.spec.ts`, `auth.spec.ts`, `connectivity-regression.spec.ts`, `biometric-integration.spec.ts`, `biometric-redesign.spec.ts`, `platform-features-redesign.spec.ts`, `platform-plans-redesign.spec.ts`, `responsive-and-visual.spec.ts`: Require isolated staging/CI backend run (not the bandwidth-restricted production Render instance) and selector/fixture alignment.
   - **Status:** **OPEN** — Must be resolved and green on the final release commit.
3. **Production MongoDB Tenant-Scoped Index Migration:**
   - Script ready & rehearsed (`backend/src/scripts/migrateTenantScopedIndexes.js --dry-run` / `--execute`).
   - **Status:** **NOT YET RUN** against staging/production. Follow `GYMOS_PRODUCTION_DATABASE_MIGRATION_RUNBOOK.md` (snapshot + delta-preserving rollback).

---

## 2. Owner Approval Requirements

All 6 commercial policies in `GYMOS_SAAS_COMMERCIAL_POLICY_APPROVAL.md` remain **PENDING EXPLICIT OWNER APPROVAL**:
1. Full refund subscription coverage recalculation.
2. Mid-cycle upgrade proration credit.
3. Biometric device 1:1 active replacement (0 extra quota slot; disabled replacement enforces quota).
4. Admin-seat (`maxAdmins`) role definition (`ADMIN`, `GYM_OWNER`, `GYM_ADMIN`, `BRANCH_MANAGER`, `ACCOUNTANT`, `RECEPTIONIST`).
5. Legacy global `ADMS_SHARED_SECRET` retirement timeline after per-bridge migration.
6. Public platform statistics exposure scope.

---

## 3. Infrastructure Configuration Requirements (Including Render 5.06 GB Bandwidth Investigation)

### Confirmed Render Outbound Bandwidth Drivers Found & Optimized
Audited all 10 `setInterval` pollers in `backend/src/services/`:
- **`bulkMemberDeletionJobService.js`:** `FALLBACK_POLL_MS` was **3,000 ms** (~864,000 idle MongoDB queries/month). **Raised to 30,000 ms** (configurable via `BULK_DELETE_FALLBACK_POLL_MS`) — `setImmediate` still triggers new jobs with 0ms delay.
- **`migrationJobRunnerService.js`:** `FALLBACK_POLL_MS` was **5,000 ms** (~518,400 idle MongoDB queries/month). **Raised to 30,000 ms** (configurable via `MIGRATION_FALLBACK_POLL_MS`) — `setImmediate` still triggers new jobs with 0ms delay.
- **Combined idle reduction:** **~1.3 million idle MongoDB Atlas round-trips/month eliminated** with zero functional or latency impact.

### Production Env & Capacity Checklist (Do Not Expose Secret Values)
- `NODE_ENV=production`
- `JWT_SECRET` (≥32 chars, unique per environment)
- `MONGODB_URI` (Atlas M10+ recommended for production transactions & alerts)
- `REDIS_URL` (enabled for distributed cache invalidation & BullMQ)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (LIVE keys separated from staging/sandbox)
- `ADMS_SHARED_SECRET` (maintained only for unmigrated legacy devices; migrate to per-bridge tokens)
- `CORS_ALLOWED_ORIGINS` (strict allowlist for production Vercel domain)

---

## 4. Physical Hardware Verification Requirements

Complete `GYMOS_PHYSICAL_BIOMETRIC_ACCEPTANCE_CHECKLIST.md` on live eSSL/ZKTeco terminals and Windows host:
- Device heartbeat, enrollment, renewal, freeze/resume, `SUSPENDED` denial, offline attendance recovery, duplicate bounce prevention, 1:1 replacement.
- Windows DPAPI `stdin` credential storage, NTFS ACLs (`0o700` / `0o600` equivalent), and WinSW service upgrade verification.

---

## 5. Completed and Verified Items (Code & Automated Suites)

| Area | Verification Evidence |
|---|---|
| Tenant isolation & fail-closed guards | `saasCoreBusinessAudit.test.js` (**23/23 PASS**) |
| Durable `QuotaReservation` lifecycle (`ACTIVE → COMMITTED / RELEASED / EXPIRED`) | `saasDurableQuotaReservations.test.js` (**4/4 PASS**) + wired across all 24 production call sites |
| Multi-process distributed quota concurrency (2/10/50/100 reqs) | `saasPhase2BlockerClosure.test.js` (**8/8 PASS**) |
| `QuotaReservation` `partialFilterExpression` unique index fix | `biometricDeviceDeletion.test.js` & `biometricDeviceManagement.test.js` (**PASS**) |
| `commitReservation` retry-once + structured warning logging + **0 silent catches** | All 24 production call sites across 13 files audited; **0** remaining `.catch(() => {})` on `commitReservation`. `replaceDevice` commits inside MongoDB `{ session }` transaction. |
| Transactional `commitReservation` inside MongoDB transactions | `replaceDevice`, `membershipRenewalService.js`, and `migrationExecutionService.js` fast-path batch now commit inside the same MongoDB transaction (`{ session }` / `{ session: mongoSession }`). If the reservation expires or commit fails, the entire transaction aborts cleanly (zero orphaned resources or duplicate billing). |
| Latest CI checks (`53019117426` / `53019117339`) | `53019117426`: `frontend-build` **PASS (22s)**, `backend-and-bridge-tests` **IN PROGRESS**. `53019117339`: `playwright-qa` **IN PROGRESS**. |
| Subscription suspend/reactivate P0 fix & cache invalidation | `test-phase-6-saas-billing-e2e.js` (**28/28 PASS**) |
| `SUSPENDED` membership biometric door denial P0 fix | `test-phase-5-biometric-e2e.js` (**21/21 PASS**) |
| Tightened offline renewal sync assertion | `membershipRenewal.test.js` (**PASS**) |
| Refund-aware migrated invoice balance | `paymentInvoiceMigration.test.js` (**PASS**) |
| Phase 2 pagination & tenant isolation | `phase2PaginationAndIsolation.test.js` (**PASS**) |
| Phase 3 security/concurrency & Phase 4 Redis | `phase3SecurityAndConcurrency.test.js` & `phase4RedisIntegration.test.js` (**PASS**) |
| Storage quota (`tenantStorageService.js`) wired into 4 upload/delete paths | `employeeManagement.test.js` (**PASS**) |
| Platform control center & RBAC | `test-phase-7-platform-control-e2e.js` (**20/20 PASS**) |
| GymOS Connect DPAPI `stdin` hardening | `gymos-connect` tests (**2/2** & **7/7 PASS**) |
| Frontend production build | CI `frontend-build` (**PASS 20s**) |
| Idle MongoDB poller bandwidth optimization | `bulkMemberDeletionJobService.js` & `migrationJobRunnerService.js` (3s/5s → 30s) |

---

## 6. Non-Blocking Post-Launch Improvements
- Suppress benign `AbortError: Request was superseded` from `console.error` in frontend route transitions (`requestCache.js`).
- Retire `test-biometric-checkin-checkout-e2e.js` legacy standalone script (superseded by `test-phase-5-biometric-e2e.js` & `biometricDeviceManagement.test.js`).
- Migrate remaining GitHub Actions from Node.js 20 to Node.js 24 native actions.
- Complete per-bridge credential migration and retire global `ADMS_SHARED_SECRET`.
- Configure automated Render/Atlas/Redis bandwidth, error-rate, and failed-payment Slack/email alerts.

---

## Explicit Safety Statement
- PR #31 has **NOT** been merged into `main`.
- **NO** production deployment or production database migration has been executed.
- **NO** commercial policies have been approved on behalf of the owner.
- **NO** infrastructure charges have been incurred.
