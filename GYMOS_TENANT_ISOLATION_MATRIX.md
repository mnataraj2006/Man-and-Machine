# GymOS — Tenant Isolation Matrix

**Total Model Files Audited:** 96 (97 Mongoose models)
**Total Route Files Audited:** 22 (694 route definitions)

## 1. Enforcement Layers

| Layer | Mechanism | Scope | Status |
|---|---|---|---|
| HTTP Auth | `middleware/authMiddleware.js` (`protect`) | Validates HS256 JWT, `RevokedToken`, `tokenVersion`, tenant status (`ACTIVE`/`SUSPENDED`/`ARCHIVED`), binds `AsyncLocalStorage` context | Hardened (projected `authorizedBranchIds`, `branchAccessScope`; tenant-scoped `customroles` `$lookup`; strict `/api/billing/` check) |
| Runtime ORM | `models/plugins/tenantPlugin.js` | Enforces `tenantId` filter on queries, `aggregate`, `save`, `insertMany`, **`bulkWrite`**, blocks `$rename`/pipeline mutations | Hardened (58 -> 62 models; added `WhatsAppMessage`, `BulkEmployeeJob`, `TenantExportJob`, `TenantUsageCounter`) |
| ADMS / Bridge | `routes/admsRoutes.js`, `routes/bridgeRoutes.js` | Timing-safe bridge auth, fail-closed `assignedDeviceIds`, `runWithSystemTenantContext`, `BIOMETRIC_INTEGRATION` entitlement check | Hardened |
| WebSocket | `services/socketService.js` | HS256 JWT + `RevokedToken` + `tokenVersion` + tenant/branch room scoping | Verified OK |
| Redis Cache | `services/cacheRegistry.js`, `services/distributedCacheService.js` | Keys scoped by `tenantId:branchScope:roleScope`; L1 eviction fixed for `cacheRegistry` key format | Hardened |
| Exports | `services/tenantExportPipeline.js` | Field allowlists, AES-256-GCM S3 encryption, tenant-scoped queries, CSV formula injection neutralized | Hardened |
| Frontend Cache | `frontend/src/utils/requestCache.js` | Scoped by `userId:tenantId:role:sessionEpoch:tokenHash`; cleared on login/logout/scope change | Verified OK |

## 2. Resource & Endpoint Isolation Matrix

