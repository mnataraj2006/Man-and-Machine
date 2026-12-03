# Man & Machine — Phase 9 Backup & Disaster Recovery

- **Encrypted Backup & Isolated Restore**: Verified via `test-phase-8-production-readiness-e2e.js` (`PASS [5]: Encrypted backup + SHA-256 verification + isolated DB restore verified`).
- **ADMS Bridge SQLite Recovery**: Preserve `data/` WAL files and `schema_migrations`; use `installer/export-migration.ps1` and `installer/import-migration.ps1`.
- **Proposed Objectives**: RPO <= 24h (scheduled encrypted backup) / RPO <= 5m with Atlas continuous backup; RTO <= 30m for ECS Fargate API replacement.
