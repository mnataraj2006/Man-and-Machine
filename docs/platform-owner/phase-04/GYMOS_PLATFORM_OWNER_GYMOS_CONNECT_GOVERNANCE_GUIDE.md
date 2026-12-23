# GymOS — GymOS Connect Governance Guide (Phase 4B / PO-50)

`getConnectFleetOverview()` excludes `credentialHash`, reports actual bridge-reported `softwareVersion`, builds `versionDistribution`, and classifies bridges against `CONNECT_GOVERNANCE`:
- `ONLINE`, `OFFLINE`, `REVOKED`, `VERSION_UNKNOWN`, `UPDATE_AVAILABLE`, `UNSUPPORTED_VERSION`.

Association audits detect:
- `NONEXISTENT_BRIDGE` (`HIGH`)
- `REVOKED_BRIDGE` (`HIGH`)
- `CROSS_TENANT_BRIDGE` (`CRITICAL`)

API endpoint: `GET /api/platform/phase4/connect/overview` (`VIEW_DEVICES`). No remote installation, Windows service restart, or remote desktop access is implemented.
