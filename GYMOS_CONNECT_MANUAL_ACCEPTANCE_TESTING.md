# GymOS Connect — Manual Acceptance Testing Guide

> **Instructions:** Execute Stages A through I in order on the clean-slate `man_and_machine` environment. Record **Actual Result** and **Pass / Fail** only after personally observing each test. All tests start as **Not Tested**.

---

## Stage A — Platform Configuration

### `AT-A01` — Platform Owner Login & Feature Configuration
- **Feature:** Platform Super Admin Authentication & Feature Catalog (`/platform/features`)
- **Prerequisites:** Render deployed with latest commit (`seedAdmin()` & `ensureDefaultPlans()` gated); `man_and_machine` clean-slate (`1` user: `nataraj21@gmail.com`).
- **Steps:**
  1. Open `/login` (or `/platform/login`) and sign in as `nataraj21@gmail.com` with your existing password.
  2. Navigate to `/platform/dashboard` and confirm all counters are `0`.
  3. Navigate to `/platform/features` and confirm `BIOMETRIC_INTEGRATION` and dependent features are enabled.
- **Expected Result:** Login succeeds; dashboard shows `0` gyms and `₹0` revenue; feature catalog loads `22` technical features.
- **Actual Result:** _[Pending]_
- **Status:** `Not Tested`
- **Evidence:** Screenshot of `/platform/dashboard` and `/platform/features`.
- **Troubleshooting:** If login fails, verify `VITE_API_URL` points to Render and Render is running.

### `AT-A02` — Create & Publish SaaS Plan + Register First Gym
- **Feature:** SaaS Plans (`/platform/plans`) & Public Gym Registration
- **Prerequisites:** `AT-A01` passed.
- **Steps:**
  1. On `/platform/plans`, create a SaaS plan that includes `BIOMETRIC_INTEGRATION` and publish it (`status: PUBLISHED`, `isPublic: true`).
  2. Open the public landing page `/` and register a new gym.
  3. Complete gym subscription activation (trial or payment) and sign in as the new Gym Owner.
  4. Create your first branch.
- **Expected Result:** Plan publishes cleanly; new gym activates with `BIOMETRIC_INTEGRATION`; first branch created.
- **Actual Result:** _[Pending]_
- **Status:** `Not Tested`
- **Evidence:** Screenshot of active gym & branch.
- **Troubleshooting:** If registration says no plans available, confirm `isPublic: true` and `status: PUBLISHED`.

---

## Stage B — GymOS Connect Installation & Pairing

### `AT-B01` — Legacy Bridge Migration & Installer Execution
- **Feature:** `GymOS-Connect-Setup.exe` Installation
- **Prerequisites:** `AT-A02` passed; Administrator access on Windows 10/11 PC; legacy `ManAndMachineADMSBridge` stopped & uninstalled per `GYMOS_CONNECT_LEGACY_BRIDGE_MIGRATION.md`.
- **Steps:**
  1. Open GymOS Web Dashboard → **Biometric Devices → GymOS Connect**.
  2. Download `GymOS-Connect-Setup.exe` (or run `gymos-connect\dist\GymOS-Connect-Setup.exe`).
  3. Verify SHA-256 (`79787142B6B39E857FC60D9B6D411D9C31EB2BB1AB453B3EC2F9FDF5E4851C4D`).
  4. Run the installer (click *More info → Run anyway* on SmartScreen for unsigned internal build), approve UAC, and complete installation.
- **Expected Result:** Desktop app launches; `GymOSConnectBridge` Windows service installed; `C:\ProgramData\GymOS Connect` created; Firewall rule `GymOS Connect ADMS` (TCP `8081`, Private/Domain) added.
- **Actual Result:** _[Pending]_
- **Status:** `Not Tested`
- **Evidence:** Screenshot of installed app & Windows Services (`GymOSConnectBridge` = Running).
- **Troubleshooting:** If port `8081` is in use, confirm `ManAndMachineADMSBridge` is stopped and uninstalled.

### `AT-B02` — Pairing Code Generation & Redemption
- **Feature:** 10-Minute Single-Use Pairing Workflow
- **Prerequisites:** `AT-B01` passed.
- **Steps:**
  1. In GymOS Web Dashboard → **Biometric Devices → GymOS Connect**, select your branch and click **Generate Pairing Code**.
  2. In GymOS Connect Setup Wizard (Screen 2), paste the 8-character code and enter Computer Name.
  3. Confirm Gym & Branch on Screen 3, verify LAN adapter & port `8081` on Screen 4, and verify Cloud Connectivity on Screen 6.
