# GymOS Connect — Implementation Report

## 1. Backend Changes (`backend/`)
- **New Model**: `backend/src/models/BridgePairingCode.js` — stores SHA-256 `codeHash`, `codeHint`, `tenantId`, `branchId`, `expiresAt` (10 min), `attempts`/`maxAttempts`, `replaceBridgeId`, `consumedByBridgeId`.
- **Extended Model**: `backend/src/models/BridgeRegistration.js` — added `installerVersion`, `installationId`, `osInfo`, `capabilities`, `pairingMethod`, `installedAt`, `todaySyncedCount`, `replacesBridgeId`, `replacedByBridgeId`.
- **Extended Service & Controller**: `backend/src/services/bridgeService.js`, `backend/src/controllers/bridgeController.js` — implemented `createPairingCode`, `listPairingCodes`, `cancelPairingCode`, atomic `redeemPairingCode`, `completeBridgeReplacement`, `getReleaseMetadata`, enhanced `recordRegisteredBridgeHeartbeat`, and filtered `getPlatformFleetOverview`.
- **New Routes**:
  - `backend/src/routes/bridgeRoutes.js` mounted at `/api/bridge` (`POST /pair`, `GET /updates/latest`, `POST /heartbeat`, `GET /diagnostics`, `GET /devices`, `POST /devices`, `POST /migration/complete`, `POST /disconnect`).
  - Extended `backend/src/routes/biometricRoutes.js` (`/gymos-connect/release`, `/gymos-connect/download`, `/bridges/pairing-codes`, `/bridges/:id/replace`).
  - Updated `backend/src/server.js` to mount `/api/bridge`.

## 2. Desktop & Installer (`gymos-connect/`)
- `gymos-connect/package.json` — Electron 35 + electron-builder NSIS x64 configuration (`GymOS-Connect-Setup.exe`).
- `gymos-connect/bridge/src/config/credentialStore.js` — Windows DPAPI (`LocalMachine`) + AES-256-GCM fallback credential store in `%ProgramData%\GymOS Connect\config\`.
- `gymos-connect/bridge/src/config/networkUtils.js` — LAN adapter detection (filtering VPN/VM adapters), port conflict check, Windows Service & Firewall status checks.
- `gymos-connect/bridge/src/storage/database.js` & `eventQueue.js` — SQLite v2 `activity_log` migration, `getTodaySyncedCount()`, `checkDatabaseHealth()`, and safe 14-day delivered-event pruning.
- `gymos-connect/electron/main.js`, `preload.js`, `renderer/*` — 7-screen setup wizard, 5-tab utility, 11-point real diagnostics, sanitized diagnostic export, and system tray.
- `gymos-connect/service/GymOS-Connect-Service.xml` & `build/installer.nsh` — WinSW service + NSIS install/upgrade/uninstall hooks.

## 3. Frontend Integration (`frontend/`)
- `frontend/src/services/biometricService.js` — added pairing code, replacement, and release endpoints.
- `frontend/src/components/Admin/BridgeManagerPanel.jsx` — integrated GymOS Connect installer download card, branch-scoped pairing code generator with 10-minute countdown, cancel, and Replace Computer workflow.
- `frontend/src/components/Platform/PlatformDevicesView.jsx` — added fleet-wide bridge totals (online, offline, revoked, pending) and outdated version badge.
