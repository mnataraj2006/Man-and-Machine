# Man & Machine — Database Relationships & ER Architecture

Generated from commit `9579f29de310253e66089af2dec09c4af5ab9272` (`main`).

## 1. Entity Relationship Diagram (Mermaid)

```mermaid
erDiagram
    Tenant ||--o{ Branch : "owns (1:N)"
    Tenant ||--o{ User : "employs/registers (1:N)"
    Tenant ||--o| SaasSubscription : "subscribes (1:1 active)"
    Tenant ||--o{ SaasPayment : "pays platform (1:N)"
    Tenant ||--o{ SaasInvoice : "billed (1:N)"
    Tenant ||--o{ ClientProfile : "owns members (1:N)"
    Tenant ||--o{ Employee : "employs staff (1:N)"
    Tenant ||--o{ TrainerProfile : "registers trainers (1:N)"
    Tenant ||--o{ MembershipPlan : "defines plans (1:N)"
    Tenant ||--o{ BiometricDevice : "owns devices (1:N)"
    Tenant ||--o{ BridgeRegistration : "registers bridges (1:N)"
    Tenant ||--o{ FinanceConfig : "configures (1:1)"
    Tenant ||--o{ FinanceCounter : "sequences (1:N)"
    Tenant ||--o{ SupportTicket : "opens (1:N)"

    SaasPlan ||--o{ SaasSubscription : "governs (1:N)"
    SaasSubscription ||--o{ SaasPayment : "generates (1:N)"
    SaasSubscription ||--o{ SaasInvoice : "invoices (1:N)"
    SaasPayment ||--o| SaasInvoice : "settles (1:1)"
    PendingGymRegistration ||--o| Tenant : "provisions (1:1)"

    Branch ||--o{ User : "assigns primary (1:N)"
    Branch ||--o{ ClientProfile : "hosts (1:N)"
    Branch ||--o{ Membership : "scopes (1:N)"
    Branch ||--o{ Payment : "collects (1:N)"
    Branch ||--o{ Invoice : "issues (1:N)"
    Branch ||--o{ Expense : "incurs (1:N)"
    Branch ||--o{ Attendance : "records (1:N)"
    Branch ||--o{ BiometricDevice : "installs (1:N)"
    Branch ||--o{ AccessController : "controls (1:N)"

    User ||--o| ClientProfile : "activates login (1:0..1)"
    User ||--o| TrainerProfile : "links trainer (1:0..1)"
    User ||--o| Employee : "links staff (1:0..1)"
    User ||--o{ WorkoutPlan : "authors/assigned (1:N)"
    User ||--o{ ProgressRecord : "tracks (1:N)"
    User ||--o{ Notification : "receives (1:N)"

    ClientProfile ||--o{ Membership : "holds (1:N)"
    MembershipPlan ||--o{ Membership : "templates (1:N)"
    Membership ||--o{ Payment : "paid by (1:N)"
    Membership ||--o{ Invoice : "billed by (1:N)"
    Invoice ||--o{ Payment : "settled by (1:N)"

    ClientProfile ||--o{ Attendance : "logs check-in (1:N)"
    ClientProfile ||--o| BiometricConsent : "grants (1:0..1)"
    ClientProfile ||--o{ BiometricEnrollment : "enrolled (1:N)"
    ClientProfile ||--o{ BiometricUserMapping : "mapped PIN (1:N)"

    BiometricDevice ||--o{ BiometricUserMapping : "stores PINs (1:N)"
    BiometricDevice ||--o{ BiometricDeviceCommand : "executes (1:N)"
    BiometricDevice ||--o{ BiometricDeviceLog : "emits (1:N)"
    BiometricDevice ||--o{ BiometricDeviceSyncJob : "runs sync (1:N)"
    BiometricDevice ||--o{ Attendance : "captures (1:N)"

    SQLITE_outbox_events }o--|| BiometricDevice : "device_serial -> serialNumber (logical)"
    SQLITE_device_state ||--|| BiometricDevice : "device_serial -> serialNumber (logical)"
    SQLITE_registry_cache }o--|| BiometricDevice : "serial_number -> serialNumber (logical)"
```

## 2. Relationship Enforcement Matrix

| Parent Entity | Child Entity | Cardinality | Foreign Key(s) | Enforced By | Notes |
|---|---|---|---|---|---|
| `Tenant` | `Branch` | `1:N` | `Branch.tenantId` | `tenantContext.assertSameTenant` + `saasUsageEntitlementService` | `tenantPlugin` sets `default: null` |
| `Tenant` | `SaasSubscription` | `1:1` (active) | `SaasSubscription.tenantId`, `Tenant.subscriptionRef.subscriptionId` | `saasSubscriptionService` | Duplicated cache in `Tenant.subscriptionRef` |
| `SaasPlan` | `SaasSubscription` | `1:N` | `SaasSubscription.planId` | `saasSubscriptionService` | Authoritative SaaS plan link |
| `User` | `ClientProfile` | `1:0..1` | `ClientProfile.userId` | Partial unique index (`{ userId: { $type: 'objectId' } }`) | Walk-ins have `userId: null` |
| `ClientProfile` | `Membership` | `1:N` | `Membership.clientProfileId`, `Membership.userId` | Application code (`adminController`, `membershipSync`) | Dual FK (`clientProfileId` + `userId`) |
| `MembershipPlan` | `Membership` | `1:N` | `Membership.planId` | Application code | Pricing snapshot copied onto `Membership` |
| `Membership` | `Payment` | `1:N` | `Payment.membershipId` | Application code (`adminController`, `financeService`) | Nullable for ad-hoc payments |
| `Invoice` | `Payment` | `1:N` | `Payment.invoiceId`, `Invoice.paymentId` | Application code (`financeController`, `financeService`) | Bidirectional ref; no DB transaction in `financeService` |
| `BiometricDevice` | `BiometricUserMapping` | `1:N` | `BiometricUserMapping.deviceId` | Compound unique index `{ deviceId: 1, biometricUserId: 1 }` | Enforced at DB level |
| `ClientProfile` | `BiometricEnrollment` | `1:N` (1 per branch) | `BiometricEnrollment.clientProfileId`, `branchId` | Schema declares unique `{ clientProfileId, branchId }`, **DB index is non-unique** | Index drift P0 |
| `BiometricDevice` | `SQLite outbox_events` | `1:N` (logical) | `outbox_events.device_serial` -> `serialNumber` | Bridge `deviceRegistry` + cloud `/api/biometric/adms` | Cross-database logical link |
