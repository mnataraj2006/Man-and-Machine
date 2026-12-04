# Frontend Route Audit

The router is implemented in App.jsx. Rows include aliases, guard-only paths and wildcard prefixes. Component associations are lexical candidates; platform sections dispatch through PlatformControlCenter. Root aliases may redirect before render. Component state indicators in frontend_routes.json identify source text only.

| Path | Component candidate | Layout | Evidence |
|---|---|---|---|
| /admin | frontend/src/pages/Admin/DashboardHome.jsx | AdminLayout | Partially verified |
| /client | frontend/src/pages/Client/DashboardHome.jsx | ClientLayout | Partially verified |
| /trainer | frontend/src/pages/Trainer/DashboardHome.jsx | TrainerLayout | Partially verified |
| /platform | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /account | frontend/src/pages/Client/DashboardHome.jsx | Public or redirect | Partially verified |
| / | frontend/src/pages/LandingPage.jsx | Public or redirect | Verified by runtime test |
| /platform/login | Guard/indirect dispatch | Public or redirect | Partially verified |
| /platform/dashboard | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /login | frontend/src/pages/Login.jsx | Public or redirect | Verified by runtime test |
| /settings/value-configuration | Guard/indirect dispatch | Public or redirect | Partially verified |
| /admin/settings/value-configuration | frontend/src/pages/Admin/ValueConfiguration.jsx | AdminLayout | Partially verified |
| /admin/platform-billing | frontend/src/pages/Admin/PlatformBillingAdmin.jsx | AdminLayout | Partially verified |
| /client/dashboard | frontend/src/pages/Client/DashboardHome.jsx | ClientLayout | Partially verified |
| /client/settings | frontend/src/pages/Client/Settings.jsx | ClientLayout | Partially verified |
| /membership | Guard/indirect dispatch | Public or redirect | Partially verified |
| /client/membership | frontend/src/pages/Client/Membership.jsx | ClientLayout | Partially verified |
| /pricing | frontend/src/pages/LandingPage.jsx | Public or redirect | Partially verified |
| /terms | frontend/src/pages/LegalPage.jsx | Public or redirect | Verified by runtime test |
| /privacy | frontend/src/pages/LegalPage.jsx | Public or redirect | Verified by runtime test |
| /client/workouts | frontend/src/pages/Client/Workouts.jsx | ClientLayout | Partially verified |
| /client/workouts/* | frontend/src/pages/Client/WorkoutDetail.jsx | ClientLayout | Partially verified |
| /client/attendance | frontend/src/pages/Client/Attendance.jsx | ClientLayout | Partially verified |
| /client/biometric | frontend/src/pages/Client/BiometricAccess.jsx | ClientLayout | Partially verified |
| /client/progress | frontend/src/pages/Client/Progress.jsx | ClientLayout | Partially verified |
| /client/membership/plans | frontend/src/pages/Client/Membership.jsx | ClientLayout | Partially verified |
| /client/payments | frontend/src/pages/Client/Payments.jsx | ClientLayout | Partially verified |
| /client/my-trainer | frontend/src/pages/Client/Trainer.jsx | ClientLayout | Partially verified |
| /client/trainer | frontend/src/pages/Client/Trainer.jsx | ClientLayout | Partially verified |
| /client/my-trainer/* | frontend/src/pages/Client/Trainer.jsx | ClientLayout | Partially verified |
| /client/notifications | frontend/src/pages/Client/Notifications.jsx | ClientLayout | Partially verified |
| /client/profile | frontend/src/pages/Client/Profile.jsx | ClientLayout | Partially verified |
| /admin/dashboard | frontend/src/pages/Admin/DashboardHome.jsx | AdminLayout | Partially verified |
| /admin/onboarding | frontend/src/pages/Admin/Onboarding.jsx | AdminLayout | Partially verified |
| /admin/settings/tenant | frontend/src/pages/Admin/TenantConfiguration.jsx | AdminLayout | Partially verified |
| /admin/settings/billing | frontend/src/pages/Admin/SubscriptionBilling.jsx | AdminLayout | Partially verified |
| /admin/support | frontend/src/pages/Admin/SupportTickets.jsx | AdminLayout | Partially verified |
| /admin/branches | frontend/src/pages/Admin/Branches.jsx | AdminLayout | Partially verified |
| /admin/clients | frontend/src/pages/Admin/Clients.jsx | AdminLayout | Partially verified |
| /admin/clients/* | frontend/src/pages/Admin/Clients.jsx | AdminLayout | Partially verified |
| /admin/trainers | frontend/src/pages/Admin/Trainers.jsx | AdminLayout | Partially verified |
| /admin/trainers/* | frontend/src/pages/Admin/Trainers.jsx | AdminLayout | Partially verified |
| /admin/employees | frontend/src/pages/Admin/Employees.jsx | AdminLayout | Partially verified |
| /admin/employees/* | frontend/src/pages/Admin/EmployeeProfile.jsx | AdminLayout | Partially verified |
| /admin/membership-plans | frontend/src/pages/Admin/MembershipPlans.jsx | AdminLayout | Partially verified |
| /admin/membership-plans/* | frontend/src/pages/Admin/MembershipPlans.jsx | AdminLayout | Partially verified |
| /admin/memberships | frontend/src/pages/Admin/Memberships.jsx | AdminLayout | Partially verified |
| /admin/attendance | frontend/src/pages/Admin/Attendance.jsx | AdminLayout | Partially verified |
| /admin/biometric | frontend/src/pages/Admin/BiometricDevices.jsx | AdminLayout | Partially verified |
| /admin/biometric/* | frontend/src/pages/Admin/BiometricDevices.jsx | AdminLayout | Partially verified |
| /admin/payments | frontend/src/pages/Admin/Payments.jsx | AdminLayout | Partially verified |
| /admin/finance | frontend/src/pages/Admin/Finance/FinanceSummary.jsx | AdminLayout | Partially verified |
| /admin/finance/summary | frontend/src/pages/Admin/Finance/FinanceSummary.jsx | AdminLayout | Partially verified |
| /admin/finance/cash-approvals | frontend/src/pages/Admin/Finance/CashApprovals.jsx | AdminLayout | Partially verified |
| /admin/finance/invoices/today | frontend/src/pages/Admin/Finance/TodayInvoices.jsx | AdminLayout | Partially verified |
| /admin/finance/invoices | frontend/src/pages/Admin/Finance/AllInvoices.jsx | AdminLayout | Partially verified |
| /admin/finance/collections/daily | frontend/src/pages/Admin/Finance/DailyCollections.jsx | AdminLayout | Partially verified |
| /admin/finance/collections/monthly | frontend/src/pages/Admin/Finance/MonthlyCollections.jsx | AdminLayout | Partially verified |
| /admin/finance/expenses | frontend/src/pages/Admin/Finance/Expenses.jsx | AdminLayout | Partially verified |
| /admin/finance/config | frontend/src/pages/Admin/Finance/FinanceConfigPage.jsx | AdminLayout | Partially verified |
| /admin/reports | frontend/src/pages/Admin/Reports.jsx | AdminLayout | Partially verified |
| /admin/reports/* | frontend/src/pages/Admin/Reports.jsx | AdminLayout | Partially verified |
| /admin/notifications | frontend/src/pages/Admin/Notifications.jsx | AdminLayout | Partially verified |
| /admin/website/gallery | frontend/src/pages/Admin/Website/GalleryManager.jsx | AdminLayout | Partially verified |
| /admin/website/content | frontend/src/pages/Admin/Website/ContentManager.jsx | AdminLayout | Partially verified |
| /admin/settings | frontend/src/pages/Admin/Settings.jsx | AdminLayout | Partially verified |
| /admin/settings/sms | frontend/src/pages/Admin/SmsSettings.jsx | AdminLayout | Partially verified |
| /admin/settings/communications | frontend/src/pages/Admin/SmsSettings.jsx | AdminLayout | Partially verified |
| /admin/settings/whatsapp | frontend/src/pages/Admin/WhatsApp.jsx | AdminLayout | Partially verified |
| /admin/settings/whatsapp/templates | frontend/src/pages/Admin/WhatsApp.jsx | AdminLayout | Partially verified |
| /admin/settings/whatsapp/automation | frontend/src/pages/Admin/WhatsApp.jsx | AdminLayout | Partially verified |
| /admin/settings/whatsapp/logs | frontend/src/pages/Admin/WhatsApp.jsx | AdminLayout | Partially verified |
| /admin/whatsapp/logs | frontend/src/pages/Admin/WhatsApp.jsx | AdminLayout | Partially verified |
| /trainer/dashboard | frontend/src/pages/Trainer/DashboardHome.jsx | TrainerLayout | Partially verified |
| /trainer/clients/* | frontend/src/pages/Trainer/ClientDetail.jsx | TrainerLayout | Partially verified |
| /trainer/clients | frontend/src/pages/Trainer/Clients.jsx | TrainerLayout | Partially verified |
| /trainer/workouts/create | frontend/src/pages/Trainer/WorkoutCreate.jsx | TrainerLayout | Partially verified |
| /trainer/workouts/* | frontend/src/pages/Trainer/WorkoutCreate.jsx | TrainerLayout | Partially verified |
| /trainer/workouts | frontend/src/pages/Trainer/Workouts.jsx | TrainerLayout | Partially verified |
| /trainer/schedule | frontend/src/pages/Trainer/Schedule.jsx | TrainerLayout | Partially verified |
| /trainer/sessions | frontend/src/pages/Trainer/Sessions.jsx | TrainerLayout | Partially verified |
| /trainer/progress | frontend/src/pages/Trainer/Progress.jsx | TrainerLayout | Partially verified |
| /trainer/attendance | frontend/src/pages/Trainer/Attendance.jsx | TrainerLayout | Partially verified |
| /trainer/notifications | frontend/src/pages/Trainer/Notifications.jsx | TrainerLayout | Partially verified |
| /trainer/profile | frontend/src/pages/Trainer/Profile.jsx | TrainerLayout | Partially verified |
| /trainer/settings | frontend/src/pages/Trainer/Settings.jsx | TrainerLayout | Partially verified |
| /register-gym | frontend/src/pages/RegisterGym.jsx | Public or redirect | Verified by runtime test |
| /register | frontend/src/pages/RegisterGym.jsx | Public or redirect | Partially verified |
| /register/plan | frontend/src/pages/RegisterGym.jsx | Public or redirect | Partially verified |
| /register/business | frontend/src/pages/RegisterGym.jsx | Public or redirect | Partially verified |
| /register/owner | frontend/src/pages/RegisterGym.jsx | Public or redirect | Partially verified |
| /register/review | frontend/src/pages/RegisterGym.jsx | Public or redirect | Partially verified |
| /register/payment | frontend/src/pages/RegisterGym.jsx | Public or redirect | Partially verified |
| /register/success | frontend/src/pages/RegisterGym.jsx | Public or redirect | Partially verified |
| /login/* | frontend/src/pages/Login.jsx | Public or redirect | Partially verified |
| /signup | frontend/src/pages/Signup.jsx | Public or redirect | Verified by runtime test |
| /register-member | frontend/src/pages/RegisterMember.jsx | Public or redirect | Verified by runtime test |
| /register-member/* | frontend/src/pages/RegisterMember.jsx | Public or redirect | Partially verified |
| /signup/* | frontend/src/pages/RegisterMember.jsx | Public or redirect | Partially verified |
| /register/* | frontend/src/pages/RegisterMember.jsx | Public or redirect | Partially verified |
| /activate-account/* | frontend/src/pages/ActivateAccount.jsx | Public or redirect | Partially verified |
| /forgot-password | frontend/src/pages/ForgotPassword.jsx | Public or redirect | Partially verified |
| /reset-password/* | frontend/src/pages/ResetPassword.jsx | Public or redirect | Partially verified |
| /platform/tenants | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/plans | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/features | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/revenue | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/devices | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/support | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/users | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/announcements | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/audit | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/health | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/settings | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/billing | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/subscriptions | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/system-health | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
| /platform/tenants/:id | frontend/src/pages/Platform/PlatformControlCenter.jsx | PlatformLayout | Partially verified |
