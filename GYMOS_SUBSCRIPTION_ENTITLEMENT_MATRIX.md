# GymOS — Subscription Plan & Entitlement Enforcement Matrix

## 1. Entitlement Resolution Architecture

- **Authoritative Service:** `backend/src/services/saasUsageEntitlementService.js`
- **Entitled Subscription Statuses:** `TRIALING`, `ACTIVE`, `PAST_DUE`, `GRACE_PERIOD` — now verified in **real time** against `trialEndDate`, `gracePeriodEnd`, and `cancelAtPeriodEnd && currentPeriodEnd` even if the renewal scheduler has not yet run.
- **Grandfathering / Snapshots:** Uses `sub.planSnapshot` when `plan.subscriberPolicy !== 'APPLY_IMMEDIATELY'`. `planSnapshot` and `planVersion` are now **refreshed atomically** on every paid upgrade/plan change and scheduled downgrade execution.
- **Overrides:** Supports time-bounded `GRANT` / `RESTRICT` `tenantOverrides.featureOverrides` and legacy `enabledFeatures`/`disabledFeatures`, validated against feature dependencies (`validateFeatureCombination`).
- **Cache Safety:** L1 `ENTITLEMENT_CACHE` (15s TTL, bounded to 2,000 entries) invalidated via local delete + Redis pub/sub (`platformConfigCache.js`).

## 2. Default Plans (Seeded when `AUTO_SEED_DEFAULT_SAAS_PLANS=true`)

| Plan | Monthly (INR) | Branches | Active Members | Trainers | Employees | Admins | Biometric Devices | SMS/mo | WhatsApp/mo | Email/mo |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `BASIC` | 1,499 | 1 | 250 | 5 | 10 | 3 | 2 | 500 | 0 | 1,000 |
| `PREMIUM` | 2,999 | 5 | 1,500 | 25 | 50 | 10 | 10 | 5,000 | 5,000 | 10,000 |
| Custom/Enterprise | Custom | Dynamic (`-1` = unlimited) | Dynamic | Dynamic | Dynamic | Dynamic | Dynamic | Dynamic | Dynamic | Dynamic |

*Note: Custom plans with `isCustom: true` and `assignedTenantIds` are now restricted so only assigned tenants can check out or switch to them.*

## 3. Feature Catalog & Backend Enforcement Matrix

| Feature Key | Config Type | Depends On | Backend Enforcement Location | Status |
|---|---|---|---|---|
| `GYM_ADMINISTRATION` | BOOLEAN (Core) | — | `authMiddleware.js`, `getTenantEntitlements` | Enforced |
| `CLIENT_MANAGEMENT` | QUOTA (Core) | `GYM_ADMINISTRATION` | `adminRoutes.js`, `assertWithinPlanLimit('activeMembers')` | Enforced |
| `MEMBERSHIP_MANAGEMENT` | BOOLEAN (Core) | `CLIENT_MANAGEMENT` | `adminRoutes.js` (`/membership-plans`, `/memberships`, `/membership-upgrades`), `/api/membership-plans/available` | **Hardened** |
| `ATTENDANCE_TRACKING` | BOOLEAN | `CLIENT_MANAGEMENT` | `adminRoutes.js` (`/attendance*`) | **Hardened** |
| `BIOMETRIC_INTEGRATION` | QUOTA | `ATTENDANCE_TRACKING` | `biometricRoutes.js`, `bridgeRoutes.js`, `admsRoutes.js` (`/iclock/*`), `adminRoutes.js` (`bulk-biometric-sync`), `clientRoutes.js` | **Hardened** |
| `MIGRATION_CENTER` | BOOLEAN | `CLIENT_MANAGEMENT` | `migrationRoutes.js` (removed `\|\| CLIENT_MANAGEMENT` bypass & fail-closed missing tenant), `migrationJobRunnerService.js` | **Hardened** |
| `FINANCIAL_ANALYTICS` | BOOLEAN | `MEMBERSHIP_MANAGEMENT` | `financeRoutes.js`, `adminRoutes.js` | Enforced |
| `EMPLOYEE_MANAGEMENT` | QUOTA | `GYM_ADMINISTRATION` | `employeeRoutes.js`, `migrationExecutionService.js` | **Hardened** |
| `TRAINER_MANAGEMENT` | QUOTA | `GYM_ADMINISTRATION` | `adminRoutes.js` (`/trainers`, `/trainer-bookings`), `/api/public/trainers`, `migrationExecutionService.js` | **Hardened** |
| `CLIENT_LOGIN` | BOOLEAN | `CLIENT_MANAGEMENT` | `adminController.js` (`createClient`, `createClientLoginAccess`, **`convertEnquiryToClient`**), `authService.js` | **Hardened** |
| `CLIENT_PORTAL` | BOOLEAN | `CLIENT_LOGIN` | `clientRoutes.js`, `authService.js` | Enforced |
| `CLIENT_SELF_REGISTRATION` | BOOLEAN | `CLIENT_LOGIN`, `CLIENT_PORTAL` | `authService.js` (`registerClient`) | Enforced |
| `WORKOUT_MANAGEMENT` | BOOLEAN | `TRAINER_MANAGEMENT` | `adminRoutes.js` (`/exercises`, `/workouts/*`), `trainerRoutes.js` | **Hardened** |
| `DIET_MANAGEMENT` | BOOLEAN | `CLIENT_MANAGEMENT` | `supportedByCode: false`, `isActive: false` — blocked from activation | Enforced |
| `FITNESS_PROGRESS` | BOOLEAN | `CLIENT_MANAGEMENT` | `clientRoutes.js`, `trainerRoutes.js` | Enforced |
| `SMS_NOTIFICATIONS` | QUOTA | `GYM_ADMINISTRATION` | `smsService.js`, `smsRoutes.js` (`/test`), BullMQ `NOTIFICATIONS` | **Hardened** |
| `WHATSAPP_NOTIFICATIONS` | QUOTA | `GYM_ADMINISTRATION` | `whatsappService.js`, `whatsappRoutes.js`, BullMQ `NOTIFICATIONS` | **Hardened** |
| `EMAIL_NOTIFICATIONS` | QUOTA | `GYM_ADMINISTRATION` | **`emailService.js`**, `smsRoutes.js` (`/email/send-test`), `adminController.js` (`createAnnouncement`), BullMQ `NOTIFICATIONS` | **Hardened** |
| `ADVANCED_REPORTS` | BOOLEAN | `GYM_ADMINISTRATION` | `reportRoutes.js`, `adminRoutes.js` (`/reports`) | Enforced |
| `MULTI_BRANCH` | QUOTA | `GYM_ADMINISTRATION` | `adminController.js` (`createBranch`) | Enforced |
| `API_ACCESS` | QUOTA | `GYM_ADMINISTRATION` | `bridgeRoutes.js`, `accessControllerService.js` | **Hardened** |
| `DATA_EXPORTS` | BOOLEAN | `GYM_ADMINISTRATION` | `adminRoutes.js` (`/data-export/:type`, `/attendance/export`) | **Hardened** |
| `CUSTOM_BRANDING` | CONFIG | `GYM_ADMINISTRATION` | `tenantConfigController.js` | Enforced |

