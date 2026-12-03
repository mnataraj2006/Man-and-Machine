# Man & Machine — Phase 5 Application Connectivity Matrix

| Page URL | Component | API Service | Backend Mount | Auth / Role | Status |
|---|---|---|---|---|---|
| `/` | `LandingPage` | `saasBillingService` | `/api/billing/plans`, `/api/public/*` | Public | Connected & Verified |
| `/register-gym` | `RegisterGym` | `saasBillingService` | `/api/billing/public/register/*` | Public | Connected & Verified |
| `/login` | `Login` | `authService` | `/api/auth/login` | Public | Connected & Verified |
| `/platform/*` | `PlatformControlCenter` | `platformService` | `/api/platform/*` | `PLATFORM_*` | Connected & Verified |
| `/admin/*` | `AdminLayout` + 32 pages | `adminService`, `financeService`, `biometricService`, `employeeService`, `reportService`, `smsService`, `whatsappService`, `websiteService` | `/api/admin/*`, `/api/biometric/*`, `/api/reports/*` | `GYM_OWNER`, `ADMIN`, `GYM_ADMIN`, `BRANCH_MANAGER`, `RECEPTIONIST`, `ACCOUNTANT` | Connected & Verified |
| `/trainer/*` | `TrainerLayout` + 12 pages | `trainerService` | `/api/trainer/*` | `TRAINER`, `EMPLOYEE`, Tenant Admin | Connected & Verified |
| `/client/*` | `ClientLayout` + 12 pages | `clientService` | `/api/client/*` | `CLIENT`, `ADMIN` | Connected & Verified |
