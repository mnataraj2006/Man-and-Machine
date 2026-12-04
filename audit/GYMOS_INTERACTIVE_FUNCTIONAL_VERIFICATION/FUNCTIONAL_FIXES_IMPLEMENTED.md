# Functional Fixes Implemented

## UI-002-FOLLOWUP (P2) — RESOLVED
- **Affected Page(s)**: /register-member
- **Root Cause**: Search input label used sr-only class, leaving no persistent visible label once the user began typing.
- **Fix**: Replaced sr-only label with a persistent visible <label htmlFor="member-gym-search"> above the search input while preserving aria-label.
- **Regression Verified**: true

## DEF-INT-001 (P1) — RESOLVED
- **Affected Page(s)**: /admin/settings/billing
- **Root Cause**: saasBillingRoutes.js restricted /overview and tenant billing routes to authorize("ADMIN") excluding GYM_OWNER/GYM_ADMIN, and SubscriptionBilling.jsx checked overview?.trialDaysRemaining !== null (true when undefined) causing a null dereference crash.
- **Fix**: Updated saasBillingRoutes.js tenant routes to authorize("GYM_OWNER", "GYM_ADMIN", "ADMIN") and guarded SubscriptionBilling.jsx with typeof overview?.trialDaysRemaining === "number".
- **Regression Verified**: true

## DEF-INT-002 (P1) — RESOLVED
- **Affected Page(s)**: /admin/dashboard
- **Root Cause**: resolveAuthorizedBranchScope blocked RECEPTIONIST and ACCOUNTANT with 403 on GET /api/admin/dashboard/summary even though /login routes them to /admin/dashboard.
- **Fix**: Added allowReadStaff option to resolveAuthorizedBranchScope so RECEPTIONIST and ACCOUNTANT can read branch-scoped dashboard summaries while write operations remain restricted.
- **Regression Verified**: true

## DEF-INT-003 (P1) — RESOLVED
- **Affected Page(s)**: /admin/biometric, /admin/support, /admin/website, /admin/whatsapp
- **Root Cause**: Route middleware used authorize("ADMIN") instead of authorize("GYM_OWNER", "GYM_ADMIN", "ADMIN"), causing 403 errors for GYM_OWNER.
- **Fix**: Updated authorize(...) on all 4 route modules to include GYM_OWNER and GYM_ADMIN.
- **Regression Verified**: true

## DEF-INT-004 (P1) — RESOLVED
- **Affected Page(s)**: /platform/tenants (Plan Assignment)
- **Root Cause**: syncTenantSubscriptionSnapshot updated dotted paths subscriptionRef.plan / subscriptionRef.currentPeriodEnd, throwing MongoDB Plan executor error if subscriptionRef was previously an ObjectId or non-object.
- **Fix**: Updated syncTenantSubscriptionSnapshot to $set subscriptionRef as a complete normalized object.
- **Regression Verified**: true

