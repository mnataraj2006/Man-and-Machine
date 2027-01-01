# GymOS — SaaS Core Business Logic, Tenant Isolation, Subscription Enforcement & Revenue Protection Audit

**Branch:** `audit/saas-core-business-integrity`
**Base Commit:** `f679039` (`fix(migration): prevent cross-batch ID collisions, harden biometric sync planning, and decouple device sync from Step 4`)
**Date:** 2026-12-29

## 1. Executive Summary

A repository-wide audit and remediation of the Man-and-Machine / GymOS SaaS platform was executed across **96 Mongoose model files (97 models)**, **22 Express route files (694 route definitions)**, core controllers, SaaS subscription/billing services, biometric/ADMS/bridge pipelines, `gymos-connect`, Migration Center, background jobs (BullMQ + outbox), caching, Socket.IO, exports, and frontend auth/cache layers.

### Measured Scope & Outcome

| Metric | Measured Value |
|---|---|
| Database model files audited | 96 files (97 Mongoose models) |
| Backend route files / routes audited | 22 files / 694 route definitions |
| SaaS feature catalog keys audited | 23 defined (22 `supportedByCode: true`, 1 inactive/unsupported: `DIET_MANAGEMENT`) |
| Resource limit keys audited | 12 (`branches`, `activeMembers`/`activeClients`, `trainers`, `employees`, `admins`, `biometricDevices`, `integrations`, `storageMb`, `sms`, `whatsapp`, `email`) |
| Confirmed P0 defects identified | 19 (across isolation, billing/payments, quotas, ADMS, BullMQ, client self-confirm) |
| Confirmed P1 defects identified | 24 (across entitlements, RBAC, branch scoping, comms quotas, cache, migration, biometrics) |
| Confirmed P2/P3 defects identified | 26 (hardening, schema parity, XSS/formula injection, policy/audit gaps) |
| Files modified during remediation | 54 JS files + 2 test fixture updates + 1 new comprehensive regression suite |
| New regression assertions added | 23 (`backend/src/testing/saasCoreBusinessAudit.test.js` — 23/23 passing) |

## 2. Actual System Architecture

- **Runtime entrypoints:** `backend/src/server.js` (HTTP + Socket.IO + optional ADMS port), `apiOnly.js`, `worker.js`, `scheduler.js`.
- **Database:** MongoDB + Mongoose 9.13.0 with `backend/src/models/plugins/tenantPlugin.js` injecting fail-closed `tenantId` scoping when an `AsyncLocalStorage` context (`backend/src/utils/tenantContext.js`) is active.
- **Auth & RBAC:** `backend/src/middleware/authMiddleware.js` (`protect`, `authorize`, `authorizeTenantAdminPortal`), `utils/platformPermissions.js` (5 platform roles, fail-closed MFA verification), `utils/tenantPermissions.js` (tenant permissions & branch scope resolution), `services/stepUpAuthService.js`.
- **SaaS Billing & Entitlements:** `services/saasUsageEntitlementService.js`, `services/saasSubscriptionService.js`, `services/saasPaymentGatewayService.js`, `services/sandboxPaymentPolicyService.js`, `services/saasRenewalSchedulerService.js`, `services/publicGymRegistrationService.js`, `services/platformPhase2Service.js`.
- **Biometrics & ADMS:** `routes/admsRoutes.js`, `routes/biometricRoutes.js`, `routes/bridgeRoutes.js`, `services/biometricDeviceService.js`, `services/biometricEnrollmentService.js`, `services/biometricAccessControlService.js`, `services/accessControllerService.js`, and desktop/Windows service bridge `gymos-connect/bridge/src/`.
- **Migration Center:** `routes/migrationRoutes.js`, `controllers/migrationController.js`, `services/migrationExecutionService.js`, `services/migrationJobRunnerService.js`, `services/migrationFinancialService.js`.
- **Async Processing & Caching:** Redis + BullMQ (`jobs/processors/registerAllProcessors.js`, `jobs/schedulers/registerSchedulers.js`), `services/outboxService.js`, `services/distributedCacheService.js`, `services/cacheRegistry.js`, `utils/dashboardCache.js`, `frontend/src/utils/requestCache.js`.

## 3. Critical Findings by Classification

### P0 — Critical Security, Isolation, or Financial Integrity Failures

