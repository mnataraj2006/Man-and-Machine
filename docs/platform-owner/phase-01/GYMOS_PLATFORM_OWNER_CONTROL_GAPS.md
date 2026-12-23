# GymOS — Platform Owner Control Gaps

This report isolates every **MISSING**, **PARTIALLY IMPLEMENTED**, **DISPLAY ONLY**, **BACKEND ONLY**, **EXTERNAL DEPENDENCY**, and **UNVERIFIED** capability discovered in Phase 1.

---

## P0 — Critical Operational, Security or Production-Readiness Blockers

| ID | Gap | Impact | Required Remediation |
|---|---|---|---|
| PO-22 | **Live Razorpay production acceptance unverified** | Cannot confirm live subscription charges, webhooks, or refunds end-to-end. | Execute 1 authorized low-value live payment + webhook + refund test in production. |
| PO-49 | **Physical GymOS Connect + eSSL X2008 acceptance unverified** | Hardware sync, PIN preservation, offline replay, and access toggling are not field-verified. | Execute Windows installer + physical X2008 acceptance checklist on pilot branch. |
| PO-61 | **Per-action step-up authentication missing** | If a platform session is hijacked, high-risk actions (refunds, MFA reset, session revoke, backup restore) only rely on session JWT + optional global MFA gate. | Require recent MFA / password re-verification header (`X-Step-Up-Token`, 5-min TTL) on destructive/financial endpoints. |
| PO-62 | **Production off-host S3 backup enforcement** | `backupService.js` is real AES-256-GCM + SHA-256, but falls back to local ephemeral disk unless `BACKUP_REQUIRE_DURABLE=true` and S3 credentials are configured. | Configure durable S3-compatible bucket + lifecycle retention + enable `BACKUP_REQUIRE_DURABLE=true` in production. |

---

## P1 — Essential for Commercial SaaS Operation

| ID | Gap | Current State | Fix |
|---|---|---|---|
| PO-11 | Gym ownership transfer | Missing | Dual-confirmed audited transfer workflow preserving tenant isolation & billing history. |
| PO-12 | Controlled customer offboarding | Only suspend/restore | Guided workflow: suspend → export → grace period → archive → retention schedule. |
| PO-13 | Authorized full-tenant data export | Missing | Async BullMQ job producing encrypted tenant archive (excluding secrets/templates). |
| PO-21 | Refund execution & reconciliation | Partially implemented | Complete live refund verification + add step-up confirmation. |
| PO-34 | Render infrastructure visibility | External dependency | Read-only Render API card (service status, memory/CPU, latest deploy commit). |
| PO-40 | BullMQ queue pause / resume | Missing | Expose safe pause/resume for non-critical queues (emails, reports, notifications). |
| PO-45 | Tenant financial reconciliation UI | Backend script only (`financialReconciliation.js`) | Expose read-only endpoint + UI table showing mismatches, orphaned invoices, over-refunds. |
| PO-53 | Unified Emergency Operations panel | Scattered across Settings/Health/Features | Consolidate maintenance mode, registration freeze, payment pause, feature kill-switch, and broadcast banner into one screen. |
| PO-63 | Tenant-specific restore procedure | Archive integrity verify only | Document + implement isolated staging restore preview with strict audit logging. |

---

## P2 — Operational Efficiency Improvements

- **PO-14**: Tenant storage consumption estimates.
- **PO-23**: SaaS discount / coupon code management.
- **PO-24**: Churn cohorts & failed-payment dunning controls.
- **PO-30**: Feature configuration snapshot diff & 1-click rollback.
- **PO-33**: Failed email/SMS/WhatsApp retry queue.
- **PO-35**: Vercel deployment status & commit SHA badge.
- **PO-36**: MongoDB Atlas cluster storage & connection count card.
- **PO-37**: GitHub Actions latest CI run link & status badge.
- **PO-41**: Scheduler heartbeat table with safe manual trigger for idempotent jobs.
- **PO-44**: Legacy invoice maintenance dry-run preview before execution.
- **PO-50**: GymOS Connect minimum supported version enforcement + upgrade banner.
- **PO-56**: Support ticket SLA breach indicators.

---

## P3 — Optional / Future Enhancements

- **PO-29**: Scheduled & percentage/cohort beta feature rollouts.
- **PO-58**: Scheduled announcements & per-tenant read-acknowledgement tracking.
- Custom Platform Role editor beyond the 5 built-in platform roles.
- Infrastructure cost tracking dashboard across Render/Vercel/Atlas/Redis.

---

## Scripts Safe vs. Unsafe for Portal Exposure

| Script | Classification | Reason |
|---|---|---|
| `financialReconciliation.js` | **Safe (read-only)** | Never mutates records; returns sanitized diagnostic JSON per tenant. |
| `indexAudit.js` | **Safe (read-only)** | Inspects MongoDB indexes without changes. |
| `reconcileUnifiedMemberIds.js` | **Restricted (dry-run first)** | Needs tenant scope, preview, confirmation, and audit log. |
| `migrateClientIds.js` | **Restricted (dry-run first)** | Needs tenant scope, preview, confirmation, and audit log. |
| `resetGymOSDatabase.js` | **Developer-only** | Destructive database wipe — never expose in UI. |
| `migrateToAtlas.js`, `migrateToMultiTenant.js`, `migrateMfaSecrets.js`, `bootstrapPlatformOwner.js`, `setGlobalAdminScope.js` | **Developer-only** | Infrastructure/schema/secret operations — keep CLI-only. |