- **Expected Result:** Pairing succeeds; gym & branch match; Overview shows `Connected`; GymOS Web Dashboard shows `BRIDGE_CONNECTED`.
- **Actual Result:** _[Pending]_
- **Status:** `Not Tested`
- **Evidence:** Screenshot of GymOS Connect Overview & Web Dashboard Bridge card.
- **Troubleshooting:** If code fails, confirm it was used within 10 minutes and not cancelled.

---

## Stage C — Physical Biometric Machine Setup (eSSL X2008)

### `AT-C01` — eSSL X2008 ADMS Configuration & Registration
- **Feature:** ADMS LAN Communication & Device Registration
- **Prerequisites:** `AT-B02` passed; eSSL X2008 on same LAN as Windows PC. Do **not** factory-reset the device.
- **Steps:**
  1. Note the recommended **Local IP** shown in GymOS Connect (e.g., `192.168.x.x`).
  2. On the eSSL X2008 menu (firmware-dependent: *COMM. → Cloud Server Setting* or *ADMS*), set Server Mode = `ADMS`, Server IP = computer's Local IP, Port = `8081`, Domain Name = `OFF`, and save.
  3. In GymOS Connect **Add Biometric Devices** (Screen 5 or **Devices** tab), register the machine's exact **Serial Number** with Purpose = `CHECK_IN`.
- **Expected Result:** Within 60 seconds, device status updates to `ONLINE` / `Connected` and Last Communication updates.
- **Actual Result:** _[Pending]_
- **Status:** `Not Tested`
- **Evidence:** Photo/screenshot of eSSL X2008 ADMS screen and GymOS Connect Devices table.
- **Troubleshooting:** Ensure Windows network profile is **Private** (not Public) and device & PC are in the same subnet.

---

## Stage D — Member Biometric Enrollment & Check-In

### `AT-D01` — Membership, Enrollment, Remote User Sync & Check-In
- **Feature:** End-to-End Member Enrollment & Attendance
- **Prerequisites:** `AT-C01` passed.
- **Steps:**
  1. Create a gym membership plan, register a new gym member, assign the membership, and record payment.
  2. Initiate biometric enrollment in GymOS and verify remote user creation command (`DATA UPDATE USERINFO`) completes on the eSSL X2008.
  3. Physically enroll the member's face on the eSSL X2008 and verify biometric mapping in GymOS.
  4. Perform a face scan on the `CHECK_IN` machine; verify attendance record and desktop notification.
  5. Repeat the scan after a few seconds and confirm repeated-scan policy works as designed.
- **Expected Result:** Remote user created; face scan produces `CHECK_IN` attendance in GymOS and desktop notification; repeated scan handled without duplicate retry corruption.
- **Actual Result:** _[Pending]_
- **Status:** `Not Tested`
- **Evidence:** Screenshot of GymOS Attendance log and desktop notification.
- **Troubleshooting:** Check **Devices → Command Queue** if remote user creation stays `PENDING`.

---

## Stage E — Check-Out Verification

### `AT-E01` — Check-Out Device Event Verification
- **Feature:** `CHECK_OUT` Machine Differentiation
- **Prerequisites:** `AT-D01` passed.
- **Steps:**
  1. **If two physical devices are available:** Register the second machine as `CHECK_OUT`, point its ADMS IP/Port to the same PC (`8081`), and scan the enrolled member.
  2. **If only one physical device is available (Sequential Test):** Temporarily change the test device's purpose to `CHECK_OUT` in GymOS, wait 60s for sync, perform a scan, verify `CHECK_OUT` event & notification, then restore purpose to `CHECK_IN`. *(Note: does not verify simultaneous two-device hardware operation.)*
- **Expected Result:** Scan records `CHECK_OUT` event type in attendance history and triggers check-out notification.
- **Actual Result:** _[Pending]_
- **Status:** `Not Tested`
- **Evidence:** Screenshot of `CHECK_OUT` attendance entry.
- **Troubleshooting:** Confirm device purpose saved in GymOS before scanning.

