# Man & Machine — Supported Biometric Device & Bridge Setup Guide

## Supported Models
- **eSSL X2008** (Hardware-verified: ADMS Push, Face + Fingerprint + Card, Access Control Group 1/0)
- **eSSL K30** (ADMS Push, Fingerprint + Card, attendance-only)
- **eSSL K90 Pro** (ADMS Push, Fingerprint + Card, attendance-only)
- **ZKTeco SpeedFace-V5L** (ADMS Push, Face + Fingerprint + Card)
- **ZKTeco MB460** (ADMS Push, Face + Fingerprint + Card, attendance-only)

*(Do not assume compatibility with unlisted models without ADMS verification.)*

## Guided Setup Steps
1. Open **Biometric Devices → ADMS Bridge Manager**, register a bridge for your branch, and copy the one-time `mmb_...` credential.
2. Download the **Setup Bundle** (`.env.<bridgeId>`) and install `ManAndMachine-ADMS-Bridge` on the reception Windows PC via `Install-ManAndMachineBridge.bat` (Run as Administrator).
3. Open **Biometric Devices → Guided Setup Wizard** and follow the 8-step model-specific guide:
   - Select Branch → Enter Device Name, Manufacturer, Model, Serial Number → Select `BRIDGE_ADMS` → Configure terminal ADMS Server IP & Port (`8081`) → Verify Communication → Sync Users → Run Diagnostics → Activate Device.
4. For physical enrollment, create the device user first, then enroll face/fingerprint on the terminal and verify completion.
