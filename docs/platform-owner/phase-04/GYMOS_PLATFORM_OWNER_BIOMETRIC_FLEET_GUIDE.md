# GymOS — Biometric Fleet Guide (Phase 4A)

`getFleetOverview()` excludes deleted/archived devices and classifies connectivity using heartbeat thresholds:
- `ONLINE`: heartbeat ≤ 5 min
- `DEGRADED`: heartbeat > 5 min and ≤ 30 min
- `OFFLINE`: heartbeat > 30 min
- `NEVER_CONNECTED`: no heartbeat recorded
- `DISABLED`: `status === 'DISABLED'` or `isActive === false`

API endpoint: `GET /api/platform/phase4/fleet/overview` (`VIEW_DEVICES`).