---

## Stage F — Offline Synchronization

### `AT-F01` — Internet Outage Queueing & Recovery
- **Feature:** Persistent SQLite Outbox & Backoff Sync
- **Prerequisites:** `AT-D01` passed.
- **Steps:**
  1. Disconnect internet (e.g., unplug WAN/disable internet) while keeping local LAN active between PC and eSSL X2008.
  2. Perform 2–3 face scans on the terminal.
  3. Check GymOS Connect **Overview**: verify **Pending Offline Events** increments.
  4. Restore internet connectivity and wait up to 30–60 seconds.
  5. Verify **Pending Offline Events** returns to `0`, **Synced Today** increments, original scan timestamps are preserved in GymOS, and no duplicate records exist.
- **Expected Result:** All offline scans delivered with original timestamps and zero duplicates.
- **Actual Result:** _[Pending]_
- **Status:** `Not Tested`
- **Evidence:** Before/after screenshots of GymOS Connect Overview and GymOS Attendance timestamps.
- **Troubleshooting:** Check **Activity** and **Diagnostics** if pending count does not drain.

---

## Stage G — Membership Access Control (Supervised)

### `AT-G01` — Supervised Physical Lock & Eligibility Sync
- **Feature:** Membership Expiry/Renewal Access Control
- **Prerequisites:** `AT-D01` passed; physical door/turnstile relay wired and **supervised with an independent manual exit**.
- **Steps:**
  1. Verify active member scan triggers access grant.
  2. Expire or suspend the member's membership in GymOS and verify access sync command completes.
  3. Scan the member and observe **actual physical lock behavior** (do not rely solely on API `OK`).
  4. Renew/reactivate membership, wait for sync, scan again, and verify restored physical access.
- **Expected Result:** Suspended/expired member is denied physical entry; renewed member regains physical entry.
- **Actual Result:** _[Pending]_
- **Status:** `Not Tested`
- **Evidence:** Observed physical lock behavior notes + GymOS access event log.
- **Troubleshooting:** Verify relay wiring and `AccessController` / `biometricAccessControlService` settings before enabling unattended lock control.

---

## Stage H — Reliability & Failure Recovery

### `AT-H01` — Service, Reboot, IP Change, Revocation & Invalid Pairing Tests
- **Feature:** Operational Resilience & Security
- **Prerequisites:** `AT-B02` passed.
- **Steps:**
  1. Close the GymOS Connect window and verify `GymOSConnectBridge` remains Running and scans still sync.
  2. Restart the Windows PC and verify `GymOSConnectBridge` starts automatically without opening the UI.
  3. Restart `GymOSConnectBridge` from **Diagnostics → Restart Service**.
  4. Restart Render backend / power-cycle the eSSL X2008 and verify automatic reconnection.
  5. Test invalid pairing code and expired (>10 min) pairing code rejection.
  6. Revoke the bridge in GymOS Web Dashboard, verify GymOS Connect rejects sync (`401`), then re-pair with a fresh code.
- **Expected Result:** Background service survives window close and PC reboot; invalid/expired codes and revoked bridges are rejected.
- **Actual Result:** _[Pending]_
- **Status:** `Not Tested`
- **Evidence:** Screenshots of Diagnostics and revoked/re-paired status.
- **Troubleshooting:** Check Windows Event Viewer / `C:\ProgramData\GymOS Connect\logs\` if service fails to auto-start.

---

## Stage I — Platform Super Admin Monitoring

### `AT-I01` — Platform Fleet Verification (`/platform/devices`)
- **Feature:** Super Admin Bridge & Device Fleet Monitoring
- **Prerequisites:** Stages A–H completed.
- **Steps:**
  1. Sign in as Platform Owner (`nataraj21@gmail.com`) and open `/platform/devices`.
  2. Verify total registered bridges, online/offline/revoked counts, connected devices, gym & branch association, last heartbeat, software version (`2.0.0`), pending events, and sync failures.
- **Expected Result:** All metrics match actual live gym bridge & device states; no credentials or biometric templates exposed.
- **Actual Result:** _[Pending]_
- **Status:** `Not Tested`
- **Evidence:** Screenshot of `/platform/devices`.
- **Troubleshooting:** Refresh `/platform/devices` after waiting 60s for the bridge heartbeat interval.
