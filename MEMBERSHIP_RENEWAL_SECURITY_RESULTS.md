# Membership Renewal Security Results

## Enforced Controls
- **Tenant & Branch Isolation**: Every renewal context, preview, and execution scopes queries by `tenantId` (`requireTenantId(req)`), validates branch ownership (`assertBranchBelongsToTenant`), and enforces branch scope (`enforceAdminBranchAccess`) for branch-scoped staff.
- **Role-Based Authorization**:
  - Routes gated by `requireFeature('MEMBERSHIP_MANAGEMENT')` and `requireTenantPermission('memberships.renew')`.
  - Discounts and backdating gated by `memberships.override_price`.
- **Backend Authoritative Calculation**: Frontend-submitted prices, expiry dates, and payment statuses are never trusted; all pricing, GST, discounts, and dates are recalculated and validated server-side.
- **Idempotency & Concurrency**: Protected by `IdempotencyRecord` (`operationType: 'MEMBERSHIP_RENEWAL'`) with SHA-256 request fingerprinting + `acquireUserPurchaseLock`.

## Automated Security Test Results (`test:renewal`)
- Cross-tenant member access (`Owner B` accessing `Tenant A` member): **404 Rejected**.
- Cross-tenant plan selection (`Tenant A` selecting `Tenant B` plan): **400 Rejected**.
- Inactive plan & other-branch plan selection: **400 Rejected**.
- `RECEPTIONIST` attempting unauthorized discount: **403 Forbidden**.
- `TRAINER` attempting renewal: **403 Forbidden**.
- Idempotent replay with identical `Idempotency-Key`: **200 Replay without duplicate records**.
