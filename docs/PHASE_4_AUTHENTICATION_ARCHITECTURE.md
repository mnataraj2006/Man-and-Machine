# Man & Machine — Phase 4 Authentication & Identity Architecture

## 1. Canonical Identity Separation
- `User._id`: Authentication account (global unique `email` preserved).
- `ClientProfile._id`: Canonical gym member identity (`userId` optional for walk-ins).
- `Employee._id` / `TrainerProfile._id`: Staff/trainer operational records.
- `Tenant._id` & `Branch._id`: Independent gym business and location identities.
- `BiometricUserMapping`: Physical device PIN mapping (isolated from website password changes).

```mermaid
flowchart LR
  User["User (Auth + Role + MFA)"] --> Tenant["Tenant (Gym Business)"]
  User --> Branches["authorizedBranchIds / branchAccessScope"]
  User -.Optional 1:1.-> Client["ClientProfile (Canonical Member)"]
  User --> CustomRole["CustomRole (Tenant-Scoped Permissions)"]
  Invite["StaffInvitation (Hashed Single-Use Token)"] --> User
```

## 2. Multi-Tenant Account Identity Status
Global `User.email` uniqueness is preserved in Phase 4 (`SECURE SINGLE-TENANT ACCOUNTS WITH MIGRATION PLAN`), preventing ambiguous cross-tenant account linking until a dedicated multi-gym identity switcher is migrated.
