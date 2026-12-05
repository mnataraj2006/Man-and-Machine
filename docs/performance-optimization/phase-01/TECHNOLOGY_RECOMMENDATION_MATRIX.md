# Technology Recommendation Matrix

| Technology | Purpose | Evidence Justification | Target Phase |
|---|---|---|---|
| **Redis (`ioredis`)** | Shared cache, rate limiting, Socket.IO adapter | Eliminates 2 DB ops/req in `rateLimitMiddleware` & replaces local `Map` | Phase 4 |
| **BullMQ** | Distributed background job queues | Extracts 5 schedulers + `OutboxWorker` from web process | Phase 6 |
| **Worker Threads / Argon2** | Non-blocking password hashing | Eliminates 660 ms event-loop lag on `authLogin` | Phase 5 |
| **OpenTelemetry + Prometheus** | Latency, event-loop, and DB observability | Enables production SLA tracking | Phase 8 |
