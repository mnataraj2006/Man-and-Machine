# Man & Machine Gym Platform — Complete Application Audit & QA Inventory

## 1. Frontend Route Inventory (`frontend/src/App.jsx`)

### Public & Auth Routes
- `/` — Public Landing Page (Header, Hero, BrandStatement, WhyManAndMachine, ExperienceSection, Facilities, MembershipPlansPreview, TrainersSection, CommunitySection, GymGallerySection, FinalCTA, Footer)
- `/login` — Sign In
- `/signup`, `/register` — Member Registration
- `/forgot-password` — Request Password Reset
- `/reset-password/:token` — Reset Password
- `/activate-account/:token` — Activate Invited Account (Trainer / Client)
- `/membership` — Redirects authenticated `CLIENT` to `/client/membership`, otherwise `/`
- `/account` — Redirects to role dashboard

### Admin Routes (`role === 'ADMIN'`)
- `/admin`, `/admin/dashboard` — Admin Dashboard Overview
- `/admin/branches` — Branch Management
- `/admin/clients`, `/admin/clients/:id` — Client Management (Walk-in & Web)
- `/admin/trainers`, `/admin/trainers/:id` — Trainer Management + Admin Biometric Enrollment
- `/admin/employees` — Employee Workforce Directory
- `/admin/employees/:id` — Employee Profile + Admin Biometric Enrollment
- `/admin/membership-plans` — Membership Plans CRUD
- `/admin/memberships` — Member Subscriptions (Pause, Resume, Cancel, Renew)
- `/admin/attendance` — Attendance Overview & Manual Recording
- `/admin/biometric` — Biometric Devices, Enrollments, Migration & Access Control
- `/admin/payments` — Payments Overview
- `/admin/finance`, `/admin/finance/summary` — Finance Summary
- `/admin/finance/cash-approvals` — Cash Approvals
- `/admin/finance/invoices/today` — Today's Invoices
- `/admin/finance/invoices` — All Invoices
- `/admin/finance/collections/daily` — Daily Collections
- `/admin/finance/collections/monthly` — Monthly Collections
- `/admin/finance/expenses` — Expenses
- `/admin/finance/config` — Finance Configuration
- `/admin/reports`, `/admin/reports/:category` — Reports Center
- `/admin/notifications` — Admin Notifications
- `/admin/website/gallery` — Website Gallery Manager
- `/admin/website/content` — Website Content Manager
- `/admin/settings` — Admin Settings
- `/admin/settings/sms`, `/admin/settings/communications` — SMS & Communication Settings
- `/admin/settings/whatsapp`, `/admin/settings/whatsapp/templates`, `/admin/settings/whatsapp/automation`, `/admin/settings/whatsapp/logs`, `/admin/whatsapp/logs` — WhatsApp Settings & Logs

### Client Routes (`role === 'CLIENT'`)
- `/client`, `/client/dashboard` — Client Dashboard
- `/client/workouts`, `/client/workouts/:id` — Assigned Workouts & Session Logging
- `/client/attendance` — Personal Attendance History
- `/client/biometric` — Biometric Access & Consent Status
- `/client/progress` — Body Metrics & Progress Tracking
- `/client/membership`, `/client/membership/plans` — Membership & Plans
- `/client/payments` — Payment History & Invoices
- `/client/my-trainer`, `/client/trainer`, `/client/my-trainer/:id` — Assigned Trainer & Coaching Booking
- `/client/notifications` — Notifications
- `/client/profile` — Profile Management
- `/client/settings` — Password & Account Settings

### Trainer Routes (`role === 'TRAINER' | 'ADMIN'`)
- `/trainer`, `/trainer/dashboard` — Trainer Dashboard
- `/trainer/clients`, `/trainer/clients/:clientId` — Assigned Clients & Dossier
- `/trainer/workouts`, `/trainer/workouts/create`, `/trainer/workouts/:workoutId` — Workout Plans Builder
- `/trainer/schedule` — Appointment Schedule
- `/trainer/sessions` — Training Sessions
- `/trainer/progress` — Client Progress Assessments
- `/trainer/attendance` — Trainer & Client Attendance
- `/trainer/notifications` — Notifications
- `/trainer/profile` — Trainer Profile
- `/trainer/settings` — Trainer Settings

