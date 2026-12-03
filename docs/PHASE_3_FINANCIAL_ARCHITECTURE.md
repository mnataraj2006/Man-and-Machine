# Man & Machine — Phase 3 Financial Architecture

## 1. Dual-Domain Separation

- **Domain A — Gym Finance**: `MembershipPlan`, `Membership`, `Payment`, `Invoice`, `Expense`, `FinanceConfig`, `FinanceCounter`, `TrainerBooking`. All tenant-owned and isolated via `tenantPlugin` + `protect` ALS.
- **Domain B — Platform SaaS Finance**: `SaasPlan`, `SaasSubscription`, `SaasPayment`, `SaasInvoice`, `SaasWebhookEvent`, `PendingGymRegistration`, `SaasBillingConfig`. Partitioned by `environment` (`SANDBOX`, `LIVE`, `UNKNOWN`).

---

## 2. Authoritative Monetary Units & Calculation Rules (`backend/src/utils/money.js`)

- **Internal Arithmetic**: Integer minor units (paise, `1 INR = 100 paise`) via `toPaise`, `fromPaise`, `addMoney`, `subMoney`, `sumMoney`, and `calculateMembershipTotals`.
- **Historical Pricing**: `Membership`, `Invoice`, and `Payment` store purchase-time snapshots (`planName`, `basePrice`, `discountAmount`, `taxAmount`, `finalAmount`) and are never recalculated from current `MembershipPlan` prices.

```mermaid
flowchart LR
  Plan["MembershipPlan (Base + Joining Fee)"] --> Calc["money.calculateMembershipTotals (Paise)"]
  Calc --> Tx["runWithOptionalTransaction"]
  Tx --> M["Membership (Snapshot)"]
  Tx --> I["Invoice (INV-*)"]
  Tx --> P["Payment (idempotencyKey + RCP-*)"]
  Tx --> A["logFinancialAudit (PlatformAuditLog)"]
  Tx -.Post-Commit.-> Ext["Biometric Sync / Email / SMS"]
```
