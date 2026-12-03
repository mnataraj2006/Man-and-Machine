# Man & Machine — Phase 9 Monitoring & Operations

- **Health & Readiness**: `/api/health`, `/api/health/ready`, `/api/platform/health` (gated by `VIEW_SYSTEM_HEALTH`).
- **Cache Telemetry**: `dashboardCache.getCacheStats()` (`size`, `inFlight`, `hits`, `misses`, `hitRatePct`).
- **Outbox & Scheduler**: `OutboxEvent` (`PENDING`, `PROCESSING`, `COMPLETED`, `DEAD_LETTER`) and `SchedulerLock` fencing tokens.
