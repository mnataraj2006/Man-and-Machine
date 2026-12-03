# Man & Machine — Phase 2 Database Migration Guide

## 1. Migration Runner Architecture

- **Runner**: `backend/src/scripts/migrationRunner.js`
- **Index Audit Utility**: `backend/src/scripts/indexAudit.js`
- **State Collection**: `MigrationRecord` (`migrationrecords`)
- **Concurrency Lock**: `SchedulerLock` (`DATABASE_MIGRATION_RUNNER`, 300s TTL with fencing token)
- **Safety Default**: CLI defaults to **read-only dry-run** (`dryRun = true`). Applying changes requires `--apply`. Production execution (`NODE_ENV=production`) additionally requires `--confirm-production`.

---

## 2. Exact Commands

### Read-Only Schema vs. DB Index Audit
```bash
node backend/src/scripts/indexAudit.js
```

### Dry-Run Migration (Default — Safe Read-Only)
```bash
node backend/src/scripts/migrationRunner.js
```

### Staging Execution
```bash
NODE_ENV=staging MONGODB_DB_NAME=man_and_machine_staging node backend/src/scripts/migrationRunner.js --apply
```

### Production Execution (Requires Explicit Owner Approval & Backup)
```bash
NODE_ENV=production node backend/src/scripts/migrationRunner.js --apply --confirm-production
```

---

## 3. Production Prerequisites & Rollback Limitations

1. **Backup**: Capture a verified MongoDB Atlas snapshot / encrypted `backupService` archive before running `--apply`.
2. **Application Deployment Order**: Deploy Phase 2 application code (with `autoIndex: false` in `NODE_ENV=production`) and run `migrationRunner.js --apply --confirm-production` during a brief maintenance window.
3. **Rollback Limitations**: Once multiple tenants create identical `city`, `MM######`, `EMP###`, or `INV-*` values, dropping tenant-scoped indexes to recreate legacy global unique indexes will fail with `E11000`. Use forward-recovery (fix data/index in place) rather than rolling back unique index drops.
