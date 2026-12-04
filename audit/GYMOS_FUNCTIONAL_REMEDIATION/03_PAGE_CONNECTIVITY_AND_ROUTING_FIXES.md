# Page Connectivity & Routing Fixes (NAV-001)

## Implemented Fix
- Updated `checkRoutePermission` in `frontend/src/App.jsx` so `/admin/platform-billing` redirects platform roles to `/platform/plans` and non-platform roles to their respective dashboard route before `AdminLayout` mounts.
- Removed the obsolete `PlatformBillingAdmin` route branch and lazy import from `frontend/src/App.jsx`.

## Browser Verification
- Final URL: `http://127.0.0.1:4173/platform/plans`
- `forbidden403Count`: `0`
