# Biometric Device Discovery Capabilities

## Automatically Detected Fields (When Sent by ADMS Device)
- `serialNumber` (from ADMS `SN` query parameter)
- `localIp` (from bridge socket `remoteAddress`)
- `lastRequestPath` & `lastSeenAt`
- Optional metadata if provided: `manufacturer`, `model`, `firmwareVersion`, `macAddress` (displayed as `Not available` when omitted — never fabricated).

## Manually Required Fields
- **Assisted Mode**: Branch, GymOS Connect bridge, Device name, Device purpose (`CHECK_IN` or `CHECK_OUT`), and administrator confirmation of the detected serial number.
- **Manual Fallback**: Branch, Device name, Device purpose (`CHECK_IN` or `CHECK_OUT`), and Hardware Serial Number.

## Hardware-Dependent Limitations
- Not every ADMS terminal reports manufacturer, model, firmware, or MAC address in its initial handshake; such fields remain blank/`Not available` until reported or entered in Advanced configuration.
- Devices require ADMS server IP and port (`8081` default) to be configured on the machine before passive discovery can observe them.
