# Platform Admin Audit

PlatformControlCenter recognizes dashboard, tenants, plans, features, revenue, devices, support, users, announcements, audit, health and settings. It aliases billing and subscriptions to plans. platformRoutes.js protects operations with named permissions. The platform acceptance suite passed 20 checks, including user permissions, support access and audit logging. Revenue reconciliation against real settlement and authenticated UI completion remain open.

| Permission | Declared endpoint count |
|---|---|
| requirePlatformPermission('VIEW_BILLING') | 4 |
| requirePlatformPermission('MANAGE_TENANTS') | 6 |
| requirePlatformPermission('MANAGE_PLANS') | 12 |
| requirePlatformPermission('MANAGE_SUBSCRIPTIONS') | 4 |
| requirePlatformPermission('MANAGE_REFUNDS') | 1 |
| requirePlatformPermission('MANAGE_PLATFORM_SETTINGS') | 7 |
| requirePlatformPermission(null) | 1 |
| requirePlatformPermission('VIEW_DASHBOARD') | 4 |
| requirePlatformPermission('EXPORT_REVENUE') | 1 |
| requirePlatformPermission('VIEW_DEVICE_FLEET') | 3 |
| requirePlatformPermission('MANAGE_DEVICE_FLEET') | 5 |
| requirePlatformPermission('MANAGE_SUPPORT') | 3 |
| requirePlatformPermission('SUPPORT_ACCESS') | 3 |
| requirePlatformPermission('MANAGE_PLATFORM_USERS') | 3 |
| requirePlatformPermission('SEND_ANNOUNCEMENTS') | 9 |
| requirePlatformPermission('VIEW_AUDIT_LOGS') | 1 |
| requirePlatformPermission('VIEW_SYSTEM_HEALTH') | 2 |
