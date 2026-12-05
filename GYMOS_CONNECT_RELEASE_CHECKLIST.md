# GymOS Connect — Release Checklist

- [x] Background bridge engine (`gymos-connect/bridge/`) tested (`25/25` ADMS tests + `4/4` Connect tests)
- [x] Pairing, atomic concurrency, cross-tenant isolation, replacement, and revocation tested (`gymosConnectPairing.test.js` **PASS**)
- [x] Electron security hardening (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, restrictive CSP)
- [x] DPAPI (`LocalMachine`) credential encryption implemented (`credentialStore.js`)
- [x] NSIS Windows installer (`GymOS-Connect-Setup.exe`) built
- [x] Gym Admin & Platform Super Admin web integration + frontend production build (`vite build` **PASS**)
- [x] Customer User Manual (`.pdf`, `.docx`, `.md`) & 1-Page Quick Start (`.pdf`) generated
- [ ] **Release Blocker:** Obtain & configure Windows Authenticode code-signing certificate (`CSC_LINK` / `CSC_KEY_PASSWORD`) and set `GYMOS_CONNECT_CODE_SIGNED=true`
- [ ] **Release Blocker:** Execute clean Windows 10/11 VM installation test (no Node.js installed)
- [ ] **Release Blocker:** Execute physical eSSL X2008 LAN acceptance test (`CHECK_IN` & `CHECK_OUT`)
