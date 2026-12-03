# Man & Machine — Phase 6 SaaS Commercial Architecture

## 1. Authoritative SaaS Models
- `SaasPlan` (versioned `version`, `pricing`, `limits`, `enabledFeatures`, `status`, `isPublic`)
- `SaasSubscription` (authoritative subscription record with `planSnapshot`, `status` state machine, `scheduledPlanId`, `trialEndDate`, `currentPeriodEnd`, `gracePeriodEnd`)
- `SaasPayment`, `SaasInvoice`, `SaasWebhookEvent`, `PendingGymRegistration` (partitioned by `environment`: `SANDBOX`, `LIVE`, `UNKNOWN`)
- `TenantUsageCounter` (atomic resource usage tracking)

```mermaid
stateDiagram-v2
  [*] --> TRIALING
  TRIALING --> ACTIVE: Verified Payment
  TRIALING --> EXPIRED: Trial Ends
  ACTIVE --> PAST_DUE: Period Ends Unpaid
  PAST_DUE --> GRACE_PERIOD: Grace Starts
  GRACE_PERIOD --> SUSPENDED: Grace Ends
  ACTIVE --> CANCELLED: Cancel
  GRACE_PERIOD --> ACTIVE: Renewal Payment
  SUSPENDED --> ACTIVE: Reactivation Payment
```