1. **Cross-tenant announcement broadcast & read leak** (`adminController.js:7974, 8014`) — *FIXED.*
2. **Cross-tenant workout templates & assigned client PII leak** (`adminController.js:7370`) — *FIXED.*
3. **Cross-tenant trainer booking payment confirmation IDOR** (`adminController.js:4173`) — *FIXED.*
4. **Cross-tenant legacy invoice sync** (`financeService.js:774`) — `ensureLegacyInvoicesSynced` queried `Payment` and `Membership` globally with no `tenantId` filter. *FIXED.*
5. **Client self-confirmed free membership purchase** (`clientController.js:1091`) — trusted `req.body.instantConfirm = true` for non-CASH methods. *FIXED.*
6. **`WhatsAppMessage` missing `tenantId` and `.plugin(tenantPlugin)`** (`models/WhatsAppMessage.js`) — imported plugin without applying it; global `eventKey` unique index. *FIXED.*
7. **Concurrent payment capture double-extension & invalid-signature downgrade** (`saasSubscriptionService.js`) — `finalizeCapturedPayment` lacked atomic status claim; `verifyAndCapturePayment` could downgrade `CAPTURED` -> `FAILED` on forged signature. *FIXED.*
8. **Missing `HALF_YEARLY` enum in `SaasPayment` & `SaasInvoice` (and missing `PENDING` in `SaasPayment.refund.status`)** — crashed checkout and public registration after charge. *FIXED.*
9. **Upgrade `planSnapshot` staleness & `customPriceOverride` carryover** (`saasSubscriptionService.js`) — paying upgraders stayed stuck on old plan features/limits and kept old plan custom prices. *FIXED.*
10. **Enquiry conversion bypassed `CLIENT_LOGIN`, quota & password policy** (`adminController.js:8200`) — *FIXED.*
11. **Zero quota enforcement in Migration Center execution** (`migrationExecutionService.js`) — bulk fast path and safe path inserted unbounded active members, employees, and trainers. *FIXED.*
12. **Non-atomic `activeMembers` check & reconciliation race** (`adminController.js`, `saasUsageEntitlementService.js`) — `createClient`, `createClientMembership`, `resumeClientMembership`, renewals, and scheduled upgrades bypassed/raced; `reconcileTenantUsage` could clobber concurrent reservations. *FIXED (verified with 2/10/50/100 concurrency stress test).*
13. **BullMQ `NOTIFICATIONS` processor called non-existent functions** (`registerAllProcessors.js:43-57`) — called `sendEmail`, `sendTemplateMessage`, `sendSms`. *FIXED.*
14. **ADMS `/iclock/*` lacked SaaS entitlement gate & `runWithSystemTenantContext`** (`routes/admsRoutes.js`) — expired/suspended/downgraded tenants continued ingesting punches & commands. *FIXED.*
15. **Bridge authorization failed open when `assignedDeviceIds` was empty** (`routes/admsRoutes.js:116`) — *FIXED.*
16. **Plaintext non-timing-safe `admsBridgeKey` lookup** (`routes/admsRoutes.js:78`) — *FIXED (timing-safe comparison).*
17. **Deleted-device offline ATTLOG replay used wrong parameter names** (`biometricDeviceService.js:2546`) — *FIXED.*
18. **Scheduled upgrade bypass via `mode: 'SCHEDULED'`** (`saasSubscriptionService.js:1611`) — *FIXED.*
19. **Custom/private enterprise plan purchasable by any tenant** (`saasSubscriptionService.js`) — *FIXED (`assertPlanAccessibleToTenant`).*

### P1 — High-Risk Business Logic & Subscription Enforcement Failures

