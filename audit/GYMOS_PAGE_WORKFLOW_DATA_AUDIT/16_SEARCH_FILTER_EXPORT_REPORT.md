# Search, Filter & Export Verification

- **Public Gym Search**: Paginated `GET /api/auth/public-gyms` verified.
- **Reports Export Note**: Stage 2 tested `/api/reports/export` (404) — actual mounted report endpoints in `reportRoutes.js` are `/api/reports/summary`, `/revenue`, `/members`, etc., while CSV/Excel/PDF exports are generated client-side in `frontend/src/services/reportService.js`.
