# GymOS Unified Member ID & Biometric User ID Implementation Report

**Date:** 2026-12-07  
**Repository:** Man-and-Machine (GymOS)  
**Branch:** `main`

---

## 1. Root Cause of Previous Separate ID Generation

1. **Alphanumeric CRM ID vs. Numeric Hardware PIN:** `ClientProfile.clientId` was generated as `MM000001` via `ClientSequence.getNextClientId`, whereas eSSL X2008 / ZKTeco ADMS hardware (`validateNumericPin` / `STRICT_NUMERIC_PIN_RE = /^[1-9]\d{0,8}$/`) strictly requires positive 1–9 digit integers.
2. **Different Scoping Domains:** `clientId` was tenant-scoped (`${tenantId}:client`), while `biometricUserId` was device-scoped (`device:${deviceId}` in `BiometricPinSequence`).
3. **Different Lifecycle Timing:** `clientId` was assigned at profile creation (`ClientProfile.pre('save')`), whereas `biometricUserId` was allocated lazily during biometric enrollment (`biometricEnrollmentService.js`).

---

## 2. Previous vs. New Architecture

| Identifier | Previous Architecture | New Unified Architecture |
|---|---|---|
| **MongoDB ObjectID** | `675abc...` (internal relationships) | Retained unchanged (`_id`) |
| **GymOS Member ID** | `MM000001` (alphanumeric, separate) | `1001`, `1002`, ... (canonical numeric, tenant-scoped) |
| **Biometric User ID / PIN** | `1001`, `3021` (separate device-scoped) | `1001`, `1002`, ... (matches Member ID by default on compatible devices) |
| **Legacy Reference** | None | `ClientProfile.legacyMemberId` preserves `MM...` / `MEM-...` |

---

## 3. Files Inspected, Created, and Modified

### Files Created
- `backend/src/services/memberIdService.js` — Centralized, concurrency-safe tenant-scoped numeric Member ID allocator (`allocateNextMemberId`), collision detector (`findTenantIdCollisions`), import validator (`validateImportedMemberId`), and sequence advancer (`advanceMemberIdSequence`).
- `backend/src/services/biometricCompatibilityService.js` — Hardware PIN compatibility validation layer (`validateMemberIdForDevice`, `getDevicePinConstraints`).
- `backend/src/services/memberIdReconciliationService.js` — Idempotent legacy reconciliation, conflict detection, backup, and rollback service (`analyzeTenantReconciliation`, `reconcileTenantIds`, `rollbackReconciliation`).
- `backend/src/scripts/reconcileUnifiedMemberIds.js` — CLI runner defaulting to `--dry-run`, with `--apply`, `--tenant`, `--rollback`, and `--report`.
- `backend/src/testing/unifiedMemberBiometricId.test.js` — Isolated `mongodb-memory-server` verification suite (12 test groups).

### Files Modified
- `backend/src/models/ClientSequence.js` — Added `ensureSequenceFloor` and `getNextMemberNumericId`; updated `getNextClientId` to delegate to unified numeric sequence.
- `backend/src/models/ClientProfile.js` — Added `legacyMemberId`, `memberIdSource`, `idReconciliationStatus`, `{ tenantId: 1, legacyMemberId: 1 }` partial index, `memberIdService.allocateNextMemberId` in `pre('save')`, and `allowIdReconciliation` guard in `pre(['findOneAndUpdate', 'updateOne'])`.
- `backend/src/models/BiometricEnrollment.js` — Added `mappingType`, `isHardwareException`, `hardwareExceptionReason`.
- `backend/src/models/BiometricUserMapping.js` — Added `mappingType`.
- `backend/src/models/BiometricDevice.js` — Added `capabilities.pinConstraints`.
- `backend/src/services/biometricAdapters/deviceCatalog.js` — Added `pinConstraints` metadata for eSSL X2008.
- `backend/src/services/biometricEnrollmentService.js` — Added `resolveUnifiedBiometricPinForClient`, updated all 5 client enrollment entrypoints to use canonical Member ID when compatible, updated `allocateUniqueBiometricPin` to avoid collisions with Member IDs, and synced paired active branch devices (e.g., `CHECK_OUT` alongside `CHECK_IN`) with the same unified ID.
- `backend/src/controllers/adminController.js` — Included `legacyMemberId` in client search queries and response serialization.
- `frontend/src/components/Admin/BiometricAccessModal.jsx` — Unified Member ID display with subtle device explanation and legacy/exception badge when applicable.
- `frontend/src/pages/Client/BiometricAccess.jsx` — Unified Member ID display in member portal.
- `frontend/src/pages/Admin/Clients.jsx` — Unified Member ID search placeholder, registration completion badge, and biometric details display.
- `frontend/src/pages/Admin/BiometricDevices.jsx` — Updated manual enrollment label to reflect automatic Member ID usage.

---

## 4. Database Schema & Index Changes

- `ClientProfile`:
  - Added `legacyMemberId` (`String`, uppercase, default `''`), `memberIdSource`, `idReconciliationStatus`.
  - Added partial index `{ tenantId: 1, legacyMemberId: 1 }` (`partialFilterExpression: { legacyMemberId: { $type: 'string', $gt: '' } }`).
  - Retained existing `{ tenantId: 1, clientId: 1 }` unique partial index.
