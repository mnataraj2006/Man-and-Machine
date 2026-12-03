# Man & Machine — Phase 8 Biometric Migration Requirements

1. **MongoDB**: Ensure `20261202_01_biometric_tenant_serial_index` and `20261203_04_biometric_enrollment_partial_unique` are executed via `migrationRunner.js --apply --confirm-production` after backup and explicit owner approval.
2. **SQLite (`ManAndMachine-ADMS-Bridge/src/storage/database.js`)**: Versioned migration `v1_registry_tenant_id` automatically adds `tenant_id` to `registry_cache` on startup without modifying `outbox_events` or `device_state`.
3. **Preservation**: Existing `BiometricDevice.serialNumber`, `BiometricUserMapping.biometricUserId` (PINs), `BiometricEnrollment`, and `Attendance` history remain untouched.
