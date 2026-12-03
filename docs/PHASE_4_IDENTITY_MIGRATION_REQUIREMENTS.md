# Man & Machine — Phase 4 Identity Migration Requirements

1. **Legacy `ADMIN` Preservation**: Existing `ADMIN` accounts remain valid without forced role mutation; `GYM_OWNER` and granular roles are additive.
2. **New Indexes (`20261203_07_phase4_identity_rbac_indexes`)**:
   - `CustomRole`: `{ tenantId: 1, name: 1 }` (`unique: true`).
   - `StaffInvitation`: `{ tokenHash: 1 }` (`unique: true`), `{ tenantId: 1, email: 1, status: 1 }`.
3. **Production Execution**: Deferred; run `NODE_ENV=production node backend/src/scripts/migrationRunner.js --apply --confirm-production` after backup and explicit owner approval.
