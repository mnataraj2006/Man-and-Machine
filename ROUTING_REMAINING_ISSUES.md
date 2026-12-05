# Routing Remaining Issues

- **Cross-Browser & Mobile Matrix**: The new `routing-sync.spec.ts` suite was executed and passed in Chromium (`1440x900`). Running the full `qa-playwright` cross-browser/mobile matrix (`firefox`, `webkit`, `mobile-chrome`, `mobile-safari`, `tablet`) can be triggered via `npm --prefix qa-playwright run test:e2e`.
- **Legacy `window.history.replaceState` in `Clients.jsx`**: `Clients.jsx` line 212 clears `?add=1` via `window.history.replaceState({}, '', '/admin/clients')` after opening the Add Member modal; this stays on the same pathname and does not change the active route.
