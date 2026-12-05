# GymOS Connect — Tenant Isolation Results

## Automated Isolated Test (`backend/src/testing/gymosConnectPairing.test.js`)
Executed against an isolated `mongodb-memory-server` replica set (`gymos_test_gymos_connect_pairing_*`), with zero impact on the cleaned `man_and_machine` database:

- **Cross-Tenant Pairing Code Generation**: Admin A attempting to generate a pairing code for Tenant B's branch → **403 Forbidden (PASS)**.
- **Atomic Single-Use Redemption**: Two concurrent `POST /api/bridge/pair` requests with the same pairing code → **`[200, 401]` (PASS)**.
- **Server-Derived Tenant/Branch Authorization**: `POST /api/bridge/devices` sent with spoofed `tenantId` of Tenant B in request body → server ignored body `tenantId` and created device strictly under authenticated Bridge A's `tenantId` (Tenant A) (**PASS**).
- **Revoked Bridge Rejection**: After replacement/revocation, old bridge `POST /api/bridge/heartbeat` → **401 Unauthorized (PASS)**.
- **Expired Pairing Code Rejection**: Expired code sent to `POST /api/bridge/pair` → **401 Unauthorized (PASS)**.
