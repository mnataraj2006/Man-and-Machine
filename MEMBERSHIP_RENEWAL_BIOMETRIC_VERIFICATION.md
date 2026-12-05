# Membership Renewal Biometric Verification

## Integration Architecture
- Reuses `evaluateClientMembershipEligibility` and `syncBiometricAccessForClient` (`membershipEligibilityService.js` + `biometricAccessControlService.js`).
- Preserves existing `BiometricEnrollment`, `biometricUserId` (PIN), and physical face/fingerprint templates.
- Never dispatches device commands before the financial renewal transaction commits.
- Never rolls back a valid financial renewal if a biometric device is offline.

## Honest Synchronization Statuses
- `ACCESS_UNCHANGED_ELIGIBLE`: Active member renewed in advance with confirmed device state — access remains uninterrupted without revoking/re-queuing.
- `SYNC_QUEUED_DEVICE_OFFLINE`: Expired member renewed while branch ADMS device is offline — command queued in `BiometricDeviceCommand` for delivery when device reconnects (`hardwareVerified: false`).
- `SYNC_IN_PROGRESS` / `SYNC_PENDING`: Commands queued; hardware lock acknowledgment pending.
- `SCHEDULED_FUTURE_START`: Future-dated renewal when currently inactive — no premature access granted.
- `SUSPENDED_RESTRICTED`: Suspended/frozen member — access remains denied despite renewal payment.
- `NOT_ENROLLED`: Member has no biometric enrollment yet.

## Verification Scope
- **Automated / Isolated Fixture Testing**: Verified `ACCESS_UNCHANGED_ELIGIBLE`, `SYNC_QUEUED_DEVICE_OFFLINE` (PIN `102` preserved, command queued in `BiometricDeviceCommand`), and `SUSPENDED_RESTRICTED` in `test:renewal`.
- **Physical Hardware Verification**: Not executed in this automated session; physical eSSL X2008 / GymOS Connect end-to-end verification remains pending manual testing by the user.
