# Man & Machine — Phase 6 Resource Limit Matrix

Unlimited resources are represented by `-1` in `SaasPlan.limits`.

| Resource Key | Model | Counting Scope | Atomic Enforcement |
|---|---|---|---|
| `maxBranches` | `Branch` | Tenant active branches | `TenantUsageCounter` + `test-phase-6` (`18-19`) |
| `maxActiveMembers` | `ClientProfile` | Tenant active members | `TenantUsageCounter` + `test-phase-6` (`18-19`) |
| `maxEmployees` | `Employee` | Tenant active employees | `TenantUsageCounter` |
| `maxBiometricDevices` | `BiometricDevice` | Tenant registered devices | `TenantUsageCounter` |
| `maxStorageMb` | Media uploads | Tenant storage MB | `TenantUsageCounter` |
