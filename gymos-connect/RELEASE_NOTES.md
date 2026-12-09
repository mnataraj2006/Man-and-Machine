# GymOS Connect v2.0.7 Release Notes

**Release Date:** 2026-12-09  
**Platform:** Windows 10 / Windows 11 (64-bit x64)  
**Installer:** `GymOS-Connect-Setup.exe`

## Critical Biometric Connectivity, Heartbeat & Service Restart Fixes
- **Authoritative Device Status & Heartbeat Sync:** Fixed mismatch where Devices displayed `OFFLINE` despite a live ADMS heartbeat. Bridge API endpoints now compute effective status from real `lastSeenAt` / `lastDeviceHeartbeatAt` timestamps, and local heartbeats recorded while offline automatically sync to the cloud upon reconnection.
- **Expanded ADMS Protocol Compatibility:** Added `/iclock/registry` and `/iclock/push` support alongside `/iclock/cdata(.aspx)`, `/iclock/getrequest(.aspx)`, and `/iclock/devicecmd(.aspx)`, plus forwarding for keepalive `POST /iclock/cdata` uploads and monotonic timestamp guards.
- **Live Desktop Auto-Refresh & Diagnostics Accuracy:** Added automatic 12-second status polling across Overview, Devices, Synchronization, and Activity tabs, separated local vs. cloud sync indicators, and updated Diagnostics to distinguish active heartbeats, expired heartbeats, never-connected devices, and `Ready — No attendance events received`.
- **Reliable Windows Service Restart:** Fixed `Failed to restart GymOSConnectBridge service` by waiting for SCM `STOPPED` state before starting, handling UAC elevation only when required, and verifying `/health` HTTP 200 before reporting success.

---

# GymOS Connect v2.0.6 Release Notes

**Release Date:** 2026-12-08  
**Platform:** Windows 10 / Windows 11 (64-bit x64)  
**Installer:** `GymOS-Connect-Setup.exe`

## Local LAN Diagnostics & IP Telemetry
- **Local LAN Device Probe:** Added localhost-restricted `/api/control/probe-device` diagnostic endpoint so GymOS Connect can verify local LAN TCP reachability directly without the cloud backend attempting to reach private LAN addresses.
- **Configured vs. Detected IP Separation:** Preserves admin-configured device IP separately from ADMS-detected IP (`x-device-ip`) to prevent silent IP overwrites and stale configuration drift.

---

# GymOS Connect v2.0.5 Release Notes

**Release Date:** 2026-12-08  
**Platform:** Windows 10 / Windows 11 (64-bit x64)  
**Installer:** `GymOS-Connect-Setup.exe`

## Device Deletion Synchronization & Offline Recovery
- **Automatic Device Removal Sync:** When a biometric machine is deleted from the GymOS web platform, GymOS Connect automatically prunes the device from its local SQLite `registry_cache` and `device_state` monitoring table without disconnecting the bridge or interrupting other registered devices.
- **Offline Queue Reconciliation:** Previously accepted offline attendance events queued prior to deletion are safely reconciled upon reconnection, while new or post-deletion events from deleted registrations are permanently rejected without infinite retries.

---

# GymOS Connect v2.0.4 Release Notes

**Release Date:** 2026-12-07  
**Platform:** Windows 10 / Windows 11 (64-bit x64)  
**Installer:** `GymOS-Connect-Setup.exe`

## Desktop UI/UX Redesign
- **Enterprise Light Theme:** Redesigned desktop interface with deep navy (`#0F2942`) brand styling, neutral grey workspace (`#F3F4F6`), white content surfaces, `Segoe UI` typography, inline SVG outline icons, and semantic green/amber/red operational indicators.
- **Structured Navigation & Status Bar:** Left sidebar with `Overview`, `Devices`, `Synchronization`, `Activity`, `Diagnostics`, and `Settings`, paired gym/branch footer, and a persistent bottom status bar (`Background Service`, `Cloud`, `Listener IP:Port`, paired computer name).
- **4-Step Guided Onboarding:** Streamlined initial setup wizard (`Pair Gym`, `System Readiness`, `Connect Devices`, `Complete`) that automatically transitions to the main dashboard once paired.
- **Enhanced Synchronization, Activity & Diagnostics:** Dedicated sync queue and error views, filterable activity log (category, level, date, search), collapsible redacted log viewer (`bridge.log`, `service.log`, `startup-error.log`), and one-click diagnostics export.
- **System Tray & Notifications:** Live tray menu displaying version, bridge health, sync queue count, `Synchronization Status`, `Run Diagnostics`, `About GymOS Connect`, and `Exit Desktop Interface (Service Keeps Running)`, plus rate-limited attendance/alert notifications.

---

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
