# PHASE 10 — DATABASE INTEGRITY & RELATIONSHIP REPORT

Generated from live schema analysis across all **70** Mongoose models (`backend/src/models/*.js`) and executed against an isolated replica set (`MongoMemoryReplSet`). See [PHASE_10_DATABASE_RELATIONSHIP_COVERAGE.json](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/PHASE_10_DATABASE_RELATIONSHIP_COVERAGE.json) and [PHASE_10_MIGRATION_REHEARSAL_RESULTS.json](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/PHASE_10_MIGRATION_REHEARSAL_RESULTS.json).

---

## 1. Schema & Multi-Tenant Isolation Metrics

- **Total Mongoose Models**: `70`
- **Multi-Tenant Scoping**: Tenant-owned operational collections carry `tenantId`, validated via AsyncLocalStorage context ([tenantContext.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/utils/tenantContext.js)) and cross-tenant referential checks ([referentialIntegrity.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/utils/referentialIntegrity.js) `assertSameTenantRefs`).
- **Branch Scoping & Code Uniqueness**: Multi-branch tenants support multiple branches in the same city while enforcing `{ tenantId, branchCode }` uniqueness (legacy global `city_1` unique index removed by migration `20261203_01_branch_code_backfill_and_city_index`).
- **Biometric & PIN Uniqueness**: `BiometricDevice` enforces tenant-scoped `{ tenantId, serialNumber }` uniqueness (`20261202_01_biometric_tenant_serial_index`); member/staff biometric PINs allow the same PIN across separate devices while preventing collisions on the same device.

---

## 2. Transaction Safety & Outbox Atomicity

1. **Strict Replica-Set Transactions**: `runStrictTransaction` ([membershipSync.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/utils/membershipSync.js)) wraps financial & provisioning mutations inside MongoDB multi-document sessions.
2. **Production Fail-Closed Guarantee**: Phase 10 hardened `runWithOptionalTransaction` so when `NODE_ENV === 'production'`, any transaction subsystem unavailability throws `503 TRANSACTIONS_UNAVAILABLE` rather than degrading to partial writes.
3. **Outbox & Idempotency Persistence**:
   - `IdempotencyRecord` keys bind tenant + operation + request key and hash, rejecting mismatched payload replays (`409 IDEMPOTENCY_KEY_CONFLICT`) and cleanly replaying completed results.
   - `OutboxEvent` commits within the database transaction and drains asynchronously via `startOutboxWorker()` in `server.js` with lease recovery and dead-letter visibility inside `getSystemHealth()`.

---

## 3. Staging Migration Rehearsal Results

Executed via [migrationRunner.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/scripts/migrationRunner.js) and [indexAudit.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/scripts/indexAudit.js) on isolated `MongoMemoryReplSet`:
- **Dry-Run (`dryRun: true`)**: Verified non-mutating pre-flight validation of duplicate serial numbers, existing plans, branch codes, and legacy client IDs.
- **Apply & Idempotency**: Executed migrations under distributed `SchedulerLock` (`DATABASE_MIGRATION_RUNNER`); re-running `--apply` skipped already-applied `MigrationRecord` entries with zero duplicate side effects.
- **Schema vs. DB Index Audit**: `compareSchemaVsDbIndexes()` confirmed index parity with zero unindexed missing constraints on test collections.
- **Financial Reconciliation**: [financialReconciliation.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/scripts/financialReconciliation.js) detected over-refunds and invoice balance mismatches in fault-injection tests and confirmed clean state on consistent ledgers.

---

## 4. Production Database Status

- **Live Atlas Modified?**: **NO** (strictly untouched by Phase 10 verification policy).
- **Mandatory Pre-Launch Action**: Schedule a controlled maintenance window on MongoDB Atlas using [PHASE_10_PRODUCTION_MIGRATION_RUNBOOK.md](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/docs/PHASE_10_PRODUCTION_MIGRATION_RUNBOOK.md).
