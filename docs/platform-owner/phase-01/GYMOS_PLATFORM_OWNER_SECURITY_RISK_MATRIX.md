# GymOS — Platform Owner Security Risk Matrix

## 1. Current Security Strengths

- **Dedicated RBAC:** 5 distinct platform roles and 16 granular permissions in `backend/src/utils/platformPermissions.js`.
- **Rate Limiting:** Dedicated login limiter (`25 req / 15 min` prod) and API limiter (`150 req / min` prod) in `platformRoutes.js`.
- **Optional Mandatory MFA Gate:** `requirePlatformPermission()` checks `secPolicy.requirePlatformMfa` and returns `403 MFA_ENROLLMENT_REQUIRED` when enabled.
- **Controlled Support Access:** Time-bounded sessions (`/support-access/start`, `/revoke`, `/active`, `/snapshot`) avoid password sharing.
- **Encrypted Backups:** AES-256-GCM + gzip + SHA-256 integrity checks (`backupService.js`).
- **Immediate JWT Revocation:** Verified P0 fix ensures `invalidateAuthUserCache(target._id)` executes on role/status changes.
- **Environment Fail-Fast:** `envValidator.js` rejects weak/default `JWT_SECRET`, localhost Mongo URIs, and incomplete live Razorpay keys in production/staging.

---

## 2. Security Risk Matrix

| Risk ID | Area | Finding | Severity | Likelihood | Required Safeguard |
|---|---|---|---|---|---|
| SEC-01 | Step-up Auth | High-risk operations (refunds, MFA reset, session revoke, backup restore, tenant suspend, retention cleanup) lack per-action recent-MFA / password re-verification. | **Critical** | Medium | Require short-lived `X-Step-Up-Token` (5-min TTL) before executing destructive or financial operations (PO-61). |
| SEC-02 | Backups | If `BACKUP_REQUIRE_DURABLE` is not `true` in production, backups may write to ephemeral local disk on Render instead of S3. | **Critical** | Medium | Enforce `BACKUP_REQUIRE_DURABLE=true` and configure S3-compatible bucket with object versioning in production (PO-62). |
| SEC-03 | MFA Policy | `secPolicy.requirePlatformMfa` check inside `requirePlatformPermission()` wraps policy lookup in an empty `catch (_) {}` block — a transient DB/cache error could silently fail-open MFA enforcement. | **High** | Low | Fail-closed (`503`) for sensitive platform routes when `requirePlatformMfa` check fails in production. |
| SEC-04 | Audit Integrity | `recordAuditEvent` hooks are non-blocking best-effort calls; a DB hiccup could drop an administrative audit event. | **Medium** | Low | Route sensitive Platform Owner mutations through durable outbox or synchronous audit write. |
| SEC-05 | External Tokens | Adding Render/Vercel/Atlas/GitHub API tokens introduces secret blast-radius if over-privileged. | **Medium** | Low | Strictly use **read-only** API scopes, never expose raw values to frontend, mask in settings UI. |
| SEC-06 | Ownership Transfer / Offboarding | Missing structured workflow risks ad-hoc manual DB edits without dual-confirm or audit trail. | **High** | Medium | Build audited, dual-confirmed ownership transfer & offboarding workflows (PO-11, PO-12). |
| SEC-07 | Emergency Controls | Scattered controls increase operator error risk during an active incident. | **Medium** | Medium | Unified Emergency Operations screen with clear blast-radius warnings & rollback instructions (PO-53). |

---

## 3. Data Exposure Verification

- Raw environment variables, `JWT_SECRET`, `RAZORPAY_KEY_SECRET`, SMTP passwords, Meta tokens, raw bridge tokens, and biometric templates must **never** be returned to any Platform Owner UI endpoint.
- Receipt printing (`printService.js`) and `payments-360` explicitly omit biometric PINs and credentials.
- Sandbox and live SaaS transactions are strictly separated (`sandboxPaymentPolicyService.js`), and gym-member payments are stored in `Payment` (separate from `SaasPayment`).
