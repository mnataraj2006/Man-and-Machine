# GymOS Connect — Biometric Regression Results

## Test Suites Executed
1. **Existing ADMS Bridge Suite (`npm --prefix ManAndMachine-ADMS-Bridge test`)**:
   - **25/25 PASSED** (`4494ms`)
   - Covers: `GET /iclock/cdata` handshake, `ATTLOG`/`OPERLOG` SQLite persistence, `GET /iclock/getrequest` & `.aspx`, `POST /iclock/devicecmd` & `.aspx`, `403` unregistered serial, `400` invalid serial, `403` unauthorized IP, duplicate retry deduplication, offline outage queueing & recovery, restart persistence, permanent `400` handling, `/health` & `/dashboard` & `/api/diagnostics` without secret exposure, dynamic serial registry sync, `x-device-ip` forwarding.
2. **Backend Safety Guard (`npm --prefix backend run test:safety`)**:
   - **PASS** (isolated replica-set fixture).
3. **Frontend Production Build (`npm --prefix frontend run build`)**:
   - **PASS** (verified after `BridgeManagerPanel.jsx` and `PlatformDevicesView.jsx` updates).

## Physical Hardware Status
- **No destructive hardware commands were sent** to physical eSSL X2008 terminals.
- Physical hardware acceptance testing on the gym LAN remains for manual verification after installing `GymOS-Connect-Setup.exe`.
