# Authorization & Permission Remediation (AUTH-001)

- Updated `saasBillingRoutes.js` to enforce `authorizeTenantAdminPortal('GYM_OWNER', 'GYM_ADMIN', 'ADMIN')` + `requireTenantPermission('subscription.manage')`.
- Updated `AdminLayout.jsx` and `SubscriptionBilling.jsx` to derive `canManageSubscription` from effective permissions rather than hardcoded `GYM_ADMIN`.
- Verified 12/12 role and custom-role matrix checks (`GYM_ADMIN` without `subscription.manage` -> `403`; custom role with `subscription.manage` -> `200`).
