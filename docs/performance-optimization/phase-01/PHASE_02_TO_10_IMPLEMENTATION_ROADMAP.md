# Phase 2–10 Implementation Roadmap

1. **Phase 2**: Fix unbounded `getClients` & `getClientMemberships` pagination/projections; resolve `test:renewal` 409 failure.
2. **Phase 3**: Fix `Membership` active-expiry compound index (remove blocking `SORT`); optimize `authMiddleware` with caching/`.lean()`.
3. **Phase 4**: Introduce Redis for rate limiting, shared dashboard cache, and Socket.IO adapter.
4. **Phase 5**: Offload `bcryptjs` password hashing from the Node event loop.
5. **Phase 6**: Extract 5 in-process schedulers and `OutboxWorker` to BullMQ workers.
6. **Phase 7**: Code-split heavy frontend chunks (`PlatformControlCenter`, `BiometricDevices`, `Clients`) and optimize dashboard waterfall.
7. **Phase 8**: Deploy OpenTelemetry + Prometheus observability.
8. **Phase 9**: Execute 50/100/500-gym staging load tests and DB failover chaos drills.
9. **Phase 10**: Production rollout, autoscaling, and SRE runbooks.
