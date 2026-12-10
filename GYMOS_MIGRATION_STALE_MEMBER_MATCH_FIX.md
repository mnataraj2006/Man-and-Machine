# GymOS — Migration Center Stale Member Match Fix

## 1. Exact Root Cause

Even after all members were soft-deleted or permanently deleted from GymOS, uploading the same migration file (e.g. 243 members) caused records to be misclassified as **Existing Match** (`VERIFIED_MATCH`) instead of **New Member** (`NEW_MEMBER`) or **Deleted Member** (`ARCHIVED_MATCH`).

Four compounding defects in `backend/src/services/migrationReconciliationService.js` caused this:

1. **Unconditional Historical Staging Match (`priorProcessedDocs`)**:
   - `stageAndReconcileSourceRows` queried `MigrationStagingRecord` (`executionStatus: 'PROCESSED'`) by `sourceIdentityKey` and unconditionally set `isPriorImported = true`, classifying rows as `VERIFIED_MATCH` (`Existing Match`) and `resolutionAction = 'SKIP'` even after `createdTargetId` had been soft-deleted or permanently deleted from `ClientProfile` or `Employee`.
2. **`INACTIVE` Treated as `ARCHIVED_MATCH`**:
   - Lookups (`clientByPinMapping`, `clientByLegacy`, `clientByDirectId`, `phoneMatches`) treated `status === 'INACTIVE'` (expired/paused non-deleted members) as `ARCHIVED_MATCH` instead of checking `isDeleted === true`.
3. **Incomplete Direct Member ID Lookup**:
   - `clientByDirectId` only checked `byClientId.get(pin)` and omitted `byClientId.get(legId)`.
4. **Unfiltered Biometric Mappings & Ignored Pending Device Deletions**:
   - `BiometricUserMapping` lookups did not filter out orphaned mappings where `clientProfileId` no longer existed, and did not check `BiometricDeviceCommand` (`accessControlAction: 'DELETE_USER'`, `status: { $in: ['PENDING', 'SENT'] }`) for pending biometric cleanup.
5. **Leading-Zero Biometric PIN Rejection**:
   - `validateNormalizedRow` validated `biometricPin` using `isValidNumericMemberId`, which rejected valid leading-zero machine PINs such as `00101`.

---

## 2. Backend Matching & Reconciliation Improvements

### Live-Target Verification (`backend/src/services/migrationReconciliationService.js`)
- Preloads `BiometricDeviceCommand` (`accessControlAction: 'DELETE_USER'`, `status: { $in: ['PENDING', 'SENT'] }`) into `pendingDeletePins`.
- Builds live `clientByIdMap` and `employeeByIdMap` for the current tenant.
- Resolves `priorProcessedDocs` with `createdTargetId` and `createdTargetModel` against live `ClientProfile` / `Employee` collections:
  - `priorLiveTargetByKey`: target still exists and is not deleted -> `VERIFIED_MATCH`.
  - `priorSoftDeletedByKey`: target exists with `isDeleted: true` -> `ARCHIVED_MATCH` ("Deleted Member — Restore or Resolve").
  - `priorPermanentlyDeletedKeys`: target no longer exists -> **never** classified as `VERIFIED_MATCH`; evaluated against live identifiers and biometric state so it classifies as `NEW_MEMBER` ("New Member — Previously imported profile was permanently deleted").
- Checks `pendingDeletePins.has(pin)` -> `PIN_CONFLICT` ("Biometric cleanup pending on device").
- Checks `hasUnmappedDeviceMapping` (device mapping exists without a live `clientProfileId`) -> `UNMATCHED_BIOMETRIC` ("New Member — Existing Device User").
- Checks `isDeleted === true` exclusively (not `status === 'INACTIVE'`) for `ARCHIVED_MATCH`.
- Checks both `pin` and `legId` in `byClientId`.
- Relaxes `biometricPin` validation in `validateNormalizedRow` to accept 1–9 numeric digits (`Number(pin) > 0`), preserving leading zeros like `00101` as strings.
- Same live-target verification applied to `EMPLOYEES` (staff migration) so permanently deleted employees classify as `NEW_MEMBER` rather than `VERIFIED_MATCH`.

### Preview Summary & Filtering
- **`backend/src/services/migrationExecutionService.js`**:
  - Updated `generateMigrationPreview` to track `biometricConflicts`, `deletedMembers`, and `existingDeviceUsers` separately from `newMembers` and `existingMembers`.
  - Added `dashboardCache.invalidateAdminDashboards(tenantId)` on `executeMigrationSession` completion and `executeMigrationRollback` completion.
- **`backend/src/controllers/migrationController.js`**:
  - Updated `listStagingRecords` classification filters to support `BIOMETRIC_CONFLICT` (`PIN_CONFLICT`, `DEVICE_CONFLICT`), `EXISTING_DEVICE_USER` (`UNMATCHED_BIOMETRIC`), `ARCHIVED_MATCH` (`Deleted Members`), and narrowed `ID_CONFLICT` to `['EXISTING_CONFLICT', 'MANUAL_REVIEW']`.

