# Complete Issue Register (8 Issues)

| Issue ID | Severity | Page / Area | File & Location | Summary |
| :--- | :---: | :--- | :--- | :--- |
| **SEC-FIN-001** | **P0** | `/admin/finance/summary` | `backend/src/services/financeService.js:799` | Branch.find({ isActive: true }).lean() queries all tenants, exposing branch IDs, names, and cities of other gyms in branchBreakdown. |
| **CALC-001** | **P1** | `/admin/dashboard` | `backend/src/services/dashboardMetricsService.js:308-309,449-450` | Queries status PARTIAL and sums $balanceDue, while Invoice.js schema uses PARTIALLY_PAID and balanceAmount, causing pendingBalance to always return 0. |
| **DATA-003** | **P1** | `/admin/dashboard` | `backend/src/services/dashboardMetricsService.js:167-175,219` | Aggregates User collection (role: CLIENT), returning 0 for Basic-plan or walk-in clients with userId: null. |
| **NAV-001** | **P1** | `/admin/platform-billing` | `frontend/src/App.jsx:163-168,364-365,441` | Renders inside AdminLayout for PLATFORM_OWNER, triggering 3x 403 Forbidden API failures on load. |
| **UI-002** | **P2** | `/register-member` | `frontend/src/pages/RegisterMember.jsx` | Search input relies only on placeholder text (inputsWithoutLabels: 1 across 320/390/768/1440px). |
| **PAGE-001** | **P2** | `/client/workouts, /trainer/*` | `frontend/src/App.jsx:264-321,456-514` | Sidebar hides unentitled items, but direct URL navigation mounts the page component without gate check. |
| **UX-001** | **P3** | `/admin/settings/tenant` | `frontend/src/pages/Admin/TenantConfiguration.jsx` | Fields exist and are enforced in Tenant.js & authService.js, but UI toggles are not yet exposed. |
| **LEGACY-001** | **P3** | `Unrouted Legacy Files` | `frontend/src/pages/AdminDashboard.jsx, ClientDashboard.jsx, TrainerDashboard.jsx, Register.jsx, Account.jsx` | 5 legacy files remain unused or immediately redirected. |
