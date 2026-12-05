# GymOS Connect — Installer Verification Report

## 1. Artifact Identity & Integrity

- **Artifact Path**: `C:\Users\DELL\Desktop\Man and Machine\gymos-connect\dist\GymOS-Connect-Setup.exe`
- **File Existence**: Verified (`true`)
- **Exact File Size**: `97,280,962` bytes (~`92.77 MiB`)
- **Last Modified**: `2026-12-05 04:51:10`
- **SHA-256 Checksum**: `79787142B6B39E857FC60D9B6D411D9C31EB2BB1AB453B3EC2F9FDF5E4851C4D`
- **Application Version**: `2.0.0`
- **Installer Version**: `2.0.0` (NSIS x64, `perMachine: true`, `allowToChangeInstallationDirectory: true`)

---

## 2. Packaged Contents Verification (`dist\win-unpacked\resources\`)

- **Electron Runtime**: Electron `35.7.5` (`GymOS Connect.exe`, Node.js `v22` embedded via `ELECTRON_RUN_AS_NODE=1`, native `node:sqlite` `DatabaseSync` verified with exit code `0`).
- **Application & Bridge Engine (`app.asar` — `165,666` bytes)**:
  - `electron/main.js`, `electron/preload.js`, `electron/renderer/*`
  - `bridge/src/*` (`server.js`, `requestHandler.js`, `renderClient.js`, `retryManager.js`, `database.js`, `eventQueue.js`, `credentialStore.js`, `networkUtils.js`, `deviceRegistry.js`)
- **Windows Service Wrapper**:
  - `resources/service/GymOS-Connect-Service.exe` (`18,243,033` bytes — WinSW)
  - `resources/service/GymOS-Connect-Service.xml` (`1,060` bytes — configured for `Automatic` start, `ELECTRON_RUN_AS_NODE=1`, `%ProgramData%\GymOS Connect` data root, and crash recovery)
- **Elevation Helper**: `resources/elevate.exe` (`107,520` bytes)

---

## 3. Configuration & Secret Hygiene

- **Production Cloud Endpoint**: `https://man-and-machine-2we2.onrender.com` (`DEFAULT_PRODUCTION_CLOUD_URL` in `credentialStore.js`; does NOT point to `localhost` or an obsolete URL).
- **Development Credentials / Shared Secrets**: Absent (`0` hardcoded secrets or `.env` files packaged).
- **Hardcoded Tenant IDs / Device Serials / Local IPs**: Absent (paired dynamically via 10-minute single-use pairing codes).

---

## 4. Authenticode Signature & Release Status

- **Authenticode Status (`Get-AuthenticodeSignature`)**: `NotSigned` (*"The file ... is not digitally signed."*)
- **Release Classification**: **UNSIGNED INTERNAL TESTING RELEASE**
- **Auto-Update Policy**: `autoUpdateEnabled: false` (`GYMOS_CONNECT_CODE_SIGNED` is not `'true'`). Automatic production updates remain disabled until a valid Authenticode certificate signs the installer and service binaries.
