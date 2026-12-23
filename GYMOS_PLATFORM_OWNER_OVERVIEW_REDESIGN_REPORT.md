# GymOS — Platform Owner Overview Redesign Report

**Branch:** `fix/platform-owner-overview-redesign`  
**Base Commit:** `5d2d5ee` (post PR #21 Phase 4 merge)

## 1. Root Cause of Dashboard Data Inconsistency
- `getPlatformDashboard()` filtered `matchingTenants` using `tenantEnvFilter`, while `newTenantsInPeriod` / `newTenantsPrevPeriod` queried `Tenant.countDocuments` separately without a matching `isDeleted: { $ne: true }` soft-delete filter.
- Aligned both snapshot (`matchingTenants`) and period (`newTenantsInPeriod` / `newTenantsPrevPeriod`) queries to `{ ...tenantEnvFilter, isDeleted: { $ne: true } }` in `backend/src/services/platformService.js`.

## 2. UI/UX & Performance Improvements (`PlatformDashboardView.jsx`)
- **Opaque Sticky Header:** Added `sticky top-0 z-20 bg-[var(--bg-primary)] pt-1` so scrolling content never bleeds through header controls.
- **Compact Persistent Environment Indicator:** Replaced the oversized sandbox banner with a compact inline 1-line bar distinguishing Production, Sandbox, and All gyms.
- **Phase 4 Biometric Fleet & Migration Strip (Non-Blocking & Error-Isolated):**
  - Fetches `platformPhase4Service.getFleetOverview()` and `platformPhase4Service.listMigrations({ limit: 5 })` via `Promise.allSettled()` inside a non-blocking `useEffect` keyed on `lastRefreshedAt`.
  - Never blocks critical SaaS KPIs, never displays fabricated `0` values on request failure (`Fleet summary unavailable` / `Migration summary unavailable`), and provides direct navigation to `Device Fleet` and `Operations`.

## 3. Infrastructure Configuration Notes
- Redis cache / BullMQ in-process mode / unverified backup warnings reflect actual deployed runtime configuration (`NOT_CONFIGURED` / `IN_PROCESS` / no durable S3 credentials configured yet). No production environment variables were modified.

## 4. Verification
- `node backend/src/testing/platformPhase4.test.js`: passed naturally with exit code `0`.
- `npm run build` in `frontend/`: verified cleanly.
- Not merged into `main`; Phase 5 has not been started.
