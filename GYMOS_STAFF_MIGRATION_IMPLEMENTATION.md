# GymOS — Staff & Employee Migration Implementation Report

## 1. Existing Architecture Findings & Reused Components

GymOS's existing Migration Center already provided a modular pipeline:
- `MigrationSession`, `MigrationJob`, `MigrationStagingRecord` (MongoDB-backed staging, chunked execution, audit logs, and BullMQ/MongoDB job runner).
- `migrationParserService.js` (CSV/XLSX/XLS parsing, header detection, formula neutralization, and template generation).
- `migrationColumnMapperService.js` (deterministic offline column mapping engine).
- `migrationReconciliationService.js` and `migrationExecutionService.js` (batch staging, conflict resolution, preview, approval, and execution).

All of these components were extended cleanly for `EMPLOYEES` without duplicating the migration engine or breaking Member migration.

---

## 2. New Staff Migration Features

- **Migration Center Entry Page (`MigrationCenter.jsx`)**:
  - Added an entry overview with two clearly differentiated migration paths: **Members** and **Staff & Employees**, plus **Recent Migration History** tagged by migration type (`Members` vs `Staff & Employees`).
- **Guided 5-Step Staff Migration Wizard (`StaffMigrationWizard.jsx`)**:
  1. **Upload File**: Supports CSV, XLSX, and XLS, plus downloadable Employee Templates (`XLSX` / `CSV`).
  2. **Map Fields**: Auto-suggested + manual mapping for all 17 Employee fields (plus explicit ignore option).
  3. **Branch, Department, Designation & Biometric Setup**: Default branch + source branch mapping, auto-detected department/designation mapping to existing GymOS values, biometric mode (`Import employees only`, `Link existing biometric users`, `Create new biometric users`), multi-device selection (online/offline status), existing device user discovery, and biometric consent confirmation.
  4. **Validation, Conflicts & Preview**: Summary counts, filterable staging table, inline conflict resolution (`Create New`, `Link Existing`, `Update Existing`, `Skip`), and downloadable `errors.csv`.
  5. **Import & Sync Progress**: Live server-side progress bar, final counts, biometric sync pending count, and downloadable report.

---

## 3. Supported File Formats & Employee Fields

- **Formats**: CSV, XLSX, XLS.
- **Employee Template (`generateImportTemplate` in `migrationParserService.js`)**:
  - Formats `biometricPin`, `phone`, and `legacyEmployeeId` columns as Text (`@`) in Excel `.xlsx` templates to preserve leading zeros (e.g. `00101`).
  - Includes `Field_Guide` worksheet documenting required/optional fields and valid enum values.
- **Supported Fields (`FIELD_DEFINITIONS.EMPLOYEES`)**:
  - **Personal**: `fullName`, `legacyEmployeeId`, `phone`, `email`, `gender`, `dateOfBirth`, `address`.
  - **Employment**: `branchName`, `department`, `designation`, `joiningDate`, `employmentType` (`FULL_TIME`, `PART_TIME`, `CONTRACT`, `TEMPORARY`, `INTERN`, `OTHER`), `employmentStatus` (`ACTIVE`, `ON_LEAVE`, `INACTIVE`, `RESIGNED`, `TERMINATED`), `exitDate`.
  - **Biometric**: `biometricPin`, `deviceSerial`, `deviceName`.

---

## 4. Employee ID Allocation & Biometric PIN Preservation Strategy

- **Company Employee ID**: Generated atomically via `employeeService.getNextEmployeeId({ tenantId })` (`EMP001`, `EMP002`, ...), continuing from the existing tenant sequence and never reusing deleted IDs. The source platform's ID is preserved in `Employee.legacyEmployeeId`.
- **Biometric Machine PIN**: Stored strictly as a string, preserving leading zeros (`00101` stays `00101`), never replaced by the generated company `employeeId`.
- **Existing Biometric User Linking (`LINK_EXISTING`)**: Creates `BiometricUserMapping` (`ACTIVE`) and `BiometricEnrollment` (`DEVICE_USER_READY`) without overwriting device templates or sending unnecessary user-creation commands.
- **New Biometric User Registration (`CREATE_NEW`)**: Calls `startStaffBiometricEnrollment` to queue `BiometricDeviceSyncJob` for online/offline devices without failing the employee import if a device is temporarily offline.
- **Inactive Employee Guard**: Employees imported with `INACTIVE`, `RESIGNED`, or `TERMINATED` status are never granted biometric access.

