# GymOS Connect — Production Configuration

## 1. Existing Production Deployment Targets
- **Backend (Render)**: `https://man-and-machine-2we2.onrender.com` (`render.yaml`, `rootDir: backend`)
- **Database (MongoDB Atlas)**: `man_and_machine` (`MONGODB_DB_NAME=man_and_machine`)
- **Packaged Desktop Endpoint**: `DEFAULT_PRODUCTION_CLOUD_URL = "https://man-and-machine-2we2.onrender.com"` (embedded in `gymos-connect/bridge/src/config/credentialStore.js`)

---

## 2. Environment Variables Matrix

| Environment Variable | Purpose | Required? | Where Configured | Sensitive? | Existing Value Reusable? |
|---|---|---|---|---|---|
| `MONGODB_URI` | MongoDB Atlas connection string | **Yes** | Render Backend (`man-and-machine-api`) | **Yes** | Yes (already configured) |
| `MONGODB_DB_NAME` | Target DB name (`man_and_machine`) | **Yes** | `render.yaml` / Render Backend | No | Yes (`man_and_machine`) |
| `JWT_SECRET` | Signs platform/gym user JWTs | **Yes** | Render Backend | **Yes** | Yes (already configured) |
| `CLIENT_URL` / `FRONTEND_URL` | Allowed CORS origins & dashboard links | **Yes** | Render Backend | No | Yes (already configured) |
| `ADMS_SHARED_SECRET` | Legacy fallback ADMS secret (per-bridge `mmb_` tokens now primary) | Optional | Render Backend | **Yes** | Yes (keep existing) |
| `ENABLE_LEGACY_SEED_ADMIN` | Must remain unset/`false` in production so `admin@manandmachine.com` is never recreated | Optional | Render Backend | No | Omit / `false` |
| `AUTO_SEED_DEFAULT_SAAS_PLANS` | Must remain unset/`false` in production so default commercial plans are not auto-seeded | Optional | Render Backend | No | Omit / `false` |
| `GYMOS_CONNECT_DOWNLOAD_URL` | Direct URL to hosted `GymOS-Connect-Setup.exe` (e.g., private/internal GitHub Release asset or object storage) | **Yes** (for Render download) | Render Backend | No | New (set after uploading `.exe`) |
| `GYMOS_CONNECT_LATEST_VERSION` | Advertised GymOS Connect version (`2.0.0`) | Optional | Render Backend | No | New (`2.0.0`) |
| `GYMOS_CONNECT_INSTALLER_SHA256` | SHA-256 checksum shown in dashboard (`79787142B6B39E857FC60D9B6D411D9C31EB2BB1AB453B3EC2F9FDF5E4851C4D`) | Optional | Render Backend | No | New |
| `GYMOS_CONNECT_INSTALLER_SIZE_BYTES` | Exact byte size (`97280962`) | Optional | Render Backend | No | New (`97280962`) |
| `GYMOS_CONNECT_RELEASE_DATE` | Release date (`2026-12-05`) | Optional | Render Backend | No | New (`2026-12-05`) |
| `GYMOS_CONNECT_CODE_SIGNED` | Must remain `false`/unset until Authenticode certificate is applied | **Yes** (`false`) | Render Backend | No | New (`false`) |
| `VITE_API_URL` | Frontend API base URL (`https://man-and-machine-2we2.onrender.com/api`) | **Yes** | Frontend Hosting (Vercel) | No | Yes (already configured) |
