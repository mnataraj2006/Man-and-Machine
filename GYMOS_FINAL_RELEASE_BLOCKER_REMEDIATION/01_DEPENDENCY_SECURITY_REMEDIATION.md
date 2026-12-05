# Dependency Security Remediation

- **Frontend**: `3 high -> 0 vulnerabilities` via `"overrides": { "ws": "^8.23.1" }`.
- **Backend**: `3 high, 2 moderate -> 0 high, 2 moderate` (remaining 2 moderate are `nodemon`/`minimatch` devDependencies).
- **ADMS Bridge & QA Playwright**: `0` vulnerabilities.
- **GymOS Connect**: `3 high, 11 moderate` in build-time `devDependencies` (`electron`, `electron-builder`); zero runtime `dependencies`.
