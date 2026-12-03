# Man & Machine — Phase 5 UI Action Coverage

All primary user-facing actions across Public Registration, Platform Control Center, Gym Admin Portal, Client Portal, and Trainer Portal map to live backend endpoints via the `17` frontend service modules in `frontend/src/services/`, with synchronous render-time route guards in `frontend/src/App.jsx` and Phase 4 role-aware `authService.isTenantAdminRole` / `getDashboardRoute` routing.
