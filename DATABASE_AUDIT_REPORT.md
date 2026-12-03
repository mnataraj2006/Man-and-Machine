# Man & Machine — Complete Database Architecture, Relationship & Data Integrity Audit

## 1. Executive Summary

This read-only, evidence-based audit evaluates the complete database architecture of the **Man & Machine** multi-tenant gym SaaS platform across source code, Mongoose schemas (`64` models), the local ADMS Bridge SQLite schema (`3` tables), and the live configured **MongoDB Atlas** database (`man_and_machine`, `63` collections).

**Overall Assessment**:
- The platform has strong foundational multi-tenant primitives (`tenantPlugin`, `assertSameTenant`, `protect` JWT `tenantId` binding, `BiometricPinSequence`, `FinanceCounter`, `BackupRecord`, and `SchedulerLock`).
- However, **four P0 critical risks** and **seven P1 high-priority risks** must be resolved before scaling beyond a single tenant:
  1. `assertSameTenant()` silently no-ops when `actorTenantId` is falsy, and `getTenantFilter()` returns `{}` (`backend/src/utils/tenantContext.js:17-33`).
  2. `tenantPlugin.js` (`backend/src/models/plugins/tenantPlugin.js:6-21`) adds `tenantId` (`default: null`) and an index, but **attaches zero Mongoose query-scoping middleware**, leaving 220+ `findById*` calls dependent on manual controller checks.
  3. **13 legacy global unique indexes** exist in the live Atlas database without `tenantId` (including `Branch.city_1`, `ClientProfile.clientId_1`, `Employee.employeeId_1`, `Invoice.invoiceNumber_1`, `Payment.receiptNumber_1`, `Expense.expenseNumber_1`, `Exercise.name_1`, `FinanceConfig.key_1`, `FinanceCounter.key_1`, `SmsSettings.scopeKey_1`, `WhatsAppAutomation.key_1`, `WhatsAppTemplate.name_1_language_1`, `AdmsBridgeState.bridgeId_1`), which will cause `E11000` duplicate-key failures when onboarding additional tenants.
  4. `BiometricEnrollment` declares `{ clientProfileId: 1, branchId: 1 }` as `unique: true` in Mongoose, but the live Atlas index is **non-unique** (`dbUnique: false`).

---

## 2. Exact Commit & Environment Reviewed

- **Git Branch**: `main`
- **Commit Hash**: `9579f29de310253e66089af2dec09c4af5ab9272`
- **Uncommitted Changes**: None prior to generating the 4 audit deliverable files (which remain untracked/uncommitted as requested).
- **Backend Architecture**: Node.js (`>=18.0.0`, tested on `v22.18.0`), Express `^5.3.0`, Mongoose `^9.13.0`.
- **Database Technology**: MongoDB Atlas (`8.0.39-patch-a3d00565977`) + local Windows ADMS Bridge SQLite (`node:sqlite` `DatabaseSync` in WAL mode).
- **Configured Environment**: `NODE_ENV=development` in `backend/.env`, connected to **MongoDB Atlas** (`mongodb-atlas-cluster (redacted)`), database name `man_and_machine`.
- **Topology & Transactions**: ReplicaSet (`atlas-xvc1gv-shard-0`) — **supports multi-document ACID transactions**.
- **Schema Index Auto-Creation**: `backend/src/config/db.js:31-38` does **not** explicitly set `autoIndex: false`, leaving Mongoose's default (`true`) active in runtime unless overridden. (Our audit script explicitly forced `autoIndex: false`, `autoCreate: false`, `readPreference: 'secondaryPreferred'`).

---

## 3. Audit Coverage

- **Inspected**: All `64` Mongoose model files (`backend/src/models/*.js`), `tenantPlugin.js`, `tenantContext.js`, `authMiddleware.js`, `db.js`, backend services/controllers (`adminController`, `financeController`, `trainerController`, `clientController`, `platformService`, `publicGymRegistrationService`, `saasSubscriptionService`, `onboardingService`, `biometricEnrollmentService`, `biometricDeviceService`, `financeService`, `membershipSync`), and `ManAndMachine-ADMS-Bridge/src/storage/database.js` (`3` SQLite tables).
- **Live Database Verification**: Bounded read-only queries (`maxTimeMS`, `secondaryPreferred`, zero writes) across all `63` live Atlas collections.

---

