# GymOS SaaS Commercial Policy Approval Sheet

The following commercial policy decisions require explicit Product / Platform Owner sign-off before controlled production release. No unapproved commercial terms have been silently activated.

| # | Policy Area | Proposed Decision | Interim Safe Behavior | Customer / Billing Impact | Approval |
|---|---|---|---|---|---|
| 1 | **Full Refund Coverage** | Recalculate subscription coverage on full refund without removing valid separately paid coverage. | Refunds require Platform Owner review; captured payments do not auto-delete historical records. | Prevents accidental loss of prepaid days. | ☐ Pending |
| 2 | **Upgrade Proration** | Credit unused pro-rata value of the current billing period toward immediate upgrades. | Upgrades require verified payment; no free `SCHEDULED` upgrade bypass allowed. | Fair billing for mid-cycle upgrades. | ☐ Pending |
| 3 | **Biometric Device 1:1 Replacement** | Allow replacing an active device 1:1 without consuming an extra quota slot; replacing a disabled device enforces `biometricDevices` quota. | **Implemented & verified** in `replaceDevice()`. | Hardware swaps never penalize valid customers; prevents disabled-slot bypass. | ☐ Pending |
| 4 | **Admin Seat Definition (`maxAdmins`)** | Count active accounts in roles `['ADMIN', 'GYM_OWNER', 'GYM_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST']`. Existing accounts are never deleted on downgrade. | **Implemented & verified** on reactivation & role promotion. | Clear, predictable admin licensing. | ☐ Pending |
| 5 | **Legacy `ADMS_SHARED_SECRET` Retirement** | Retire global shared ADMS secret only after all physical bridges migrate to individual per-bridge credentials. | Global secret remains active solely for unmigrated legacy devices; new bridges use per-bridge tokens. | Zero downtime for existing gyms during hardware migration. | ☐ Pending |
| 6 | **Public Platform Statistics** | Expose only explicitly approved aggregate marketing metrics publicly; never expose tenant-specific counts or revenue details. | Unauthenticated public endpoints restricted from internal telemetry. | Protects competitive and tenant privacy. | ☐ Pending |
