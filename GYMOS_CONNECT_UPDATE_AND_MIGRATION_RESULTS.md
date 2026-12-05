# GymOS Connect — Update and Migration Results

## 1. Computer Replacement ("Replace Computer")
- Implemented `POST /api/biometric/bridges/:id/replace` (Gym Admin) and `POST /api/bridge/migration/complete` (New Bridge).
- Verified end-to-end in `backend/src/testing/gymosConnectPairing.test.js` (**PASS**):
  - Generates a single-use replacement pairing code linked to `replaceBridgeId`.
  - New computer redeems code for its own unique `mmb_` credential (never copying old credentials).
  - Completing migration inherits `assignedDeviceIds` and automatically revokes the old bridge (`status: 'REVOKED'`), causing subsequent requests from the old bridge to fail with `401`.

## 2. Software Updates & Integrity
- Implemented `GET /api/bridge/updates/latest` and `GET /api/biometric/gymos-connect/release` returning `version`, `sizeBytes`, `sha256`, `signed`, and `autoUpdateEnabled`.
- Because no Windows Authenticode code-signing certificate is configured (`GYMOS_CONNECT_CODE_SIGNED` is unset), `signed: false` and `autoUpdateEnabled: false` are enforced so unverified binaries are never auto-installed.
- NSIS `customInstall` stops `GymOSConnectBridge` cleanly before replacing binaries on upgrade and restarts it afterward while preserving `%ProgramData%\GymOS Connect\`.
