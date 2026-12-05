# GymOS Connect — Remaining Issues & Release Blockers

1. **Unsigned Windows Installer & Executables (Release Blocker for Public Distribution)**:
   - No Authenticode code-signing certificate is configured in the build environment. `GymOS-Connect-Setup.exe`, `GymOS Connect.exe`, and `GymOS-Connect-Service.exe` are currently unsigned (Windows SmartScreen will prompt on first run). Automatic production updates remain disabled (`autoUpdateEnabled: false`) until signing is configured.
2. **Clean Windows VM Installation Not Yet Executed**:
   - The NSIS installer (`GymOS-Connect-Setup.exe`) was built and its constituent `ELECTRON_RUN_AS_NODE=1` + `node:sqlite` runtime was verified, but an interactive install/upgrade/uninstall pass on a clean Windows 10/11 machine without Node.js has not yet been executed.
3. **Physical Biometric Hardware Acceptance Pending**:
   - No destructive or live commands were sent to physical eSSL X2008 hardware; live LAN push verification (`TDBD242100623`) awaits manual testing after installing `GymOS-Connect-Setup.exe`.
4. **Custom Application Icon**:
   - `electron-builder` used the default Electron `.ico` because no custom `.ico` file was provided in `gymos-connect/build/`.
5. **Legacy ADMS Protocol Transport**:
   - Physical eSSL X2008 terminals push over unencrypted HTTP on the local gym LAN; mitigate by keeping the gym LAN private/WPA2+ and using the installer's Private/Domain-only firewall rule.
