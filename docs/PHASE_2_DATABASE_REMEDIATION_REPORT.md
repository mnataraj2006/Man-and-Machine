# Man & Machine — Phase 2 Database Architecture & Migration Report

## 1. Executive Summary

Phase 2 standardized the Man & Machine multi-tenant database architecture, identity generation, referential integrity, and safe migration tooling without modifying live MongoDB Atlas data or indexes.

- **Key Architectural Corrections**:
  - Replaced city-based branch uniqueness with tenant-scoped `branchCode` uniqueness (`Branch.js`) and removed hardcoded original-gym defaults (`openingHours`, `facilities`).
  - Refactored `ClientSequence.js` to generate tenant-scoped `MM######` and `EMP###` counters (`${tenantId}:client`, `${tenantId}:employee`) with atomic `$inc` concurrency safety.
  - Added reusable transaction-compatible referential integrity validators (`backend/src/utils/referentialIntegrity.js`).
  - Added `environment` (`SANDBOX`, `LIVE`, `UNKNOWN`) separation to `SaasPayment`, `SaasInvoice`, `SaasWebhookEvent`, and `PendingGymRegistration`.
  - Aligned `BiometricDevice.serialNumber` global uniqueness and `BiometricEnrollment` partial unique indexes.
  - Hardened `backend/src/config/db.js` to set `autoIndex: false` and `autoCreate: false` when `NODE_ENV === 'production'`.
  - Built read-only schema-vs-DB index audit tooling (`backend/src/scripts/indexAudit.js`) and enhanced `backend/src/scripts/migrationRunner.js` with `SchedulerLock`, dry-run default, `--apply --confirm-production` guards, and 5 ordered Phase 2 migrations.

## 2. Verification Results

- `node backend/test-phase-2-database-migration-e2e.js` — **PASSED (5/5)**
- `node backend/test-phase-1-security-remediation-e2e.js` — **PASSED (6/6)**
- `node backend/test-phase-8-production-readiness-e2e.js` — **PASSED**
- `node backend/test-phase-9-full-integration-e2e.js` — **PASSED (6/6)**

## 3. Production Migration Prerequisites

1. Capture a verified MongoDB Atlas backup/snapshot.
2. Run `node backend/src/scripts/indexAudit.js` and `node backend/src/scripts/migrationRunner.js` (dry-run) against production.
3. Obtain explicit owner approval and execute `NODE_ENV=production node backend/src/scripts/migrationRunner.js --apply --confirm-production`.
