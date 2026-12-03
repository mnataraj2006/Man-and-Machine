# Man & Machine — Phase 4 Role & Permission Matrix

## 1. Platform Roles (`backend/src/utils/platformPermissions.js`)
- `PLATFORM_OWNER`: Full platform control (`ALL_PERMISSIONS`).
- `PLATFORM_ADMIN`: Delegated platform management (excludes `MANAGE_PLATFORM_USERS`).
- `PLATFORM_SUPPORT`: `VIEW_DASHBOARD`, `MANAGE_TENANTS`, `MANAGE_SUPPORT`, `VIEW_DEVICE_FLEET`, `SUPPORT_ACCESS`.
- `PLATFORM_FINANCE`: `VIEW_DASHBOARD`, `VIEW_BILLING`, `MANAGE_REFUNDS`, `EXPORT_REVENUE`, `MANAGE_SUBSCRIPTIONS`, `MANAGE_PLANS`.
- `PLATFORM_TECHNICAL_SUPPORT`: `VIEW_DASHBOARD`, `VIEW_DEVICE_FLEET`, `MANAGE_DEVICE_FLEET`, `VIEW_SYSTEM_HEALTH`, `MANAGE_SUPPORT`.

## 2. Tenant Roles (`backend/src/utils/tenantPermissions.js`)
- `GYM_OWNER` / `ADMIN` (legacy preserved): Full `TENANT_PERMISSIONS` (`36` permissions).
- `GYM_ADMIN`: All tenant permissions except `roles.manage` and `subscription.manage`.
- `BRANCH_MANAGER`: Branch-scoped member, membership, payment, invoice, expense, attendance, and enrollment operations.
- `RECEPTIONIST`: Front-desk member registration/search, membership creation/renewal, payment creation, attendance read, enrollment assistance (no `payments.refund`, `expenses.adjust`, `roles.manage`, `subscription.manage`).
- `ACCOUNTANT`: Payments, invoices, expenses, and `reports.view_financial` (no `roles.manage` or `branches.manage`).
- `TRAINER`: `members.read`, `attendance.read`.
- `EMPLOYEE`: `attendance.read`.
- `CLIENT`: Own-record portal access only.
