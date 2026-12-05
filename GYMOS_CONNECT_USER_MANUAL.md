# GymOS Connect User Manual

## 1. Installing GymOS Connect
1. In your GymOS Web Dashboard, open **Biometric Devices → GymOS Connect** (or click **Add Biometric Device**).
2. Click **Download GymOS Connect** to download `GymOS-Connect-Setup.exe`.
3. Run the installer on your reception Windows computer (connected to the same local network as your biometric machines).

## 2. Pairing Your Computer
1. In the GymOS Web Dashboard, select your gym branch and click **Generate pairing code**.
2. Open **GymOS Connect** on your Windows computer and enter the pairing code.
3. Wait for the status badge to show **Online**.

## 3. Simplified 3-Step Biometric Device Setup
1. **Step 1 — Select branch & bridge**:
   - Choose your gym branch (auto-selected if you have one branch) and your paired GymOS Connect computer.
2. **Step 2 — Connect & identify device**:
   - Enter a **Device name** (e.g., `Main entrance`, `Main exit`, `Reception terminal`).
   - Choose **Device purpose**: **Check-in** (records members entering) or **Check-out** (records members leaving).
   - In your biometric machine's ADMS / Cloud Server settings, enter the **ADMS server IP** (your GymOS Connect computer's local IP) and **ADMS server port** (default `8081`).
   - Do **not** enter the biometric machine's own IP as the ADMS server IP.
   - Wait for your machine to appear under **Biometric device detected**, select it, and click **Register device**.
   - If your machine cannot be auto-detected or GymOS Connect is temporarily offline, switch to **Register manually (fallback)** and enter the hardware serial number.
3. **Step 3 — Verify & finish**:
   - Review the automated verification checks (GymOS Connect connection, bridge authentication, branch association, device authorization, and ADMS communication).
   - Once registered, enroll your first gym member to verify live attendance scans.

## 4. Membership-Based Door Access (Optional)
- Membership-based door access is **disabled by default** on all new devices for physical safety.
- Configure door access separately from the device details panel only after completing supervised physical relay and emergency egress verification.

## 5. Troubleshooting
- **GymOS Connect offline**: Verify the Windows computer is powered on and the GymOS Connect service is running.
- **No device detected**: Confirm the biometric machine and reception PC are on the same local subnet, the ADMS server IP/port match, and Windows Firewall allows private-network traffic on port `8081`.
- **Local IP changed**: If GymOS Connect warns of a local IP change, update your biometric machine's ADMS server IP or configure a router DHCP reservation for the reception PC.
