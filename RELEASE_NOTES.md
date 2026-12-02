# Man & Machine SaaS — Release Candidate Notes (`v1.0.0-rc1`)

- **Release Version**: `1.0.0-rc1`
- **Base Git Commit**: `e12c807` (plus Phases 4–9 commits)
- **Migration Version**: `20261202_01` – `20261202_03` (`backend/src/scripts/migrationRunner.js`)
- **Highlights**:
  - Multi-tenant SaaS architecture with strict tenant isolation across gym operations, finance, notifications, and biometrics.
  - Self-service gym registration, 7-step onboarding, and 8-tab white-label tenant configuration.
  - Multi-tenant ADMS biometric device management, 8-step device wizard, capability-based adapters, and Windows Bridge v2.0.0.
  - SaaS subscription & billing engine (trials, Razorpay/Sandbox, GST invoices, webhooks, grace period, suspension/recovery).
  - Central Platform Control Center (`/platform/login`, `/platform/dashboard`) with RBAC, support tickets, audit logs, and fleet health.
  - Production hardening: startup env validation, security headers, `/api/health/ready`, AES-256-GCM backup & isolated restore verification, CI/CD, and operations runbook.
- **Rollback Plan**: Revert Vercel/Render deployment to previous build; never auto-rollback irreversible database migrations (restore from pre-migration Atlas snapshot if required).
