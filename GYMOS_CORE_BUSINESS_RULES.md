# GymOS — Authoritative Core Business Rules & Policy Decisions

## 1. Distinction Between SaaS Subscriptions and Gym Memberships

- **GymOS SaaS Subscription (`SaasSubscription`):** Purchased by a gym business (`Tenant`). Controls access to portal modules, APIs, biometric ingestion, Migration Center, exports, and resource quotas.
- **Gym Membership (`Membership`):** Purchased by an individual gym member (`ClientProfile` / `User`) from a specific gym branch. Controls facility access, trainer assignment, renewal, freeze/resume, and gym-level active-member quota usage.
- **Rule:** SaaS subscription expiration never alters or deletes individual gym member records or historical billing; it blocks new operations and device ingestion until renewed.

## 2. Active-Member Quota Policy

A tenant consumes **1** `activeMembers` slot per **unique** member who meets ALL of:
1. Member profile is NOT soft-deleted (`isDeleted !== true`, `status !== 'DELETED'`).
2. Holds at least one `Membership` with `status: 'ACTIVE'`.
3. `expiryDate > now`.
4. `reversal.isReversed !== true`.
5. `startDate` is null/absent OR `startDate <= IST endOfToday` (future-dated renewals do not consume an extra slot prematurely).

**States consuming 0 active slots:** `EXPIRED`, `INACTIVE`, `FROZEN`, `PAUSED`, `CANCELLED`, `PENDING`, `PENDING_PAYMENT`, `UPCOMING`, reversed memberships, deleted profiles, profiles with no membership.

**Multiple active memberships:** Deduplicated per unique `clientProfileId` (falling back to `userId` when `clientProfileId` is null). Renewing or upgrading an already-active member does **not** consume an additional slot.

## 3. SaaS Subscription Lifecycle Rules

- **Valid transitions:** `TRIALING -> ACTIVE|EXPIRED|CANCELLED|SUSPENDED|PAST_DUE`, `ACTIVE -> PAST_DUE|GRACE_PERIOD|CANCELLED|SUSPENDED|EXPIRED`, `PAST_DUE -> GRACE_PERIOD|ACTIVE|SUSPENDED|CANCELLED`, `GRACE_PERIOD -> ACTIVE|SUSPENDED|CANCELLED|EXPIRED`, `SUSPENDED -> ACTIVE|CANCELLED|EXPIRED`, `CANCELLED -> ACTIVE`, `EXPIRED -> ACTIVE`.
- **Real-time expiration:** `getTenantEntitlements` enforces expiration immediately past `trialEndDate`, `gracePeriodEnd`, or `cancelAtPeriodEnd && currentPeriodEnd` even if the scheduler is delayed.
- **Billing interval date math:** Computed in UTC with month-end clamping (`Jan 31 + 1 month -> Feb 28` non-leap, `Feb 29` leap year).
- **Scheduled downgrades:** Only downgrades (or cycle changes via `mode: 'SCHEDULED'`) may be scheduled for period end. Upgrades **always** require payment/checkout. Due `scheduledPlanId` changes are applied by `saasRenewalSchedulerService` at period end with refreshed `planSnapshot`.
- **Downgrades exceeding limits:** Existing records are **never** silently deleted. Self-service downgrades are blocked (`409 DOWNGRADE_LIMIT_EXCEEDED`) while current usage exceeds target plan limits.
- **Trial extensions:** Restricted to `TRIALING` or `EXPIRED` subscriptions only.
- **Private custom plans:** Plans with `isCustom: true` and non-empty `assignedTenantIds` can only be purchased by assigned tenants.

## 4. Subscription Payment & Revenue Rules

- Backend calculates all authoritative order amounts, discounts, setup fees, and GST; frontend prices are ignored.
- Payment capture uses an atomic conditional state transition (`status in ['CREATED', 'AUTHORIZED', 'FAILED'] -> 'CAPTURED'`); concurrent verify + webhook cannot double-extend periods.
- Invalid signatures never downgrade `CAPTURED` or `REFUNDED` payments.
- Webhooks validate `amount` (paise) and `currency` when present and reject `SANDBOX` events targeting `LIVE` payments.
- `HALF_YEARLY` interval is supported across `SaasPlan`, `SaasSubscription`, `SaasInvoice`, `SaasPayment`, and MRR reporting (`/ 6`).
- Client-initiated gym membership purchases (`POST /api/client/membership/purchase`) **never** self-confirm as `PAID`/`ACTIVE` from client request flags.
- Historical invoices remain immutable when tenant billing profiles or plans change.

## 5. Unresolved Commercial / Policy Decisions (Documented for Owner Approval)

1. **Full Refund Subscription Effect:** When a Platform Finance admin issues a full refund on a captured SaaS payment (`processRefund`), should the subscription automatically revert to `EXPIRED`/`SUSPENDED` or remain active until manually suspended? Currently the payment and invoice become `REFUNDED` and subscription status is unchanged pending explicit commercial policy.
2. **Proration Policy on Upgrades:** `previewPlanChange` explicitly reports `prorationSupported: false`; upgrades activate immediately and extend from current period end. Confirm whether credit-based proration should be added in a future billing release.
3. **Biometric Device Replacement During Quota Overrun:** When a tenant is downgraded below current device count and replaces a broken active device with a new one, should 1:1 swap remain allowed without freeing a slot first?
4. **Admin Seat (`maxAdmins`) Enforcement:** `reconcileTenantUsage` counts admin seats, but staff role promotion/invitation endpoints should confirm whether `BRANCH_MANAGER`/`ACCOUNTANT`/`RECEPTIONIST` always consume `maxAdmins` or only `GYM_OWNER`/`GYM_ADMIN`/`ADMIN`.
5. **Legacy `ADMS_SHARED_SECRET` Deprecation:** Confirm cutover date to require per-bridge credentials (`BridgeRegistration`) or per-tenant bridge keys on all `/iclock/*` traffic so global secret bypass can be removed.
6. **Public `GET /api/public/stats`:** Currently exposes aggregate counts across all tenants; confirm whether this should remain global marketing telemetry or be scoped/static.