| Tenant-Scoped Resource | Model (`tenantPlugin`) | Key Endpoints | Auth / Isolation Mechanism | Verified Result |
|---|---|---|---|---|
| Members | `ClientProfile` (Yes) | `/api/admin/clients*` | `protect`, `authorizeTenantAdminPortal`, `tenantPlugin`, `getTenantFilter` | PASS (`phase1Isolation`, `test-multi-tenant-isolation-e2e`, `test-multi-tenant-security-audit-e2e`) |
| Employees & Trainers | `Employee` (Yes), `TrainerProfile` (Yes) | `/api/admin/employees*`, `/api/admin/trainers*`, `/api/client/trainers*` | `tenantPlugin`, `TRAINER_MANAGEMENT`, tenant-filtered trainer lookups in `clientController` | PASS (cross-tenant trainer IDOR fixed) |
| Membership Plans & Memberships | `MembershipPlan` (Yes), `Membership` (Yes) | `/api/admin/membership-plans*`, `/api/admin/memberships*`, `/api/client/membership*` | `MEMBERSHIP_MANAGEMENT`, `tenantPlugin`, `assertSameTenant`, server-side purchase state | PASS (`finalP0SecurityRegressions`, `saasCoreBusinessAudit`) |
| Attendance | `Attendance` (Yes), `AttendanceNotification` (Yes) | `/api/admin/attendance*`, `/iclock/cdata` | `ATTENDANCE_TRACKING`, `tenantPlugin`, tenant-scoped `rawEventReference` index | PASS |
| Biometric Devices & Enrollments | `BiometricDevice` (Yes), `BiometricEnrollment` (Yes), `BiometricUserMapping` (Yes) | `/api/biometric/*`, `/api/bridge/*`, `/iclock/*` | `BIOMETRIC_INTEGRATION`, `runWithSystemTenantContext`, fail-closed bridge auth, `assignedDeviceId` scoping | PASS (`finalP0SecurityRegressions`, `test-multi-tenant-isolation-e2e`) |
| Access Controllers | `AccessController` (Yes), `AccessControlEvent` (Yes) | `/api/biometric/access-controllers*` | `tenantPlugin`, tenant-scoped `commandId` unique index, `tenantId` on all event writes | Fixed |
| Invoices, Payments, Expenses | `Invoice` (Yes), `Payment` (Yes), `Expense` (Yes) | `/api/admin/finance/*`, `/api/admin/payments*` | `tenantPlugin`, tenant-scoped `ensureLegacyInvoicesSynced(tenantId)`, transactional `refundInvoice` | PASS (`financialReconciliation`, `memberPaymentsBilling360`, `saasCoreBusinessAudit`) |
| Trainer Bookings | `TrainerBooking` (Yes) | `/api/admin/trainer-bookings*`, `/api/client/trainers/:id/book` | `tenantPlugin`, explicit `tenantId` filter on `confirmTrainerBookingPayment` | PASS (`saasCoreBusinessAudit`) |
| Workouts & Exercises | `WorkoutPlan` (Yes), `Exercise` (Yes) | `/api/admin/workouts/*`, `/api/trainer/workouts/*` | `WORKOUT_MANAGEMENT`, explicit `tenantId` on templates/assign/duplicate | PASS (`saasCoreBusinessAudit`) |
| Leads & Enquiries | `Enquiry` (Yes) | `/api/admin/enquiries*` | `tenantPlugin`, explicit `tenantId`, `assertBranchBelongsToTenant`, `enforceAdminBranchAccess` | PASS (`saasCoreBusinessAudit`) |
| Branches | `Branch` (Yes) | `/api/admin/branches*`, `/api/branches` | `tenantPlugin`, `getTenantFilter`, `getSettings` scoped | PASS (`phase1Isolation`) |
| Notifications & Announcements | `Notification` (Yes) | `/api/admin/notifications/announcements` | `tenantPlugin`, explicit `tenantId` on GET/POST, `assertBranchBelongsToTenant` | PASS (`saasCoreBusinessAudit`) |
| SMS / Email / WhatsApp | `SmsLog` (Yes), `EmailLog` (Yes), `WhatsAppMessage` (**Yes — Added**) | `/api/admin/sms/*`, `/api/admin/communications/*`, `/api/admin/whatsapp/*` | `tenantId`-scoped `eventKey` indexes, DLR handlers require `tenantId`, `settings.manage` on DLR | PASS (`saasCoreBusinessAudit`, `test-multi-tenant-security-audit-e2e`) |
| Migration Sessions & Staging | `MigrationSession` (Yes), `MigrationStagingRecord` (Yes) | `/api/migration/*` | Strict `MIGRATION_CENTER` feature check, fail-closed missing `tenantId`, `executionLease` | Hardened |
| Bulk Jobs & Exports | `BulkEmployeeJob` (**Yes — Added**), `TenantExportJob` (**Yes — Added**) | `/api/admin/employees/*`, `/api/platform/phase2/*` | `tenantPlugin`, S3 key prefixed by `tenantId`, CSV formula neutralization | Hardened |
| Usage Counters | `TenantUsageCounter` (**Yes — Added**) | Internal + `/api/billing/overview` | `tenantPlugin`, monotonic `RESERVATION_EPOCH` + coalesced reconcile | PASS (2/10/50/100 concurrency) |
| SaaS Billing | `SaasSubscription`, `SaasInvoice`, `SaasPayment`, `SaasCouponRedemption` | `/api/billing/*`, `/api/platform/*` | Explicit `tenantId` ownership assertions, custom plan assignment check, platform RBAC + step-up | PASS (`saasCoreBusinessAudit`, `subscriptionBillingLifecycle`, `sandboxPaymentTesting`) |
| Reports & Analytics | Aggregations | `/api/reports/*`, `/api/admin/reports` | `ADVANCED_REPORTS`, `getTenantFilter`, `originQ` parity in `branchComparison` | PASS (`test-multi-tenant-security-audit-e2e`) |
| Platform Owner Cross-Tenant | Explicit `runWithPlatformContext` | `/api/platform/*`, `/api/platform/phase2-4/*` | `requirePlatformPermission` + `requireStepUp` + `PlatformAuditLog` / `durablePlatformAuditService` | Verified OK |

## 3. Unique Index Tenant-Scoping Remediations

| Model | Old Index | New Index |
|---|---|---|
| `WhatsAppMessage` | `{ eventKey: 1 }` (no `tenantId`) | `{ tenantId: 1, eventKey: 1 }` (partial unique) |
| `EmailLog` | `{ eventKey: 1 }` | `{ tenantId: 1, eventKey: 1 }` (partial unique) |
| `SmsLog` | `{ eventKey: 1 }` | `{ tenantId: 1, eventKey: 1 }` (partial unique) |
| `AttendanceNotification` | `{ rawEventReference: 1 }` | `{ tenantId: 1, rawEventReference: 1 }` (partial unique) |
| `AccessControlEvent` | `{ commandId: 1, eventStage: 1 }` | `{ tenantId: 1, commandId: 1, eventStage: 1 }` (partial unique) |
| `SaasCouponRedemption` | `{ couponId: 1, idempotencyKey: 1 }` | `{ couponId: 1, tenantId: 1, idempotencyKey: 1 }` (partial unique) |

*Note: Existing production MongoDB collections must drop legacy non-tenant-scoped indexes via a controlled index migration before creating the new compound unique indexes.*