## 4. Complete Database Model Inventory

Full machine-readable inventory of all **67 models** (64 MongoDB Mongoose models + 3 SQLite bridge tables) with every field, type, required flag, default, enum, ref, index, plugin, hook, ownership, and live DB existence is recorded in [DATABASE_SCHEMA_INVENTORY.json](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/DATABASE_SCHEMA_INVENTORY.json).

Summary by domain:
- **Platform & SaaS (13)**: `Tenant`, `SaasPlan`, `SaasSubscription`, `SaasPayment`, `SaasInvoice`, `SaasBillingConfig`, `SaasWebhookEvent`, `PendingGymRegistration`, `PlatformSettings`, `PlatformAnnouncement`, `PlatformAuditLog`, `PlatformSupportAccessSession`, `TenantUsageCounter`.
- **Identity, Staff & Branches (6)**: `User`, `Branch`, `ClientProfile`, `Employee`, `TrainerProfile`, `ClientSequence`.
- **Memberships & Training (7)**: `MembershipPlan`, `Membership`, `WorkoutPlan`, `WorkoutSession`, `Exercise`, `ProgressRecord`, `TrainerNote`.
- **Bookings & Enquiries (3)**: `TrainerBooking`, `TrainingAppointment`, `Enquiry`.
- **Gym Finance (6)**: `Payment`, `Invoice`, `Expense`, `FinanceConfig`, `FinanceCounter`, `DashboardConfiguration`.
- **Biometric & Access Control (11 Mongo + 3 SQLite)**: `BiometricDevice`, `BiometricUserMapping`, `BiometricEnrollment`, `BiometricConsent`, `BiometricDeviceCommand`, `BiometricDeviceLog`, `BiometricDeviceSyncJob`, `BiometricPinSequence`, `BridgeRegistration`, `AdmsBridgeState`, `AccessController`, `AccessControlEvent`, `Attendance`, plus SQLite `outbox_events`, `device_state`, `registry_cache`.
- **Communications & CMS (11)**: `Notification`, `AttendanceNotification`, `EmailLog`, `EmailTemplate`, `SmsLog`, `SmsSettings`, `SmsTemplate`, `WhatsAppAutomation`, `WhatsAppMessage`, `WhatsAppTemplate`, `WebsiteContent`, `WebsiteMedia`.
- **Operations & Recovery (4)**: `BackupRecord`, `MigrationRecord`, `SchedulerLock`.

---

## 5. Complete Field & Relationship Dictionary

Detailed per-field definitions (`path`, `instance`, `required`, `defaultValue`, `enum`, `ref`, `unique`, `index`, `sparse`, `select`) for all 67 models are stored in [DATABASE_SCHEMA_INVENTORY.json](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/DATABASE_SCHEMA_INVENTORY.json), and entity cardinality + enforcement notes are documented in [DATABASE_RELATIONSHIPS.md](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/DATABASE_RELATIONSHIPS.md).

---

## 6. Actual Database Collection Inventory (Live Atlas `man_and_machine`)

Read-only inspection found **63 live collections** (`MigrationRecord -> migrationrecords` is the only model without a live collection). Total non-zero collections and key tenant-audit results:

- **Populated collections (non-zero docs)**:
  - `users`: `7` docs (`nullTenant: 1` — `PLATFORM_OWNER`; `6` tenant-scoped).
  - `tenants`: `1` doc (`missingTenant: 1, nullTenant: 1` — root `Tenant` entity).
  - `saassubscriptions`: `1` doc, `saasplans`: `4` docs, `saasbillingconfigs`: `2` docs, `saaspayments`: `1` doc (`CREATED`, `119999`).
  - `clientprofiles`: `>= 1` doc (`missingTenant: 0, nullTenant: 0`).
  - `memberships`: `4` docs (`missingTenant: 0, nullTenant: 0`).
  - `payments`: `5` docs (`PAID`, total `amount: 21600`).
  - `invoices`: `5` docs (`PAID`, `totalAmount: 21600`, `paidAmount: 21600`).
  - `clientsequences`: `1` doc (`missingTenant: 1, nullTenant: 1` — global counter).
  - `platformsettings`: `1` doc, `platformauditlogs`: `1` doc, `schedulerlocks`: `3` docs.
- **Unverified / Empty**: Remaining operational collections (`accesscontrolevents`, `biometricdevicecommands`, etc.) have `0` documents in the current single-tenant Atlas DB.

