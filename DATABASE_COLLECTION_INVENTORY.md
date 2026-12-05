# GymOS Database Collection Inventory

- **Target Database**: `man_and_machine` (MongoDB Atlas, host `ac-xm2pe1b-shard-00-01.oytly1c.mongodb.net`)
- **Generated At**: `2026-12-04T22:47:55.841Z`
- **Collections Inspected**: 66
- **Total Documents Before Reset**: 451
- **Estimated Documents to Delete**: 447
- **Estimated Documents Retained / Post-Reset**: 5

## Collection-by-Collection Inventory

| # | Collection | Category | Current Docs | Indexes | Policy | Est. Delete | Est. Retain | Purpose / Reason |
|---|---|---|---:|---:|---|---:|---:|---|
| 1 | `biometricdevicelogs` | Biometric & ADMS | 125 | 8 | `CLEAR_ALL` | 125 | 0 | Historical raw biometric device logs |
| 2 | `accesscontrolevents` | Biometric & ADMS | 0 | 10 | `CLEAR_ALL` | 0 | 0 | Historical access control events |
| 3 | `biometricdevicecommands` | Biometric & ADMS | 17 | 11 | `CLEAR_ALL` | 17 | 0 | Pending/historical device commands |
| 4 | `biometricdevicesyncjobs` | Biometric & ADMS | 5 | 13 | `CLEAR_ALL` | 5 | 0 | Device synchronization job history |
| 5 | `biometricenrollments` | Biometric & ADMS | 5 | 21 | `CLEAR_ALL` | 5 | 0 | Member/staff biometric enrollment records |
| 6 | `biometricconsents` | Biometric & ADMS | 3 | 7 | `CLEAR_ALL` | 3 | 0 | Member biometric consent records |
| 7 | `biometricusermappings` | Biometric & ADMS | 5 | 12 | `CLEAR_ALL` | 5 | 0 | Biometric PIN-to-user mappings |
| 8 | `biometricpinsequences` | Biometric & ADMS | 1 | 3 | `CLEAR_ALL` | 1 | 0 | Tenant biometric PIN counters (reset to clean state) |
| 9 | `admsbridgestates` | Biometric & ADMS | 1 | 4 | `CLEAR_ALL` | 1 | 0 | ADMS bridge heartbeat/sync states |
| 10 | `bridgeregistrations` | Biometric & ADMS | 0 | 8 | `CLEAR_ALL` | 0 | 0 | ADMS bridge registrations and pairings |
| 11 | `biometricdevices` | Biometric & ADMS | 1 | 10 | `CLEAR_ALL` | 1 | 0 | Registered biometric hardware devices |
| 12 | `accesscontrollers` | Biometric & ADMS | 0 | 8 | `CLEAR_ALL` | 0 | 0 | Registered physical access controllers |
| 13 | `attendancenotifications` | Attendance & Fitness | 16 | 12 | `CLEAR_ALL` | 16 | 0 | Historical attendance alerts |
| 14 | `attendances` | Attendance & Fitness | 18 | 24 | `CLEAR_ALL` | 18 | 0 | Historical check-in/check-out records |
| 15 | `workoutsessions` | Attendance & Fitness | 0 | 10 | `CLEAR_ALL` | 0 | 0 | Member workout session records |
| 16 | `workoutplans` | Attendance & Fitness | 0 | 10 | `CLEAR_ALL` | 0 | 0 | Trainer/member workout plans |
| 17 | `progressrecords` | Attendance & Fitness | 0 | 8 | `CLEAR_ALL` | 0 | 0 | Member body measurement & progress records |
| 18 | `exercises` | Attendance & Fitness | 11 | 7 | `CLEAR_ALL` | 11 | 0 | Tenant-scoped exercise catalog records |
| 19 | `trainernotes` | Attendance & Fitness | 0 | 7 | `CLEAR_ALL` | 0 | 0 | Trainer notes on members |
| 20 | `trainerbookings` | Attendance & Fitness | 1 | 13 | `CLEAR_ALL` | 1 | 0 | Personal training bookings |
| 21 | `trainingappointments` | Attendance & Fitness | 1 | 12 | `CLEAR_ALL` | 1 | 0 | Training appointments |
| 22 | `trainerprofiles` | Attendance & Fitness | 1 | 11 | `CLEAR_ALL` | 1 | 0 | Trainer profiles |
| 23 | `memberships` | Memberships & CRM | 4 | 14 | `CLEAR_ALL` | 4 | 0 | Member subscriptions & renewals |
| 24 | `membershipplans` | Memberships & CRM | 4 | 6 | `CLEAR_ALL` | 4 | 0 | Gym-level membership plans |
| 25 | `clientprofiles` | Memberships & CRM | 4 | 11 | `CLEAR_ALL` | 4 | 0 | Gym member/client profiles |
| 26 | `clientsequences` | Memberships & CRM | 1 | 1 | `CLEAR_ALL` | 1 | 0 | Gym member ID sequences |
| 27 | `employees` | Memberships & CRM | 1 | 13 | `CLEAR_ALL` | 1 | 0 | Gym staff & employee records |
| 28 | `enquiries` | Memberships & CRM | 0 | 6 | `CLEAR_ALL` | 0 | 0 | Gym leads & enquiries |
| 29 | `payments` | Gym Financials | 5 | 17 | `CLEAR_ALL` | 5 | 0 | Member payment transactions |
| 30 | `invoices` | Gym Financials | 5 | 18 | `CLEAR_ALL` | 5 | 0 | Member invoices |
| 31 | `expenses` | Gym Financials | 0 | 12 | `CLEAR_ALL` | 0 | 0 | Gym expense records |
| 32 | `financecounters` | Gym Financials | 7 | 4 | `CLEAR_ALL` | 7 | 0 | Tenant invoice/receipt numbering sequences |
| 33 | `financeconfigs` | Gym Financials | 1 | 4 | `CLEAR_ALL` | 1 | 0 | Tenant financial configurations |
| 34 | `notifications` | Communications | 10 | 8 | `CLEAR_ALL` | 10 | 0 | In-app notifications |
| 35 | `emaillogs` | Communications | 22 | 13 | `CLEAR_ALL` | 22 | 0 | Email delivery logs |
| 36 | `emailtemplates` | Communications | 45 | 6 | `CLEAR_ALL` | 45 | 0 | Tenant-scoped email templates |
| 37 | `smslogs` | Communications | 0 | 13 | `CLEAR_ALL` | 0 | 0 | SMS delivery logs |
| 38 | `smstemplates` | Communications | 45 | 6 | `CLEAR_ALL` | 45 | 0 | Tenant-scoped SMS templates |
| 39 | `smssettings` | Communications | 1 | 5 | `CLEAR_ALL` | 1 | 0 | Tenant SMS provider settings |
| 40 | `whatsappmessages` | Communications | 0 | 7 | `CLEAR_ALL` | 0 | 0 | WhatsApp message histories |
| 41 | `whatsapptemplates` | Communications | 0 | 6 | `CLEAR_ALL` | 0 | 0 | WhatsApp templates |
| 42 | `whatsappautomations` | Communications | 1 | 5 | `CLEAR_ALL` | 1 | 0 | Tenant WhatsApp automation rules |
| 43 | `websitecontents` | Tenant & CMS | 1 | 4 | `CLEAR_ALL` | 1 | 0 | Tenant website CMS content |
| 44 | `websitemedias` | Tenant & CMS | 4 | 10 | `CLEAR_ALL` | 4 | 0 | Tenant website media records |
| 45 | `dashboardconfigurations` | Tenant & CMS | 1 | 4 | `CLEAR_ALL` | 1 | 0 | Tenant dashboard configurations |
| 46 | `tenantusagecounters` | Tenant & CMS | 1 | 2 | `CLEAR_ALL` | 1 | 0 | Tenant quota & usage counters |
| 47 | `branches` | Tenant & CMS | 3 | 5 | `CLEAR_ALL` | 3 | 0 | Gym branches |
| 48 | `saaswebhookevents` | SaaS Billing & Plans | 0 | 6 | `CLEAR_ALL` | 0 | 0 | SaaS payment webhook events |
| 49 | `saaspayments` | SaaS Billing & Plans | 1 | 8 | `CLEAR_ALL` | 1 | 0 | SaaS subscription payment records |
| 50 | `saasinvoices` | SaaS Billing & Plans | 1 | 7 | `CLEAR_ALL` | 1 | 0 | SaaS platform invoices |
| 51 | `saassubscriptions` | SaaS Billing & Plans | 1 | 9 | `CLEAR_ALL` | 1 | 0 | Tenant SaaS subscriptions |
| 52 | `saasplans` | SaaS Billing & Plans | 4 | 4 | `CLEAR_ALL` | 4 | 0 | Commercial SaaS subscription plans |
| 53 | `saasfeatures` | SaaS Billing & Plans | 22 | 1 | `CLEAR_ALL` | 22 | 0 | Previous feature catalog DB records (technical catalog auto-syncs from source code) |
| 54 | `pendinggymregistrations` | SaaS Billing & Plans | 1 | 7 | `CLEAR_ALL` | 1 | 0 | Pending gym registrations |
| 55 | `supporttickets` | Platform Operations | 0 | 9 | `CLEAR_ALL` | 0 | 0 | Tenant support tickets |
| 56 | `platformannouncements` | Platform Operations | 0 | 10 | `CLEAR_ALL` | 0 | 0 | Platform announcements |
| 57 | `platformsupportaccesssessions` | Platform Operations | 0 | 5 | `CLEAR_ALL` | 0 | 0 | Support impersonation sessions |
| 58 | `backuprecords` | Platform Operations | 0 | 4 | `CLEAR_ALL` | 0 | 0 | Historical backup metadata records |
| 59 | `tenants` | Tenants | 1 | 4 | `CLEAR_ALL` | 1 | 0 | Registered gym tenants |
| 60 | `users` | Users & Auth | 7 | 9 | `RETAIN_SUPER_ADMIN_ONLY` | 6 | 1 | Retain ONLY verified PLATFORM_OWNER; delete all other users; increment tokenVersion to revoke old sessions |
| 61 | `revokedtokens` | Auth & Runtime | 10 | 4 | `CLEAR_ALL` | 10 | 0 | Expired/historical revoked JWT records |
| 62 | `ratelimitbuckets` | Auth & Runtime | 13 | 1 | `CLEAR_ALL` | 13 | 0 | Transient rate-limit buckets |
| 63 | `schedulerlocks` | Auth & Runtime | 3 | 3 | `CLEAR_ALL` | 3 | 0 | Scheduler lease locks |
| 64 | `platformsettings` | Platform Infrastructure | 1 | 2 | `RETAIN_PLATFORM_SETTINGS` | 0 | 1 | Retain PLATFORM_SETTINGS doc for platform startup & settings page; clear updatedBy |
| 65 | `saasbillingconfigs` | Platform Infrastructure | 2 | 2 | `RETAIN_AND_RESET_SAAS_BILLING_CONFIG` | 0 | 2 | Retain PLATFORM_SAAS_CONFIG & DEFAULT config docs; reset invoiceSequence to 0 |
| 66 | `platformauditlogs` | Platform Audit | 7 | 7 | `CLEAR_AND_LOG_RESET` | 7 | 1 | Clear historical audit records and write 1 administrative reset audit entry |

## Retained Records Justification

1. **`users` (1 document)**: Retains ONLY the verified `PLATFORM_OWNER` (`nataraj21@gmail.com`, `_id: 6b10e6f0bdbd5d56da525794`), preserving `_id`, password hash, role, permissions, status, and MFA fields, while incrementing `tokenVersion` (`1 -> 2`) to invalidate all existing sessions.
2. **`platformsettings` (1 document)**: Retains `PLATFORM_SETTINGS` essential platform branding, security policy, and default startup configuration (`updatedBy` cleared to `null`).
3. **`saasbillingconfigs` (2 documents)**: Retains `PLATFORM_SAAS_CONFIG` and `DEFAULT` essential SaaS billing configuration documents, resetting `invoiceSequence` to `0`.
4. **`platformauditlogs` (1 new document)**: Clears all 6 historical audit records and writes 1 minimal `PLATFORM_DATABASE_RESET` administrative audit entry.
