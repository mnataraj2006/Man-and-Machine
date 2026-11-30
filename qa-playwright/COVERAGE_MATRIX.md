# Man & Machine — QA Coverage Matrix

| Module / Route | Role | Feature | API Endpoint(s) | Test File | Status | Gap / Expansion in Phase 2 |
|---|---|---|---|---|---|---|
| `/`, `/login`, `/signup`, `/forgot-password`, `/activate-account/:token`, `/reset-password/:token` | Public | Landing, login validation, signup, forgot/reset/activation | `POST /api/auth/login`, `POST /api/auth/register` | `tests/auth/auth.spec.ts` | Passed | Add logout session invalidation & expired token checks |
| `/admin/dashboard` | ADMIN | KPIs & branch scope | `GET /api/admin/dashboard` | `admin-navigation.spec.ts`, `admin-workflows.spec.ts` | Passed | Verify branch filter updates stats |
| `/admin/branches` | ADMIN | Branch list, create, toggle | `GET/POST /api/admin/branches`, `PUT /branches/:id/toggle` | `admin-navigation.spec.ts` | Page-load only | Add Branch CRUD + toggle functional test |
| `/admin/clients` | ADMIN | Walk-in create, search, filter, edit, status | `GET/POST/PUT /api/admin/clients` | `admin-workflows.spec.ts` | Passed | Add invalid ObjectId `400` + nonexistent `404` checks |
| `/admin/employees`, `/admin/employees/:id` | ADMIN | Directory, CRUD, deactivate/reactivate, profile | `GET/POST/PATCH /api/admin/employees/*` | `employee-management.spec.ts` | Passed | Covered |
| `/admin/trainers`, `/admin/trainers/:id` | ADMIN | Directory, create, details, resend invite | `GET/POST/PUT /api/admin/trainers*` | `admin-navigation.spec.ts`, `biometric-integration.spec.ts` | Passed | Add Trainer creation + profile functional test |
| `/admin/membership-plans`, `/admin/memberships` | ADMIN | Plans CRUD, pause/resume/cancel/renew | `GET/POST /api/admin/membership-plans`, `PUT /memberships/:id/status` | `admin-workflows.spec.ts` | Passed | Add Membership Plan creation + expiry simulation |
| `/admin/payments`, `/admin/finance/*` | ADMIN | Payments, invoices, expenses, cash approvals, config | `GET /api/admin/finance/*`, `POST /expenses` | `admin-navigation.spec.ts` | Page-load only | Add Expense CRUD + Finance summary functional test |
| `/admin/attendance` | ADMIN | Attendance overview & manual record | `GET/POST /api/admin/attendance` | `admin-navigation.spec.ts` | Page-load only | Add manual attendance recording + persistence test |
| `/admin/reports` | ADMIN | Summary, revenue, attendance, biometric reports | `GET /api/reports/*` | `admin-workflows.spec.ts` | Passed | Add report endpoint functional assertions |
| `/admin/notifications` | ADMIN | Notifications list & mark read | `GET/POST /api/admin/notifications*` | `admin-navigation.spec.ts` | Page-load only | Add notification creation/read functional test |
| `/admin/settings` | ADMIN/User | Theme preferences (`dark`/`light`/`system`) | `GET/PUT /api/settings` | `admin-navigation.spec.ts` | Page-load only | Add `/api/settings` persistence + user-isolation test |
| `/admin/biometric` & Staff Biometric | ADMIN | Device status, staff enrollment, ADMS, expiry revocation | `/api/biometric/*`, `/iclock/cdata` | `biometric-integration.spec.ts` | Passed | Add offline/sync failure, retry, expiry & revocation tests |
| `/client/*` | CLIENT | Dashboard, workouts, attendance, biometric, progress, membership, payments, trainer, profile | `/api/client/*` | `client-portal.spec.ts` | Passed | Add Client progress logging + IDOR prevention tests |
| `/trainer/*` | TRAINER | Dashboard, clients, workouts, schedule, sessions, progress, attendance, profile | `/api/trainer/*` | `trainer-portal.spec.ts` | Passed | Add Workout plan creation + IDOR prevention tests |
| Responsive & Performance | All | 5 viewports, overflow, layout, API & page timing | N/A | `responsive-and-visual.spec.ts` | Passed | Add modal/table/form layout & API baseline timing checks |
