# Legacy ADMS Bridge to GymOS Connect Migration Guide

## 1. Inspected Current State on This Computer
- **Legacy Service Name**: `ManAndMachineADMSBridge` (`Man and Machine ADMS Bridge`)
- **Current Status**: `Stopped` (`StartType: Automatic`)
- **Legacy Location**: `C:\Users\DELL\Desktop\Man and Machine\ManAndMachine-ADMS-Bridge\`
- **Legacy SQLite Storage**: `ManAndMachine-ADMS-Bridge\data\bridge.sqlite` (`SYSTEM`-owned directory; previously showed `pending=0, processing=0, delivered=175, failed=0` before being stopped)
- **Port `8081` Usage**: Currently **free** (no process listening on `:8081`)
- **New GymOS Connect Service**: `GymOSConnectBridge` (installs to `Program Files\GymOS Connect`, runtime data in `C:\ProgramData\GymOS Connect\`)

---

## 2. Safe Migration Procedure (Run in Administrator PowerShell)

> **Important:** Never run `ManAndMachineADMSBridge` and `GymOSConnectBridge` at the same time — both listen on TCP port `8081`.

```powershell
# 1. Verify legacy service is stopped and check for any unsynchronized events
Stop-Service -Name "ManAndMachineADMSBridge" -Force -ErrorAction SilentlyContinue
cd "C:\Users\DELL\Desktop\Man and Machine\ManAndMachine-ADMS-Bridge"
npm run queue

# 2. If Pending = 0, disable and remove the legacy service so it cannot auto-start on reboot
Set-Service -Name "ManAndMachineADMSBridge" -StartupType Disabled
.\installer\ManAndMachine-ADMS-Bridge.exe uninstall

# 3. Archive (do NOT delete yet) legacy SQLite & logs for safekeeping
New-Item -ItemType Directory -Force -Path ".\legacy-archive" | Out-Null
Move-Item -Path ".\data\bridge.sqlite*" -Destination ".\legacy-archive\" -Force -ErrorAction SilentlyContinue
Move-Item -Path ".\logs\bridge-*.log" -Destination ".\legacy-archive\" -Force -ErrorAction SilentlyContinue

# 4. Remove old firewall rule if present
netsh advfirewall firewall delete rule name="ManAndMachine ADMS Bridge"
```

Once `ManAndMachineADMSBridge` is disabled/uninstalled and port `8081` is free, run `GymOS-Connect-Setup.exe`.
