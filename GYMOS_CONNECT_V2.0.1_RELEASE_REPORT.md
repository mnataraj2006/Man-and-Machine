# GymOS Connect v2.0.1 — Official Release Report

- **Application Version:** `v2.0.1`
- **Git Branch:** `main`
- **Release Commit Hash:** `5014d1080edb8e6251f0190b806687c31ac62008`
- **Git Tag:** `gymos-connect-v2.0.1`
- **GitHub Release URL:** https://github.com/mnataraj2006/Man-and-Machine/releases/tag/gymos-connect-v2.0.1
- **Direct Installer Download URL:** https://github.com/mnataraj2006/Man-and-Machine/releases/download/gymos-connect-v2.0.1/GymOS-Connect-Setup.exe
- **Installer File Size:** `127,406,155` bytes
- **Installer SHA-256 Checksum:** `b8e6ef65b17ecb2da3ede8336407f5ba60143725f1083f8bba55d9eef222c861`
- **Release Publication Date:** `2026-12-07T05:49:03Z` (`isDraft: false`, `isPrerelease: false`)

## Uploaded Release Assets
1. `GymOS-Connect-Setup.exe` (`127,406,155` bytes, `sha256:b8e6ef65b17ecb2da3ede8336407f5ba60143725f1083f8bba55d9eef222c861`)
2. `GymOS-Connect-Setup.exe.blockmap` (`134,484` bytes)
3. `SHA256SUMS.txt` (`91` bytes)
4. `RELEASE_NOTES.md` (`2,460` bytes)

## Synchronized Version & Download Locations
- **GymOS Connect Desktop & Bridge:** `gymos-connect/package.json` (`2.0.1`), `gymos-connect/electron/main.js` (`APP_VERSION` read from `package.json`), `gymos-connect/bridge/src/config/settings.js`, `gymos-connect/bridge/src/server.js`.
- **Backend Release Metadata & API:** `backend/src/services/bridgeService.js` (`CURRENT_CONNECT_VERSION = '2.0.1'`, `defaultReleaseUrl` pointing to `gymos-connect-v2.0.1/GymOS-Connect-Setup.exe`, `sizeBytes: 127406155`, `sha256`), `backend/src/models/BridgeRegistration.js`, `backend/src/controllers/adminController.js`.
- **Frontend Download & Update Notification:** `frontend/src/components/Admin/GymOsConnectHub.jsx` (consumes `/api/biometric/gymos-connect/release` and displays `"GymOS Connect v2.0.1 is available. Update to access the latest migration and biometric discovery improvements."` when older installations connect).

## Verification Results
- **GitHub Release & Direct Download URL:** `curl.exe -sI -L` returned `HTTP/1.1 302 Found` → `HTTP/1.1 200 OK` with `Content-Length: 127406155`.
- **GymOS Connect Unit Tests (`node --test tests/connect.test.js`):** 4 / 4 passed (`267.39 ms`).
- **Frontend Production Build (`npm run build`):** Passed (`13.95 s`, 2,337 modules).
- **CI/CD Pipelines:** `Man & Machine CI Pipeline` and `Playwright QA Automation` triggered on `main` push (`5014d10`).

## Existing Installation Compatibility & Remaining Limitations
- Existing v2.0.0 installations preserve pairing credentials, SQLite offline queues, and device configurations in `%ProgramData%\GymOS Connect` during upgrade, and are not disconnected by the backend.
- Clean-machine Windows installer GUI installation/upgrade testing and physical eSSL X2008 hardware verification remain pending live target hardware access.
