# MAN & MACHINE — PLATFORM OWNER OPERATIONS GUIDE

This guide covers daily software administration in the Platform Owner Control Center (`/platform/login` -> `/platform/dashboard`).

---

## 1. Platform Roles & Separation of Duties

Platform personnel accounts are completely separate from gym tenant accounts (`platformPermissions.js`):

| Platform Role | Scope |
|---|---|
| `PLATFORM_OWNER` | Full control (16/16 permissions): users, plans, billing refunds, tenants, device fleet, support, system health, settings |
| `PLATFORM_ADMIN` | Tenant, subscription, plan, device fleet, support, announcements, audit logs, system health |
| `PLATFORM_SUPPORT` | Tenant support tickets, troubleshooting, controlled support access, device fleet view |
| `PLATFORM_FINANCE` | SaaS billing, refunds, revenue export, plan/subscription pricing management |
| `PLATFORM_TECHNICAL_SUPPORT` | System health, device fleet troubleshooting, support escalations |

---

## 2. Signing In & Security (MFA)

1. Open `/platform/login` (separate from gym `/login`).
2. After initial login, enroll TOTP MFA via `POST /api/auth/mfa/enroll` and verify with your authenticator app via `POST /api/auth/mfa/verify`.
3. Store the generated single-use recovery codes offline. Once enabled, `/api/auth/login` enforces `MFA_REQUIRED` (`mfaCode` or `recoveryCode`).

---

## 3. Daily Administration Workflows

1. **Tenant Onboarding & Subscription Management**:
   - Manage Starter/Pro/Enterprise plans, pricing, feature flags, and usage limits (branches, members, staff, devices) via Platform Billing & Control Center (`/admin/platform-billing` and `/platform/dashboard`).
   - Monitor SaaS grace periods, manual renewals, cancellations, and suspensions. Suspending a gym blocks non-billing gym operations while preserving all gym finance records, members, and biometric templates cleanly until reactivation.
2. **SaaS Revenue vs. Gym Revenue**:
   - Platform billing dashboards count ONLY `SaasPayment` / `SaasInvoice` revenue collected from gyms — gym-member fee collections are strictly excluded.
3. **Global Biometric Fleet & Support Tickets**:
   - View registered eSSL devices, heartbeats, firmware/command states across tenants (bridge secret keys are masked and never returned in listings).
   - Respond to gym support tickets, keep internal platform notes private from tenants, and log controlled time-bounded support sessions (`SUPPORT_ACCESS`).
4. **System Health & Outbox Monitoring**:
   - Check `/platform/dashboard` System Health telemetry: verify database connectivity, `schedulers.outboxWorker === 'ACTIVE'`, `outbox.pendingCount`, `outbox.deadLetterCount`, and backup readiness.