---

## 5. Duplicate Detection & Conflict Resolution

- Detects in-file duplicates (`biometricPin`, `legacyEmployeeId`, `phone`) and existing `Employee` matches (`legacyEmployeeId`, `employeeId`, `phone`, `email`).
- Detects member-to-employee and employee-to-employee biometric PIN collisions (`PIN_CONFLICT`).
- Supports `CREATE_NEW`, `LINK_EXISTING`, `UPDATE_EXISTING`, and `SKIP` resolutions per staged row.
- Fixed `restageSession` in `migrationController.js` to clear `PENDING` staging rows before re-staging so updated column and department/designation mappings take effect immediately.

---

## 6. Database & API Changes

- `backend/src/models/Employee.js`: Added `legacyEmployeeId`.
- `backend/src/models/MigrationSession.js`: Added `migrationType` (`MEMBERS` | `STAFF`) and staff config fields (`staffBiometricMode`, `departmentMappings`, `designationMappings`, `createMissingDepartments`, `createMissingDesignations`, `staffBiometricConsentConfirmed`).
- `backend/src/models/MigrationStagingRecord.js`: Added `matchedEmployeeId` and `UPDATE_EXISTING` resolution action.
- `backend/src/routes/migrationRoutes.js` & `migrationController.js`: Added `GET /api/migration/sessions/:id/staff-options`, updated `createSession` for `migrationType`, and supported `action || resolutionAction` in `resolveConflict`.

---

## 7. Security & Tenant Isolation

- All migration endpoints remain protected by `protect`, `authorize('GYM_OWNER', 'GYM_ADMIN', 'ADMIN')`, `requireMigrationEntitlement`, and `tenantId` scoping.
- Biometric consent is explicitly recorded via `BiometricConsent` (`subjectType: 'EMPLOYEE'`) when confirmed by the administrator.

---

## 8. Functional & Build Verification Results

- **Staff Migration Isolated Test Suite (`node backend/src/testing/staffMigration.test.js`)**: **PASSED** (`ALL_STAFF_MIGRATION_TESTS_PASSED`) against `mongodb-memory-server`:
  - Employee XLSX/CSV template generation with leading-zero `00101` preservation.
  - Staff CSV upload, automatic column detection, department/designation mapping (`Reception` → `Front Desk`), and `restageSession`.
  - Member vs Employee PIN collision detection (`PIN_CONFLICT` on `2001`).
  - Atomic `EMP002` / `EMP003` continuation from existing `EMP001`, `legacyEmployeeId` preservation, leading-zero PIN `00101` preservation, `BiometricConsent` creation, and `RESIGNED` employee biometric restriction.
  - Migrated employee attendance punch mapped to `employeeId` with `clientProfileId: null`.
- **Frontend Production Build (`npm run build` in `frontend/`)**: **PASSED** (13.19s).
- **Impeccable UI Detector**: **PASSED** (`[]` — 0 findings).
- **Playwright UI Verification**: Verified Migration Center entry page (`Members` vs `Staff & Employees` + `Recent Migration History`) and Step 1 of the Staff Migration wizard against Vite preview with mocked APIs.

---

## 9. Files Modified

- `backend/src/models/Employee.js`
- `backend/src/models/MigrationSession.js`
- `backend/src/models/MigrationStagingRecord.js`
- `backend/src/services/migrationColumnMapperService.js`
- `backend/src/services/migrationParserService.js`
- `backend/src/services/migrationReconciliationService.js`
- `backend/src/services/migrationExecutionService.js`
- `backend/src/controllers/migrationController.js`
- `backend/src/routes/migrationRoutes.js`
- `backend/src/testing/staffMigration.test.js` (new)
- `frontend/src/services/migrationService.js`
- `frontend/src/components/Admin/StaffMigrationWizard.jsx` (new)
- `frontend/src/pages/Admin/MigrationCenter.jsx`

---

## 10. Remaining Issues & Testing Limitations

- Physical biometric terminal hardware was not connected during testing; device user discovery and attendance punches were verified using simulated device records and `biometricDeviceService.processAttendanceEvent`.
- Existing `migrationCenter.test.js` (line 239) and `universalMigrationUpgrade.test.js` (subtest 6) have pre-existing fixture expectations unrelated to staff migration.
