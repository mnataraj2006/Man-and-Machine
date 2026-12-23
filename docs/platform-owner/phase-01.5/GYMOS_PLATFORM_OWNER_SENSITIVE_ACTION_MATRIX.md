# GymOS — Platform Owner Sensitive Action Matrix (Final — 25 Protected Endpoints)

| HTTP | Endpoint | Action Key | Risk | Required Permission | Step-Up Middleware | Status |
|---|---|---|---|---|---|---|
| PUT | `/api/platform/features/gyms/:tenantId/overrides` | `TENANT_FEATURE_OVERRIDE` | HIGH | `MANAGE_SUBSCRIPTIONS` | Enforced | IMPLEMENTED AND VERIFIED |
| PATCH | `/api/platform/features/:key/status` | `FEATURE_STATUS_CHANGE` | HIGH | `MANAGE_PLANS` | Enforced | IMPLEMENTED AND VERIFIED |
| PATCH | `/api/platform/tenants/:tenantId/status` | `TENANT_STATUS_CHANGE` | HIGH | `MANAGE_TENANTS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/platform/tenants/:tenantId/restore` | `TENANT_RESTORE` | HIGH | `MANAGE_TENANTS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/platform/devices/:id/disable` | `DEVICE_DISABLE` | HIGH | `MANAGE_DEVICE_FLEET` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/platform/bridges/:id/revoke` | `BRIDGE_CREDENTIAL_REVOKE` | HIGH | `MANAGE_DEVICE_FLEET` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/platform/users` | `PLATFORM_USER_PRIVILEGE_CHANGE` | HIGH | `MANAGE_PLATFORM_USERS` | Enforced | IMPLEMENTED AND VERIFIED |
| PATCH | `/api/platform/users/:id` | `PLATFORM_USER_PRIVILEGE_CHANGE` | HIGH | `MANAGE_PLATFORM_USERS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/platform/users/:id/revoke-sessions` | `SESSION_REVOKE` | HIGH | `MANAGE_PLATFORM_USERS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/platform/users/:id/reset-mfa` | `PLATFORM_USER_MFA_RESET` | HIGH | `MANAGE_PLATFORM_USERS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/platform/tenants/:tenantId/users/:id/revoke-sessions` | `SESSION_REVOKE` | HIGH | `MANAGE_TENANTS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/platform/retention/run` | `RETENTION_EXECUTE` | CRITICAL | `MANAGE_PLATFORM_SETTINGS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/platform/maintenance/legacy-invoice-sync` | `LEGACY_INVOICE_MAINTENANCE` | CRITICAL | `MANAGE_PLATFORM_SETTINGS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/platform/backups/:backupId/verify-restore` | `BACKUP_RESTORE_VERIFY` | CRITICAL | `MANAGE_PLATFORM_SETTINGS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/platform/billing/payments/:id/reconcile-refund` | `REFUND_RECONCILE` | HIGH | `MANAGE_REFUNDS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/platform/billing/webhooks/:id/replay` | `WEBHOOK_REPLAY` | HIGH | `MANAGE_REFUNDS` | Enforced | IMPLEMENTED AND VERIFIED |
| PUT | `/api/platform/settings` | `PLATFORM_SETTINGS_UPDATE` | CRITICAL | `MANAGE_PLATFORM_SETTINGS` | Enforced | IMPLEMENTED AND VERIFIED |
| PATCH | `/api/billing/platform/plans/:id/status` | `PLAN_STATUS_CHANGE` | HIGH | `MANAGE_PLANS` | Enforced | IMPLEMENTED AND VERIFIED |
| DELETE | `/api/billing/platform/plans/:id` | `PLAN_STATUS_CHANGE` | HIGH | `MANAGE_PLANS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/billing/platform/tenants/:tenantId/assign-plan` | `SUBSCRIPTION_MODIFY` | HIGH | `MANAGE_SUBSCRIPTIONS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/billing/platform/subscriptions/:id/extend-trial` | `SUBSCRIPTION_MODIFY` | HIGH | `MANAGE_SUBSCRIPTIONS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/billing/platform/subscriptions/:id/suspend` | `SUBSCRIPTION_MODIFY` | HIGH | `MANAGE_SUBSCRIPTIONS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/billing/platform/subscriptions/:id/reactivate` | `SUBSCRIPTION_MODIFY` | HIGH | `MANAGE_SUBSCRIPTIONS` | Enforced | IMPLEMENTED AND VERIFIED |
| POST | `/api/billing/platform/payments/:id/refund` | `PAYMENT_REFUND` | HIGH | `MANAGE_REFUNDS` | Enforced | IMPLEMENTED AND VERIFIED |
| PUT | `/api/billing/platform/config` | `PLATFORM_SETTINGS_UPDATE` | CRITICAL | `MANAGE_PLATFORM_SETTINGS` | Enforced | IMPLEMENTED AND VERIFIED |

**Backend Step-Up Protection Coverage:** **25 / 25 (100%)** of audited sensitive endpoints.
