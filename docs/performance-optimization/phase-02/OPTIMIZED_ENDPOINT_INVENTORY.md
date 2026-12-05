# Optimized Endpoint Inventory

1. `GET /api/admin/clients` — Unified `$unionWith` pagination, explicit `tenantId`, DB-level filters, bounded hydration.
2. `GET /api/admin/memberships` — Server-side pagination, search, projection, `.lean()`.
3. `GET /api/admin/payments` — Clamped pagination, tenant-scoped search, projection, `.lean()`.
4. `GET /api/admin/trainers` — Batched `$in` + `aggregate` replacing N+1 queries.
5. `GET /api/admin/trainer-bookings` — Explicit `tenantId`, server-side pagination, `.lean()`.
6. `GET /api/admin/enquiries` — Explicit `tenantId`, server-side pagination, `.lean()`.
