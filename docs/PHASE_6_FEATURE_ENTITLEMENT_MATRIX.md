# Man & Machine — Phase 6 Feature Entitlement Matrix

Unknown feature keys are denied by default (`403 UNKNOWN_FEATURE`). Missing `SaasSubscription` fails closed (`isEntitled: false`) unless `LEGACY_APPROVED`.

| Feature Key | Backend Enforcement | Frontend Route | Status |
|---|---|---|---|
| `MULTI_BRANCH` | `saasUsageEntitlementService` + branch limit | `/admin/branches` | Verified (`test-phase-6`, `test-phase-9`) |
| `BIOMETRIC_INTEGRATION` | `requireFeature('BIOMETRIC_INTEGRATION')` on `/api/biometric/*` | `/admin/biometric` | Verified (`test-phase-6`, `test-phase-9`) |
| `ADVANCED_REPORTS` | `requireFeature('ADVANCED_REPORTS')` on `/api/reports/*` & `/api/admin/reports` | `/admin/reports` | Verified (`test-phase-1`, `test-phase-6`) |
| `FINANCIAL_ANALYTICS` | `requireFeature('FINANCIAL_ANALYTICS')` on `/api/admin/finance/*` | `/admin/finance/*` | Verified (`test-phase-6`, `test-phase-9`) |
| `TRAINER_MANAGEMENT` | `requireFeature('TRAINER_MANAGEMENT')` on `/api/admin/trainers*` | `/admin/trainers` | Verified (`test-phase-6`) |
| `EMPLOYEE_MANAGEMENT` | `requireFeature('EMPLOYEE_MANAGEMENT')` on `/api/admin/employees/*` | `/admin/employees` | Verified (`test-phase-6`, `test-phase-9`) |
| `WHATSAPP_NOTIFICATIONS` | `requireFeature('WHATSAPP_NOTIFICATIONS')` on `/api/whatsapp/*` | `/admin/whatsapp` | Verified (`test-phase-6`) |
