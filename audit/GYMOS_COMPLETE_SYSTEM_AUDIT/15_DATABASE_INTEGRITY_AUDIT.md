# Database Integrity Audit

The schema index below lists declared relationships. Runtime database index installation is deployment-dependent because db.js disables autoIndex and autoCreate in production. Using the declared CMS index, normal initialization of a second tenant returned error 11000.

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| DB-001 | P1 | Website content singleton prevents independent tenant configuration | backend/src/models/WebsiteContent.js:92 |
| DB-002 | P1 | API startup seeds legacy branches without tenant ownership | backend/src/config/seedBranches.js:39 |

| Model | Referenced models |
|---|---|
| AccessControlEvent | AccessController, BiometricDevice, Branch, ClientProfile, User |
| AccessController | BiometricDevice, Branch |
| AdmsBridgeState | Tenant |
| Attendance | BiometricDevice, Branch, ClientProfile, Employee, Tenant, TrainerProfile, User |
| AttendanceNotification | Attendance, BiometricDevice, Branch, ClientProfile, Employee, User |
| BackupRecord |  |
| BiometricConsent | Branch, ClientProfile, User |
| BiometricDevice | BiometricDevice, Branch, Tenant, User |
| BiometricDeviceCommand | BiometricDevice, BiometricDeviceSyncJob, Branch, User |
| BiometricDeviceLog | BiometricDevice, Branch, User |
| BiometricDeviceSyncJob | BiometricDevice, BiometricDeviceCommand, BiometricEnrollment, Branch, ClientProfile, Employee, TrainerProfile, User |
| BiometricEnrollment | BiometricConsent, BiometricDevice, BiometricDeviceSyncJob, Branch, ClientProfile, Employee, TrainerProfile, User |
| BiometricPinSequence |  |
| BiometricUserMapping | BiometricDevice, Branch, ClientProfile, Employee, TrainerProfile, User |
| Branch | Tenant |
| BridgeRegistration | BiometricDevice, Branch, Tenant, User |
| ClientProfile | Branch, Tenant, User |
| ClientSequence | Tenant |
| CustomRole | User |
| DashboardConfiguration | Branch, Tenant, User |
| EmailLog | Branch, ClientProfile, User |
| EmailTemplate | User |
| Employee | BiometricDevice, Branch, Tenant, User |
| Enquiry | Branch, User |
| Exercise |  |
| Expense | Branch, User |
| FinanceConfig | Tenant, User |
| FinanceCounter | Tenant |
| IdempotencyRecord | Tenant, User |
| Invoice | Branch, ClientProfile, Membership, TrainerBooking, User |
| Membership | Branch, ClientProfile, MembershipPlan, Payment, User |
| MembershipPlan | Branch, User |
| MigrationRecord |  |
| Notification | User |
| OutboxEvent |  |
| Payment | Branch, ClientProfile, Invoice, Membership, User |
| PendingGymRegistration | Branch, SaasInvoice, SaasPlan, SaasSubscription, Tenant, User |
| PlatformAnnouncement | User |
| PlatformAuditLog | Tenant, User |
| PlatformSettings | User |
| PlatformSupportAccessSession | Tenant, User |
| ProgressRecord | User |
| RefundRecord | Invoice, Membership, Payment, User |
| RevokedToken | User |
| SaasBillingConfig |  |
| SaasFeature | User |
| SaasInvoice | SaasPayment, SaasSubscription, Tenant |
| SaasPayment | SaasInvoice, SaasPlan, SaasSubscription, Tenant, User |
| SaasPlan | SaasPlan, Tenant, User |
| SaasPlanVersion | SaasPlan, User |
| SaasSubscription | SaasPlan, Tenant, User |
| SaasWebhookEvent | Tenant |
| SchedulerLock |  |
| SmsLog | Branch, ClientProfile, User |
| SmsSettings | User |
| SmsTemplate | User |
| StaffInvitation | Branch, User |
| SupportTicket | Tenant, User |
| Tenant | SaasSubscription, User |
| TenantUsageCounter | Tenant |
| TrainerBooking | Branch, Payment, TrainingAppointment, User |
| TrainerNote | User |
| TrainerProfile | BiometricDevice, Branch, User |
| TrainingAppointment | Branch, User |
| User | Branch, CustomRole, Tenant |
| WebsiteContent | User |
| WebsiteMedia | User |
| WhatsAppAutomation | User |
| WhatsAppMessage | Branch, User, WhatsAppTemplate |
| WhatsAppTemplate | User |
| WorkoutPlan | Branch, User |
| WorkoutSession | User, WorkoutPlan |
