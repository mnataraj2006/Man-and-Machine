# PHASE 10 — PRODUCTION MIGRATION RUNBOOK

> **WARNING**: Never execute write migrations (`--apply`) against MongoDB Atlas without first taking a verified Atlas snapshot/encrypted backup and completing the `--dry-run` gate below.

---

## 1. Pre-Migration Checklist

1. Confirm target maintenance window and pause background writes if shifting from legacy single-tenant schema.
2. Verify replica-set connection string in `MONGODB_URI` (`backend/.env` or AWS Secrets Manager). Transactions require a replica set (MongoDB Atlas M0+ / dedicated replica set).
3. Take an on-demand **MongoDB Atlas Snapshot** and verify encrypted backup script readiness.
4. Confirm no conflicting migration lock exists in `schedulerlocks` (`key: "DATABASE_MIGRATION_RUNNER"`).

---

## 2. Step-by-Step Execution Procedure

Run all commands from `backend/`:

### Step 1: Read-Only Index & Integrity Audit
```bash
node src/scripts/indexAudit.js
node src/scripts/financialReconciliation.js
```
Inspect stdout for missing indexes, duplicate keys, or pre-existing financial ledger discrepancies. Resolve duplicate `(tenantId, serialNumber)` or duplicate `(tenantId, branchCode)` records before mutating indexes.

### Step 2: Mandatory Dry-Run Migration Pass
```bash
node src/scripts/migrationRunner.js --dry-run
```
Verify every pending migration returns `status: "DRY_RUN"` (or `"SKIPPED"`) with `duplicateGroups: 0`.

### Step 3: Controlled Production Apply
`migrationRunner.js` blocks production execution unless BOTH `--apply` and `--confirm-production` are passed when `NODE_ENV=production`:
```bash
NODE_ENV=production node src/scripts/migrationRunner.js --apply --confirm-production
```
(Optional single-migration execution: append `--id=<migrationId>`.)

### Step 4: Verify Idempotency & Post-Migration State
Re-run the dry-run and index audit immediately:
```bash
node src/scripts/migrationRunner.js --dry-run
node src/scripts/indexAudit.js
node src/scripts/financialReconciliation.js
```
Confirm all migrations report `SKIPPED` (`alreadyApplied`) and `indexAudit.js` reports clean parity.

### Step 5: Bootstrap Initial Platform Owner (First-Time Setup Only)
If no `PLATFORM_OWNER` account exists yet:
```bash
node src/scripts/bootstrapPlatformOwner.js
```
Immediately sign in via `/platform/login` and enroll TOTP MFA (`/api/auth/mfa/enroll` + `/api/auth/mfa/verify`).

---

## 3. Rollback Strategy

- **Before Index Drop**: Because `dryRun` checks duplicates prior to mutation, failures abort without modifying indexes.
- **After Failed Partial Run**:
  1. Do not delete `migrationrecords` entries manually until diagnosing `errorMessage`.
  2. Restore the pre-migration MongoDB Atlas Snapshot taken in Section 1 if data corruption occurred.
  3. Inspect `schedulerlocks` if a process crashed mid-run (`MIGRATION_LOCK_KEY = 'DATABASE_MIGRATION_RUNNER'` automatically expires or can be cleared after verifying no runner process is alive).
