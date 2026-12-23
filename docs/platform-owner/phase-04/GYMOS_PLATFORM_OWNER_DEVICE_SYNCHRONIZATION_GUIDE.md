# GymOS — Device Synchronization & Enrollment Reconciliation Guide (Phase 4C)

`getEnrollmentReconciliation()` performs a strictly read-only, privacy-preserving scan (`rawTemplatesExposed: false`):
- Counts unverified existing enrollments (`DETECTED_UNVERIFIED`, `AWAITING_VERIFICATION_SCAN`).
- Detects duplicate `biometricUserId` PIN conflicts on the same tenant/device without modifying or deleting any user PINs (preserving alphanumeric and leading-zero PINs).

API endpoint: `GET /api/platform/phase4/enrollments/reconciliation` (`VIEW_DEVICES`).
