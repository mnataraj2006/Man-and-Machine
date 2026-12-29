# GymOS — SaaS Core Remediation Report

All confirmed P0 and P1 defects remediated on branch `audit/saas-core-business-integrity`:

## 1. Models, Indexes & `tenantPlugin`
- **`backend/src/models/WhatsAppMessage.js`** — Applied `.plugin(tenantPlugin, { compoundDateIndex: true })` and changed `{ eventKey: 1 }` to tenant-scoped `{ tenantId: 1, eventKey: 1 }` (partial unique) and `{ tenantId: 1, providerMessageId: 1 }`.
- **`backend/src/models/BulkEmployeeJob.js`, `TenantExportJob.js`, `TenantUsageCounter.js`** — Applied `.plugin(tenantPlugin)` for fail-closed runtime scoping (no duplicate index on `TenantExportJob`).
- **`backend/src/models/SaasPayment.js`, `SaasInvoice.js`** — Added `'HALF_YEARLY'` to `billingInterval` enum; added `'PENDING'` to `SaasPayment.refund.status` enum.
- **`backend/src/models/EmailLog.js`, `SmsLog.js`, `AttendanceNotification.js`, `AccessControlEvent.js`, `SaasCoupon.js`** — Scoped unique indexes by `tenantId`.
- **`backend/src/models/plugins/tenantPlugin.js`** — Hardened against `$rename` touching `tenantId`, aggregation pipeline updates (`Array.isArray(upd)`), and added `pre('bulkWrite')` fail-closed guard.

## 2. Authentication, RBAC, CORS & Step-Up
- **`backend/src/middleware/authMiddleware.js`** — Projected `authorizedBranchIds` and `branchAccessScope`, asserted `tenantId` match in `customroles` `$lookup`, tightened `/api/billing/` suspension bypass boundary, allowed `GYM_OWNER` billing recovery access.
- **`backend/src/server.js`** — Fixed `req.rawBody` capture for `/api/whatsapp/webhook` using `startsWith`; added `x-step-up-token` and `x-session-id` to CORS `allowedHeaders`.
- **`backend/src/config/envValidator.js`** — Checked both `PAYMENT_MODE=live` and `SAAS_BILLING_MODE=live`.
- **`backend/src/services/stepUpAuthService.js`** — Failed closed (`403 STEP_UP_ACTION_INVALID`) on unrecognized step-up actions.
- **`backend/src/services/authService.js`** — Added MFA attempt lockout counter and blocked activation for deleted users or suspended/archived tenants.

## 3. SaaS Subscriptions, Entitlements, Quotas & Billing
- **`backend/src/services/saasUsageEntitlementService.js`** —
  - Real-time expiration checks (`trialEndDate`, `gracePeriodEnd`, `cancelAtPeriodEnd`).
  - `countActiveMembersForTenant`: IST `endOfToday` startDate check + support for `clientProfileId: null` memberships.
  - `reconcileTenantUsage`: fixed `AccessController.isEnabled` count, preserved existing integration count on query error, added per-tenant monotonic `RESERVATION_EPOCH` + `RECONCILE_INFLIGHT` coalescing so concurrent atomic reservations are never overwritten downward.
  - Fixed unlimited monthly rollover reset bug and bounded `ENTITLEMENT_CACHE` (2,000 entries).
- **`backend/src/services/saasSubscriptionService.js`** —
  - UTC month-end clamping in `addMonths`/`addDays`.
  - Atomic conditional payment capture (`findOneAndUpdate`) preventing double period extension on concurrent verify+webhook.
  - Webhook amount/currency verification and `SANDBOX` -> `LIVE` block.
  - Prevented invalid signature replay from downgrading `CAPTURED`/`REFUNDED` payments.
  - Refreshed `planSnapshot`/`planVersion` and cleared `customPriceOverride` on plan change.
  - Enforced `isCustom`/`assignedTenantIds` plan access control.
  - Blocked `mode: 'SCHEDULED'` free upgrade bypass.
  - Restricted `extendTrial` to `TRIALING`/`EXPIRED`.
  - Logged `assignPlanToTenant` to `PlatformAuditLog` and validated `featureOverrides`.
  - Enforced `sandboxPaymentPolicyService` in `completeSandboxPayment`.
  - Added `tenant.status === 'SUSPENDED'` guard in `withdrawScheduledChanges`.
  - Exported HTML-escaped `generateInvoiceHtml` (XSS fix + fixes `platformController.downloadPlatformInvoice` 500).
  - Fixed `getPlatformAnalytics` MRR (`HALF_YEARLY / 6`), live-tenant scoping, and partial refunds.
- **`backend/src/services/saasRenewalSchedulerService.js`** — Executed due `scheduledPlanId` downgrades, handled `PAST_DUE` without `gracePeriodEnd`, computed grace end from `currentPeriodEnd`, invalidated entitlement caches on all transitions.
- **`backend/src/services/publicGymRegistrationService.js`** — Fixed `planChangeHistory`/`trialEndDate`/`planSnapshot`/`autoRenew: false`, UTC `addMonths`, coupon release on order error, and coupon redemption using `result?.tenant?._id`.
- **`backend/src/controllers/saasBillingController.js`** — Switched `downloadInvoice` to HTML-escaped `generateInvoiceHtml`; passed `sandboxAccessKey` to `completeSandboxPayment`.

