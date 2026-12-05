# ADMS Bridge and Physical Biometric Device Cleanup Procedure

## 1. Current Local ADMS Bridge State (Verified)

Inspected via `npm --prefix ManAndMachine-ADMS-Bridge run status`:

- **Windows Service**: `ManAndMachineADMSBridge` (`Man and Machine ADMS Bridge`) — currently **Running**
- **Local Listener**: `0.0.0.0:8081`
- **Cloud Target**: `https://man-and-machine-2we2.onrender.com`
- **Outbox Queue**: `pending=0, processing=0, delivered=175, failed=0`
- **Known Cached Devices in SQLite (`device_state` / `registry_cache`)**:
  - `TDBD242100623` (IP: `192.168.31.188`, lastSeen: `2026-12-02T08:06:19.635Z`)
  - `TDDB250600919` (IP: `127.0.0.1`, lastSeen: `2026-11-27T10:22:54.048Z`)
- **SQLite Database Path**: `C:\Users\DELL\Desktop\Man and Machine\ManAndMachine-ADMS-Bridge\data\bridge.sqlite` (directory is owned by the Windows Service / `SYSTEM` account; requires an **Administrator** PowerShell prompt to modify).
- **Environment Config**: `ALLOWED_DEVICE_SERIALS=` (empty), `ALLOWED_DEVICE_IPS=` (empty) — so the bridge relies on cloud `registry_cache` synced from MongoDB `biometricdevices`.

---

## 2. Clean Local Windows ADMS Bridge Storage (Manual Elevated Steps)

Because `ManAndMachineADMSBridge` runs as a Windows Service with restricted permissions on `data/`, run the following in an **Administrator PowerShell** window:

```powershell
# 1. Stop the Windows ADMS Bridge service
Stop-Service -Name "ManAndMachineADMSBridge" -Force

# 2. Navigate to the bridge data directory
cd "C:\Users\DELL\Desktop\Man and Machine\ManAndMachine-ADMS-Bridge"

# 3. (Optional) Move existing SQLite files to a backup folder instead of deleting
New-Item -ItemType Directory -Force -Path ".\data-backup-pre-reset" | Out-Null
Move-Item -Path ".\data\bridge.sqlite*" -Destination ".\data-backup-pre-reset\" -Force -ErrorAction SilentlyContinue

# 4. (Optional) Archive old bridge logs
New-Item -ItemType Directory -Force -Path ".\logs-backup-pre-reset" | Out-Null
Move-Item -Path ".\logs\bridge-*.log" -Destination ".\logs-backup-pre-reset\" -Force -ErrorAction SilentlyContinue

# 5. Start the Windows ADMS Bridge service (it will create a fresh empty bridge.sqlite)
Start-Service -Name "ManAndMachineADMSBridge"

# 6. Verify clean state
npm run status
```

Expected output after cleanup:
- `Queue : pending=0, processing=0, delivered=0, failed=0`
- `Devices : none seen yet`

---

## 3. Physical Biometric Hardware (eSSL / ZKTeco) Procedure

> **Important**: No automatic factory reset, device deletion, or face template deletion commands were sent to any physical biometric device.

1. **Before Re-Registering in GymOS**:
   - After the MongoDB reset, `biometricdevices` and `bridgeregistrations` are empty.
   - Any previously connected device (`TDBD242100623`, etc.) attempting to push to `/iclock/cdata` will be rejected by the backend (`device not registered`) and will not populate MongoDB.
   - However, if a physical device has **un-pushed offline attendance logs** stored in its internal flash memory, it may attempt to re-upload them as soon as you re-register its serial number in GymOS.
2. **Preventing Historical Punch Replay**:
   - On the physical device menu (or via eSSL/ZKTeco admin menu):
     - Clear old **Attendance Logs (`AttLog`)** on the device if you do not want historical test punches re-ingested when the serial number is re-registered.
     - Optionally clear old **Test Users / PINs** on the device if you want to test fresh enrollment from PIN `1` / `101` onward, or keep existing physical templates if you only want to test re-mapping.
   - Confirm the device **ADMS / Cloud Server** setting still points to your local Windows ADMS Bridge IP (`<Windows-PC-LAN-IP>:8081`).
3. **Re-Registration During Manual Testing**:
   - Register your gym, create a branch, and register the biometric device serial number (`TDBD242100623`) in the Gym Admin / Platform Biometric Fleet UI.
   - Pair/verify the ADMS Bridge so `registry_cache` syncs the newly registered serial number.
   - Perform fresh member enrollment and check-in/check-out tests.
