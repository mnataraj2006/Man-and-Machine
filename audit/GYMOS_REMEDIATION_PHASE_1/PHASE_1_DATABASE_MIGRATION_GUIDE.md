# Phase 1 Database Migration Guide

Production data was not read or changed. Exact PowerShell rehearsal commands, production confirmation gates, ordering, and recovery procedures are in [PHASE_1_DEPLOYMENT_AND_RECOVERY_GUIDE.md](./PHASE_1_DEPLOYMENT_AND_RECOVERY_GUIDE.md).

## Website content ownership and index

The rehearsal used an unowned legacy CMS row, two tenant rows, and the legacy global unique `{ key: 1 }` index. Explicit ownership assignment succeeded. The migration runner then replaced the global index with the same partial tenant-qualified unique index declared by the current schema. A second run repaired a simulated interruption after global-index removal but before replacement-index creation. Duplicate keys within one tenant were rejected; the same key across different tenants was accepted.

Production sequence: backup and inventory; explicitly map every old content record; keep CMS writes/public content disabled during transition; apply each reviewed content mapping; verify no unresolved records or duplicate tenant keys; run only `20261204_01_tenant_website_content_index`; verify index and document counts; then reopen CMS writes.

## Legacy branch ownership and dependent records

The fixture included branches, clients, memberships, plans, payments, invoices, users/employees, trainer profiles, attendance, biometric devices, biometric mappings, and biometric enrollments. The approved mapping kept all original IDs and relationships. A dependent row with no `tenantId` received the approved branch tenant before the branch was assigned. A conflicting dependent tenant mapping was rejected before mutation. Repeated runs handled already-owned branches; an interruption simulation was safely completed by rerun.

Production sequence: backup and inventory; prepare a reviewed JSON mapping with `branchId`, `tenantId`, and named `confirmedBy`; inspect dry-run dependency counts and tenant assignments; apply only reviewed mappings; verify dependent tenant IDs and relationship counts. Unresolved branches remain intact and unavailable to tenant-scoped operations.

All migration commands are rehearsal-only unless the production maintenance window, backup, ownership approvals, and confirmation flags in the deployment guide are in place. No production migration was run.
