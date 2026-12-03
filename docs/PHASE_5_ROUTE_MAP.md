# Man & Machine — Phase 5 Route Map

- **Public Routes**: `/`, `/pricing`, `/terms`, `/privacy`, `/register-gym`, `/register`, `/register/plan|business|owner|review|payment|success`, `/login`, `/login/:tenantSlug`, `/signup`, `/signup/:tenantSlug`, `/register/:tenantSlug`, `/activate-account/:token`, `/forgot-password`, `/reset-password/:token`.
- **Platform Routes**: `/platform/login`, `/platform/dashboard|tenants|plans|features|revenue|devices|support|users|announcements|audit|health|settings`.
- **Admin Routes**: `/admin/dashboard`, `/admin/onboarding`, `/admin/settings/tenant|billing|value-configuration`, `/admin/branches`, `/admin/clients`, `/admin/trainers`, `/admin/employees`, `/admin/membership-plans`, `/admin/memberships`, `/admin/attendance`, `/admin/biometric`, `/admin/payments`, `/admin/finance/*`, `/admin/reports`, `/admin/support`, `/admin/notifications`, `/admin/sms`, `/admin/whatsapp`, `/admin/website/*`.
- **Trainer Routes**: `/trainer/dashboard`, `/trainer/clients`, `/trainer/clients/:id`, `/trainer/workouts`, `/trainer/workouts/create`, `/trainer/schedule`, `/trainer/sessions`, `/trainer/progress`, `/trainer/attendance`, `/trainer/notifications`, `/trainer/profile`, `/trainer/settings`.
- **Client Routes**: `/client/dashboard`, `/client/workouts`, `/client/workouts/:id`, `/client/attendance`, `/client/biometric`, `/client/progress`, `/client/membership`, `/client/payments`, `/client/my-trainer`, `/client/notifications`, `/client/profile`, `/client/settings`.
- **Fallback**: Unknown routes render `NotFound.jsx` (404).
