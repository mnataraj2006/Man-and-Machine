# GymOS Production Database Migration Runbook

**Migration Script:** `backend/src/scripts/migrateTenantScopedIndexes.js`  
**Target Collections:**
- `WhatsAppMessage`
- `EmailLog`
- `SmsLog`
- `AttendanceNotification`
- `AccessControlEvent`
- `SaasCouponRedemption`
- `DashboardConfiguration` (inspect-only audit)

> [!CAUTION]
> **DO NOT** execute `--execute` against production without a verified snapshot backup, completed `--dry-run` review, and explicit owner approval.

## 1. Prerequisites
1. Take a full MongoDB Atlas / snapshot backup and record the snapshot ID and timestamp.
2. Confirm staging rehearsal succeeded with zero unresolved ambiguous ownership records.
3. Ensure `MONGODB_URI` points to the intended environment and verify database name before running.

## 2. Dry-Run Inspection (Safe, Read-Only)
```bash
cd backend
node src/scripts/migrateTenantScopedIndexes.js --dry-run
```
Review the JSON output for:
- Existing index inventory (legacy global unique indexes)
- Documents missing `tenantId`
- Backfillable ownership vs. ambiguous records requiring manual review
- Potential duplicate keys under the new `(tenantId, ...)` compound unique constraint

## 3. Execution (Maintenance Window)
1. Enable maintenance mode or pause background workers that write to the affected collections.
2. Run:
```bash
cd backend
node src/scripts/migrateTenantScopedIndexes.js --execute
```
3. The script creates and verifies replacement tenant-scoped compound indexes **before** dropping legacy global unique indexes, preserving uniqueness protection during execution.
4. Re-run `--dry-run` to confirm idempotency (`0` pending actions).

## 4. Rollback Procedure (Zero Data Loss for Post-Snapshot Writes)
- If any error occurs **before** dropping legacy indexes, abort immediately — existing indexes remain intact and no data is lost.
- **DO NOT** blindly restore a pre-migration snapshot over an active database if legitimate transactions arrived during or after the maintenance window (e.g., payment webhooks, ADMS attendance punches, API writes, background job completions).
- If rollback is required after completion:
  1. Keep write traffic paused (or buffer incoming webhooks/ADMS events in queue).
  2. Export all delta records created/updated since the snapshot timestamp (`createdAt >= snapshotTime || updatedAt >= snapshotTime`) across `Payment`, `Invoice`, `SaasPayment`, `SaasSubscription`, `Attendance`, `BiometricDeviceCommand`, and `ClientProfile`.
  3. Restore the snapshot to a **separate recovery database** (or staging database), replay/merge the delta records idempotently by natural unique key (`providerPaymentId`, `invoiceNumber`, `eventId`, ADMS `(deviceId, biometricUserId, timestamp)`), verify counts, and only then cut over.
  4. Never discard incoming Razorpay webhooks or biometric attendance punches.

## 5. Rehearsal Evidence
Verified in `backend/src/testing/saasPhase2BlockerClosure.test.js` (Section 5: `dry-run` -> `execute` -> idempotent re-run on synthetic legacy dataset): **PASS**.
