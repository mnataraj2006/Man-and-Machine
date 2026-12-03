# Man & Machine — Phase 2 Index Migration Matrix

| # | Collection | Previous Index | Previous Unique | Required Index | Required Unique | Partial Filter | Business Scope | Migration Action |
|---|---|---|---|---|---|---|---|---|
| 1 | `branches` | `city_1` / `{ tenantId: 1, city: 1 }` | `true` | `{ tenantId: 1, branchCode: 1 }` + non-unique `{ tenantId: 1, city: 1 }` | `true` (`branchCode`) | `{ branchCode: { $type: 'string', $gt: '' } }` | Tenant-scoped branch code | Backfill `branchCode`, create compound unique, drop legacy `city_1` / `tenantId_1_city_1` |
| 2 | `clientprofiles` | `clientId_1` | `true` | `{ tenantId: 1, clientId: 1 }` | `true` | `{ clientId: { $type: 'string' } }` | Tenant-scoped member ID | Verify compound unique, drop `clientId_1` |
| 3 | `employees` | `employeeId_1` | `true` | `{ tenantId: 1, employeeId: 1 }` | `true` | `{ employeeId: { $type: 'string' } }` | Tenant-scoped employee ID | Verify compound unique, drop `employeeId_1` |
| 4 | `invoices` | `invoiceNumber_1` | `true` | `{ tenantId: 1, invoiceNumber: 1 }` | `true` | `{ invoiceNumber: { $type: 'string' } }` | Tenant-scoped invoice number | Verify compound unique, drop `invoiceNumber_1` |
| 5 | `payments` | `receiptNumber_1` | `true` | `{ tenantId: 1, receiptNumber: 1 }` | `true` | `{ receiptNumber: { $type: 'string' } }` | Tenant-scoped receipt number | Verify compound unique, drop `receiptNumber_1` |
| 6 | `expenses` | `expenseNumber_1` | `true` | `{ tenantId: 1, expenseNumber: 1 }` | `true` | `{ expenseNumber: { $type: 'string' } }` | Tenant-scoped expense number | Verify compound unique, drop `expenseNumber_1` |
| 7 | `exercises` | `name_1` | `true` | `{ tenantId: 1, name: 1 }` | `true` | None | Tenant-scoped exercise name | Verify compound unique, drop `name_1` |
| 8 | `financeconfigs` | `key_1` | `true` | `{ tenantId: 1, key: 1 }` | `true` | None | Tenant-scoped finance config | Verify compound unique, drop `key_1` |
| 9 | `financecounters` | `key_1` | `true` | `{ tenantId: 1, key: 1 }` | `true` | None | Tenant-scoped finance counter | Verify compound unique, drop `key_1` |
| 10 | `smssettings` | `scopeKey_1` | `true` | `{ tenantId: 1, scopeKey: 1 }` | `true` | None | Tenant-scoped SMS settings | Verify compound unique, drop `scopeKey_1` |
| 11 | `whatsappautomations` | `key_1` | `true` | `{ tenantId: 1, key: 1 }` | `true` | None | Tenant-scoped WA automation | Verify compound unique, drop `key_1` |
| 12 | `whatsapptemplates` | `name_1_language_1` | `true` | `{ tenantId: 1, name: 1, language: 1 }` | `true` | None | Tenant-scoped WA template | Verify compound unique, drop `name_1_language_1` |
| 13 | `admsbridgestates` | `bridgeId_1` | `true` | `bridgeId_1` | `true` | None | **Global** bridge security identity | **Retained** (do not drop) |
| 14 | `biometricenrollments` | `clientProfileId_1_branchId_1` | `false` | `{ clientProfileId: 1, branchId: 1 }`, `{ employeeId: 1, branchId: 1 }`, `{ trainerProfileId: 1, branchId: 1 }` | `true` | `{ <subjectField>: { $type: 'objectId' } }` | Per-subject per-branch enrollment | Deduplicate check, drop non-unique, create partial unique |
| 15 | `biometricdevices` | `serialNumber_1` | `true` (DB) / `false` (schema) | `{ serialNumber: 1 }` | `true` | None | Global physical device serial | Aligned schema `unique: true` |
