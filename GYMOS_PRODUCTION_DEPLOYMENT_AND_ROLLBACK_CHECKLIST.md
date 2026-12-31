# GymOS Production Deployment & Rollback Checklist

## Release Gate Status
- **Current Verdict:** **READY FOR STAGING** (do not merge/deploy to production until all unchecked items below are completed).

## Pre-Deployment Checklist
- [x] Phase 1 & Phase 2 code fixes verified on `audit/saas-core-business-integrity`
- [x] Multi-process distributed quota concurrency verified (`2 / 10 / 50 / 100` concurrent requests -> 1 winner)
- [x] `maxAdmins` & `storageMb` enforcement implemented and tested
- [x] `suspendSubscription` / `reactivateSubscription` P0 bug fixed & cache invalidation added
- [x] `biometricDeviceService.js` missing `entitlementService` import fixed
- [x] `ensureDefaultPlans()` includes `MIGRATION_CENTER` for Premium plans
- [x] `bulkMemberDeletionJobService.js` fallback worker platform context fixed
- [x] `finalizeCapturedPayment` crash recovery (`activationStatus`) implemented & tested
- [x] Private `/uploads/*` directories blocked from unauthenticated static access
- [x] Windows DPAPI `stdin` piping hardened in `gymos-connect` (`2/2` and `7/7` tests PASS)
- [x] `tenantStorageService.js` wired into all 4 upload/delete paths (`employeeService`, `trainerPhotoService`, `tenantConfigService`, `settingsCenterController`)
- [x] `SUSPENDED` membership status explicitly denied in `evaluateMembershipValidity()` (`test-phase-5` 21/21 PASS)
- [x] `RESERVATION_GUARD_MS` raised from 10s to 120s for long-running reservations
- [x] `membershipRenewal.test.js:322` and `test-adms-table-mismatch-e2e.js:220` resolved and passing
- [x] Frontend production build green (`41.25s`)
- [ ] Owner sign-off on `GYMOS_SAAS_COMMERCIAL_POLICY_APPROVAL.md`
- [ ] Production MongoDB snapshot backup completed & ID logged
- [ ] `node src/scripts/migrateTenantScopedIndexes.js --dry-run` reviewed in staging & production
- [ ] Production environment variables verified (`JWT_SECRET`, `ADMS_SHARED_SECRET` / bridge tokens, Razorpay LIVE keys, `REDIS_URL`)
- [ ] Physical eSSL/ZKTeco ADMS hardware acceptance test completed
- [ ] Windows host DPAPI ACL & WinSW service upgrade verified

## Rollback Plan
1. Revert backend/frontend deployment to previous release tag (commit before PR #31).
2. Clear Redis/L1 entitlement & config caches to avoid stale schema assumptions.
3. If `migrateTenantScopedIndexes.js --execute` ran and rollback is needed, restore MongoDB from the pre-deployment snapshot.
4. Keep `SaasPayment.activationStatus` and `TenantUsageCounter.reservationVersion`/`storageBytes` fields (additive, backward-compatible).
5. Verify health endpoint, login, member creation, biometric heartbeat, and billing overview after rollback.
