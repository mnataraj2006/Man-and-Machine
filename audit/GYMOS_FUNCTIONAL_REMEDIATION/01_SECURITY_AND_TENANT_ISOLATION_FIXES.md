# Security & Tenant Isolation Fixes (SEC-FIN-001)

## Root Cause
`computeFinanceSummary` in `backend/src/services/financeService.js` queried `Branch.find({ isActive: true }).lean()` without `tenantId`, leaking active branch names and IDs from other tenants into `branchBreakdown`.

## Implemented Fix
- Added a fail-closed check requiring a valid `tenantId` (throws `403` if missing or invalid).
- Scoped `Branch.find` by `tenantId: tenantObjectId` (and `_id: branchFilter.branchId` when a branch filter is active).
- Passed `tenantObjectId` to `FinanceConfig.getOrCreateConfig(tenantObjectId)` and added `tenantId: tenantObjectId` to all inner `branchBreakdown` queries.

## Verification
- `secFin001_noCrossTenantBranchLeak`: `true`
- `crossBranchQueryLeak` (querying Tenant B `branchId` as Tenant A): `false`
- Tenant A `branchBreakdown` returned only `Titan Anna Nagar, Titan Indiranagar`.