### Safe Stale Reference Diagnostic & Repair
- Added `diagnoseAndRepairStaleMemberReferences({ tenantId, dryRun })` in `backend/src/services/migrationReconciliationService.js`.
- Exposed `GET /api/migration/stale-references/diagnose` (dry-run) and `POST /api/migration/stale-references/repair` in `backend/src/routes/migrationRoutes.js`, `backend/src/controllers/migrationController.js`, and `frontend/src/services/migrationService.js`.
- Safely removes orphaned `BiometricUserMapping` / `BiometricEnrollment` (respecting pending `DELETE_USER` commands), marks orphaned `ACTIVE`/`PAUSED` `Membership` records as `CANCELLED` (preserving records), invalidates tenant dashboard caches, and preserves all `Payment`, `Invoice`, `Attendance`, `MigrationSession`, `MigrationStagingRecord`, `Employee`, and `PlatformAuditLog` records.

---

## 3. Frontend Preview UI Updates

- Updated `frontend/src/pages/Admin/MigrationCenter.jsx`:
  - Added filter pills: `All Records`, `New Members`, `Existing Matches`, `Deleted Members`, `Duplicates`, `ID Conflicts`, `Biometric Conflicts`, `Existing Device Users`, `Invalid Records`, and `Needs Review`.
  - Updated per-row classification badges and explanations (`New Member`, `Existing Match`, `Deleted Member — Restore or Resolve`, `New Member — Existing Device User`, `Biometric Conflict`, `ID Conflict`, `Duplicate`, `Invalid Record`).

---

## 4. Functional Verification Results (Simulated Hardware / Isolated `mongodb-memory-server`)

> Note: Physical biometric hardware was not attached; device state and `BiometricDeviceCommand` / `BiometricUserMapping` records were simulated in isolated `mongodb-memory-server` test runs.

1. **`backend/src/testing/migrationStaleMatch243.test.js`** — **PASSED** (`exit code 0`):
   - **Scenario A (243-Member Initial Import & Re-upload)**: All 243 records (including `00101`, `1649`, `1862`, `97`) classified as `New Member`, imported cleanly preserving `legacyMemberId: '00101'` and `BiometricUserMapping.biometricUserId: '00101'`; re-uploading classified all 243 as `Existing Match`.
   - **Scenario B (Soft Deletion of 243 Members)**: Re-uploading classified all 243 as `Deleted Member` (`ARCHIVED_MATCH`, `existingMembers: 0`, `newMembers: 0`); `classification=ARCHIVED_MATCH` filter returned all 243.
   - **Scenario C (Permanent Deletion of 243 Members)**: With `MigrationStagingRecord` history, `Payment`, and `Attendance` preserved, re-uploading the 243-member CSV classified `totalRecords: 243`, `newMembers: 243`, `existingMembers: 0`, `deletedMembers: 0`, `idConflicts: 0`, `biometricConflicts: 0`, and re-import created all 243 members cleanly.
   - **Scenario D (Biometric Device Conflicts)**: Verified pending `DATA_DELETE_USERINFO` (`DELETE_USER`) command triggers `PIN_CONFLICT`, unmapped device user triggers `UNMATCHED_BIOMETRIC` (`New Member — Existing Device User`), and active employee PIN triggers `PIN_CONFLICT`.
   - **Scenario E (Staff Re-import + Stale Reference Diagnostic/Repair + Tenant Isolation)**: Verified permanently deleted employee re-imports as `New Member`, `diagnose` + `repair` cleans orphaned mappings/memberships and invalidates cache while preserving `Payment` and `Attendance`, and Tenant B data remains isolated.
2. **`backend/src/testing/staffMigration.test.js`** — **PASSED** (`ALL_STAFF_MIGRATION_TESTS_PASSED`).
3. **`backend/src/testing/memberStatsAndBulkDeletion.test.js`** — **PASSED** (`ALL_MEMBER_STATS_AND_BULK_DELETION_TESTS_PASSED`).
4. **`frontend/` `npm run build`** — **PASSED** (`vite build` succeeded in 16.78s).

---

## 5. Files Modified / Created

- `backend/src/services/migrationReconciliationService.js`
- `backend/src/services/migrationExecutionService.js`
- `backend/src/controllers/migrationController.js`
- `backend/src/routes/migrationRoutes.js`
- `frontend/src/services/migrationService.js`
- `frontend/src/pages/Admin/MigrationCenter.jsx`
- `backend/src/testing/migrationStaleMatch243.test.js`
- `GYMOS_MIGRATION_STALE_MEMBER_MATCH_FIX.md`

---

## 6. Remaining Issues and Limitations

- Physical biometric hardware synchronization (eSSL X2008 / ADMS live device roundtrip) was simulated via `BiometricDeviceCommand` and `BiometricUserMapping` documents and was not tested against physical hardware.
- `impeccable.cmd` CLI was not present in the local PATH during verification; frontend verification relied on `vite build` (`npm run build`).
