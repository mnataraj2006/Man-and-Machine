# GymOS — Data Lifecycle & Tenant Storage Guide (Phase 4D / PO-14)

`getTenantStorageAndLifecycleSummary(tenantId)` returns exact indexed document counts across members, employees, memberships, attendance, payments, invoices, enrollments, device commands, migrations, and exports.

Measurement method is explicitly labeled `COUNT_BASED_SHARED_CLUSTER` (`exactDiskBytesAvailable: false`) to never fabricate exact per-tenant MongoDB disk bytes on a shared cluster. Protected categories (`invoices`, `payments`, `attendance`) and active offboarding retention holds are surfaced.

API endpoint: `GET /api/platform/phase4/tenants/:tenantId/storage` (`VIEW_TENANTS`).
