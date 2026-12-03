# Man & Machine — Phase 8 Biometric Architecture

## 1. Communication Architecture
```mermaid
flowchart LR
  Device["eSSL X2008 Biometric Device"] -->|"ADMS HTTP (/iclock/*)"| Bridge["Windows ADMS Bridge (SQLite WAL Outbox)"]
  Bridge -->|"HTTPS + x-adms-secret + Bridge Auth"| Cloud["Cloud Backend (/iclock/*)"]
  Cloud -->|"runWithSystemTenantContext"| DB["MongoDB (Attendance, BiometricEnrollment, BiometricDeviceCommand)"]
  Cloud -.->|"Queued Commands (/iclock/getrequest)"| Bridge
```

## 2. Core Guarantees
- **Direction Authority**: Entrance device = `CHECK_IN`, Exit device = `CHECK_OUT`. Genuine repeated scans are all preserved; transport replays are deduplicated by `event_uid`.
- **Identity Separation**: `ClientProfile` + `BiometricUserMapping` (`{ deviceId, biometricUserId }`) is independent of `User` password and physical face enrollment confirmation.
- **Emergency Egress**: Exit release hardware is independent of software membership eligibility or cloud connectivity.
- **SaaS Separation**: SaaS subscription expiry never automatically expires individual gym memberships or revokes physical access.