---

## 7. Mermaid ER Diagram

See [DATABASE_RELATIONSHIPS.md](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/DATABASE_RELATIONSHIPS.md) for the complete Mermaid ER diagram and relationship enforcement matrix.

---

## 8. Unique Identifier Audit

| Identifier | Generator / Source | Scope | Live DB Index Enforced? | Concurrency Safe? | Issues |
|---|---|---|---|---|---|
| `ClientProfile.clientId` (`MM000001`) | `ClientSequence.getNextClientId` (`backend/src/models/ClientSequence.js:25`) | **Global** (should be Tenant) | Yes (both global `clientId_1` and `{ tenantId, clientId }`) | Yes (`$inc`) | Global counter leaks tenant count; legacy global unique blocks multi-tenant reuse |
| `Employee.employeeId` (`EMP001`) | `ClientSequence.getNextEmployeeId` (`ClientSequence.js:40`) | **Global** (should be Tenant) | Yes (legacy `employeeId_1` unique in DB) | Yes (`$inc`) | Legacy global unique index in Atlas conflicts with schema |
| `BiometricUserMapping.biometricUserId` | `BiometricPinSequence.allocateNextPin` (`BiometricPinSequence.js:26`) | Device-scoped | Yes (`{ deviceId, biometricUserId }` unique) | Yes (`$inc`) | Clean |
| `BiometricDevice.serialNumber` | Hardware serial | Global | Yes (`serialNumber_1` unique in DB) | Yes | Schema has `schemaUnique=false` vs `dbUnique=true` |
| `Invoice.invoiceNumber` | `FinanceCounter` (`financeService.js:148`) | Tenant-scoped in code | **Legacy global `invoiceNumber_1` unique in DB** | Yes (`$inc`) | Legacy global unique index will collide across tenants |
| `Payment.receiptNumber` | `FinanceCounter` | Tenant-scoped in code | **Legacy global `receiptNumber_1` unique in DB** | Yes (`$inc`) | Legacy global unique index will collide across tenants |
| `Payment.transactionId` | `financeService` / request | Global in schema | Yes (`transactionId_1` unique) | App-dependent | Should be `{ tenantId, transactionId }` |
| `User.email` | User input | Global | Yes (`email_1` unique) | Yes | Blocks same email across two gyms |

---

## 9. Existing vs Expected Database Indexes

- **Missing in Live DB**: None of the declared schema indexes were missing, except `BiometricEnrollment` uniqueness mismatch.
- **Unique Mismatches**:
  - `BiometricEnrollment`: `{ clientProfileId: 1, branchId: 1 }` is `schemaUnique=true` but `dbUnique=false` (**P0**).
  - `BiometricDevice`: `{ serialNumber: 1 }` is `schemaUnique=false` but `dbUnique=true` (**P1**).
  - `Employee`: `{ employeeId: 1 }` is `schemaUnique=false` but `dbUnique=true` (**P0**).
  - `EmailTemplate` / `SmsTemplate`: `{ key: 1 }` is `schemaUnique=false` but `dbUnique=true` (**P3**).
- **13 Extra/Legacy Global Unique Indexes in Live Atlas DB**: `Branch.city_1`, `ClientProfile.clientId_1`, `Employee.employeeId_1`, `Invoice.invoiceNumber_1`, `Payment.receiptNumber_1`, `Expense.expenseNumber_1`, `Exercise.name_1`, `FinanceConfig.key_1`, `FinanceCounter.key_1`, `SmsSettings.scopeKey_1`, `WhatsAppAutomation.key_1`, `WhatsAppTemplate.name_1_language_1`, `AdmsBridgeState.bridgeId_1`.

---

## 10. Referential Integrity Findings

- **Live Atlas Verification**:
  - `ClientProfile.userId -> User`: `0` orphans.
  - `ClientProfile.branchId -> Branch`: `0` orphans, `0` cross-tenant mismatches.
  - `Membership` (`4` live docs): `0` docs missing both `clientProfileId` and `userId`, `0` orphan `clientProfileId`, `0` orphan `userId`, `0` orphan `planId`.
  - `Payment` (`5` live docs): `0` orphan `clientProfileId`, `0` orphan `membershipId`, `0` negative amounts.
  - `Invoice` (`5` live docs): `0` orphan `paymentId`.
  - `BiometricUserMapping`: `0` orphan `clientProfileId`, `0` orphan `deviceId`, `0` duplicate `(deviceId, biometricUserId)`.
  - `SaasSubscription`: `0` without `Tenant`.
