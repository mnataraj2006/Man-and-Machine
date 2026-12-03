# Man & Machine — Phase 2 Database Architecture

## 1. Model Inventory & Ownership Classification (`65` MongoDB Models + `3` SQLite Bridge Tables)

### Category A — Platform-Global (`13` Models)
`Tenant`, `SaasPlan`, `SaasSubscription`, `SaasPayment`, `SaasInvoice`, `SaasBillingConfig`, `SaasWebhookEvent`, `PendingGymRegistration`, `PlatformSettings`, `PlatformAnnouncement`, `PlatformAuditLog`, `PlatformSupportAccessSession`, `TenantUsageCounter` (linked to `tenantId` for platform metering).

### Category B — Tenant-Owned (`32` Models)
`User` (`tenantId: null` only for `PLATFORM_*` roles), `ClientProfile`, `MembershipPlan`, `Membership`, `Payment`, `Invoice`, `Expense`, `FinanceConfig`, `FinanceCounter`, `DashboardConfiguration`, `WorkoutPlan`, `WorkoutSession`, `Exercise`, `ProgressRecord`, `TrainerNote`, `TrainerProfile`, `TrainerBooking`, `TrainingAppointment`, `Enquiry`, `Notification`, `EmailLog`, `EmailTemplate`, `SmsLog`, `SmsSettings`, `SmsTemplate`, `WhatsAppAutomation`, `WhatsAppMessage`, `WhatsAppTemplate`, `WebsiteContent`, `WebsiteMedia`, `Branch`.

### Category C — Tenant-and-Branch-Owned (`13` Models)
`Employee`, `BiometricDevice`, `BiometricUserMapping`, `BiometricEnrollment`, `BiometricConsent`, `BiometricDeviceCommand`, `BiometricDeviceLog`, `BiometricDeviceSyncJob`, `BiometricPinSequence`, `AccessController`, `AccessControlEvent`, `Attendance`, `AttendanceNotification`.

### Category D — Internal Infrastructure (`7` MongoDB Models + `3` SQLite Tables)
- **MongoDB**: `ClientSequence` (tenant-scoped via `${tenantId}:client` / `${tenantId}:employee`), `BridgeRegistration` (tenant/branch-scoped), `AdmsBridgeState` (globally unique `bridgeId`), `BackupRecord` (global), `MigrationRecord` (global), `SchedulerLock` (global), `RevokedToken` (TTL-indexed `jti` blacklist).
- **ADMS Bridge SQLite**: `outbox_events`, `device_state`, `registry_cache`.

---

## 2. Canonical Identity & Relationship Rules

- **Internal Identity**: MongoDB `ObjectId` (`_id`) is immutable and never replaced by display IDs.
- **Client Identity**: `ClientProfile` is the canonical gym member entity (`clientProfileId` internal FK, `clientId` `MM######` tenant-scoped display ID, optional `userId` for login). Walk-in members exist without `User`.
- **Branch Identity**: `Branch._id` is permanent; `branchCode` (synced with `code`) is unique within `{ tenantId, branchCode }`; `city` is non-unique so a single tenant can operate multiple branches in the same city.
- **Global Account Email**: `User.email` remains globally unique in Phase 2 to prevent ambiguous multi-tenant login/recovery.
- **Biometric Identity**: `BiometricDevice.serialNumber` is globally unique; `BiometricUserMapping` is unique per `{ deviceId, biometricUserId }`; `BiometricEnrollment` is unique per subject+branch via partial unique indexes (`clientProfileId`, `employeeId`, `trainerProfileId`).
- **Billing Environment Separation**: `SaasPayment`, `SaasInvoice`, `SaasWebhookEvent`, and `PendingGymRegistration` include `environment` (`SANDBOX`, `LIVE`, `UNKNOWN`) derived from server config.
- **Referential Integrity**: Reusable validators in `backend/src/utils/referentialIntegrity.js` (`validateBranchInTenant`, `validateClientProfileInTenant`, `validateMembershipPlanInTenant`, `validateMembershipInTenant`, `validateUserInTenant`, `validateBiometricDeviceInTenant`) enforce same-tenant, non-orphan references inside or outside transactions.
