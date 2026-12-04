# Entitlement & Access Control Fixes (PAGE-001)

## Implemented Fixes
- **Backend**: Added per-feature `requireFeature(...)` middleware across `backend/src/routes/clientRoutes.js` (`WORKOUT_MANAGEMENT`, `ATTENDANCE_TRACKING`, `FITNESS_PROGRESS`, `MEMBERSHIP_MANAGEMENT`, `FINANCIAL_ANALYTICS`, `TRAINER_MANAGEMENT`, `BIOMETRIC_INTEGRATION`) and `backend/src/routes/trainerRoutes.js` (`TRAINER_MANAGEMENT`, `WORKOUT_MANAGEMENT`, `ATTENDANCE_TRACKING`, `FITNESS_PROGRESS`).
- **Frontend**: Added `gateClientIfMissing` and `gateTrainerIfMissing` in `frontend/src/App.jsx` and updated `frontend/src/components/Admin/FeatureUpgradeGate.jsx` to show non-admin portal guidance without an admin billing link.

## Verification
- API: Basic/restricted tenant client requesting `/api/client/biometric/status` returned `403` (`basicClientBiometricBlocked: true`).
- Browser: Direct navigation to `/client/biometric` without `BIOMETRIC_INTEGRATION` rendered `FeatureUpgradeGate` with `hidesAdminBillingButton: true`.
