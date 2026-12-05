# Biometric Device Setup Implementation

## Overview
Redesigned biometric device registration from a single technical form into a guided 3-step setup wizard integrated with GymOS Connect, backed by secure pending-device observation, subscription limit enforcement, and removal of legacy hardcoded eSSL/X2008 defaults.

## Changed Files
### Backend
- [BiometricDevice.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/models/BiometricDevice.js): Removed hardcoded `eSSL`/`X2008` defaults; added `bridgeId`, `registrationSource`, `isVerified`, `verifiedAt`.
- [PendingBiometricDevice.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/models/PendingBiometricDevice.js): Short-lived (30-min TTL) pending device observation model scoped to `tenantId`, `branchId`, `bridgeId`.
- [biometricDeviceService.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/services/biometricDeviceService.js): Removed hardcoded `eSSL`/`X2008` defaults; added `bridgeId` validation and linking in `registerDevice`.
- [biometricSetupService.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/services/biometricSetupService.js): Orchestrates `getSetupContext`, `recordPendingDeviceObservation`, `listPendingDevices`, `dismissPendingDevice`, `registerDeviceAssisted`, and `verifyDeviceSetup`.
- [biometricController.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/controllers/biometricController.js) & [biometricRoutes.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/routes/biometricRoutes.js): Exposed `/setup-context`, `/pending-devices`, `/devices/register-assisted`, and `/devices/:id/verify-setup`.
- [bridgeRoutes.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/routes/bridgeRoutes.js) & [bridgeService.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/services/bridgeService.js): Added `POST /api/bridge/pending-devices`, subscription limit enforcement on `POST /api/bridge/devices`, removed hardcoded `eSSL`/`X2008` defaults, and added `pendingSetups` visibility to `getPlatformFleetOverview`.
- [biometricDeviceSetup.test.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/src/testing/biometricDeviceSetup.test.js) & [package.json](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/backend/package.json): Added `npm --prefix backend run test:biometric-setup`.

### Frontend & GymOS Connect
- [biometricService.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/frontend/src/services/biometricService.js): Added setup context, pending device, assisted registration, and verification API methods.
- [BiometricDeviceSetupWizard.jsx](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/frontend/src/components/Admin/BiometricDeviceSetupWizard.jsx): Guided 3-step light-mode SaaS wizard.
- [BiometricDevices.jsx](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/frontend/src/pages/Admin/BiometricDevices.jsx): Wired `BiometricDeviceSetupWizard`, removed hardcoded placeholders (`TDBD242100623`, `00:17:51:10:4b:13`), and replaced the `Grp=0 / Grp=1` checkbox with a separate Membership-based door access notice.
- [renderClient.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/gymos-connect/bridge/src/cloud/renderClient.js), [requestHandler.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/gymos-connect/bridge/src/adms/requestHandler.js), and [app.js](file:///c:/Users/DELL/Desktop/Man%20and%20Machine/gymos-connect/electron/renderer/app.js): Added rate-limited pending device observation reporting and desktop Devices tab display.
