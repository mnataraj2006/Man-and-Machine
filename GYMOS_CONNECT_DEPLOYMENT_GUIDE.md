# GymOS Connect — Deployment & Distribution Guide

## 1. Preparing Source Changes for Production
1. Review `git status` and ensure **no** database backups (`backend/backups/`), `.env` files, or large installer binaries (`gymos-connect/dist/`) are staged.
2. Commit and push the updated `backend/` and `frontend/` source changes to GitHub (`origin`: `mnataraj2006/Man-and-Machine`):
   - Startup & SaaS plan auto-seed hardening (`server.js`, `saasSubscriptionService.js`)
   - GymOS Connect pairing & bridge APIs (`BridgePairingCode.js`, `BridgeRegistration.js`, `bridgeService.js`, `bridgeController.js`, `bridgeRoutes.js`, `biometricRoutes.js`)
   - Gym Admin & Platform Super Admin UI updates (`BridgeManagerPanel.jsx`, `PlatformDevicesView.jsx`, `biometricService.js`)

## 2. Hosting `GymOS-Connect-Setup.exe` (Do Not Commit 97 MB Binary to Git)
Because `gymos-connect/dist/GymOS-Connect-Setup.exe` (`97,280,962` bytes) is unsigned for internal testing:
1. Create a **Draft / Pre-release** (or internal release) on your private GitHub repository (`v2.0.0-internal`), or upload to a private S3/R2 bucket.
2. Attach:
   - `GymOS-Connect-Setup.exe` (SHA-256: `79787142B6B39E857FC60D9B6D411D9C31EB2BB1AB453B3EC2F9FDF5E4851C4D`)
   - `GymOS-Connect-User-Manual.pdf`
   - `GymOS-Connect-Quick-Start.pdf`
3. Copy the asset download URL into Render environment variable `GYMOS_CONNECT_DOWNLOAD_URL` (along with `GYMOS_CONNECT_INSTALLER_SHA256` and `GYMOS_CONNECT_INSTALLER_SIZE_BYTES`).
   - *Note:* If your GitHub repository is **private**, unauthenticated browser clicks to a GitHub release asset URL will prompt for GitHub login unless hosted via a signed S3/R2 URL or served directly. For local/direct testing, you can also run `GymOS-Connect-Setup.exe` directly from `C:\Users\DELL\Desktop\Man and Machine\gymos-connect\dist\GymOS-Connect-Setup.exe`.

## 3. Resuming Render & Deploying Frontend
1. Resume `man-and-machine-api` (`srv-dc6k33sipgvc73d7iit0`) in Render and trigger a deploy of the latest commit.
2. Confirm `GET https://man-and-machine-2we2.onrender.com/api/health/ready` returns `200 OK` (`database: "CONNECTED"`).
3. Deploy `frontend/` to Vercel (auto-deploys on push to main/staging) and verify `https://man-and-machine-2we2.onrender.com/api/billing/plans` returns `plans: []` (`0` plans).
