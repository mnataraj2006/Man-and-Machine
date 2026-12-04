# Session, Rate Limit (SEC-001) & WebSocket Security

- **SEC-001**: Configured explicit `trust proxy` in `server.js`, removed raw `x-forwarded-for` trust in `rateLimitMiddleware.js`, and added shared MongoDB `RateLimitBucket` counters verified across two independent limiter instances (`[200, 200, 200, 429]`).
- **Session & WebSocket**: Verified logout token revocation (`401`), Socket.IO HS256 JWT + `RevokedToken` + `Tenant.status === 'ACTIVE'` checks, rejection of unauthenticated/client sockets, and tenant-scoped connection for `GYM_OWNER`.
