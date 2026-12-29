# GymOS — SaaS Core Test Execution Report

All results below are exact, measured outputs executed on branch `audit/saas-core-business-integrity` on `2026-12-29` (`NODE_ENV=test`).

## 1. Syntax & Build Verification

| Check | Command | Result |
|---|---|---|
| Modified JS Syntax | `node --check <file>` across all 54 modified JS files | **PASS** (54 checked, 0 syntax failures) |
| Frontend Production Build | `npm --prefix frontend run build` | **PASS** (2,431 modules transformed, built in 1m 4s, 0 errors) |
| GymOS Connect Unit Tests | `npm --prefix gymos-connect test` | **PASS** (9/9 passed, 0 failed, 0 skipped) |

## 2. Automated Backend Test Suites Executed

| Suite | Result | Details |
|---|---|---|
| `backend/src/testing/startupSmoke.test.js` | **PASS** | All routes, health, v2.0.1 release API, auth, entitlements, tenant isolation verified |
| `backend/src/testing/saasCoreBusinessAudit.test.js` | **PASS (23/23)** | 5 independent tenants (Trial, Basic, Premium, Expired, Custom Enterprise), cross-tenant isolation, `HALF_YEARLY` checkout, concurrent verify+webhook capture, `planSnapshot` refresh, `customPriceOverride` reset, scheduled downgrade sweep, XSS escape, month-end/leap-year math, MRR `/6`, **2/10/50/100 concurrent slot race tests (exact 1 winner each)**, `AccessController.isEnabled`, L1 cache eviction, CSV formula neutralization |
| `backend/src/testing/saasActiveMemberLimit.test.js` | **PASS** | Expired, no-membership, deleted, frozen, reversed, duplicate & cross-tenant excluded; boundary allowed & blocked at limit |
| `backend/src/testing/phase1Isolation.test.js` | **PASS** | Branch tenant ownership, same-city independence, tenant CMS & preview isolation, public trainer eligibility |
| `backend/src/testing/finalP0SecurityRegressions.test.js` | **PASS (6/6)** | All 6 P0 security regression tests passed |
| `backend/src/testing/phase1CoreSecurityHardening.test.js` | **PASS (7/7)** | All 7 security control groups passed after adding `DATA_EXPORTS` to test plan fixture |
| `backend/src/testing/sandboxPaymentTesting.test.js` | **PASS** | All sandbox payment testing E2E tests passed |
| `backend/src/testing/subscriptionBillingLifecycle.test.js` | **PASS** | Passed after updating test fixture to include an active `Membership` per policy commit `716331e` |
| `backend/src/testing/phase2CacheRegistry.test.js` | **PASS** | Cache registry verified (cold=47.62ms, warm=0.23ms, flushDeleted=8) |
| `backend/src/testing/registrationOutboxReliability.test.js` | **PASS** | Passed after adding top-level `saasUsageEntitlementService` import in `adminController.js` |
| `backend/src/testing/financialReconciliation.test.js` | **PASS** | Deterministic reconciliation, balance invariant, partial/full payments, branch & tenant isolation |
| `backend/src/testing/memberPaymentsBilling360.test.js` | **PASS** | Member Profile 360 & Payments 360 calculations, strictPopulate, refund & tenant isolation |
| `backend/src/testing/membershipUpgrade.test.js` | **PASS (7/7)** | Passed after adding active `SaasSubscription` fixture to test tenant |
| `backend/test-multi-tenant-isolation-e2e.js` | **PASS** | JWT tampering, suspended blocking, cross-tenant API, ADMS bridge, migration backfill |
| `backend/test-multi-tenant-security-audit-e2e.js` | **PASS** | Resource ID attacks, body/query manipulation, reports, SMS/Email/WhatsApp, portals |
| `backend/test-phase-8-production-readiness-e2e.js` | **PASS** | envValidator, security headers, migrations, encrypted backup/restore, load benchmark (140.85 RPS, 0 errors) |

## 3. Pre-Existing Failing Legacy Suites (Exact Failures Documented)

These 5 suites failed due to **pre-existing test fixture drift** rather than regressions introduced by this audit (not weakened or skipped silently):

| Suite | Exact Failure | Root Cause |
|---|---|---|
| `backend/src/testing/membershipRenewal.test.js` | Line 322: `actual: 'SYNC_QUEUED_DEVICE_OFFLINE'`, `expected: 'ACCESS_UNCHANGED_ELIGIBLE'` | Pre-existing biometric offline status assertion (code path not modified in this audit) |
| `backend/test-phase-6-saas-billing-e2e.js` | Line 178: `400 !== 201` on `POST /api/billing/platform/plans` | Legacy test sends `enabledFeatures: ['BIOMETRIC_INTEGRATION', 'EMAIL_NOTIFICATIONS']` without prerequisite dependency features (`GYM_ADMINISTRATION`, `CLIENT_MANAGEMENT`, `ATTENDANCE_TRACKING`) |
| `backend/test-phase-5-biometric-e2e.js` | Line 239: `404 !== 403` on cross-tenant `GET /api/biometric/devices/:devA` | Pre-existing `tenantPlugin` hardening intentionally returns `404` instead of `403` to avoid leaking cross-tenant ID existence |
| `backend/test-phase-7-platform-control-e2e.js` | Line 206: `403 !== 200` on `PATCH /api/platform/tenants/:id/status` | Pre-existing `requireStepUp` middleware enforces step-up token on tenant status changes; legacy test omits step-up token |
| `backend/test-biometric-checkin-checkout-e2e.js` & `backend/test-adms-table-mismatch-e2e.js` | `ValidationError: Branch must belong to a gym tenant.` | Legacy tests create `Branch` without `tenantId` |

## 4. Measured Execution Summary

- **Backend suites executed (final state per suite):** 22 suites (16 passed, 6 failed due to pre-existing fixture drift noted above)
- **GymOS Connect test suite:** 1 suite (9/9 passed, 0 failed)
- **Frontend build:** 1/1 passed
- **CI Integration:** `.github/workflows/ci-cd.yml` auto-discovers `src/testing/*.test.js`, so `saasCoreBusinessAudit.test.js` runs automatically on every push/PR to `main`.
- **Skipped / Not Executed:** Live Razorpay charges/refunds, physical eSSL/ZKTeco X2008 terminal pushes, and full Playwright browser suite against live staging DB.
