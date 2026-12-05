# GymOS Connect Device Integration Results

- **Bridge Pending Discovery**: `requestHandler.js` and `renderClient.js` report unknown ADMS serials to `POST /api/bridge/pending-devices` (rate-limited, 15s cooldown) while preserving `403` rejection for unapproved hardware.
- **Desktop Synchronization**: `GET /api/bridge/devices` returns both `devices` and `pendingDevices`, rendered in `gymos-connect/electron/renderer/app.js` with legacy `X2008` / `TDBD242100623` placeholders removed.
- **GymOS Connect Tests**: `npm --prefix gymos-connect test` passed `4/4` unit tests.
