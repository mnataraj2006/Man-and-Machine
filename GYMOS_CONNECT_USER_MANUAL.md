# GymOS Connect — Installation and User Manual

**Version:** 2.0.0  
**Supported Platforms:** Windows 10 / Windows 11 (64-bit x64)  
**Product:** GymOS Multi-Tenant SaaS Biometric Connectivity  

---

## Chapter 1: Introduction to GymOS Connect
GymOS Connect is the official Windows companion application that links your gym's local biometric attendance terminals (such as the eSSL X2008) to your GymOS cloud account. It runs quietly as a Windows background service, receives check-in and check-out scans on your local network, stores events safely if your internet drops, and syncs them automatically when connectivity returns.

## Chapter 2: System Requirements
- **Operating System:** Windows 10 or Windows 11 (64-bit)
- **Privileges:** Administrator permission during installation (to install the Windows Service and Firewall rule)
- **Network:** Local Area Network (LAN / Wi-Fi) shared with your biometric terminal(s), plus internet access for cloud synchronization
- **Disk Space:** Minimum 300 MB free disk space (100 MB+ recommended for offline queue headroom)
- **No Developer Tools Needed:** Node.js, Command Prompt, and manual configuration files are not required.

## Chapter 3: Before Installation Checklist
1. Confirm your gym has an active GymOS subscription with **Biometric Integration** enabled.
2. Ensure your reception Windows PC and biometric terminal(s) are connected to the same gym router/network.
3. Have your biometric device serial number(s) ready (printed on the back label or visible in Device Info).

## Chapter 4: Downloading the Installer
1. Sign in to your GymOS Web Dashboard as a Gym Owner or Gym Administrator.
2. Open **Biometric Devices** and select the **GymOS Connect** section.
3. Click **Download GymOS-Connect-Setup.exe**.

## Chapter 5: Installing GymOS Connect
1. Double-click `GymOS-Connect-Setup.exe`.
2. When Windows asks *"Do you want to allow this app to make changes to your device?"*, click **Yes**.
3. Follow the installation wizard and click **Install**.
4. The installer automatically sets up the desktop app, the `GymOSConnectBridge` Windows background service, secure `C:\ProgramData\GymOS Connect` storage, and the Private/Domain Windows Firewall rule for port `8081`.
5. Keep **Run GymOS Connect** checked and click **Finish**.

## Chapter 6: Generating a Pairing Code
1. In your GymOS Web Dashboard → **Biometric Devices → GymOS Connect**, select your **Branch**.
2. Optionally enter a **Computer Label** (for example, `Reception Desk PC`).
3. Click **Generate Pairing Code**.
4. An 8-character single-use code (e.g., `GYM4-8K2P`) appears with a **10-minute countdown**.

## Chapter 7: Connecting the Gym Computer
1. In the **GymOS Connect** desktop wizard, click **Get Started**.
2. Enter or paste the 8-character pairing code and your computer display name, then click **Pair This Computer**.
3. Confirm that the **Gym Name** and **Branch Name** shown match your branch.
4. On **Network Setup**, select your recommended LAN adapter (VPN/virtual adapters are filtered out) and note your **ADMS Server IP** and **Port (`8081`)**.

## Chapter 8: Connecting a Biometric Device
1. On **Add Biometric Devices** in the wizard (or the **Devices** tab later), enter:
   - **Device Name** (e.g., `Main Entrance X2008`)
   - **Serial Number** (exact serial number from the terminal)
   - **Purpose:** `CHECK_IN` (Entrance) or `CHECK_OUT` (Exit)
   - **Local IP** (optional)
2. Click **Register Device**.

## Chapter 9: eSSL X2008 ADMS Configuration
On your eSSL X2008 / ZKTeco terminal:
1. Open the device menu → **COMM.** → **Cloud Server Setting** (or **ADMS**).
2. Set **Server Mode** to **ADMS**.
3. Set **Server Address / IP** to your gym computer's **Local IP** shown in GymOS Connect (NOT the public website URL).
4. Set **Server Port** to `8081`.
5. Enable **Domain Name** = `OFF` (when using local IP).
6. Save and exit. Within 60 seconds, the device will appear as **Connected** in GymOS Connect.

## Chapter 10: Configuring Entrance and Exit Machines
- Register your entrance terminal with Purpose **`CHECK_IN`** so scans record member check-ins.
- Register your exit terminal with Purpose **`CHECK_OUT`** so scans record member check-outs.
- Both terminals point to the same local computer IP and port `8081`.

## Chapter 11: Testing Connectivity
1. In Step 6 (**Verify Connectivity**) or the **Diagnostics** tab, click **Run All Diagnostics**.
2. Confirm **Internet Connectivity**, **GymOS Cloud Endpoint**, **Bridge Authentication**, **Background Service**, **Local ADMS Listener**, **Windows Firewall**, and **SQLite Health** all show **PASSED**.
3. Scan a test user on the terminal and confirm the event appears in **Synced Today**.

