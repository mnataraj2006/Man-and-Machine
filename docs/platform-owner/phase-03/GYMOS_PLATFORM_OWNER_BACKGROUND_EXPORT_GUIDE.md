# GymOS — Background Export Guide (Phase 3C)

`enqueueTenantExportBackground(exportId)` submits `TENANT_EXPORT` jobs into `QUEUE_NAMES.MAINTENANCE` when BullMQ Redis is active, transitioning job status from `PENDING` to `QUEUED`.

Safeguards preserved from Phase 2 (`backend/src/services/tenantExportPipeline.js`):
- Explicit field allowlists across 9 datasets.
- Bounded batching (`500` rows), dataset cap (`50,000`), total record cap (`150,000`), archive size cap (`50 MB`).
- AES-256-GCM encryption + SHA-256 verification + `TENANT_EXPORT_DOWNLOADED` audit logging.
- Production S3 credentials remain deferred externally (`STORAGE_REQUIRED` returned when unconfigured).
