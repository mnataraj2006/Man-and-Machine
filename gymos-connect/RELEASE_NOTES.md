# GymOS Connect v2.0.2 Release Notes

**Release Date:** 2026-12-07  
**Platform:** Windows 10 / Windows 11 (64-bit x64)  
**Installer:** `GymOS-Connect-Setup.exe`

## Bug Fixes & Service Reliability
- **Fixed Windows Background Service Startup Failure (Error 1064):** Corrected WinSW service wrapper paths in `GymOS-Connect-Service.xml` (`%BASE%\..\..\GymOS Connect.exe` and `%BASE%\..\app.asar\bridge\src\server.js`) so `GymOSConnectBridge` starts reliably under `LocalSystem` with `ELECTRON_RUN_AS_NODE=1`.
- **Installer Service Verification & Legacy Conflict Handling:** Installer now stops and disables any legacy `ManAndMachineADMSBridge` service on port 8081, configures `sc.exe failureflag`, and verifies `GymOSConnectBridge` reaches `RUNNING` state before reporting installation success.
- **Persistent Startup Error Logging & Diagnostics:** Added `startup-error.log` persistence with actionable hints and surfaced Windows Service, Cloud Connectivity, and Heartbeat status distinctly in the GymOS Connect desktop UI.
- **In-Place Upgrade Preservation:** Upgrades from v2.0.0/v2.0.1 preserve existing gym pairing, DPAPI credentials, biometric device configuration, and SQLite pending attendance queues in `%ProgramData%\GymOS Connect`.

## New Features
- **Existing Biometric User Discovery:** Read-only ADMS user discovery (`DATA QUERY USERINFO`) directly from GymOS Connect's Devices tab.
- **GymOS Migration Center Integration:** Submit discovered device users directly into an authorized GymOS Migration Session.
- **Existing Biometric PIN Preservation:** Preserves original biometric PINs and maps them to Unified Member IDs where compatible.
- **Unified Member ID Compatibility:** Supports canonical numeric GymOS Member IDs (`1001+`) across connected terminals without truncation.
- **Existing Biometric Enrollment Verification:** Distinguishes verification of existing enrollments from new physical enrollment, avoiding unnecessary re-enrollment.
- **Improved Device Capability Reporting:** Clear classification of supported, simulated-only, and unsupported device capabilities.

## Reliability Improvements
- Cross-session duplicate import prevention via session-independent canonical identity keys.
- Atomic Member ID concurrency protection (`IdentityReservation`).
- Migration execution leases and fencing tokens for safe pause/resume and worker recovery.
- Post-execution financial reconciliation and dependency-safe rollback.
- Hardened spreadsheet upload security and optimized batch migration processing.
- Improved migration session restoration on browser refresh.

## Existing Features Retained
- Automatic biometric attendance synchronization and offline SQLite queue with automatic retries.
- Check-in and check-out notifications, membership-based access control, secure cloud pairing, multiple biometric device support, and local diagnostics.

## Upgrade Information
- Existing v2.0.0 installations can upgrade in-place by running `GymOS-Connect-Setup.exe`. Existing cloud pairing configuration, device settings, and local SQLite pending attendance queues are preserved in `%ProgramData%\GymOS Connect`. *(Note: Automated clean-machine GUI upgrade testing was not performed in this environment.)*

## Known Limitations
- Physical eSSL X2008 user-discovery verification remains pending live on-site hardware testing.
- Device capabilities depend on model, firmware, and supported protocol.
- Existing biometric enrollment preservation requires valid identity mapping, biometric consent, and physical verification.
