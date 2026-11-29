# Man & Machine — ADMS Bridge Migration & Recovery Guide

## 1. Moving the Bridge to a New Windows Computer

1. **On the OLD computer (as Administrator):**
   ```powershell
   cd ManAndMachine-ADMS-Bridge
   .\installer\export-migration.ps1
   ```
   - This **stops** the `ManAndMachineADMSBridge` service on the old PC so two bridges never process the same device simultaneously.
   - It creates a `migration-bundle-<timestamp>` folder containing `.env` and `migration-manifest.json`.
   - *(Optional)* Pass `-IncludeOutbox` only if there are undelivered `PENDING` events in SQLite; the script checkpoints the SQLite WAL before copying.
2. **Copy `ManAndMachine-ADMS-Bridge` + `migration-bundle-<timestamp>` to the NEW Windows PC.**
3. **On the NEW computer (as Administrator):**
   ```powershell
   .\installer\import-migration.ps1 -BundleDir .\migration-bundle-<timestamp>
   ```
   - Validates Node.js `>= 22.5.0`, imports `.env`, tests Render pairing (`GET /iclock/devices/allowed`), configures Windows Firewall (port `8081` Private/Domain only), hardens `.env`/`data/` ACLs, installs & starts the Windows Service, and creates Desktop shortcuts.
4. **Update the physical eSSL X2008:**
   - On the X2008 (`M/OK` → `Comm.` → `Cloud Server Setting`), update **Server Address** to the **new computer's LAN IP** shown by the installer (Port `8081`, HTTPS `OFF`).
   - Do **not** delete or reset users/templates on the X2008.
5. **Verify:**
   - Open `http://127.0.0.1:8081/dashboard` on the new PC and confirm **Render Backend: CONNECTED** and **Connected Biometric Devices** shows the X2008 heartbeat.
   - Delete the temporary `migration-bundle-*` folder once verified, and run `Uninstall-ManAndMachineBridge.bat` on the old PC.

## 2. Rollback & Recovery

- **Rollback to Old PC:** Stop `ManAndMachineADMSBridge` on the new PC (`Stop ADMS Bridge` shortcut), start it on the old PC (`Start ADMS Bridge` shortcut), and point X2008 **Server Address** back to the old PC's LAN IP.
- **Zero Data Loss:** Attendance history and device registrations live in MongoDB Atlas on Render, and any queued local punches remain safely in SQLite.
