# GymOS Connect — Offline Sync & Reliability Results

## Verified Capabilities
- **Persistent SQLite Outbox (`WAL` mode)**: Events received during internet outages are persisted to `outbox_events` and survive process restarts and stuck `PROCESSING` recovery (`ManAndMachine-ADMS-Bridge/tests/bridge.test.js` Tests 10–12 **PASS**).
- **Deduplication**: Identical retry payloads compute the same `event_uid` (`SHA-256`) and are deduplicated via `INSERT OR IGNORE` (Test 9 **PASS**).
- **Exponential Backoff & Jitter**: `retryManager.js` retries transient failures with exponential backoff while marking permanent `400` responses as `FAILED` without infinite loops (Test 13 **PASS**).
- **Disk-Space & Retention Safeguards**: `checkDatabaseHealth()` runs `PRAGMA quick_check` and `fs.statfsSync()` (`<100 MB` warning); `pruneOldDeliveredEvents(14)` prunes only `DELIVERED` rows older than 14 days and never discards `PENDING` events (`gymos-connect/tests/connect.test.js` Test 3 **PASS**).
- **Scope Boundary**: Offline mode collects attendance scans locally; live cloud membership permission changes require active internet connectivity to reach physical terminals.
