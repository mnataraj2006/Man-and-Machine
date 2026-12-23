# GymOS — Platform Owner Phase 1 Master Audit

**Audit Branch:** `audit/platform-owner-operational-control-phase-01`  
**Audit Type:** Strictly Read-Only Source Code & Architecture Audit  
**Date:** 2026-12-23  
**Scope:** All 15 Platform Owner Control Center sections, backend routes/controllers/services, RBAC, billing, BullMQ/outbox/schedulers, biometric device fleet, migrations, backups, security, CI/CD, and external provider dependencies.

---

## 1. Executive Architecture Overview

GymOS already has a substantial, well-structured **Platform Owner Control Center** spanning:

- **Frontend Navigation & Views** (`frontend/src/components/Platform/PlatformLayout.jsx`):
  - **Workspace:** Overview, Gyms, Plans, Features, Revenue
  - **Operations:** System Health, Operations, Device Fleet, Incidents & Alerts, Support, Announcements
  - **Governance:** Platform Users, Audit & Security, Backups & Recovery, Settings
- **Backend Route Surfaces:**
  - `backend/src/routes/platformRoutes.js` — 70+ RBAC-protected platform endpoints covering tenants, features, billing, devices, support, support-access, platform users/sessions/MFA, onboarding, announcements, audit/security, retention, health, BullMQ queues, outbox, migrations, comms health, webhook health, alerts, incidents, legacy invoice sync, backups, and settings.
  - `backend/src/routes/saasBillingRoutes.js` — 20 platform billing endpoints covering analytics, plan CRUD/versioning/restore/duplication/preview, plan assignment, trial extension, suspend/reactivate, refunds, and billing config.
- **Permission Model (`backend/src/utils/platformPermissions.js`):**
  - 5 distinct platform roles (`PLATFORM_OWNER`, `PLATFORM_ADMIN`, `PLATFORM_SUPPORT`, `PLATFORM_FINANCE`, `PLATFORM_TECHNICAL_SUPPORT`).
  - 16 granular permissions (`VIEW_DASHBOARD`, `MANAGE_TENANTS`, `MANAGE_SUBSCRIPTIONS`, `MANAGE_PLANS`, `VIEW_BILLING`, `MANAGE_REFUNDS`, `EXPORT_REVENUE`, `VIEW_DEVICE_FLEET`, `MANAGE_DEVICE_FLEET`, `MANAGE_SUPPORT`, `MANAGE_PLATFORM_USERS`, `SEND_ANNOUNCEMENTS`, `VIEW_AUDIT_LOGS`, `VIEW_SYSTEM_HEALTH`, `MANAGE_PLATFORM_SETTINGS`, `SUPPORT_ACCESS`).
  - Middleware enforces role check, permission check, optional mandatory MFA gate (`secPolicy.requirePlatformMfa`), and `runWithPlatformContext(req.user, next)`.

---

## 2. Module-by-Module Audit (All 15 Sections)

| # | Section | Frontend Component | Primary Backend Routes | Overall Assessment |
|---|---|---|---|---|
| 1 | Overview | `PlatformDashboardView.jsx` | `GET /api/platform/dashboard`, `/dashboard/export-csv`, `/onboarding` | **Management + Monitoring:** Solid KPIs, onboarding queue, CSV export; lacks live infrastructure cost/SLA rollups. |
| 2 | Gyms | `PlatformTenantsView.jsx`, `PlatformTenantDetail.jsx` | `/api/platform/tenants/*`, `/features/gyms/:tenantId/overrides`, `/tenants/:tenantId/users/:id/revoke-sessions` | **Strong Control:** Create, edit, suspend, reactivate, restore, complete onboarding, resend invite, feature overrides, session revoke. Missing: ownership transfer UI, controlled offboarding wizard, authorized full-tenant data export UI. |
| 3 | Plans | `PlatformPlanEditor.jsx`, `PlatformBillingAdmin.jsx` | `/api/billing/platform/plans/*`, `/versions`, `/restore`, `/duplicate`, `/preview-changes` | **Strong Control:** Full CRUD, versioning, restore, duplication, feature validation, change preview. Missing: discount/coupon code management. |
| 4 | Features | `PlatformFeaturesView.jsx` | `/api/platform/features/*`, `/plan-matrix`, `/gyms/:tenantId/overrides` | **Strong Control:** Global catalog, status toggles, bulk plan matrix, per-gym overrides. Missing: scheduled rollouts, gradual %/cohort rollout UI, config rollback history view. |
| 5 | Revenue | `PlatformRevenueView.jsx` | `/api/platform/billing/*`, `/webhook-health`, `/reconcile-refund`, `/webhooks/:id/replay`, `/api/billing/platform/analytics` | **Partial-to-Strong:** Invoices, payments, revenue report, CSV export, webhook health, replay, refund reconcile. Sandbox vs Live separated. Missing: automated churn cohort analytics, failed-payment dunning controls, live Razorpay acceptance verification. |
| 6 | System Health | `PlatformHealthView.jsx` | `/api/platform/health`, `/metrics/history`, `/queues/health`, `/communications/health` | **Monitoring-heavy:** Good app/DB/Redis/queue/comms health. Missing: Render/Vercel CPU/memory/deploy metrics, Atlas storage/connection charts, GitHub Actions CI status. |
| 7 | Operations | `PlatformOperationsPanel.jsx` | `/queues/:queueName/failed*`, `/outbox*`, `/migrations*`, `/retention/*`, `/maintenance/legacy-invoice-sync` | **Strong Recovery:** Queue failed job inspection & single/bulk retry, outbox dead-letter retry, migration list/failures/retry/cancel, retention dry-run & execute. Missing: queue pause/resume, scheduler trigger/inspect UI, safe tenant-scoped reconciliation script runner (e.g., `financialReconciliation.js`). |
| 8 | Device Fleet | `PlatformDevicesView.jsx` | `/api/platform/devices/*`, `/commands/:id/retry`, `/bridges/:id/revoke` | **Strong Monitoring + Control:** Fleet inventory, enable/disable, diagnostics, command queue & retry, bridge revoke. Missing: GymOS Connect installer version compatibility enforcement & remote upgrade notice. |
| 9 | Incidents & Alerts | (Routed via `PlatformOperationsPanel` / `PlatformHealthView`) | `/api/platform/alerts*`, `/incidents*` | **Partial:** Alert acknowledgement and incident CRUD exist; lacks automated pager/external webhook notification rules and post-mortem export. |
| 10 | Support | `PlatformSupportView.jsx` | `/api/platform/support/tickets*`, `/api/platform/support-access/*` | **Strong Support:** Ticket lifecycle + time-bounded controlled support access sessions + revoke + snapshot. Missing: SLA response-time tracking, attachment storage verification. |
| 11 | Announcements | `PlatformAnnouncementsView.jsx` | `/api/platform/announcements/*` | **Full CRUD:** Create, edit, publish, cancel, duplicate, archive, restore, delete. Missing: scheduled broadcast UI & delivery receipt tracking per tenant. |
| 12 | Platform Users | `PlatformUsersView.jsx` | `/api/platform/users*`, `/sessions`, `/revoke-sessions`, `/reset-mfa` | **Strong Governance:** Create/edit staff, list sessions, revoke sessions, reset MFA. Missing: mandatory step-up MFA confirmation UI on high-risk actions, custom role editor. |
| 13 | Audit & Security | `PlatformAuditSecurityView.jsx` | `/api/platform/audit-logs*`, `/security-activity*` | **Display + Export:** Search/filter/CSV export for audit logs and security activity. Missing: automated suspicious-login alert rules & tamper-evident hash chain verification. |
| 14 | Backups & Recovery | `PlatformBackupsView.jsx` | `/api/platform/backups*` | **Strong Code, External Config Dependent:** Real gzip + AES-256-GCM + SHA-256 backup service (`backupService.js`) with optional S3-compatible off-host storage (`s3BackupAdapter.js`) and isolated restore verification. Missing: tenant-specific selective restore UI, live S3 credentials verification in prod, automated DR drill scheduling. |
| 15 | Settings | `PlatformSettingsView.jsx` | `/api/platform/settings*`, `/history`, `/payment-config`, `/sandbox-testers` | **Strong Runtime Config:** Settings CRUD, history, integration test trigger, payment config view, sandbox testers. Missing: global emergency kill-switch dashboard (maintenance mode + registration freeze + payment pause + feature disable in one place). |