- **Schema-Level Risk**: `Membership` and `Payment` both carry dual nullable FKs (`userId` and `clientProfileId`) without a schema validator ensuring at least one is non-null.

---

## 11. Multi-Tenant Isolation Findings

1. **`tenantContext.js` Fail-Open Guard (`DB-P0-001`)**: `assertSameTenant` (`backend/src/utils/tenantContext.js:33`) returns silently if `actorTenantId` is null; `getTenantFilter` (`line 25`) returns `{}` if `tenantId` is missing.
2. **Passive `tenantPlugin.js` (`DB-P0-002`)**: Adds `tenantId` (`default: null`) + index only; no Mongoose query middleware prevents unscoped `find`/`findById`/`aggregate`/`distinct`/`updateMany`/`deleteMany`.
3. **220+ `findById*` Calls**: Controllers/services (`adminController.js`: 53, `biometricEnrollmentService.js`: 31, `biometricDeviceService.js`: 20, `financeController.js`: 16, `employeeService.js`: 15, `clientController.js`: 14, `financeService.js`: 13, `trainerController.js`: 9) rely on manual `assertSameTenant(req, doc.tenantId)` after fetching. Spot-checks on `financeController.js:508` and `trainerController.js:739` confirm `assertSameTenant` is called, but any single omission is fatal.
4. **Legitimate Platform-Wide Queries**: `platformService.js`, `saasSubscriptionService.js`, and `publicGymRegistrationService.js` legitimately query across tenants and are gated by `requirePlatformPermission(...)` or public slug resolution.

---

## 12. Client Identity Lifecycle Audit

- **Walk-in without login**: Creates `ClientProfile` (`userId: null`, `clientId: MM######` via `ClientSequence`).
- **Member with login / self-registration / activation**: Creates `User` (`role: 'CLIENT'`) + links `ClientProfile.userId` (enforced 1:1 by partial unique index `{ userId: 1 }` where `userId` is `ObjectId`).
- **Membership / Payment / Biometric**: Links `clientProfileId` (canonical) and optionally `userId` (when login exists). `BiometricUserMapping` maps `clientProfileId` + `deviceId` -> `biometricUserId` (PIN).

---

## 13. Financial Reconciliation Findings

- **Live Atlas Totals**:
  - `payments` (`PAID`, `5` docs): `sumAmount = 21600`.
  - `invoices` (`PAID`, `5` docs): `totalAmount = 21600`, `paidAmount = 21600`.
  - **0 discrepancy** between settled `Payment` and `Invoice` totals in the live DB.
- **Architectural Risks**:
  - Gym revenue (`Payment`/`Invoice`/`Expense`) and SaaS revenue (`SaasPayment`/`SaasInvoice`) are cleanly separated in distinct collections.
  - `Payment` lacks `finalAmount` (only `Membership` has `finalAmount` + `amount`), and `financeService` multi-document writes (Payment + Invoice + Membership update + FinanceCounter) are not wrapped in MongoDB transactions (`DB-P1-002`).

---

## 14. SaaS Subscription & Feature Entitlement Findings

- `Tenant.subscriptionRef` (`backend/src/models/Tenant.js:83-90`) duplicates `SaasSubscription` state (`plan`, `status`, `trialEndsAt`, `currentPeriodEnd`, `gracePeriodEnd`).
- `saasSubscriptionService` + `saasUsageEntitlementService` + `PlatformSettings.featureFlags.disabledPlatformFeatures` govern entitlements.
- Sandbox vs Live billing separation relies on `SAAS_BILLING_MODE` (`SANDBOX` vs `live`) in `saasPaymentGatewayService.js`; `SaasPayment` / `SaasWebhookEvent` do not yet enforce a separate `environment` partition key if switching modes on the same DB.

---

## 15. Biometric Database & ADMS Bridge Audit

