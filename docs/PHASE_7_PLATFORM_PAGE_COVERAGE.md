# Man & Machine — Phase 7 Platform Page Coverage (`12` Sections)

| Section | Route | Component | Required Permission | Status |
|---|---|---|---|---|
| 1 | `/platform/dashboard` | `PlatformDashboardView` | `VIEW_DASHBOARD` | Connected & Verified |
| 2 | `/platform/tenants` | `PlatformTenantsView` | `MANAGE_TENANTS` | Connected & Verified |
| 3 | `/platform/plans` | `PlatformBillingAdmin` | `MANAGE_PLANS` | Connected & Verified |
| 4 | `/platform/features` | `PlatformFeaturesView` | `VIEW_DASHBOARD` / `MANAGE_PLANS` | Connected & Verified |
| 5 | `/platform/revenue` | `PlatformRevenueView` | `VIEW_BILLING` / `EXPORT_REVENUE` | Connected & Verified |
| 6 | `/platform/devices` | `PlatformDevicesView` | `VIEW_DEVICE_FLEET` / `MANAGE_DEVICE_FLEET` | Connected & Verified |
| 7 | `/platform/support` | `PlatformControlCenter` (Support) | `MANAGE_SUPPORT` / `SUPPORT_ACCESS` | Connected & Verified |
| 8 | `/platform/users` | `PlatformControlCenter` (Users) | `MANAGE_PLATFORM_USERS` | Connected & Verified |
| 9 | `/platform/announcements` | `PlatformAnnouncementsView` | `SEND_ANNOUNCEMENTS` | Connected & Verified |
| 10 | `/platform/audit` | `PlatformControlCenter` (Audit) | `VIEW_AUDIT_LOGS` | Connected & Verified |
| 11 | `/platform/health` | `PlatformControlCenter` (Health) | `VIEW_SYSTEM_HEALTH` | Connected & Verified |
| 12 | `/platform/settings` | `PlatformSettingsView` | `MANAGE_PLATFORM_SETTINGS` | Connected & Verified |
