# Dependency Efficiency Audit

- **Backend**: `bcryptjs` is pure-JS and blocks the event loop under concurrent logins (660 ms p95 lag at `c=5`).
- **Frontend**: Large route chunks (`PlatformControlCenter` 287.93 KB, `BiometricDevices` 157.99 KB, `Clients` 142.52 KB) and 364.62 KB main `index` bundle increase initial load time.
