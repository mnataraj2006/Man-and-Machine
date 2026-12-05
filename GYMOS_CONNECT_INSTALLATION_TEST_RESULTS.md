# GymOS Connect — Installation & Build Test Results

## 1. Build Verification
- **Build Command**: `npm --prefix gymos-connect run build:win` (`electron-builder --win nsis --x64`)
- **Target Artifact**: `gymos-connect/dist/GymOS-Connect-Setup.exe`
- **Service Wrapper Bundled**: `resources/service/GymOS-Connect-Service.exe` + `GymOS-Connect-Service.xml` (`ELECTRON_RUN_AS_NODE=1` verified with `node:sqlite` `DatabaseSync` exit code `0`).

## 2. Environment Scope & Distinction
- **Simulated / Automated Unit & Integration Tests**:
  - `gymos-connect/tests/connect.test.js`: **4/4 PASSED** (credential DPAPI/AES protection, zero plaintext in config JSON, virtual/VPN adapter filtering, SQLite v2 `activity_log` + `todaySyncedCount` + `PRAGMA quick_check`, clean unpairing).
  - `ManAndMachine-ADMS-Bridge/tests/bridge.test.js`: **25/25 PASSED** (ADMS protocol, offline SQLite persistence, restart recovery, deduplication, dynamic device registry).
- **Real Windows Installation / Clean VM Acceptance**:
  - **Not Executed Yet**: Running `GymOS-Connect-Setup.exe` interactively on a clean Windows 10/11 machine without Node.js installed must be performed manually (see `GYMOS_CONNECT_REMAINING_ISSUES.md` regarding code-signing certificate).
