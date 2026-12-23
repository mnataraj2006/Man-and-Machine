# GymOS — Platform Owner Overview Redesign Report

**Branch:** `fix/platform-owner-overview-redesign`  
**Base Commit:** `5d2d5ee` (post PR #21 Phase 4 merge)

## 1. Root Cause of Dashboard Data Inconsistency
- **`Tenant.js` schema has no `isDeleted` field.** It models archival via `status: { enum: ['ACTIVE', 'SUSPENDED', 'INACTIVE', 'ARCHIVED'] }` (alongside `isTestTenant`, `archivedAt`, `archivedBy`, and `preArchiveStatus`).
- The previous `isDeleted: { $ne: true }` filter in `getPlatformDashboard()` was a no-op, allowing `ARCHIVED` gyms to leak into snapshot, period, trend, onboarding, and recent-tenant queries.
- Replaced all `isDeleted: { $ne: true }` filters across `backend/src/services/platformService.js` (`matchingTenants`, `newTenantsInPeriod`, `newTenantsPrevPeriod`, `tenantRegTrendAgg`, `pendingOnboardingCount`, and recent tenants) with **`status: { $ne: 'ARCHIVED' }`**.

## 2. UI/UX & Performance Improvements (`PlatformDashboardView.jsx`)
- **Opaque Sticky Header:** Added `sticky top-0 z-20 bg-[var(--bg-primary)] pt-1` so scrolling content never bleeds through header controls.
- **Compact Persistent Environment Indicator:** Replaced the oversized sandbox banner with a compact inline 1-line bar distinguishing Production, Sandbox, and All gyms.
- **Phase 4 Biometric Fleet & Migration Strip (Non-Blocking & Error-Isolated):**
  - Fetches `platformPhase4Service.getFleetOverview()` and `platformPhase4Service.listMigrations({ limit: 5 })` via `Promise.allSettled()` inside a non-blocking `useEffect` keyed on `lastRefreshedAt` and `environment`.
  - Clears stale telemetry immediately (`status: 'loading', data: null`) when switching environments.
  - Explicitly labels both `Biometric Fleet & Connect` and `Migration Oversight` headings as `(Platform-wide)`.
  - Never blocks critical SaaS KPIs, never displays fabricated `0` values on request failure (`Fleet summary unavailable` / `Migration summary unavailable`), and provides direct navigation to `Device Fleet` and `Operations`.

## 3. Infrastructure Configuration Notes
- Redis cache / BullMQ in-process mode / unverified backup warnings reflect actual deployed runtime configuration (`NOT_CONFIGURED` / `IN_PROCESS` / no durable S3 credentials configured yet). No production environment variables were modified.

## 4. Verification
- `node backend/src/testing/platformOverviewDashboard.test.js`: **PASS** (natural exit code `0`) using isolated `createTestEnvironment()` / `env.cleanup()`.
  - Verified `LIVE` returns `totalGyms: 1`, `activeGyms: 1`, `newRegistrations: 1`, `payingGyms: 1`, `mrr: 2000`, `arr: 24000` (excludes `SANDBOX` and `ARCHIVED`).
  - Verified `SANDBOX` returns `totalGyms: 1`, `activeGyms: 1`, `newRegistrations: 1`.
  - Verified `ALL` returns `totalGyms: 2`, `newRegistrations: 2` (excludes `ARCHIVED`).
- `node backend/src/testing/platformPhase4.test.js`: passed naturally with exit code `0`.
- `npm run build` in `frontend/`: **PASS** (`✓ built in 23.84s`, exit code `0`).
- **PR #22:** Not automatically merged into `main`; Phase 5 has not been started.
