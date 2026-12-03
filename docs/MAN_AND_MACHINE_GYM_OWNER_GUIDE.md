# MAN & MACHINE — GYM OWNER & ADMIN GUIDE

Welcome to Man & Machine. This guide explains how gym owners and branch managers run daily gym operations safely.

---

## 1. Initial Gym Onboarding

1. Register at `/signup` or `/register-gym`: choose a SaaS plan (`Starter`, `Pro`, `Enterprise`), enter business & owner details, and complete payment/trial activation.
2. Sign in at `/login` and follow `/admin/onboarding` to configure branches, membership plans, tax/receipt settings, and staff accounts.
3. **Security Recommendation**: Enable Two-Factor Authentication (TOTP MFA) for Owner and Admin accounts and keep backup recovery codes offline.

---

## 2. Managing Staff, Roles & Branches

- **Role Segmentation**:
  - `GYM_OWNER` / `ADMIN` / `GYM_ADMIN`: Full gym administration (subject to plan entitlements; `roles.manage` and `subscription.manage` reserved for Owner/Admin).
  - `BRANCH_MANAGER` / `RECEPTIONIST` / `ACCOUNTANT`: Granular permissions enforced across admin and finance endpoints (`members.*`, `memberships.*`, `payments.*`, `expenses.*`, `reports.view_financial`, `branches.manage`).
  - `TRAINER`: Signs into `/trainer/dashboard` to manage assigned members, workouts, sessions, and progress.
  - `EMPLOYEE`: Admin-managed non-trainer staff directory (`/admin/employees`) with biometric attendance; does not access `/trainer/*`.
  - `CLIENT`: Member self-service portal (`/client/dashboard`) for membership status, attendance, workouts, payments, and biometric consent/status.

---

## 3. Member Lifecycle, Billing & Financial Integrity

1. **Create Member & Membership**: Enroll walk-in or portal members under a branch; client IDs generate monotonically per tenant (`ClientSequence`).
2. **Collect Invoice Payments**: Recording payment triggers transactional receipt generation, immutable financial audit logging, and automatic `PAYMENT_CONFIRMED` outbox notification queueing. Idempotency keys prevent double-charging on slow connections.
3. **Refunds, Cash Approvals & Expenses**: Only roles with `payments.refund`, `payments.approve`, or `expenses.*` permissions can approve cash transactions, issue refunds, or adjust expenses.

---

## 4. Subscription Plans & Billing (`/admin/settings/billing`)

- View active plan limits (`branches`, `members`, `trainers`, `employees`, `biometricDevices`) and current usage counters.
- Download GST-formatted SaaS invoices, upgrade/renew plans, or open support tickets at `/admin/support` without losing member data if a renewal lapses.
