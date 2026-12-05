# Routing Root Cause Analysis

## Observed Symptom
- Browser URL: `/admin/branches`
- Displayed page: Biometric Devices & ADMS
- Active sidebar item: Biometric Devices
- Breadcrumb: `Admin / Biometric Devices`

## Root Causes Identified
1. **Custom `useState(window.location.pathname)` + `startTransition` Desynchronization in `App.jsx`**:
   - `frontend/package.json` did not use `react-router-dom`. Instead, `App.jsx` mutated `window.history.pushState({}, '', nextUrl)` **synchronously** while deferring `setCurrentPath(validPath)` inside React 18 `startTransition(...)`.
   - When a lazy route chunk suspended or a concurrent state update (e.g., `fetchBranches()` or `mm-auth-changed`) interrupted the transition, React kept rendering the **previous `currentPath`** (`/admin/biometric`) for `<AdminLayout currentPath={currentPath}>` and `{adminContent}` while `window.location.pathname` had already changed to `/admin/branches`.
2. **Independent `section` State in `PlatformControlCenter.jsx`**:
   - `PlatformControlCenter` maintained its own `useState` for `section` alongside `currentPath`.
3. **Prefix-Match & Filtered-List Bugs in `AdminLayout.jsx`**:
   - `isNavItemActive` used `currentPath.startsWith(`${item.path}/`)` without excluding `/admin/settings` from matching `/admin/settings/*` child routes.
   - `getPageTitle()` only searched `filteredGroups` (`navItems`), causing gated routes like `/admin/biometric` to fall back to `'Admin Console'`.
   - Portal layouts did not synchronize `document.title` with the active route.
4. **Direct `window.history.pushState` Calls**:
   - Multiple components (`AdminLayout.jsx`, `ClientLayout.jsx`, `TrainerLayout.jsx`, `NotFound.jsx`, `Employees.jsx`, `EmployeeProfile.jsx`, `RegisterGym.jsx`) called `window.history.pushState` directly.
