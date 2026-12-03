# Man & Machine — Phase 6 SaaS Migration Requirements

1. **Plan Version & Snapshot Backfill**: Existing `SaasPlan` documents default to `version: 1`; existing `SaasSubscription` documents retain their current `planId` and `billingInterval`.
2. **Environment Partitioning**: Run `20261203_05_billing_environment_backfill` via `migrationRunner.js --apply --confirm-production` so historical records without `environment` are marked `UNKNOWN` (excluded from live revenue).
3. **Production Execution**: Not executed; requires backup and explicit owner approval.