## 4. Cross-Tenant Fixes, Core Gym Operations & Comms
- **`backend/src/controllers/adminController.js`** — Added top-level `saasUsageEntitlementService` import; fixed cross-tenant `getAnnouncements`/`createAnnouncement`, `getWorkoutTemplates`/`createWorkoutTemplate`, `confirmTrainerBookingPayment`, `createEnquiry`/`updateEnquiry`/`getEnquiries`, `getSettings`; added `CLIENT_LOGIN` + quota + password policy checks on `convertEnquiryToClient`; added atomic `activeMembers` reservation + release on `createClientMembership` and `resumeClientMembership`; escaped regexes in `getExercises`/`createExercise`; added branch checks on `getTrainerBookings`.
- **`backend/src/routes/adminRoutes.js`** — Added `requireFeature` for `MEMBERSHIP_MANAGEMENT`, `ATTENDANCE_TRACKING`, `WORKOUT_MANAGEMENT`, `DATA_EXPORTS`, `BIOMETRIC_INTEGRATION` and missing `requireTenantPermission` guards.
- **`backend/src/controllers/clientController.js`** — Removed client self-confirmation of non-CASH membership purchases (`isPaid = false`); added tenant scoping to all trainer lookups.
- **`backend/src/controllers/trainerController.js`** — Scoped `duplicateWorkoutPlan` by `tenantId` and assigned `tenantId` on cloned plans.
- **`backend/src/services/membershipRenewalService.js` & `membershipUpgradeService.js`** — Added atomic `activeMembers` reservation (with release on failure) when activating non-active members.
- **`backend/src/services/memberStatsService.js` & `dashboardMetricsService.js`** — Excluded `reversal.isReversed: true` and non-expired `CANCELLED`/`FROZEN`/`PAUSED` statuses.
- **`backend/src/services/financeService.js` & `financeController.js`** — Scoped `ensureLegacyInvoicesSynced` strictly by `tenantId`, wrapped `refundInvoice` in `runWithOptionalTransaction`, applied `originQ` and `tenantFilter` in `branchComparison`.
- **`backend/src/routes/smsRoutes.js`, `controllers/smsController.js`, `services/smsProviderService.js`, `emailProviderService.js`, `smsService.js`, `emailService.js`, `whatsappService.js`, `whatsappController.js`** — Added `settings.manage` and `requireFeature` on SMS/Email routes, required `tenantId` on DLR handlers, moved SMS/WhatsApp/Email quota reservation post-validation with `releaseReservedSlot` on failure, added `EMAIL_NOTIFICATIONS` + quota enforcement, scoped `WhatsAppTemplate`/`WhatsAppMessage` by `tenantId`, whitelisted template update fields, masked global WABA env IDs.

## 5. Migration, Biometrics/ADMS, Access Control, Jobs & Cache
- **`backend/src/routes/migrationRoutes.js` & `services/migrationJobRunnerService.js`** — Removed `|| CLIENT_MANAGEMENT` bypass and fail-open missing tenant; revalidated entitlements at job execution time.
- **`backend/src/services/migrationExecutionService.js`** — Enforced atomic quotas for `activeMembers` (active non-expired only), `employees`, and `trainers` across fast and safe paths with release on abort/error.
- **`backend/src/controllers/migrationController.js` & `services/migrationFinancialService.js`** — Added `executionLease` for `FINANCE` execution; added refund retry idempotency and `tenantId` scoping in `recalculateMigratedInvoice`.
- **`backend/src/routes/admsRoutes.js` & `bridgeRoutes.js`** — Added `runWithSystemTenantContext`, `BIOMETRIC_INTEGRATION` entitlement gate, fail-closed `assignedDeviceIds`, timing-safe `admsBridgeKey`, IPv4-mapped IPv6 normalization, soft-delete and purpose uniqueness checks on `POST /api/bridge/devices`.
- **`backend/src/services/biometricDeviceService.js`, `controllers/biometricController.js`, `services/biometricEnrollmentService.js`, `services/accessControllerService.js`** — Fixed deleted-device offline replay parameter names, `isQueuedReplay` status overwrite, `assignedDeviceId` scoping on `OPERLOG`/`DELETE_USER`, `BiometricEnrollment` field names, `SENT` status enums, `GYM_OWNER`/`GYM_ADMIN` RBAC, `biometricDevices` quota on activate/toggle, `integrations` quota and `tenantId` on `AccessControlEvent`.
- **`backend/src/jobs/processors/registerAllProcessors.js`** — Fixed BullMQ `NOTIFICATIONS` handler method names and added entitlement revalidation.
- **`backend/src/services/distributedCacheService.js`** — Fixed `incrNamespaceVersion` L1 eviction matching for `cacheRegistry` key format.
- **`backend/src/services/tenantExportPipeline.js`** — Added CSV formula injection neutralization.

## 6. Test Additions & Fixture Updates
- **`backend/src/testing/saasCoreBusinessAudit.test.js`** (New — 23/23 passing)
- **`backend/src/testing/phase1CoreSecurityHardening.test.js`** (Added `DATA_EXPORTS` to `planAll` fixture)
- **`backend/src/testing/subscriptionBillingLifecycle.test.js`** (Added active `Membership` fixture per policy commit `716331e`)
- **`backend/src/testing/membershipUpgrade.test.js`** (Added active `SaasSubscription` fixture)
