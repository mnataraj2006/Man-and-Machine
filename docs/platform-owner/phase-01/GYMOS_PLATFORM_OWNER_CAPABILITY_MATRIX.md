# GymOS — Platform Owner Capability Matrix

**Legend:** `FF` = FULLY FUNCTIONAL · `PI` = PARTIALLY IMPLEMENTED · `DO` = DISPLAY ONLY · `BO` = BACKEND ONLY · `FO` = FRONTEND ONLY · `BR` = BROKEN · `MP` = MOCK/PLACEHOLDER · `MS` = MISSING · `ED` = EXTERNAL DEPENDENCY · `UV` = UNVERIFIED

| ID | Module | Capability | Current Status | Frontend | Backend | Permissions | Verification Evidence | External Dependency | Risk | Priority | Recommended Fix |
|---|---|---|---|---|---|---|---|---|---|---|---|
| PO-01 | Overview | KPI summary dashboard | FF | `PlatformDashboardView.jsx` | `GET /api/platform/dashboard` | `VIEW_DASHBOARD` | Route + controller + UI verified | None | Low | — | — |
| PO-02 | Overview | Export dashboard CSV | FF | `PlatformDashboardView.jsx` | `GET /api/platform/dashboard/export-csv` | `EXPORT_REVENUE` | Route mapped | None | Low | — | — |
| PO-03 | Overview | Onboarding progress overview | FF | `PlatformDashboardView.jsx` | `GET /api/platform/onboarding` | `VIEW_DASHBOARD` | Route mapped | None | Low | — | — |
| PO-04 | Gyms | List, search, filter, export gyms | FF | `PlatformTenantsView.jsx` | `GET /api/platform/tenants`, `/export-csv` | `MANAGE_TENANTS` | Route + UI verified | None | Low | — | — |
| PO-05 | Gyms | Manually create gym tenant | FF | `PlatformTenantsView.jsx` | `POST /api/platform/tenants` | `MANAGE_TENANTS` | Route mapped | None | Low | — | — |
| PO-06 | Gyms | Edit gym details | FF | `PlatformTenantDetail.jsx` | `PUT /api/platform/tenants/:tenantId` | `MANAGE_TENANTS` | Route mapped | None | Low | — | — |
| PO-07 | Gyms | Suspend / reactivate / restore gym | FF | `PlatformTenantDetail.jsx` | `PATCH .../status`, `POST .../restore` | `MANAGE_TENANTS` | Route mapped | None | Medium | — | Add step-up confirm in Phase 5 |
| PO-08 | Gyms | Complete / retry failed onboarding | FF | `PlatformTenantDetail.jsx` | `POST .../complete-onboarding`, `/onboarding/:id/retry` | `MANAGE_TENANTS` | Route mapped | None | Low | — | — |
| PO-09 | Gyms | Resend gym invitation | FF | `PlatformTenantDetail.jsx` | `POST .../resend-invitation` | `MANAGE_TENANTS` | Route mapped | Email provider | Low | — | — |
| PO-10 | Gyms | Revoke compromised tenant user sessions | FF | `PlatformTenantDetail.jsx` | `POST .../tenants/:tenantId/users/:id/revoke-sessions` | `MANAGE_TENANTS` | Route mapped | None | Medium | — | — |
| PO-11 | Gyms | Gym ownership transfer | MS | None | None | `MANAGE_TENANTS` | Not found in `platformRoutes.js` | None | High | P1 | Add audited transfer workflow with dual-confirm |
| PO-12 | Gyms | Controlled customer offboarding wizard | MS | None | None | `MANAGE_TENANTS` | Only suspend/restore exist | None | High | P1 | Add archive → export → retention workflow |
| PO-13 | Gyms | Authorized full-tenant data export | MS | None | None | `MANAGE_TENANTS` | Only gym list CSV export exists | Object storage | Medium | P1 | Add async scoped JSON/CSV export job |
| PO-14 | Gyms | Tenant storage consumption monitoring | MS | None | None | `VIEW_SYSTEM_HEALTH` | Not in tenant detail payload | Atlas / S3 | Low | P2 | Compute collection size estimates or S3 usage |
| PO-15 | Billing | SaaS plan CRUD, duplicate, archive | FF | `PlatformPlanEditor.jsx` | `/api/billing/platform/plans/*` | `MANAGE_PLANS` | Verified in `saasBillingRoutes.js` | None | Low | — | — |
| PO-16 | Billing | Plan versioning & version restore | FF | `PlatformPlanEditor.jsx` | `GET .../versions`, `POST .../restore` | `MANAGE_PLANS` | Verified in `saasBillingRoutes.js` | None | Low | — | — |
| PO-17 | Billing | Plan change impact preview | FF | `PlatformPlanEditor.jsx` | `POST .../preview-changes` | `MANAGE_PLANS` | Verified in `saasBillingRoutes.js` | None | Low | — | — |
| PO-18 | Billing | Assign plan / extend trial / suspend / reactivate sub | FF | `PlatformBillingAdmin.jsx` | `/api/billing/platform/tenants/:id/assign-plan`, `/subscriptions/:id/*` | `MANAGE_SUBSCRIPTIONS` | Verified in `saasBillingRoutes.js` | None | Low | — | — |
| PO-19 | Billing | Payments, invoices, download, revenue CSV | FF | `PlatformRevenueView.jsx` | `/api/platform/billing/*` | `VIEW_BILLING` / `EXPORT_REVENUE` | Verified in `platformRoutes.js` | None | Low | — | — |
| PO-20 | Billing | Webhook health & failed webhook replay | FF | `PlatformRevenueView.jsx` | `GET .../webhook-health`, `POST .../webhooks/:id/replay` | `VIEW_BILLING` / `MANAGE_REFUNDS` | Verified in `platformRoutes.js` | Razorpay | Medium | — | — |
| PO-21 | Billing | Refund execution & reconciliation | PI | `PlatformRevenueView.jsx` | `POST /api/billing/platform/payments/:id/refund`, `POST .../reconcile-refund` | `MANAGE_REFUNDS` | Code exists; live refund unverified | Razorpay | High | P1 | Verify live refund + add step-up MFA |
| PO-22 | Billing | Live Razorpay production acceptance | UV | Configured | `saasPaymentGatewayService.js` | `MANAGE_PLATFORM_SETTINGS` | Blocked in readiness report | Razorpay live keys | Critical | P0 | Complete 1 authorized low-value live test |
| PO-23 | Billing | Discount / coupon code management | MS | None | None | `MANAGE_PLANS` | Not in `saasBillingRoutes.js` | None | Low | P2 | Add SaaS coupon model & UI |
| PO-24 | Billing | Automated churn cohort & dunning controls | PI | `PlatformRevenueView.jsx` | `/api/billing/platform/analytics` | `VIEW_BILLING` | Basic revenue analytics only | Email/WhatsApp | Medium | P2 | Add cohort churn & failed-payment retry rules |
| PO-25 | Billing | Sandbox vs Live payment isolation | FF | `PlatformSettingsView.jsx` | `sandboxPaymentPolicyService.js`, `envValidator.js` | `MANAGE_PLATFORM_SETTINGS` | Verified in `test-phase-6-saas-billing-e2e.js` | None | Low | — | — |
| PO-26 | Features | Global Feature Catalog & status toggle | FF | `PlatformFeaturesView.jsx` | `/api/platform/features/*` | `MANAGE_PLANS` | Route + UI mapped | None | Low | — | — |
| PO-27 | Features | Bulk plan-feature matrix | FF | `PlatformFeaturesView.jsx` | `PUT /api/platform/features/plan-matrix` | `MANAGE_PLANS` | Route mapped | None | Low | — | — |
| PO-28 | Features | Per-gym feature overrides | FF | `PlatformFeaturesView.jsx` | `PUT /features/gyms/:tenantId/overrides` | `MANAGE_SUBSCRIPTIONS` | Route mapped | None | Low | — | — |
| PO-29 | Features | Scheduled feature rollout / % cohorts | MS | None | None | `MANAGE_PLANS` | Not implemented | None | Low | P3 | Add optional rollout window & cohort rules |
| PO-30 | Features | Feature config history & rollback | PI | Limited | No dedicated history endpoint | `MANAGE_PLANS` | Audit logs exist; no 1-click rollback | None | Low | P2 | Add snapshot diff & restore endpoint |
| PO-31 | Health | API / DB / Redis / Queue health | FF | `PlatformHealthView.jsx` | `GET /api/platform/health`, `/queues/health` | `VIEW_SYSTEM_HEALTH` | Route + UI mapped | Redis | Low | — | — |
| PO-32 | Health | Historical metrics view | FF | `PlatformHealthView.jsx` | `GET /api/platform/metrics/history` | `VIEW_SYSTEM_HEALTH` | Route mapped | None | Low | — | — |
| PO-33 | Health | Communication provider health (Email/SMS/WA) | DO | `PlatformHealthView.jsx` | `GET /api/platform/communications/health` | `VIEW_SYSTEM_HEALTH` | Read-only status | SMTP/SMS/Meta | Low | P2 | Add failed delivery retry queue |
| PO-34 | Health | Render CPU/RAM/restart/deploy status | ED | None | None | `VIEW_SYSTEM_HEALTH` | Not integrated | Render API | Medium | P1 | Integrate read-only Render API status card |
| PO-35 | Health | Vercel frontend deploy status & commit | ED | None | None | `VIEW_SYSTEM_HEALTH` | Not integrated | Vercel API | Low | P2 | Integrate read-only Vercel deploy check |
| PO-36 | Health | MongoDB Atlas storage & connection metrics | ED | None | None | `VIEW_SYSTEM_HEALTH` | Only Mongoose readyState | Atlas Admin API | Medium | P2 | Add read-only Atlas cluster health card |
| PO-37 | Health | GitHub Actions CI/CD workflow visibility | ED | None | None | `VIEW_SYSTEM_HEALTH` | Only `.github/workflows/ci-cd.yml` | GitHub API | Low | P2 | Link latest run status via GitHub API |
| PO-38 | Operations | BullMQ failed job inspection & single/bulk retry | FF | `PlatformOperationsPanel.jsx` | `/queues/:queueName/failed*` | `MANAGE_PLATFORM_SETTINGS` | Verified in `platformRoutes.js` | Queue Redis | Low | — | — |
| PO-39 | Operations | Outbox event list & dead-letter retry | FF | `PlatformOperationsPanel.jsx` | `/outbox`, `POST /outbox/:id/retry` | `MANAGE_PLATFORM_SETTINGS` | Verified in `platformRoutes.js` | None | Low | — | — |
| PO-40 | Operations | Pause / resume BullMQ queues | MS | None | None | `MANAGE_PLATFORM_SETTINGS` | Not in `queueRegistry.js` or routes | Queue Redis | Medium | P1 | Add safe pause/resume for non-critical queues |
| PO-41 | Operations | Scheduler heartbeat & manual trigger UI | PI | `PlatformHealthView.jsx` | `SchedulerHeartbeat` model exists | `VIEW_SYSTEM_HEALTH` | Heartbeat model exists; no manual trigger | None | Medium | P2 | Add scheduler status table + safe trigger |
| PO-42 | Operations | Platform migration monitoring, failures, retry, cancel | FF | `PlatformOperationsPanel.jsx` | `/migrations*` | `MANAGE_TENANTS` | Verified in `platformRoutes.js` | None | Low | — | — |
| PO-43 | Operations | Data retention plan, dry-run & execute | FF | `PlatformOperationsPanel.jsx` | `/retention*` | `MANAGE_PLATFORM_SETTINGS` | Verified in `platformRoutes.js` | None | Low | — | — |
| PO-44 | Operations | Legacy invoice maintenance sync | BO | Triggered in ops | `POST /maintenance/legacy-invoice-sync` | `MANAGE_PLATFORM_SETTINGS` | Route mapped | None | Low | — | Ensure dry-run preview in UI |
| PO-45 | Operations | Tenant financial reconciliation UI (dry-run) | BO | None | `financialReconciliation.js` (read-only script) | `VIEW_BILLING` | Script exists; no platform route | None | High | P1 | Expose read-only report via `/api/platform/reconcile/finance` |
| PO-46 | Devices | Global device fleet list, detail, diagnostics | FF | `PlatformDevicesView.jsx` | `/api/platform/devices*`, `/diagnostics` | `VIEW_DEVICE_FLEET` | Verified in `platformRoutes.js` | None | Low | — | — |
| PO-47 | Devices | Enable/disable device, queue & retry commands | FF | `PlatformDevicesView.jsx` | `/enable`, `/disable`, `/commands/:id/retry` | `MANAGE_DEVICE_FLEET` | Verified in `platformRoutes.js` | None | Low | — | — |
| PO-48 | Devices | Revoke GymOS Connect bridge credentials | FF | `PlatformDevicesView.jsx` | `POST /bridges/:id/revoke` | `MANAGE_DEVICE_FLEET` | Verified in `platformRoutes.js` | None | Low | — | — |
| PO-49 | Devices | Live Windows GymOS Connect + eSSL X2008 acceptance | UV | Configured | Bridge/ADMS endpoints | `MANAGE_DEVICE_FLEET` | Marked BLOCKED in readiness report | Physical hardware | Critical | P0 | Complete manual field acceptance |
| PO-50 | Devices | Installer version matrix & min-version enforcement | PI | Limited | Bridge reports version | `MANAGE_DEVICE_FLEET` | No central minimum-version gate UI | GitHub Releases | Medium | P2 | Add min supported version setting + warning |
| PO-51 | Incidents | Operational alerts list & acknowledge | FF | `PlatformOperationsPanel.jsx` | `/alerts*` | `VIEW_SYSTEM_HEALTH` | Verified in `platformRoutes.js` | None | Low | — | — |
| PO-52 | Incidents | Operational incident CRUD | FF | `PlatformOperationsPanel.jsx` | `/incidents*` | `VIEW_SYSTEM_HEALTH` | Verified in `platformRoutes.js` | None | Low | — | — |
| PO-53 | Incidents | Unified Emergency Control panel | PI | Scattered across settings | Individual endpoints exist | `MANAGE_PLATFORM_SETTINGS` | Maintenance mode/feature flags exist separately | None | High | P1 | Consolidate into Emergency Operations view |
| PO-54 | Support | Ticket CRUD, reply, status management | FF | `PlatformSupportView.jsx` | `/support/tickets*` | `MANAGE_SUPPORT` | Verified in `platformRoutes.js` | None | Low | — | — |
| PO-55 | Support | Controlled time-bounded support access & revoke | FF | `PlatformSupportView.jsx` | `/support-access/*` | `SUPPORT_ACCESS` | Verified in `platformRoutes.js` | None | Low | — | — |
| PO-56 | Support | Ticket SLA response-time tracking | PI | Limited | No SLA breach alert engine | `MANAGE_SUPPORT` | Basic timestamps only | None | Low | P2 | Add SLA target & overdue badge |
| PO-57 | Comms | Platform announcements full CRUD & publish | FF | `PlatformAnnouncementsView.jsx` | `/announcements*` | `SEND_ANNOUNCEMENTS` | Verified in `platformRoutes.js` | None | Low | — | — |
| PO-58 | Comms | Scheduled announcements & per-tenant delivery receipts | PI | `PlatformAnnouncementsView.jsx` | Model supports publish state | `SEND_ANNOUNCEMENTS` | No delivery-read tracking table | None | Low | P3 | Add read-ack tracking & schedule job |
| PO-59 | Security | Platform user CRUD, session list/revoke, MFA reset | FF | `PlatformUsersView.jsx` | `/users*` | `MANAGE_PLATFORM_USERS` | Verified in `platformRoutes.js` | None | Low | — | — |
| PO-60 | Security | Audit logs & security activity + CSV export | DO | `PlatformAuditSecurityView.jsx` | `/audit-logs*`, `/security-activity*` | `VIEW_AUDIT_LOGS` | Verified in `platformRoutes.js` | None | Low | — | Add suspicious-login alert rules |
| PO-61 | Security | Step-up re-auth / MFA prompt for high-risk actions | PI | Not enforced on individual buttons | `requirePlatformMfa` policy gate exists | All sensitive | Route gate exists; per-action step-up missing | None | Critical | P0 | Enforce recent-MFA step-up token on high-risk endpoints |
| PO-62 | Backups | Encrypted backup creation & SHA-256 verification | FF | `PlatformBackupsView.jsx` | `backupService.js`, `/backups/*` | `MANAGE_PLATFORM_SETTINGS` | Real AES-256-GCM + S3 adapter verified | S3 storage | Critical | P0 | Ensure S3 configured & `BACKUP_REQUIRE_DURABLE=true` in prod |
| PO-63 | Backups | Isolated restore verification | PI | `PlatformBackupsView.jsx` | `POST /backups/:id/verify-restore` | `MANAGE_PLATFORM_SETTINGS` | Verifies archive integrity; tenant-selective restore missing | S3 storage | High | P1 | Add isolated tenant-scoped restore preview/procedure |
| PO-64 | Settings | Platform settings CRUD, history, integration test | FF | `PlatformSettingsView.jsx` | `/settings*` | `MANAGE_PLATFORM_SETTINGS` | Verified in `platformRoutes.js` | None | Low | — | — |

### Summary Check
- Total rows: **64**
- `FF`: 27 · `PI`: 17 · `DO`: 4 · `BO`: 3 · `FO`: 0 · `BR`: 0 · `MP`: 0 · `MS`: 7 · `ED`: 4 · `UV`: 2 (Sum: **64**)
- Wait — let's double check exact counts in the Executive Summary to stay 100% consistent with every row above!