---

## 3. Infrastructure, CI/CD & Manual Script Inventory

- **CI/CD (`.github/workflows/ci-cd.yml`):** Automated Node 22 CI running GymOS Connect tests, backend `startupSmoke.test.js`, auto-discovered `src/testing/*.test.js`, legacy E2E suites, and frontend `vite build`. Note: live Render/Vercel deploy logs and commit SHAs are NOT pulled into the Platform Owner Portal.
- **Release Metadata (`backend/src/config/envValidator.js`):** Exposes `version`, `environment`, `gitCommit` (`RENDER_GIT_COMMIT` / `VERCEL_GIT_COMMIT_SHA`), `startedAt`, `nodeVersion`.
- **BullMQ (`backend/src/jobs/queueRegistry.js`):** Supports producer/worker separation, retry policies, `UnrecoverableError` classification, stalled/failed counters, and distributed worker health metrics. Queue pause/resume is not exposed via API.
- **Operational Scripts (`backend/src/scripts/` — 20 scripts):**
  - Safe candidates for restricted Platform Owner UI (with tenant scope, dry-run, preview, confirmation, audit log): `financialReconciliation.js` (already read-only!), `indexAudit.js`, `reconcileUnifiedMemberIds.js`, `migrateClientIds.js`.
  - Developer-only / high-risk scripts (must **never** be exposed as unrestricted UI): `resetGymOSDatabase.js`, `migrateToAtlas.js`, `migrateToMultiTenant.js`, `migrateMfaSecrets.js`, `bootstrapPlatformOwner.js`, `cleanupLegacyWebsiteCmsCollections.js`, `setGlobalAdminScope.js`.

---

## 4. Overall Conclusion

GymOS is **significantly further along** than a typical early-stage SaaS admin panel. Core tenant lifecycle, SaaS plan/feature governance, BullMQ/outbox recovery, biometric fleet diagnostics, support access, and encrypted backups already have real backend + frontend implementations.

The primary remaining gaps preventing full "zero-terminal" operations are:
1. **External Infrastructure Visibility (P1/P2):** No Render, Vercel, MongoDB Atlas, or GitHub Actions API integrations for live CPU/RAM/storage/deploy history.
2. **Backup Durability & DR Verification (P0/P1):** Off-host S3 backup target must be configured in production (`BACKUP_REQUIRE_DURABLE=true`), and tenant-level restore is not exposed.
3. **Security Hardening (P0/P1):** Step-up MFA / re-auth prompts for high-risk actions (refunds, session revokes, MFA reset, backup restore, tenant suspend) and verification of live `requirePlatformMfa` enforcement in production.
4. **Live Provider Acceptance (P0):** Live Razorpay production webhook/charge/refund acceptance and live Windows GymOS Connect / eSSL X2008 acceptance remain unverified from this workspace.
5. **Lifecycle Completeness (P1/P2):** Ownership transfer, controlled offboarding wizard, authorized full-tenant data export, discount/coupon codes, queue pause/resume, and unified Emergency Operations panel.
