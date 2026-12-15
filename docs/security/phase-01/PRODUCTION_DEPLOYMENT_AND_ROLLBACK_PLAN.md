# PRODUCTION DEPLOYMENT AND ROLLBACK PLAN

## 1. Pre-Deployment Checks
- Confirm `NODE_ENV=production`, `JWT_SECRET` (>= 32 chars, non-default), `MONGODB_URI`, `ADMS_SHARED_SECRET`, and `WHATSAPP_WEBHOOK_VERIFY_TOKEN` (if WhatsApp is enabled) are set in production environment.
- Confirm `TRUST_PROXY` is set appropriately for the reverse proxy (default `1` in production).
- Confirm zero pending database schema or index migrations (Phase 1 introduces **no** breaking schema or index changes).
- Inspect `db.usersessions.getIndexes()` in production: if `expiresAt_1` already exists without `expireAfterSeconds: 0`, schedule a non-blocking `collMod` or index rebuild so 7-day session TTL cleanup is active.

## 2. Backup Requirements
- Take a point-in-time snapshot / `mongodump` backup of the production MongoDB Atlas cluster before deploying.
- Verify backup readability/integrity in staging or via Atlas snapshot status before proceeding.

## 3. Environment Configuration Changes
- No new mandatory environment variables are required.
- Optional: ensure `WHATSAPP_WEBHOOK_VERIFY_TOKEN` is configured if Meta WhatsApp webhook verification is used.

## 4. Deployment Sequence
1. Merge `security/phase-01-core-saas-hardening` into `main` only after explicit approval and PR review.
2. Deploy backend API/worker processes (rolling restart supported; no schema/index incompatibility with previous version).
3. Verify `/api/health` and `/api/health/ready` return `200`.
4. Deploy frontend bundle (`vite build` verified).

## 5. Post-Deployment Smoke Checks
- `GET /api/health` → `200 OK`
- `GET /api/health/ready` → `200 OK` (`database: CONNECTED`)
- Gym Owner / Admin login → `POST /api/auth/login` → `GET /api/auth/me`
- GymOS Connect bridge heartbeat → `POST /api/bridge/heartbeat` & `GET /iclock/cdata` for an authorized device
- Client login & dashboard load

## 6. Monitoring & Measurable Rollback Triggers
Monitor for 30 minutes post-deployment:
- **Auth Failures:** > 5% spike in `401`/`403` on `/api/auth/me` or `/api/admin/*` for legitimate `GYM_OWNER`/`ADMIN` users.
- **Biometric / ADMS Errors:** Any unexpected `403` on `/iclock/cdata` or `/iclock/registry` for properly paired GymOS Connect bridges.
- **5xx API Errors:** > 1% 5xx rate across `/api/*`.
- **Background Jobs:** Any unhandled `TypeError` in SMS scheduler or biometric retry worker logs.

## 7. Rollback Procedure
1. Revert the deployment to the previous production commit/tag on the hosting platform (Render/Vercel/process manager).
2. Because Phase 1 makes **zero database schema, index, or session token format changes**, rolling back the application code is immediately compatible with existing MongoDB documents, Redis keys, and active user JWTs.
3. Verify `/api/health` and ADMS heartbeats recover.