---

## 2. Role & Authorization Matrix (`User.js`, `authMiddleware.js`, `App.jsx`)

| Role | Backend Auth (`authorize`) | Permitted Frontend Areas | Blocked Areas |
|---|---|---|---|
| **ADMIN** | `protect + authorize('ADMIN')` | `/admin/*`, `/trainer/*` (preview) | N/A |
| **TRAINER** | `protect + authorize('TRAINER', 'ADMIN')` | `/trainer/*` | `/admin/*`, `/client/*`, `/api/admin/*`, `/api/biometric/*` |
| **CLIENT** | `protect + authorize('CLIENT', 'ADMIN')` | `/client/*` | `/admin/*`, `/trainer/*`, `/api/admin/*`, `/api/trainer/*`, `/api/biometric/*` |
| **EMPLOYEE** *(HR Record, no User login)* | Managed only via `/api/admin/employees/*` & `/api/biometric/enrollments/staff/*` (`ADMIN`) | Admin `/admin/employees*` | No self-service login or portal exists |
| **Unauthenticated** | Public endpoints only | `/`, `/login`, `/signup`, `/forgot-password`, `/reset-password/*`, `/activate-account/*` | All `/admin/*`, `/client/*`, `/trainer/*` redirect to `/login` |

---

## 3. Backend API Inventory (`backend/src/server.js` & `backend/src/routes/*.js`)

- **Public:** `GET /api/health`, `GET /api/branches`, `GET /api/membership-plans/available`, `GET /api/public/trainers`, `GET /api/public/gallery`, `GET /api/public/website-content`, `GET /api/public/stats`
- **Auth (`/api/auth`):** `POST /register`, `POST /signup`, `POST /login`, `POST /logout`, `GET /activate/:token`, `POST /activate/:token`, `POST /forgot-password`, `GET /reset-password/:token`, `POST /reset-password/:token`, `GET /me`
- **Admin (`/api/admin`):** Dashboard, Branches CRUD, Clients CRUD + `login-access` + `resend-invitation`, Trainers CRUD + photo + `resend-invitation`, Employees CRUD + biometric + deactivate/reactivate (`/api/admin/employees/*`), Membership Plans & Subscriptions, Attendance, Exercises, Notifications, Finance (`/api/admin/finance/*`), Website (`/api/admin/website/*`), SMS/Communications (`/api/admin/sms/*`)
- **Biometric (`/api/biometric`, ADMIN-only):** Devices CRUD/sync/test, Mappings, Enrollments (`overview`, `list`, `physical-request`, `manual`, `confirm-face`, `approve`, `reject`, `retry-sync`, `staff/start`, `staff/cancel`, `staff/:subjectType/:subjectId`), Migration, Commands, Access Controllers
- **ADMS Bridge (`/iclock`):** `GET /cdata`, `POST /cdata` (`ATTLOG`, `OPERLOG`), `GET /getrequest`, `POST /devicecmd` (protected by `x-adms-secret` when `ADMS_SHARED_SECRET` is set)
- **Client (`/api/client`):** Dashboard, Profile, Workouts & Sessions, Attendance, Progress, Membership & Checkout/Purchase/Renewal, Payments, Trainers & Booking, Notifications, Settings, Biometric (`/biometric/status`, `/biometric/consent`, `/biometric/consent/withdraw`, `/biometric/capture`)
- **Trainer (`/api/trainer`):** Dashboard, Clients/Progress/Workouts/Attendance/Notes, Workout Plans, Exercises, Schedule, Sessions, Bookings, Availability, Attendance, Notifications, Profile, Password
- **Reports (`/api/reports`, ADMIN-only):** Summary, Revenue, Attendance, Memberships, Trainers, Biometric, Export
- **Settings (`/api/settings`, ADMIN-only):** Gym settings & notifications
- **WhatsApp & Webhooks (`/api/whatsapp`, `/api/webhooks/communications`)**
