# GymOS Connect — Architecture Document

## 1. System Topology

```text
GymOS Cloud Backend (Express + MongoDB Atlas)
        ▲
        │ HTTPS (x-adms-secret: per-bridge mmb_... token)
        ▼
GymOS Connect Windows Background Service (GymOSConnectBridge via WinSW + ELECTRON_RUN_AS_NODE=1)
  ├── Local HTTP ADMS Receiver (0.0.0.0:8081)
  ├── Persistent SQLite Outbox Queue (C:\ProgramData\GymOS Connect\data\bridge.sqlite)
  └── DPAPI-Encrypted Credential Store (C:\ProgramData\GymOS Connect\config\bridge-credential.dpapi)
        ▲
        │ Local Gym LAN (Private/Domain Firewall Rule, Port 8081)
        ▼
Biometric Terminals (eSSL X2008 / ZKTeco ADMS: CHECK_IN & CHECK_OUT)
```

## 2. Three Logical Components

1. **Background Bridge Engine (`gymos-connect/bridge/`)**:
   - Reuses the proven ADMS protocol handler, SQLite WAL outbox (`outbox_events`, `device_state`, `registry_cache`, `schema_migrations`, `activity_log`), and exponential-backoff `retryManager`.
   - Runs as Windows Service `GymOSConnectBridge` (`Automatic` startup, crash recovery `restart/5000/10000/30000`) via WinSW (`GymOS-Connect-Service.exe`) using `ELECTRON_RUN_AS_NODE=1` on `GymOS Connect.exe` (Node 22 + native `node:sqlite`), eliminating any external Node.js requirement.
2. **Desktop Application (`gymos-connect/electron/`)**:
   - Context-isolated Electron 35 app (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, restrictive CSP) with System Tray support.
   - Provides the 7-step First-Time Setup Wizard and 5-tab daily utility (Overview, Devices, Activity, Diagnostics, Settings).
   - Closing the desktop window minimizes to tray; exiting the UI leaves `GymOSConnectBridge` running.
3. **Windows Installer (`gymos-connect/build/installer.nsh` → `GymOS-Connect-Setup.exe`)**:
   - Per-machine NSIS installer (`requireAdministrator`) creating `C:\ProgramData\GymOS Connect\{data,logs,config}` with restricted ACLs, installing the Windows Service, configuring the Private/Domain Windows Firewall rule for TCP `8081`, and supporting upgrades/repairs/uninstalls.

## 3. Key Architectural Decisions

- **Retained Node.js + native `node:sqlite` + WinSW**: Zero external runtime dependencies, proven 25/25 ADMS unit test coverage, and `ELECTRON_RUN_AS_NODE=1` shares the Electron binary cleanly.
- **Data Outside `Program Files`**: All mutable SQLite, logs, and DPAPI credentials live in `%ProgramData%\GymOS Connect\`.
- **Zero Customer `.env` Editing**: Cloud URL is embedded via release config (`DEFAULT_PRODUCTION_CLOUD_URL`); pairing exchanges a 10-minute 8-character code for a unique per-bridge `mmb_` credential.