- Missing `authorizedBranchIds` and `branchAccessScope` in `authMiddleware.js` `$project` (bypassing `resolveAuthorizedBranchFilter`) — *FIXED.*
- `tenantPlugin.js` gaps for `$rename`, update pipelines, and `bulkWrite` — *FIXED.*
- Missing `tenantPlugin` on `BulkEmployeeJob`, `TenantExportJob`, `TenantUsageCounter` — *FIXED.*
- Non-tenant-scoped unique indexes on `EmailLog`, `SmsLog`, `AttendanceNotification`, `AccessControlEvent`, `SaasCouponRedemption` — *FIXED.*
- `MIGRATION_CENTER` gated by `|| CLIENT_MANAGEMENT` and skipped when `!tenantId`; background runner did not revalidate entitlements — *FIXED.*
- `AccessController` counted `isActive` instead of `isEnabled`; `integrations` quota not enforced; `activateDevice`/`toggleDeviceStatus` missed `biometricDevices` quota — *FIXED.*
- Cross-tenant DLR tampering (`smsProviderService`, `emailProviderService`, `smsRoutes`) — *FIXED.*
- SMS/WhatsApp quota leaked on validation/send failures; Email had zero entitlement/quota check — *FIXED.*
- Cross-tenant trainer lookup IDOR in `clientController.js` & workout clone IDOR in `trainerController.js` — *FIXED.*
- Missing `requireFeature` / `requireTenantPermission` on `adminRoutes.js` (memberships, attendance, workouts, exports, bulk actions, announcements, enquiries) — *FIXED.*
- `saasRenewalSchedulerService.js` never applied due `scheduledPlanId` downgrades, missed cache invalidation, and ignored `PAST_DUE` without `gracePeriodEnd` — *FIXED.*
- `getPlatformAnalytics` missed `HALF_YEARLY` (`/ 6`), leaked test-tenant invoices/payments into revenue, and ignored partial refunds — *FIXED.*
- `publicGymRegistrationService.js` wrote `planHistory` (non-existent), read `trialEndsAt` (non-existent), failed to redeem coupons (`result?.tenantId`), and leaked coupon reservations on order error — *FIXED.*
- `completeSandboxPayment` bypassed `sandboxPaymentPolicyService.evaluateSandboxAuthorization` — *FIXED.*
- Stored XSS in SaaS invoice HTML download & missing `generateInvoiceHtml` export causing platform invoice download 500 — *FIXED.*
- `distributedCacheService.incrNamespaceVersion` failed to evict `cacheRegistry`-formatted L1 entries — *FIXED.*
- `GYM_OWNER`/`GYM_ADMIN` blocked from biometric staff enrollment & face confirmation — *FIXED.*
- Finance `refundInvoice` non-transactional & `branchComparison` dropped `originQ` — *FIXED.*
- `migrationFinancialService.js` refund retry double-applied refunds — *FIXED.*
- `migrationController.js` `FINANCE` execution ran without `executionLease` — *FIXED.*
- `bridgeRoutes.js` `POST /api/bridge/devices` bypassed soft-delete & purpose uniqueness checks — *FIXED.*
- `biometricDeviceService.js` cross-device PIN promotion in `OPERLOG`/`DELETE_USER` ACK — *FIXED.*
- `stepUpAuthService.js` failed open on unknown action key — *FIXED.*
- `envValidator.js` ignored `PAYMENT_MODE=live` — *FIXED.*

### Remaining Open Items (Documented — Not Silently Invented)

- **P1/P2:** `gymos-connect` DPAPI uses `LocalMachine` scope and passes secret via PowerShell CLI args (requires Windows service packaging review & hardware testing).
- **P1/P2:** `authMiddleware.js` 5s L1 identity cache can serve slightly stale `customRole`/status if Redis pub/sub is disabled (requires Redis HA in production).
- **P1/P2:** `saasPaymentGatewayService.js` retains dev sandbox fallback secret strings when `PAYMENT_MODE`/`SAAS_BILLING_MODE` is not `live`; production must set `PAYMENT_MODE=live` and configure all Razorpay secrets (validated by `envValidator.js`).
- **P2:** `replaceDevice` in `biometricDeviceService.js` still needs explicit `biometricDevices` quota check when replacing a disabled device and cross-tenant SN precheck.
- **P2:** `admsRoutes.js` global `ADMS_SHARED_SECRET` still leaves `req.admsTenantId = null` (required only for legacy unmigrated multi-tenant bridge setups; deprecate once all bridges use per-bridge credentials).
- **P2:** `adminController.js` `createClient` still calls `assertWithinPlanLimit(clientTenantId, 'activeMembers', { increment: false })` (safe because creating a profile without a membership consumes 0 active slots; membership activation enforces atomically).
- **P2:** `adminRoutes.js` / `financeController.js` branch-level scoping for multi-branch gyms should be audited end-to-end across remaining read endpoints (`getTrainerBookings`, `getEnquiries`, `createAnnouncement` already enforce `enforceAdminBranchAccess`).
- **P2:** `BiometricDevice.admsSecretKey` is generated but not yet verified per-device in `admsRoutes.js` (requires device firmware/bridge header support).
- **P2:** `backupService.js` falls back to `JWT_SECRET` when `BACKUP_ENCRYPTION_KEY` is unset (set dedicated `BACKUP_ENCRYPTION_KEY` in production).
- **P2:** `/uploads` serves static employee/trainer photos and tenant branding without auth (consider signed URLs or authenticated proxy for sensitive files).
- **P3:** `authService.js` `requestExistingClientActivation` returns distinct 404/409 responses (minor enumeration risk).
- **P3:** `membershipEligibilityService.js:394` denied-enrollment sweep uses `.limit(200)` without cursor pagination.
