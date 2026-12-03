# Man & Machine — Phase 2 Database Migration Requirements

**Baseline Audited Commit**: `9579f29de310253e66089af2dec09c4af5ab9272`  
**Phase 1 Status**: Live production MongoDB Atlas (`man_and_machine`) was **NOT** modified during Phase 1 remediation, per strict safety rules. All live index, sequence, and backfill migrations below are deferred to **Phase 2**.

---

## 1. Release Blocker Summary (Why Phase 2 Is Required Before Multi-Tenant Commercial Onboarding)

1. **13 Legacy Global Unique Indexes in Live Atlas** will cause `E11000 duplicate key` failures as soon as a second tenant creates a branch in the same city, assigns `MM000001` / `EMP001` / `INV-0001` / `RCP-0001` / `EXP-0001`, creates an exercise with the same name, or initializes tenant-scoped config/settings/templates.
2. **`BiometricEnrollment` Uniqueness Mismatch**: Mongoose declares `{ clientProfileId: 1, branchId: 1 }` as `unique: true`, but live Atlas has `dbUnique: false`.
3. **Global Sequence Counters**: `ClientSequence` currently generates global `MM######` and `EMP###` IDs without `tenantId` isolation.
4. **`autoIndex` Production Hardening**: `backend/src/config/db.js` does not explicitly disable `autoIndex` in production (`autoIndex: process.env.NODE_ENV !== 'production'`).

---

## 2. Exact Live Atlas Index Migrations Required

### 2.1 Drop Legacy Global Unique Indexes (After Verifying Tenant-Scoped Compound Indexes Exist)

| Collection | Legacy Global Unique Index to Drop | Required Replacement / Existing Tenant-Scoped Index |
|---|---|---|
| `branches` | `city_1` | `{ tenantId: 1, city: 1 }` (unique) |
| `clientprofiles` | `clientId_1` | `{ tenantId: 1, clientId: 1 }` (unique) |
| `employees` | `employeeId_1` | `{ tenantId: 1, employeeId: 1 }` (unique) |
| `invoices` | `invoiceNumber_1` | `{ tenantId: 1, invoiceNumber: 1 }` (unique) |
| `payments` | `receiptNumber_1` | `{ tenantId: 1, receiptNumber: 1 }` (unique) |
| `expenses` | `expenseNumber_1` | `{ tenantId: 1, expenseNumber: 1 }` (unique) |
| `exercises` | `name_1` | `{ tenantId: 1, name: 1 }` (unique) |
| `financeconfigs` | `key_1` | `{ tenantId: 1, key: 1 }` (unique) |
| `financecounters` | `key_1` | `{ tenantId: 1, key: 1 }` (unique) |
| `smssettings` | `scopeKey_1` | `{ tenantId: 1, scopeKey: 1 }` (unique) |
| `whatsappautomations` | `key_1` | `{ tenantId: 1, key: 1 }` (unique) |
| `whatsapptemplates` | `name_1_language_1` | `{ tenantId: 1, name: 1, language: 1 }` (unique) |
| `admsbridgestates` | `bridgeId_1` | `{ tenantId: 1, bridgeId: 1 }` (unique) |

### 2.2 Recreate Missing Unique Constraint

| Collection | Index Keys | Current Live State | Required Action |
|---|---|---|---|
| `biometricenrollments` | `{ clientProfileId: 1, branchId: 1 }` | `unique: false` (`dbUnique: false`) | Deduplicate any historical duplicates, drop non-unique index, recreate with `unique: true` |

### 2.3 Schema-vs-DB Parity & Redundant Index Cleanup

- `BiometricDevice`: `serialNumber_1` is `unique: true` in Atlas (`dbUnique: true`) while schema declares `schemaUnique: false` — align schema declaration with `unique: true` (hardware serials are globally unique).
- `Payment.transactionId_1`: Currently global unique; migrate to `{ tenantId: 1, transactionId: 1 }` (partial/sparse unique) if tenant-generated offline transaction IDs can collide.
- `User.email_1`: Currently global unique; evaluate whether multi-gym owners/members should be allowed to reuse an email across separate tenants (`{ tenantId: 1, email: 1 }`) or remain globally unique.

---

## 3. Data Backfill & Legacy Subscription Migration

1. **Legacy `Tenant` Subscription Status**:
   - In Phase 1, `saasUsageEntitlementService.getTenantEntitlements` was changed from fail-open to **fail-closed** (`isEntitled: false` when `SaasSubscription` is missing).
   - Before deploying Phase 1 to production, verify that every legitimate existing `Tenant` in Atlas has an active `SaasSubscription` document (or explicitly set `subscriptionRef.status = 'LEGACY_APPROVED'` only for verified pre-SaaS tenants).
2. **`ClientSequence` Tenant Scoping**:
   - Migrate `ClientSequence` counter documents from global keys to `{ tenantId, key }` so each tenant starts at `MM000001` / `EMP001` independently without leaking total platform member count.
3. **`SaasPayment` / `SaasWebhookEvent` Environment Partitioning**:
   - Add an `environment` (`SANDBOX` vs `LIVE`) field and backfill existing records before switching `SAAS_BILLING_MODE` on the same database.

---

## 4. Operational Retention & Performance Migrations (P2/P3)

1. **TTL Indexes for High-Volume Log Collections**:
   - Add TTL indexes aligned with `PlatformSettings` retention policies on `BiometricDeviceLog`, `AccessControlEvent`, `AttendanceNotification`, `SmsLog`, and `EmailLog` (keep `PlatformAuditLog` immutable/non-TTL or archive to cold storage).
2. **Disable `autoIndex` in Production**:
   - Update `backend/src/config/db.js` to set `autoIndex: process.env.NODE_ENV !== 'production'` after all Phase 2 index migrations are recorded in `MigrationRecord`.
3. **Multi-Document Transactions**:
   - Wrap remaining multi-document financial/registration flows (`financeService` invoice/payment/refund, `adminController` membership purchase) in `session.withTransaction()` on the Atlas ReplicaSet.

---

## 5. Safe Execution & Verification Protocol

1. Take a verified encrypted backup (`backupService` / Atlas snapshot) before any index drop or backfill.
2. Run migrations via `MigrationRecord`-tracked idempotent scripts in `dryRun` mode first against a staging clone of Atlas.
3. Verify zero `E11000` errors by running a 2-tenant onboarding smoke test on staging with identical `city`, `MM000001`, `EMP001`, `INV-0001`, and `RCP-0001`.
