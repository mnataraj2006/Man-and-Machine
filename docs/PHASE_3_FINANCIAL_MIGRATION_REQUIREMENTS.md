# Man & Machine — Phase 3 Financial Migration Requirements

1. **Tenant-Scoped `Payment.idempotencyKey` Index**:
   - Create `{ tenantId: 1, idempotencyKey: 1 }` (`unique: true`, `partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } }`) on `payments`.
2. **SaaS Billing Environment Backfill**:
   - Execute Phase 2 migration `20261203_05_billing_environment_backfill` so historical `SaasPayment`, `SaasInvoice`, `SaasWebhookEvent`, and `PendingGymRegistration` records without `environment` are marked `UNKNOWN` (never guessed as `LIVE`).
3. **Production Execution**:
   - Deferred until explicit owner approval; run `NODE_ENV=production node backend/src/scripts/migrationRunner.js --apply --confirm-production` after backup.
