# GymOS — Customer Lifecycle Guide (PO-11, PO-12, PO-13)

## Ownership Transfer (PO-11)
1. Call `POST /api/platform/phase2/tenants/:tenantId/ownership-transfers` (requires `MANAGE_TENANTS` + step-up).
2. Partial unique index blocks concurrent active transfers for the same gym.
3. Execute via `POST /api/platform/phase2/ownership-transfers/:id/execute` (requires step-up `OWNERSHIP_TRANSFER_EXECUTE`).
4. Preserves Tenant ID, branches, members, billing, devices, and audit history. Immediately revokes & refreshes auth cache for both previous and new owners.

## Controlled Offboarding (PO-12)
- Stages: `INITIATED → REVIEWED → SCHEDULED → EXPORTED → RESTRICTED → ARCHIVED → COMPLETED` (plus `CANCELLED` / `RESTORED`).
- Legal/retention hold (`POST .../retention-hold`) blocks `COMPLETED`.
- Archiving sets `Tenant.status = 'ARCHIVED'` without deleting financial or attendance records.

## Authorized Tenant Data Export (PO-13)
- `POST /api/platform/phase2/tenants/:tenantId/exports` creates a manifest with SHA-256 checksum, record counts, and excluded secret categories.
- When durable S3 storage is unconfigured, status is `STORAGE_REQUIRED` (never silently written to ephemeral public disk).