- **MongoDB**: `BiometricDevice` (`serialNumber`), `BiometricUserMapping` (`{ deviceId, biometricUserId }` unique), `BiometricConsent`, `BiometricEnrollment` (missing DB unique constraint on `{ clientProfileId, branchId }`), `BiometricDeviceCommand` (partial unique `{ deviceId, targetPin }` for active commands), `BiometricPinSequence` (atomic `$inc`).
- **SQLite Bridge (`ManAndMachine-ADMS-Bridge/src/storage/database.js`)**: `outbox_events` (WAL mode, `event_uid` unique idempotency), `device_state` (`device_serial` PK), `registry_cache` (`serial_number` PK, lacks `tenant_id`).

---

## 16. Transaction & Concurrency Findings

- Only `onboardingService.js:178` and `membershipSync.js:26` use `mongoose.startSession()` + `withTransaction()`.
- Multi-document flows without transactions: `publicGymRegistrationService.js` (Tenant + Branch + User + SaasSubscription + SaasPayment + SaasInvoice), `adminController.js` membership purchase, `financeService.js` invoice/payment/refund, and `biometricEnrollmentService.js`.

---

## 17. Performance & Index Findings

- `autoIndex` is not explicitly disabled for production in `backend/src/config/db.js`.
- High-volume log collections (`BiometricDeviceLog`, `AccessControlEvent`, `AttendanceNotification`, `PlatformAuditLog`, `SmsLog`, `EmailLog`) lack TTL indexes; retention settings in `PlatformSettings` are currently policy metadata only.
- Legacy redundant indexes on `clientprofiles`, `employees`, `payments`, `invoices` add unnecessary write overhead.

---

## 18. Confirmed Issues Summary & 19. Recommended Migration Strategy

All **19 confirmed issues** (`4 P0`, `7 P1`, `5 P2`, `3 P3`) with exact file paths, line numbers, root causes, business impacts, recommended corrections, migration risks, and required regression tests are cataloged in [DATABASE_INTEGRITY_FINDINGS.json](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/DATABASE_INTEGRITY_FINDINGS.json).

**Recommended Migration Order**:
1. **Phase 1 (P0 — Zero-Downtime Index Migration)**: Ensure all tenant-scoped compound unique indexes exist, then drop the 13 legacy global unique indexes in Atlas and recreate `BiometricEnrollment { clientProfileId: 1, branchId: 1 }` as `unique: true`; record in `MigrationRecord`.
2. **Phase 2 (P0 — Fail-Closed Tenant Guards)**: Harden `assertSameTenant` and `getTenantFilter` in `tenantContext.js` to reject missing `tenantId` for non-platform callers, and add `tenantPlugin` query hooks with explicit opt-out for platform services.
3. **Phase 3 (P1 — Transactions & Tenant-Scoped Sequences)**: Scope `ClientSequence` by `tenantId`, wrap `publicGymRegistrationService` and `financeService` multi-doc writes in `session.withTransaction()`, and enforce `clientProfileId` invariants.
4. **Phase 4 (P2/P3 — TTL Retention & Config)**: Add TTL indexes on operational log collections and set `autoIndex: process.env.NODE_ENV !== 'production'` in `db.js`.

---

## 20. Final Audit Metrics

- **Total models identified**: `67` (`64` MongoDB Mongoose models + `3` ADMS Bridge SQLite tables)
- **Total models reviewed**: `67` (`100%`)
- **Total collections checked (live Atlas)**: `63` (plus `1` uninitialized collection: `migrationrecords`)
- **Total relationships checked**: `30+` core entity relationships across schema & live DB
- **Total confirmed issues by severity**: `19` total (`P0: 4`, `P1: 7`, `P2: 5`, `P3: 3`)
- **Unverified areas and reasons**:
  - `MigrationRecord` (`migrationrecords` collection does not exist in live Atlas DB).
  - Live SQLite `outbox_events` / `device_state` row contents on customer Windows bridge machines (not queried remotely; SQLite schema verified from source).
  - Multi-tenant live data collisions in Atlas (live Atlas DB currently holds `1` tenant, so multi-tenant index collisions were proven via live index inspection + schema comparison rather than live multi-tenant writes).
- **Whether database access was read-only**: Connected using configured `backend/.env` credentials with `autoIndex: false`, `autoCreate: false`, `readPreference: 'secondaryPreferred'`, and executed **zero write operations** (dedicated read-only DB user was not separately provisioned in `.env`).
- **Confirmation that no production data was modified**: Confirmed — zero inserts, updates, deletes, migrations, index builds, or device/payment triggers were executed.
