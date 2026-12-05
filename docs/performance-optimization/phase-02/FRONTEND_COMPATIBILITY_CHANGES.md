# Frontend Compatibility Changes

- **`frontend/src/pages/Admin/Memberships.jsx`**: Added server-side `page`, `pageSize` (`15/25/50/100`), `totalCount`, `totalPages`, 300ms debounced `search`, pagination footer, and `fetchSeqRef` stale-response guard.
- **`frontend/src/pages/Admin/Clients.jsx`**: Added 300ms debounced search and `fetchSeqRef` stale-response guard.
- **Build Verification**: `npm run build` passed in `53.78s`.
