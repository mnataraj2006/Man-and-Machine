# Man & Machine — Phase 3 Financial Reconciliation Guide

## 1. Read-Only Reconciliation Utility (`backend/src/scripts/financialReconciliation.js`)

- `reconcileTenantFinance(tenantId)`: Runs inside `runWithSystemTenantContext(tenantId, 'financial-reconciliation', ...)` with zero writes. Checks:
  - `PAID` `Payment` records without `invoiceId` or referencing missing `Invoice`
  - Exact integer-paise (`toPaise`) parity between `Invoice.paidAmount` and sum of settled `PAID` `Payment` amounts
  - Negative `Invoice.balanceAmount`
- `reconcileSaasEnvironmentIsolation(actorUser)`: Runs inside `runWithPlatformContext` to count `CAPTURED` `SaasPayment` records partitioned by `LIVE`, `SANDBOX`, and `UNKNOWN`.

## 2. Production Safety Rules

- Reconciliation is strictly **read-only**.
- Any detected discrepancy must be reviewed by an authorized administrator before applying an audited repair script via `migrationRunner.js`.
