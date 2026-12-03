# MAN & MACHINE — SUPPORT, MONITORING & DISASTER RECOVERY GUIDE

---

## 1. Health Probes & Monitoring Signals

- **Liveness**: `GET /api/health` -> basic API reachability.
- **Readiness**: `GET /api/health/ready` -> verifies MongoDB connection readiness and release metadata (`version`, `environment`, `gitCommit`, `nodeVersion`).
- **Platform Telemetry**: `GET /api/platform/health` (requires `VIEW_SYSTEM_HEALTH`):
  - `schedulers.outboxWorker`: must read `ACTIVE`.
  - `outbox.pendingCount` & `outbox.deadLetterCount`: alert if `deadLetterCount > 0` or `pendingCount` rises monotonically.

---

## 2. Common Operational Incidents & Playbooks

### A. Outbox Notifications Stuck or `deadLetterCount > 0`
1. Inspect failed `OutboxEvent` records (`lastError`, `eventType`, `tenantId`) from database/admin diagnostics.
2. Common causes: invalid SMTP/SMS/WhatsApp credentials or transient upstream timeout.
3. Fix upstream credentials in tenant/platform communication settings, then re-queue dead-letter events (`status: 'PENDING'`, reset `attempts`) cleanly.

### B. SaaS Payment Webhook Delayed or Duplicate
- Webhooks are authenticated via Razorpay HMAC signature on `rawBody` and deduplicated idempotently.
- If a gym reports payment debited without plan activation, locate the `SaasPayment` order/payment ID in `/platform/dashboard` Billing Logs and verify signature/settlement status in Razorpay Dashboard before manual activation or refund.

### C. Biometric Terminal Offline or Missing Punches
1. Inspect local Windows PC Bridge UI (`http://127.0.0.1:<port>/dashboard`) or run `npm run status` / `npm run queue` inside `ManAndMachine-ADMS-Bridge`.
2. Confirm eSSL X2008 points to the Windows Bridge static LAN IP (DHCP IP shifts are the #1 LAN disconnect cause).
3. Queued offline punches remain safe in SQLite (`eventQueue`) and automatically drain in order once Cloud HTTPS resumes.

### D. Suspicious Financial Discrepancy or Refund Failure
1. Run read-only reconciliation immediately:
   ```bash
   node backend/src/scripts/financialReconciliation.js
   ```
2. Inspect `PlatformAuditLog` (`action: RECORD_INVOICE_PAYMENT`, refunds) and `RefundRecord` collections for pending/failed external refund recovery states.

---

## 3. Backup & Disaster Recovery

- Automated backup verification (`test-phase-8-production-readiness-e2e.js` & Phase 9 Scenario F) confirms encrypted archive generation, SHA-256 checksum verification, and clean isolated database restoration.
- **DR Restore Drill Sequence**:
  1. Download latest encrypted backup + `.sha256` manifest from S3 backup bucket.
  2. Verify SHA-256 integrity prior to decryption.
  3. Restore into a **fresh isolated staging MongoDB Atlas cluster** first (never overwrite live production directly).
  4. Run `node src/scripts/indexAudit.js` and `node src/scripts/financialReconciliation.js` on the restored staging DB before switching DNS/ALB traffic.
