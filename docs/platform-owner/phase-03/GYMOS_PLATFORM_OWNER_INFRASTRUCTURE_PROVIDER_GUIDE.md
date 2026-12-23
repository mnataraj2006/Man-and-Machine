# GymOS — Infrastructure Provider Guide (Phase 3A)

All provider integrations live in `backend/src/services/infrastructureProvidersService.js` and are strictly **read-only**.

## Environment Variables (Backend Only)

- **Render (PO-34):** `RENDER_API_KEY`, `RENDER_SERVICE_ID`
- **Vercel (PO-35):** `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` (optional)
- **MongoDB Atlas (PO-36):** `MONGODB_ATLAS_PUBLIC_KEY`, `MONGODB_ATLAS_PRIVATE_KEY`, `MONGODB_ATLAS_PROJECT_ID`, `MONGODB_ATLAS_CLUSTER_NAME` (falls back automatically to `APPLICATION_ONLY` Mongoose ping & `db.stats()`)
- **Redis:** Reuses existing `queueRedis.js` health check (no destructive commands such as `FLUSHALL`/`FLUSHDB`).

## Standard Response Envelope

Every provider returns `{ provider, configurationStatus, connectionStatus, resourceAvailability, status, lastSuccessfulCheck, lastAttemptedCheck, supportedCapabilities, sanitizedFailure, dataFreshness, metadata }`. Secrets and authorization headers are never returned or logged.
