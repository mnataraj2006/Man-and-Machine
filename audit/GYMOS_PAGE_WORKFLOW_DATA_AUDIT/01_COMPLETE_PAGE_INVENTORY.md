# Complete Frontend Page Inventory

Discovered **88** route/file entries (**72** primary pages, **7** dynamic detail routes, **3** aliases, **2** redirects, **4** unrouted legacy files).

| Route | Component | Type | Roles | Required Features | Layout | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/` | `frontend/src/pages/LandingPage.jsx` | PAGE | PUBLIC | None | PublicLight | VERIFIED — RUNTIME |
| `/pricing` | `frontend/src/pages/LandingPage.jsx` | ALIAS | PUBLIC | None | PublicLight | VERIFIED — RUNTIME |
| `/terms` | `frontend/src/pages/LegalPage.jsx` | PAGE | PUBLIC | None | PublicLight | VERIFIED — RUNTIME |
| `/privacy` | `frontend/src/pages/LegalPage.jsx` | PAGE | PUBLIC | None | PublicLight | VERIFIED — RUNTIME |
| `/signup` | `frontend/src/pages/Signup.jsx` | PAGE | PUBLIC | None | PublicLight | VERIFIED — RUNTIME |
| `/register-member` | `frontend/src/pages/RegisterMember.jsx` | PAGE | PUBLIC | CLIENT_SELF_REGISTRATION | PublicLight | PARTIALLY VERIFIED |
| `/register-member/:tenantSlug` | `frontend/src/pages/RegisterMember.jsx` | DYNAMIC | PUBLIC | CLIENT_SELF_REGISTRATION | PublicLight | VERIFIED — SOURCE |
| `/register-gym` | `frontend/src/pages/RegisterGym.jsx` | PAGE | PUBLIC | None | PublicLight | VERIFIED — RUNTIME |
| `/register` | `frontend/src/pages/RegisterGym.jsx` | ALIAS | PUBLIC | None | PublicLight | VERIFIED — SOURCE |
| `/login` | `frontend/src/pages/Login.jsx` | PAGE | PUBLIC | None | PublicLight | VERIFIED — RUNTIME |
| `/login/:tenantSlug` | `frontend/src/pages/Login.jsx` | DYNAMIC | PUBLIC | None | PublicLight | VERIFIED — SOURCE |
| `/platform/login` | `frontend/src/App.jsx` | REDIRECT | PUBLIC | None | None | VERIFIED — RUNTIME |
| `/forgot-password` | `frontend/src/pages/ForgotPassword.jsx` | PAGE | PUBLIC | None | PublicLight | VERIFIED — RUNTIME |
| `/reset-password/:token` | `frontend/src/pages/ResetPassword.jsx` | DYNAMIC | PUBLIC | None | PublicLight | VERIFIED — RUNTIME |
| `/activate-account/:token` | `frontend/src/pages/ActivateAccount.jsx` | DYNAMIC | PUBLIC | None | PublicLight | VERIFIED — RUNTIME |
| `/platform/dashboard` | `frontend/src/components/Platform/PlatformDashboardView.jsx` | PAGE | PLATFORM_* | None | PlatformLayout | VERIFIED — RUNTIME |
| `/platform/tenants` | `frontend/src/components/Platform/PlatformTenantsView.jsx` | PAGE | PLATFORM_* | None | PlatformLayout | VERIFIED — RUNTIME |
| `/platform/plans` | `frontend/src/pages/Admin/PlatformBillingAdmin.jsx` | PAGE | PLATFORM_* | None | PlatformLayout | VERIFIED — RUNTIME |
| `/platform/features` | `frontend/src/components/Platform/PlatformFeaturesView.jsx` | PAGE | PLATFORM_* | None | PlatformLayout | VERIFIED — RUNTIME |
| `/platform/revenue` | `frontend/src/components/Platform/PlatformRevenueView.jsx` | PAGE | PLATFORM_* | None | PlatformLayout | VERIFIED — RUNTIME |
| `/platform/devices` | `frontend/src/components/Platform/PlatformDevicesView.jsx` | PAGE | PLATFORM_* | None | PlatformLayout | VERIFIED — RUNTIME |
| `/platform/support` | `frontend/src/pages/Platform/PlatformControlCenter.jsx` | PAGE | PLATFORM_* | None | PlatformLayout | VERIFIED — RUNTIME |
| `/platform/users` | `frontend/src/pages/Platform/PlatformControlCenter.jsx` | PAGE | PLATFORM_* | None | PlatformLayout | VERIFIED — RUNTIME |
| `/platform/announcements` | `frontend/src/components/Platform/PlatformAnnouncementsView.jsx` | PAGE | PLATFORM_* | None | PlatformLayout | VERIFIED — RUNTIME |
| `/platform/audit` | `frontend/src/pages/Platform/PlatformControlCenter.jsx` | PAGE | PLATFORM_* | None | PlatformLayout | VERIFIED — RUNTIME |
| `/platform/health` | `frontend/src/pages/Platform/PlatformControlCenter.jsx` | PAGE | PLATFORM_* | None | PlatformLayout | VERIFIED — RUNTIME |
| `/platform/settings` | `frontend/src/components/Platform/PlatformSettingsView.jsx` | PAGE | PLATFORM_* | None | PlatformLayout | VERIFIED — RUNTIME |
| `/admin/platform-billing` | `frontend/src/pages/Admin/PlatformBillingAdmin.jsx` | ALIAS | PLATFORM_* | None | AdminLayout (BUG) | CONFIRMED FAILURE |
| `/admin/dashboard` | `frontend/src/pages/Admin/DashboardHome.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, BRANCH_MANAGER, RECEPTIONIST, ACCOUNTANT | GYM_ADMINISTRATION | AdminLayout | CONFIRMED FAILURE |
| `/admin/onboarding` | `frontend/src/pages/Admin/Onboarding.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN | GYM_ADMINISTRATION | AdminLayout | VERIFIED — RUNTIME |
| `/admin/branches` | `frontend/src/pages/Admin/Branches.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, BRANCH_MANAGER | GYM_ADMINISTRATION | AdminLayout | VERIFIED — RUNTIME |
| `/admin/clients` | `frontend/src/pages/Admin/Clients.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, BRANCH_MANAGER, RECEPTIONIST | CLIENT_MANAGEMENT | AdminLayout | VERIFIED — RUNTIME |
| `/admin/trainers` | `frontend/src/pages/Admin/Trainers.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, BRANCH_MANAGER | TRAINER_MANAGEMENT | AdminLayout | VERIFIED — RUNTIME |
| `/admin/employees` | `frontend/src/pages/Admin/Employees.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, BRANCH_MANAGER | EMPLOYEE_MANAGEMENT | AdminLayout | VERIFIED — RUNTIME |
| `/admin/employees/:id` | `frontend/src/pages/Admin/EmployeeProfile.jsx` | DYNAMIC | ADMIN, GYM_OWNER, GYM_ADMIN, BRANCH_MANAGER | EMPLOYEE_MANAGEMENT | AdminLayout | VERIFIED — SOURCE |
| `/admin/membership-plans` | `frontend/src/pages/Admin/MembershipPlans.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, BRANCH_MANAGER | MEMBERSHIP_MANAGEMENT | AdminLayout | VERIFIED — RUNTIME |
| `/admin/memberships` | `frontend/src/pages/Admin/Memberships.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, BRANCH_MANAGER, RECEPTIONIST | MEMBERSHIP_MANAGEMENT | AdminLayout | VERIFIED — RUNTIME |
| `/admin/attendance` | `frontend/src/pages/Admin/Attendance.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, BRANCH_MANAGER, RECEPTIONIST | ATTENDANCE_TRACKING | AdminLayout | VERIFIED — RUNTIME |
| `/admin/biometric` | `frontend/src/pages/Admin/BiometricDevices.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN | BIOMETRIC_INTEGRATION | AdminLayout | VERIFIED — RUNTIME |
| `/admin/payments` | `frontend/src/pages/Admin/Payments.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, BRANCH_MANAGER, ACCOUNTANT, RECEPTIONIST | FINANCIAL_ANALYTICS | AdminLayout | VERIFIED — RUNTIME |
| `/admin/finance/summary` | `frontend/src/pages/Admin/Finance/FinanceSummary.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, ACCOUNTANT | FINANCIAL_ANALYTICS | AdminLayout | CONFIRMED FAILURE |
| `/admin/finance/cash-approvals` | `frontend/src/pages/Admin/Finance/CashApprovals.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, ACCOUNTANT | FINANCIAL_ANALYTICS | AdminLayout | VERIFIED — RUNTIME |
| `/admin/finance/invoices/today` | `frontend/src/pages/Admin/Finance/TodayInvoices.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, ACCOUNTANT | FINANCIAL_ANALYTICS | AdminLayout | VERIFIED — RUNTIME |
| `/admin/finance/invoices` | `frontend/src/pages/Admin/Finance/AllInvoices.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, ACCOUNTANT | FINANCIAL_ANALYTICS | AdminLayout | VERIFIED — RUNTIME |
| `/admin/finance/collections/daily` | `frontend/src/pages/Admin/Finance/DailyCollections.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, ACCOUNTANT | FINANCIAL_ANALYTICS | AdminLayout | VERIFIED — RUNTIME |
| `/admin/finance/collections/monthly` | `frontend/src/pages/Admin/Finance/MonthlyCollections.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, ACCOUNTANT | FINANCIAL_ANALYTICS | AdminLayout | VERIFIED — RUNTIME |
| `/admin/finance/expenses` | `frontend/src/pages/Admin/Finance/Expenses.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, ACCOUNTANT | FINANCIAL_ANALYTICS | AdminLayout | VERIFIED — RUNTIME |
| `/admin/finance/config` | `frontend/src/pages/Admin/Finance/FinanceConfigPage.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, ACCOUNTANT | FINANCIAL_ANALYTICS | AdminLayout | VERIFIED — RUNTIME |
| `/admin/reports` | `frontend/src/pages/Admin/Reports.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN, ACCOUNTANT | ADVANCED_REPORTS | AdminLayout | VERIFIED — RUNTIME |
| `/admin/notifications` | `frontend/src/pages/Admin/Notifications.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN | GYM_ADMINISTRATION | AdminLayout | VERIFIED — RUNTIME |
| `/admin/website/gallery` | `frontend/src/pages/Admin/Website/GalleryManager.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN | GYM_ADMINISTRATION | AdminLayout | VERIFIED — RUNTIME |
| `/admin/website/content` | `frontend/src/pages/Admin/Website/ContentManager.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN | GYM_ADMINISTRATION | AdminLayout | VERIFIED — RUNTIME |
| `/admin/support` | `frontend/src/pages/Admin/SupportTickets.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN | GYM_ADMINISTRATION | AdminLayout | VERIFIED — RUNTIME |
| `/admin/settings` | `frontend/src/pages/Admin/Settings.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN | GYM_ADMINISTRATION | AdminLayout | VERIFIED — RUNTIME |
| `/admin/settings/tenant` | `frontend/src/pages/Admin/TenantConfiguration.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN | GYM_ADMINISTRATION | AdminLayout | VERIFIED — RUNTIME |
| `/admin/settings/billing` | `frontend/src/pages/Admin/SubscriptionBilling.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN | GYM_ADMINISTRATION | AdminLayout | VERIFIED — RUNTIME |
| `/admin/settings/value-configuration` | `frontend/src/pages/Admin/ValueConfiguration.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN | GYM_ADMINISTRATION | AdminLayout | VERIFIED — RUNTIME |
| `/admin/settings/sms` | `frontend/src/pages/Admin/SmsSettings.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN | SMS_NOTIFICATIONS, EMAIL_NOTIFICATIONS | AdminLayout | VERIFIED — RUNTIME |
| `/admin/settings/whatsapp` | `frontend/src/pages/Admin/WhatsApp.jsx` | PAGE | ADMIN, GYM_OWNER, GYM_ADMIN | WHATSAPP_NOTIFICATIONS | AdminLayout | VERIFIED — RUNTIME |
| `/trainer/dashboard` | `frontend/src/pages/Trainer/DashboardHome.jsx` | PAGE | TRAINER, ADMIN | TRAINER_MANAGEMENT | TrainerLayout | VERIFIED — RUNTIME |
| `/trainer/clients` | `frontend/src/pages/Trainer/Clients.jsx` | PAGE | TRAINER, ADMIN | TRAINER_MANAGEMENT | TrainerLayout | VERIFIED — RUNTIME |
| `/trainer/clients/:clientId` | `frontend/src/pages/Trainer/ClientDetail.jsx` | DYNAMIC | TRAINER, ADMIN | TRAINER_MANAGEMENT | TrainerLayout | VERIFIED — SOURCE |
| `/trainer/workouts` | `frontend/src/pages/Trainer/Workouts.jsx` | PAGE | TRAINER, ADMIN | WORKOUT_MANAGEMENT | TrainerLayout | VERIFIED — RUNTIME |
| `/trainer/workouts/create` | `frontend/src/pages/Trainer/WorkoutCreate.jsx` | PAGE | TRAINER, ADMIN | WORKOUT_MANAGEMENT | TrainerLayout | VERIFIED — RUNTIME |
| `/trainer/schedule` | `frontend/src/pages/Trainer/Schedule.jsx` | PAGE | TRAINER, ADMIN | TRAINER_MANAGEMENT | TrainerLayout | VERIFIED — RUNTIME |
| `/trainer/sessions` | `frontend/src/pages/Trainer/Sessions.jsx` | PAGE | TRAINER, ADMIN | TRAINER_MANAGEMENT | TrainerLayout | VERIFIED — RUNTIME |
| `/trainer/progress` | `frontend/src/pages/Trainer/Progress.jsx` | PAGE | TRAINER, ADMIN | FITNESS_PROGRESS | TrainerLayout | VERIFIED — RUNTIME |
| `/trainer/attendance` | `frontend/src/pages/Trainer/Attendance.jsx` | PAGE | TRAINER, ADMIN | ATTENDANCE_TRACKING | TrainerLayout | VERIFIED — RUNTIME |
| `/trainer/notifications` | `frontend/src/pages/Trainer/Notifications.jsx` | PAGE | TRAINER, ADMIN | TRAINER_MANAGEMENT | TrainerLayout | VERIFIED — RUNTIME |
| `/trainer/profile` | `frontend/src/pages/Trainer/Profile.jsx` | PAGE | TRAINER, ADMIN | TRAINER_MANAGEMENT | TrainerLayout | VERIFIED — RUNTIME |
| `/trainer/settings` | `frontend/src/pages/Trainer/Settings.jsx` | PAGE | TRAINER, ADMIN | TRAINER_MANAGEMENT | TrainerLayout | VERIFIED — RUNTIME |
| `/client/dashboard` | `frontend/src/pages/Client/DashboardHome.jsx` | PAGE | CLIENT, EMPLOYEE | CLIENT_PORTAL | ClientLayout | VERIFIED — RUNTIME |
| `/client/attendance` | `frontend/src/pages/Client/Attendance.jsx` | PAGE | CLIENT | CLIENT_PORTAL, ATTENDANCE_TRACKING | ClientLayout | VERIFIED — RUNTIME |
| `/client/biometric` | `frontend/src/pages/Client/BiometricAccess.jsx` | PAGE | CLIENT | CLIENT_PORTAL, BIOMETRIC_INTEGRATION | ClientLayout | VERIFIED — RUNTIME |
| `/client/membership` | `frontend/src/pages/Client/Membership.jsx` | PAGE | CLIENT | CLIENT_PORTAL, MEMBERSHIP_MANAGEMENT | ClientLayout | VERIFIED — RUNTIME |
| `/client/payments` | `frontend/src/pages/Client/Payments.jsx` | PAGE | CLIENT | CLIENT_PORTAL, FINANCIAL_ANALYTICS | ClientLayout | VERIFIED — RUNTIME |
| `/client/my-trainer` | `frontend/src/pages/Client/Trainer.jsx` | PAGE | CLIENT | CLIENT_PORTAL, TRAINER_MANAGEMENT | ClientLayout | VERIFIED — RUNTIME |
| `/client/workouts` | `frontend/src/pages/Client/Workouts.jsx` | PAGE | CLIENT | CLIENT_PORTAL, WORKOUT_MANAGEMENT | ClientLayout | VERIFIED — RUNTIME |
| `/client/workouts/:id` | `frontend/src/pages/Client/WorkoutDetail.jsx` | DYNAMIC | CLIENT | CLIENT_PORTAL, WORKOUT_MANAGEMENT | ClientLayout | VERIFIED — SOURCE |
| `/client/progress` | `frontend/src/pages/Client/Progress.jsx` | PAGE | CLIENT | CLIENT_PORTAL, FITNESS_PROGRESS | ClientLayout | VERIFIED — RUNTIME |
| `/client/notifications` | `frontend/src/pages/Client/Notifications.jsx` | PAGE | CLIENT | CLIENT_PORTAL | ClientLayout | VERIFIED — RUNTIME |
| `/client/profile` | `frontend/src/pages/Client/Profile.jsx` | PAGE | CLIENT | CLIENT_PORTAL | ClientLayout | VERIFIED — RUNTIME |
| `/client/settings` | `frontend/src/pages/Client/Settings.jsx` | PAGE | CLIENT, EMPLOYEE | CLIENT_PORTAL | ClientLayout | VERIFIED — RUNTIME |
| `/account` | `frontend/src/pages/Account.jsx` | REDIRECT | ALL | None | None | VERIFIED — SOURCE |
| `UNROUTED:AdminDashboard` | `frontend/src/pages/AdminDashboard.jsx` | LEGACY |  | None | None | NOT IMPLEMENTED |
| `UNROUTED:ClientDashboard` | `frontend/src/pages/ClientDashboard.jsx` | LEGACY |  | None | None | NOT IMPLEMENTED |
| `UNROUTED:TrainerDashboard` | `frontend/src/pages/TrainerDashboard.jsx` | LEGACY |  | None | None | NOT IMPLEMENTED |
| `UNROUTED:Register` | `frontend/src/pages/Register.jsx` | LEGACY |  | None | None | NOT IMPLEMENTED |
