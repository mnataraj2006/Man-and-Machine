# Man & Machine — Phase 5 Application Workflows

```mermaid
flowchart LR
  Landing["/ (LandingPage)"] --> RegGym["/register-gym (Plan -> Business -> Owner -> Payment)"]
  RegGym --> Onboard["/admin/onboarding"]
  Onboard --> AdminDash["/admin/dashboard"]
  Login["/login"] --> RoleRoute{"authService.getDashboardRoute(role)"}
  RoleRoute -->|PLATFORM_*| Plat["/platform/dashboard"]
  RoleRoute -->|GYM_OWNER/ADMIN/BRANCH_MANAGER/RECEPTIONIST/ACCOUNTANT| AdminDash
  RoleRoute -->|TRAINER/EMPLOYEE| TrainerDash["/trainer/dashboard"]
  RoleRoute -->|CLIENT| ClientDash["/client/dashboard"]
```