## Chapter 12: Registering Members and Biometric Enrollment
Enroll members in GymOS Web Dashboard → **Biometric Devices → Enrollments** to assign a Biometric PIN and sync the user to your connected terminal(s), then capture the member's face/fingerprint on the physical terminal.

## Chapter 13: Understanding Check-In and Check-Out
- Scans on a `CHECK_IN` device create check-in attendance records and trigger entrance notifications.
- Scans on a `CHECK_OUT` device create check-out attendance records.
- Legitimate repeated scans are preserved, while identical network-retry packets are deduplicated automatically.

## Chapter 14: Understanding Offline Synchronization
If your internet goes down:
- GymOS Connect continues receiving scans from your local biometric terminals and stores them safely in its local SQLite queue.
- **Pending Offline Events** increments on the Overview screen.
- When internet returns, GymOS Connect automatically retries with exponential backoff and delivers every queued scan with its original timestamp.
- *Note:* Live cloud membership updates (e.g., renewing an expired member) require internet connectivity to reach the terminal.

## Chapter 15: Daily Operation
- Leave the reception PC powered on during gym hours.
- Closing the GymOS Connect window minimizes it to the system tray; the `GymOSConnectBridge` Windows service keeps running in the background.

## Chapter 16: Understanding Status Indicators
- **Connected (Green):** Background service is running and cloud sync is healthy.
- **Setup Required / Offline (Amber):** Bridge needs pairing or internet/service is temporarily offline.
- **Revoked / Failed (Red):** Bridge credential was revoked in GymOS or a local service/database error occurred.

## Chapter 17: Troubleshooting Common Problems
- **Device not communicating:** Confirm the terminal's ADMS Server IP matches the computer's current Local IP and port `8081`, and both are on the same LAN.
- **Pairing code failed:** Codes expire after 10 minutes and are single-use. Generate a fresh code in GymOS.
- **Service stopped:** Open **Diagnostics** → click **Restart Service**.

## Chapter 18: Handling Local IP Address Changes
If your router assigns a new IP to your reception PC, GymOS Connect displays a warning banner. Update the terminal's ADMS Server IP to the new IP, and configure a **DHCP Reservation** in your router for your reception PC's MAC address so its IP stays permanent.

## Chapter 19: Updating GymOS Connect
Check for updates in **Settings → Check for Updates** or download the latest approved `GymOS-Connect-Setup.exe` from your GymOS Web Dashboard. Running the new installer upgrades the app and service cleanly while preserving your pairing and local queue.

## Chapter 20: Moving to Another Computer
1. In GymOS Web Dashboard → **Biometric Devices → GymOS Connect**, click **Replace Computer** on the old bridge.
2. Install GymOS Connect on the new computer and enter the replacement pairing code.
3. Update your biometric terminal's ADMS Server IP to the new computer's IP.
4. Click **Complete Replacement** in the wizard to inherit all devices and revoke the old computer automatically.

## Chapter 21: Disconnecting or Uninstallating GymOS Connect
- To unpair without uninstalling: Open **Settings → Disconnect & Unpair**.
- To uninstall completely: Open **Windows Settings → Apps → Installed Apps → GymOS Connect → Uninstall**.

## Chapter 22: Security and Privacy Guidelines
- Every computer receives a unique, revocable credential encrypted with Windows DPAPI (`LocalMachine`).
- Biometric face/fingerprint templates remain on your physical terminal; GymOS Connect never exposes credentials or templates in logs or diagnostics.
- Local LAN ADMS traffic from legacy terminals is unencrypted HTTP on your private gym network; keep your gym Wi-Fi/LAN secured with WPA2/WPA3.

## Chapter 23: Frequently Asked Questions
- **Do I need to keep the window open?** No. Closing the window leaves the Windows background service running.
- **Do I need port forwarding on my router?** No. GymOS Connect connects outbound over HTTPS to GymOS Cloud.

## Chapter 24: Customer Support Information
- **Support Email:** `support@manandmachine.in`
- **Web Portal:** `https://manandmachine.in`
- Before contacting support, open **Diagnostics → Export Sanitized Report** and attach the `.json` file.

## Chapter 25: Final Installation Checklist
- [ ] `GymOS-Connect-Setup.exe` installed without errors
- [ ] Computer paired to the correct Gym & Branch
- [ ] Router DHCP reservation configured for reception PC
- [ ] Biometric device(s) registered (`CHECK_IN` / `CHECK_OUT`) and ADMS IP/Port (`8081`) saved
- [ ] All Diagnostics checks show **PASSED**
- [ ] Test scan synced to GymOS Attendance
