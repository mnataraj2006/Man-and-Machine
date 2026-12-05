# Frontend Performance Audit

## Real Browser Baseline (Playwright Chromium `1440x900`)

| Route | Route Load (ms) | TTFB (ms) | DOMContentLoaded (ms) | FCP (ms) | DOM Nodes | Transfer (bytes) |
|---|---:|---:|---:|---:|---:|---:|


## Top Production Build Assets (`frontend/dist/assets`)

| Asset | Size (KB) |
|---|---:|
| `index-xBlTt7Rr.js` | 364.62 |
| `PlatformControlCenter-Choi9YQ-.js` | 287.93 |
| `BiometricDevices-OPmotmgJ.js` | 157.99 |
| `Clients-U1oYPl1v.js` | 142.52 |
| `index-BP0PHoyK.css` | 113.49 |
| `LandingPage-CFPgD41K.js` | 77.46 |
| `RegisterGym-DJv6Y_9J.js` | 66.47 |
| `Trainers-Dmf2nSKg.js` | 59.71 |
| `MembershipPlans-CuSA9AYT.js` | 58.19 |
| `SmsSettings-BFh9e3D0.js` | 46.1 |

> Note: LCP, INP, and CLS were not instrumented in the headless script (`null` in `frontend_performance_baseline.json`).
