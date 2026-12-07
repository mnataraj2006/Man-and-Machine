# GymOS Connect v2.0.3 Release Notes

**Release Date:** 2026-12-07  
**Platform:** Windows 10 / Windows 11 (64-bit x64)  
**Installer:** `GymOS-Connect-Setup.exe`

## Bug Fixes & Service Reliability
- **Fixed False Installer Startup Failure in NSIS (`installer.nsh`):** Fixed an NSIS single-quote escaping bug (`''Running''` inside a single-quoted string) that caused the post-install PowerShell check to fail with exit code `1` even when `GymOSConnectBridge` was running and listening on port `8081`.
- **Bounded Readiness Polling:** Installer now polls `sc.exe query GymOSConnectBridge` (handling `START_PENDING` vs `RUNNING` vs `STOPPED` cleanly) and verifies the local `/health` endpoint returns `HTTP 200` over a bounded 15-second window before completing installation.
- **Preserves v2.0.2 Fixes:** Retains WinSW relative path fixes (`%BASE%\..\..\GymOS Connect.exe` and `%BASE%\..\app.asar\bridge\src\server.js`), legacy `ManAndMachineADMSBridge` conflict handling, persistent `startup-error.log`, and in-place upgrade preservation of `%ProgramData%\GymOS Connect`.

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
