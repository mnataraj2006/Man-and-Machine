# GymOS — Platform Owner Overview Redesign Report

**Branch:** `fix/platform-owner-overview-redesign`  
**Pull Request:** https://github.com/mnataraj2006/Man-and-Machine/pull/22  
**Base Commit:** `5d2d5ee` (post PR #21 Phase 4 merge)

## 1. Root Cause of Dashboard Data Inconsistency
- **`Tenant.js` schema has no `isDeleted` field.** It models archival via `status: { enum: ['ACTIVE', 'SUSPENDED', 'INACTIVE', 'ARCHIVED'] }` (alongside `isTestTenant`, `archivedAt`, `archivedBy`, and `preArchiveStatus`).
- The previous `isDeleted: { $ne: true }` filter in `getPlatformDashboard()` was a no-op, allowing `ARCHIVED` gyms to leak into snapshot, period, trend, onboarding, and recent-tenant queries.
- Replaced all `isDeleted: { $ne: true }` filters across `backend/src/services/platformService.js` (`matchingTenants`, `newTenantsInPeriod`, `newTenantsPrevPeriod`, `tenantRegTrendAgg`, `pendingOnboardingCount`, and recent tenants) with **`status: { $ne: 'ARCHIVED' }`**.
- Verified in `backend/src/testing/platformOverviewDashboard.test.js` that `LIVE` excludes both `SANDBOX` and `ARCHIVED` gyms (and sandbox MRR), `SANDBOX` includes only test gyms, and `ALL` excludes `ARCHIVED` gyms while preserving historical financial records.

## 2. Complete Visual Redesign (`PlatformDashboardView.jsx`)
- **Vertical height reduced by 44.3%:** `2594px` → `1446px` at `1440×900` desktop viewport.
- **Compact Sticky Header:** Single-row desktop header (`20px` title, inline env pill, window timestamp, compact `h-8` controls) with opaque `bg-[var(--bg-primary)]` background so scrolled content never bleeds through. Compact 1-line warning banner shown only in non-LIVE views.
- **Above-the-Fold Platform Health Strip:** Combines overall health pill, `Critical` count, `Warnings` count, concise human-readable degraded reasons, and `System health →` link.
- **Unified SaaS KPI Strip + Inline Operational Bar:** Consolidates 6 primary KPIs (`Registered`, `Active`, `Paying`, `Trial`, `MRR`, `ARR`) with a single tight inline footer (`Renewals (7d)`, `Expired`, `Failed pay`, `Open invoices`, `Cancelled`, `Churn`) — eliminates duplicated `Outstanding invoices` and `Gym collections` cards.
- **Side-by-Side Primary Row (`lg:grid-cols-12`):**
  - Left (`lg:col-span-8`): **Revenue & growth analytics** with `SaaS & Signups`, `Plans`, and `Ecosystem` tabs, compact interactive bars with hover/focus readout, rounded Y-axis ticks, deduplicated integer ticks (`[1, 0]` instead of `[1, 1, 0]`), and an integrated 6-column revenue summary footer (`SaaS period`, `SaaS all-time`, `Refunds`, `Member period`, `Member month`, `Member total` + `Ledger →`).
  - Right (`lg:col-span-4`): **Requires attention** inbox with severity filter tabs (`All`, `Crit`, `Warn`) and bounded scrollable alert list linking directly to the relevant section.
- **Consolidated Operational Health & Fleet Telemetry:** Unified 3-column card combining:
  - Core infrastructure rows (`MongoDB`, `Redis`, `Background Workers`, `Backup Storage`).
  - Biometric Fleet & GymOS Connect `(Platform-wide)` (`Devices online`, `Bridges online`, `Outdated bridges`, `Failed cmds`).
  - Migrations `(Platform-wide)` (`Sessions tracked`, `Pending enrolls`).
  - Fleet & migration fetches are non-blocking, error-isolated (`Promise.allSettled()`), never fabricate `0` on failure, and reset immediately on `environment` switches.
- **Compact Gym Ecosystem, Directory & Bottom Row:** Tightened 6-column ecosystem strip, compact sortable/searchable gym directory table (with responsive mobile cards and pagination), and balanced `Recent activity` (`lg:col-span-8`) + 4×2 `Quick actions` grid (`lg:col-span-4`, added `Audit logs`).
- **Light/Dark Theme & Branding:** Preserves GymOS red (`#D62E1F`), dark navy/zinc, white, and theme CSS variables with restrained borders and zero decorative gradients.

## 3. Verification
- **Backend test:** `node backend/src/testing/platformOverviewDashboard.test.js` — **PASS** (natural exit code `0`).
- **Frontend build:** `Set-Location frontend; npm run build` — **PASS** (`✓ built in 23.29s`, exit code `0`).
- **Playwright visual & interactive verification (`1440×900` desktop + `390×844` mobile):**
  - Before desktop `scrollHeight`: `2594px`
  - After desktop `scrollHeight`: `1446px` (**-44.3%**)
  - Verified environment switch `LIVE` → `SANDBOX` updates heading & values (`Sandbox MRR` + `₹2,999`).
  - Captured before/after desktop and mobile screenshots (`before-desktop.png`, `before-mobile.png`, `after-desktop.png`, `after-desktop-dark.png`, `after-mobile.png`) in conversation scratch artifacts.

## 4. Infrastructure & Scope Notes
- Redis cache / BullMQ in-process mode / unverified backup warnings reflect actual deployed runtime configuration (`NOT_CONFIGURED` / `IN_PROCESS` / no durable S3 credentials configured yet). No production environment variables were modified.
- **PR #22:** Not automatically merged into `main`; Phase 5 has not been started.
