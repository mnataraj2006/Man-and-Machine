# MAN & MACHINE — BIOMETRIC SETUP & ADMS BRIDGE GUIDE (eSSL X2008)

This guide describes how to connect physical **eSSL X2008** biometric terminals on a gym's local LAN to the Man & Machine cloud via **ManAndMachine-ADMS-Bridge**.

> **Acceptance Gate Notice**: Automated simulation and Bridge unit tests (`25/25`) pass, while live Windows host installation and supervised physical eSSL X2008 field verification remain an explicit physical pre-rollout step per gym site.

---

## 1. Prerequisites at the Gym Site

- A dedicated **Windows 10 / Windows 11** host PC on the same LAN subnet as the eSSL X2008 device(s), running **Node.js >= 22.5.0** (required for built-in SQLite support).
- Stable outbound HTTPS access (`443`) from the Windows PC to your cloud API URL.
- At least one active device slot under your gym's SaaS subscription (`BIOMETRIC_INTEGRATION` feature enabled).

---

## 2. Cloud Registration (`/admin/biometric`)

1. Open **Admin -> Biometric Devices**.
2. Click **Add Device** and register each terminal's exact **Serial Number**, **Branch**, and **Purpose** (`CHECK_IN`, `CHECK_OUT`, or both — multiple devices are supported per branch).
3. Copy the tenant/device Bridge credentials securely (never share Bridge keys in screenshots or emails).

---

## 3. Installing & Configuring `ManAndMachine-ADMS-Bridge`

1. Copy `ManAndMachine-ADMS-Bridge` to a local folder on the Windows PC (never use temporary user desktop paths in production).
2. Configure environment variables / config (`CLOUD_API_URL`, tenant/device credentials, local ADMS listen port such as `8080` or `4370` matching device ADMS settings).
3. Verify locally:
   ```powershell
   npm --prefix ManAndMachine-ADMS-Bridge test
   npm --prefix ManAndMachine-ADMS-Bridge start
   ```
4. Register the Bridge to run cleanly as a Windows background service / Task Scheduler startup task under a dedicated Windows service account, and confirm localhost diagnostics (`/dashboard` and `/api/diagnostics`) show `status: healthy`.
   - CLI inspection tools: `npm run status`, `npm run queue`, `npm run logs`.

---

## 4. Configuring the Physical eSSL X2008 Terminal

1. On the eSSL X2008 keypad: **Menu -> Comm. -> ADMS / Cloud Server Settings**.
2. Set **Server Address** to the LAN IP of the Windows Bridge PC (static LAN IP recommended) and **Server Port** to the Bridge listen port.
3. Verify the terminal sends `/iclock/cdata` heartbeats in the Bridge logs and displays `ONLINE` in `/admin/biometric`.

---

## 5. Supervised Site Acceptance Test Checklist

Before opening a gym branch on biometrics:
1. Enroll one test member with Biometric Consent + device-scoped PIN and push enrollment from cloud.
2. Scan fingerprint on eSSL X2008 -> verify `ATTLOG` appears in Attendance within 5 seconds.
3. Unplug/disconnect internet briefly -> scan test punch -> confirm Bridge SQLite `eventQueue` buffers offline and auto-replays upon reconnection without duplicates.
4. Cancel/expire test membership -> verify biometric deactivation queue and denial upon expiry, followed by re-enablement upon renewal.
