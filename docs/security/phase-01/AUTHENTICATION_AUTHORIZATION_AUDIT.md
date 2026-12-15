# AUTHENTICATION & AUTHORIZATION AUDIT

## 1. Authentication Lifecycle
- **Password Hashing:** `bcryptjs` (cost 10–14) executed via worker threads (`backend/src/services/passwordService.js`). Timing-attack mitigation via `verifyDummyPassword` when email is not found.
- **JWT Issuance & Validation (`generateToken.js`, `authMiddleware.js`):**
  - Signed with `HS256`, `JWT_SECRET` validated at startup in production/staging (`>= 32` chars, non-default).
  - Embeds `id`, `tokenVersion`, `jti`, and `tenantId`.
  - `protect` enforces `algorithms: ['HS256']`, checks `RevokedToken` (with positive-only Redis fast-reject cache), compares `decoded.tokenVersion === user.tokenVersion`, verifies `tenant.status`, verifies `decoded.tenantId === resolvedTenantId`, and **now projects and rejects `user.isDeleted === true`**.
- **Session Revocation:** `POST /api/auth/logout` persists `jti` to `RevokedToken` and marks `UserSession.revokedAt`. Password reset and account suspension increment `tokenVersion`.
- **TOTP MFA (`totpMfa.js`):** AES-256-GCM encrypted secrets, RFC 6238 TOTP verification with `crypto.timingSafeEqual`, and single-use atomic `$pull` recovery codes.

## 2. Authorization & Privilege Boundaries
- **Platform vs. Tenant Separation:** `isPlatformRole()` roles (`PLATFORM_OWNER`, `PLATFORM_ADMIN`, `PLATFORM_SUPPORT`, `PLATFORM_FINANCE`, `PLATFORM_TECHNICAL_SUPPORT`) are rejected by `authorizeTenantAdminPortal` and gated by `requirePlatformPermission(...)`.
- **Tenant Role & CustomRole Enforcement:**
  - `adminRoutes.js` previously relied on router-level `authorizeTenantAdminPortal('GYM_OWNER', 'ADMIN', 'GYM_ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT')` without `requireTenantPermission(...)` on several high-risk endpoints.
  - **Remediation:** Enforced `requireTenantPermission` on member permanent deletion/archival (`members.archive`), client login/password reset (`members.manage_login`), trainer management (`trainers.manage`), tenant/value/sidebar/SMS configuration (`settings.manage`), and payment recording/approval (`payments.create`, `payments.approve`).
- **Branch Isolation:** `assertAdminBranchAccess` / `resolveAuthorizedBranchFilter` restrict branch-scoped managers/staff to their assigned `branchId`.
