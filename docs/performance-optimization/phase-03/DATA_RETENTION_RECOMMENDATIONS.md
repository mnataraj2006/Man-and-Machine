# Data Retention Recommendations

- **TTL-safe**: `RevokedToken` (existing `expiresAt` TTL), `RateLimitBucket` (existing `expiresAt` TTL).
- **Permanent / Archive only**: `Payment`, `Invoice`, `Membership`, `Attendance`, `PlatformAuditLog`, `BiometricEventLog` (never auto-delete).
