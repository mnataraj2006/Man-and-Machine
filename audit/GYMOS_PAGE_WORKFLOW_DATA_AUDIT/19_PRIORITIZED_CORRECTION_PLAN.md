# Prioritized Correction Roadmap

- **Batch 1 — Security & Financial Data Accuracy (P0/P1)**:
  1. Fix `SEC-FIN-001` in `backend/src/services/financeService.js:799` (`Branch.find({ tenantId, isActive: true })`).
  2. Fix `CALC-001` and `DATA-003` in `backend/src/services/dashboardMetricsService.js` (`PARTIALLY_PAID` + `balanceAmount`, and `ClientProfile` counting).
- **Batch 2 — Navigation & Route Gating (P1/P2)**:
  3. Fix `NAV-001` in `frontend/src/App.jsx` (redirect `/admin/platform-billing` to `/platform/plans`).
  4. Fix `PAGE-001` (feature-gate `/client/*` and `/trainer/*` in `App.jsx` + `clientRoutes.js`).
- **Batch 3 — UX, Accessibility & Cleanup (P2/P3)**:
  5. Fix `UI-002` in `frontend/src/pages/RegisterMember.jsx` (add accessible `<label>` / `aria-label`).
  6. Expose `memberRegistrationSettings` toggles in `TenantConfiguration.jsx` (`UX-001`) and clean up `LEGACY-001`.
- **Batch 4 — Final Functional Regression Verification**:
  Re-run Stage 2 financial fixture + Stage 3 Chromium sweep and verify 0 P0/P1 issues remain.
