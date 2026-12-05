# Biometric Device Registration Security

## Security Guarantees
- **Pending Device Isolation**: Unknown devices sending `/iclock/cdata` or `/iclock/getrequest` are still rejected (`403 UNAUTHORIZED_SERIAL`), cannot create attendance, cannot retrieve commands, cannot access member data, and do not consume subscription slots.
- **Rate-Limited Observation**: `requestHandler.js` throttles pending-device reports per serial (15s cooldown) and `PendingBiometricDevice` records expire automatically after 30 minutes.
- **Cross-Tenant & Cross-Branch Isolation**: Verified in `test:biometric-setup` — Tenant B cannot view Tenant A's pending devices, cannot claim Tenant A's active serial (`409`), and cannot register through another tenant's or revoked bridge (`400`/`403`).
- **Subscription Limit Enforcement**: Enforced server-side via `assertWithinPlanLimit(tenantId, 'biometricDevices', { increment: true })` (`402`/`403` when limit reached).
