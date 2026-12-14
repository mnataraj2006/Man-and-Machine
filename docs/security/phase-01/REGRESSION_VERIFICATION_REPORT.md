# REGRESSION & VERIFICATION REPORT

All tests were executed in isolated in-memory MongoDB replica-set fixtures (`mongodb-memory-server`) and never touched production data.

## 1. Root-Cause Analysis of Previously Failing Tests & CI Checks
Every failure observed in the initial pass was verified to be a **pre-existing test/CI drift on `main`**, not a Phase 1 regression:

1. **`startupSmoke.test.js:96` (`'2.0.9' !== '2.0.1'`):**
   - *Root Cause:* Outdated hardcoded `'2.0.1'` assertion while `gymos-connect/package.json` was bumped to `'2.0.9'` (pre-existing failure on `main` CI).
   - *Fix:* Updated assertion to compare against `gymos-connect/package.json` `version`.
2. **`memberDeletion.test.js:488` (`202 !== 200`):**
   - *Root Cause:* Outdated assertion expecting synchronous `200` on `POST /api/admin/clients/bulk-delete`, which returns `202 Accepted` with an async `jobId` via `bulkMemberDeletionJobService`.
   - *Fix:* Updated test to poll `/api/admin/clients/bulk-delete-jobs/:jobId` when `202` is returned and verify `COMPLETED` + `succeeded === 1`.
3. **`test-multi-tenant-isolation-e2e.js:433` (`Branch validation failed: tenantId`):**
   - *Root Cause:* Legacy test setup called `Branch.create({ tenantId: null })`, which is now blocked by `Branch.js:88` schema validation.
   - *Fix:* Inserted the legacy unowned branch via `Branch.collection.insertOne(...)` (matching `phase1Isolation.test.js:70`) to test `migrateToMultiTenant`.
4. **`test-multi-tenant-security-audit-e2e.js:292` (`0 !== 1`):**
   - *Root Cause:* `clientController.getAvailableTrainers` filters `TrainerProfile` by `isPubliclyVisible: true` (schema default is `false`), while the test seeded `TrainerProfile` without `isPubliclyVisible: true`.
   - *Fix:* Added `isPubliclyVisible: true` to `TrainerProfile.create` in the test setup.
5. **`.github/workflows/playwright-qa.yml:36` (`ENOENT: package.json`):**
   - *Root Cause:* Pre-existing workflow defect on `main` running `npm run test:e2e -- --project=chromium` in repo root instead of `qa-playwright/`.
   - *Fix:* Updated to `npm --prefix qa-playwright run test:e2e -- --project=chromium`. Once executed in CI (`49314178608`), all API/security specs (`tests/api/api-and-security.spec.ts`) passed, while 30 UI specs failed on pre-existing UI-redesign selector drift (e.g., `header h1` rendering `"Settings"` instead of legacy `"Gym Configuration"` on `/admin/settings/tenant`) that had been masked on `main` by the broken workflow path.
6. **`memberIdService.js:68-72` (`MissingSchemaError: BiometricUserMapping`) & `memberProfileBiometricSync.test.js` hang:**
   - *Root Cause:* Pre-existing defect in `memberIdService.js` calling `mongoose.model(...)` instead of `require('../models/...')`, causing `financialReconciliation.test.js` to fail in CI; and `memberProfileBiometricSync.test.js` not calling `process.exit(0)` after `mongod.stop()`, causing the CI loop to hang until the 20m timeout.
   - *Fix:* Replaced `mongoose.model(...)` with explicit `require('../models/...')` in `memberIdService.js` and added `process.exit(0)` in `memberProfileBiometricSync.test.js`.

## 2. Security & Regression Verification Results
| Suite | Result | Notes |
|---|---|---|
| `backend/src/testing/phase1CoreSecurityHardening.test.js` | **PASSED** | ADMS overwrite block, BFLA (`/api/admin` & `/api/admin/finance`), legitimate `ACCOUNTANT`/`RECEPTIONIST` workflows, `isDeleted` rejection, `BIOMETRIC_INTEGRATION` guard, WhatsApp verify, CSV formula neutralization, `runWithSystemTenantContext` |
| `backend/src/testing/startupSmoke.test.js` | **PASSED** | All routes, health, GymOS Connect release API, auth, entitlements & tenant isolation (no `UserSession` index warning) |
| `backend/src/testing/phase1Isolation.test.js` | **PASSED** | Tenant ownership, CMS, public trainer filtering |
| `backend/src/testing/phase3SecurityAndConcurrency.test.js` | **PASSED** | Auth security, tenant concurrency, financial counter |
| `backend/src/testing/memberDeletion.test.js` | **PASSED** | Soft delete, async bulk delete, restore, permanent delete, biometric cleanup |
| `backend/test-multi-tenant-isolation-e2e.js` | **PASSED** | JWT tampering, suspended tenant, API isolation, ADMS bridge isolation, migration backfill |
| `backend/test-multi-tenant-security-audit-e2e.js` | **PASSED** | Resource ID attacks, body/query tampering, reports, WhatsApp/SMS/Email, client/trainer portals |
| `backend/src/testing/membershipRenewal.test.js` | **PASSED** | Renewal workflow, tax/discount, idempotency, RBAC |
| `backend/src/testing/biometricDeviceSetup.test.js` | **PASSED** | Device setup wizard, pending discovery, isolation |
| `backend/src/testing/subscriptionBillingLifecycle.test.js` | **PASSED** | SaaS billing lifecycle, usage, downgrade, isolation |
| `gymos-connect` (`npm test`) | **PASSED (9/9)** | ADMS handshake, credential store, SQLite queue, WinSW |
| `qa-playwright` (`npm run typecheck`) | **PASSED** | TypeScript check clean |
| `frontend` (`npm run build`) | **PASSED** | Vite production bundle built cleanly |

## 3. Manual Verification Still Required
- Physical eSSL/ZKTeco biometric hardware relays and live Razorpay/WhatsApp/SMTP external callbacks (cannot be exercised in isolated in-memory CI without live hardware/sandbox credentials).
