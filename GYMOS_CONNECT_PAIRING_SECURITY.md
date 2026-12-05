# GymOS Connect — Pairing Security Review

## Controls Implemented & Verified

1. **Pairing Code Entropy & Storage**:
   - 8-character uppercase alphanumeric code (`32^8 ≈ 1.1 × 10^12` combinations) from `crypto.randomBytes(8)` using unambiguous characters.
   - Only `SHA-256(normalizedCode)` (`codeHash`) is stored in MongoDB (`select: false`); `codeHint` masks the first 4 characters (`XXXX-8K2P`).
2. **Expiration & Single-Use Atomic Redemption**:
   - 10-minute TTL (`expiresAt`).
   - `BridgePairingCode.findOneAndUpdate({ codeHash, status: 'PENDING', expiresAt: { $gt: now }, ... }, { $set: { status: 'CONSUMED', usedAt: now } })` guarantees atomic single-use consumption; concurrent redemption attempts cannot both succeed (`[200, 401]` verified in `gymosConnectPairing.test.js`).
3. **Rate Limiting**:
   - `POST /api/bridge/pair` is rate-limited to `10` requests per `15` minutes per IP (`createRateLimiter`).
4. **Per-Bridge Revocable Credentials & DPAPI Storage**:
   - Redemption issues a unique `mmb_<48 hex>` token (192-bit entropy), stored server-side as `SHA-256(token)` and client-side in `bridge-credential.dpapi` encrypted with Windows DPAPI (`DataProtectionScope.LocalMachine`).
   - Secrets are never written to `bridge-config.json`, UI state, logs, or diagnostic exports.
5. **Electron Hardening**:
   - `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `will-navigate` blocked, `setWindowOpenHandler` denied, restrictive CSP (`connect-src 'none'`).
6. **Legacy ADMS Protocol Limitation (Documented)**:
   - Physical eSSL X2008 / ZKTeco terminals communicate over unencrypted HTTP on the local gym LAN (`/iclock/*`). This is mitigated by restricting the Windows Firewall rule to `Private` and `Domain` profiles only (never `Public`) and authenticating all cloud forwarding over TLS (`https://`) with per-bridge `x-adms-secret` credentials.
