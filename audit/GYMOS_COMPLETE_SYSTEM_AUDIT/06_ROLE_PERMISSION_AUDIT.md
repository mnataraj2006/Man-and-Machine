# Role Permission Audit

Defaults loaded directly from platformPermissions.js and tenantPermissions.js. authorize checks literal roles. Effective decisions also depend on custom roles, authorized branches, self-ownership, features and controller logic.

| Role | Default permissions |
|---|---|
| PLATFORM_OWNER | VIEW_DASHBOARD, MANAGE_TENANTS, MANAGE_SUBSCRIPTIONS, MANAGE_PLANS, VIEW_BILLING, MANAGE_REFUNDS, EXPORT_REVENUE, VIEW_DEVICE_FLEET, MANAGE_DEVICE_FLEET, MANAGE_SUPPORT, MANAGE_PLATFORM_USERS, SEND_ANNOUNCEMENTS, VIEW_AUDIT_LOGS, VIEW_SYSTEM_HEALTH, MANAGE_PLATFORM_SETTINGS, SUPPORT_ACCESS |
| PLATFORM_ADMIN | VIEW_DASHBOARD, MANAGE_TENANTS, MANAGE_SUBSCRIPTIONS, MANAGE_PLANS, VIEW_BILLING, MANAGE_REFUNDS, EXPORT_REVENUE, VIEW_DEVICE_FLEET, MANAGE_DEVICE_FLEET, MANAGE_SUPPORT, SEND_ANNOUNCEMENTS, VIEW_AUDIT_LOGS, VIEW_SYSTEM_HEALTH, MANAGE_PLATFORM_SETTINGS, SUPPORT_ACCESS |
| PLATFORM_SUPPORT | VIEW_DASHBOARD, MANAGE_TENANTS, MANAGE_SUPPORT, VIEW_DEVICE_FLEET, SUPPORT_ACCESS |
| PLATFORM_FINANCE | VIEW_DASHBOARD, VIEW_BILLING, MANAGE_REFUNDS, EXPORT_REVENUE, MANAGE_SUBSCRIPTIONS, MANAGE_PLANS |
| PLATFORM_TECHNICAL_SUPPORT | VIEW_DASHBOARD, VIEW_DEVICE_FLEET, MANAGE_DEVICE_FLEET, VIEW_SYSTEM_HEALTH, MANAGE_SUPPORT |
| GYM_OWNER | members.read, members.create, members.update, members.archive, members.assign_trainer, members.manage_login, memberships.read, memberships.create, memberships.renew, memberships.cancel, memberships.override_price, payments.read, payments.create, payments.approve, payments.refund, invoices.read, invoices.create, invoices.download, expenses.read, expenses.create, expenses.adjust, reports.view_financial, employees.read, employees.manage, trainers.manage, attendance.read, attendance.correct, biometric.devices.read, biometric.devices.manage, biometric.enrollment.manage, biometric.commands.manage, branches.manage, users.manage, roles.manage, settings.manage, subscription.manage |
| ADMIN | members.read, members.create, members.update, members.archive, members.assign_trainer, members.manage_login, memberships.read, memberships.create, memberships.renew, memberships.cancel, memberships.override_price, payments.read, payments.create, payments.approve, payments.refund, invoices.read, invoices.create, invoices.download, expenses.read, expenses.create, expenses.adjust, reports.view_financial, employees.read, employees.manage, trainers.manage, attendance.read, attendance.correct, biometric.devices.read, biometric.devices.manage, biometric.enrollment.manage, biometric.commands.manage, branches.manage, users.manage, roles.manage, settings.manage, subscription.manage |
| GYM_ADMIN | members.read, members.create, members.update, members.archive, members.assign_trainer, members.manage_login, memberships.read, memberships.create, memberships.renew, memberships.cancel, memberships.override_price, payments.read, payments.create, payments.approve, payments.refund, invoices.read, invoices.create, invoices.download, expenses.read, expenses.create, expenses.adjust, reports.view_financial, employees.read, employees.manage, trainers.manage, attendance.read, attendance.correct, biometric.devices.read, biometric.devices.manage, biometric.enrollment.manage, biometric.commands.manage, branches.manage, users.manage, settings.manage |
| BRANCH_MANAGER | members.read, members.create, members.update, members.assign_trainer, memberships.read, memberships.create, memberships.renew, payments.read, payments.create, invoices.read, invoices.create, invoices.download, expenses.read, expenses.create, employees.read, attendance.read, attendance.correct, biometric.devices.read, biometric.enrollment.manage |
| RECEPTIONIST | members.read, members.create, members.update, memberships.read, memberships.create, memberships.renew, payments.read, payments.create, invoices.read, invoices.download, attendance.read, biometric.enrollment.manage |
| ACCOUNTANT | payments.read, payments.create, payments.approve, invoices.read, invoices.create, invoices.download, expenses.read, expenses.create, expenses.adjust, reports.view_financial |
| TRAINER | members.read, attendance.read |
| EMPLOYEE | attendance.read |
| CLIENT | No defaults |

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| AUTH-001 | P1 | Gym owner billing permission is denied by the billing router | backend/src/routes/saasBillingRoutes.js:38 |
