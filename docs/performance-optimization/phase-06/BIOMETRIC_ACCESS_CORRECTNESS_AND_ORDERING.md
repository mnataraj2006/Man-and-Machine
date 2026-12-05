# Biometric Access Correctness & Ordering

- `SYNC_CLIENT_ACCESS` compares the job payload version against `BiometricEnrollment.permissionVersion`.
- Stale commands are rejected with `STALE_PERMISSION_VERSION`, preventing out-of-order overwrites of newer revoke/grant states.
