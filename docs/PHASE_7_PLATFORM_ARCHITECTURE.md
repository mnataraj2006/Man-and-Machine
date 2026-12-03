# Man & Machine — Phase 7 Platform Architecture

- **Frontend**: `PlatformControlCenter.jsx` + `PlatformLayout.jsx` + `PlatformLogin.jsx` + dedicated views (`PlatformDashboardView`, `PlatformTenantsView`, `PlatformBillingAdmin`, `PlatformFeaturesView`, `PlatformRevenueView`, `PlatformDevicesView`, `PlatformAnnouncementsView`, `PlatformSettingsView`).
- **Backend**: `platformRoutes.js` -> `protect` + `requirePlatformPermission(...)` (binds `runWithPlatformContext(req.user, next)`) -> `platformController.js` -> `platformService.js`.
- **Security**: All `PLATFORM_*` roles are strictly separated from tenant roles; `PlatformAuditLog` is append-only; `PlatformSupportAccessSession` is time-limited, reason-based, and revocable.
