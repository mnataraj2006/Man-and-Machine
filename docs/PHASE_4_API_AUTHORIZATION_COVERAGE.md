# Man & Machine — Phase 4 API Authorization Coverage

All protected endpoints enforce `protect` (JWT `HS256` + `RevokedToken` `jti` + `tokenVersion` + `AsyncLocalStorage` tenant binding), `authorize(...)` / `requireTenantPermission(...)` / `requirePlatformPermission(...)`, `resolveAuthorizedBranchFilter(...)`, and `requireFeature(...)` where applicable. See [PHASE_1_SECURITY_COVERAGE.md](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/docs/PHASE_1_SECURITY_COVERAGE.md) for the full route-by-route table.
