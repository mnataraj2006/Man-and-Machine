# Phase 1 Deployment and Recovery Guide

No production migration or deployment was executed in this remediation task.

## Required deployment order

1. Confirm the application release includes the tenant ownership fixes, updated website content controller, compatible `WebsiteContent` schema, and migration scripts. Take a restorable backup and record collection counts and all current indexes for `websitecontents`, `branches`, and the dependent branch collections.
2. Obtain named administrator approval and evidence for every legacy content and branch mapping. Do not infer tenant ownership from names, city, dates, or document order.
3. Rehearse against a restorable copy using the exact rehearsal commands below. Review all unresolved rows, tenant key duplicates, dependent counts, dependent ownership assignments, and migration output.
4. Schedule a maintenance window. Disable website CMS writes and new tenant CMS initialization while mappings and the website index are in transition. Keep registration and public CMS reads unavailable during the index gap; the old global `key_1` index cannot support multiple tenant `main` records.
5. Deploy the compatible application version with CMS writes still restricted. Apply explicit website ownership mappings, then apply the branch mappings. Branch migration validates all dependent tenant ownership first, fills only missing dependent `tenantId` values from the approved branch mapping, and assigns `Branch.tenantId` last. Conflicting tenant ownership stops the full mapping run before writes.
6. After every website record has an approved owner and tenant key conflicts are resolved, run the targeted website index migration. It drops the global unique `key_1` index and creates the model-compatible unique `{ tenantId: 1, key: 1 }` partial index. Keep CMS writes restricted until index verification passes.
7. Verify record IDs and counts, each branch and dependent tenant reference, independent duplicate `main` keys across tenants, and all expected indexes. Re-enable CMS writes and public tenant content only after this verification.
8. Monitor public discovery and registration eligibility, migration errors, branch ownership, and tenant CMS error rates. Run unrelated migrations only under their own release approval.

## Isolated rehearsal commands (PowerShell)

These commands target only a disposable local rehearsal database. Run them from the repository root; the tools default to dry-run. Do not point these commands at a production URI.

```powershell
Set-Location .\backend
$env:NODE_ENV = 'development'
$env:APP_ENV = 'development'
$env:MONGODB_URI = 'mongodb://127.0.0.1:27017/gymos_phase1_rehearsal'
$env:MONGO_URI = $env:MONGODB_URI
$env:MONGODB_DB_NAME = 'gymos_phase1_rehearsal'

# Report unowned website records and legacy global index state.
node .\src\scripts\migrationRunner.js --id=20261204_01_tenant_website_content_index

# Report unowned branches and dependent counts.
node .\src\scripts\migrationRunner.js --id=20261204_02_unowned_branch_review

# For each individually approved website document, preview its explicit owner mapping.
node .\src\scripts\migrateWebsiteContentTenancyCli.js --tenant=REPLACE_WITH_TENANT_OBJECT_ID --content=REPLACE_WITH_CONTENT_OBJECT_ID

# Preview a reviewed branch mapping file; the JSON records require confirmedBy.
node .\src\scripts\migrateLegacyBranchOwnership.js --mapping=.\phase1-approved-branches.json

# Apply only inside this disposable rehearsal database, then repeat the dry-runs.
node .\src\scripts\migrateWebsiteContentTenancyCli.js --tenant=REPLACE_WITH_TENANT_OBJECT_ID --content=REPLACE_WITH_CONTENT_OBJECT_ID --apply --confirm-ownership-mapping
node .\src\scripts\migrateLegacyBranchOwnership.js --mapping=.\phase1-approved-branches.json --apply --confirm-ownership-mapping
node .\src\scripts\migrationRunner.js --id=20261204_01_tenant_website_content_index --apply

# Remove the temporary target from this PowerShell session.
Remove-Item Env:NODE_ENV, Env:APP_ENV, Env:MONGODB_URI, Env:MONGO_URI, Env:MONGODB_DB_NAME
```

## Production command templates (not executed)

Production execution requires the backed-up, explicitly selected database, reviewed mappings, maintenance restrictions, and every confirmation flag. These are examples of the guarded commands only; they were not run:

```powershell
$env:NODE_ENV = 'production'
$env:APP_ENV = 'production'
$env:MONGODB_URI = 'REPLACE_WITH_APPROVED_PRODUCTION_URI'
$env:MONGO_URI = $env:MONGODB_URI
$env:MONGODB_DB_NAME = 'REPLACE_WITH_APPROVED_DATABASE_NAME'

node .\src\scripts\migrateWebsiteContentTenancyCli.js --tenant=APPROVED_TENANT_OBJECT_ID --content=APPROVED_CONTENT_OBJECT_ID --apply --confirm-ownership-mapping --confirm-production
node .\src\scripts\migrateLegacyBranchOwnership.js --mapping=.\production-approved-branches.json --apply --confirm-ownership-mapping --confirm-production
node .\src\scripts\migrationRunner.js --id=20261204_01_tenant_website_content_index --apply --confirm-production
```

The website and branch commands refuse mutation without explicit database identity and confirmation flags. The migration runner refuses remote or production writes without `--apply --confirm-production`. The runner reports a blocked website index migration as `BLOCKED` and does not mark it complete.

## Recovery

- Stop the deployment on any ownership conflict, index conflict, count mismatch, or unexpected target identity. Do not delete or recreate branch/content documents.
- Branch migration preflights all mappings before writing. If interrupted after dependent ownership updates, rerun the same reviewed mapping; already-correct tenant IDs are accepted and missing dependent IDs are completed before an unowned branch is assigned.
- If the global website index was dropped but the tenant index was not created, keep CMS writes disabled and rerun the targeted index migration. The operation is idempotent.
- If the tenant index exists but post-migration verification fails, keep CMS writes disabled and restore the verified backup or apply a reviewed forward repair. Do not recreate the global unique index if tenant records share a key.
- Reconcile IDs, counts, and indexes before reopening public discovery or CMS writes. Preserve all existing Man & Machine records.
