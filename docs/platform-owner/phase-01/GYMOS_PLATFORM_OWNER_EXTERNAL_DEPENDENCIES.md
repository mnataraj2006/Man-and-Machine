# GymOS — Platform Owner External Dependencies

| Provider / Service | Current Integration | Feasibility for Portal Control | Required Credentials / Scopes | Cost / Tier Notes | Security Considerations | Recommendation |
|---|---|---|---|---|---|---|
| **MongoDB Atlas** | Mongoose connection + `readyState` health check | Read-only monitoring (storage, connections, ops/sec) via Atlas Admin API | Project Public/Private API key (`Project Read Only`) | Included on Atlas; M10+ recommended for built-in PITR | Never store Atlas DB admin keys in app env; use read-only monitoring key only | Read-only health card + deep link to Atlas console |
| **Render** | `RENDER_GIT_COMMIT` read in `envValidator.js` | Read-only deploy status, commit SHA, service health, optional gated restart | Render API Key (read-only preferred) | Available on Render paid/free plans | Avoid auto-exposing unrestricted restart/env-var edit APIs | Read-only status + deploy history; link to Render |
| **Vercel** | `VERCEL_GIT_COMMIT_SHA` fallback in `envValidator.js` | Read-only deployment status, preview URLs, latest commit | Vercel Token (read-only scope) | Included on Vercel Hobby/Pro | Never expose env var mutation | Read-only deployment badge + link to Vercel |
| **Redis (Cache / Queue)** | `redis.js`, `queueRedis.js`, BullMQ health metrics | Full queue stats, failed retry, pause/resume (in-app) | Existing `REDIS_URL` / `QUEUE_REDIS_URL` | Managed Redis / Upstash / Render Redis | Never expose arbitrary `FLUSHALL` or raw Redis CLI | Manage via BullMQ queue controls only |
| **GitHub / GitHub Actions** | `.github/workflows/ci-cd.yml`, `playwright-qa.yml` | Read-only workflow run status & release tags | Fine-grained PAT (`actions:read`, `contents:read`) | Free for public/private within quota | Never store write/deploy tokens in runtime backend | Read-only CI status badge + link to Actions |
| **Razorpay** | `saasPaymentGatewayService.js`, HMAC webhook | Live payment verification, webhook replay, refund reconcile | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Per-transaction gateway fees | Strictly separate sandbox vs live; never expose secrets in frontend | Keep keys externally managed; operate via billing UI |
| **S3-Compatible Object Storage** | `s3BackupAdapter.js` (AWS SigV4) | Encrypted off-host backup upload, checksum verify, isolated download | `S3_BACKUP_BUCKET`, `S3_BACKUP_REGION`, `S3_BACKUP_ACCESS_KEY_ID`, `S3_BACKUP_SECRET_ACCESS_KEY` | Low (R2 / S3 Standard-IA / B2) | Use write/read scoped bucket policy + versioning + encryption at rest | Mandatory for production backups (`BACKUP_REQUIRE_DURABLE=true`) |
| **Email (SMTP / Provider)** | `emailProviderService.js`, `emailService.js` | Health check + retry failed emails | Provider API key / SMTP creds | Tiered by volume | Mask credentials; never log SMTP passwords | Runtime template management + failed delivery retry |
| **SMS / WhatsApp** | `smsProviderService.js`, `whatsappService.js` | Health check + template management + delivery logs | Meta Graph token / SMS provider key | Per-message fees | Verify HMAC webhook signatures; mask tokens | Keep provider keys external; manage templates in portal |
| **GymOS Connect (Windows Bridge)** | `bridgeRoutes.js`, `bridgeService.js` | Fleet monitoring, command queue/retry, credential revoke | Tenant-scoped bridge pairing codes & tokens | None (self-hosted Windows host) | Never expose raw bridge tokens after initial pairing | Manage via Device Fleet; publish installers via GitHub Releases |

---

## Manual Developer Dependency Reduction Matrix

| Manual Activity Today | Target State |
|---|---|
| Checking Render/Vercel deploy commit | Read-only status card in System Health |
| Running `financialReconciliation.js` via CLI | Read-only endpoint + UI panel in Operations |
| Running BullMQ retry scripts via Redis CLI | Already in Operations panel (enhance with pause/resume) |
| Checking failed outbox events in Atlas | Already in Operations panel |
| Checking failed migrations in Atlas | Already in Operations panel |
| Checking backup records in Atlas | Already in Backups & Recovery (add S3 config in prod) |
| Changing DB flags for emergency maintenance | Consolidate into Emergency Operations panel |
| Wiping database / schema migrations / secret rotation | **Retain as developer-only CLI operations** |
