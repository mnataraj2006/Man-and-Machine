# Man & Machine SaaS — Production Infrastructure & Operations Guide

## 1. Production Architecture & Hosting Comparison

| Layer | Current / Recommended | Why It Fits | Notes |
| --- | --- | --- | --- |
| **Frontend** | **Vercel** (`frontend/vercel.json`) | Global CDN, automatic HTTPS, zero-config React+Vite SPA rewrites | Enforce `VITE_API_URL=https://api.manandmachine.in/api` |
| **Backend + Schedulers** | **Render Web Service** (Starter/Standard, `render.yaml`) | Persistent Node.js process, WebSockets (`socket.io`), ADMS push receiver, `SchedulerLock` coordination | Avoid Free/sleeper tiers in production (cold starts break ADMS heartbeats) |
| **Database** | **MongoDB Atlas** (M10+ for commercial prod, M0/M2 for staging) | Automated continuous cloud backups, TLS, replica set, connection pooling (`maxPoolSize: 20`) | Whitelist Render outbound IPs or use VPC peering; never use Atlas M0 for commercial SLA |
| **Local Gym Bridge** | **ManAndMachine-ADMS-Bridge** (Windows Service + SQLite) | Buffers punches during internet/backend outages, exponential retry with jitter | Connects outbound over HTTPS to `api.manandmachine.in/iclock/*` |
| **Payments** | **Razorpay** (`SAAS_BILLING_MODE=sandbox` -> `live`) | Indian UPI/Cards/Netbanking + signed webhooks | Keep `sandbox` until webhook signature & reconciliation pass in staging |

### Realistic Monthly Cost Estimates (USD, approximate; verify current provider pricing before purchase)
- **Initial Low-Cost Launch**: Vercel Hobby/Pro (\$0–\$20) + Render Starter (\$7) + MongoDB Atlas M0/Flex (\$0–\$15) + Domain (\$12/yr) ≈ **\$10–\$45/mo** (no automated Atlas PITR on M0; supplement with encrypted backup script).
- **Recommended Commercial Production**: Vercel Pro (\$20) + Render Standard (\$25, 2GB RAM, no sleep) + MongoDB Atlas M10 (\$57, automated backups + replica set) + Monitoring/Email (\$0–\$15) ≈ **\$105–\$120/mo**.
- **Growing SaaS (50+ Gyms)**: Vercel Pro (\$20) + Render Pro / 2 instances (\$85+) + MongoDB Atlas M20/M30 (\$140–\$280) + S3 Backup Storage (\$5–\$15) ≈ **\$250–\$400/mo**.

---

## 2. Domain, DNS & HTTPS Structure
- `app.manandmachine.in` → CNAME to Vercel (`cname.vercel-dns.com`), SSL auto-provisioned.
- `api.manandmachine.in` → CNAME to Render custom domain, SSL auto-provisioned, `Strict-Transport-Security` enabled.
- `CLIENT_URL` / `FRONTEND_URL` on Render must list exact origins (`https://app.manandmachine.in`).
- Tenant resolution uses URL slug (`/login/:slug`) or authenticated JWT `tenantId` — never arbitrary `Host` headers.

---

## 3. Environment Separation & Validation
Environments: `development`, `test`, `staging`, `production` (`APP_ENV` + `NODE_ENV`).
Startup validation in `backend/src/config/envValidator.js` blocks startup if `JWT_SECRET` (< 32 chars or default), `MONGODB_URI` (missing or localhost in production), or live Razorpay keys (when `SAAS_BILLING_MODE=live`) are missing.

---

## 4. Database Migrations & Index Safety
Never run blind `syncIndexes()` in production. Use the controlled migration runner:
```bash
cd backend
# 1. Dry-run first (always take a backup before live run)
node src/scripts/migrationRunner.js --dry-run

# 2. Execute approved migrations
node src/scripts/migrationRunner.js
```
Execution history is recorded in `MigrationRecord` (`migrationrecords` collection).

---

## 5. Backup & Disaster Recovery Runbook
- **RPO**: <= 24 hours (daily encrypted archive) or <= 5 minutes with Atlas M10+ Continuous Cloud Backup.
- **RTO**: <= 60 minutes (redeploy Render + restore Atlas snapshot / encrypted archive).
- **Automated Encrypted Backup**:
  - `backupService.createEncryptedBackup()` exports all collections, compresses with gzip, encrypts with AES-256-GCM (`BACKUP_ENCRYPTION_KEY`), and stores SHA-256 checksum in `BackupRecord`.
  - `backupService.verifyAndTestRestore({ backupId, targetConnection })` verifies checksum, decrypts, and restores into an **isolated test/staging database** (never overwriting production).
- **Outage Playbooks**:
  - *Backend down*: Check Render logs & `/api/health/ready`; rollback to previous Render deploy if needed; ADMS Bridges queue punches locally in SQLite and replay automatically on recovery.
  - *Database issue*: Restore latest verified Atlas snapshot or encrypted archive to staging first, verify counts, then switch connection string.
  - *Compromised bridge*: Revoke bridge credential via Platform Control Center (`POST /api/platform/bridges/:id/revoke`) and rotate.

---

## 6. Go-Live Checklist
1. Take full MongoDB Atlas backup before touching production.
2. Run `node src/scripts/migrationRunner.js --dry-run` and inspect output.
3. Run `node src/scripts/migrationRunner.js` to apply tenant-scoped biometric index & default SaaS plans.
4. Provision `PLATFORM_OWNER` account securely in MongoDB Atlas.
5. Verify `/api/health/ready` returns `200` with `database: "CONNECTED"`.
6. Verify existing Kovilpatti/Karur/Sivakasi login, attendance, finance, and X2008 ADMS bridge heartbeat.
7. Keep `SAAS_BILLING_MODE=sandbox` until Razorpay live keys & webhook signature delivery are verified.
