# GymOS — Migration Governance Guide (Phase 4D)

`listPlatformMigrations()` provides paginated, tenant-scoped oversight of `MigrationSession` records across the platform without exposing raw customer PII or source credentials.

API endpoint: `GET /api/platform/phase4/migrations` (`VIEW_DASHBOARD`).
