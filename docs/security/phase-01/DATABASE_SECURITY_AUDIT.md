# DATABASE SECURITY AUDIT

## 1. Schema & Plugin Architecture
- **57 Tenant-Owned Models** use `tenantPlugin` (`backend/src/models/plugins/tenantPlugin.js`), which enforces `tenantId` scoping on `find`, `findOne`, `countDocuments`, `exists`, `distinct`, `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `deleteOne`, `deleteMany`, `findOneAndDelete`, `aggregate`, `save`, and `insertMany` whenever an `AsyncLocalStorage` context is active, and strips `tenantId` mass-assignment mutations on updates.
- **14 Tenant-Scoped / Mixed Models** without `tenantPlugin` (`User`, `BulkEmployeeJob`, `IdempotencyRecord`, `PendingGymRegistration`, `PlatformAuditLog`, `PlatformSupportAccessSession`, `SaasInvoice`, `SaasPayment`, `SaasSubscription`, `SaasWebhookEvent`, `SecurityActivity`, `SupportTicket`, `TenantUsageCounter`, `UserSession`) are explicitly scoped in service/controller queries.
- **11 Global / Platform Models** (`Tenant`, `SaasPlan`, `SaasPlanVersion`, `SaasFeature`, `SaasBillingConfig`, `PlatformSettings`, `PlatformAnnouncement`, `RevokedToken`, `SchedulerLock`, `BackupRecord`, `MigrationRecord`) intentionally operate globally.

## 2. Input & Query Sanitization
- `backend/src/server.js` strips `$`-prefixed operators and `__proto__`, `constructor`, `prototype` keys from `req.body` and `req.query` on non-ADMS routes.
- `ObjectId` format validation (`mongoose.Types.ObjectId.isValid`) is enforced in `findTenantRecordById`, `assertBranchBelongsToTenant`, and `protect`.

## 3. Index Review & Compatibility
- **Global Unique Indexes on Tenant-Owned Models (Reviewed):**
  - `DashboardConfiguration.scopeKey`: Globally unique, but `dashboardConfigService.js` namespaces keys by `${tenantId}:` (safe in practice).
  - `BiometricDevice.serialNumber`: Intentionally globally unique across active devices (`{ isDeleted: false }`) to prevent hardware serial hijacking across gyms.
  - `User.email`: Intentionally globally unique for unified login.
  - `Payment.transactionId`, `TrainerBooking.bookingReference`: Unique generated references.
  - `UserSession.expiresAt`: Duplicate `index: true` removed in Phase 1 so the 7-day TTL index (`expireAfterSeconds`) applies cleanly without Mongoose warnings. **Production Note:** Verify `db.usersessions.getIndexes()` in production; if an existing `expiresAt_1` index lacks `expireAfterSeconds: 0`, apply `collMod` or drop/recreate during a maintenance window.
- **Schema/Index Changes in Phase 1:** Only removal of redundant `index: true` on `UserSession.expiresAt` (no destructive or blocking index migrations).
