# GymOS — Feature Governance Guide (PO-30)

- `GET /api/platform/phase2/features/history` lists immutable `FeatureConfigVersion` entries (`GLOBAL_FEATURE`, `PLAN_MATRIX`, `TENANT_OVERRIDE`, `ROLLBACK`).
- `POST /api/platform/phase2/features/history/:versionNumber/rollback` requires `MANAGE_PLANS` + step-up `FEATURE_CONFIG_ROLLBACK` + operator reason.
- Rollback restores previous state and appends a **new** `ROLLBACK` version number (never erases audit history).
