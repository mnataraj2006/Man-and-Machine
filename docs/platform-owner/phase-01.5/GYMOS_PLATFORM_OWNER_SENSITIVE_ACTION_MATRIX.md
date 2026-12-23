# GymOS — Platform Owner Sensitive Action Matrix

| Action Key | Endpoint | Risk | Required Permission | Step-Up Required | Typed Confirm | Durable Audit |
|---|---|---|---|---|---|---|
| `PLATFORM_USER_MFA_RESET` | `POST /api/platform/users/:id/reset-mfa` | HIGH | `MANAGE_PLATFORM_USERS` | Yes (5-min single-use) | Yes | Yes |
| `RETENTION_EXECUTE` | `POST /api/platform/retention/run` | CRITICAL | `MANAGE_PLATFORM_SETTINGS` | Yes (5-min single-use) | Yes | Yes |
| `LEGACY_INVOICE_MAINTENANCE` | `POST /api/platform/maintenance/legacy-invoice-sync` | CRITICAL | `MANAGE_PLATFORM_SETTINGS` | Yes (5-min single-use) | Yes | Yes |
| `BACKUP_RESTORE_VERIFY` | `POST /api/platform/backups/:backupId/verify-restore` | CRITICAL | `MANAGE_PLATFORM_SETTINGS` | Yes (5-min single-use) | No | Yes |
| `BRIDGE_CREDENTIAL_REVOKE` | `POST /api/platform/bridges/:id/revoke` | HIGH | `MANAGE_DEVICE_FLEET` | Yes (5-min single-use) | No | Yes |
| `REFUND_RECONCILE` | `POST /api/platform/billing/payments/:id/reconcile-refund` | HIGH | `MANAGE_REFUNDS` | Yes (5-min single-use) | No | Yes |
| `TENANT_STATUS_CHANGE` | Registered in `ACTION_RISK_REGISTRY` | HIGH | `MANAGE_TENANTS` | Ready for rollout | No | Yes |
| `TENANT_RESTORE` | Registered in `ACTION_RISK_REGISTRY` | HIGH | `MANAGE_TENANTS` | Ready for rollout | No | Yes |
| `PAYMENT_REFUND` | Registered in `ACTION_RISK_REGISTRY` | HIGH | `MANAGE_REFUNDS` | Ready for rollout | Yes | Yes |
| `SUBSCRIPTION_MODIFY` | Registered in `ACTION_RISK_REGISTRY` | HIGH | `MANAGE_SUBSCRIPTIONS` | Ready for rollout | No | Yes |
| `PLATFORM_SETTINGS_UPDATE` | Registered in `ACTION_RISK_REGISTRY` | CRITICAL | `MANAGE_PLATFORM_SETTINGS` | Ready for rollout | No | Yes |
| `FEATURE_STATUS_CHANGE` | Registered in `ACTION_RISK_REGISTRY` | HIGH | `MANAGE_PLANS` | Ready for rollout | No | Yes |
| `DEVICE_DISABLE` | Registered in `ACTION_RISK_REGISTRY` | HIGH | `MANAGE_DEVICE_FLEET` | Ready for rollout | No | Yes |
| `SESSION_REVOKE` | Registered in `ACTION_RISK_REGISTRY` | HIGH | `MANAGE_PLATFORM_USERS` / `MANAGE_TENANTS` | Ready for rollout | No | Yes |