## 4. Quota Enforcement Matrix

| Resource Key | Limit Field | What Counts | Enforcement Paths | Atomic? | Release on Fail? |
|---|---|---|---|---|---|
| `activeMembers` / `activeClients` | `maxActiveClients` / `maxActiveMembers` | Unique non-deleted members with `ACTIVE` membership, `expiryDate > now`, `startDate <= IST endOfToday` (or null), `reversal.isReversed != true` | `createClientMembership`, `resumeClientMembership`, `membershipRenewalService`, `membershipUpgradeService.activateDueScheduledUpgrades`, `migrationExecutionService` (fast & safe paths), `authService.registerClient` | Yes (`TenantUsageCounter.findOneAndUpdate` + `RESERVATION_EPOCH`) | Yes (`releaseReservedSlot`) |
| `branches` | `maxBranches` | Active `Branch` docs | `adminController.createBranch` | Yes | Yes |
| `trainers` | `maxTrainers` | `User` (`role: 'TRAINER'`, status active/pending) | `adminController.createTrainer`, `migrationExecutionService` | Yes | Yes |
| `employees` | `maxEmployees` | `Employee` (`employmentStatus: 'ACTIVE'`) | `employeeService`, `migrationExecutionService` | Yes | Yes |
| `admins` | `maxAdmins` | `User` (staff admin roles, active/pending) | `reconcileTenantUsage` (check remaining direct create paths) | Partial | — |
| `biometricDevices` | `maxBiometricDevices` | Active non-deleted/non-replaced `BiometricDevice` | `registerDevice`, `activateDevice`, `toggleDeviceStatus`, `bridgeRoutes POST /devices` | Yes | Yes |
| `integrations` | `maxIntegrations` | Active `BiometricDevice` + **`AccessController` (`isEnabled: true`)** | `accessControllerService.createController` | Yes | Yes |
| `sms` | `maxSmsPerMonth` | Monthly SMS sends (`usageMonth: YYYY-MM`) | `smsService.sendNotification` (post-validation) | Yes | Yes |
| `whatsapp` | `maxWhatsappPerMonth` | Monthly WhatsApp sends (`usageMonth: YYYY-MM`) | `whatsappService.queueTemplateMessage` (post-validation) | Yes | Yes |
| `email` | `maxEmailsPerMonth` | Monthly email sends (`usageMonth: YYYY-MM`) | `emailService.sendEmailNotification` (post-validation) | Yes | Yes |
