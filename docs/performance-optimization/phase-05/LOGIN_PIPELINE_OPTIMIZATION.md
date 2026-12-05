# Login Pipeline Optimization

Offloaded `User.matchPassword` to worker pool, trimmed `Tenant` projection on login, and added timing-safe `verifyDummyPassword` for unknown emails.