- `BiometricEnrollment`:
  - Added `mappingType`, `isHardwareException`, `hardwareExceptionReason`.
- `BiometricUserMapping`:
  - Added `mappingType`.
- `BiometricDevice`:
  - Added `capabilities.pinConstraints`.

---

## 5. Unified ID Generation & Hardware Compatibility

- **Atomic Allocation:** Uses MongoDB `findOneAndUpdate` with `$inc` on `${tenantId}:member_numeric` in `ClientSequence` (starting at `1001`, floor `1000`).
- **Collision Protection:** Checks `ClientProfile`, `BiometricUserMapping`, `BiometricEnrollment`, `TrainerProfile`, and `Employee` within the tenant before returning an ID.
- **Hardware Compatibility (`biometricCompatibilityService.js`):** Validates `NUMERIC_ONLY`, length `1–9`, value `1–999999999`, no leading zeros, no reserved PINs (`0`, `9999`), and no device-level user collision. Never silently truncates; falls back to controlled device-specific mapping with `isHardwareException: true`.

---

## 6. GymOS Connect & Backward Compatibility

- Inspected `gymos-connect/bridge/src/adms/requestHandler.js` and `renderClient.js`. GymOS Connect acts as a transparent LAN-to-cloud ADMS proxy, forwarding `ATTLOG`, `OPERLOG`, `getrequest` (`DATA UPDATE USERINFO PIN=<memberId>`), and `devicecmd` verbatim without truncating or altering PINs.
- Existing GymOS Connect installations remain 100% compatible without protocol changes.

---

## 7. Verification & Test Results (Measured)

### A. Unified Member & Biometric ID Suite (`node src/testing/unifiedMemberBiometricId.test.js`)
Executed against isolated `mongodb-memory-server`:
- `PASS: 1-2. New member registration generates canonical numeric Member ID (1001+) (144ms)`
- `PASS: 3,7,8. Biometric enrollment uses Member ID 1001 across Check-In and Check-Out devices (517ms)`
- `PASS: 4. Concurrent registration of 100 members in one tenant produces zero duplicates (2506ms)`
- `PASS: 5-6. Same numeric ID (1001) exists in isolated tenants & concurrent multi-tenant registration (907ms)`
- `PASS: 24. Member ID allocator skips existing Trainer and Employee biometric PINs (303ms)`
- `PASS: 9. Branch isolation prevents cross-branch attendance attribution without branch enrollment (511ms)`
- `PASS: 10,11,17,18. Check-in, check-out, deduplication, and membership expiry/suspension retain Member ID (316ms)`
- `PASS: 12,13,14,22. Legacy reconciliation dry-run, apply, conflict detection, idempotency & rollback (491ms)`
- `PASS: 15-16. Imported ID collision detection and sequence advancement (83ms)`
- `PASS: 19. Unauthorized modification of clientId via updateOne is blocked (5ms)`
- `PASS: 20. Cross-tenant query is rejected by tenantPlugin (4ms)`
- `PASS: 21. Device PIN length limitation triggers controlled hardware exception without truncation (13ms)`
- **Total:** **12 / 12 passed (0 failed)**

### B. Existing Backend Regression Suites
- `npm run test:safety` (`safetyGuard.test.js`): **PASS**
- `npm run test:biometric-setup` (`biometricDeviceSetup.test.js`): **PASS**

### C. GymOS Connect Suite
- `node --test tests/connect.test.js`: **4 / 4 passed (0 failed, 622.37ms)**

### D. Frontend Production Build
- `npm run build` (`vite build`): **PASS** (2,335 modules transformed, built in 52.64s)

---

## 8. Physical Hardware Verification Requirements & Limitations

- All biometric device verification in this phase was performed using simulated ADMS `ATTLOG` / `DATA UPDATE USERINFO` payloads and isolated in-memory MongoDB instances.
- **Physical eSSL X2008 verification** must be performed on-site before enabling `BIOMETRIC_REMOTE_USER_SYNC=true` in production for a new gym: confirm `DATA UPDATE USERINFO PIN=1001` creates user `1001` on the physical terminal and `ATTLOG` punches return `PIN=1001`.

---

## 9. Production Migration & Rollback Instructions

1. **Dry-Run (Default):**
   ```bash
   cd backend
   node src/scripts/reconcileUnifiedMemberIds.js --dry-run --tenant <TENANT_ID> --report ./reconcile-preview.json
   ```
2. **Apply (Per-Tenant):**
   ```bash
   node src/scripts/reconcileUnifiedMemberIds.js --apply --tenant <TENANT_ID> --report ./reconcile-applied.json
   ```
   A full JSON backup is automatically written to `backend/backups/unified-id-reconciliation-<timestamp>/backup.json`.
3. **Rollback:**
   ```bash
   node src/scripts/reconcileUnifiedMemberIds.js --rollback ./backups/unified-id-reconciliation-<timestamp>
   ```

---

## 10. Final Production Readiness Verdict

**READY FOR PRODUCTION ROLLOUT (with physical eSSL X2008 spot-check on first live tenant).**  
All software architecture, concurrency safety, multi-tenant isolation, legacy reconciliation, rollback, frontend UI, and GymOS Connect compatibility checks passed without errors.
